"""Bounded synthetic-only scanned-PDF OCR with page coordinate provenance."""
import sys
sys.dont_write_bytecode = True

from copy import copy
from contextlib import ExitStack, closing, contextmanager
import hashlib
from html import escape, unescape
from html.parser import HTMLParser
from io import BytesIO
import json
import math
import os
from pathlib import Path
import re
import stat

from desensitizer_core import ocr_quality as _quality
from desensitizer_core import sidecar_worker as _safe_io

REPO = Path(__file__).absolute().parents[2]
POLICY = REPO / 'references/mineru/ocr-policy.json'
MAX_SOURCE_PDF_BYTES = 1024 * 1024 * 1024
MAX_MANIFEST_BYTES = 64 * 1024 * 1024
MAX_ARTIFACT_BYTES = 32 * 1024 * 1024
MAX_TOTAL_BYTES = 4 * 1024 * 1024 * 1024
MAX_PAGES = _quality.MAX_PAGES
MAX_BLOCKS_PER_PAGE = 2000
MAX_SIDE = 2400
_HASH = re.compile(r'[0-9a-f]{64}\Z')
_UUID = re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\Z')
_SOURCE_TYPE = re.compile(r'[a-z_]{1,64}\Z')
_VISUAL_TYPES = {'image', 'chart', 'image_block'}
_DANGEROUS_HTML = {'script', 'style', 'iframe', 'object', 'embed', 'svg', 'math'}


class OcrError(Exception):
    def __init__(self, code='INTERNAL_ERROR'):
        self.code = code if code in {'INTERNAL_ERROR', 'RUNTIME_INTEGRITY', 'MODEL_LOAD_FAILED',
                                     'ISOLATION_REQUIRED', 'MEMORY_LIMIT', 'DOCUMENT_CONVERSION_FAILED',
                                     'DOCUMENT_LIMIT_EXCEEDED', 'UNSUPPORTED_TEXT_ENCODING',
                                     'INVALID_PDF', 'PDF_ENCRYPTED'} else 'INTERNAL_ERROR'
        super().__init__(self.code)


class ArtifactBudget:
    def __init__(self, limit=MAX_TOTAL_BYTES):
        if type(limit) is not int or limit < 1:
            _fail()
        self.limit = limit
        self.total = 0

    def ensure(self, size):
        if type(size) is not int or size < 1:
            _fail()
        if self.total + size > self.limit:
            raise OcrError('DOCUMENT_LIMIT_EXCEEDED')

    def commit(self, size):
        self.ensure(size)
        self.total += size


def _fail():
    raise OcrError()


def _number(value):
    return type(value) in (int, float) and math.isfinite(value) and -1e6 <= value <= 1e6


def _clean(value):
    value = round(float(value), 8)
    return int(value) if value.is_integer() else value


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            _fail()
        result[key] = value
    return result


class _TableSanitizer(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.output = []
        self.stack = []
        self.skip = []
        self.seen_table = False
        self.loose_text = []

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if self.skip:
            if tag in _DANGEROUS_HTML:
                self.skip.append(tag)
            return
        if tag in _DANGEROUS_HTML:
            self.skip.append(tag)
            return
        if tag not in {'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'br'}:
            return
        parent = self.stack[-1] if self.stack else None
        allowed = ((tag == 'table' and parent is None and not self.seen_table)
                   or (tag in {'thead', 'tbody', 'tfoot'} and parent == 'table')
                   or (tag == 'tr' and parent in {'table', 'thead', 'tbody', 'tfoot'})
                   or (tag in {'td', 'th'} and parent == 'tr')
                   or (tag == 'br' and parent in {'td', 'th'}))
        if not allowed:
            return
        if tag == 'br':
            self.output.append('<br>')
            return
        kept = []
        if tag in {'td', 'th'}:
            for name, value in attrs:
                if name in {'colspan', 'rowspan'} and value and value.isdigit() and 1 <= int(value) <= 100:
                    kept.append((name, str(int(value))))
        suffix = ''.join(f' {name}="{value}"' for name, value in kept)
        self.output.append(f'<{tag}{suffix}>')
        self.stack.append(tag)
        if tag == 'table':
            self.seen_table = True

    def handle_endtag(self, tag):
        tag = tag.lower()
        if self.skip:
            if tag == self.skip[-1]:
                self.skip.pop()
            return
        if tag not in self.stack:
            return
        while self.stack:
            current = self.stack.pop()
            self.output.append(f'</{current}>')
            if current == tag:
                break

    def handle_data(self, data):
        if self.stack and not self.skip:
            self.output.append(escape(data, quote=False))
        elif not self.skip:
            self.loose_text.append(data)

    def finish(self):
        while self.stack:
            self.output.append(f'</{self.stack.pop()}>')
        value = ''.join(self.output)
        if not self.seen_table or not value.startswith('<table>') or not value.endswith('</table>'):
            text = escape(''.join(self.loose_text), quote=False)
            return f'<table><tr><td>{text}</td></tr></table>'
        return value


def sanitize_table_html(value):
    if type(value) is not str or len(value) > 1000000:
        _fail()
    parser = _TableSanitizer()
    try:
        parser.feed(value)
        parser.close()
        result = parser.finish()
    except (ValueError, TypeError, RecursionError):
        _fail()
    if len(result) > 1000000:
        _fail()
    return result


def _plain_text(markup):
    return unescape(re.sub(r'<[^>]+>', '', markup)).strip()


def _quad(bbox, matrix):
    x0, y0, x1, y1 = bbox
    a, b, c, d, e, f = matrix
    result = []
    for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1)):
        result.extend((_clean(a * x + c * y + e), _clean(b * x + d * y + f)))
    return result


def pixel_bbox(normalized, width, height):
    return [_clean(normalized[0] * width), _clean(normalized[1] * height),
            _clean(normalized[2] * width), _clean(normalized[3] * height)]


def normalize_blocks(raw_blocks, page, image, crop_writer):
    if not isinstance(raw_blocks, list) or type(page) is not dict:
        _fail()
    if len(raw_blocks) > MAX_BLOCKS_PER_PAGE:
        raise OcrError('DOCUMENT_LIMIT_EXCEEDED')
    number, width, height, matrix = page.get('page'), page.get('width'), page.get('height'), page.get('pixelToPdf')
    if (type(number) is not int or not 1 <= number <= MAX_PAGES or type(width) is not int or type(height) is not int
            or not 1 <= width <= MAX_SIDE or not 1 <= height <= MAX_SIDE or type(matrix) is not list
            or len(matrix) != 6 or not all(_number(v) for v in matrix)):
        _fail()
    output = []
    for index, raw in enumerate(raw_blocks, 1):
        if not isinstance(raw, dict):
            _fail()
        source_type, normalized = raw.get('type'), raw.get('bbox')
        content = raw.get('content')
        if (type(source_type) is not str or not _SOURCE_TYPE.fullmatch(source_type)
                or type(normalized) not in (list, tuple) or len(normalized) != 4
                or not all(_number(v) and 0 <= v <= 1 for v in normalized)
                or normalized[0] >= normalized[2] or normalized[1] >= normalized[3]
                or (content is not None and (type(content) is not str or len(content) > 1000000))):
            _fail()
        bbox = pixel_bbox(normalized, width, height)
        block_id = f'p{number:04d}-b{index:04d}'
        kind = 'table' if source_type == 'table' else ('image' if source_type in _VISUAL_TYPES else 'paragraph')
        html = sanitize_table_html(content or '') if kind == 'table' else None
        text = _plain_text(html) if kind == 'table' else (content or '')
        crop = None
        if kind != 'paragraph':
            if image is None or not callable(crop_writer):
                _fail()
            crop = crop_writer(block_id, bbox, image)
            if type(crop) is not dict:
                _fail()
        output.append({'id': block_id, 'kind': kind, 'sourceType': source_type, 'page': number,
                       'bbox': bbox, 'pdfQuad': _quad(bbox, matrix), 'text': text,
                       'html': html, 'crop': crop})
    return output


def pixel_to_pdf(bitmap, page):
    try:
        converter = bitmap.get_posconv(page)
        origin = converter.to_page(0, 0)
        x_axis = converter.to_page(1, 0)
        y_axis = converter.to_page(0, 1)
        matrix = [x_axis[0] - origin[0], x_axis[1] - origin[1],
                  y_axis[0] - origin[0], y_axis[1] - origin[1], origin[0], origin[1]]
    except BaseException:
        _fail()
    if not all(_number(v) for v in matrix) or abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]) < 1e-12:
        _fail()
    return [_clean(value) for value in matrix]


def _artifact(value, expected=None):
    if (type(value) is not dict or set(value) != {'path', 'sha256', 'bytes'}
            or type(value['path']) is not str or (expected is not None and value['path'] != expected)
            or type(value['sha256']) is not str or not _HASH.fullmatch(value['sha256'])
            or type(value['bytes']) is not int or not 1 <= value['bytes'] <= MAX_ARTIFACT_BYTES):
        _fail()


def validate_document(document):
    if type(document) is dict and type(document.get('pageCount')) is int and document['pageCount'] > MAX_PAGES:
        raise OcrError('DOCUMENT_LIMIT_EXCEEDED')
    if (type(document) is not dict or set(document) != {'schemaVersion', 'engine', 'productionReady', 'sourceSha256',
            'pageCount', 'markdown', 'pages', 'blocks'} or document['schemaVersion'] != 1
            or document['engine'] != 'mineru' or type(document['productionReady']) is not bool
            or type(document['sourceSha256']) is not str or not _HASH.fullmatch(document['sourceSha256'])
            or type(document['pageCount']) is not int or not 1 <= document['pageCount'] <= MAX_PAGES
            or type(document['pages']) is not list or len(document['pages']) != document['pageCount']
            or type(document['blocks']) is not list or len(document['blocks']) > MAX_PAGES * MAX_BLOCKS_PER_PAGE):
        _fail()
    _artifact(document['markdown'], 'document.md')
    paths, ids = {'document.md'}, set()
    total = document['markdown']['bytes']
    for index, page in enumerate(document['pages'], 1):
        if (type(page) is not dict or set(page) != {'page', 'width', 'height', 'pdfWidth', 'pdfHeight', 'rotation',
                'cropBox', 'pixelToPdf', 'image'} or page['page'] != index
                or type(page['width']) is not int or type(page['height']) is not int
                or not 1 <= page['width'] <= MAX_SIDE or not 1 <= page['height'] <= MAX_SIDE
                or not _number(page['pdfWidth']) or not _number(page['pdfHeight'])
                or not 0 < page['pdfWidth'] <= 14400 or not 0 < page['pdfHeight'] <= 14400
                or page['rotation'] not in (0, 90, 180, 270)
                or type(page['cropBox']) is not list or len(page['cropBox']) != 4
                or not all(_number(v) for v in page['cropBox'])
                or page['cropBox'][0] >= page['cropBox'][2] or page['cropBox'][1] >= page['cropBox'][3]
                or type(page['pixelToPdf']) is not list or len(page['pixelToPdf']) != 6
                or not all(_number(v) for v in page['pixelToPdf'])):
            _fail()
        matrix = page['pixelToPdf']
        if abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]) < 1e-12:
            _fail()
        expected = f'pages/page-{index:04d}.png'
        _artifact(page['image'], expected)
        if expected in paths:
            _fail()
        paths.add(expected); total += page['image']['bytes']
    counts = {}
    for block in document['blocks']:
        if (type(block) is not dict or set(block) != {'id', 'kind', 'sourceType', 'page', 'bbox', 'pdfQuad',
                'text', 'html', 'crop'} or type(block['id']) is not str or block['id'] in ids
                or block['kind'] not in {'paragraph', 'table', 'image'}
                or type(block['sourceType']) is not str or not _SOURCE_TYPE.fullmatch(block['sourceType'])
                or type(block['page']) is not int or not 1 <= block['page'] <= document['pageCount']
                or type(block['bbox']) is not list or len(block['bbox']) != 4 or not all(_number(v) for v in block['bbox'])
                or type(block['pdfQuad']) is not list or len(block['pdfQuad']) != 8
                or not all(_number(v) for v in block['pdfQuad']) or type(block['text']) is not str
                or len(block['text']) > 1000000):
            _fail()
        ids.add(block['id'])
        page = document['pages'][block['page'] - 1]
        counts[block['page']] = counts.get(block['page'], 0) + 1
        x0, y0, x1, y1 = block['bbox']
        if (counts[block['page']] > MAX_BLOCKS_PER_PAGE or block['id'] != f'p{block["page"]:04d}-b{counts[block["page"]]:04d}'
                or x0 < 0 or y0 < 0 or x1 > page['width'] or y1 > page['height'] or x0 >= x1 or y0 >= y1
                or any(abs(actual - expected) > .02 for actual, expected in zip(block['pdfQuad'], _quad(block['bbox'], page['pixelToPdf'])))):
            _fail()
        if block['kind'] == 'table':
            if type(block['html']) is not str or sanitize_table_html(block['html']) != block['html']:
                _fail()
        elif block['html'] is not None:
            _fail()
        if block['kind'] == 'paragraph':
            if block['crop'] is not None:
                _fail()
        else:
            expected = f'crops/{block["id"]}.png'
            _artifact(block['crop'], expected)
            if expected in paths:
                _fail()
            paths.add(expected); total += block['crop']['bytes']
    if total > MAX_TOTAL_BYTES:
        raise OcrError('DOCUMENT_LIMIT_EXCEEDED')
    return document


def encode_manifest(document):
    validate_document(document)
    encoder = json.JSONEncoder(ensure_ascii=False, separators=(',', ':'), sort_keys=True)
    with BytesIO() as buffer:
        for part in encoder.iterencode(document):
            data = part.encode('utf-8')
            if buffer.tell() + len(data) > MAX_MANIFEST_BYTES:
                raise OcrError('DOCUMENT_LIMIT_EXCEEDED')
            buffer.write(data)
        return buffer.getvalue()


def _load_policy(source_sha256, policy_path=None):
    policy_path = POLICY if policy_path is None else policy_path
    try:
        info = policy_path.lstat()
        if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1
                or getattr(info, 'st_file_attributes', 0) & getattr(stat, 'FILE_ATTRIBUTE_REPARSE_POINT', 0x400)):
            _fail()
        descriptor = os.open(policy_path, os.O_RDONLY | getattr(os, 'O_NOFOLLOW', 0))
        with os.fdopen(descriptor, 'rb') as stream:
            data = stream.read(65537)
        if len(data) > 65536:
            _fail()
        policy = json.loads(data.decode('utf-8'), object_pairs_hook=_unique_object,
                            parse_constant=lambda _: _fail())
    except OcrError:
        raise
    except (OSError, ValueError, TypeError, UnicodeError, RecursionError):
        _fail()
    if (type(policy) is not dict or set(policy) != {'schemaVersion', 'scope', 'productionReady', 'allowedSourceSha256'}
            or policy['schemaVersion'] != 1 or type(policy['allowedSourceSha256']) is not list
            or len(policy['allowedSourceSha256']) > 1000
            or any(type(value) is not str or not _HASH.fullmatch(value) for value in policy['allowedSourceSha256'])
            or len(set(policy['allowedSourceSha256'])) != len(policy['allowedSourceSha256'])):
        _fail()
    if policy['scope'] == 'synthetic-ocr-only':
        if policy['productionReady'] is not False or source_sha256 not in policy['allowedSourceSha256']:
            _fail()
    elif policy['scope'] == 'production-offline-ocr':
        if policy['productionReady'] is not True or len(policy['allowedSourceSha256']) != 0:
            _fail()
    else:
        _fail()
    return policy['productionReady']


def _check_source_stat(stream, before, limit):
    after = os.fstat(stream.fileno())
    if after.st_size > limit:
        raise OcrError('DOCUMENT_LIMIT_EXCEEDED')
    # Windows denies writes on the verified read handle. On POSIX, ctime also
    # detects an in-place edit that restores mtime while PDFium is reading.
    if ((before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns)
            != (after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns)
            or (os.name != 'nt' and before.st_ctime_ns != after.st_ctime_ns)):
        _fail()


def _hash_pdf(stream, size):
    digest = hashlib.sha256()
    remaining = size
    while remaining:
        chunk = stream.read(min(1024 * 1024, remaining))
        if not chunk:
            _fail()
        digest.update(chunk)
        remaining -= len(chunk)
    stream.seek(0)
    return digest


@contextmanager
def _prepare(params, *, policy_path=None, formats=('pdf',)):
    """Keep the identity-checked PDF descriptor alive until its last page is consumed."""
    with ExitStack() as opened:
        try:
            if (type(params) is not dict or set(params) != {'inputPath', 'outputPath', 'format', 'sourceSha256',
                    'inputIdentity', 'outputDirectoryIdentity'} or params['format'] not in formats
                    or type(params['sourceSha256']) is not str or not _HASH.fullmatch(params['sourceSha256'])):
                _fail()
            source, output = _safe_io._path(params['inputPath']), _safe_io._path(params['outputPath'])
            work = output.parent
            suffix = source.suffix.lower()
            source_format = 'html' if suffix == '.htm' else suffix[1:]
            if (output.name != 'ocr.json' or source_format != params['format'] or not _UUID.fullmatch(source.stem)
                    or not _UUID.fullmatch(source.parent.name) or source.parent.parent.name != '01_原始材料'
                    or work.parent.name != '02_解析中间产物' or not _UUID.fullmatch(work.name)
                    or not _safe_io._same_path(source.parent.parent.parent, work.parent.parent)
                    or any(os.path.lexists(work / name) for name in ('ocr.json', 'document.md', 'pages', 'crops'))):
                _fail()
            directory = _safe_io._open_verified(work, params['outputDirectoryIdentity'], True)
            os.close(directory)
            descriptor = _safe_io._open_verified(source, params['inputIdentity'])
            stream = opened.enter_context(os.fdopen(descriptor, 'rb'))
            before = os.fstat(stream.fileno())
            is_pdf = params['format'] == 'pdf'
            limit = MAX_SOURCE_PDF_BYTES if is_pdf else _safe_io.MAX_INPUT_BYTES
            if before.st_size > limit:
                raise OcrError('DOCUMENT_LIMIT_EXCEEDED')
            if before.st_size == 0 and is_pdf:
                raise OcrError('INVALID_PDF')
            if before.st_size < 1:
                _fail()
            if is_pdf:
                digest = _hash_pdf(stream, before.st_size)
            else:
                data = stream.read(limit + 1)
                if len(data) > limit:
                    raise OcrError('DOCUMENT_LIMIT_EXCEEDED')
                if len(data) != before.st_size:
                    _fail()
                digest = hashlib.sha256(data)
            _check_source_stat(stream, before, limit)
            if digest.hexdigest() != params['sourceSha256']:
                _fail()
            _load_policy(params['sourceSha256'], policy_path)
            if not is_pdf:
                stream.close()
        except OcrError:
            raise
        except (OSError, ValueError, TypeError, KeyError):
            _fail()
        yield stream if is_pdf else data, output, work
        if is_pdf:
            _check_source_stat(stream, before, limit)


def _make_directory(path):
    try:
        path.mkdir()
        info = path.lstat()
        if (not stat.S_ISDIR(info.st_mode)
                or getattr(info, 'st_file_attributes', 0) & getattr(stat, 'FILE_ATTRIBUTE_REPARSE_POINT', 0x400)):
            _fail()
    except OcrError:
        raise
    except OSError:
        _fail()


def _write_new(path, data, root, identity, budget=None, *, max_bytes=MAX_ARTIFACT_BYTES):
    if type(data) is not bytes or not data:
        _fail()
    if len(data) > max_bytes:
        raise OcrError('DOCUMENT_LIMIT_EXCEEDED')
    if budget is not None:
        budget.ensure(len(data))
    directory = _safe_io._open_verified(root, identity, True)
    temporary = path.parent / ('.' + path.name + '.tmp')
    created = False
    try:
        if path.parent != root:
            info = path.parent.lstat()
            if (not stat.S_ISDIR(info.st_mode)
                    or getattr(info, 'st_file_attributes', 0) & getattr(stat, 'FILE_ATTRIBUTE_REPARSE_POINT', 0x400)):
                _fail()
        with temporary.open('xb') as stream:
            created = True
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        if os.name == 'nt':
            os.rename(temporary, path)
        else:
            os.link(temporary, path)
            temporary.unlink()
        created = False
        if budget is not None:
            budget.commit(len(data))
    except OcrError:
        raise
    except OSError:
        _fail()
    finally:
        if created:
            try:
                temporary.unlink(missing_ok=True)
            except OSError:
                pass
        os.close(directory)
    return {'path': path.relative_to(root).as_posix(), 'sha256': hashlib.sha256(data).hexdigest(), 'bytes': len(data)}


def _png(image):
    try:
        buffer = BytesIO()
        image.save(buffer, format='PNG')
        data = buffer.getvalue()
    except (OSError, ValueError, TypeError):
        _fail()
    if not data:
        _fail()
    if len(data) > MAX_ARTIFACT_BYTES:
        raise OcrError('DOCUMENT_LIMIT_EXCEEDED')
    return data


def _pdfium():
    import pypdfium2
    return pypdfium2


def _initialized_client():
    from desensitizer_core import mineru_adapter
    if mineru_adapter._client is None:
        _fail()
    return mineru_adapter._client


def _cap_generation(client):
    """Bound response lengths without changing MinerU's trained visual inputs."""
    helper = getattr(client, 'helper', None)
    source = getattr(helper, 'sampling_params', None)
    if type(source) is not dict:
        _fail()
    capped = {}
    for key, value in source.items():
        item = copy(value)
        limit = 2048 if key == 'table' else 1024
        current = getattr(item, 'max_new_tokens', None)
        item.max_new_tokens = limit if current is None else min(current, limit)
        capped[key] = item
    helper.sampling_params = capped
    if hasattr(client, 'sampling_params'):
        client.sampling_params = capped


def _enable_cpu_sdpa(client):
    """Switch this OCR call's already-loaded Qwen2-VL to memory-efficient SDPA.

    Transformers 4.57.6 applies this public dynamic API to both Qwen2-VL
    sub-configurations.  Verify the postcondition instead of accepting its
    warning-only fallback, because OCR must not silently return to eager's
    quadratic attention allocation.
    """
    backend_client = getattr(client, 'client', None)
    model = getattr(backend_client, 'model', None)
    config = getattr(model, 'config', None)
    vision = getattr(config, 'vision_config', None)
    text = getattr(config, 'text_config', None)
    switch = getattr(model, 'set_attn_implementation', None)
    if not callable(switch) or vision is None or text is None:
        raise OcrError('MODEL_LOAD_FAILED')
    try:
        switch({'vision_config': 'sdpa', 'text_config': 'sdpa'})
    except (AttributeError, RuntimeError, TypeError, ValueError, ImportError):
        raise OcrError('MODEL_LOAD_FAILED') from None
    if (getattr(vision, '_attn_implementation', None) != 'sdpa'
            or getattr(text, '_attn_implementation', None) != 'sdpa'):
        raise OcrError('MODEL_LOAD_FAILED')


def _render_pages(data, output_root, identity, budget, *, dpi=200):
    """Yield one borrowed image at a time; close the iterator if recognition stops early."""
    if type(dpi) is not int or dpi not in (200, 300):
        _fail()
    pages_dir = output_root / 'pages'
    _make_directory(pages_dir)
    document = None
    pdfium = _pdfium()
    try:
        document = pdfium.PdfDocument(data)
        page_count = len(document)
        if page_count < 1:
            raise OcrError('INVALID_PDF')
        if page_count > MAX_PAGES:
            raise OcrError('DOCUMENT_LIMIT_EXCEEDED')
        for index in range(page_count):
            page = bitmap = image = None
            try:
                page = document[index]
                pdf_width, pdf_height = page.get_size()
                crop_box, rotation = list(page.get_cropbox()), page.get_rotation()
                if (not _number(pdf_width) or not _number(pdf_height) or not 0 < pdf_width <= 14400
                        or not 0 < pdf_height <= 14400 or rotation not in (0, 90, 180, 270)
                        or len(crop_box) != 4 or not all(_number(v) for v in crop_box)
                        or crop_box[0] >= crop_box[2] or crop_box[1] >= crop_box[3]):
                    _fail()
                scale = min(dpi / 72, MAX_SIDE / pdf_width, MAX_SIDE / pdf_height)
                # PDFium rounds pixel dimensions up. Some valid page sizes
                # (e.g. 596 points) round the supposedly capped product above 2400.
                if max(pdf_width, pdf_height) * scale > MAX_SIDE:
                    scale = math.nextafter(scale, 0.0)
                expected_width, expected_height = math.ceil(pdf_width * scale), math.ceil(pdf_height * scale)
                if not 1 <= expected_width <= MAX_SIDE or not 1 <= expected_height <= MAX_SIDE:
                    _fail()
                bitmap = page.render(scale=scale)
                image = bitmap.to_pil()
                width, height = image.size
                if (type(width) is not int or type(height) is not int or not 1 <= width <= MAX_SIDE
                        or not 1 <= height <= MAX_SIDE or width * height > MAX_SIDE * MAX_SIDE):
                    _fail()
                matrix = pixel_to_pdf(bitmap, page)
                number = index + 1
                artifact = _write_new(pages_dir / f'page-{number:04d}.png', _png(image), output_root, identity, budget)
                yield {'page': number, 'width': width, 'height': height,
                    'pdfWidth': _clean(pdf_width), 'pdfHeight': _clean(pdf_height), 'rotation': rotation,
                    'cropBox': [_clean(v) for v in crop_box], 'pixelToPdf': matrix, 'image': artifact}, image
            finally:
                if image is not None:
                    image.close()
                if bitmap is not None:
                    bitmap.close()
                if page is not None and hasattr(page, 'close'):
                    page.close()
    except (OcrError, GeneratorExit):
        raise
    except MemoryError:
        raise OcrError('MEMORY_LIMIT') from None
    except pdfium.PdfiumError as error:
        code = 'PDF_ENCRYPTED' if error.err_code == pdfium.raw.FPDF_ERR_PASSWORD else 'INVALID_PDF'
        raise OcrError(code) from None
    finally:
        if document is not None and hasattr(document, 'close'):
            document.close()


def _markdown(blocks, page_count):
    def literal_text(value):
        # OCR content is untrusted.  Keep generator-owned anchors and crop
        # links active, but prevent OCR text from defining links, references,
        # images, or fenced HTML through Markdown syntax.
        safe = escape(value, quote=False)
        return ''.join(('\\' + char) if char in '\\`[]():' else char for char in safe)

    by_page = {number: [] for number in range(1, page_count + 1)}
    for block in blocks:
        by_page[block['page']].append(block)
    parts = []
    for number in range(1, page_count + 1):
        parts.append(f'## Page {number}\n')
        for block in by_page[number]:
            parts.append(f'<a id="{block["id"]}"></a>\n')
            if block['kind'] == 'table':
                parts.append(block['html'] + '\n')
            elif block['kind'] == 'image':
                parts.append(f'![{block["id"]}]({block["crop"]["path"]})\n')
                if block['text']:
                    parts.append(literal_text(block['text']) + '\n')
            else:
                parts.append(literal_text(block['text']) + '\n')
    data = '\n'.join(parts).encode('utf-8')
    if not data:
        _fail()
    if len(data) > MAX_ARTIFACT_BYTES:
        raise OcrError('DOCUMENT_LIMIT_EXCEEDED')
    return data


def _enable_scored_confidence(client):
    """Turn on model log-probabilities; return None when usable, else the reason code."""
    try:
        from desensitizer_core import mineru_scored
    except ImportError:
        return 'SCORED_OUTPUT_UNAVAILABLE'
    try:
        reason = mineru_scored.enable(client)
    except BaseException:
        return 'SCORED_PATCH_FAILED'
    if reason is not None or not mineru_scored.scored_available(client):
        return reason or 'SCORED_PATCH_FAILED'
    return None


def _block_confidence(raw_blocks):
    """Read the optional per-block model scores in the same order as the blocks."""
    values = []
    for raw in raw_blocks:
        scored = raw.get('scored') if isinstance(raw, dict) else None
        try:
            values.append(_quality.scored_metrics(scored))
        except _quality.QualityError:
            values.append(None)
    return values


def ocr(params, progress):
    """Run one initialized client's real two-step extraction for each rendered page."""
    try:
        with _prepare(params) as (source, output, root):
            budget = ArtifactBudget()
            progress('rendering', 50)
            client = _initialized_client()
            _cap_generation(client)
            _enable_cpu_sdpa(client)
            # Confidence is a measurement, not a gate: an unavailable scored path
            # must leave the recognised text and the manifest untouched.
            confidence_reason = _enable_scored_confidence(client)
            crops_dir = root / 'crops'
            _make_directory(crops_dir)
            pages, blocks = [], []
            confidences = []
            from desensitizer_core import mineru_scored
            def write_crop(block_id, bbox, source_image):
                with closing(source_image.crop((math.floor(bbox[0]), math.floor(bbox[1]),
                                                math.ceil(bbox[2]), math.ceil(bbox[3])))) as crop:
                    return _write_new(crops_dir / f'{block_id}.png', _png(crop), root,
                                      params['outputDirectoryIdentity'], budget)
            with closing(_render_pages(source, root, params['outputDirectoryIdentity'], budget)) as rendered:
                for page, image in rendered:
                    if not pages:
                        progress('recognizing', 60)
                    with mineru_scored.without_layout_confidence(client):
                        raw_blocks = client.two_step_extract(image)
                    raw_blocks = list(raw_blocks) if not isinstance(raw_blocks, list) else raw_blocks
                    confidences.extend(_block_confidence(raw_blocks))
                    blocks.extend(normalize_blocks(raw_blocks, page, image, write_crop))
                    pages.append(page)
        if not blocks:
            _fail()
        quality = _quality.validate_quality(_quality.build_quality(
            pages, blocks, confidences, confidence_reason))
        progress('writing', 90)
        markdown = _write_new(root / 'document.md', _markdown(blocks, len(pages)), root,
                              params['outputDirectoryIdentity'], budget)
        document = {'schemaVersion': 1, 'engine': 'mineru', 'productionReady': False,
                    'sourceSha256': params['sourceSha256'], 'pageCount': len(pages),
                    'markdown': markdown, 'pages': pages, 'blocks': blocks}
        manifest = encode_manifest(document)
        manifest_artifact = _write_new(output, manifest, root, params['outputDirectoryIdentity'], budget,
                                       max_bytes=MAX_MANIFEST_BYTES)
        return {'engine': 'mineru', 'state': 'ocr-complete', 'output': 'ocr.json',
                'sha256': manifest_artifact['sha256'], 'bytes': manifest_artifact['bytes'],
                'sourceSha256': params['sourceSha256'], 'pageCount': len(pages),
                'quality': quality, 'productionReady': False}
    except OcrError:
        raise
    except MemoryError:
        raise OcrError('MEMORY_LIMIT') from None
    except BaseException:
        _fail()

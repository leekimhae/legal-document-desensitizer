"""Paddle text/boxes mapped into the unchanged bounded OCR artifact contract."""
import json
import math
from numbers import Real
import sys

sys.dont_write_bytecode = True
from desensitizer_core import mineru_ocr as _artifacts
from desensitizer_core import ocr_quality as _quality
from desensitizer_core import paddle_adapter

OcrError = _artifacts.OcrError
POLICY = paddle_adapter.REPO / 'references/paddle/ocr-policy.json'


def _sequence(value):
    # Paddle results contain numpy arrays; conversion happens only after the
    # locked Paddle import, and this module need not import numpy to validate.
    if hasattr(value, 'tolist'):
        value = value.tolist()
    if type(value) not in (list, tuple):
        raise OcrError()
    return value


def normalize_result(result, width, height):
    if (not isinstance(result, dict) or type(width) is not int or type(height) is not int
            or not 1 <= width <= _artifacts.MAX_SIDE or not 1 <= height <= _artifacts.MAX_SIDE):
        raise OcrError()
    texts = _sequence(result.get('rec_texts'))
    polygons = _sequence(result.get('rec_polys'))
    if len(texts) != len(polygons) or len(texts) > _artifacts.MAX_BLOCKS_PER_PAGE:
        raise OcrError()
    blocks = []
    for text, polygon in zip(texts, polygons):
        if type(text) is not str or len(text) > 1000000:
            raise OcrError()
        points = _sequence(polygon)
        if len(points) != 4:
            raise OcrError()
        coordinates = []
        for point in points:
            point = _sequence(point)
            if len(point) != 2 or any(isinstance(v, bool) or not isinstance(v, Real)
                    or not math.isfinite(float(v)) for v in point):
                raise OcrError()
            x, y = map(float, point)
            if not 0 <= x <= width or not 0 <= y <= height:
                raise OcrError()
            coordinates.append((x, y))
        x0, x1 = min(p[0] for p in coordinates), max(p[0] for p in coordinates)
        y0, y1 = min(p[1] for p in coordinates), max(p[1] for p in coordinates)
        if x0 >= x1 or y0 >= y1:
            raise OcrError()
        blocks.append({'type': 'text', 'bbox': [x0/width, y0/height, x1/width, y1/height],
                       'content': text})
    return blocks


def recognize_page(image):
    client = paddle_adapter._client
    if client is None:
        raise OcrError('MODEL_LOAD_FAILED')
    import numpy
    # PaddleX ReadImage expects BGR numpy input. Document transforms are
    # disabled at construction; the polygons therefore refer to this bitmap.
    bitmap = numpy.ascontiguousarray(numpy.asarray(image.convert('RGB'))[:, :, ::-1])
    results = iter(client.predict(bitmap))
    try:
        result = next(results)
    except StopIteration:
        raise OcrError() from None
    try:
        next(results)
    except StopIteration:
        pass
    else:
        raise OcrError()
    return normalize_result(result, image.width, image.height)


def ocr(params, progress):
    try:
        data, output, root = _artifacts._prepare(params, policy_path=POLICY, formats=('pdf', 'docx', 'txt', 'html'))
        production_ready = _artifacts._load_policy(params['sourceSha256'], policy_path=POLICY)
        budget = _artifacts.ArtifactBudget()
        if params['format'] == 'pdf':
            progress('rendering', 50)
            rendered = _artifacts._render_pages(data, root, params['outputDirectoryIdentity'], budget, dpi=300)
            progress('recognizing', 60)
            pages = [page for page, _ in rendered]
            blocks = []
            for page, image in rendered:
                blocks.extend(_artifacts.normalize_blocks(recognize_page(image), page, image, None))
            content = _artifacts._markdown(blocks, len(pages))
        else:
            from desensitizer_core.paddle_documents import MAX_TEXT_MANIFEST, structured_text
            progress('converting', 50)
            text, pages, blocks = structured_text(data, params['format'])
            content = text.encode('utf-8')
        quality = _quality.validate_quality(_quality.build_quality(pages, blocks, [None] * len(blocks), 'LOGPROBS_UNAVAILABLE'),
                                            logical_pages=params['format'] != 'pdf')
        progress('writing', 90)
        markdown = _artifacts._write_new(root / 'document.md', content, root, params['outputDirectoryIdentity'], budget)
        document = {'schemaVersion': 1, 'engine': 'mineru', 'productionReady': production_ready,
            'sourceSha256': params['sourceSha256'], 'pageCount': len(pages),
            'markdown': markdown, 'pages': pages, 'blocks': blocks}
        if params['format'] == 'pdf':
            manifest = _artifacts.encode_manifest(document)
            limit = _artifacts.MAX_MANIFEST_BYTES
        else:
            document['format'] = params['format']
            manifest = json.dumps(document, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
            limit = MAX_TEXT_MANIFEST
            if len(manifest) > limit:
                raise OcrError('DOCUMENT_LIMIT_EXCEEDED')
        artifact = _artifacts._write_new(output, manifest, root, params['outputDirectoryIdentity'], budget, max_bytes=limit)
        return {'engine': 'mineru', 'state': 'ocr-complete', 'output': 'ocr.json',
            'sha256': artifact['sha256'], 'bytes': artifact['bytes'], 'sourceSha256': params['sourceSha256'],
            'pageCount': len(pages), 'quality': quality, 'productionReady': production_ready}
    except (OcrError, paddle_adapter.PaddleError):
        raise
    except MemoryError:
        raise OcrError('MEMORY_LIMIT') from None
    except BaseException:
        raise OcrError() from None

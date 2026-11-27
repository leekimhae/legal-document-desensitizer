"""Private local-document conversion; no path, URI, plugin or client configuration.

The caller owns authorized I/O and must keep returned Markdown in the internal zone.
Use only inside the future confined parser host, never as an Agent-facing API.
"""
from dataclasses import dataclass
from collections import Counter
import hashlib
import importlib
import importlib.machinery
import io
import math
from html.parser import HTMLParser
from pathlib import PurePosixPath
import re
import stat
import sys
import types
import warnings
import zipfile
import unicodedata
from urllib.parse import urlsplit

from .docx_ooxml import docx_to_html
from .markitdown_runtime import RUNTIME, RuntimeIntegrityError, activate_runtime, safe_relative

MAX_INPUT_BYTES = 32 * 1024 * 1024
MAX_OUTPUT_BYTES = 32 * 1024 * 1024
MAX_DOCX_MEMBERS = 2048
MAX_DOCX_EXPANDED = 64 * 1024 * 1024
MAX_DOCX_RATIO = 200
ADAPTER_VERSION = "markitdown-0.1.7/c10-ooxml-v1"
FORMATS = ("docx", "txt", "html", "pdf")
_NAMESPACE = "_case_markitdown_017"


def _load_converters():
    # Upstream __init__ imports every converter, Magika and ONNX. Do not execute it.
    # Private package namespaces retain relative imports of the unmodified, pinned sources.
    for suffix, directory in [("", "markitdown"), (".converters", "markitdown/converters")]:
        name = _NAMESPACE + suffix
        if name not in sys.modules:
            package = types.ModuleType(name)
            package.__path__ = [str(RUNTIME / directory)]
            package.__package__ = name
            package.__spec__ = importlib.machinery.ModuleSpec(name, loader=None, is_package=True)
            sys.modules[name] = package
    stream_info = importlib.import_module(_NAMESPACE + "._stream_info").StreamInfo
    classes = {}
    for kind, module, name in [("txt", "_plain_text_converter", "PlainTextConverter"),
                              ("html", "_html_converter", "HtmlConverter"),
                              ("pdf", "_pdf_converter", "PdfConverter")]:
        classes[kind] = getattr(importlib.import_module(_NAMESPACE + ".converters." + module), name)
    return stream_info, classes


class AdapterError(Exception):
    def __init__(self, code="DOCUMENT_CONVERSION_FAILED"):
        self.code = code
        super().__init__(code)


@dataclass(frozen=True)
class ConversionResult:
    markdown: str
    format: str
    source_sha256: str
    adapter_version: str = ADAPTER_VERSION
    pdf_quality: dict | None = None
    mineru_request: dict | None = None


def _text_quality(text):
    compact = ''.join(c for c in text if not c.isspace())
    if len(compact) > 1_000_000:
        raise AdapterError('DOCUMENT_LIMIT_EXCEEDED')
    bad = sum(c == '\ufffd' or unicodedata.category(c) in ('Cc', 'Cf', 'Cs', 'Co', 'Cn') for c in compact)
    bad += sum(len(match.group()) for match in re.finditer(r'\(cid:\d+\)', compact))
    bad = min(bad, len(compact))
    reasons = []
    if compact and (bad * 100 >= len(compact) * 2 or
                    (len(compact) >= 20 and sum(c.isalnum() for c in compact) * 100 < len(compact) * 30)):
        reasons.append('GARBLED_TEXT')
    if len(compact) >= 40 and max(Counter(compact).values()) * 100 >= len(compact) * 60:
        reasons.append('REPEATED_GLYPHS')
    return len(compact), bad, reasons


def _pdf_page_metric(page, number):
    text = page.extract_text() or ''
    count, bad, reasons = _text_quality(text)
    area = float(page.width) * float(page.height)
    if not 0 < area < 1e12:
        raise AdapterError('INVALID_PDF')
    image_area = sum(max(0, min(float(image['x1']), float(page.width)) - max(0, float(image['x0']))) *
                     max(0, min(float(image['bottom']), float(page.height)) - max(0, float(image['top'])))
                     for image in page.images)
    coverage = min(1000, max(0, round(image_area / area * 1000)))
    if not count and (page.images or page.curves or page.lines or page.rects):
        reasons.append('NO_TEXT_LAYER')
    elif 0 < count < 12:
        reasons.append('SPARSE_TEXT')
    if coverage >= 650:
        reasons.append('IMAGE_DOMINANT')
    return {'page': number, 'chars': count, 'badChars': bad,
            'imageCoveragePermille': coverage, 'reasons': sorted(set(reasons))}


def _sample_page_numbers(page_count):
    if type(page_count) is not int or not 1 <= page_count <= 200:
        raise AdapterError('DOCUMENT_LIMIT_EXCEEDED')
    values = (1, math.ceil(page_count / 4), math.ceil(page_count / 2),
              math.ceil(3 * page_count / 4), page_count)
    return sorted(set(values))


def _inspect_pdf(data, sampled=False):
    import pdfplumber
    from pdfminer.pdfdocument import PDFPasswordIncorrect
    try:
        with pdfplumber.open(io.BytesIO(data)) as document:
            if getattr(document.doc, 'encryption', None):
                raise AdapterError('PDF_ENCRYPTED')
            if not 0 < len(document.pages) <= 200:
                raise AdapterError('DOCUMENT_LIMIT_EXCEEDED')
            numbers = _sample_page_numbers(len(document.pages)) if sampled else range(1, len(document.pages) + 1)
            pages = []
            for number in numbers:
                page = document.pages[number - 1]
                try:
                    pages.append(_pdf_page_metric(page, number))
                finally:
                    close = getattr(page, 'close', None)
                    if close:
                        close()
            if sampled and not sum(page['chars'] for page in pages) and not any(page['reasons'] for page in pages):
                pages[0]['reasons'].append('NO_TEXT_LAYER')
            return len(document.pages), pages
    except AdapterError:
        raise
    except PDFPasswordIncorrect:
        raise AdapterError('PDF_ENCRYPTED') from None
    except Exception:
        raise AdapterError('INVALID_PDF') from None


def _pdf_quality(data):
    page_count, pages = _inspect_pdf(data)
    report = {'policyVersion': 'pdf-text-v1', 'pageCount': page_count,
              'totalChars': sum(page['chars'] for page in pages), 'reasons': [], 'pages': pages}
    for page in pages:
        report['reasons'].extend(page['reasons'])
    if not report['totalChars']:
        report['reasons'].append('NO_TEXT_LAYER')
    report['reasons'] = sorted(set(report['reasons']))
    return report


def sample_pdf(data: bytes):
    if type(data) is not bytes or not data or not data.startswith(b'%PDF-'):
        raise AdapterError('INVALID_DOCUMENT')
    if len(data) > MAX_INPUT_BYTES:
        raise AdapterError('DOCUMENT_LIMIT_EXCEEDED')
    try:
        activate_runtime()
        page_count, pages = _inspect_pdf(data, sampled=True)
        reasons = sorted({reason for page in pages for reason in page['reasons']})
        preferred = 'mineru' if any(reason in {'NO_TEXT_LAYER', 'SPARSE_TEXT', 'GARBLED_TEXT',
                                                'REPEATED_GLYPHS', 'IMAGE_DOMINANT'} for reason in reasons) else 'markitdown'
        return {'policyVersion': 'pdf-route-v1', 'pageCount': page_count,
                'totalChars': sum(page['chars'] for page in pages),
                'samplePages': [page['page'] for page in pages], 'pages': pages,
                'reasons': reasons, 'preferredEngine': preferred,
                'sourceSha256': hashlib.sha256(data).hexdigest()}
    except AdapterError:
        raise
    except RuntimeIntegrityError:
        raise AdapterError('MARKITDOWN_RUNTIME_INTEGRITY') from None
    except Exception:
        raise AdapterError('INVALID_PDF') from None


def _handoff(data, quality):
    source = hashlib.sha256(data).hexdigest()
    request = {'schemaVersion': 1, 'engine': 'mineru', 'state': 'pending-runtime',
               'sourceSha256': source, 'quality': quality}
    return ConversionResult('', 'pdf', source, pdf_quality=quality, mineru_request=request)


class _HtmlPreflight(HTMLParser):
    """Read real meta elements, ignoring comments; bound parser nesting."""
    VOID = frozenset('area base br col embed hr img input link meta param source track wbr'.split())

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.charsets = []
        self.stack = []

    def handle_starttag(self, tag, attrs):
        if tag == 'meta':
            attributes = dict(attrs)
            self.charsets.extend(value for name, value in attrs if name == 'charset' and value)
            if attributes.get('http-equiv', '').lower() == 'content-type':
                for charset in re.findall(r'charset\s*=\s*[\"\']?([^\s;\"\']+)',
                                          attributes.get('content', ''), flags=re.I):
                    self.charsets.append(charset)
        if tag not in self.VOID:
            self.stack.append(tag)
            if len(self.stack) > 128:
                raise AdapterError('DOCUMENT_LIMIT_EXCEEDED')

    def handle_endtag(self, tag):
        if tag in self.stack:
            del self.stack[len(self.stack) - 1 - self.stack[::-1].index(tag):]

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)


def _decode_text(data: bytes, format: str) -> str:
    # No statistical charset guessing: UTF-16 needs a BOM, legacy HTML needs a meta.
    if data.startswith((b'\xff\xfe\x00\x00', b'\x00\x00\xfe\xff')):
        raise AdapterError('UNSUPPORTED_TEXT_ENCODING')
    bom = ('utf-16-le' if data.startswith(b'\xff\xfe') else
           'utf-16-be' if data.startswith(b'\xfe\xff') else
           'utf-8' if data.startswith(b'\xef\xbb\xbf') else None)
    codec = 'utf-16' if bom and bom.startswith('utf-16') else 'utf-8-sig'
    try:
        if format == 'html':
            probe = _HtmlPreflight()
            probe.feed(data.decode(codec) if bom else data.decode('latin-1'))
            probe.close()
            aliases = {'utf-8': 'utf-8', 'utf8': 'utf-8', 'utf-16': 'utf-16',
                       'utf-16le': 'utf-16-le', 'utf-16-le': 'utf-16-le',
                       'utf-16be': 'utf-16-be', 'utf-16-be': 'utf-16-be',
                       'gb18030': 'gb18030', 'gbk': 'gb18030', 'gb2312': 'gb18030'}
            declared = set()
            for label in probe.charsets:
                encoding = aliases.get(label.strip().lower())
                if encoding is None or (encoding.startswith('utf-16') and
                        (bom not in ('utf-16-le', 'utf-16-be') or encoding not in ('utf-16', bom))):
                    raise AdapterError('UNSUPPORTED_TEXT_ENCODING')
                declared.add(bom if encoding.startswith('utf-16') else encoding)
            if len(declared) > 1 or (bom and declared and bom not in declared):
                raise AdapterError('UNSUPPORTED_TEXT_ENCODING')
            if declared and not bom:
                codec = declared.pop()
        decoded = data.decode(codec, errors='strict')
    except UnicodeError:
        raise AdapterError('UNSUPPORTED_TEXT_ENCODING') from None
    if any(ord(c) < 32 and c not in '\t\r\n\f' for c in decoded):
        raise AdapterError('INVALID_DOCUMENT')
    return decoded.replace('\r\n', '\n').replace('\r', '\n')


def _preflight_docx(data: bytes):
    from defusedxml.ElementTree import fromstring
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        members = archive.infolist()
        if len(members) > MAX_DOCX_MEMBERS:
            raise AdapterError("DOCUMENT_LIMIT_EXCEEDED")
        names, files, total = set(), set(), 0
        for member in members:
            safe_relative(member.orig_filename.rstrip("/"))
            name = safe_relative(member.filename.rstrip("/"))
            key = name.casefold()
            mode = member.external_attr >> 16
            if (key in names or stat.S_ISLNK(mode) or member.flag_bits & 1
                    or stat.S_IFMT(mode) not in (0, stat.S_IFREG, stat.S_IFDIR)
                    or key.endswith(("vbaproject.bin", ".exe", ".dll"))):
                raise AdapterError("UNSAFE_DOCX_CONTAINER")
            names.add(key)
            if not member.is_dir():
                files.add(key)
            total += member.file_size
            if (total > MAX_DOCX_EXPANDED or member.file_size > 16 * 1024 * 1024
                    or member.file_size > max(member.compress_size, 1) * MAX_DOCX_RATIO):
                raise AdapterError("DOCUMENT_LIMIT_EXCEEDED")
        for name in names:
            if any(p.as_posix() in files for p in PurePosixPath(name).parents if str(p) != "."):
                raise AdapterError("UNSAFE_DOCX_CONTAINER")
        if not {"[content_types].xml", "_rels/.rels", "word/document.xml"}.issubset(files):
            raise AdapterError("INVALID_DOCUMENT")
        # Validate every XML part before upstream's memory-based ZIP preprocessing.
        for member in members:
            if member.filename.lower().endswith((".xml", ".rels")):
                root = fromstring(archive.read(member), forbid_dtd=True)
                if member.filename.lower().startswith('word/'):
                    namespace = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
                    unsupported = {namespace + tag for tag in
                                   ('ins', 'del', 'moveFrom', 'moveTo', 'gridSpan', 'vMerge', 'altChunk')}
                    if any(element.tag in unsupported for element in root.iter()):
                        raise AdapterError('UNSUPPORTED_DOCX_STRUCTURE')
                    if member.filename == 'word/document.xml' and not any(
                            (element.tag == namespace + 't' and (element.text or '').strip()) or
                            element.tag in (namespace + 'drawing', namespace + 'pict', namespace + 'object')
                            for element in root.iter()):
                        raise AdapterError('EMPTY_DOCUMENT')
                if member.filename.lower().endswith(".rels"):
                    for relation in root:
                        if relation.get("TargetMode") == "External":
                            if (not relation.get("Type", "").endswith("/hyperlink") or
                                    urlsplit(relation.get('Target', '')).scheme.lower()
                                    not in ('https', 'http', 'mailto')):
                                raise AdapterError("EXTERNAL_RESOURCE_DENIED")


def convert_document(data: bytes, format: str) -> ConversionResult:
    if type(format) is not str or format not in FORMATS:
        raise AdapterError("FORMAT_NOT_ALLOWED")
    if type(data) is not bytes or not data:
        raise AdapterError("INVALID_DOCUMENT")
    if len(data) > MAX_INPUT_BYTES:
        raise AdapterError("DOCUMENT_LIMIT_EXCEEDED")
    try:
        activate_runtime()
        StreamInfo, converters = _load_converters()
        charset = None
        quality = None
        conversion_data = data
        converter_format = format
        if format == "docx":
            _preflight_docx(data)
            html_text = docx_to_html(data)
            conversion_data = html_text.encode('utf-8')
            charset = 'utf-8'
            converter_format = 'html'
        elif format == "pdf":
            if not data.startswith(b"%PDF-"):
                raise AdapterError("INVALID_DOCUMENT")
            quality = _pdf_quality(data)
            if quality['reasons']:
                return _handoff(data, quality)
        else:
            if data.startswith((b"PK\x03\x04", b"%PDF-", b"\xd0\xcf\x11\xe0")):
                raise AdapterError("INVALID_DOCUMENT")
            decoded = _decode_text(data, format)
            # Canonical bytes prevent BeautifulSoup from guessing/replacing characters.
            conversion_data = decoded.encode('utf-8')
            charset = 'utf-8'
        converter = converters[converter_format]()
        info = StreamInfo(extension="." + converter_format, charset=charset)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            try:
                result = converter.convert(io.BytesIO(conversion_data), info, strict=True)
            except Exception:
                if quality is None:
                    raise
                quality['reasons'] = ['MARKITDOWN_FAILED']
                return _handoff(data, quality)
        if not isinstance(result.markdown, str):
            raise AdapterError()
        if len(result.markdown.encode("utf-8")) > MAX_OUTPUT_BYTES:
            raise AdapterError("DOCUMENT_LIMIT_EXCEEDED")
        if format != 'pdf' and not result.markdown.strip():
            raise AdapterError('EMPTY_DOCUMENT')
        if quality is not None:
            count, _, reasons = _text_quality(result.markdown)
            # Recheck the final output: a good source layer does not guarantee conversion retained it.
            if count < quality['totalChars'] * 0.7:
                reasons.append('TEXT_LOSS')
            if reasons:
                quality['reasons'] = sorted(set(reasons))
                return _handoff(data, quality)
        return ConversionResult(result.markdown, format, hashlib.sha256(data).hexdigest(), pdf_quality=quality)
    except AdapterError:
        raise
    except RuntimeIntegrityError:
        raise AdapterError("MARKITDOWN_RUNTIME_INTEGRITY") from None
    except Exception:
        # Upstream exceptions can contain document text, paths and parser details.
        raise AdapterError() from None

"""Bounded source checks shared by the text parser and the isolated review worker."""
import codecs
from html.parser import HTMLParser
import io
import re
import stat
import zipfile
from xml.etree import ElementTree as ET

_CONTROL = re.compile(r'[\x00-\x08\x0b\x0e-\x1f]')


class DocumentSourceError(ValueError):
    pass


class _BoundedTree(ET.TreeBuilder):
    def __init__(self):
        super().__init__()
        self.depth = 0
        self.count = 0

    def start(self, tag, attrs):
        self.depth += 1
        self.count += 1
        if self.depth > 128 or self.count > 500_000:
            raise ValueError('DOCUMENT_LIMIT_EXCEEDED')
        return super().start(tag, attrs)

    def end(self, tag):
        self.depth -= 1
        return super().end(tag)

    def doctype(self, name, pubid, system):
        raise ValueError('UNSAFE_DOCX_CONTAINER')


def _validate_archive(archive, *, main_xml_limit=16 * 1024**2):
    infos = archive.infolist()
    if len(infos) > 2048 or sum(info.file_size for info in infos) > max(64 * 1024**2, main_xml_limit):
        raise ValueError('DOCUMENT_LIMIT_EXCEEDED')
    names = set()
    required_parts = {'[content_types].xml', '_rels/.rels', 'word/document.xml'}
    for info in infos:
        raw = info.orig_filename
        name = raw.removesuffix('/')
        mode = stat.S_IFMT(info.external_attr >> 16)
        # Some Word writers mix separators in empty ZIP directory markers.
        # Normalize only their validation key. File lookups keep their literal names.
        if (raw.endswith('/') and mode == stat.S_IFDIR
                and info.file_size == info.compress_size == info.CRC == 0):
            name = name.replace('\\', '/')
        key = name.casefold()
        if (key in names or info.flag_bits & 1 or mode not in (0, stat.S_IFREG, stat.S_IFDIR)
                or any(c in name for c in ('\\', ':', '\0'))
                or any(part in ('', '.', '..') for part in name.split('/'))
                or key.endswith(('vbaproject.bin', '.exe', '.dll'))):
            raise ValueError('UNSAFE_DOCX_CONTAINER')
        names.add(key)
        if not raw.endswith('/') and mode != stat.S_IFDIR:
            required_parts.discard(key)
        part_limit = main_xml_limit if raw == 'word/document.xml' else 16 * 1024**2
        # Restore validates the main XML's absolute size and its bounded tree.
        # A generated document can contain long, highly compressible text.
        ratio_limit = part_limit if part_limit > 16 * 1024**2 else max(info.compress_size, 1) * 200
        if info.file_size > min(part_limit, ratio_limit):
            raise ValueError('DOCUMENT_LIMIT_EXCEEDED')
    if required_parts:
        raise ValueError('INVALID_DOCUMENT')


def _load_xml(archive, name):
    try:
        raw = archive.read(name)
    except KeyError:
        return None
    return ET.fromstring(raw, parser=ET.XMLParser(target=_BoundedTree()))


def has_image_source(data):
    """Inspect Word parts, including headers and external images, without resolving links."""
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        _validate_archive(archive)
        for name in archive.namelist():
            part = name.casefold()
            if not part.startswith('word/') or part.endswith('/'):
                continue
            if part.startswith(('word/media/', 'word/embeddings/')):
                return True
            if part.endswith('.rels'):
                if any(rel.get('Type', '').rsplit('/', 1)[-1].lower() in ('image', 'oleobject', 'package')
                       for rel in _load_xml(archive, name)):
                    return True
            elif part.endswith('.xml'):
                for element in _load_xml(archive, name).iter():
                    tag = element.tag.rsplit('}', 1)[-1].lower()
                    if tag in ('blip', 'bindata', 'oleobject'):
                        return True
                    if tag in ('imagedata', 'fill', 'image') and any(
                            key.rsplit('}', 1)[-1].lower() in ('id', 'relid', 'href', 'src', 'embed', 'link') and value
                            for key, value in element.attrib.items()):
                        return True
        return False


class _MetaCharset(HTMLParser):
    def __init__(self):
        super().__init__()
        self.encodings = set()

    def handle_starttag(self, tag, attrs):
        if tag != 'meta':
            return
        attrs = dict(attrs)
        name = attrs.get('charset')
        if not name and (attrs.get('http-equiv') or '').lower() == 'content-type':
            match = re.search(r'charset\s*=\s*["\']?([^\s;"\']+)', attrs.get('content') or '', re.I)
            name = match.group(1) if match else None
        if name:
            try:
                encoding = codecs.lookup(name.strip()).name
            except LookupError:
                raise DocumentSourceError('UNSUPPORTED_TEXT_ENCODING') from None
            if encoding == 'gb2312':
                encoding = 'gbk'
            if encoding not in ('utf-8', 'utf-16', 'utf-16-le', 'utf-16-be', 'gb18030', 'gbk'):
                raise DocumentSourceError('UNSUPPORTED_TEXT_ENCODING')
            self.encodings.add(encoding)


def decode_text(data, fmt):
    if data.startswith((b'PK\x03\x04', b'%PDF-', b'\xd0\xcf\x11\xe0')):
        raise DocumentSourceError('DOCUMENT_CONVERSION_FAILED')
    if data.startswith((codecs.BOM_UTF32_BE, codecs.BOM_UTF32_LE)):
        raise DocumentSourceError('UNSUPPORTED_TEXT_ENCODING')
    bom = None
    for mark, name in [(codecs.BOM_UTF8,'utf-8'), (codecs.BOM_UTF16_LE,'utf-16-le'), (codecs.BOM_UTF16_BE,'utf-16-be')]:
        if data.startswith(mark):
            bom = name
            data = data[len(mark):]
            break
    try:
        codec = bom
        if fmt == 'html':
            probe = _MetaCharset()
            # The HTML encoding declaration belongs in the document preamble.
            sample = data[:8192]
            probe.feed(sample.decode(bom or 'latin-1', errors='ignore'))
            declared = probe.encodings
            if len(declared) > 1:
                raise DocumentSourceError('UNSUPPORTED_TEXT_ENCODING')
            if declared:
                name = declared.pop()
                if name.startswith('utf-16') and not bom or bom and name not in (bom, 'utf-16' if bom.startswith('utf-16') else bom):
                    raise DocumentSourceError('UNSUPPORTED_TEXT_ENCODING')
                codec = bom or name
        if codec:
            text = data.decode(codec)
        else:
            try:
                text = data.decode('utf-8')
            except UnicodeDecodeError:
                text = data.decode('gb18030')  # GBK is a subset.
    except UnicodeError:
        raise DocumentSourceError('UNSUPPORTED_TEXT_ENCODING') from None
    if _CONTROL.search(text):
        raise DocumentSourceError('DOCUMENT_CONVERSION_FAILED')
    return text.replace('\r\n', '\n').replace('\r', '\n')


class _VisualReferences(HTMLParser):
    """A scan may be an image, embedded page or CSS resource. Never resolve it."""
    css_resource = re.compile(r'url\s*\(|image(?:-set)?\s*\(|@import|\\', re.I)

    def __init__(self):
        super().__init__()
        self.found = False
        self.in_style = False

    def handle_starttag(self, tag, attrs):
        self.in_style = tag == 'style'
        values = dict(attrs)
        if (tag in ('img', 'picture', 'svg', 'canvas', 'iframe', 'object', 'embed', 'video')
                or tag == 'input' and (values.get('type') or '').lower() == 'image'
                or tag == 'link' and 'stylesheet' in (values.get('rel') or '').lower().split()
                or any(key == 'background' and value or key == 'style' and self.css_resource.search(value or '')
                       for key, value in attrs)):
            self.found = True

    def handle_endtag(self, tag):
        if tag == 'style':
            self.in_style = False

    def handle_data(self, data):
        if self.in_style and self.css_resource.search(data):
            self.found = True


def requires_image_review(data, fmt):
    if fmt == 'docx':
        return has_image_source(data)
    if fmt != 'html':
        raise ValueError('INVALID_DOCUMENT')
    parser = _VisualReferences()
    parser.feed(decode_text(data, fmt))
    parser.close()
    return parser.found

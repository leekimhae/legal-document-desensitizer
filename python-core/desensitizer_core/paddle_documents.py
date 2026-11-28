"""Standard-library conversion for native-text formats in the Paddle worker."""
import codecs
from html.parser import HTMLParser
import re
from xml.etree.ElementTree import ParseError
from zipfile import BadZipFile

from .docx_ooxml import docx_to_html
from .mineru_ocr import OcrError, MAX_ARTIFACT_BYTES
from .ocr_quality import MAX_BLOCKS_PER_PAGE, MAX_LOGICAL_PAGE_CHARS, MAX_PAGES, MAX_TEXT_CHARS

MAX_TEXT_MANIFEST = 64 * 1024**2
_SPACE = re.compile(r'[ \r\n\t\f]+')
_CONTROL = re.compile(r'[\x00-\x08\x0b\x0e-\x1f]')
_HEADINGS = {f'h{i}' for i in range(1, 7)}
_BLOCK = {'address','article','aside','blockquote','caption','dd','div','dl','dt','fieldset','figcaption',
          'figure','footer','form','header','hr','main','nav','p','pre','section','ul','ol','li'} | _HEADINGS
_HIDDEN = {'head','script','style','template','noscript','iframe','object','svg','math','title'}
_VOID = {'area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr'}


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
                raise OcrError('UNSUPPORTED_TEXT_ENCODING') from None
            if encoding == 'gb2312':
                encoding = 'gbk'
            if encoding not in ('utf-8', 'utf-16', 'utf-16-le', 'utf-16-be', 'gb18030', 'gbk'):
                raise OcrError('UNSUPPORTED_TEXT_ENCODING')
            self.encodings.add(encoding)


def _decode(data, fmt):
    if data.startswith((b'PK\x03\x04', b'%PDF-', b'\xd0\xcf\x11\xe0')):
        raise OcrError('DOCUMENT_CONVERSION_FAILED')
    if data.startswith((codecs.BOM_UTF32_BE, codecs.BOM_UTF32_LE)):
        raise OcrError('UNSUPPORTED_TEXT_ENCODING')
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
                raise OcrError('UNSUPPORTED_TEXT_ENCODING')
            if declared:
                name = declared.pop()
                if name.startswith('utf-16') and not bom or bom and name not in (bom, 'utf-16' if bom.startswith('utf-16') else bom):
                    raise OcrError('UNSUPPORTED_TEXT_ENCODING')
                codec = bom or name
        if codec:
            text = data.decode(codec)
        else:
            try:
                text = data.decode('utf-8')
            except UnicodeDecodeError:
                text = data.decode('gb18030')  # GBK is a subset.
    except UnicodeError:
        raise OcrError('UNSUPPORTED_TEXT_ENCODING') from None
    if _CONTROL.search(text):
        raise OcrError('DOCUMENT_CONVERSION_FAILED')
    return text.replace('\r\n', '\n').replace('\r', '\n')


class _Blocks(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.parts = []
        self.blocks = []
        self.kind = 'paragraph'
        self.hidden = 0
        self.rows = None
        self.table_depth = 0
        self.cells = None
        self.prefix = ''
        self.lists = []

    def _flush(self):
        value = ''.join(self.parts).strip()
        self.parts.clear()
        if value:
            self.blocks.append((self.kind, self.prefix + value))
        self.kind, self.prefix = 'paragraph', ''

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        hidden = bool(self.hidden or tag in _HIDDEN or 'hidden' in attrs or attrs.get('aria-hidden') == 'true')
        if tag not in _VOID:
            if len(self.stack) >= 128:
                raise OcrError('DOCUMENT_LIMIT_EXCEEDED')
            self.stack.append((tag, hidden, attrs))
            if hidden:
                self.hidden += 1
        if hidden:
            return
        if tag == 'br':
            self.parts.append('  \n' if self.rows is None else '\n')
        elif tag == 'img' and attrs.get('alt'):
            self.parts.append(attrs['alt'])
        elif tag == 'table':
            self.table_depth += 1
            if self.table_depth == 1:
                self._flush()
                self.rows = []
            else:
                self.parts.append(' ')
        elif self.table_depth > 1:
            if tag in ('th','td','p','div'):
                self.parts.append(' ')
        elif self.rows is not None:
            if tag == 'tr':
                self.cells = []
            elif tag in ('td','th') and self.cells is None:
                self.cells = []
            elif tag in ('p','div') and self.parts:
                self.parts.append('\n')
        elif tag in _BLOCK:
            self._flush()
            if tag in _HEADINGS:
                self.kind, self.prefix = 'heading', '#' * int(tag[1]) + ' '
            elif tag in ('ol','ul'):
                self.lists.append(0 if tag == 'ol' else None)
            elif tag == 'li':
                self.kind = 'list-item'
                self.prefix = '* '
                if self.lists and self.lists[-1] is not None:
                    self.lists[-1] += 1
                    self.prefix = f'{self.lists[-1]}. '

    def handle_endtag(self, tag):
        if not any(frame[0] == tag for frame in reversed(self.stack)):
            return
        while self.stack:
            element, hidden, attrs = self.stack.pop()
            if hidden:
                self.hidden -= 1
            else:
                self._end(element, attrs)
            if element == tag:
                return

    def _end(self, tag, attrs):
        if self.table_depth > 1:
            if tag == 'table':
                self.table_depth -= 1
                self.parts.append(' ')
            return
        if self.rows is not None:
            if tag in ('td', 'th') and self.cells is not None:
                self.cells.append(''.join(self.parts).strip().replace('|', '\\|').replace('\n', ' '))
                span = attrs.get('colspan') or '1'
                if re.fullmatch(r'[1-9][0-9]?', span) or span == '100':
                    self.cells.extend([''] * (int(span) - 1))
                self.parts.clear()
            elif tag == 'tr' and self.cells is not None:
                self.rows.append(self.cells)
                self.cells = None
            elif tag == 'table':
                self.table_depth = 0
                rows = self.rows
                self.rows = self.cells = None
                if rows and any(cell for row in rows for cell in row):
                    rows.insert(1, ['---'] * len(rows[0]))
                    table = '\n'.join('| ' + ' | '.join(row) + ' |' for row in rows)
                    self.blocks.append(('table', table))
        elif tag in _BLOCK:
            self._flush()
            if tag in ('ol','ul') and self.lists:
                self.lists.pop()

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data if any(tag == 'pre' for tag, _, _ in self.stack) else _SPACE.sub(' ', data))

    def finish(self):
        self.close()
        while self.stack:
            self.handle_endtag(self.stack[-1][0])
        self._flush()
        return self.blocks


def structured_text(data, fmt):
    if fmt == 'txt':
        markdown = _decode(data, fmt)
        # TXT has no pagination. Preserve exact spacing, including final newlines.
        parts = [('paragraph', markdown)]
    elif fmt in ('html','docx'):
        try:
            html = docx_to_html(data) if fmt == 'docx' else _decode(data, fmt)
            parser = _Blocks()
            parser.feed(html)
            parts = parser.finish()
        except (ValueError, KeyError, BadZipFile, ParseError, RuntimeError, NotImplementedError) as error:
            code = 'DOCUMENT_LIMIT_EXCEEDED' if error.args == ('DOCUMENT_LIMIT_EXCEEDED',) else 'DOCUMENT_CONVERSION_FAILED'
            raise OcrError(code) from None
        strings = []
        previous = None
        for kind, value in parts:
            if strings:
                same_list = kind == previous == 'list-item' and strings[-1].startswith('* ') == value.startswith('* ')
                strings.append('\n' if same_list else '\n\n')
            strings.append(value)
            previous = kind
        markdown = ''.join(strings)
    else:
        raise OcrError('DOCUMENT_CONVERSION_FAILED')
    if not markdown.strip():
        raise OcrError('DOCUMENT_CONVERSION_FAILED')
    if len(markdown.encode('utf-8')) > MAX_ARTIFACT_BYTES:
        raise OcrError('DOCUMENT_LIMIT_EXCEEDED')
    blocks = []
    page, count, size = 1, 0, 0
    for kind, text in parts:
        for offset in range(0, len(text), MAX_TEXT_CHARS):
            chunk = text[offset:offset + MAX_TEXT_CHARS]
            if count >= MAX_BLOCKS_PER_PAGE or size + len(chunk) > MAX_LOGICAL_PAGE_CHARS:
                page, count, size = page + 1, 0, 0
            if page > MAX_PAGES:
                raise OcrError('DOCUMENT_LIMIT_EXCEEDED')
            blocks.append({'page': page, 'kind': kind, 'text': chunk})
            count += 1
            size += len(chunk)
    return markdown, [{'page': index} for index in range(1, page + 1)], blocks

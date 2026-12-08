"""Bounded, stdlib-only Word output. Rebuild an allowlisted editable OOXML package.
Never copy relationships, fields, macros, drawings, embedded objects or foreign XML.
The caller preflights the prepared visible text; render must equal that exact result.
"""
from pathlib import Path
import base64
import io
import json
import re
import sys
import zipfile
from xml.etree import ElementTree as E

if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from desensitizer_core.document_sources import _load_xml, _validate_archive
from desensitizer_core.docx_ooxml import W, W_NS, _bool_prop, _parse_styles, _heading_level

E.register_namespace('w', W_NS)
LIMIT = 32 * 1024**2
WIRE_LIMIT = 256 * 1024**2
DOCUMENT_XML_LIMIT = 128 * 1024**2
TOKEN = re.compile(r'【[^【】\n\u2028\u2029]{1,26}】')
PROPS = set(('pPr rPr pStyle rStyle numPr ilvl numId jc spacing ind keepNext keepLines '
             'pageBreakBefore outlineLvl b bCs i iCs u strike color sz szCs rFonts vertAlign '
             'tblPr tblW tblBorders top left bottom right insideH insideV tblLayout '
             'tblGrid gridCol trPr tblHeader tcPr tcW gridSpan vMerge shd vAlign tabs tab').split())
ATTRS = set(('val ascii hAnsi eastAsia cs hint before after line lineRule left right firstLine '
             'hanging w type sz space color fill numId ilvl pos leader').split())


def el(tag, parent=None, **attrs):
    result = E.Element(W + tag, {W + k: str(v) for k, v in attrs.items()})
    if parent is not None:
        parent.append(result)
    return result


def xml(node):
    return E.tostring(node, encoding='unicode')


def clean_prop(node):
    if node.tag.removeprefix(W) not in PROPS:
        return None
    out = E.Element(node.tag)
    for k, v in node.attrib.items():
        if k.startswith(W) and k.removeprefix(W) in ATTRS and len(v) <= 100:
            out.set(k, v)
    for child in node:
        safe = clean_prop(child)
        if safe is not None:
            out.append(safe)
    return out


def inline(parent, text, bold=False, italic=False):
    r = el('r', parent)
    if bold or italic:
        props = el('rPr', r)
        if bold:
            el('b', props)
        if italic:
            el('i', props)
    t = el('t', r)
    t.set('{http://www.w3.org/XML/1998/namespace}space', 'preserve')
    t.text = text


def md_inline(parent, text):
    # Common strong/emphasis and inline code; unsupported HTML remains inert text.
    for part in re.split(r'(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*]+\*)', text):
        if not part:
            continue
        strong = part.startswith(('**', '__')) and len(part) > 4
        italic = not strong and part.startswith('*') and part.endswith('*') and len(part) > 2
        value = part[2:-2] if strong else part[1:-1] if italic or part.startswith('`') else part
        inline(parent, value, strong, italic)


def paragraph(body, value='', heading=None, number=None, markdown=True):
    p = el('p', body)
    if heading or number:
        props = el('pPr', p)
        if heading:
            el('pStyle', props, val=f'Heading{heading}')
        if number:
            np = el('numPr', props)
            el('ilvl', np, val=0)
            el('numId', np, val=number)
    (md_inline if markdown else inline)(p, value)
    return p


def markdown_body(text, plain=False):
    body = el('body')
    lines = text.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    i = 0
    def cells(line):
        return [c.strip().replace('\\|', '|') for c in re.split(r'(?<!\\)\|', line.strip().strip('|'))]
    while i < len(lines):
        line = lines[i]
        if not plain and i + 1 < len(lines) and '|' in line and re.fullmatch(r'\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*', lines[i + 1]):
            tbl = el('tbl', body)
            pr = el('tblPr', tbl)
            el('tblW', pr, w=5000, type='pct')
            borders = el('tblBorders', pr)
            for edge in ('top', 'left', 'bottom', 'right', 'insideH', 'insideV'):
                el(edge, borders, val='single', sz=4, color='B7B7B7')
            rows = [cells(line)]
            i += 2
            while i < len(lines) and '|' in lines[i] and lines[i].strip():
                rows.append(cells(lines[i]))
                i += 1
            width = max(map(len, rows))
            for index, row in enumerate(rows):
                tr = el('tr', tbl)
                if index == 0:
                    el('tblHeader', el('trPr', tr))
                for value in row + [''] * (width - len(row)):
                    tc = el('tc', tr)
                    paragraph(tc, value)
            continue
        heading = re.match(r'^(#{1,6})\s+(.+?)\s*#*$', line) if not plain else None
        item = re.match(r'^\s*(?:([-+*])|\d+[.)])\s+(.+)$', line) if not plain else None
        if heading:
            paragraph(body, heading[2], heading=len(heading[1]))
        elif item:
            paragraph(body, item[2], number=2 if item[1] else 1)
        else:
            paragraph(body, line, markdown=not plain)
        i += 1
    return body


def safe_body(data):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        _validate_archive(archive, main_xml_limit=DOCUMENT_XML_LIMIT)
        root = _load_xml(archive, 'word/document.xml')
        if root is None:
            raise ValueError('INPUT_FORMAT')
        headings = _parse_styles(archive)
        # Only list numbering definitions, not relationships or embedded resources.
        num = _load_xml(archive, 'word/numbering.xml')
        safe_num = el('numbering')
        if num is not None:
            for child in num:
                if child.tag not in (W + 'abstractNum', W + 'num'):
                    continue
                def numbering(n):
                    local = n.tag.removeprefix(W)
                    if local not in {'abstractNum', 'num', 'abstractNumId', 'multiLevelType', 'lvl', 'start', 'numFmt', 'lvlText', 'lvlJc', 'lvlOverride', 'startOverride'} | PROPS:
                        return None
                    out = E.Element(n.tag, {k: v for k, v in n.attrib.items() if k.startswith(W) and len(v) <= 100})
                    for c in n:
                        value = numbering(c)
                        if value is not None:
                            out.append(value)
                    return out
                safe_num.append(numbering(child))
        styles = _load_xml(archive, 'word/styles.xml')
        safe_styles = []
        if styles is not None:
            for st in styles.findall(W + 'style'):
                if st.get(W + 'type') not in ('paragraph', 'character'):
                    continue
                out = el('style', type=st.get(W + 'type'), styleId=st.get(W + 'styleId', '')[:100])
                for c in st:
                    if c.tag in (W + 'pPr', W + 'rPr'):
                        out.append(clean_prop(c))
                safe_styles.append(xml(out))
        def copy(n, parent):
            tag = n.tag.removeprefix(W)
            if tag in ('del', 'moveFrom', 'drawing', 'object', 'pict', 'instrText'):
                return
            if tag == 'r':
                rp = n.find(W + 'rPr')
                if rp is not None and (_bool_prop(rp, 'vanish') or _bool_prop(rp, 'specVanish')):
                    return
            if tag in ('p', 'r', 't', 'tbl', 'tr', 'tc', 'br', 'cr', 'tab'):
                out = el('br' if tag == 'cr' else tag, parent)
                if tag == 't':
                    out.text = n.text or ''
                    out.set('{http://www.w3.org/XML/1998/namespace}space', 'preserve')
                for child in n:
                    copy(child, out)
                if tag == 'p':
                    level = _heading_level(n.find(W + 'pPr'), headings)
                    if level:
                        pr = out.find(W + 'pPr')
                        if pr is None:
                            pr = el('pPr'); out.insert(0, pr)
                        old = pr.find(W + 'pStyle')
                        if old is not None:
                            pr.remove(old)
                        pr.insert(0, el('pStyle', val=f'Heading{level}'))
                return
            if tag in PROPS:
                parent.append(clean_prop(n))
            elif tag in ('body', 'hyperlink', 'ins', 'moveTo', 'smartTag', 'sdt', 'sdtContent', 'customXml', 'fldSimple'):
                for child in n:
                    copy(child, parent)
        body = el('body')
        original = root.find(W + 'body')
        if original is None:
            raise ValueError('INPUT_FORMAT')
        copy(original, body)
        return body, xml(safe_num), safe_styles


def text_nodes(p):
    return [n for n in p.iter() if n.tag in (W + 't', W + 'br', W + 'tab')]


def node_text(n):
    return n.text or '' if n.tag == W + 't' else '\n' if n.tag == W + 'br' else '\t'


def visible(body):
    return '\n'.join(''.join(node_text(n) for n in text_nodes(p)) for p in body.iter(W + 'p'))


def prepare(kind, source):
    if kind == 'docx':
        try:
            data = base64.b64decode(source, validate=True)
            if len(data) > LIMIT:
                raise OverflowError('FILE_LIMIT')
            body, numbering, styles = safe_body(data)
        except ValueError as error:
            if error.args == ('DOCUMENT_LIMIT_EXCEEDED',):
                raise OverflowError('FILE_LIMIT') from None
            raise
    elif kind in ('md', 'txt'):
        if len(source.encode()) > LIMIT:
            raise OverflowError('FILE_LIMIT')
        body, numbering, styles = markdown_body(source, kind == 'txt'), '', []
    else:
        raise ValueError('INPUT_FORMAT')
    text = visible(body)
    if not text.strip():
        raise ValueError('INPUT_FORMAT')
    if len(text.encode()) > LIMIT:
        raise OverflowError('FILE_LIMIT')
    return {'xml': xml(body), 'numbering': numbering, 'styles': styles, 'text': text}


def render(model, replacements, expected):
    if len(expected.encode()) > LIMIT:
        raise OverflowError('FILE_LIMIT')
    body = E.fromstring(model['xml'])
    for p in body.iter(W + 'p'):
        nodes = text_nodes(p)
        source = ''.join(node_text(n) for n in nodes)
        spans, pos = [], 0
        for n in nodes:
            value = node_text(n)
            spans.append((n, pos, pos + len(value)))
            pos += len(value)
        edits = {}
        index = 0
        for match in TOKEN.finditer(source):
            replacement = replacements.get(match[0])
            if replacement is None:
                continue
            while spans[index][2] <= match.start():
                index += 1
            for position in range(index, len(spans)):
                n, start, end = spans[position]
                if start >= match.end():
                    break
                if n.tag != W + 't':
                    raise ValueError('INPUT_FORMAT')
                a, b = max(0, match.start() - start), min(end - start, match.end() - start)
                edits.setdefault(n, []).append((a, b, replacement if start <= match.start() else ''))
                if end >= match.end():
                    break
        for node, changes in edits.items():
            text = node.text or ''
            parts, cursor = [], 0
            for start, end, value in changes:
                parts.extend((text[cursor:start], value))
                cursor = end
            parts.append(text[cursor:])
            node.text = ''.join(parts)
    if visible(body) != expected:
        raise ValueError('OUTPUT_MISMATCH')
    document = el('document'); document.append(body)
    sect = el('sectPr', body)
    el('pgSz', sect, w=11906, h=16838)
    el('pgMar', sect, top=1440, right=1440, bottom=1440, left=1440, header=720, footer=720, gutter=0)
    styles = el('styles')
    defaults = el('docDefaults', styles)
    rp = el('rPr', el('rPrDefault', defaults))
    el('rFonts', rp, ascii='Calibri', hAnsi='Calibri', eastAsia='宋体')
    el('sz', rp, val=24)
    el('spacing', el('pPr', el('pPrDefault', defaults)), after=120, line=360, lineRule='auto')
    for st in model['styles']:
        s = E.fromstring(st)
        if not re.fullmatch(r'Heading[1-6]', s.get(W + 'styleId', '')):
            styles.append(s)
    for level in range(1, 7):
        s = el('style', styles, type='paragraph', styleId=f'Heading{level}')
        el('name', s, val=f'heading {level}')
        pp = el('pPr', s); el('keepNext', pp); el('outlineLvl', pp, val=level - 1)
        rp = el('rPr', s); el('b', rp); el('rFonts', rp, eastAsia='黑体'); el('sz', rp, val=36 - level * 2)
    numbering = model['numbering'] or default_numbering()
    ct = '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
    for part, kind in [('document', 'document.main'), ('styles', 'styles'), ('numbering', 'numbering')]:
        ct += f'<Override PartName="/word/{part}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.{kind}+xml"/>'
    ct += '</Types>'
    relns = 'http://schemas.openxmlformats.org/package/2006/relationships'
    office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
    rootrels = f'<Relationships xmlns="{relns}"><Relationship Id="rId1" Type="{office}officeDocument" Target="word/document.xml"/></Relationships>'
    rels = f'<Relationships xmlns="{relns}">' + ''.join(f'<Relationship Id="rId{i}" Type="{office}{part}" Target="{part}.xml"/>' for i, part in enumerate(('styles', 'numbering'), 1)) + '</Relationships>'
    # XML 1.0 cannot represent arbitrary control characters from plain text.
    # Reject before the atomic writer sees bytes, never emit an invalid DOCX.
    document_xml = xml(document)
    if len(document_xml.encode()) > DOCUMENT_XML_LIMIT:
        raise OverflowError('FILE_LIMIT')
    E.fromstring(document_xml)
    output = io.BytesIO()
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as archive:
        for path, content in [('[Content_Types].xml', ct), ('_rels/.rels', rootrels), ('word/document.xml', document_xml), ('word/styles.xml', xml(styles)), ('word/numbering.xml', numbering), ('word/_rels/document.xml.rels', rels)]:
            archive.writestr(path, content.encode())
    if output.tell() > LIMIT:
        raise OverflowError('FILE_LIMIT')
    return output.getvalue()


def default_numbering():
    root = el('numbering')
    for num, fmt, text in [(1, 'decimal', '%1.'), (2, 'bullet', '•')]:
        ab = el('abstractNum', root, abstractNumId=num)
        lvl = el('lvl', ab, ilvl=0)
        el('start', lvl, val=1); el('numFmt', lvl, val=fmt); el('lvlText', lvl, val=text)
        el('ind', el('pPr', lvl), left=720, hanging=360)
    for num in (1, 2):
        el('abstractNumId', el('num', root, numId=num), val=num)
    return xml(root)


if __name__ == '__main__':
    try:
        data = sys.stdin.buffer.read(WIRE_LIMIT + 1)
        if len(data) > WIRE_LIMIT:
            raise OverflowError('FILE_LIMIT')
        request = json.loads(data)
        if request['action'] == 'prepare':
            result = json.dumps(prepare(request['kind'], request['source']), ensure_ascii=False).encode()
        else:
            result = render(request['model'], request['replacements'], request['expected'])
        if len(result) > WIRE_LIMIT:
            raise OverflowError('FILE_LIMIT')
        sys.stdout.buffer.write(result)
    except OverflowError:
        sys.exit(2)
    except Exception:
        sys.exit(1)

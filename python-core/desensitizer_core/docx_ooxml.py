"""First-party pure-Python OOXML (DOCX) to HTML converter.

Replaces Python mammoth + cobble with zero third-party dependencies beyond
already-pinned defusedxml, feeding clean HTML into MarkItDown's HtmlConverter.
"""
from html import escape
import io
import re
import zipfile

W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
W = f'{{{W_NS}}}'
R = f'{{{R_NS}}}'

_HEADING_RE = re.compile(r'^(?:heading\s*([1-6])|h([1-6])|title)$', re.IGNORECASE)


def _bool_prop(parent, tag):
    elem = parent.find(W + tag)
    if elem is None:
        return False
    val = elem.get(W + 'val')
    return val is None or val.lower() not in ('0', 'false', 'off')


def _load_xml(archive, name, fromstring):
    try:
        raw = archive.read(name)
    except KeyError:
        return None
    return fromstring(raw, forbid_dtd=True)


def _parse_rels(archive, fromstring):
    rels = {}
    root = _load_xml(archive, 'word/_rels/document.xml.rels', fromstring)
    if root is None:
        return rels
    for rel in root:
        rel_id = rel.get('Id')
        target = rel.get('Target')
        if rel_id and target and rel.get('Type', '').endswith('/hyperlink'):
            rels[rel_id] = target
    return rels


def _parse_styles(archive, fromstring):
    """Map styleId -> heading level (1..6) when style name/id indicates a heading."""
    headings = {}
    root = _load_xml(archive, 'word/styles.xml', fromstring)
    if root is None:
        return headings
    for style in root.findall(W + 'style'):
        style_id = style.get(W + 'styleId') or ''
        name_el = style.find(W + 'name')
        style_name = (name_el.get(W + 'val') if name_el is not None else '') or ''
        for candidate in (style_name, style_id):
            m = _HEADING_RE.match(candidate.strip())
            if m:
                lvl = int(m.group(1) or m.group(2) or '1')
                headings[style_id.lower()] = max(1, min(6, lvl))
                break
    return headings


def _parse_numbering(archive, fromstring):
    """Map (numId, ilvl) -> 'ul' | 'ol'."""
    abstract_fmts = {}
    num_to_abstract = {}
    root = _load_xml(archive, 'word/numbering.xml', fromstring)
    if root is None:
        return {}
    for ab in root.findall(W + 'abstractNum'):
        ab_id = ab.get(W + 'abstractNumId')
        if ab_id is None:
            continue
        for lvl in ab.findall(W + 'lvl'):
            ilvl = lvl.get(W + 'ilvl') or '0'
            fmt_el = lvl.find(W + 'numFmt')
            fmt = (fmt_el.get(W + 'val') if fmt_el is not None else 'bullet') or 'bullet'
            abstract_fmts[(ab_id, ilvl)] = 'ul' if fmt.lower() == 'bullet' else 'ol'
    for num in root.findall(W + 'num'):
        num_id = num.get(W + 'numId')
        ab_ref = num.find(W + 'abstractNumId')
        if num_id is not None and ab_ref is not None:
            val = ab_ref.get(W + 'val')
            if val is not None:
                num_to_abstract[num_id] = val
    mapping = {}
    for num_id, ab_id in num_to_abstract.items():
        for (k_ab, ilvl), tag in abstract_fmts.items():
            if k_ab == ab_id:
                mapping[(num_id, ilvl)] = tag
    return mapping


def _render_run(run):
    rpr = run.find(W + 'rPr')
    bold = _bool_prop(rpr, 'b') if rpr is not None else False
    italic = _bool_prop(rpr, 'i') if rpr is not None else False
    parts = []
    for child in run:
        if child.tag == W + 't':
            if child.text:
                parts.append(escape(child.text, quote=False))
        elif child.tag == W + 'br':
            parts.append('<br/>')
        elif child.tag == W + 'tab':
            parts.append('\t')
        elif child.tag == W + 'cr':
            parts.append('<br/>')
    content = ''.join(parts)
    if not content:
        return ''
    if italic:
        content = f'<em>{content}</em>'
    if bold:
        content = f'<strong>{content}</strong>'
    return content


def _render_inline(container, rels):
    parts = []
    for child in container:
        if child.tag == W + 'r':
            parts.append(_render_run(child))
        elif child.tag == W + 'hyperlink':
            rel_id = child.get(R + 'id')
            href = rels.get(rel_id) if rel_id else None
            inner = ''.join(_render_run(r) for r in child.findall(W + 'r'))
            if inner:
                if href:
                    parts.append(f'<a href="{escape(href, quote=True)}">{inner}</a>')
                else:
                    parts.append(inner)
    return ''.join(parts)


def _heading_level(ppr, style_headings):
    if ppr is None:
        return None
    pstyle = ppr.find(W + 'pStyle')
    if pstyle is None:
        return None
    val = (pstyle.get(W + 'val') or '').strip()
    if not val:
        return None
    if val.lower() in style_headings:
        return style_headings[val.lower()]
    m = _HEADING_RE.match(val)
    if m:
        return max(1, min(6, int(m.group(1) or m.group(2) or '1')))
    return None


def _list_kind(ppr, numbering):
    if ppr is None:
        return None
    numpr = ppr.find(W + 'numPr')
    if numpr is None:
        return None
    num_id_el = numpr.find(W + 'numId')
    if num_id_el is None:
        return None
    num_id = num_id_el.get(W + 'val')
    if not num_id or num_id == '0':
        return None
    ilvl_el = numpr.find(W + 'ilvl')
    ilvl = (ilvl_el.get(W + 'val') if ilvl_el is not None else '0') or '0'
    return numbering.get((num_id, ilvl), 'ul')


def _render_table(tbl, rels):
    rows = tbl.findall(W + 'tr')
    if not rows:
        return ''
    out = ['<table>']
    for idx, tr in enumerate(rows):
        cells = tr.findall(W + 'tc')
        tag = 'th' if idx == 0 else 'td'
        if idx == 0:
            out.append('<thead>')
        elif idx == 1:
            out.append('<tbody>')
        row_cells = []
        for tc in cells:
            paras = [ _render_inline(p, rels) for p in tc.findall(W + 'p') ]
            cell_html = '<br/>'.join(p for p in paras if p)
            row_cells.append(f'<{tag}>{cell_html}</{tag}>')
        out.append('<tr>' + ''.join(row_cells) + '</tr>')
        if idx == 0:
            out.append('</thead>')
    if len(rows) > 1:
        out.append('</tbody>')
    out.append('</table>')
    return ''.join(out)


def docx_to_html(data: bytes) -> str:
    """Convert preflight-validated DOCX bytes to clean HTML without mammoth/cobble."""
    from defusedxml.ElementTree import fromstring

    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        doc_root = _load_xml(archive, 'word/document.xml', fromstring)
        if doc_root is None:
            raise ValueError('MISSING_DOCUMENT_XML')
        body = doc_root.find(W + 'body')
        if body is None:
            raise ValueError('MISSING_DOCUMENT_BODY')
        rels = _parse_rels(archive, fromstring)
        style_headings = _parse_styles(archive, fromstring)
        numbering = _parse_numbering(archive, fromstring)

        blocks = []
        open_list = None

        def close_list():
            nonlocal open_list
            if open_list is not None:
                blocks.append(f'</{open_list}>')
                open_list = None

        for child in body:
            if child.tag == W + 'p':
                ppr = child.find(W + 'pPr')
                inline = _render_inline(child, rels)
                if not inline:
                    close_list()
                    continue
                list_tag = _list_kind(ppr, numbering)
                if list_tag is not None:
                    if open_list != list_tag:
                        close_list()
                        blocks.append(f'<{list_tag}>')
                        open_list = list_tag
                    blocks.append(f'<li>{inline}</li>')
                    continue
                close_list()
                h_level = _heading_level(ppr, style_headings)
                if h_level is not None:
                    blocks.append(f'<h{h_level}>{inline}</h{h_level}>')
                else:
                    blocks.append(f'<p>{inline}</p>')
            elif child.tag == W + 'tbl':
                close_list()
                table_html = _render_table(child, rels)
                if table_html:
                    blocks.append(table_html)

        close_list()
        return '<html><body>' + '\n'.join(blocks) + '</body></html>'

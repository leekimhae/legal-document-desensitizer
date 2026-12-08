"""Render visible OOXML blocks from a bounded, in-memory Word package."""
from html import escape
import io
import posixpath
import re
import zipfile
from .document_sources import _load_xml, _validate_archive

W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
W = f'{{{W_NS}}}'
R = f'{{{R_NS}}}'

_HEADING_RE = re.compile(r'^(?:(?:heading|标题)\s*([1-6])|h([1-6])|title|标题)$', re.IGNORECASE)
_WRAPPERS = {W + tag for tag in ('ins', 'moveTo', 'smartTag', 'sdt', 'sdtContent', 'customXml', 'fldSimple')}


def _bool_prop(parent, tag):
    elem = parent.find(W + tag)
    if elem is None:
        return False
    val = elem.get(W + 'val')
    return val is None or val.lower() not in ('0', 'false', 'off')


def _parse_rels(archive, part):
    rels = {}
    root = _load_xml(archive, posixpath.join(posixpath.dirname(part), '_rels', posixpath.basename(part) + '.rels'))
    if root is None:
        return rels
    for rel in root:
        rel_id = rel.get('Id')
        target = rel.get('Target')
        if not rel_id or not target or rel_id in rels:
            raise ValueError('INVALID_DOCUMENT')
        rels[rel_id] = (rel.get('Type', '').rsplit('/', 1)[-1], target, rel.get('TargetMode'))
    return rels


def _parse_styles(archive):
    """Map styleId -> heading level (1..6) when style name/id indicates a heading."""
    headings = {}
    root = _load_xml(archive, 'word/styles.xml')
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


def _parse_numbering(archive):
    """Map (numId, ilvl) -> 'ul' | 'ol'."""
    abstract_fmts = {}
    num_to_abstract = {}
    root = _load_xml(archive, 'word/numbering.xml')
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
    if rpr is not None and (_bool_prop(rpr, 'vanish') or _bool_prop(rpr, 'specVanish')):
        return ''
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
            kind, target, _mode = rels.get(rel_id, ('', '', None))
            href = target if kind == 'hyperlink' and target.lower().startswith(('https://','http://','mailto:')) else None
            inner = ''.join(_render_run(r) for r in child.findall(W + 'r'))
            if inner:
                if href:
                    parts.append(f'<a href="{escape(href, quote=True)}">{inner}</a>')
                else:
                    parts.append(inner)
        elif child.tag in _WRAPPERS:
            parts.append(_render_inline(child, rels))
    return ''.join(parts)


def _heading_level(ppr, style_headings):
    if ppr is None:
        return None
    outline = ppr.find(W + 'outlineLvl')
    if outline is not None and outline.get(W + 'val') in tuple('012345'):
        return int(outline.get(W + 'val')) + 1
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
            paras = [_render_inline(p, rels) for p in tc.iter(W + 'p')]
            cell_html = '<br/>'.join(p for p in paras if p)
            grid_span = tc.find(W + 'tcPr/' + W + 'gridSpan')
            span = grid_span.get(W + 'val', '') if grid_span is not None else '1'
            if not re.fullmatch(r'[1-9][0-9]{0,2}', span) or int(span) > 100:
                raise ValueError('DOCUMENT_LIMIT_EXCEEDED')
            row_cells.append(f'<{tag} colspan="{span}">{cell_html}</{tag}>')
        out.append('<tr>' + ''.join(row_cells) + '</tr>')
        if idx == 0:
            out.append('</thead>')
    if len(rows) > 1:
        out.append('</tbody>')
    out.append('</table>')
    return ''.join(out)


def _body_blocks(container):
    for child in container:
        if child.tag in (W + 'p', W + 'tbl'):
            yield child
        elif child.tag in _WRAPPERS:
            yield from _body_blocks(child)
        elif child.tag == W + 'altChunk':
            raise ValueError('UNSUPPORTED_DOCX_STRUCTURE')


def docx_to_html(data: bytes, *, main_xml_limit=16 * 1024**2) -> str:
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        _validate_archive(archive, main_xml_limit=main_xml_limit)
        doc_root = _load_xml(archive, 'word/document.xml')
        body = doc_root.find(W + 'body')
        if body is None:
            raise ValueError('MISSING_DOCUMENT_BODY')
        main = 'word/document.xml'
        rels = _parse_rels(archive, main)
        styles = _parse_styles(archive)
        numbering = _parse_numbering(archive)
        parts = {'header': [], 'footer': []}
        for section in body.iter(W + 'sectPr'):
            for kind, names in parts.items():
                for ref in section.findall(W + kind + 'Reference'):
                    relation, target, mode = rels.get(ref.get(R + 'id'), ('','',''))
                    if relation != kind or mode == 'External':
                        raise ValueError('INVALID_DOCUMENT')
                    name = posixpath.normpath(posixpath.join('word', target)).lstrip('/')
                    if not name.startswith('word/') or not name.endswith('.xml'):
                        raise ValueError('INVALID_DOCUMENT')
                    if name not in names:
                        names.append(name)
        fragments = []
        for name in [*parts['header'], main, *parts['footer']]:
            part = body if name == main else _load_xml(archive, name)
            if part is None:
                raise ValueError('MISSING_DOCUMENT_PART')
            fragments.append(_render_part(part, rels if name == main else _parse_rels(archive, name), styles, numbering))
        return '<html><body>' + ''.join(fragments) + '</body></html>'


def _render_part(body, rels, style_headings, numbering):
    blocks = []
    open_list = None

    def close_list():
        nonlocal open_list
        if open_list is not None:
            blocks.append(f'</{open_list}>')
            open_list = None

    for child in _body_blocks(body):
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
    return '\n'.join(blocks)

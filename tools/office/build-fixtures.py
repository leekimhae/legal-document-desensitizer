"""Deterministic, synthetic T03.3 corpus; expected results are authored literals."""
import hashlib
import io
import json
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parents[2] / 'tests/fixtures/T03.3'
W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'


def docx(body, extra=None):
    parts = {
        '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        '_rels/.rels': f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="doc" Type="{R}/officeDocument" Target="word/document.xml"/></Relationships>',
        'word/document.xml': f'<w:document xmlns:w="{W}" xmlns:r="{R}"><w:body>{body}</w:body></w:document>',
        'word/styles.xml': f'<w:styles xmlns:w="{W}"><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style></w:styles>',
        'word/numbering.xml': f'<w:numbering xmlns:w="{W}"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>',
        'word/_rels/document.xml.rels': f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="styles" Type="{R}/styles" Target="styles.xml"/><Relationship Id="nums" Type="{R}/numbering" Target="numbering.xml"/><Relationship Id="link" Type="{R}/hyperlink" Target="https://example.invalid/evidence" TargetMode="External"/></Relationships>',
    }
    parts.update(extra or {})
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w') as archive:
        for name, value in sorted(parts.items()):
            info = zipfile.ZipInfo(name, (2026, 9, 8, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, value.encode('utf-8'))
    return out.getvalue()


def paragraph(text, properties=''):
    return f'<w:p>{properties}<w:r><w:t xml:space="preserve">{text}</w:t></w:r></w:p>'


def build():
    ROOT.mkdir(parents=True, exist_ok=True)
    cases = []
    def add(name, format, data, category, expected=None, error=None, contains=None, absent=None, smoke=False):
        path = name + '.' + format
        (ROOT / path).write_bytes(data)
        case = dict(id=name, format=format, file=path, category=category, sha256=hashlib.sha256(data).hexdigest())
        if expected is not None:
            golden = name + '.expected.md'
            (ROOT / golden).write_bytes(expected.encode('utf-8'))
            case['expected'] = golden
        if error: case['error'] = error
        if contains: case['contains'] = contains
        if absent: case['absent'] = absent
        if smoke: case['smoke'] = True
        cases.append(case)

    text = 'T032_SYNTHETIC_PRIVATE_TEXT_合成内容\n第一段：中文、English、€、𠮷。\n\n第二段\t保留制表符。\n'
    for name, codec in [('utf8', 'utf-8'), ('utf8-bom', 'utf-8-sig'), ('utf16-le', 'utf-16'), ('utf16-be', 'utf-16-be')]:
        data = text.encode(codec)
        if codec == 'utf-16-be': data = b'\xfe\xff' + data
        add('txt-' + name, 'txt', data, 'encoding', text, smoke=name == 'utf16-le')
    add('txt-line-endings', 'txt', b'first\r\nsecond\rthird\n\nend\tvalue', 'structure', 'first\nsecond\nthird\n\nend\tvalue')
    for name, data, code in [('gb18030-unmarked', '未声明中文编码'.encode('gb18030'), 'UNSUPPORTED_TEXT_ENCODING'),
        ('truncated-utf8', b'private\xe4\xb8', 'UNSUPPORTED_TEXT_ENCODING'), ('utf16-no-bom', '中文'.encode('utf-16-le'), 'UNSUPPORTED_TEXT_ENCODING'),
        ('utf32', 'text'.encode('utf-32'), 'UNSUPPORTED_TEXT_ENCODING'), ('control', b'private\x00text', 'INVALID_DOCUMENT'),
        ('empty', b' \r\n\t', 'EMPTY_DOCUMENT')]:
        add('txt-' + name, 'txt', data, 'exception', error=code)

    html = '<!doctype html><html><head><meta charset="gb18030"><title>private title</title></head><body><h1>T032 SYNTHETIC PRIVATE HTML</h1><p>中文段落与𠮷</p><h2>清单</h2><ol><li>第一项</li><li>第二项</li></ol><ul><li>补充项</li></ul><table><tr><th>名称</th><th>金额</th></tr><tr><td>费用</td><td>100</td></tr></table><p><strong>重点</strong>与<em>备注</em><br>下一行</p><script>SECRET SCRIPT</script><style>SECRET STYLE</style></body></html>'
    html_expected = '# T032 SYNTHETIC PRIVATE HTML\n\n中文段落与𠮷\n\n## 清单\n\n1. 第一项\n2. 第二项\n\n* 补充项\n\n| 名称 | 金额 |\n| --- | --- |\n| 费用 | 100 |\n\n**重点**与*备注*  \n下一行'
    add('html-gb18030-structure', 'html', html.encode('gb18030'), 'structure-encoding', html_expected, absent=['SECRET SCRIPT', 'SECRET STYLE', 'private title'], smoke=True)
    for name, data, expected in [
        ('utf8-fragment', '<h2>中文标题</h2><p>甲 &amp; 乙</p>'.encode(), '## 中文标题\n\n甲 & 乙'),
        ('utf16-bom', '<meta charset="utf-16"><p>中文甲乙</p>'.encode('utf-16'), '中文甲乙'),
        ('legacy-meta', '<meta http-equiv="Content-Type" content="text/html; charset=gbk"><p>中文甲乙</p>'.encode('gbk'), '中文甲乙'),
        ('malformed-tolerated', b'<h1>Title</h1><p>first<p>second', '# Title\n\nfirst\n\nsecond'),
        ('comment-meta', b'<!-- <meta charset="gbk"> --><p>plain</p>', 'plain')]:
        add('html-' + name, 'html', data, 'encoding-structure', expected)
    for name, data, code in [
        ('conflict', b'<meta charset="utf-8"><meta charset="gbk"><p>private</p>', 'UNSUPPORTED_TEXT_ENCODING'),
        ('bom-conflict', b'\xef\xbb\xbf<meta charset="gbk"><p>private</p>', 'UNSUPPORTED_TEXT_ENCODING'),
        ('unknown-codec', b'<meta charset="utf-7"><p>private</p>', 'UNSUPPORTED_TEXT_ENCODING'),
        ('invalid-byte', b'<meta charset="utf-8"><p>private\xff</p>', 'UNSUPPORTED_TEXT_ENCODING'),
        ('empty-visible', b'<html><body><script>private</script><style>private</style></body></html>', 'EMPTY_DOCUMENT'),
        ('deep', b'<div>' * 140 + b'private' + b'</div>' * 140, 'DOCUMENT_LIMIT_EXCEEDED')]:
        add('html-' + name, 'html', data, 'exception', error=code)

    body = paragraph('合成案件', '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>') + paragraph('Local document evidence')
    body += paragraph('事实', '<w:pPr><w:pStyle w:val="Heading2"/></w:pPr>')
    body += '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>重点</w:t></w:r><w:r><w:t>与</w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>备注</w:t></w:r></w:p>'
    for text, number in [('第一项', 1), ('第二项', 1), ('补充项', 2)]:
        body += paragraph(text, f'<w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="{number}"/></w:numPr></w:pPr>')
    body += '<w:tbl><w:tr><w:trPr><w:tblHeader/></w:trPr>' + ''.join('<w:tc>' + paragraph(t) + '</w:tc>' for t in ['名称', '金额']) + '</w:tr><w:tr>' + ''.join('<w:tc>' + paragraph(t) + '</w:tc>' for t in ['费用', '100']) + '</w:tr></w:tbl>'
    body += '<w:p><w:hyperlink r:id="link"><w:r><w:t>来源</w:t></w:r></w:hyperlink></w:p>'
    add('docx-structure', 'docx', docx(body), 'structure', contains=['# 合成案件', '## 事实', '**重点**与*备注*', '1. 第一项\n2. 第二项', '* 补充项', '| 名称 | 金额 |', '| 费用 | 100 |', '[来源](https://example.invalid/evidence)'], smoke=True)
    add('docx-unicode-break', 'docx', docx('<w:p><w:r><w:t>中文𠮷</w:t><w:br/><w:t>下一行</w:t></w:r></w:p>'), 'structure', '中文𠮷  \n下一行')
    for name, data, code in [
        ('truncated', docx(body)[:100], 'DOCUMENT_CONVERSION_FAILED'),
        ('malformed-xml', docx('', {'word/document.xml': '<w:document'}), 'DOCUMENT_CONVERSION_FAILED'),
        ('empty', docx(''), 'EMPTY_DOCUMENT'),
        ('revision', docx('<w:ins>' + paragraph('private revision') + '</w:ins>'), 'UNSUPPORTED_DOCX_STRUCTURE'),
        ('merged-table', docx('<w:tbl><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>' + paragraph('private merged') + '</w:tc></w:tr></w:tbl>'), 'UNSUPPORTED_DOCX_STRUCTURE'),
        ('external-link', docx('<w:p><w:hyperlink r:id="link"><w:r><w:t>private</w:t></w:r></w:hyperlink></w:p>', {'word/_rels/document.xml.rels': f'<Relationships><Relationship Id="link" Type="{R}/hyperlink" Target="file:///private.txt" TargetMode="External"/></Relationships>'}), 'EXTERNAL_RESOURCE_DENIED')]:
        add('docx-' + name, 'docx', data, 'exception', error=code)
    (ROOT / 'cases.json').write_text(json.dumps({'schemaVersion': 1, 'syntheticOnly': True, 'cases': cases}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
    print(json.dumps({'cases': len(cases)}))


if __name__ == '__main__':
    build()

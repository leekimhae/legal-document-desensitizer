"""Synthetic deterministic PDFs, including image-only and mixed documents."""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / 'tests/fixtures/T03.4'


def pdf(pages):
    letters = sorted(set(''.join(text for text, _ in pages).replace('\n', '')))
    codes = {letter: index + 1 for index, letter in enumerate(letters)}
    mapping = '\n'.join(f'<{code:02x}> <{letter.encode("utf-16-be").hex()}>' for letter, code in codes.items())
    cmap = f'/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Synthetic def /CMapType 2 def 1 begincodespacerange <00> <ff> endcodespacerange {len(codes)} beginbfchar\n{mapping}\nendbfchar endcmap CMapName currentdict /CMap defineresource pop end end'.encode()
    def stream(data, extra=b''):
        return b'<< /Length ' + str(len(data)).encode() + extra + b' >>\nstream\n' + data + b'\nendstream'
    font = ('<< /Type /Font /Subtype /Type1 /BaseFont /Synthetic /FirstChar 1 /LastChar ' + str(max(1, len(codes))) +
            ' /Widths [' + '600 ' * max(1, len(codes)) + '] /FontDescriptor << /Type /FontDescriptor /FontName /Synthetic /Flags 4 /FontBBox [0 -200 600 800] /Ascent 800 /Descent -200 /CapHeight 700 /ItalicAngle 0 /StemV 80 /MissingWidth 600 >> /ToUnicode 4 0 R >>').encode()
    objects = [b'', b'', font, stream(cmap),
               stream(b'\x00', b' /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8')]
    kids = []
    for text, image in pages:
        page_id = len(objects) + 1; kids.append(f'{page_id} 0 R')
        objects.append(f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> /XObject << /Im 5 0 R >> >> /Contents {page_id + 1} 0 R >>'.encode())
        commands = 'q 600 0 0 760 6 16 cm /Im Do Q\n' if image else ''
        for index, line in enumerate(text.split('\n')):
            commands += f'BT /F1 10 Tf 40 {740 - index * 18} Td <' + ''.join(f'{codes[c]:02x}' for c in line) + '> Tj ET\n'
        objects.append(stream(commands.encode()))
    objects[0] = b'<< /Type /Catalog /Pages 2 0 R >>'
    objects[1] = f'<< /Type /Pages /Kids [{" ".join(kids)}] /Count {len(kids)} >>'.encode()
    out = b'%PDF-1.4\n'; offsets = [0]
    for index, obj in enumerate(objects, 1):
        offsets.append(len(out)); out += f'{index} 0 obj\n'.encode() + obj + b'\nendobj\n'
    start = len(out)
    out += f'xref\n0 {len(objects)+1}\n0000000000 65535 f \n'.encode()
    out += b''.join(f'{offset:010d} 00000 n \n'.encode() for offset in offsets[1:])
    return out + f'trailer\n<< /Size {len(objects)+1} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n'.encode()


def build():
    ROOT.mkdir(parents=True, exist_ok=True)
    text = 'Local PDF evidence\nSynthetic contract: payment is due within thirty days.\nThe parties agree to the terms stated in this document.'
    specs = [
        ('text-english', [(text, False)], 'markitdown', None),
        ('text-chinese', [('合成民事案件材料\n双方约定收到货物后三十日内支付合同款项。\n本文件只用于测试，不涉及任何真实案件与当事人。', False)], 'markitdown', None),
        ('text-short', [('Local PDF evidence', False)], 'markitdown', None),
        ('text-blank-page', [(text, False), ('', False)], 'markitdown', None),
        ('scan-only', [('', True)], 'mineru', 'NO_TEXT_LAYER'),
        ('mixed-pages', [(text, False), ('', True)], 'mineru', 'NO_TEXT_LAYER'),
        ('sparse-layer', [('Page 1', True)], 'mineru', 'SPARSE_TEXT'),
        ('image-dominant', [('Synthetic scan page with only a short text overlay', True)], 'mineru', 'IMAGE_DOMINANT'),
        ('scan-long-header', [(text, True)], 'mineru', 'IMAGE_DOMINANT'),
        ('replacement-glyphs', [('\ufffd' * 40 + ' synthetic text', False)], 'mineru', 'GARBLED_TEXT'),
        ('private-glyphs', [('\ue000' * 40 + ' synthetic text', False)], 'mineru', 'GARBLED_TEXT'),
        ('cid-glyphs', [('(cid:123)' * 20, False)], 'mineru', 'GARBLED_TEXT'),
        ('repeated-glyphs', [('A' * 180, False)], 'mineru', 'REPEATED_GLYPHS'),
        ('empty-document', [('', False)], 'mineru', 'NO_TEXT_LAYER'),
    ]
    cases = []
    for name, pages, engine, reason in specs:
        data = pdf(pages); file = name + '.pdf'; (ROOT / file).write_bytes(data)
        cases.append(dict(id=name, file=file, sha256=hashlib.sha256(data).hexdigest(), engine=engine,
                          reason=reason, pages=len(pages)))
    data = b'%PDF-1.4\ntruncated synthetic\n%%EOF\n'; (ROOT / 'broken.pdf').write_bytes(data)
    cases.append(dict(id='broken', file='broken.pdf', sha256=hashlib.sha256(data).hexdigest(), error='INVALID_PDF'))
    (ROOT / 'cases.json').write_text(json.dumps(dict(schemaVersion=1, syntheticOnly=True, cases=cases), indent=2)+'\n', encoding='utf-8', newline='\n')
    print(json.dumps({'cases': len(cases)}))


if __name__ == '__main__': build()

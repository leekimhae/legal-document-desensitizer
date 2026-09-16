"""Deterministic image-only OCR fixtures; all names and content are fictional."""
from pathlib import Path
import hashlib
import json
from PIL import Image, ImageDraw, ImageFont
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.utils import ImageReader
from pypdf import PdfReader, PdfWriter

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'tests/fixtures/T04.3'

def build():
    OUT.mkdir(parents=True, exist_ok=True)
    font = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 24)
    title = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 32)
    pages = []
    for index in range(2):
        image = Image.new('RGB', (600, 800), 'white')
        draw = ImageDraw.Draw(image)
        draw.text((50, 45), ['合成证据清单', '合成交付记录'][index], font=title, fill='black')
        lines = [['甲方：星河公司。', '本页仅用于 OCR 验收。'], ['乙方已收到三份材料。', '图示为内部测试样例。']][index]
        for y, line in zip([130, 172], lines):
            draw.text((50, y), line, font=font, fill='black')
        if index == 0:
            for y in [270, 335, 400, 465]:
                draw.line((50, y, 550, y), fill='black', width=2)
            for x in [50, 350, 550]:
                draw.line((x, 270, x, 465), fill='black', width=2)
            for y, row in zip([288, 353, 418], [('材料', '数量'), ('合同', '2'), ('票据', '3')]):
                for x, text in zip([75, 385], row):
                    draw.text((x, y), text, font=font, fill='black')
        else:
            draw.rectangle((70, 275, 530, 555), fill='#b9deef')
            draw.ellipse((390, 300, 455, 365), fill='#eaa94b')
            draw.polygon([(70, 520), (225, 330), (365, 555), (70, 555)], fill='#36786e')
            draw.polygon([(250, 555), (400, 395), (530, 530), (530, 555)], fill='#82a89a')
            draw.text((170, 590), '图 1  合成山水示意图', font=font, fill='black')
        image.save(OUT / f'expected-page-{index+1}.png')
        pages.append(image)
    pdf = OUT / 'synthetic-scan.pdf'
    canvas = Canvas(str(pdf), pagesize=(600, 800), invariant=1, pageCompression=1)
    for image in pages:
        canvas.drawImage(ImageReader(image), 0, 0, 600, 800)
        canvas.showPage()
    canvas.save()
    reader = PdfReader(pdf)
    assert all(not page.extract_text().strip() for page in reader.pages)
    writer = PdfWriter()
    page = reader.pages[0]
    page.cropbox.lower_left = (30, 80)
    page.cropbox.upper_right = (570, 760)
    page.rotate(90)
    writer.add_page(page)
    with (OUT / 'rotated-cropped.pdf').open('wb') as stream:
        writer.write(stream)
    hashes = [hashlib.sha256((OUT / name).read_bytes()).hexdigest() for name in ['synthetic-scan.pdf', 'rotated-cropped.pdf']]
    policy = {'schemaVersion': 1, 'scope': 'synthetic-ocr-only', 'productionReady': False, 'allowedSourceSha256': hashes}
    (ROOT / 'references/mineru/ocr-policy.json').write_text(json.dumps(policy, indent=2) + '\n', encoding='utf-8')
    expected = {'syntheticOnly': True, 'pageCount': 2, 'imageSize': [600, 800], 'pdfs': dict(zip(['synthetic-scan.pdf','rotated-cropped.pdf'], hashes)),
                'regions': [{'page': 1, 'kind': 'paragraph', 'bbox': [50,130,355,206], 'contains': '星河公司'},
                            {'page': 1, 'kind': 'table', 'bbox': [50,270,550,465], 'contains': '合同'},
                            {'page': 2, 'kind': 'paragraph', 'bbox': [50,130,355,206], 'contains': '三份材料'},
                            {'page': 2, 'kind': 'image', 'bbox': [70,275,530,555]}]}
    (OUT / 'expected.json').write_text(json.dumps(expected, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    print('Created two image-only synthetic PDFs and fixed SHA-256 policy.')

if __name__ == '__main__':
    build()

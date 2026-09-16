"""Draw actual OCR provenance boxes on the exact stored page images."""
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2] / 'artifacts/T04.3'
doc = json.loads((ROOT / 'output/ocr.json').read_text('utf-8'))
colors = {'paragraph': '#207a4c', 'table': '#235bbb', 'image': '#b45d10'}
for page in doc['pages']:
    image = Image.open(ROOT / 'output' / page['image']['path']).convert('RGB')
    draw = ImageDraw.Draw(image)
    font = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 22)
    for block in [b for b in doc['blocks'] if b['page'] == page['page']]:
        box = block['bbox']
        color = colors[block['kind']]
        draw.rectangle(box, outline=color, width=4)
        text = block['id'] + ' ' + block['kind']
        left, top = box[0], max(0, box[1] - 28)
        bounds = draw.textbbox((left, top), text, font=font)
        draw.rectangle(bounds, fill='white')
        draw.text((left, top), text, font=font, fill=color)
    image.save(ROOT / f'page-{page["page"]}-overlay.png')
print('Rendered provenance overlays from actual OCR output.')

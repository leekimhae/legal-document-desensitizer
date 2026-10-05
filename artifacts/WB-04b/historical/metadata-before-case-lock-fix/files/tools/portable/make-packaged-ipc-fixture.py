"""A small, raster-only positive case inside the existing region image budget.

The A4 T04.3 fixture remains unchanged and is retained as the observed rejection.
This file authors synthetic receipts; it never edits OCR output or product limits.
"""
from __future__ import annotations
import argparse
import hashlib
import io
import json
import os
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from pypdf import PdfReader
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "tests/fixtures/WB-04/synthetic-small-scan.pdf"
WIDTH, HEIGHT, DPI = 480, 640, 200
CONTENT = [
    ["合成验收单据", "当事人：星河公司", "事由：办公用品采购", "日期：2026年9月1日", "金额：100元", "仅用于合成验收"],
    ["合成材料说明", "当事人：星河公司", "编号：WB04002", "本页用于应用流程验收", "不含真实案件信息", "第2页"],
]


def build() -> tuple[bytes, dict]:
    font_path = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts/msyh.ttc"
    assert font_path.is_file(), "Chinese fixture font is required"
    title_font = ImageFont.truetype(str(font_path), 30)
    body_font = ImageFont.truetype(str(font_path), 24)
    stream = io.BytesIO()
    page_size = (WIDTH * 72 / DPI, HEIGHT * 72 / DPI)
    document = canvas.Canvas(stream, pagesize=page_size, invariant=1, pageCompression=0)
    document.setTitle("WB-04a synthetic small receipts")
    document.setAuthor("Synthetic acceptance fixture")
    for lines in CONTENT:
        image = Image.new("RGB", (WIDTH, HEIGHT), "white")
        draw = ImageDraw.Draw(image)
        for index, text in enumerate(lines):
            font = title_font if index == 0 else body_font
            y = 54 if index == 0 else 130 + (index - 1) * 68
            box = draw.textbbox((32, y), text, font=font)
            assert box[2] < WIDTH - 24 and box[3] < HEIGHT - 24, "Fixture text clipping"
            draw.text((32, y), text, fill="black", font=font)
        document.drawImage(ImageReader(image), 0, 0, width=page_size[0], height=page_size[1])
        document.showPage()
    document.save()
    payload = stream.getvalue()
    reader = PdfReader(io.BytesIO(payload))
    assert len(reader.pages) == 2
    assert all(not (page.extract_text() or "").strip() for page in reader.pages)
    metadata = {"version": 1, "purpose": "Real MinerU OCR and delivered IPC publication of two synthetic small receipts",
                "rasterOnly": True, "pages": 2, "rasterWidth": WIDTH, "rasterHeight": HEIGHT,
                "rasterDpi": DPI, "pagePoints": list(page_size), "content": CONTENT,
                "regionMaxPixels": 1_000_000, "testedRenderDpi": [200, 300],
                "bytes": len(payload), "sha256": hashlib.sha256(payload).hexdigest()}
    return payload, metadata


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    arguments = parser.parse_args()
    payload, metadata = build()
    manifest = OUTPUT.with_suffix(".json")
    if arguments.check:
        assert OUTPUT.read_bytes() == payload, "Fixture changed"
        assert json.loads(manifest.read_text("utf-8")) == metadata, "Fixture metadata changed"
    else:
        OUTPUT.parent.mkdir(parents=True, exist_ok=True)
        OUTPUT.write_bytes(payload)
        manifest.write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", "utf-8")
    print(json.dumps({"status": "passed", "output": str(OUTPUT), **metadata}, ensure_ascii=False))

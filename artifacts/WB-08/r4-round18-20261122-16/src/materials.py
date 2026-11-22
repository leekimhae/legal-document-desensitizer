"""Generate the two synthetic OCR pages with the project's offline imaging libraries."""
import hashlib
import io
import json
import sys
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parents[2]
sys.path.insert(0, str(REPO / ".runtime/markitdown-0.1.7"))
from PIL import Image, ImageDraw, ImageFont
import pypdfium2 as pdfium

FIXTURE_ORIGIN = "r4-round18-20261121-07"
COMPANY = "澄帆公司"
PAGES = [
    ["合成采购回执", "当事人：" + COMPANY, "事由：办公用品采购", "日期：2026年11月21日", "金额：218元"],
    ["合成收货回执", "当事人：" + COMPANY, "编号：R18-SCAN-02", "说明：两箱办公用品", "仅供验收"],
]


def put(name, data):
    dest = ROOT / "inputs" / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists():
        assert dest.read_bytes() == data, name
    else:
        with dest.open("xb") as out:
            out.write(data)


def pdf(images):
    # The only marking operation on each page paints a single RGB bitmap.
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Count 2 /Kids [3 0 R 6 0 R] >>"]
    for idx, image in enumerate(images):
        base = 3 + 3 * idx
        objects.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 172.8 230.4] /Resources << /XObject << /Im0 {base+1} 0 R >> >> /Contents {base+2} 0 R >>".encode())
        pixels = zlib.compress(image.tobytes(), 9)
        objects.append(f"<< /Type /XObject /Subtype /Image /Width 480 /Height 640 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length {len(pixels)} >>\nstream\n".encode() + pixels + b"\nendstream")
        content = b"q 172.8 0 0 230.4 0 0 cm /Im0 Do Q"
        objects.append(f"<< /Length {len(content)} >>\nstream\n".encode() + content + b"\nendstream")
    output = io.BytesIO()
    output.write(b"%PDF-1.4\n")
    offsets = [0]
    for number, obj in enumerate(objects, 1):
        offsets.append(output.tell())
        output.write(f"{number} 0 obj\n".encode() + obj + b"\nendobj\n")
    xref = output.tell()
    output.write(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode())
    for offset in offsets[1:]:
        output.write(f"{offset:010d} 00000 n \n".encode())
    output.write(f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    return output.getvalue()


def main():
    font = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 25)
    small = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 18)
    images, truth = [], []
    for number, lines in enumerate(PAGES, 1):
        image = Image.new("RGB", (480, 640), "white")
        draw = ImageDraw.Draw(image)
        for index, line in enumerate(lines):
            draw.text((24, 50 + index * 86), line, font=font, fill="black")
        draw.text((24, 580), FIXTURE_ORIGIN, font=small, fill="black")
        at = (24 + draw.textlength("当事人：", font=font), 136)
        box = list(draw.textbbox(at, COMPANY, font=font))
        png = io.BytesIO()
        image.save(png, "PNG")
        name = f"truth/page-{number}.png"
        put(name, png.getvalue())
        truth.append(dict(page=number, image=name, sha256=hashlib.sha256(png.getvalue()).hexdigest(),
                          size=[480, 640], sensitive=COMPANY, box=box, lines=[*lines, FIXTURE_ORIGIN]))
        images.append(image)
    raw = pdf(images)
    doc = pdfium.PdfDocument(raw)
    assert len(doc) == 2
    for idx, page in enumerate(doc):
        assert page.get_textpage().count_chars() == 0
        assert len(list(page.get_objects())) == 1
        rendered = page.render(scale=200/72).to_pil().convert("RGB")
        assert abs(rendered.width - 480) <= 1 and abs(rendered.height - 640) <= 1
        assert rendered.convert("L").getextrema()[0] < 16
    put("materials/positive/06-全新两页扫描-合成.pdf", raw)
    put("truth/scan.json", (json.dumps(dict(run=FIXTURE_ORIGIN, pages=truth, pdfSha256=hashlib.sha256(raw).hexdigest(),
        dpi=200, pagesWithText=0, ocrExecutions=0), ensure_ascii=False, indent=2)+"\n").encode())


if __name__ == "__main__":
    main()

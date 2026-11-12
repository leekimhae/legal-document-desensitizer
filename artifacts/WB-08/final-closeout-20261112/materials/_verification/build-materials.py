"""Pure synthetic fixture generation; no application, worker, model or OCR imports."""
from __future__ import annotations

import hashlib
import io
import json
import subprocess
import sys
import zipfile
import zlib
from pathlib import Path
import xml.etree.ElementTree as ET

from PIL import Image, ImageDraw, ImageFont
from pypdf import PdfReader, PdfWriter
from pypdf.generic import DictionaryObject, NameObject, NumberObject, DecodedStreamObject, EncodedStreamObject

REPO = Path(__file__).resolve().parents[5]
ROOT = Path(__file__).resolve().parents[2]
SOURCE = "c1c30fb265df849b3b14f45c4efdc04a5f82cd2b"
SOURCE_DIR = "artifacts/WB-08/clean-machine-handoff-20261102/kit/样本/"
RUN = "WB08-FINAL-20261112"
PINS = [
    ("01-同名甲-合成.txt", 212, "2add9ce65f44b66be2245d8a9685d22379b7b0f45f87b1d41af138e24537a1a2", "txt"),
    ("02-同名乙-合成.txt", 250, "f4ead3ba0e708c876cfdce4c86fbacc3e6d5aca961f33e02206a25d7e54a2650", "txt"),
    ("03-文书-合成.docx", 940, "7bbfd01f46fff43755a5fa0d2524fd40244972afeea8e2bd6680237921f1335d", "docx"),
    ("04-表格-合成.html", 324, "5bea7069fa032eb50be79a0c439896a5426c25886bdb5d7a720533c71d710ab5", "html"),
    ("05-文字-合成.pdf", 2274, "338bc42529698becbfcee4773784565b56122a318b9d892fe8508d1d4b549e0b", "pdf_text"),
    ("07-损坏输入-负例.pdf", 35, "d63ab23198027f33daf63b59151af6d2687766efdbc78a1336e2a62ce83baa30", "pdf_broken"),
]
LINES = [
    ["合成验收回执", "当事人：澄帆公司", "事由：办公用品采购", "日期：2026年11月12日", "金额：208元", "仅供流程验收"],
    ["合成材料清单", "当事人：澄帆公司", "编号：FINAL-SCAN-02", "说明：验收后保留原件", "本页不含真实案件信息", "第2页"],
]


def sha(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def write(path: Path, raw: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        assert path.read_bytes() == raw, f"Existing output differs: {path}"
    else:
        with path.open("xb") as stream:
            stream.write(raw)


def relative(path: Path) -> str:
    return path.relative_to(ROOT).as_posix()


def json_write(path: Path, value: object) -> None:
    write(path, (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))


def main() -> None:
    assert (REPO / "package.json").is_file(), REPO
    font_path = Path("C:/Windows/Fonts/msyh.ttc")
    font_bold = Path("C:/Windows/Fonts/msyhbd.ttc")
    title = ImageFont.truetype(str(font_bold), 30)
    body = ImageFont.truetype(str(font_path), 24)
    footer = ImageFont.truetype(str(font_path), 16)
    entries = []
    extracted = {}
    for name, count, digest, kind in PINS:
        raw = subprocess.check_output(["git", "show", f"{SOURCE}:{SOURCE_DIR}{name}"], cwd=REPO)
        assert (len(raw), sha(raw)) == (count, digest), name
        role = "negative" if kind == "pdf_broken" else "positive"
        path = ROOT / "materials" / role / name
        write(path, raw)
        entries.append({"path": relative(path), "role": role, "format": kind, "bytes": count, "sha256": digest,
                        "source": {"commit": SOURCE, "path": SOURCE_DIR + name, "sha256": digest},
                        "copiedWithoutModification": True})
        if kind == "txt" or kind == "html":
            extracted[relative(path)] = raw.decode("utf-8")
        elif kind == "docx":
            with zipfile.ZipFile(io.BytesIO(raw)) as archive:
                assert archive.testzip() is None
                for member in archive.namelist():
                    if member.endswith(".rels"):
                        assert all(row.get("TargetMode") != "External" for row in ET.fromstring(archive.read(member)))
                tree = ET.fromstring(archive.read("word/document.xml"))
                extracted[relative(path)] = "\n".join(node.text or "" for node in tree.iter()
                                                     if node.tag.endswith("}t"))
        elif kind == "pdf_text":
            extracted[relative(path)] = "\n".join(page.extract_text() or "" for page in PdfReader(io.BytesIO(raw)).pages)

    pages = []
    stream = io.BytesIO()
    document = PdfWriter()
    document.add_metadata({"/Title": "WB08 FINAL synthetic raster receipts 20261112",
                           "/Author": "Synthetic acceptance materials"})
    for index, lines in enumerate(LINES):
        image = Image.new("RGB", (480, 640), "white")
        draw = ImageDraw.Draw(image)
        line_boxes = []
        for n, text in enumerate(lines):
            point = (32, 48 if n == 0 else 126 + (n - 1) * 70)
            font = title if n == 0 else body
            box = list(draw.textbbox(point, text, font=font))
            assert 24 <= box[0] < box[2] < 456 and 24 <= box[1] < box[3] < 590, (text, box)
            draw.text(point, text, font=font, fill="black")
            line_boxes.append(box)
        draw.text((32, 584), RUN, font=footer, fill="black")
        company_left = 32 + int(draw.textlength("当事人：", font=body))
        sensitive_box = list(draw.textbbox((company_left, 126), "澄帆公司", font=body))
        png = io.BytesIO()
        image.save(png, "PNG", optimize=False)
        raster_path = ROOT / "materials/reviewer-only" / f"new-scan-page-{index + 1}.png"
        write(raster_path, png.getvalue())
        pages.append({"page": index + 1, "lines": lines, "lineBboxes": line_boxes,
                      "rasterPath": relative(raster_path), "rasterSha256": sha(png.getvalue()),
                      "width": 480, "height": 640,
                      "sensitiveRegions": [{"text": "澄帆公司", "category": "organization", "bbox": sensitive_box}],
                      "expectedSafeResult": "Company hidden; date, amount, item description, page marker and run label remain readable."})
        # A single RGB image draw is the entire page stream. There are no font
        # resources, text operators, invisible OCR text, annotations or actions.
        page = document.add_blank_page(width=172.8, height=230.4)
        picture = EncodedStreamObject()
        picture._data = zlib.compress(image.tobytes(), 9)
        picture.update({NameObject('/Type'): NameObject('/XObject'), NameObject('/Subtype'): NameObject('/Image'),
                        NameObject('/Width'): NumberObject(480), NameObject('/Height'): NumberObject(640),
                        NameObject('/ColorSpace'): NameObject('/DeviceRGB'), NameObject('/BitsPerComponent'): NumberObject(8),
                        NameObject('/Filter'): NameObject('/FlateDecode')})
        page[NameObject('/Resources')] = DictionaryObject({NameObject('/XObject'): DictionaryObject({
            NameObject('/Im0'): document._add_object(picture)})})
        content = DecodedStreamObject()
        content.set_data(b'q 172.8 0 0 230.4 0 0 cm /Im0 Do Q\n')
        page[NameObject('/Contents')] = document._add_object(content)
    document.write(stream)
    scan = stream.getvalue()
    scan_path = ROOT / "materials/positive/06-全新两页扫描-合成.pdf"
    assert sha(scan) != "120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828"
    write(scan_path, scan)
    reader = PdfReader(io.BytesIO(scan))
    assert len(reader.pages) == 2
    for page in reader.pages:
        assert not (page.extract_text() or "").strip()
        assert not page["/Resources"].get_object().get("/Font")
        assert len(list(page.images)) == 1
    scan_entry = {"path": relative(scan_path), "role": "positive", "format": "pdf_scan", "bytes": len(scan),
                  "sha256": sha(scan), "source": {"kind": "newly-authored-raster-pages", "runLabel": RUN},
                  "pages": 2, "imagePages": 2, "textPages": 0, "embeddedImageSize": [480, 640],
                  "pagePoints": [172.8, 230.4], "oldScanReused": False}
    entries.insert(5, scan_entry)
    expected = {
        "01-同名甲-合成.txt": ["星河公司/联系人林示例/alpha@example.com become their confirmed tokens", "王同名（采购方代表）is a distinct person from the supplier", "100元 and ordinary procurement text remain"],
        "02-同名乙-合成.txt": ["云杉公司/beta@example.org and the supplier 王同名 become confirmed tokens", "EXAMPLE-NOT-ID-001 is ordinary non-ID text; do not replace it as an identity number", "supplier and buyer use different name tokens"],
        "03-文书-合成.docx": ["No external relationships; procurement facts remain readable", "星河公司 and alpha@example.com use the same tokens as corresponding ordinary materials", "100元 remains"],
        "04-表格-合成.html": ["星河公司/alpha@example.com use the same confirmed tokens", "table keeps 项目/数量/金额 and 办公用品/2/100元 semantics"],
        "05-文字-合成.pdf": ["Use the text route and compare visible text with the extracted reference", "Review actual findings before confirming tokens; do not assume every name is automatically detected"],
        "06-全新两页扫描-合成.pdf": ["Two true OCR image pages; 澄帆公司 is the same organization on both pages", "Both company occurrences are hidden in safe page images", "208元/2026年11月12日/FINAL-SCAN-02 and other ordinary context remain"],
        "07-损坏输入-负例.pdf": ["Separate negative case: safely refuse import or parsing with a traceable error", "Never include this input in the positive release/signing case"],
    }
    truth_path = ROOT / "materials/reviewer-only/expected-results.json"
    truth = {"schemaVersion": 1, "scope": "REVIEWER_ONLY_SYNTHETIC_GROUND_TRUTH_NOT_FOR_IMPORT",
             "materialsId": RUN, "syntheticOnly": True, "sameNamePeople": ["采购方王同名", "供货方王同名"],
             "sameNameExpected": "two-explicitly-separated-entities",
             "negativeControls": [{"literal": "EXAMPLE-NOT-ID-001", "expected": "not-an-identity-number",
                                   "location": "positive/02-同名乙-合成.txt", "sourceBytesPreserved": True}],
             "nonSensitivePreserve": ["100元", "208元", "2026年11月12日", "FINAL-SCAN-02", "办公用品", RUN],
             "inputs": [{"path": row["path"], "expectedReview": expected[Path(row["path"]).name],
                         "referenceText": extracted.get(row["path"])} for row in entries],
             "scan": {"runLabel": RUN, "company": "澄帆公司", "oldScanReused": False,
                      "pdfSha256": sha(scan), "pages": pages},
             "limitations": ["Preparation verifies file structure, not successful product parsing, detection or signing.",
                             "Ground truth and raw scan pages are for reviewers; never import or publish this directory.",
                             "Company bounding boxes describe source raster pixels; actual OCR coordinates require its real receipt.",
                             "No real case, real contact detail or recovery password is included."]}
    json_write(truth_path, truth)
    manifest = {"schemaVersion": 1, "materialsId": RUN, "sourceCommit": SOURCE,
                "productCandidateBound": False, "productExecuted": False, "ocrExecuted": False,
                "entries": entries, "importPositive": [row["path"] for row in entries if row["role"] == "positive"],
                "importNegativeSeparately": [row["path"] for row in entries if row["role"] == "negative"],
                "reviewerTruth": relative(truth_path), "reviewerTruthSha256": sha(truth_path.read_bytes()),
                "formatRoutes": ["txt", "docx", "html", "pdf_text", "pdf_scan"],
                "excludedOldScanSha256": "120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828",
                "note": "Original ordinary samples are exact Git bytes. Decoy non-ID text in TXT02 is a negative detection control, not corrupt input. The new scan uses new visible company, content and run label."}
    json_write(ROOT / "materials-manifest.json", manifest)

    # Render the written PDF independently for visual review. Only the PDF renderer
    # is imported from the existing package set; no product or OCR module is loaded.
    sys.path.insert(0, str(REPO / ".runtime/mineru-3.4.5-cpu/packages"))
    import pypdfium2 as pdfium
    pdf = pdfium.PdfDocument(scan)
    rendered = []
    for n in range(len(pdf)):
        page = pdf[n]
        bitmap = page.render(scale=200 / 72)
        image = bitmap.to_pil().convert("RGB")
        path = ROOT / "materials/_verification" / f"rendered-page-{n + 1}.png"
        target = io.BytesIO()
        image.save(target, "PNG")
        write(path, target.getvalue())
        rendered.append({"path": relative(path), "width": image.width, "height": image.height,
                         "sha256": sha(target.getvalue())})
        bitmap.close()
        page.close()
    pdf.close()
    summary = {"status": "STRUCTURE_VERIFIED_VISUAL_REVIEW_PENDING", "sourceCommit": SOURCE,
               "files": len(entries), "positiveFiles": 6, "negativeFiles": 1,
               "scanPages": 2, "scanImagePages": 2, "scanTextPages": 0,
               "scanBytes": len(scan), "scanSha256": sha(scan), "rendered": rendered,
               "productExecutions": 0, "ocrExecutions": 0}
    json_write(ROOT / "materials/_verification/generation-receipt.json", summary)
    print(json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    main()

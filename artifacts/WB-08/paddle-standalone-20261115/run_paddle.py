"""One isolated two-page run, no product imports and no expected text supplied."""
import time
PIPELINE_START = time.perf_counter()
import datetime
import hashlib
import importlib.metadata
import json
import os
import platform
import shutil
import sys
from pathlib import Path

ROOT = Path(r"C:\PaddleTest\ascii-model-path")
SOURCE = Path(r"C:\WB08独立验收-R4-20261113\WB08终测-20261112\materials\positive\06-全新两页扫描-合成.pdf")
EXPECTED_SHA = "b5d6b2c4bc61950080effe98cd9b85dbe0e154f7d989e8ac875aaa4feb5296ba"
assert platform.node() == "DESKTOP-NTBK127"
assert sys.version_info[:2] == (3, 10)
assert Path(sys.executable).resolve() == Path(r"C:\PaddleTest\venv\Scripts\python.exe").resolve()
assert not (ROOT / "ocr.json").exists(), "Preserve previous run; never overwrite"
assert not (ROOT / "ocr-started.json").exists(), "Single OCR run only"
started = datetime.datetime.now().astimezone().isoformat()
(ROOT / "ocr-started.json").write_text(json.dumps({"started":started,"pid":os.getpid()}), encoding="utf-8")
source_sha = hashlib.sha256(SOURCE.read_bytes()).hexdigest()
assert source_sha == EXPECTED_SHA
copy = ROOT / SOURCE.name
assert not copy.exists()
shutil.copyfile(SOURCE, copy)
assert hashlib.sha256(copy.read_bytes()).hexdigest() == EXPECTED_SHA

import fitz
import paddle
from paddleocr import PaddleOCR
imports_seconds = time.perf_counter() - PIPELINE_START
assert paddle.__version__ == "2.6.2"
assert importlib.metadata.version("paddleocr") == "2.8.1"
assert not paddle.is_compiled_with_cuda()
render_start = time.perf_counter()
pages = []
with fitz.open(copy) as pdf:
    assert len(pdf) == 2
    for number, page in enumerate(pdf, 1):
        assert not page.get_text().strip(), "Expected a scan without embedded text"
        page_start = time.perf_counter()
        png = ROOT / f"page-{number}.png"
        pix = page.get_pixmap(dpi=300, colorspace=fitz.csRGB, alpha=False)
        pix.save(png)
        pages.append(dict(page=number, png=str(png), width=pix.width, height=pix.height,
                          dpi=300, render_seconds=time.perf_counter()-page_start,
                          png_sha256=hashlib.sha256(png.read_bytes()).hexdigest()))
render_seconds = time.perf_counter() - render_start
models = json.loads((ROOT / "models.json").read_text(encoding="utf-8-sig"))
model_paths = {m["kind"]:m["directory"] for m in models}
init_start = time.perf_counter()
ocr = PaddleOCR(use_angle_cls=True, lang="ch", use_gpu=False,
                cpu_threads=10, enable_mkldnn=False,
                det_model_dir=model_paths["det"], rec_model_dir=model_paths["rec"],
                cls_model_dir=model_paths["cls"])
init_seconds = time.perf_counter() - init_start
print(f"IMPORTS {imports_seconds:.6f}s RENDER {render_seconds:.6f}s INIT {init_seconds:.6f}s", flush=True)
ocr_start = time.perf_counter()
for page in pages:
    start = time.perf_counter()
    raw = ocr.ocr(page["png"], cls=True)
    page["ocr_seconds"] = time.perf_counter() - start
    lines = (raw[0] if raw else None) or []
    page["lines"] = [dict(box=[[float(x),float(y)] for x,y in box], text=text,
                         confidence=float(confidence)) for box,(text,confidence) in lines]
    page["text"] = "\n".join(line["text"] for line in page["lines"])
    (ROOT / "ocr.partial.json").write_text(json.dumps(pages,ensure_ascii=False,indent=2),encoding="utf-8")
    print(f"PAGE {page['page']} {page['ocr_seconds']:.6f}s\n{page['text']}", flush=True)
ocr_elapsed_seconds = time.perf_counter() - ocr_start
assert hashlib.sha256(SOURCE.read_bytes()).hexdigest() == EXPECTED_SHA
result = dict(schema_version=1, status="SUCCESS", started=started,
    completed=datetime.datetime.now().astimezone().isoformat(), machine=platform.node(),
    user=os.environ.get("USERNAME"), python=sys.version, executable=sys.executable,
    platform=platform.platform(), cpu_count=os.cpu_count(), gpu=False,
    paddle=paddle.__version__, paddleocr=importlib.metadata.version("paddleocr"),
    pymupdf=importlib.metadata.version("PyMuPDF"), numpy=importlib.metadata.version("numpy"),
    input=dict(original=str(SOURCE), copy=str(copy), sha256=EXPECTED_SHA, bytes=copy.stat().st_size,
               original_sha_after=hashlib.sha256(SOURCE.read_bytes()).hexdigest()),
    config=dict(lang="ch", use_angle_cls=True, cls=True, use_gpu=False,
                cpu_threads=10, enable_mkldnn=False),
    models=models, pages=pages,
    timing=dict(imports_and_copy_seconds=imports_seconds, render_seconds=render_seconds,
                model_init_seconds=init_seconds,
                ocr_sum_seconds=sum(p["ocr_seconds"] for p in pages),
                ocr_loop_seconds=ocr_elapsed_seconds,
                cold_pipeline_seconds=time.perf_counter()-PIPELINE_START,
                excludes="installation and model downloads; includes imports, copy, render, init and OCR"))
(ROOT / "ocr.json").write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding="utf-8")
(ROOT / "ocr.txt").write_text("\n\n".join(f"第{p['page']}页\n{p['text']}" for p in pages),encoding="utf-8")
print(json.dumps(result["timing"], ensure_ascii=False), flush=True)

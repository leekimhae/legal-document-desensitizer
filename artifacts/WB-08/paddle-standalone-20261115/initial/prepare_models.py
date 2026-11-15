"""Download official v4 Chinese detection/recognition and v2 angle models only."""
import hashlib
import json
import tarfile
import time
import urllib.request
from pathlib import Path

root = Path(r"C:\PaddleTest")
cache = Path.home() / ".paddleocr" / "whl"
models = [
    ("det", "PP-OCRv4/chinese/ch_PP-OCRv4_det_infer.tar", "det/ch"),
    ("rec", "PP-OCRv4/chinese/ch_PP-OCRv4_rec_infer.tar", "rec/ch"),
    ("cls", "dygraph_v2.0/ch/ch_ppocr_mobile_v2.0_cls_infer.tar", "cls"),
]
records = []
for kind, remote, subdir in models:
    url = "https://paddleocr.bj.bcebos.com/" + remote
    archive = root / remote.rsplit("/", 1)[-1]
    start = time.perf_counter()
    urllib.request.urlretrieve(url, archive)
    target = cache / subdir
    target.mkdir(parents=True, exist_ok=True)
    with tarfile.open(archive) as tar:
        for member in tar.getmembers():
            destination = (target / member.name).resolve()
            if not destination.is_relative_to(target.resolve()) or member.issym() or member.islnk():
                raise ValueError("Unsafe model archive")
        tar.extractall(target)
    model_dir = target / archive.stem
    assert (model_dir / "inference.pdmodel").is_file()
    assert (model_dir / "inference.pdiparams").is_file()
    records.append(dict(kind=kind, url=url, directory=str(model_dir), seconds=time.perf_counter()-start,
                        sha256=hashlib.sha256(archive.read_bytes()).hexdigest(),
                        files={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in model_dir.iterdir() if p.is_file()}))
(root / "models.json").write_text(json.dumps(records, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(records, ensure_ascii=False), flush=True)

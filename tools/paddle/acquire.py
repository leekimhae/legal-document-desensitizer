"""Explicit, maintenance-only acquisition and offline assembly of Paddle CPU runtime.

The application never imports this module or downloads dependencies. Use
--online-maintenance to populate the verified cache, then --assemble offline.
Existing runtime directories are never replaced or deleted.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import email
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import sys
import tarfile
import urllib.request
import uuid
import zipfile

ROOT = Path(__file__).resolve().parents[2]
VERSIONS = {"python": "3.10.11", "paddlepaddle": "3.3.1", "paddleocr": "3.7.0", "paddlex": "3.7.2"}
# pip's cross-version resolver can evaluate dependency markers using the host
# interpreter. Pin the Python 3.10-only dependencies explicitly, then verify
# the assembled interpreter with `pip check` before releasing its lock.
PY310_DEPENDENCIES = {"async-timeout": "5.0.1", "exceptiongroup": "1.3.1", "tomli": "2.5.0"}
MODEL_PREFIX = "https://paddle-model-ecology.bj.bcebos.com/paddlex/official_inference_model/paddle3.0.0/"
MODELS = [
    {"kind": "det", "name": "PP-OCRv6_small_det", "parameterSha256": "5043d4ccc8d63402ccea8feefcee4db57077431a873e78d2191836a178a492da"},
    {"kind": "rec", "name": "PP-OCRv6_small_rec", "parameterSha256": "406e1e689c9a7fbb04178007a3fe10cf852afe7bf8bb3bc6dbb9d532b13bd907"},
    {"kind": "cls", "name": "PP-LCNet_x1_0_textline_ori", "parameterSha256": "0de2bcf996cf553e2b848dd7b1769dafffc6917b1ccdf55c1d8efe7909fbf743"},
]
PYTHON_URL = "https://www.python.org/ftp/python/3.10.11/python-3.10.11-embed-amd64.zip"
MAX_EXPANDED_BYTES = 3 * 1024**3


def digest(path):
    result = hashlib.sha256()
    with Path(path).open("rb") as stream:
        for chunk in iter(lambda: stream.read(4 * 1024**2), b""):
            result.update(chunk)
    return result.hexdigest()


def record(path, root):
    path, root = Path(path), Path(root)
    return {"path": path.relative_to(root).as_posix(), "bytes": path.stat().st_size, "sha256": digest(path)}


def inventory(root):
    root = Path(root)
    records = []
    for path in sorted(root.rglob("*")):
        if path.is_symlink():
            raise ValueError("Runtime symlinks are forbidden")
        if path.is_file() and "__pycache__" not in path.parts and path.suffix not in {".pyc", ".pyo"}:
            records.append(record(path, root))
    return records


def download(url, path, *, sha256=None, max_bytes=512 * 1024**2):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        actual = digest(path)
        if sha256 and actual != sha256:
            raise ValueError("Existing artifact differs; retained for inspection")
        return actual
    partial = path.with_name(path.name + ".partial-" + uuid.uuid4().hex)
    with urllib.request.urlopen(url, timeout=60) as source, partial.open("xb") as target:
        count = 0
        while chunk := source.read(4 * 1024**2):
            count += len(chunk)
            if count > max_bytes:
                raise ValueError("Artifact exceeds acquisition limit")
            target.write(chunk)
    actual = digest(partial)
    if sha256 and actual != sha256:
        raise ValueError("Official artifact digest mismatch; partial retained")
    partial.rename(path)
    return actual


def safe_name(name):
    if not isinstance(name, str) or not name or "\\" in name or ":" in name or "\x00" in name:
        raise ValueError("Unsafe archive path")
    value = PurePosixPath(name)
    if value.is_absolute() or ".." in value.parts or any(part.endswith((" ", ".")) for part in value.parts):
        raise ValueError("Unsafe archive path")
    return value


def _zip_plan(archive, mapper):
    plan, total, seen = [], 0, set()
    for item in archive.infolist():
        safe_name(item.filename)
        if (item.external_attr >> 16) & 0o170000 == 0o120000:
            raise ValueError("Archive links are forbidden")
        if item.is_dir():
            continue
        output = mapper(item.filename)
        safe_name(output)
        folded = output.casefold()
        if folded in seen:
            raise ValueError("Duplicate archive destination")
        seen.add(folded)
        total += item.file_size
        if total > MAX_EXPANDED_BYTES:
            raise ValueError("Archive expansion limit exceeded")
        plan.append((item, output))
    return plan


def _extract_zip(artifact, target, mapper):
    target = Path(target)
    with zipfile.ZipFile(artifact) as archive:
        plan = _zip_plan(archive, mapper)
        # Validate all members before writing any member.
        for item, relative in plan:
            output = target / relative
            output.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(item) as source, output.open("xb") as destination:
                shutil.copyfileobj(source, destination)


def extract_zip(artifact, target):
    _extract_zip(artifact, target, lambda name: name)


def wheel_destination(name):
    parts = PurePosixPath(name).parts
    if parts and parts[0].endswith(".data"):
        if len(parts) < 3:
            raise ValueError("Invalid wheel data path")
        scheme, relative = parts[1], "/".join(parts[2:])
        prefixes = {"purelib": "python/Lib/site-packages", "platlib": "python/Lib/site-packages",
                    "scripts": "python/Scripts", "headers": "python/Include", "data": "python"}
        if scheme not in prefixes:
            raise ValueError("Unknown wheel installation scheme")
        return prefixes[scheme] + "/" + relative
    return "python/Lib/site-packages/" + name


def extract_wheel(artifact, runtime):
    _extract_zip(artifact, runtime, wheel_destination)


def extract_tar(artifact, target):
    target = Path(target)
    with tarfile.open(artifact, "r:*") as archive:
        members, total, seen = archive.getmembers(), 0, set()
        for item in members:
            safe_name(item.name)
            if not (item.isfile() or item.isdir()):
                raise ValueError("Archive links and special files are forbidden")
            folded = item.name.casefold()
            if folded in seen:
                raise ValueError("Duplicate archive destination")
            seen.add(folded)
            total += item.size
            if total > MAX_EXPANDED_BYTES:
                raise ValueError("Archive expansion limit exceeded")
        for item in members:
            if not item.isfile():
                continue
            output = target / item.name
            output.parent.mkdir(parents=True, exist_ok=True)
            with archive.extractfile(item) as source, output.open("xb") as destination:
                shutil.copyfileobj(source, destination)


def model_revision(models):
    canonical = json.dumps(models, ensure_ascii=True, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def make_runtime_lock(runtime):
    runtime = Path(runtime)
    models = []
    for model in MODELS:
        directory = runtime / "models" / model["name"]
        required = {"inference.json", "inference.pdiparams", "inference.yml"}
        if not directory.is_dir() or not required.issubset({path.name for path in directory.iterdir() if path.is_file()}):
            raise ValueError("Required Paddle model files are missing: " + model["name"])
        model_files = [{**item, "path": "models/" + model["name"] + "/" + item["path"]}
                       for item in inventory(directory)]
        models.append({"kind": model["kind"], "name": model["name"],
                       "directory": "models/" + model["name"], "files": model_files})
    return {"schemaVersion": 1, **VERSIONS, "modelRevision": model_revision(models),
            "models": models, "files": inventory(runtime)}


def _write_json(path, value):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", "utf-8")


def acquire_models(cache, refs):
    cache, refs = Path(cache), Path(refs)
    previous = {}
    manifest = refs / "acquisition.json"
    if manifest.exists():
        previous = {item["path"]: item for item in json.loads(manifest.read_text("utf-8"))["artifacts"]}
    sources = [("python.zip", PYTHON_URL)]
    sources += [("models/" + item["name"] + "_infer.tar", MODEL_PREFIX + item["name"] + "_infer.tar") for item in MODELS]

    def transfer(item):
        relative, url = item
        print("Downloading " + relative, flush=True)
        download(url, cache / relative, sha256=previous.get(relative, {}).get("sha256"))
        return {**record(cache / relative, cache), "url": url}

    with ThreadPoolExecutor(max_workers=4) as pool:
        records = list(pool.map(transfer, sources))
    _write_json(refs / "source-artifacts.json", {"schemaVersion": 1, "artifacts": records})
    return records


def wheel_identity(path):
    with zipfile.ZipFile(path) as archive:
        metadata = [name for name in archive.namelist()
                    if len(PurePosixPath(name).parts) == 2 and name.endswith(".dist-info/METADATA")]
        if len(metadata) != 1:
            raise ValueError("Wheel must contain one metadata record")
        message = email.message_from_bytes(archive.read(metadata[0]))
        return message["Name"], message["Version"]


def acquire_wheels(cache, refs, *, skip_download=False):
    cache, refs = Path(cache), Path(refs)
    wheels = cache / "wheels"
    wheels.mkdir(parents=True, exist_ok=True)
    if not skip_download:
        command = [sys.executable, "-m", "pip", "download", "--disable-pip-version-check",
                   "--platform", "win_amd64", "--python-version", "3.10", "--implementation", "cp", "--abi", "cp310",
                   "--only-binary=:all:", "--dest", str(wheels)]
        frozen = ROOT / "tools/paddle/requirements.txt"
        if frozen.exists():
            command += ["--no-deps", "--require-hashes", "-r", str(frozen)]
        else:
            command += ["paddlepaddle==3.3.1", "paddleocr==3.7.0", "paddlex==3.7.2", "pip==25.3",
                        *[name + "==" + version for name, version in PY310_DEPENDENCIES.items()]]
        with (cache / "pip-download.log").open("w", encoding="utf-8") as log:
            subprocess.run(command, stdout=log, stderr=subprocess.STDOUT, check=True)
    records, requirements = [], []
    def verify_wheel(wheel):
        name, version = wheel_identity(wheel)
        api = f"https://pypi.org/pypi/{name}/{version}/json"
        with urllib.request.urlopen(api, timeout=60) as source:
            metadata = json.load(source)
        matches = [item for item in metadata["urls"] if item["filename"] == wheel.name]
        if len(matches) != 1:
            raise ValueError("Wheel is absent from official PyPI release: " + wheel.name)
        official = matches[0]
        actual = record(wheel, cache)
        if actual["sha256"] != official["digests"]["sha256"] or actual["bytes"] != official["size"]:
            raise ValueError("PyPI artifact digest mismatch: " + wheel.name)
        return ({**actual, "url": official["url"], "package": name, "version": version},
                f'{name}=={version} --hash=sha256:{actual["sha256"]}')
    with ThreadPoolExecutor(max_workers=8) as pool:
        for artifact, requirement in pool.map(verify_wheel, sorted(wheels.glob("*.whl"))):
            records.append(artifact)
            requirements.append(requirement)
    found = {item["package"].lower().replace("_", "-"): item["version"] for item in records}
    for name in ("paddlepaddle", "paddleocr", "paddlex"):
        if found.get(name) != VERSIONS[name]:
            raise ValueError("Missing pinned core wheel: " + name)
    if any(found.get(name) != version for name, version in PY310_DEPENDENCIES.items()):
        raise ValueError("Missing pinned Python 3.10 conditional dependency wheel")
    (ROOT / "tools/paddle/requirements.txt").write_text("# Windows x64 / CPython 3.10; every wheel verified against official PyPI metadata.\n" + "\n".join(sorted(requirements, key=str.casefold)) + "\n", "utf-8")
    return records


def build_runtime(cache, destination, manifest):
    cache, destination = Path(cache), Path(destination)
    if destination.exists() and any(destination.iterdir()):
        raise ValueError("Nonempty runtime destination is retained; use a new destination")
    if manifest.get("schemaVersion") != 1 or any(manifest.get(name) != version for name, version in VERSIONS.items()):
        raise ValueError("Acquisition runtime version mismatch")
    artifacts = manifest.get("artifacts", [])
    if not artifacts:
        raise ValueError("Acquisition manifest is empty")
    for name in ("paddlepaddle", "paddleocr", "paddlex"):
        found = [item for item in artifacts if item.get("package", "").lower() == name]
        if len(found) != 1 or found[0].get("version") != VERSIONS[name]:
            raise ValueError("Acquisition core package version mismatch: " + name)
    found = {item.get("package", "").lower().replace("_", "-"): item.get("version") for item in artifacts}
    if any(found.get(name) != version for name, version in PY310_DEPENDENCIES.items()):
        raise ValueError("Acquisition Python 3.10 conditional dependency mismatch")
    for item in artifacts:
        safe_name(item["path"])
        path = cache / item["path"]
        if path.stat().st_size != item["bytes"] or digest(path) != item["sha256"]:
            raise ValueError("Acquisition cache mismatch: " + item["path"])
    destination.mkdir(parents=True, exist_ok=True)
    extract_zip(cache / "python.zip", destination / "python")
    for item in artifacts:
        if item["path"].endswith(".whl"):
            extract_wheel(cache / item["path"], destination)
    (destination / "python/python310._pth").write_text("python310.zip\n.\nLib\nLib/site-packages\nimport site\n", "ascii")
    for model in MODELS:
        extract_tar(cache / "models" / (model["name"] + "_infer.tar"), destination / "models")
        target = destination / "models" / model["name"]
        # Official BOS archives use the canonical model name as their root.
        legacy = target.with_name(model["name"] + "_infer")
        if not target.exists() and legacy.is_dir():
            legacy.rename(target)
        if digest(target / "inference.pdiparams") != model["parameterSha256"]:
            raise ValueError("Official model parameter digest mismatch: " + model["name"])
    return make_runtime_lock(destination)


def validate_runtime_versions(actual):
    if any(actual.get(name) != version for name, version in VERSIONS.items()) or actual.get("cuda") is not False:
        raise ValueError("Embedded runtime version/CPU verification failed")
    return actual


def verify_runtime(runtime):
    executable = str(Path(runtime).resolve() / "python/python.exe")
    environment = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1",
                   "PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK": "True", "HF_HUB_OFFLINE": "1"}
    code = ("import sys,json,importlib.metadata as m; import paddle,paddleocr,paddlex; "
            "print(json.dumps({'python':sys.version.split()[0],'paddlepaddle':paddle.__version__,"
            "'paddleocr':m.version('paddleocr'),'paddlex':m.version('paddlex'),"
            "'cuda':paddle.is_compiled_with_cuda()}))")
    versions = subprocess.run([executable, "-B", "-c", code], check=True, capture_output=True,
                              text=True, env=environment, timeout=120)
    actual = validate_runtime_versions(json.loads(versions.stdout.strip().splitlines()[-1]))
    subprocess.run([executable, "-B", "-m", "pip", "check"], check=True, capture_output=True,
                   text=True, env=environment, timeout=120)
    return actual


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--online-maintenance", action="store_true")
    mode.add_argument("--assemble", action="store_true")
    parser.add_argument("--models-only", action="store_true")
    parser.add_argument("--skip-wheel-download", action="store_true")
    parser.add_argument("--cache", type=Path, default=ROOT / ".runtime/paddle-artifacts")
    parser.add_argument("--destination", type=Path, default=ROOT / ".runtime/paddleocr-cpu")
    args = parser.parse_args()
    refs = ROOT / "references/paddle"
    if args.online_maintenance:
        sources = acquire_models(args.cache, refs)
        if args.models_only:
            print("Official Python and model artifacts acquired", flush=True)
            return
        wheels = acquire_wheels(args.cache, refs, skip_download=args.skip_wheel_download)
        _write_json(refs / "acquisition.json", {"schemaVersion": 1, **VERSIONS, "artifacts": sources + wheels})
        print(f"Verified acquisition manifest: {len(wheels)} wheels", flush=True)
        return
    manifest = json.loads((refs / "acquisition.json").read_text("utf-8"))
    lock = build_runtime(args.cache, args.destination, manifest)
    verified = verify_runtime(args.destination)
    serialized = json.dumps(lock, ensure_ascii=False, indent=2) + "\n"
    if len(serialized.encode("utf-8")) > 16 * 1024**2:
        raise ValueError("Runtime lock exceeds consumer's 16 MiB limit")
    (refs / "runtime-lock.json").write_text(serialized, "utf-8")
    _write_json(refs / "model-lock.json", {"schemaVersion": 1, "modelRevision": lock["modelRevision"], "models": lock["models"], "sources": MODELS})
    print(json.dumps({"runtime": str(args.destination), "modelRevision": lock["modelRevision"],
                      "files": len(lock["files"]), "bytes": sum(item["bytes"] for item in lock["files"]),
                      "lockBytes": len(serialized.encode("utf-8")), "verifiedVersions": verified}), flush=True)


if __name__ == "__main__":
    main()

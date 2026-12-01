#!/bin/bash
set -euo pipefail
umask 022

usage() {
  echo "Usage: bash $0 --python-dir <relocatable CPython 3.12> --wheelhouse <macOS wheels> --models-dir <models> [--arch arm64|x86_64|universal]" >&2
  exit 2
}
[[ $(uname -s) == Darwin ]] || { echo "Requires macOS" >&2; exit 1; }
arch=$(uname -m)
python_dir= wheelhouse= models=
while [[ $# -gt 0 ]]; do
  [[ $# -ge 2 ]] || usage
  case "$1" in
    --python-dir) python_dir=$2 ;;
    --wheelhouse) wheelhouse=$2 ;;
    --models-dir) models=$2 ;;
    --arch) arch=$2 ;;
    *) usage ;;
  esac
  shift 2
done
case "$arch" in
  arm64|x86_64) targets=("$arch") ;;
  universal) targets=(arm64 x86_64) ;;
  *) usage ;;
esac
[[ -n $python_dir && -n $wheelhouse && -n $models ]] || usage
source_python=$(cd "$python_dir" && pwd -P)
wheelhouse=$(cd "$wheelhouse" && pwd -P)
models=$(cd "$models" && pwd -P)
root=$(cd "$(dirname "$0")/../.." && pwd -P)
lock="$root/references/paddle/runtime-lock.json"
runtime="$root/.runtime"
[[ -x "$source_python/bin/python3" && ! -e "$source_python/pyvenv.cfg" ]] || usage
mkdir -p "$runtime"
for entry in python paddleocr-cpu; do
  if [[ -e "$runtime/$entry" || -L "$runtime/$entry" ]]; then
    echo "$runtime/$entry already exists. Use a fresh macOS build checkout." >&2; exit 1
  fi
done
stage=$(mktemp -d "$runtime/.macos-python.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/home" "$stage/tmp" "$stage/paddleocr-cpu"
/usr/bin/ditto --noqtn "$source_python" "$stage/python"
py="$stage/python/bin/python3"
xcrun lipo "$py" -verify_arch "${targets[@]}"

# Isolate both package resolution and import checks from the builder's pip config,
# user site, proxy, caches and network. A missing wheel must fail offline.
offline() {
  /usr/bin/env -i PATH=/usr/bin:/bin HOME="$stage/home" TMPDIR="$stage/tmp" \
    LC_CTYPE=UTF-8 PIP_CONFIG_FILE=/dev/null PYTHONNOUSERSITE=1 \
    PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK=True HF_HUB_OFFLINE=1 \
    /usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network*)' "$@"
}
offline "$py" -I -B - "$stage/python" "$arch" <<'PY'
from pathlib import Path
import platform, sys

prefix = Path(sys.argv[1]).resolve()
if (sys.platform != "darwin" or sys.version_info[:2] != (3, 12)
    or sys.implementation.name != "cpython" or Path(sys.base_prefix).resolve() != prefix
    or Path(sys.prefix).resolve() != prefix or not Path(sys.executable).resolve().is_relative_to(prefix)
    or any(not Path(p).resolve().is_relative_to(prefix) for p in sys.path)):
    sys.exit("Supply a relocatable, self-contained macOS CPython 3.12 distribution")
if sys.argv[2] != "universal" and platform.machine() != sys.argv[2]:
    sys.exit("Run the preparation under the requested CPU architecture")
for p in prefix.rglob("*"):
    if p.is_symlink() and (p.readlink().is_absolute() or not p.resolve(strict=True).is_relative_to(prefix)):
        sys.exit("Standalone Python contains an external or non-relocatable symlink")
PY
versions=$(offline "$py" -I -B -c \
  'import json,sys; d=json.load(open(sys.argv[1])); print(*(d[k] for k in ("paddlepaddle","paddleocr","paddlex")))' "$lock")
read -r paddle_version ocr_version x_version <<< "$versions"
pdfium=$(sed -nE 's/^(pypdfium2==[0-9.]+) .*/\1/p' "$root/tools/paddle/requirements.txt")
[[ -n $pdfium ]] || { echo "Missing PDFium dependency pin" >&2; exit 1; }
offline "$py" -I -B -m pip --disable-pip-version-check --no-cache-dir install \
  --no-index --only-binary=:all: --find-links "$wheelhouse" --no-compile \
  "paddlepaddle==$paddle_version" "paddleocr==$ocr_version" "paddlex[ocr]==$x_version" "$pdfium"
offline "$py" -I -B -m pip check
offline "$py" -I -B "$root/tools/macos/patch-paddle-avx-probe.py"
offline "$py" -I -B - "$lock" "$models" "$stage/paddleocr-cpu" "$arch" <<'PY'
import hashlib, json, platform, sys
from importlib.metadata import version
from pathlib import Path
import paddle
from paddleocr import PaddleOCR
import pypdfium2

lock_file, source, output = map(Path, sys.argv[1:4])
lock = json.loads(lock_file.read_bytes())
versions = {k: version(k) for k in ("paddlepaddle", "paddleocr", "paddlex")}
if any(value != lock[key] for key, value in versions.items()) or paddle.is_compiled_with_cuda():
    sys.exit("Paddle CPU package versions do not match the lock")
if float(paddle.to_tensor([1.0]).cpu().numpy()[0]) != 1:
    sys.exit("Paddle CPU smoke check failed")
models = lock["models"]
revision = hashlib.sha256(json.dumps(models, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
if revision != lock["modelRevision"] or [m["name"] for m in models] != [
    "PP-OCRv6_small_det", "PP-OCRv6_small_rec", "PP-LCNet_x1_0_textline_ori"
]:
    sys.exit("Unexpected Paddle model revision or model set")
for model in models:
    directory = Path("models", model["name"])
    if model["directory"] != directory.as_posix():
        sys.exit("Invalid locked model directory")
    for record in model["files"]:
        relative = Path(record["path"])
        if relative.parent != directory or relative.name in ("", ".", ".."):
            sys.exit("Invalid locked model file")
        src = source / model["name"] / relative.name
        if not src.resolve(strict=True).is_relative_to(source) or not src.is_file():
            sys.exit("Invalid model input")
        dest = output / relative
        dest.parent.mkdir(parents=True, exist_ok=True)
        sha = hashlib.sha256()
        with src.open("rb") as inp, dest.open("xb") as out:
            while chunk := inp.read(1024 * 1024):
                out.write(chunk)
                sha.update(chunk)
        if dest.stat().st_size != record["bytes"] or sha.hexdigest() != record["sha256"]:
            sys.exit("Locked model file does not match: " + relative.as_posix())
# Exercise actual model loading while the OS denies network access. Use only
# the three verified directories, with the same CPU options as the adapter.
by_kind = {model["kind"]: model for model in models}
options = {}
for kind, option in [("det", "text_detection"), ("rec", "text_recognition"), ("cls", "textline_orientation")]:
    options[option + "_model_name"] = by_kind[kind]["name"]
    options[option + "_model_dir"] = str(output / by_kind[kind]["directory"])
PaddleOCR(**options, device="cpu", engine="paddle_static", enable_mkldnn=False, cpu_threads=1,
          use_doc_orientation_classify=False, use_doc_unwarping=False, use_textline_orientation=True)
receipt = {"arch": sys.argv[4], "python": platform.python_version(), **versions, "modelRevision": revision}
(output / "macos-runtime.json").write_text(json.dumps(receipt, sort_keys=True, indent=2) + "\n")

# pip console scripts normally point to the absolute staging interpreter.
# Preserve each entry point when Finder moves the app into /Applications.
bin_dir = Path(sys.prefix) / "bin"
marker = bytes(str(bin_dir) + "/", "utf-8")
launcher = b"#!/bin/sh\n'''exec' \"$(/usr/bin/dirname \"$0\")/python3\" \"$0\" \"$@\"\n' '''\n"
for script in bin_dir.iterdir():
    if script.is_symlink() or not script.is_file():
        continue
    with script.open("rb") as stream:
        first = stream.readline(4096)
        if not first.startswith(b"#!"):
            continue
        if first == b"#!/bin/sh\n":
            second = stream.readline(4096)
            if not second.startswith(b"'''exec' ") or marker not in second or stream.readline(32) != b"' '''\n":
                continue
        elif marker not in first:
            continue
        body = stream.read()
    script.write_bytes(launcher + body)
PY
# A universal Python executable may still load single-architecture extensions.
while IFS= read -r -d '' binary; do
  xcrun lipo "$binary" -verify_arch "${targets[@]}"
done < <(find "$stage/python" -type f \( -name '*.so' -o -name '*.dylib' \) -print0)

# Publish without replacing existing directories, even if two builders raced.
offline "$py" -I -B - "$stage" "$runtime" <<'PY'
import ctypes, os, sys
from pathlib import Path
stage, runtime = map(Path, sys.argv[1:])
rename = ctypes.CDLL(None, use_errno=True).renamex_np
rename.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint]
def exclusive(src, dst):
    if rename(os.fsencode(src), os.fsencode(dst), 4):  # RENAME_EXCL on Darwin
        err = ctypes.get_errno()
        raise OSError(err, os.strerror(err), str(dst))
exclusive(stage / "paddleocr-cpu", runtime / "paddleocr-cpu")
try:
    exclusive(stage / "python", runtime / "python")
except BaseException:
    exclusive(runtime / "paddleocr-cpu", stage / "paddleocr-cpu")
    raise
PY
echo "Prepared .runtime/python/bin/python3 and .runtime/paddleocr-cpu/models ($arch)"

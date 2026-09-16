"""Build the dependency-only offline ZIP from already verified local artifacts."""
import hashlib
import json
from pathlib import Path
import sys
import uuid
import zipfile

sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "python-core"))
from desensitizer_core.markitdown_runtime import (
    LOCK_PATH, RUNTIME, assert_ancestors, assert_plain, safe_relative, verify_runtime,
)


def main():
    lock = json.loads(LOCK_PATH.read_text("utf-8"))
    verify_runtime(RUNTIME, lock["files"])
    files = {}
    for artifact in lock["artifacts"]:
        path = REPO / ".runtime/markitdown-wheelhouse" / safe_relative(artifact["filename"])
        assert_plain(path)
        data = path.read_bytes()
        if len(data) != artifact["bytes"] or hashlib.sha256(data).hexdigest() != artifact["sha256"]:
            raise ValueError("Wheel integrity failure")
        files[path.relative_to(REPO).as_posix()] = data
    reference_root = REPO / "references/markitdown"
    selected = [p for p in reference_root.rglob("*") if p.is_file() and p.name != "offline-bundle.json"]
    selected += [REPO / name for name in ["tools/markitdown/prepare.py",
        "python-core/desensitizer_core/markitdown_runtime.py", "python-core/desensitizer_core/markitdown_adapter.py",
        "python-core/requirements-markitdown.lock"]]
    for path in selected:
        assert_ancestors(path.parent)
        assert_plain(path)
        files[path.relative_to(REPO).as_posix()] = path.read_bytes()
    output = REPO / "releases/markitdown/markitdown-0.1.7-cp312-win_amd64-offline.zip"
    output.parent.mkdir(parents=True, exist_ok=True)
    assert_ancestors(output.parent)
    temporary = output.parent / (".bundle-" + uuid.uuid4().hex + ".zip")
    try:
        with zipfile.ZipFile(temporary, "x", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
            for name, data in sorted(files.items()):
                member = zipfile.ZipInfo(name, date_time=(2026, 9, 8, 0, 0, 0))
                member.compress_type = zipfile.ZIP_DEFLATED
                archive.writestr(member, data)
        temporary.replace(output)
    finally:
        temporary.unlink(missing_ok=True)
    with output.open("rb") as source:
        digest = hashlib.file_digest(source, "sha256").hexdigest()
    record = {"schemaVersion": 1, "file": output.relative_to(REPO).as_posix(),
              "bytes": output.stat().st_size, "sha256": digest,
              "scope": "Dependency overlay for the repository with its existing Python 3.12.10 embedded runtime; not a standalone app installer.",
              "entries": [{"path": name, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
                          for name, data in sorted(files.items())]}
    (reference_root / "offline-bundle.json").write_text(json.dumps(record, indent=2) + "\n", "utf-8")
    print(json.dumps({"file": record["file"], "bytes": record["bytes"], "sha256": digest}))


if __name__ == "__main__":
    main()

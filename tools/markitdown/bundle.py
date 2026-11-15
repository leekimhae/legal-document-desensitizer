"""Build the dependency-only offline ZIP from already verified local artifacts."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import sys
import zipfile

sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "python-core"))
from desensitizer_core.markitdown_runtime import (
    LOCK_PATH, RUNTIME, assert_ancestors, assert_plain, safe_relative, verify_runtime,
)


def _new_output(path):
    path = Path(path)
    if not path.is_absolute():
        path = REPO / path
    path = path.parent.resolve() / path.name
    if path.name in ('', '.', '..') or not path.parent.is_relative_to(REPO.resolve()):
        raise ValueError('Bundle outputs must stay inside the repository')
    if os.path.lexists(path):
        raise FileExistsError('Choose a new output name: ' + str(path))
    return path


def build_bundle(output, manifest_path):
    output, manifest_path = _new_output(output), _new_output(manifest_path)
    if output == manifest_path:
        raise ValueError('ZIP and manifest must have different output paths')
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
    selected = [p for p in reference_root.rglob("*") if p.is_file() and p != manifest_path
                and not (p.name.startswith('offline-bundle') and p.suffix == '.json')]
    selected += [REPO / name for name in ["tools/markitdown/prepare.py",
        "python-core/desensitizer_core/markitdown_runtime.py", "python-core/desensitizer_core/markitdown_adapter.py",
        "python-core/requirements-markitdown.lock"]]
    for path in selected:
        assert_ancestors(path.parent)
        assert_plain(path)
        files[path.relative_to(REPO).as_posix()] = path.read_bytes()
    output.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    assert_ancestors(output.parent)
    assert_ancestors(manifest_path.parent)
    created = []
    try:
        # Exclusive creation protects both names even if another process creates
        # one after the preflight.  Only handles created here may be cleaned up.
        with output.open('xb') as destination:
            info = os.fstat(destination.fileno())
            created.append((output, (info.st_dev, info.st_ino)))
            with zipfile.ZipFile(destination, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
                for name, data in sorted(files.items()):
                    member = zipfile.ZipInfo(name, date_time=(2026, 9, 8, 0, 0, 0))
                    member.compress_type = zipfile.ZIP_DEFLATED
                    archive.writestr(member, data)
        with output.open("rb") as source:
            digest = hashlib.file_digest(source, "sha256").hexdigest()
        record = {"schemaVersion": 1, "file": output.relative_to(REPO).as_posix(),
                  "bytes": output.stat().st_size, "sha256": digest,
                  "scope": "Dependency overlay for the repository with its existing Python 3.12.10 embedded runtime; not a standalone app installer.",
                  "entries": [{"path": name, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
                              for name, data in sorted(files.items())]}
        with manifest_path.open('x', encoding='utf-8', newline='\n') as destination:
            info = os.fstat(destination.fileno())
            created.append((manifest_path, (info.st_dev, info.st_ino)))
            destination.write(json.dumps(record, indent=2) + '\n')
    except BaseException:
        for path, expected_identity in reversed(created):
            if os.path.lexists(path):
                info = path.lstat()
                if (info.st_dev, info.st_ino) == expected_identity:
                    path.unlink()
        raise
    return record


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', default='releases/markitdown/markitdown-0.1.7-cp312-win_amd64-offline.zip',
                        help='New ZIP path inside the repository; existing files are refused')
    parser.add_argument('--manifest', default='references/markitdown/offline-bundle.json',
                        help='New independent manifest path; existing files are refused')
    args = parser.parse_args(argv)
    record = build_bundle(args.output, args.manifest)
    print(json.dumps({"file": record["file"], "bytes": record["bytes"], "sha256": record['sha256']}))


if __name__ == "__main__":
    main()

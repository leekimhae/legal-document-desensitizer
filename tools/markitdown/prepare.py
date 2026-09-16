"""Offline-only wheel preparation. No pip, site initialization or network calls."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import stat
import sys
import uuid
import zipfile

sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "python-core"))
from desensitizer_core.markitdown_runtime import (
    LOCK_PATH, RUNTIME, RuntimeIntegrityError, assert_ancestors, assert_plain,
    safe_relative, verify_runtime,
)


def validate_member(member: zipfile.ZipInfo) -> str:
    safe_relative(member.orig_filename.rstrip("/"))
    name = safe_relative(member.filename.rstrip("/"))
    mode = member.external_attr >> 16
    if (member.flag_bits & 1 or stat.S_ISLNK(mode)
            or (stat.S_IFMT(mode) not in (0, stat.S_IFREG, stat.S_IFDIR))):
        raise RuntimeIntegrityError()
    return name


def prepare(wheelhouse: Path, destination: Path, lock: dict) -> None:
    assert_ancestors(wheelhouse)
    assert_ancestors(destination.parent)
    if destination.exists() or destination.is_symlink():
        verify_runtime(destination, lock["files"])
        return
    # Validate all artifacts before creating a staging directory.
    for artifact in lock["artifacts"]:
        path = wheelhouse / safe_relative(artifact["filename"])
        info = assert_plain(path)
        with path.open("rb") as source:
            digest = hashlib.file_digest(source, "sha256").hexdigest()
        if info.st_size != artifact["bytes"] or digest != artifact["sha256"]:
            raise RuntimeIntegrityError()
    # Inherit the installation parent's ACL. mkdtemp uses owner-only permissions
    # on Windows, which would strand the published tree when build/run users differ.
    staging = destination.parent / (".markitdown-staging-" + uuid.uuid4().hex)
    staging.mkdir()
    try:
        seen = set()
        for artifact in lock["artifacts"]:
            # Recheck the exact bytes used by ZipFile, preventing a check/read substitution.
            data = (wheelhouse / artifact["filename"]).read_bytes()
            if hashlib.sha256(data).hexdigest() != artifact["sha256"]:
                raise RuntimeIntegrityError()
            import io
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                for member in archive.infolist():
                    name = validate_member(member)
                    if member.is_dir():
                        continue
                    if name.casefold() in seen:
                        raise RuntimeIntegrityError()
                    seen.add(name.casefold())
                    target = staging / name
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with target.open("xb") as output:
                        output.write(archive.read(member))
        verify_runtime(staging, lock["files"])
        # Windows rename refuses an existing destination; never publish partial contents.
        staging.rename(destination)
    finally:
        if staging.exists():
            assert_ancestors(staging)
            if staging.parent != destination.parent or not staging.name.startswith(".markitdown-staging-"):
                raise RuntimeIntegrityError()
            shutil.rmtree(staging)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--wheelhouse", type=Path, default=REPO / ".runtime/markitdown-wheelhouse")
    args = parser.parse_args()
    prepare(args.wheelhouse.absolute(), RUNTIME, json.loads(LOCK_PATH.read_text("utf-8")))
    print("MarkItDown 0.1.7 offline runtime verified")


if __name__ == "__main__":
    main()

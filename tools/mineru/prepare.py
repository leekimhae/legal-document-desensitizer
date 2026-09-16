"""Install a reviewed MinerU CPU runtime using local artifacts only."""
from __future__ import annotations

import argparse
from contextlib import ExitStack
import json
import os
from pathlib import Path
import shutil
import stat
import struct
import sys
import tempfile
import zipfile

sys.dont_write_bytecode = True
try:
    from . import integrity
except ImportError:
    # Embedded Python's isolated ._pth does not add the script directory.
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import integrity

MAX_EXPANSION_RATIO = 1000
RATIO_CHECK_MIN_BYTES = 1024 * 1024
MAX_CENTRAL_DIRECTORY_BYTES = 64 * 1024 * 1024


def _check_zip_directory(handle):
    """Bound central-directory allocation before ZipFile reads it into memory."""
    handle.seek(0, os.SEEK_END)
    size = handle.tell()
    tail_size = min(size, 65535 + 22)
    handle.seek(size - tail_size)
    tail = handle.read(tail_size)
    offset = tail.rfind(b"PK\x05\x06")
    if offset < 0 or offset + 22 > len(tail):
        raise ValueError("ZIP end record is missing")
    end = struct.unpack("<4s4H2IH", tail[offset:offset + 22])
    if offset + 22 + end[7] != len(tail) or end[1] or end[2] or end[3] != end[4]:
        raise ValueError("Invalid or multipart ZIP end record")
    count, central_bytes, central_offset = end[4:7]
    central_end = size - tail_size + offset
    # ZIP64 stores sizes/counts in an end record pointed to by its locator.
    if count == 65535 or central_bytes == 0xFFFFFFFF or central_offset == 0xFFFFFFFF:
        if central_end < 20:
            raise ValueError("ZIP64 locator is missing")
        handle.seek(central_end - 20)
        locator = struct.unpack("<4sIQI", handle.read(20))
        if locator[0] != b"PK\x06\x07" or locator[1] != 0 or locator[3] != 1:
            raise ValueError("Invalid or multipart ZIP64 locator")
        zip64_offset = locator[2]
        if zip64_offset + 56 > central_end - 20:
            raise ValueError("ZIP64 end record is out of bounds")
        handle.seek(zip64_offset)
        end64 = struct.unpack("<4sQ2H2I4Q", handle.read(56))
        if (end64[0] != b"PK\x06\x06" or end64[1] < 44
                or zip64_offset + 12 + end64[1] != central_end - 20
                or end64[4] or end64[5] or end64[6] != end64[7]):
            raise ValueError("Invalid or multipart ZIP64 end record")
        count, central_bytes, central_offset = end64[7:10]
        central_end = zip64_offset
    if (count > integrity.MAX_FILES or central_bytes > MAX_CENTRAL_DIRECTORY_BYTES
            or central_offset + central_bytes != central_end):
        raise ValueError("ZIP central directory exceeds limits or has invalid bounds")
    handle.seek(0)


def _archive_members(archive, target, records, index):
    members = archive.infolist()
    if len(members) > integrity.MAX_FILES:
        raise ValueError("Archive has excessive member count")
    seen = set()
    result = []
    for member in members:
        # orig_filename preserves NUL text that ZipInfo.filename truncates.
        raw = member.orig_filename
        directory = raw.endswith("/")
        name = integrity.safe_relative(raw[:-1] if directory else raw)
        if name.casefold() in seen:
            raise ValueError(f"Duplicate ZIP member: {name}")
        seen.add(name.casefold())
        mode = member.external_attr >> 16
        file_type = stat.S_IFMT(mode)
        if (file_type not in (0, stat.S_IFDIR if directory else stat.S_IFREG)
                or member.external_attr & 0x400
                or member.flag_bits & (1 | 64 | 8192)):
            raise ValueError(f"Linked, special or encrypted ZIP member: {name}")
        if member.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
            raise ValueError(f"Unsupported ZIP compression: {name}")
        final = target + "/" + name
        index.add(final, directory=directory)
        if directory:
            if member.file_size:
                raise ValueError("ZIP directory contains data")
            continue
        record = records.get(final)
        if record is None or member.file_size != record["bytes"]:
            raise ValueError(f"ZIP member is absent from lock or has wrong size: {final}")
        if (member.file_size > RATIO_CHECK_MIN_BYTES
                and member.file_size > max(member.compress_size, 1) * MAX_EXPANSION_RATIO):
            raise ValueError(f"Excessive ZIP expansion ratio: {final}")
        result.append((member, final))
    return result


def prepare(source: Path, destination: Path, lock: dict) -> dict:
    """Verify artifacts, stage and verify the tree, then publish by rename.

    An existing destination is only verified, never changed. Source files are
    opened read-only, verified before staging, and consumed from those same
    handles. Every installed byte must match an entry in the reviewed lock.
    """
    integrity.validate_lock(lock)
    source = Path(os.path.abspath(source))
    destination = Path(os.path.abspath(destination))
    if os.path.lexists(destination):
        summary = integrity.verify_tree(destination, lock["files"])
        return {"status": "verified", "destination": str(destination), **summary}
    if source == destination or source in destination.parents or destination in source.parents:
        raise ValueError("Artifact source and destination must be separate trees")
    artifact_records = {a["path"]: a for a in lock["artifacts"]}
    actual = integrity.inventory(source)
    if actual.keys() != artifact_records.keys():
        raise ValueError("Artifact source has missing or extra files")
    records = {r["path"]: r for r in lock["files"]}
    index = integrity.PathIndex()
    staging = None
    try:
        with ExitStack() as opened:
            handles = {}
            # Keep all source handles open from hash verification through use.
            for name, path in actual.items():
                handle = opened.enter_context(integrity.stable_open(path))
                integrity.verify_stream(handle, artifact_records[name])
                handle.seek(0)
                handles[name] = handle
            actions = []
            for artifact in lock["artifacts"]:
                handle = handles[artifact["path"]]
                if artifact["kind"] == "zip":
                    _check_zip_directory(handle)
                    archive = opened.enter_context(zipfile.ZipFile(handle))
                    members = _archive_members(archive, artifact["target"], records, index)
                    actions.extend((archive, member, final) for member, final in members)
                else:
                    index.add(artifact["target"])
                    actions.append((handle, None, artifact["target"]))
            final_paths = {path for path, directory in index.entries.values() if not directory}
            if final_paths != records.keys():
                raise ValueError("Artifacts do not supply exactly the locked installed files")
            parent = integrity.checked_directory(destination.parent, create=True)
            staging = Path(tempfile.mkdtemp(prefix=f".{destination.name}.staging-", dir=parent))
            for container, member, final in actions:
                target = staging / final
                integrity.checked_directory(target.parent, create=True)
                with target.open("xb") as output:
                    if member is None:
                        integrity.verify_stream(container, records[final], output=output)
                    else:
                        with container.open(member, "r") as stream:
                            integrity.verify_stream(stream, records[final], output=output)
            summary = integrity.verify_tree(staging, lock["files"])
            if integrity.inventory(source).keys() != actual.keys():
                raise ValueError("Artifact file list changed during installation")
        # Closing ExitStack runs all source before/after identity checks first.
        integrity.checked_directory(destination.parent)
        if os.path.lexists(destination):
            raise ValueError("Destination appeared while staging; refusing overwrite")
        # On the supported Windows platform os.rename never replaces a target.
        # The same-parent staging directory guarantees a same-volume rename.
        os.rename(staging, destination)
        staging = None
        return {"status": "installed", "destination": str(destination), **summary}
    finally:
        if staging is not None:
            shutil.rmtree(staging)


def main(argv=None) -> int:
    repo = Path(__file__).resolve().parents[2]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=repo / ".runtime/mineru-artifacts")
    parser.add_argument("--destination", type=Path, default=repo / ".runtime/mineru-3.4.5-cpu")
    parser.add_argument("--lock", type=Path, default=repo / "references/mineru/runtime-lock.json")
    parser.add_argument("--verify-only", action="store_true")
    args = parser.parse_args(argv)
    try:
        lock = integrity.load_lock(args.lock)
        result = (integrity.verify_tree(args.destination, lock["files"]) if args.verify_only
                  else prepare(args.source, args.destination, lock))
        print(json.dumps(result, ensure_ascii=True))
        return 0
    except (ValueError, OSError, zipfile.BadZipFile, RuntimeError) as error:
        print(f"MinerU installation refused: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

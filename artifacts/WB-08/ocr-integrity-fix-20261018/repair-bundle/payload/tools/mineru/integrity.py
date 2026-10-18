"""Standard-library-only verification for the reviewed offline MinerU lock.

The lock is supplied by a trusted installer/reviewed release. Hash agreement is
integrity relative to that lock, not proof of upstream authorship. This module
does not provide a sandbox against a malicious administrator or protect files
after verification; runtime access controls belong to the consuming product.
"""
from __future__ import annotations

from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import unicodedata
from urllib.parse import urlsplit

CHUNK_SIZE = 1024 * 1024
MAX_FILE_BYTES = 8 * 1024 ** 3
MAX_TREE_BYTES = 16 * 1024 ** 3
MAX_FILES = 200_000
MAX_LOCK_BYTES = 64 * 1024 ** 2
_REPARSE = 0x400
_RESERVED = re.compile(r"^(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³])$", re.I)


def safe_relative(value: str) -> str:
    """Accept one unambiguous portable Windows-relative path, without cleanup."""
    if not isinstance(value, str) or not value or len(value) > 4096:
        raise ValueError("Invalid relative path")
    if unicodedata.normalize("NFC", value) != value:
        raise ValueError("Noncanonical Unicode path")
    for part in value.split("/"):
        if (not part or part in (".", "..") or part[-1] in " ."
                or any(ord(c) < 32 or c in '\\:<>"|?*' for c in part)
                or _RESERVED.fullmatch(part.split(".")[0])):
            raise ValueError(f"Unsafe relative path: {value!r}")
    return value


class PathIndex:
    """Detect file/directory conflicts and case collisions in every component."""
    def __init__(self):
        self.entries = {}

    def add(self, path: str, *, directory: bool = False) -> None:
        parts = safe_relative(path).split("/")
        for end in range(1, len(parts) + 1):
            name = "/".join(parts[:end])
            key = name.casefold()
            is_directory = end < len(parts) or directory
            previous = self.entries.get(key)
            if previous is not None:
                if previous != (name, is_directory) or not is_directory:
                    raise ValueError(f"Duplicate, case collision or path conflict: {path}")
            else:
                self.entries[key] = (name, is_directory)


def _records(records, *, installed: bool) -> dict:
    if not isinstance(records, list) or not records or len(records) > MAX_FILES:
        raise ValueError("Invalid or excessive file list")
    index = PathIndex()
    result = {}
    total = 0
    for record in records:
        if not isinstance(record, dict):
            raise ValueError("Invalid file record")
        path = safe_relative(record.get("path"))
        if installed and ("/" not in path or path.split("/")[0] not in ("packages", "python", "models")):
            raise ValueError(f"Unrecognized installed path: {path}")
        index.add(path)
        size = record.get("bytes")
        digest = record.get("sha256")
        if type(size) is not int or not 0 <= size <= MAX_FILE_BYTES:
            raise ValueError(f"Invalid or excessive file size: {path}")
        if not isinstance(digest, str) or re.fullmatch(r"[0-9a-f]{64}", digest) is None:
            raise ValueError(f"Invalid SHA-256: {path}")
        total += size
        if total > MAX_TREE_BYTES:
            raise ValueError("Total file bytes exceed installation budget")
        result[path] = record
    return result


def validate_lock(lock: dict) -> dict:
    """Validate the fixed CPU recipe before trusting any paths or allocations."""
    fixed = {"schemaVersion": 1, "mineru": "3.4.5", "python": "3.12.10",
             "platform": "win_amd64", "backend": "transformers", "device": "cpu"}
    if not isinstance(lock, dict):
        raise ValueError("Lock must be an object")
    for key, value in fixed.items():
        if type(lock.get(key)) is not type(value) or lock.get(key) != value:
            raise ValueError(f"Unsupported locked {key}")
    model = lock.get("model")
    if (not isinstance(model, dict)
            or model.get("repository") != "opendatalab/MinerU2.5-Pro-2605-1.2B"
            or model.get("revision") != "bff20d4ae2bf202df9f45284b4d43681555a97ed"):
        raise ValueError("Unsupported model or unpinned model revision")
    files = _records(lock.get("files"), installed=True)
    artifacts = _records(lock.get("artifacts"), installed=False)
    for artifact in artifacts.values():
        target = safe_relative(artifact.get("target"))
        kind = artifact.get("kind")
        if kind == "zip":
            if target not in ("python", "packages"):
                raise ValueError("ZIP target must be python or packages")
        elif kind == "file":
            if target not in files:
                raise ValueError(f"Artifact target is not locked: {target}")
            if any(artifact[key] != files[target][key] for key in ("bytes", "sha256")):
                raise ValueError(f"Artifact and final file disagree: {target}")
        else:
            raise ValueError("Unsupported artifact kind")
        url = artifact.get("url")
        if not isinstance(url, str):
            raise ValueError("Artifact provenance URL is missing")
        parsed = urlsplit(url)
        if (parsed.scheme != "https" or not parsed.hostname or parsed.username
                or parsed.password or any(ord(c) < 33 for c in url)):
            raise ValueError("Artifact provenance must be an HTTPS URL")
    return lock


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"Duplicate JSON key: {key}")
        result[key] = value
    return result


def load_lock(path: Path) -> dict:
    with stable_open(Path(path)) as file:
        if os.fstat(file.fileno()).st_size > MAX_LOCK_BYTES:
            raise ValueError("Lock exceeds size limit")
        data = file.read(MAX_LOCK_BYTES + 1)
        if len(data) > MAX_LOCK_BYTES:
            raise ValueError("Lock exceeds size limit")
    return validate_lock(json.loads(data.decode("utf-8"), object_pairs_hook=_unique_object))


def _check_node(path: Path, info, *, directory: bool) -> None:
    if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & _REPARSE:
        raise ValueError(f"Links/reparse points are forbidden: {path}")
    if directory:
        if not stat.S_ISDIR(info.st_mode):
            raise ValueError(f"Expected directory: {path}")
    elif not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise ValueError(f"Expected regular file with one link: {path}")


def checked_directory(path: Path, *, create: bool = False) -> Path:
    """Check ancestors before use; never resolve away a link before checking it."""
    path = Path(os.path.abspath(path))
    for node in [*reversed(path.parents), path]:
        try:
            info = node.lstat()
        except FileNotFoundError:
            if not create:
                raise
            node.mkdir()
            info = node.lstat()
        _check_node(node, info, directory=True)
    return path


def _reject_streams(path: Path) -> None:
    """NTFS named streams are files outside the manifest's ordinary namespace."""
    if os.name != "nt":
        return
    import ctypes
    from ctypes import wintypes

    class StreamData(ctypes.Structure):
        _fields_ = [("StreamSize", ctypes.c_longlong), ("cStreamName", wintypes.WCHAR * 296)]

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    first = kernel.FindFirstStreamW
    first.argtypes = [wintypes.LPCWSTR, ctypes.c_int, ctypes.POINTER(StreamData), wintypes.DWORD]
    first.restype = wintypes.HANDLE
    next_stream = kernel.FindNextStreamW
    next_stream.argtypes = [wintypes.HANDLE, ctypes.POINTER(StreamData)]
    next_stream.restype = wintypes.BOOL
    close = kernel.FindClose
    close.argtypes = [wintypes.HANDLE]
    close.restype = wintypes.BOOL
    data = StreamData()
    handle = first(str(path), 0, ctypes.byref(data), 0)
    if handle == ctypes.c_void_p(-1).value:
        error = ctypes.get_last_error()
        if error == 38:  # ERROR_HANDLE_EOF: no streams (e.g. empty directory).
            return
        raise OSError(error, "Cannot enumerate file streams", str(path))
    try:
        while True:
            if data.cStreamName != "::$DATA":
                raise ValueError(f"Named data streams are forbidden: {path}")
            if not next_stream(handle, ctypes.byref(data)):
                error = ctypes.get_last_error()
                if error != 38:
                    raise OSError(error, "Cannot enumerate file streams", str(path))
                break
    finally:
        close(handle)


def _identity(info):
    return (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns,
            info.st_nlink, stat.S_IFMT(info.st_mode),
            getattr(info, "st_file_attributes", 0))


def _read_descriptor(path: Path):
    if os.name != "nt":
        return os.open(path, os.O_RDONLY | getattr(os, "O_BINARY", 0) | getattr(os, "O_NOFOLLOW", 0))
    import ctypes
    from ctypes import wintypes
    import msvcrt
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateFileW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD,
                                  ctypes.c_void_p, wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
    kernel.CreateFileW.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel.CloseHandle.restype = wintypes.BOOL
    # GENERIC_READ, FILE_SHARE_READ, OPEN_EXISTING, OPEN_REPARSE_POINT:
    # keep all writers and replacement/deletion handles out until verification ends.
    handle = kernel.CreateFileW(str(path), 0x80000000, 1, None, 3, 0x00200000, None)
    if handle == ctypes.c_void_p(-1).value:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        return msvcrt.open_osfhandle(handle, os.O_RDONLY | os.O_BINARY)
    except BaseException:
        kernel.CloseHandle(handle)
        raise


@contextmanager
def stable_open(path: Path):
    """Hash and consume a file on one handle, with before/after identity checks."""
    path = Path(path)
    checked_directory(path.parent)
    before = path.lstat()
    _check_node(path, before, directory=False)
    _reject_streams(path)
    windows_read_lock = os.name == "nt"
    descriptor = _read_descriptor(path)
    try:
        file = os.fdopen(descriptor, "rb")
    except BaseException:
        os.close(descriptor)
        raise
    with file:
        opened = os.fstat(file.fileno())
        _check_node(path, opened, directory=False)
        if _identity(before) != _identity(opened):
            raise ValueError(f"File replaced during open: {path}")
        yield file
        after = os.fstat(file.fileno())
        _check_node(path, after, directory=False)
        current = path.lstat()
        _check_node(path, current, directory=False)
        # Windows path stat/fstat differ for executable permission bits and,
        # on some Python versions, creation-versus-change ctime semantics.
        # Path ctime remains checked. A Windows handle locked against writes and
        # deletion can still observe ChangeTime updates from permission metadata;
        # identity, size, mtime, attributes and complete SHA remain mandatory.
        if (_identity(opened) != _identity(after) or _identity(after) != _identity(current)
                or (not windows_read_lock and opened.st_ctime_ns != after.st_ctime_ns)
                or before.st_ctime_ns != current.st_ctime_ns):
            raise ValueError(f"File changed during verification: {path}")
        checked_directory(path.parent)
        _reject_streams(path)


def verify_stream(file, record: dict, *, output=None) -> None:
    digest = hashlib.sha256()
    size = 0
    while True:
        chunk = file.read(CHUNK_SIZE)
        if not chunk:
            break
        size += len(chunk)
        if size > record["bytes"] or size > MAX_FILE_BYTES:
            raise ValueError(f"File exceeds locked size: {record['path']}")
        digest.update(chunk)
        if output is not None:
            output.write(chunk)
    if size != record["bytes"] or digest.hexdigest() != record["sha256"]:
        raise ValueError(f"File size or SHA-256 mismatch: {record['path']}")


def inventory(root: Path) -> dict:
    root = checked_directory(root)
    _reject_streams(root)
    result = {}
    index = PathIndex()
    pending = [root]
    count = 0
    while pending:
        directory = pending.pop()
        with os.scandir(directory) as entries:
            for entry in entries:
                count += 1
                if count > MAX_FILES * 2:
                    raise ValueError("Too many filesystem entries")
                path = Path(entry.path)
                relative = path.relative_to(root).as_posix()
                # Windows DirEntry.stat caches directory-enumeration metadata,
                # whose st_ino/st_nlink can be zero; lstat queries the file.
                info = path.lstat()
                is_directory = stat.S_ISDIR(info.st_mode)
                _check_node(path, info, directory=is_directory)
                _reject_streams(path)
                index.add(relative, directory=is_directory)
                if is_directory:
                    pending.append(path)
                else:
                    result[relative] = path
    return result


def verify_tree(root: Path, files: list) -> dict:
    records = _records(files, installed=True)
    actual = inventory(Path(root))
    if actual.keys() != records.keys():
        raise ValueError(f"Installed file list mismatch: missing={len(records.keys() - actual.keys())}, extra={len(actual.keys() - records.keys())}")
    for relative, path in actual.items():
        with stable_open(path) as file:
            verify_stream(file, records[relative])
    if inventory(Path(root)).keys() != actual.keys():
        raise ValueError("File tree changed during verification")
    return {"files": len(records), "bytes": sum(record["bytes"] for record in records.values())}

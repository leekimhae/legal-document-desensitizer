"""Verify the separate, immutable parser dependency tree before importing it.

This integrity gate assumes a trusted installation and fresh embedded interpreter.
The OS sandbox and read-only runtime grant belong to the T03.2 process host.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
import threading

REPO = Path(__file__).resolve().parents[2]
RUNTIME = REPO / ".runtime/markitdown-0.1.7"
LOCK_PATH = REPO / "references/markitdown/runtime-lock.json"
_activation_lock = threading.Lock()
_activated = False


class RuntimeIntegrityError(Exception):
    def __init__(self):
        super().__init__("MARKITDOWN_RUNTIME_INTEGRITY")


def safe_relative(value: str) -> str:
    if not isinstance(value, str) or not value or "\\" in value:
        raise RuntimeIntegrityError()
    for part in value.split("/"):
        if (not part or part in (".", "..") or part[-1] in " ."
                or re.search(r'[\x00-\x1f<>:"|?*]', part)
                or part.split(".")[0].upper() in {"CON", "PRN", "AUX", "NUL",
                    *(f"COM{i}" for i in range(1, 10)), *(f"LPT{i}" for i in range(1, 10))}):
            raise RuntimeIntegrityError()
    return value


def assert_plain(path: Path, *, directory: bool = False):
    info = path.lstat()
    if (info.st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT
            if hasattr(info, "st_file_attributes") else stat.S_ISLNK(info.st_mode)):
        raise RuntimeIntegrityError()
    if directory:
        if not stat.S_ISDIR(info.st_mode):
            raise RuntimeIntegrityError()
    elif not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise RuntimeIntegrityError()
    return info


def is_confined_job() -> bool:
    """Check actual OS containment, never an environment flag or caller claim."""
    if sys.platform != "win32":
        return False
    import ctypes
    from ctypes import wintypes
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    security = ctypes.WinDLL("advapi32", use_last_error=True)
    kernel.GetCurrentProcess.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel.IsProcessInJob.argtypes = [wintypes.HANDLE, wintypes.HANDLE, ctypes.POINTER(wintypes.BOOL)]
    security.OpenProcessToken.argtypes = [wintypes.HANDLE, wintypes.DWORD, ctypes.POINTER(wintypes.HANDLE)]
    security.GetTokenInformation.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p,
                                           wintypes.DWORD, ctypes.POINTER(wintypes.DWORD)]
    token, in_job = wintypes.HANDLE(), wintypes.BOOL()
    process = kernel.GetCurrentProcess()
    if not kernel.IsProcessInJob(process, None, ctypes.byref(in_job)) or not in_job.value:
        return False
    if not security.OpenProcessToken(process, 0x0008, ctypes.byref(token)):
        return False
    try:
        contained, size = wintypes.DWORD(), wintypes.DWORD()
        return bool(security.GetTokenInformation(token, 29, ctypes.byref(contained),
                                                 ctypes.sizeof(contained), ctypes.byref(size))
                    and contained.value == 1)
    finally:
        kernel.CloseHandle(token)


def _check_boundary(boundary):
    if boundary is not None and (not isinstance(boundary, Path) or boundary != REPO or not is_confined_job()):
        raise RuntimeIntegrityError()


def assert_ancestors(path: Path, boundary=None):
    ancestors = (path.absolute(), *path.absolute().parents)
    if boundary is not None:
        if boundary not in ancestors:
            raise RuntimeIntegrityError()
        ancestors = ancestors[:ancestors.index(boundary) + 1]
    for ancestor in reversed(ancestors):
        assert_plain(ancestor, directory=True)


def verify_runtime(root: Path, entries: list[dict], *, ancestry_boundary=None) -> None:
    try:
        _check_boundary(ancestry_boundary)
        assert_ancestors(root, ancestry_boundary)
        expected = {}
        directories = set()
        for entry in entries:
            name = safe_relative(entry["path"])
            key = name.casefold()
            if key in expected or not re.fullmatch(r"[0-9a-f]{64}", entry["sha256"]):
                raise RuntimeIntegrityError()
            expected[key] = entry
            directories.update(p.as_posix().casefold() for p in Path(name).parents if p != Path("."))
        actual = set()
        for parent, dirs, files in os.walk(root, followlinks=False):
            for name in dirs:
                path = Path(parent) / name
                assert_plain(path, directory=True)
                if path.relative_to(root).as_posix().casefold() not in directories:
                    raise RuntimeIntegrityError()
            for name in files:
                path = Path(parent) / name
                info = assert_plain(path)
                key = path.relative_to(root).as_posix().casefold()
                entry = expected.get(key)
                if entry is None or key in actual or info.st_size != entry["bytes"]:
                    raise RuntimeIntegrityError()
                with path.open("rb") as source:
                    if hashlib.file_digest(source, "sha256").hexdigest() != entry["sha256"]:
                        raise RuntimeIntegrityError()
                actual.add(key)
        if actual != set(expected):
            raise RuntimeIntegrityError()
    except (OSError, KeyError, TypeError, ValueError):
        raise RuntimeIntegrityError() from None


def activate_runtime(*, ancestry_boundary=None) -> None:
    """The private host may own ancestry above REPO while the worker verifies its tree.

    The fixed native host has already rejected links and pinned every installation
    ancestor against rename, then verified/locked all code and dependency hashes.
    Ordinary callers retain full ancestry verification; only a real AppContainer
    inside an OS Job may use the exact installation boundary. No extra ancestor
    ACL, environment switch or caller-selected filesystem boundary is accepted.
    """
    global _activated
    with _activation_lock:
        _check_boundary(ancestry_boundary)
        if _activated:
            return
        if (sys.version_info[:3] != (3, 12, 10) or sys.platform != "win32"
                or sys.maxsize <= 2**32 or not sys.flags.isolated):
            raise RuntimeIntegrityError()
        lock = json.loads(LOCK_PATH.read_text("utf-8"))
        verify_runtime(RUNTIME, lock["files"], ancestry_boundary=ancestry_boundary)
        allowed = {str(REPO / "python-core").casefold(), str(REPO / ".runtime/python").casefold(),
                   str(REPO / ".runtime/python/python312.zip").casefold()}
        if any(str(Path(p).absolute()).casefold() not in allowed for p in sys.path):
            raise RuntimeIntegrityError()
        # No dependency may have been imported from a user/system site before verification.
        if any(name.split(".")[0] in lock["topLevelModules"] for name in sys.modules):
            raise RuntimeIntegrityError()
        sys.dont_write_bytecode = True
        sys.path.insert(0, str(RUNTIME))
        _activated = True

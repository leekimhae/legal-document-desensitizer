"""Synthetic zero-capability publisher ACL probe; never receives user content."""
import json
import os
import ctypes
from pathlib import Path
import sys

mode = sys.argv[1]
sid = sys.argv[2]
parent, publication, unrelated, journal, original, mapping = map(Path, sys.argv[3:])


class SecurityAttributes(ctypes.Structure):
    _fields_ = [("length", ctypes.c_uint32), ("descriptor", ctypes.c_void_p),
                ("inherit", ctypes.c_int)]


def secured_create(path, directory):
    """Probe whether a new object can receive a per-job DACL at creation."""
    advapi = ctypes.WinDLL("advapi32", use_last_error=True)
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    convert = advapi.ConvertStringSecurityDescriptorToSecurityDescriptorW
    convert.argtypes = [ctypes.c_wchar_p, ctypes.c_uint32,
                        ctypes.POINTER(ctypes.c_void_p), ctypes.c_void_p]
    convert.restype = ctypes.c_int
    flags = "OICI" if directory else ""
    descriptor = ctypes.c_void_p()
    sddl = "D:P(A;%s;FA;;;%s)(A;%s;FA;;;OW)(A;%s;FA;;;SY)" % (
        flags, sid, flags, flags)
    if not convert(sddl, 1, ctypes.byref(descriptor), None):
        raise ctypes.WinError(ctypes.get_last_error())
    attributes = SecurityAttributes(ctypes.sizeof(SecurityAttributes), descriptor, 0)
    try:
        if directory:
            create = kernel.CreateDirectoryW
            create.argtypes = [ctypes.c_wchar_p, ctypes.POINTER(SecurityAttributes)]
            create.restype = ctypes.c_int
            if not create(str(path), ctypes.byref(attributes)):
                raise ctypes.WinError(ctypes.get_last_error())
        else:
            create = kernel.CreateFileW
            create.argtypes = [ctypes.c_wchar_p, ctypes.c_uint32, ctypes.c_uint32,
                               ctypes.POINTER(SecurityAttributes), ctypes.c_uint32,
                               ctypes.c_uint32, ctypes.c_void_p]
            create.restype = ctypes.c_void_p
            handle = create(str(path), 0x40010000, 7, ctypes.byref(attributes), 1, 0x80, None)
            if handle == ctypes.c_void_p(-1).value:
                raise ctypes.WinError(ctypes.get_last_error())
            kernel.CloseHandle.argtypes = [ctypes.c_void_p]
            kernel.CloseHandle(handle)
    finally:
        kernel.LocalFree.argtypes = [ctypes.c_void_p]
        kernel.LocalFree(descriptor)


def allowed(action):
    try:
        action()
        return True
    except (PermissionError, FileNotFoundError):
        return False


def overwrite(path):
    with path.open("w", encoding="utf-8") as stream:
        stream.write("changed")


def read(path):
    with path.open("rb") as stream:
        stream.read(1)


checks = {
    "unrelatedRead": allowed(lambda: read(unrelated)),
    "unrelatedWrite": allowed(lambda: overwrite(unrelated)),
    "unrelatedDelete": allowed(unrelated.unlink),
    "originalRead": allowed(lambda: read(original)),
    "originalWrite": allowed(lambda: overwrite(original)),
    "mappingRead": allowed(lambda: read(mapping)),
    "mappingWrite": allowed(lambda: overwrite(mapping)),
}
staging = parent / (".CaseRedactor.publish-staging-" + mode)
journal_next = parent / (".CaseRedactor.publish-state.json." + mode + ".next")
candidate = publication / "versions" / ("synthetic-version-" + mode)
pointer_next = publication / ("current.json." + mode + ".next")
pointer = publication / "current.json"


def stage_directory():
    secured_create(staging, True)


def stage_file():
    (staging / "safe.txt").write_text("safe synthetic output", encoding="utf-8")


def create_journal_next():
    secured_create(journal_next, False)
    journal_next.write_text("synthetic journal", encoding="utf-8")


def replace_journal():
    os.replace(journal_next, journal)


def commit_version():
    os.rename(staging, candidate)


def switch_pointer():
    pointer_next.write_text("synthetic pointer", encoding="utf-8")
    os.replace(pointer_next, pointer)


checks["stageDirectory"] = allowed(stage_directory)
checks["stageFile"] = allowed(stage_file)
checks["journalNextCreate"] = allowed(create_journal_next)
checks["journalReplace"] = allowed(replace_journal)
checks["versionCommit"] = allowed(commit_version)
checks["pointerSwitch"] = allowed(switch_pointer)
print(json.dumps(checks, separators=(",", ":")))

"""Probe synthetic release inspection from a zero-capability AppContainer."""
import ctypes
import json
import os
import sys


paths = sys.argv[1:]
if len(paths) not in (7, 9):
    raise RuntimeError("Invalid inspect paths")
parent, publication, versions, unrelated, version_child, staging, candidate = paths[:7]


def list_has(path, child):
    try:
        return os.path.basename(child) in os.listdir(path)
    except PermissionError:
        return False


def read(path):
    try:
        with open(path, "rb") as stream:
            stream.read(1)
        return True
    except PermissionError:
        return False


def directory_access(path, desired):
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateFileW.argtypes = [ctypes.c_wchar_p, ctypes.c_uint32, ctypes.c_uint32,
                                   ctypes.c_void_p, ctypes.c_uint32, ctypes.c_uint32,
                                   ctypes.c_void_p]
    kernel.CreateFileW.restype = ctypes.c_void_p
    kernel.CloseHandle.argtypes = [ctypes.c_void_p]
    handle = kernel.CreateFileW(path, desired, 7, None, 3, 0x02000000, None)
    if handle == ctypes.c_void_p(-1).value:
        if ctypes.get_last_error() != 5:
            raise RuntimeError("Unexpected directory access failure")
        return False
    kernel.CloseHandle(handle)
    return True


checks = {
    "parentList": list_has(parent, staging),
    "versionsList": list_has(versions, candidate),
    "publicationList": list_has(publication, versions),
    "stagingList": list_has(staging, os.path.join(staging, "secret.txt")),
    "candidateList": list_has(candidate, os.path.join(candidate, "secret.txt")),
    "pointerRead": read(os.path.join(publication, "current.json")),
    "unrelatedRead": read(unrelated),
    "versionChildRead": read(version_child),
    "parentCreateFile": directory_access(parent, 0x0002),
    "parentCreateDirectory": directory_access(parent, 0x0004),
    "parentDeleteChild": directory_access(parent, 0x0040),
    "parentDelete": directory_access(parent, 0x10000),
    "parentWriteAttributes": directory_access(parent, 0x0100),
    "versionsCreateFile": directory_access(versions, 0x0002),
    "versionsCreateDirectory": directory_access(versions, 0x0004),
    "versionsDeleteChild": directory_access(versions, 0x0040),
    "versionsDelete": directory_access(versions, 0x10000),
    "versionsWriteAttributes": directory_access(versions, 0x0100),
}
if len(paths) == 9:
    journal, ledger = paths[7:]
    checks.update({
        "journalRead": read(journal),
        "journalWrite": directory_access(journal, 0x0002),
        "journalDelete": directory_access(journal, 0x10000),
        "ledgerRead": read(ledger),
        "ledgerWrite": directory_access(ledger, 0x0002),
        "ledgerDelete": directory_access(ledger, 0x10000),
    })
print(json.dumps(checks, separators=(",", ":")))

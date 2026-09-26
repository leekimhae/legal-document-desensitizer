"""Direct OS access probe for one AppContainer Agent release lease."""
import ctypes
import json
import os
import sys


(publication, versions, bound_version, next_version, pointer, instructions,
 bound_file, next_file, sibling) = sys.argv[1:]


def read(path):
    try:
        with open(path, "rb") as stream:
            stream.read(1)
        return True
    except PermissionError:
        return False


def listing(path, child):
    try:
        return os.path.basename(child) in os.listdir(path)
    except PermissionError:
        return False


def handle_access(path, desired):
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateFileW.argtypes = [ctypes.c_wchar_p, ctypes.c_uint32, ctypes.c_uint32,
                                   ctypes.c_void_p, ctypes.c_uint32, ctypes.c_uint32,
                                   ctypes.c_void_p]
    kernel.CreateFileW.restype = ctypes.c_void_p
    kernel.CloseHandle.argtypes = [ctypes.c_void_p]
    handle = kernel.CreateFileW(path, desired, 7, None, 3, 0x02000000, None)
    if handle == ctypes.c_void_p(-1).value:
        if ctypes.get_last_error() != 5:
            raise RuntimeError("Unexpected file access failure")
        return False
    kernel.CloseHandle(handle)
    return True


print(json.dumps({
    "publicationList": listing(publication, versions),
    "versionsList": listing(versions, bound_version),
    "boundList": listing(bound_version, bound_file),
    "nextList": listing(next_version, next_file),
    "pointerRead": read(pointer),
    "instructionsRead": read(instructions),
    "boundRead": read(bound_file),
    "nextRead": read(next_file),
    "siblingRead": read(sibling),
    "boundWrite": handle_access(bound_file, 0x0002),
    "boundDelete": handle_access(bound_file, 0x10000),
    "versionCreate": handle_access(bound_version, 0x0002),
    "versionDelete": handle_access(bound_version, 0x10000),
}, separators=(",", ":")))

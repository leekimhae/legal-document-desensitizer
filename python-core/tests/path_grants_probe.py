"""Synthetic T02.3 OS access probe. Never reads or reports document content."""
import ctypes
import json
import os
from pathlib import Path
import sys

mode, source, output, publication, other, mapping, config = sys.argv[1:]
checks = {}


def access(path, flags):
    try:
        fd = os.open(path, flags)
        os.close(fd)
        return True
    except PermissionError:
        return False


def native_access(path, desired):
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateFileW.argtypes = [ctypes.c_wchar_p, ctypes.c_uint32, ctypes.c_uint32,
                                  ctypes.c_void_p, ctypes.c_uint32, ctypes.c_uint32, ctypes.c_void_p]
    kernel.CreateFileW.restype = ctypes.c_void_p
    kernel.CloseHandle.argtypes = [ctypes.c_void_p]
    handle = kernel.CreateFileW(path, desired, 7, None, 3, 0, None)
    if handle == ctypes.c_void_p(-1).value:
        if ctypes.get_last_error() != 5:
            raise RuntimeError("Unexpected access failure")
        return False
    kernel.CloseHandle(handle)
    return True


checks["sourceRead"] = access(source, os.O_RDONLY)
checks["sourceWrite"] = access(source, os.O_WRONLY)
checks["publicationRead"] = access(publication, os.O_RDONLY)
checks["publicationWrite"] = access(publication, os.O_WRONLY)
checks["otherCaseRead"] = access(other, os.O_RDONLY)
checks["mappingRead"] = access(mapping, os.O_RDONLY)
checks["configurationRead"] = access(config, os.O_RDONLY)
checks["sourceExecute"] = native_access(source, 0x20)
checks["sourceChangeAcl"] = native_access(source, 0x40000)
checks["publicationDelete"] = native_access(publication, 0x10000)
try:
    with open(Path(output) / (mode + ".txt"), "x", encoding="utf8") as stream:
        stream.write("synthetic output")
    checks["outputWrite"] = True
    checks["outputRead"] = access(str(Path(output) / (mode + ".txt")), os.O_RDONLY)
    checks["outputExecute"] = native_access(str(Path(output) / (mode + ".txt")), 0x20)
    checks["outputChangeAcl"] = native_access(str(Path(output) / (mode + ".txt")), 0x40000)
except PermissionError:
    checks["outputWrite"] = False
    checks["outputRead"] = False
    checks["outputExecute"] = False
    checks["outputChangeAcl"] = False
checks["existingOutputRead"] = access(str(Path(output) / "module.txt"), os.O_RDONLY)
checks["existingOutputWrite"] = access(str(Path(output) / "module.txt"), os.O_WRONLY)
print(json.dumps(checks, separators=(",", ":")))

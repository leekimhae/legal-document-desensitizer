"""Adapt the pinned Paddle 3.3.1 CPU feature probe for a no-child-process worker."""
import base64
import csv
import hashlib
import io
from importlib.metadata import distribution
from pathlib import Path
import sys


def patch_source(source):
    start = source.index("    elif sysstr == 'darwin':", source.index("def avx_supported():"))
    end = source.index("    elif sysstr == 'windows':", start)
    upstream = source[start:end].encode("utf-8")
    if hashlib.sha256(upstream).hexdigest() != "47dffe68314bb4adf01a12a708817212671493b5e814b536cc063dc5090677c5":
        raise ValueError("Unrecognized pinned Paddle Darwin AVX probe")
    # AVX is an x86 feature. On Intel, query the same OS capability directly.
    # Neither architecture needs to exec a shell or an external sysctl binary.
    return source[:start] + """    elif sysstr == 'darwin':
        # CaseRedactor macOS adaptation: probe AVX without spawning a shell.
        if platform.machine() != 'x86_64':
            return False
        import ctypes
        query = ctypes.CDLL('/usr/lib/libSystem.B.dylib').sysctlbyname
        query.argtypes = [ctypes.c_char_p, ctypes.c_void_p, ctypes.POINTER(ctypes.c_size_t),
                          ctypes.c_void_p, ctypes.c_size_t]
        query.restype = ctypes.c_int
        flag = ctypes.c_int()
        size = ctypes.c_size_t(ctypes.sizeof(flag))
        return (query(b'hw.optional.avx1_0', ctypes.byref(flag), ctypes.byref(size), None, 0) == 0
                and size.value == ctypes.sizeof(flag) and bool(flag.value))
""" + source[end:]


def digest(data):
    encoded = base64.urlsafe_b64encode(hashlib.sha256(data).digest()).decode("ascii")
    return "sha256=" + encoded.rstrip("=")


def main():
    dist = distribution("paddlepaddle")
    if sys.platform != "darwin" or dist.version != "3.3.1":
        raise ValueError("Expected the staged macOS PaddlePaddle 3.3.1 wheel")
    name = "paddle/base/core.py"
    core = Path(dist.locate_file(name))
    record, = (Path(dist.locate_file(member)) for member in dist.files
               if member.name == "RECORD" and member.parent.name.endswith(".dist-info"))
    rows = list(csv.reader(io.StringIO(record.read_text(encoding="utf-8"))))
    entry, = (row for row in rows if row[0] == name)
    original = core.read_bytes()
    if entry[1:] != [digest(original), str(len(original))]:
        raise ValueError("Paddle CPU module differs from its wheel RECORD")
    patched = patch_source(original.decode("utf-8")).encode("utf-8")
    compile(patched, name, "exec")
    entry[1:] = [digest(patched), str(len(patched))]
    core.write_bytes(patched)
    with record.open("w", encoding="utf-8", newline="") as stream:
        csv.writer(stream).writerows(rows)


if __name__ == "__main__":
    main()

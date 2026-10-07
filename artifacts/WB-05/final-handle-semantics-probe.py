"""Diagnostic only: retain read handles during one checked local rename."""
import ctypes
import json
from pathlib import Path
import struct
import sys
import tempfile
sys.path.insert(0, 'python-core')
from desensitizer_core.sensitive import checked_io as c


def rename(k, handle, destination, flags, kind):
    name = ('\\\\?\\' + str(destination)).encode('utf-16le')
    offset = 2 * ctypes.sizeof(ctypes.c_void_p) + 4
    data = bytearray(offset + len(name) + 2)
    data[:4] = struct.pack('<I', flags)
    data[offset-4:offset] = struct.pack('<I', len(name))
    data[offset:offset+len(name)] = name
    raw = ctypes.create_string_buffer(bytes(data))
    result = k.SetFileInformationByHandle(handle, kind, raw, len(data))
    return bool(result), 0 if result else ctypes.get_last_error()


rows = []
k = c._kernel()
for directory in (False, True):
    for share in (1, 5):
        for flags, kind in ((1, 3), (3, 22)) if not directory else ((0, 3), (2, 22)):
            with tempfile.TemporaryDirectory(prefix='wb05-final-handle-probe-') as temp:
                root = Path(temp)
                source, destination = root / 'source', root / 'destination'
                if directory:
                    source.mkdir()
                    pinned = source / 'child'
                else:
                    pinned = destination
                    source.write_bytes(b'approved-new')
                pinned.write_bytes(b'approved-old')
                old = k.CreateFileW('\\\\?\\' + str(pinned), 0x80000080, share, None, 3, 0x00200000, None)
                assert old != ctypes.c_void_p(-1).value
                try:
                    blocked = False
                    try:
                        pinned.write_bytes(b'forbidden-write')
                    except PermissionError:
                        blocked = True
                    handle = k.CreateFileW('\\\\?\\' + str(source), 0x10081, 3, None, 3,
                                           0x02200000 if directory else 0x00200000, None)
                    assert handle != ctypes.c_void_p(-1).value
                    try:
                        ok, error = rename(k, handle, destination, flags, kind)
                        rows.append(dict(directory=directory, share=share, flags=flags, kind=kind,
                                         writerBlocked=blocked, renamed=ok, error=error))
                    finally:
                        k.CloseHandle(handle)
                finally:
                    k.CloseHandle(old)
print(json.dumps(rows))

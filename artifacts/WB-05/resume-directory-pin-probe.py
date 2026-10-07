"""Diagnostic only: Windows directory promotion with checked child handles."""
import ctypes
import json
from pathlib import Path
import struct
import sys
import tempfile
sys.path.insert(0, 'python-core')
from desensitizer_core.sensitive import checked_io as c

rows = []
for flags in (0, 2):
    with tempfile.TemporaryDirectory(prefix='wb05-directory-pin-') as temp:
        root = Path(temp)
        stage, destination = root / 'stage', root / 'version'
        stage.mkdir()
        child = stage / 'child'
        child.write_bytes(b'approved')
        k = c._kernel()
        handle = k.CreateFileW('\\\\?\\' + str(stage), 0x10081, 3, None, 3, 0x02200000, None)
        assert handle != ctypes.c_void_p(-1).value
        try:
            with c.reader(str(child)):
                name = ('\\\\?\\' + str(destination)).encode('utf-16le')
                offset = 2 * ctypes.sizeof(ctypes.c_void_p) + 4
                data = bytearray(offset + len(name) + 2)
                data[:4] = struct.pack('<I', flags)
                data[offset-4:offset] = struct.pack('<I', len(name))
                data[offset:offset+len(name)] = name
                raw = ctypes.create_string_buffer(bytes(data))
                result = k.SetFileInformationByHandle(handle, 22, raw, len(data))
                rows.append(dict(flags=flags, renamed=bool(result), error=ctypes.get_last_error() if not result else 0))
        finally:
            k.CloseHandle(handle)
print(json.dumps(rows))

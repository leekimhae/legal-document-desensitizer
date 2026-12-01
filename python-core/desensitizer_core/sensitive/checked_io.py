"""Checked handle writes for the bounded internal and publication writers.

Windows holds a directory handle without share-delete through promotion. File
checks occur before truncation/append, and the checked handle does the writing.
The trusted worker can bind a directory to Main's volume/file identity.
"""
from contextlib import contextmanager
from contextvars import ContextVar
import os
import re
import stat
import struct
import hashlib

_volume = ContextVar('checked_io_volume', default=None)


def _refuse():
    raise OSError('CHECKED_IO_REFUSED')


def _kernel():
    import ctypes
    k = ctypes.WinDLL('kernel32', use_last_error=True)
    k.CreateFileW.argtypes = [ctypes.c_wchar_p, ctypes.c_uint32, ctypes.c_uint32,
                             ctypes.c_void_p, ctypes.c_uint32, ctypes.c_uint32, ctypes.c_void_p]
    k.CreateFileW.restype = ctypes.c_void_p
    k.CloseHandle.argtypes = [ctypes.c_void_p]
    k.GetFileInformationByHandle.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
    k.GetFinalPathNameByHandleW.argtypes = [ctypes.c_void_p, ctypes.c_wchar_p, ctypes.c_uint32, ctypes.c_uint32]
    k.GetFinalPathNameByHandleW.restype = ctypes.c_uint32
    k.SetFileInformationByHandle.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p, ctypes.c_uint32]
    k.ReadFile.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_uint32,
                           ctypes.POINTER(ctypes.c_uint32), ctypes.c_void_p]
    return k


def _path(value):
    path = os.fspath(value)
    if not isinstance(path, str) or '\x00' in path:
        _refuse()
    if os.name == 'nt':
        if len(path) > 1024 or not re.match(r'^[A-Za-z]:[\\/]', path):
            _refuse()
        path = path.replace('/', '\\')
        if any(not part or part in ('.', '..') or ':' in part or part.endswith(('.', ' '))
               for part in path[3:].split('\\')):
            _refuse()
    elif not os.path.isabs(path):
        _refuse()
    return path


def _check(k, handle, path, directory=False, expected_identity=None):
    import ctypes
    raw = ctypes.create_string_buffer(52)
    if not k.GetFileInformationByHandle(handle, raw):
        _refuse()
    fields = struct.unpack('<13I', raw.raw)
    if fields[0] & 0x400 or bool(fields[0] & 0x10) != directory or (not directory and fields[10] != 1):
        _refuse()
    identity = '%08x:%08x%08x' % (fields[7], fields[11], fields[12])
    if expected_identity is not None and identity != expected_identity:
        _refuse()
    name = ctypes.create_unicode_buffer(32768)
    length = k.GetFinalPathNameByHandleW(handle, name, len(name), 0)
    if 0 < length < len(name):
        if name.value.lower() != ('\\\\?\\' + path).lower():
            _refuse()
    else:
        # Mount Manager is unavailable in AppContainer. A Main-provided identity
        # or an enclosing trusted directory fence still binds the volume.
        bound_volume = int(expected_identity[:8], 16) if expected_identity is not None else _volume.get()
        if bound_volume is None or fields[7] != bound_volume:
            _refuse()
        length = k.GetFinalPathNameByHandleW(handle, name, len(name), 4)
        if not 0 < length < len(name) or name.value.lower() != path[2:].lower():
            _refuse()
    return identity, fields[7]


@contextmanager
def pinned_directory(path, expected_identity=None):
    path = _path(path)
    if os.name == 'nt':
        import ctypes
        k = _kernel()
        handle = k.CreateFileW('\\\\?\\' + path, 0x81, 3, None, 3, 0x02200000, None)
        if handle == ctypes.c_void_p(-1).value:
            _refuse()
        token = None
        try:
            identity, volume = _check(k, handle, path, True, expected_identity)
            token = _volume.set(volume)
            yield identity
        finally:
            if token is not None:
                _volume.reset(token)
            k.CloseHandle(handle)
    else:
        if os.path.realpath(path) != path or not stat.S_ISDIR(os.lstat(path).st_mode):
            _refuse()
        descriptor = os.open(path, os.O_RDONLY | getattr(os, 'O_DIRECTORY', 0) | getattr(os, 'O_NOFOLLOW', 0))
        try:
            info = os.fstat(descriptor)
            identity = '%08x:%016x' % (info.st_dev, info.st_ino)
            if not stat.S_ISDIR(info.st_mode) or (expected_identity is not None and identity != expected_identity):
                _refuse()
            yield identity
        finally:
            os.close(descriptor)


@contextmanager
def writer(path, append=False, expected_identity=None):
    """Open without truncation, check that handle, then enable the requested write."""
    path = _path(path)
    if os.name == 'nt':
        import ctypes
        import msvcrt
        k = _kernel()
        # DELETE permits cleaning a newly-created file if its validation fails.
        access = 0x00110084 if append else 0x40010080
        handle = k.CreateFileW('\\\\?\\' + path, access, 1, None,
                               3 if expected_identity is not None else 4, 0x00200000, None)
        if handle == ctypes.c_void_p(-1).value:
            _refuse()
        created = expected_identity is None and ctypes.get_last_error() != 183
        descriptor = None
        stream = None
        try:
            identity, _ = _check(k, handle, path, False, expected_identity)
            descriptor = msvcrt.open_osfhandle(handle, os.O_WRONLY | os.O_BINARY | (os.O_APPEND if append else 0))
            stream = os.fdopen(descriptor, 'ab' if append else 'wb')
            stream.checked_identity = identity
            if not append:
                os.ftruncate(stream.fileno(), 0)
        except BaseException:
            cleanup_failed = False
            try:
                if created:
                    flag = ctypes.c_byte(1)
                    cleanup_failed = not k.SetFileInformationByHandle(handle, 4, ctypes.byref(flag), 1)
            finally:
                if stream is not None:
                    stream.close()
                elif descriptor is not None:
                    os.close(descriptor)
                else:
                    k.CloseHandle(handle)
            if cleanup_failed:
                raise OSError('CHECKED_IO_CLEANUP_FAILED') from None
            raise
        with stream:
            yield stream
        return
    else:
        descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | getattr(os, 'O_NOFOLLOW', 0) | (os.O_APPEND if append else 0), 0o600)
        info = os.fstat(descriptor)
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or os.path.realpath(path) != path:
            os.close(descriptor)
            _refuse()
        identity = '%08x:%016x' % (info.st_dev, info.st_ino)
        if expected_identity is not None and identity != expected_identity:
            os.close(descriptor)
            _refuse()
    with os.fdopen(descriptor, 'ab' if append else 'wb') as stream:
        stream.checked_identity = identity
        if not append:
            os.ftruncate(stream.fileno(), 0)
        yield stream


def checked_stream_identity(stream, path):
    """Validate a publisher ACL-created stream without another file open."""
    if os.name == 'nt':
        import msvcrt
        return _check(_kernel(), msvcrt.get_osfhandle(stream.fileno()), _path(path))[0]
    info = os.fstat(stream.fileno())
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        _refuse()
    return '%08x:%016x' % (info.st_dev, info.st_ino)


@contextmanager
def reader(path, expected_identity=None):
    """Read the validated handle, excluding concurrent writes and deletion.

    No second parent open is needed for a read: _check validates the actual
    final path before any bytes are consumed. This also permits reads under
    commit_directory's existing DELETE-capable directory pin.
    """
    path = _path(path)
    if os.name == 'nt':
        import ctypes
        import msvcrt
        k = _kernel()
        handle = k.CreateFileW('\\\\?\\' + path, 0x80000080, 1, None, 3, 0x00200000, None)
        if handle == ctypes.c_void_p(-1).value:
            _refuse()
        descriptor = None
        try:
            identity, _ = _check(k, handle, path, False, expected_identity)
            descriptor = msvcrt.open_osfhandle(handle, os.O_RDONLY | os.O_BINARY)
            stream = os.fdopen(descriptor, 'rb')
        except BaseException:
            if descriptor is None:
                k.CloseHandle(handle)
            else:
                os.close(descriptor)
            raise
    else:
        descriptor = os.open(path, os.O_RDONLY | getattr(os, 'O_NOFOLLOW', 0))
        try:
            info = os.fstat(descriptor)
            identity = '%08x:%016x' % (info.st_dev, info.st_ino)
            if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or os.path.realpath(path) != path \
                    or expected_identity is not None and identity != expected_identity:
                _refuse()
            stream = os.fdopen(descriptor, 'rb')
        except BaseException:
            os.close(descriptor)
            raise
    with stream:
        stream.checked_identity = identity
        yield stream


def _check_content(k, handle, expected_sha256):
    if expected_sha256 is None:
        return
    if not isinstance(expected_sha256, str) or re.fullmatch('[a-f0-9]{64}', expected_sha256) is None:
        _refuse()
    import ctypes
    digest = hashlib.sha256()
    chunk = ctypes.create_string_buffer(65536)
    count = ctypes.c_uint32()
    while True:
        if not k.ReadFile(handle, chunk, len(chunk), ctypes.byref(count), None):
            _refuse()
        if not count.value:
            break
        digest.update(chunk.raw[:count.value])
    if digest.hexdigest() != expected_sha256:
        _refuse()


def promote(source, destination, identity, expected_sha256=None):
    """Rename the validated staged handle, retaining the surrounding parent fence."""
    source, destination = _path(source), _path(destination)
    if os.path.dirname(source) != os.path.dirname(destination):
        _refuse()
    if os.name != 'nt':
        if checked_stream_identity_for_path(source) != identity:
            _refuse()
        if expected_sha256 is not None:
            with reader(source, identity) as stream:
                if hashlib.sha256(stream.read()).hexdigest() != expected_sha256:
                    _refuse()
        os.replace(source, destination)
        return
    import ctypes
    k = _kernel()
    handle = k.CreateFileW('\\\\?\\' + source, 0x10081, 1, None, 3, 0x00200000, None)
    if handle == ctypes.c_void_p(-1).value:
        _refuse()
    try:
        _check(k, handle, source, False, identity)
        _check_content(k, handle, expected_sha256)
        if os.path.lexists(destination):
            target = k.CreateFileW('\\\\?\\' + destination, 0x81, 1, None, 3, 0x00200000, None)
            if target == ctypes.c_void_p(-1).value:
                _refuse()
            try:
                _check(k, target, destination)
            finally:
                k.CloseHandle(target)
        _rename(k, handle, destination, True)
    finally:
        k.CloseHandle(handle)


def _rename(k, handle, destination, replace):
        import ctypes
        name = ('\\\\?\\' + destination).encode('utf-16le')
        pointer_bytes = ctypes.sizeof(ctypes.c_void_p)
        offset = 2 * pointer_bytes + 4
        data = bytearray(offset + len(name) + 2)
        data[0] = int(replace)
        data[2 * pointer_bytes:offset] = struct.pack('<I', len(name))
        data[offset:offset + len(name)] = name
        buffer = ctypes.create_string_buffer(bytes(data))
        if not k.SetFileInformationByHandle(handle, 3, buffer, len(data)):
            if ctypes.get_last_error() in (80, 183):
                raise FileExistsError('CHECKED_IO_COLLISION')
            _refuse()


def commit_directory(source, destination, identity, validate):
    source, destination = _path(source), _path(destination)
    with pinned_directory(os.path.dirname(destination)):
        if os.name != 'nt':
            with pinned_directory(source) as actual:
                if actual != identity or os.path.lexists(destination):
                    _refuse()
                result = validate()
                os.rename(source, destination)
                return result
        import ctypes
        k = _kernel()
        handle = k.CreateFileW('\\\\?\\' + source, 0x10081, 3, None, 3, 0x02200000, None)
        if handle == ctypes.c_void_p(-1).value:
            _refuse()
        try:
            _check(k, handle, source, True, identity)
            result = validate()
            _rename(k, handle, destination, False)
            return result
        finally:
            k.CloseHandle(handle)


def remove_owned(path, identity):
    path = _path(path)
    with pinned_directory(os.path.dirname(path)):
        if os.name != 'nt':
            if checked_stream_identity_for_path(path) != identity:
                _refuse()
            os.unlink(path)
            return
        import ctypes
        k = _kernel()
        handle = k.CreateFileW('\\\\?\\' + path, 0x10081, 1, None, 3, 0x00200000, None)
        if handle == ctypes.c_void_p(-1).value:
            _refuse()
        try:
            _check(k, handle, path, False, identity)
            flag = ctypes.c_byte(1)
            if not k.SetFileInformationByHandle(handle, 4, ctypes.byref(flag), 1):
                _refuse()
        finally:
            k.CloseHandle(handle)


def checked_stream_identity_for_path(path):
    info = os.stat(path, follow_symlinks=False)
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        _refuse()
    return '%08x:%016x' % (info.st_dev, info.st_ino)

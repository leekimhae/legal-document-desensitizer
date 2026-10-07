"""A preloaded fault seam for the measured Python child.

Imported as the probe's first statement, before any engine module is touched, so
the seam is in place before the first line of product code runs.  It is not
loaded through ``sitecustomize``: the pinned runtime in ``.runtime/python`` ships
a ``python312._pth`` whose ``#import site`` is commented out, which makes it an
*isolated* interpreter - ``site`` never runs and ``PYTHONPATH`` is ignored
entirely (measured: ``sys.flags.isolated == 1``, ``'site' in sys.modules`` false,
a valid ``PYTHONPATH`` entry absent from ``sys.path``).  A guard installed by an
import that never happens would have reported a clean run for a child that was
never guarded, so the probe imports this module explicitly instead.

Two modes, both chosen by environment variable so that one checked-in file
serves both probes and the mode a reading was taken under is recorded by the
runner rather than inferred:

``FAULT_MODE=net``     Every outbound socket call is refused and counted.  The
                       counter is what makes the offline reading meaningful: a
                       probe that reports "no connection attempts" has to be
                       able to show that an attempt *would* have been counted.

``FAULT_MODE=write``   Writing to a path ending in ``FAULT_TARGET_SUFFIX``
                       raises ``OSError(28)`` - the real ``ENOSPC``, "no space
                       left on device" - at the write call.  This machine cannot
                       be made genuinely full without privileges and without
                       endangering other data, so the runner records
                       ``method: injected`` for every reading taken under it.

The reading is written at exit to ``FAULT_OUT`` through a handle captured before
any patching, because a guard whose report can be broken by the guard itself
reports nothing exactly when something went wrong.
"""

import atexit
import builtins
import errno
import json
import os
import socket
import sys

_MODE = os.environ.get('FAULT_MODE', '')
_OUT = os.environ.get('FAULT_OUT')
_SUFFIX = os.environ.get('FAULT_TARGET_SUFFIX', '')
_REAL_OPEN = builtins.open
_REAL_FDOPEN = os.fdopen

_attempts = []
_real_socket_connect = socket.socket.connect
_real_connect_ex = socket.socket.connect_ex
_real_getaddrinfo = socket.getaddrinfo


class Denied(OSError):
    """A refused network call.  A real ``ENETUNREACH``, not a bare ``Exception``,
    so that product code catching ``OSError`` behaves exactly as it would on a
    machine with no route."""


def _deny(seam, detail):
    _attempts.append({'seam': seam, 'detail': str(detail)[:80]})
    raise Denied(errno.ENETUNREACH, 'FAULT_NET_DENIED: %s' % seam)


def _install_net():
    def connect(self, address):
        return _deny('socket.socket.connect', address)

    def connect_ex(self, address):
        return _deny('socket.socket.connect_ex', address)

    def getaddrinfo(host, port, *args, **kwargs):
        return _deny('socket.getaddrinfo', host)

    socket.socket.connect = connect
    socket.socket.connect_ex = connect_ex
    socket.getaddrinfo = getaddrinfo


def _descriptor_name(descriptor):
    """Identify the real handle, including Windows checked_io's CreateFileW path."""
    try:
        if os.name == 'nt':
            import ctypes
            import msvcrt
            kernel = ctypes.WinDLL('kernel32', use_last_error=True)
            query = kernel.GetFinalPathNameByHandleW
            query.argtypes = [ctypes.c_void_p, ctypes.c_wchar_p, ctypes.c_uint32, ctypes.c_uint32]
            query.restype = ctypes.c_uint32
            buffer = ctypes.create_unicode_buffer(32768)
            count = query(msvcrt.get_osfhandle(descriptor), buffer, len(buffer), 0)
            return buffer.value if 0 < count < len(buffer) else ''
        return os.readlink('/proc/self/fd/%d' % descriptor)
    except (OSError, ValueError):
        return ''


def _install_write():
    def guarded(handle, file, mode, seam):
        if _SUFFIX and str(file).endswith(_SUFFIX) and ('w' in mode or 'a' in mode or '+' in mode):
            def write(data):
                _attempts.append({'seam': seam, 'detail': os.path.basename(str(file))})
                raise OSError(errno.ENOSPC, 'FAULT_DISK_FULL: no space left on device')
            handle.write = write
        return handle

    def open_guarded(file, mode='r', *args, **kwargs):
        return guarded(_REAL_OPEN(file, mode, *args, **kwargs), file, mode, 'file.write')

    def fdopen_guarded(descriptor, mode='r', *args, **kwargs):
        name = _descriptor_name(descriptor)
        return guarded(_REAL_FDOPEN(descriptor, mode, *args, **kwargs), name, mode, 'fdopen.write')

    builtins.open = open_guarded
    os.fdopen = fdopen_guarded


def _reading():
    return {
        'mode': _MODE,
        'attempts': len(_attempts),
        'seams': sorted({entry['seam'] for entry in _attempts}),
        'python': sys.version.split()[0],
    }


if _MODE == 'net':
    _install_net()
elif _MODE == 'write':
    _install_write()

if _OUT:
    def _dump():
        try:
            with _REAL_OPEN(_OUT, 'w', encoding='utf-8') as handle:
                handle.write(json.dumps(_reading(), ensure_ascii=False, sort_keys=True) + '\n')
        except OSError:
            # Losing the guard's own report must not replace the product's
            # failure with the guard's.
            pass

    atexit.register(_dump)

# Exposed for the probe script, which needs the *unpatched* open to write its own
# reading and the real socket to prove the control attempt is denied.
faults = {
    'real_open': _REAL_OPEN,
    'real_socket': socket.socket,
    'attempts': _attempts,
    'reading': _reading,
    'mode': _MODE,
}

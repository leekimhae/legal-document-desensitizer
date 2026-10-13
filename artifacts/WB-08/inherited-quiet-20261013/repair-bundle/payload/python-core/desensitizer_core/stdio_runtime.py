"""Protect the protocol descriptor and send ordinary output to a private sink."""
import os
import re


_QUIET_HANDLE = "CASE_REDACTOR_QUIET_HANDLE"


def redirect_standard_output():
    """Return the protected wire fd; the caller owns it after successful setup."""
    inherited = os.environ.pop(_QUIET_HANDLE, None)
    protocol = None
    try:
        quiet = None
        native = None
        kernel = None
        try:
            if os.name == "nt":
                import ctypes
                from ctypes import wintypes
                import msvcrt
                kernel = ctypes.WinDLL("kernel32", use_last_error=True)
                kernel.GetFileType.argtypes = [wintypes.HANDLE]
                kernel.GetFileType.restype = wintypes.DWORD
                kernel.CloseHandle.argtypes = [wintypes.HANDLE]
                kernel.CloseHandle.restype = wintypes.BOOL
                kernel.SetStdHandle.argtypes = [wintypes.DWORD, wintypes.HANDLE]
                kernel.SetStdHandle.restype = wintypes.BOOL
            if os.name == "nt" and inherited is not None:
                if re.fullmatch(r"[1-9][0-9]{0,19}", inherited) is None:
                    raise ValueError()
                handle = int(inherited)
                if handle >= (1 << (ctypes.sizeof(ctypes.c_void_p) * 8)) - 1:
                    raise ValueError()
                native = handle
                # The parent opens only a fixed write-only NUL. Never accept a
                # pipe or disk file as a substitute quiet output destination.
                if kernel.GetFileType(handle) != 2:
                    raise ValueError()
            protocol = os.dup(1)
            if os.name == "nt" and inherited is not None:
                quiet = msvcrt.open_osfhandle(handle, os.O_WRONLY | os.O_BINARY)
                native = None  # The CRT now owns the inherited native handle.
            else:
                quiet = os.open(os.devnull, os.O_WRONLY)
            os.dup2(quiet, 1)
            os.dup2(quiet, 2)
            if os.name == "nt":
                if (not kernel.SetStdHandle(wintypes.DWORD(-11), msvcrt.get_osfhandle(1))
                        or not kernel.SetStdHandle(wintypes.DWORD(-12), msvcrt.get_osfhandle(2))):
                    raise OSError()
        finally:
            if quiet is not None:
                os.close(quiet)
            if native is not None:
                kernel.CloseHandle(native)
    except BaseException:
        if protocol is not None:
            os.close(protocol)
        raise
    return protocol

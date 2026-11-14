"""Protect the protocol descriptor and send ordinary output to a private sink."""
import os
import re


_QUIET_HANDLE = "CASE_REDACTOR_QUIET_HANDLE"
_CAPTURE_HANDLES = ("CASE_REDACTOR_STDOUT_HANDLE", "CASE_REDACTOR_STDERR_HANDLE")


def _redirect_captured_output(values):
    """Use host-opened log handles without exposing paths to the worker."""
    if os.name != "nt":
        raise ValueError()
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
    handles, descriptors = [], []
    protocol = None
    try:
        for value in values:
            if value is None or re.fullmatch(r"[1-9][0-9]{0,19}", value) is None:
                raise ValueError()
            handle = int(value)
            if handle >= (1 << (ctypes.sizeof(ctypes.c_void_p) * 8)) - 1 or handle in handles:
                raise ValueError()
            handles.append(handle)
            # Only pre-opened regular files can receive ordinary library output.
            if kernel.GetFileType(handle) != 1:
                raise ValueError()
        protocol = os.dup(1)
        for index, handle in enumerate(handles):
            descriptors.append(msvcrt.open_osfhandle(handle, os.O_WRONLY | os.O_BINARY))
            handles[index] = None  # The CRT now owns this inherited handle.
        for descriptor, target, code in zip(descriptors, (1, 2), (-11, -12)):
            os.dup2(descriptor, target)
            if not kernel.SetStdHandle(wintypes.DWORD(code), msvcrt.get_osfhandle(target)):
                raise OSError()
        import faulthandler
        import sys
        faulthandler.enable(file=sys.stderr, all_threads=True)
    except BaseException:
        if protocol is not None:
            os.close(protocol)
        raise
    finally:
        for descriptor in descriptors:
            os.close(descriptor)
        for handle in handles:
            if handle is not None:
                kernel.CloseHandle(handle)
    return protocol


def redirect_standard_output():
    """Return the protected wire fd; the caller owns it after successful setup."""
    inherited = os.environ.pop(_QUIET_HANDLE, None)
    captured = [os.environ.pop(name, None) for name in _CAPTURE_HANDLES]
    if any(value is not None for value in captured):
        if inherited is not None:
            raise ValueError()
        return _redirect_captured_output(captured)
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

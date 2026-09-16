"""Test-only noisy/stalled converter; never a production sidecar entrypoint."""
import os
from pathlib import Path
import sys
import time

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from desensitizer_core import sidecar_worker as worker

mode = sys.argv[1]
sentinel = "SYNTHETIC_PRIVATE_SENTINEL_不要公开"


def synthetic_converter(data, format):
    if mode == "noise":
        import logging
        import warnings
        print(sentinel, flush=True)
        print(sentinel, file=sys.stderr, flush=True)
        logging.error(sentinel)
        warnings.warn(sentinel)
        os.write(1, sentinel.encode())
        os.write(2, sentinel.encode())
        if os.name == "nt":
            import ctypes
            from ctypes import wintypes
            kernel = ctypes.WinDLL("kernel32", use_last_error=True)
            kernel.GetStdHandle.argtypes = [wintypes.DWORD]
            kernel.GetStdHandle.restype = wintypes.HANDLE
            kernel.WriteFile.argtypes = [wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD,
                                         ctypes.POINTER(wintypes.DWORD), ctypes.c_void_p]
            encoded = sentinel.encode()
            written = wintypes.DWORD()
            for stream in (-11, -12):
                kernel.WriteFile(kernel.GetStdHandle(stream), encoded, len(encoded), ctypes.byref(written), None)
        raise RuntimeError(sentinel)
    if mode == "slow":
        time.sleep(20)
    return type("Result", (), {"markdown": sentinel})()


worker.convert_document = synthetic_converter
sys.argv = [str(Path(worker.__file__))]
os._exit(worker.main())

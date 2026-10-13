"""No material input. Fixed bootstrap operations and bounded diagnostic codes only."""
import sys
sys.dont_write_bytecode = True
import json
import os


def _number(error, name):
    try:
        value = getattr(error, name, None)
        return value if type(value) is int and -2147483648 <= value <= 4294967295 else None
    except BaseException:
        return None


def evaluate_steps(steps):
    result = {'schemaVersion': 1, 'purpose': 'WB08Bootstrap', 'ok': True,
              'phase': 14, 'error': 'none', 'errno': None, 'winerror': None}
    for phase, operation in enumerate(steps, 1):
        try:
            operation()
        except BaseException as error:
            kind = ('os' if isinstance(error, OSError) else 'import' if isinstance(error, ImportError)
                    else 'runtime' if isinstance(error, RuntimeError) else 'other')
            return {**result, 'ok': False, 'phase': phase, 'error': kind,
                    'errno': _number(error, 'errno'), 'winerror': _number(error, 'winerror')}
    return result


def main():
    state = {}
    def dup_stdout(): state['protocol'] = os.dup(1)
    def open_null(): state['null'] = os.open(os.devnull, os.O_WRONLY)
    def redirect_stdout(): os.dup2(state['null'], 1)
    def redirect_stderr(): os.dup2(state['null'], 2)
    def load_ctypes():
        import ctypes
        state['ctypes'] = ctypes
    def load_msvcrt():
        import msvcrt
        state['msvcrt'] = msvcrt
    def load_kernel():
        ctypes = state['ctypes']
        kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        kernel.SetStdHandle.argtypes = [ctypes.c_ulong, ctypes.c_void_p]
        kernel.SetStdHandle.restype = ctypes.c_int
        state['kernel'] = kernel
    def set_standard(number, descriptor):
        if not state['kernel'].SetStdHandle(state['ctypes'].c_ulong(number), state['msvcrt'].get_osfhandle(descriptor)):
            error = OSError(0, '')
            error.winerror = state['ctypes'].get_last_error()
            raise error
    def set_stdout(): set_standard(-11, 1)
    def set_stderr(): set_standard(-12, 2)
    def close_null(): os.close(state['null'])
    def dup_stdin(): state['input'] = os.dup(0)
    def current_directory():
        from pathlib import Path
        Path.cwd()
    def thread():
        import threading
        child = threading.Thread(target=lambda: None, daemon=True)
        child.start(); child.join(2)
        if child.is_alive(): raise RuntimeError()
    result = evaluate_steps([dup_stdout, open_null, redirect_stdout, redirect_stderr,
                             load_ctypes, load_msvcrt, load_kernel, set_stdout, set_stderr,
                             close_null, dup_stdin, current_directory, thread])
    code = 0 if result['ok'] else 100 + result['phase']
    try:
        body = (json.dumps(result, separators=(',', ':')) + '\n').encode('ascii')
        while body:
            written = os.write(state.get('protocol', 1), body)
            if written < 1: raise OSError()
            body = body[written:]
    except BaseException:
        if result['ok']: code = 114
    os._exit(code)


if __name__ == '__main__':
    # The unchanged harness supplies --self-check; this script always has one fixed mode.
    try:
        main()
    except BaseException:
        os._exit(114)

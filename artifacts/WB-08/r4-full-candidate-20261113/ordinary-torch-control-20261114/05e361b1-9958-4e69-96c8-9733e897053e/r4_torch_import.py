"""R4 ordinary-token control. Run the pinned python.exe -I -B from a fresh scratch child."""
import ctypes
from ctypes import wintypes
import hashlib
import json
import os
from pathlib import Path
import sys
import time

INSTALL = Path(r'C:\WB08独立验收-R4-20261113\WB08终测-20261112\软件\法律文书脱敏助手-便携版')
RUNTIME = INSTALL / '.runtime/mineru-3.4.5-cpu'
TORCH = RUNTIME / 'packages/torch'
SCRATCH = Path(r'C:\Users\Public\Documents\WB08-Acceptance\scratch')
CASES = Path(r'C:\Users\小李\AppData\Local\CaseRedactor')
DLLS = {
    'c10.dll': '7871e7c40fb907c75ab8a26e8fd243d58c2664965b9a768adad348dc5b090f86',
    'libiomp5md.dll': 'd41a71c38f627a95748596820ab380135dcccc4ceecd6fe7d4e247d015bf55a4',
    'libiompstubs5md.dll': '137dd44f652a926eb540861994c58ea24ebfbf6b45886ac964a68c5742549c47',
    'shm.dll': '4802d8bfa8af83222ef8e0116c2258c617e56668c0415dd33b8f545fd2e884fa',
    'torch_cpu.dll': '78542eb53af452d841b1b24645f90d25009679731c745e4357ae39c8d312eab7',
    'torch_global_deps.dll': 'eb2389594aca849a9cc9a1d3af4acbb7ea2dbbacb3d50d887aa2d6b68ddb408d',
    'torch_python.dll': 'cedb370caeaabd220509c5a163645db214cbe3fe303fe5296afbbc1b86abc92f',
    'torch.dll': '7aeee15bac02856902d3f0709d22fbbee668cb05dffd3f347939962ecb93dcbd',
    'uv.dll': 'fa569e682fc5fb7a8eb94c6829af9f30a569748dbbc6bce39735d48bc960bcf8',
}
LOADER_SHA = '51f02753e29e0fcedd4250bc54c66435a7f9903b0603778b585d4b2ffa79f6be'
PYTHON_SHA = '4d6f5f81a4bca11191c4c7c6b43632694d0a4ce74e068619d8fdc161d469859a'


def identity():
    advapi = ctypes.WinDLL('advapi32', use_last_error=True)
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    get_info = advapi.GetTokenInformation
    get_info.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.LPVOID, wintypes.DWORD, ctypes.POINTER(wintypes.DWORD)]
    token = wintypes.HANDLE()
    advapi.OpenProcessToken.argtypes = [wintypes.HANDLE, wintypes.DWORD, ctypes.POINTER(wintypes.HANDLE)]
    if not advapi.OpenProcessToken(wintypes.HANDLE(-1), 8, ctypes.byref(token)):
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        fields = {}
        for name, kind in [('elevated', 20), ('appContainer', 29)]:
            value, size = wintypes.DWORD(), wintypes.DWORD()
            if not get_info(token, kind, ctypes.byref(value), ctypes.sizeof(value), ctypes.byref(size)):
                raise ctypes.WinError(ctypes.get_last_error())
            fields[name] = bool(value.value)
        return fields
    finally:
        kernel.CloseHandle.argtypes = [wintypes.HANDLE]
        kernel.CloseHandle(token)


def bind(path, expected):
    if path.resolve(strict=True) != path or not path.is_file():
        raise ValueError('binding')
    with path.open('rb') as stream:
        if hashlib.file_digest(stream, 'sha256').hexdigest() != expected:
            raise ValueError('binding')


def metadata(error):
    def integer(item):
        return item if type(item) is int and -(2**31) <= item < 2**31 else None
    # The pinned torch loader appends this exact suffix to its WinError. The
    # leaf names the attempted library, not the lower-level DLL whose init failed.
    message = getattr(error, 'strerror', None)
    leaf = None
    if type(message) is str:
        for name in DLLS:
            target = TORCH / 'lib' / name
            if message.casefold().endswith(f' Error loading "{target}" or one of its dependencies.'.casefold()):
                leaf = name
                break
    kind = type(error).__name__
    return {'kind': kind if kind in {'OSError', 'PermissionError', 'FileNotFoundError', 'ImportError',
            'ModuleNotFoundError', 'ValueError', 'RuntimeError', 'MemoryError', 'AssertionError'} else 'OtherError',
            'errno': integer(getattr(error, 'errno', None)), 'winerror': integer(getattr(error, 'winerror', None)),
            'allowlistedLoaderDll': leaf}


def install_guard(scratch):
    def check_write(name):
        if not isinstance(name, (str, bytes, os.PathLike)):
            raise PermissionError('write')
        path = Path(os.fsdecode(name)).resolve()
        if not path.is_relative_to(scratch):
            raise PermissionError('write')
    def hook(event, args):
        if event.startswith(('socket.connect', 'socket.bind', 'socket.send', 'socket.getaddrinfo',
                             'socket.gethost', 'socket.getnameinfo', 'urllib.', 'http.client.', 'subprocess.',
                             'os.exec', 'os.spawn', 'os.startfile')) or event in {'os.system', 'socket.__new__'}:
            raise PermissionError('network-or-process')
        if event == 'import' and args[0].split('.')[0] in {'transformers', 'safetensors', 'mineru', 'mineru_vl_utils'}:
            raise PermissionError('model')
        if event == 'open' and isinstance(args[0], (str, bytes, os.PathLike)):
            name, mode, flags = args
            path = Path(os.fsdecode(name)).resolve()
            if path.is_relative_to(RUNTIME / 'models') or path.is_relative_to(CASES) or path.suffix.lower() == '.safetensors':
                raise PermissionError('model-or-case')
            if (flags & (os.O_WRONLY | os.O_RDWR | os.O_APPEND | os.O_TRUNC | os.O_CREAT)) or (mode and any(c in mode for c in 'wax+')):
                check_write(name)
        elif event in {'os.remove', 'os.mkdir', 'os.rmdir', 'os.chmod', 'os.utime', 'os.truncate'}:
            check_write(args[0])
        elif event in {'os.rename', 'os.link', 'os.symlink'}:
            check_write(args[0])
            check_write(args[1])
    sys.addaudithook(hook)


def run():
    scratch = Path.cwd()
    if scratch.parent != SCRATCH or scratch.resolve(strict=True) != scratch:
        return 3
    # Create once before import. Duplicate dispatch must not overwrite evidence.
    try:
        output = (scratch / 'ordinary-torch-result.json').open('x', encoding='utf-8')
    except OSError:
        return 3
    started = time.monotonic()
    result = {'schemaVersion': 1, 'probe': 'R4_ORDINARY_TORCH_IMPORT_ONLY', 'stage': 'preflight',
              'torchImported': False, 'fullRuntimeVerified': False, 'osNetworkIsolationVerified': False,
              'modelRequested': False, 'ocrRequested': False, 'caseRequested': False, 'torchStreamsSuppressed': True}
    status = 2
    try:
        python = RUNTIME / 'python/python.exe'
        if (sys.platform != 'win32' or Path(sys.executable) != python or sys.version_info[:3] != (3, 12, 10)
                or len(sys.argv) != 1 or not sys.flags.isolated or not sys.flags.dont_write_bytecode
                or Path(os.environ.get('USERPROFILE', '')) != Path(r'C:\Users\小李')):
            raise ValueError('preflight')
        result['token'] = identity()
        if result['token'] != {'elevated': False, 'appContainer': False}:
            raise PermissionError('token')
        result['stage'] = 'pin-verification'
        bind(python, PYTHON_SHA)
        bind(TORCH / '__init__.py', LOADER_SHA)
        for name, digest in DLLS.items():
            bind(TORCH / 'lib' / name, digest)
        if {p.name.lower() for p in (TORCH / 'lib').glob('*.dll')} != set(DLLS):
            raise ValueError('binding')
        result['boundDlls'] = len(DLLS)
        result['loaderSha256'] = LOADER_SHA
        sys.path[:] = [str(RUNTIME / 'packages'), str(RUNTIME / 'python/python312.zip'), str(RUNTIME / 'python')]
        os.environ.update({key: str(scratch) for key in ('TEMP', 'TMP', 'TMPDIR', 'TORCH_HOME', 'TORCHINDUCTOR_CACHE_DIR',
                          'HF_HOME', 'MODELSCOPE_CACHE', 'XDG_CACHE_HOME')})
        os.environ.update(HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1', HF_HUB_DISABLE_TELEMETRY='1',
                          DO_NOT_TRACK='1', CUDA_VISIBLE_DEVICES='', MINERU_DEVICE_MODE='cpu')
        # Discard library-generated free text at the fd boundary. The parent
        # captures this probe's natural status and raw outer stdout/stderr.
        with open(os.devnull, 'wb', buffering=0) as sink:
            out_fd, err_fd = os.dup(1), os.dup(2)
            try:
                os.dup2(sink.fileno(), 1)
                os.dup2(sink.fileno(), 2)
                install_guard(scratch)
                result['stage'] = 'import-torch'
                import torch
                if torch.__version__ != '2.10.0+cpu' or torch.version.cuda is not None:
                    raise ValueError('version')
                result.update(stage='torch-imported', torchImported=True, torchVersion=torch.__version__)
            finally:
                sys.stdout.flush()
                sys.stderr.flush()
                os.dup2(out_fd, 1)
                os.dup2(err_fd, 2)
                os.close(out_fd)
                os.close(err_fd)
        status = 0
    except BaseException as error:
        result['error'] = metadata(error)
    result.update(exitCode=status, elapsedMs=round((time.monotonic() - started) * 1000))
    with output:
        json.dump(result, output, ensure_ascii=True, indent=2)
        output.write('\n')
        output.flush()
        os.fsync(output.fileno())
    print('R4_ORDINARY_TORCH_RESULT_WRITTEN', flush=True)
    return status


if __name__ == '__main__':
    raise SystemExit(run())

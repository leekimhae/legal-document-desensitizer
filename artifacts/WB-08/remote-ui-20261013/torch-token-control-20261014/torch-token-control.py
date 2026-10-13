"""Fixed ordinary-token observation; no model, OCR, or document operation.

Only this process temporarily wraps the reviewed Torch kernel32 factory. Each
native load runs once with its original arguments/result/exception and cached
last-error. Job and Python audit hooks do not establish AppContainer, OS path,
or OS network isolation. Original AppContainer/runtime/OS-network prechecks are
explicitly skipped; the native parent's identity proof is reported separately.
"""
import sys
sys.dont_write_bytecode = True

from contextlib import contextmanager
import ast
import copy
import hashlib
import importlib
import json
import os
from pathlib import Path
import runpy
import stat
import time

TARGET = Path(r'C:\Users\T\Desktop\WB08验收\法律文书脱敏助手-便携版')
TORCH_ROOT = '.runtime/mineru-3.4.5-cpu/packages/torch'
SOURCE_BINDINGS = {
    'python-core/desensitizer_core/mineru_worker.py':
        (12203, 'a1948c957fd8da9114dabffffd3e8172b7e61dca87ce74ce9cc96318b18a129e'),
    'python-core/desensitizer_core/mineru_adapter.py':
        (11082, 'c774ca534a587cadab833a9cbe733f6ac2d579cb1bf73bc3cb9a401bc21f9d86'),
    'python-core/desensitizer_core/stdio_runtime.py':
        (2556, 'bef7e5435c65be6875f7b5d24867fedf11f72de415bf55dc2153d4ddf9a57072'),
    TORCH_ROOT + '/__init__.py':
        (109848, '51f02753e29e0fcedd4250bc54c66435a7f9903b0603778b585d4b2ffa79f6be'),
}
DLL_BINDINGS = {
    'c10.dll': (1081344, '7871e7c40fb907c75ab8a26e8fd243d58c2664965b9a768adad348dc5b090f86'),
    'libiomp5md.dll': (1614192, 'd41a71c38f627a95748596820ab380135dcccc4ceecd6fe7d4e247d015bf55a4'),
    'libiompstubs5md.dll': (43888, '137dd44f652a926eb540861994c58ea24ebfbf6b45886ac964a68c5742549c47'),
    'shm.dll': (15360, '4802d8bfa8af83222ef8e0116c2258c617e56668c0415dd33b8f545fd2e884fa'),
    'torch_cpu.dll': (264942080, '78542eb53af452d841b1b24645f90d25009679731c745e4357ae39c8d312eab7'),
    'torch_global_deps.dll': (9728, 'eb2389594aca849a9cc9a1d3af4acbb7ea2dbbacb3d50d887aa2d6b68ddb408d'),
    'torch_python.dll': (18705920, 'cedb370caeaabd220509c5a163645db214cbe3fe303fe5296afbbc1b86abc92f'),
    'torch.dll': (9728, '7aeee15bac02856902d3f0709d22fbbee668cb05dffd3f347939962ecb93dcbd'),
    'uv.dll': (195072, 'fa569e682fc5fb7a8eb94c6829af9f30a569748dbbc6bce39735d48bc960bcf8'),
}
DLL_PATH_NAMES = {str(TARGET / TORCH_ROOT / 'lib' / name): name for name in DLL_BINDINGS}
APIS = ('LoadLibraryExW', 'LoadLibraryW')
STAGES = ('preflight', 'token-control', 'python-offline-guards', 'import-torch', 'torch-imported')
STATUSES = ('running', 'completed', 'failed', 'wrapper-failed')
INSTRUMENTATION = 'ctypes-kernel32-one-call-forwarder'
MAX_METADATA_BYTES = 8192
MAX_DLL_ATTEMPTS = 18
METADATA_NAME = 'WB08-torch-token-control.json'
METADATA_STAGING_NAME = 'WB08-torch-token-control.next'
ERROR_TYPES = (ModuleNotFoundError, ImportError, PermissionError, FileNotFoundError,
    NotADirectoryError, IsADirectoryError, OSError, MemoryError, RuntimeError,
    ValueError, TypeError, AssertionError, EOFError, KeyError, OverflowError, SystemError)
ERROR_KINDS = tuple(error_type.__name__ for error_type in ERROR_TYPES) + ('OtherError',)


class BindingError(Exception):
    pass


class MetadataError(Exception):
    pass


def safe_integer(value):
    return value if type(value) is int and -(2**31) <= value <= 2**31 - 1 else None


def error_metadata(error):
    kind = type(error)
    if kind not in ERROR_TYPES:
        return {'kind': 'OtherError', 'errno': None, 'winerror': None}
    os_error = kind in (PermissionError, FileNotFoundError, NotADirectoryError, IsADirectoryError, OSError)
    return {'kind': kind.__name__,
        'errno': safe_integer(getattr(error, 'errno', None)) if os_error else None,
        'winerror': safe_integer(getattr(error, 'winerror', None)) if os_error else None}


def validate_bindings(root):
    """Imported unit tests may supply the workspace; CLI root is always TARGET."""
    bindings = dict(SOURCE_BINDINGS)
    bindings.update({TORCH_ROOT + '/lib/' + name: value for name, value in DLL_BINDINGS.items()})
    for relative, (expected_bytes, expected_hash) in bindings.items():
        path = root / relative
        before = path.lstat()
        if (not stat.S_ISREG(before.st_mode) or getattr(before, 'st_file_attributes', 0) & 0x400
                or before.st_size != expected_bytes):
            raise BindingError()
        digest = hashlib.sha256()
        total = 0
        with path.open('rb') as stream:
            opened = os.fstat(stream.fileno())
            while total <= expected_bytes:
                data = stream.read(min(1048576, expected_bytes + 1 - total))
                if not data:
                    break
                total += len(data)
                digest.update(data)
            after = os.fstat(stream.fileno())
        identity = lambda node: (node.st_dev, node.st_ino, node.st_size, node.st_mtime_ns)
        if (identity(before) != identity(opened) or identity(opened) != identity(after)
                or total != expected_bytes or digest.hexdigest() != expected_hash):
            raise BindingError()


class NativeFunctionObserver:
    """A one-call proxy; native results and raised exception objects are intact."""
    __slots__ = ('_native', '_api', '_names', '_record', '_get_error', '_set_error')

    def __init__(self, native, api, names, record, get_error, set_error):
        object.__setattr__(self, '_native', native)
        object.__setattr__(self, '_api', api)
        object.__setattr__(self, '_names', names)
        object.__setattr__(self, '_record', record)
        object.__setattr__(self, '_get_error', get_error)
        object.__setattr__(self, '_set_error', set_error)

    def __getattr__(self, name):
        return getattr(self._native, name)

    def __setattr__(self, name, value):
        if name in self.__slots__:
            object.__setattr__(self, name, value)
        else:
            setattr(self._native, name, value)

    def _observe(self, dll, succeeded, last_error):
        try:
            if dll is not None:
                self._record(dll, self._api, succeeded, safe_integer(last_error))
        except BaseException:
            # Diagnostic recording must not change the original native outcome.
            pass
        finally:
            self._set_error(last_error)

    def __call__(self, *args, **kwargs):
        incoming = self._get_error()
        dll = None
        try:
            if args and type(args[0]) is str:
                dll = self._names.get(args[0])
        except BaseException:
            pass
        self._set_error(incoming)
        try:
            result = self._native(*args, **kwargs)
        except BaseException:
            post = self._get_error()
            self._observe(dll, False, post)
            raise
        post = self._get_error()
        # Reviewed restype c_void_p returns only None or an integer. No pointer
        # or arbitrary result object's repr/bool/property is ever recorded.
        if result is None or type(result) is int:
            self._observe(dll, result is not None and result != 0, post)
        else:
            self._set_error(post)
        return result


class Kernel32Observer:
    __slots__ = ('_native', '_names', '_record', '_get_error', '_set_error', '_functions')

    def __init__(self, native, names, record, get_error, set_error):
        object.__setattr__(self, '_native', native)
        object.__setattr__(self, '_names', names)
        object.__setattr__(self, '_record', record)
        object.__setattr__(self, '_get_error', get_error)
        object.__setattr__(self, '_set_error', set_error)
        object.__setattr__(self, '_functions', {})

    def __getattr__(self, name):
        if name not in APIS:
            return getattr(self._native, name)
        if name not in self._functions:
            self._functions[name] = NativeFunctionObserver(getattr(self._native, name), name,
                self._names, self._record, self._get_error, self._set_error)
        return self._functions[name]

    def __setattr__(self, name, value):
        if name in self.__slots__:
            object.__setattr__(self, name, value)
        else:
            setattr(self._native, name, value)
            self._functions.pop(name, None)


@contextmanager
def observe_kernel32(ctypes_module, names, record):
    original_factory = ctypes_module.WinDLL
    def factory(*args, **kwargs):
        loaded = original_factory(*args, **kwargs)
        if (args and type(args[0]) is str and args[0] == 'kernel32.dll'
                and kwargs.get('use_last_error') is True):
            return Kernel32Observer(loaded, names, record,
                ctypes_module.get_last_error, ctypes_module.set_last_error)
        return loaded
    ctypes_module.WinDLL = factory
    try:
        yield
    finally:
        ctypes_module.WinDLL = original_factory


class Recorder:
    def __init__(self, *, sink=None):
        self.started = time.monotonic()
        self.stage = 'preflight'
        self.error = None
        self.torch_imported = False
        self.dll_attempts = []
        self.control = {'mode': 'ordinary-token', 'appContainer': None, 'inJob': None,
            'guardSkippedReason': 'NORMAL_TOKEN_CONTROL', 'appContainerGuardExecuted': False,
            'pythonNetworkGuardInstalled': False, 'osNetworkIsolationVerified': False,
            'comparison': 'observational-not-single-variable', 'runtimeVerifierExecuted': False,
            'osNetworkPrecheckExecuted': False, 'originalOfflineGuardFullyExecuted': False,
            'osPathIsolationVerified': False, 'isElevated': None}
        self.sink = sink
        self._persist()

    def _persist(self):
        if self.sink is not None:
            try:
                self.sink(self.finish(2, 'running'))
            except BaseException:
                self.sink = None

    def advance(self, stage):
        if stage not in STAGES:
            raise MetadataError()
        self.stage = stage
        self._persist()

    def capture(self, error):
        if self.error is None:
            self.error = error_metadata(error)
            self._persist()

    def record_attempt(self, dll, api, succeeded, winerror):
        if (type(dll) is str and dll in DLL_BINDINGS and type(api) is str and api in APIS
                and type(succeeded) is bool and len(self.dll_attempts) < MAX_DLL_ATTEMPTS):
            self.dll_attempts.append({'dll': dll, 'api': api, 'succeeded': succeeded,
                                     'winerror': safe_integer(winerror)})
            self._persist()

    def finish(self, exit_code, status):
        return {'schemaVersion': 1, 'purpose': 'WB08TorchTokenControl', 'status': status,
            'stage': self.stage, 'error': self.error, 'exitCode': exit_code,
            'elapsedMs': max(0, min(1800000, int((time.monotonic() - self.started) * 1000))),
            'torchImported': self.torch_imported, 'initializationCompleted': False,
            'productionReady': False, 'dllAttempts': [dict(item) for item in self.dll_attempts],
            'instrumentation': INSTRUMENTATION, 'control': dict(self.control)}


def encode_metadata(value):
    expected = {'schemaVersion', 'purpose', 'status', 'stage', 'error', 'exitCode',
        'elapsedMs', 'torchImported', 'initializationCompleted', 'productionReady',
        'dllAttempts', 'instrumentation', 'control'}
    if (type(value) is not dict or set(value) != expected
            or type(value['schemaVersion']) is not int or value['schemaVersion'] != 1
            or type(value['purpose']) is not str or value['purpose'] != 'WB08TorchTokenControl'
            or type(value['status']) is not str or value['status'] not in STATUSES
            or type(value['stage']) is not str or value['stage'] not in STAGES
            or type(value['exitCode']) is not int or value['exitCode'] not in (0, 2)
            or (value['status'] == 'completed') != (value['exitCode'] == 0)
            or type(value['elapsedMs']) is not int or not 0 <= value['elapsedMs'] <= 1800000
            or type(value['torchImported']) is not bool
            or value['initializationCompleted'] is not False or value['productionReady'] is not False
            or type(value['instrumentation']) is not str or value['instrumentation'] != INSTRUMENTATION
            or type(value['dllAttempts']) is not list or len(value['dllAttempts']) > MAX_DLL_ATTEMPTS):
        raise MetadataError()
    for attempt in value['dllAttempts']:
        if (type(attempt) is not dict or set(attempt) != {'dll', 'api', 'succeeded', 'winerror'}
                or type(attempt['dll']) is not str or attempt['dll'] not in DLL_BINDINGS
                or type(attempt['api']) is not str or attempt['api'] not in APIS
                or type(attempt['succeeded']) is not bool
                or attempt['winerror'] is not None and safe_integer(attempt['winerror']) is None):
            raise MetadataError()
    error = value['error']
    if error is not None and (type(error) is not dict or set(error) != {'kind', 'errno', 'winerror'}
            or type(error['kind']) is not str or error['kind'] not in ERROR_KINDS
            or any(error[key] is not None and safe_integer(error[key]) is None for key in ('errno', 'winerror'))):
        raise MetadataError()
    if value['status'] == 'completed':
        if value['stage'] != 'torch-imported' or not value['torchImported'] or error is not None:
            raise MetadataError()
    elif value['torchImported']:
        if value['status'] != 'running' or value['stage'] != 'torch-imported' or error is not None:
            raise MetadataError()
    control = value['control']
    control_keys = {'mode', 'appContainer', 'inJob', 'guardSkippedReason',
        'appContainerGuardExecuted', 'pythonNetworkGuardInstalled', 'osNetworkIsolationVerified',
        'comparison', 'runtimeVerifierExecuted', 'osNetworkPrecheckExecuted',
        'originalOfflineGuardFullyExecuted', 'osPathIsolationVerified', 'isElevated'}
    if (type(control) is not dict or set(control) != control_keys
            or type(control['mode']) is not str or control['mode'] != 'ordinary-token'
            or type(control['guardSkippedReason']) is not str or control['guardSkippedReason'] != 'NORMAL_TOKEN_CONTROL'
            or type(control['comparison']) is not str or control['comparison'] != 'observational-not-single-variable'
            or any(control[key] is not None and type(control[key]) is not bool
                   for key in ('appContainer', 'inJob', 'isElevated'))
            or type(control['pythonNetworkGuardInstalled']) is not bool
            or any(control[key] is not False for key in ('appContainerGuardExecuted',
                'osNetworkIsolationVerified', 'runtimeVerifierExecuted', 'osNetworkPrecheckExecuted',
                'originalOfflineGuardFullyExecuted', 'osPathIsolationVerified'))):
        raise MetadataError()
    if value['torchImported'] and (control['appContainer'] is not False or control['inJob'] is not True
            or control['isElevated'] is not False or control['pythonNetworkGuardInstalled'] is not True):
        raise MetadataError()
    data = json.dumps(value, ensure_ascii=True, separators=(',', ':'), allow_nan=False).encode('ascii')
    if len(data) > MAX_METADATA_BYTES:
        raise MetadataError()
    return data


def write_metadata(root, value):
    data = encode_metadata(value)
    destination = root / METADATA_NAME
    staging = root / METADATA_STAGING_NAME
    def check_destination():
        try:
            node = destination.lstat()
        except FileNotFoundError:
            return
        if (not stat.S_ISREG(node.st_mode) or getattr(node, 'st_file_attributes', 0) & 0x400
                or not 1 <= node.st_size <= MAX_METADATA_BYTES):
            raise MetadataError()
    check_destination()
    descriptor = os.open(staging, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, 'O_BINARY', 0), 0o600)
    try:
        written = 0
        while written < len(data):
            count = os.write(descriptor, data[written:])
            if count <= 0:
                raise MetadataError()
            written += count
        os.fsync(descriptor)
    finally:
        os.close(descriptor)
    check_destination()
    os.replace(staging, destination)


def query_control_token():
    """Query this actual child; never manufacture product isolation status."""
    import ctypes
    from ctypes import wintypes
    kernel = ctypes.WinDLL('kernel32.dll', use_last_error=True)
    advapi = ctypes.WinDLL('advapi32.dll', use_last_error=True)
    kernel.GetCurrentProcess.argtypes = []
    kernel.GetCurrentProcess.restype = wintypes.HANDLE
    kernel.IsProcessInJob.argtypes = [wintypes.HANDLE, wintypes.HANDLE, ctypes.POINTER(wintypes.BOOL)]
    kernel.IsProcessInJob.restype = wintypes.BOOL
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel.CloseHandle.restype = wintypes.BOOL
    advapi.OpenProcessToken.argtypes = [wintypes.HANDLE, wintypes.DWORD, ctypes.POINTER(wintypes.HANDLE)]
    advapi.OpenProcessToken.restype = wintypes.BOOL
    advapi.GetTokenInformation.argtypes = [wintypes.HANDLE, ctypes.c_int, wintypes.LPVOID,
        wintypes.DWORD, ctypes.POINTER(wintypes.DWORD)]
    advapi.GetTokenInformation.restype = wintypes.BOOL
    process = kernel.GetCurrentProcess()
    token = wintypes.HANDLE()
    if not advapi.OpenProcessToken(process, 0x0008, ctypes.byref(token)):
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        facts = []
        for information_class in (29, 20):  # TokenIsAppContainer, TokenElevation
            value = wintypes.DWORD()
            length = wintypes.DWORD()
            if not advapi.GetTokenInformation(token, information_class, ctypes.byref(value),
                    ctypes.sizeof(value), ctypes.byref(length)):
                raise ctypes.WinError(ctypes.get_last_error())
            if length.value != ctypes.sizeof(value) or value.value not in (0, 1):
                raise BindingError()
            facts.append(value.value == 1)
        in_job = wintypes.BOOL()
        if not kernel.IsProcessInJob(process, None, ctypes.byref(in_job)):
            raise ctypes.WinError(ctypes.get_last_error())
        if in_job.value not in (0, 1):
            raise BindingError()
        return facts[0], in_job.value == 1, facts[1]
    finally:
        if not kernel.CloseHandle(token):
            raise ctypes.WinError(ctypes.get_last_error())


def private_guard_ast(source):
    """Remove only the reviewed first OS-denial expression from a private AST."""
    expected = SOURCE_BINDINGS['python-core/desensitizer_core/mineru_adapter.py']
    if type(source) is not bytes or len(source) != expected[0] or hashlib.sha256(source).hexdigest() != expected[1]:
        raise BindingError()
    tree = ast.parse(source)
    definitions = [node for node in tree.body
        if isinstance(node, ast.FunctionDef) and node.name == '_install_offline_guards']
    if len(definitions) != 1:
        raise BindingError()
    original = definitions[0]
    calls = [node for node in ast.walk(original)
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
        and node.func.id == '_require_network_denial']
    if (len(calls) != 1 or not original.body or not isinstance(original.body[0], ast.Expr)
            or original.body[0].value is not calls[0] or calls[0].args or calls[0].keywords
            or original.decorator_list):
        raise BindingError()
    private = copy.deepcopy(original)
    private.body = private.body[1:]
    return ast.Module(body=[private], type_ignores=[])


def build_private_python_guard(adapter, source):
    private = dict(adapter.__dict__)
    exec(compile(private_guard_ast(source), str(TARGET / 'python-core/desensitizer_core/mineru_adapter.py'), 'exec'), private)
    return private['_install_offline_guards']


def run_control(token_query, guard, importer, recorder):
    recorder.advance('token-control')
    facts = token_query()
    if type(facts) is not tuple or len(facts) != 3 or any(type(value) is not bool for value in facts):
        raise BindingError()
    recorder.control.update(appContainer=facts[0], inJob=facts[1], isElevated=facts[2])
    recorder._persist()
    if facts != (False, True, False):
        raise BindingError()
    recorder.advance('python-offline-guards')
    guard()
    recorder.control['pythonNetworkGuardInstalled'] = True
    recorder._persist()
    recorder.advance('import-torch')
    importer('torch')
    recorder.torch_imported = True
    recorder.advance('torch-imported')


def main():
    recorder = Recorder(sink=lambda value: write_metadata(Path.cwd(), value))
    code = 2
    status = 'wrapper-failed'
    try:
        if len(sys.argv) != 1 or sys.platform != 'win32' or not sys.flags.isolated:
            raise BindingError()
        validate_bindings(TARGET)
        worker = runpy.run_path(str(TARGET / 'python-core/desensitizer_core/mineru_worker.py'),
                               run_name='_wb08_original_worker_definitions_only')
        # Preserve the inherited quiet handle logic, then close the unused
        # private protocol channel. This probe consumes no stdin request.
        protocol = worker['redirect_standard_output']()
        os.close(protocol)
        adapter = importlib.import_module('desensitizer_core.mineru_adapter')
        def importer(name):
            import ctypes
            with observe_kernel32(ctypes, DLL_PATH_NAMES, recorder.record_attempt):
                return importlib.import_module(name)
        status = 'failed'
        source = (TARGET / 'python-core/desensitizer_core/mineru_adapter.py').read_bytes()
        guard = build_private_python_guard(adapter, source)
        run_control(query_control_token, guard, importer, recorder)
        code = 0
        status = 'completed'
    except BaseException as error:
        recorder.capture(error)
    finally:
        try:
            write_metadata(Path.cwd(), recorder.finish(code, status))
        except BaseException:
            code = 2
    return code


if __name__ == '__main__':
    os._exit(main())

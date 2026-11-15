"""One initialization per fresh process; framed metadata is the only output."""
import sys
sys.dont_write_bytecode = True

import json
import inspect
import os
from pathlib import Path
import re
import struct
import threading
import time

_CORE_ROOT = str(Path(__file__).absolute().parents[1])
if _CORE_ROOT not in sys.path:
    sys.path.insert(0, _CORE_ROOT)
from desensitizer_core.stdio_runtime import redirect_standard_output
MAX_FRAME_BYTES = 1048576
_UUID = re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\Z')
_IDENTITY = {'protocolVersion', 'requestId', 'caseId', 'jobId'}
_ERRORS = {'PROTOCOL_ERROR': '通信协议校验失败。', 'INTERNAL_ERROR': '操作未能完成。',
    'CANCELLED': '操作已取消。', 'TIMEOUT': '操作已超时。', 'RUNTIME_INTEGRITY': '运行环境完整性校验失败。',
    'MODEL_LOAD_FAILED': '模型加载失败。', 'ISOLATION_REQUIRED': '缺少必要的进程隔离。', 'MEMORY_LIMIT': '运行内存不足。'}
_READY = {'engine': 'mineru', 'state': 'ready', 'device': 'cpu', 'productionReady': False}


def initialize(progress, diagnostic=None):
    # Import only once stdout/stderr have been redirected by main().
    from desensitizer_core.paddle_adapter import initialize as load
    if 'diagnostic' in inspect.signature(load).parameters:
        return load(progress, diagnostic=diagnostic)
    return load(progress)


def ocr(params, progress):
    # Historical wire name; the sole production backend is local PaddleOCR.
    from desensitizer_core.paddle_ocr import ocr as convert
    return convert(params, progress)


class ProtocolError(Exception):
    pass


class WorkerError(Exception):
    def __init__(self, code):
        self.code = code if code in _ERRORS else 'INTERNAL_ERROR'
        super().__init__(self.code)


def _object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ProtocolError()
        result[key] = value
    return result


def _read_exact(stream, length):
    data = bytearray()
    while len(data) < length:
        chunk = stream.read(length - len(data))
        if not chunk:
            raise ProtocolError()
        data.extend(chunk)
    return bytes(data)


def read_message(stream):
    try:
        size = struct.unpack('>I', _read_exact(stream, 4))[0]
        if not 1 <= size <= MAX_FRAME_BYTES:
            raise ProtocolError()
        def invalid_constant(_):
            raise ProtocolError()
        value = json.loads(_read_exact(stream, size).decode('utf-8'), object_pairs_hook=_object, parse_constant=invalid_constant)
        if (type(value) is not dict or type(value.get('protocolVersion')) is not int or value['protocolVersion'] != 1
                or any(type(value.get(key)) is not str or not _UUID.fullmatch(value[key]) for key in ('requestId', 'jobId', 'caseId'))):
            raise ProtocolError()
        if value.get('type') == 'request':
            if (set(value) != _IDENTITY | {'type', 'method', 'params', 'timeoutMs'}
                    or type(value['params']) is not dict or type(value['timeoutMs']) is not int
                    or not 1 <= value['timeoutMs'] <= 840000):
                raise ProtocolError()
            if value['method'] == 'mineru.initialize':
                if value['params']:
                    raise ProtocolError()
            elif value['method'] == 'mineru.ocr':
                params = value['params']
                if (set(params) != {'inputPath', 'outputPath', 'format', 'sourceSha256', 'inputIdentity', 'outputDirectoryIdentity'}
                        or params['format'] != 'pdf' or type(params['sourceSha256']) is not str
                        or not re.fullmatch(r'[0-9a-f]{64}', params['sourceSha256'])
                        or any(type(params.get(key)) is not str or not re.fullmatch(r'[0-9a-f]{8}:[0-9a-f]{16}', params[key])
                               for key in ('inputIdentity', 'outputDirectoryIdentity'))
                        or any(type(params.get(key)) is not str or not 1 <= len(params[key]) <= 32767 or '\0' in params[key]
                               for key in ('inputPath', 'outputPath'))
                        or not re.search(r'[\\/]ocr\.json\Z', params['outputPath'])):
                    raise ProtocolError()
            else:
                raise ProtocolError()
        elif value.get('type') == 'cancel':
            if set(value) != _IDENTITY | {'type', 'reason'} or value['reason'] not in ('CANCELLED', 'TIMEOUT'):
                raise ProtocolError()
        else:
            raise ProtocolError()
        return value
    except (ValueError, TypeError, KeyError, UnicodeError, RecursionError, OSError):
        raise ProtocolError() from None


class WindowsPipeReader:
    """Single reader; never hold a blocking pipe read while DLLs initialize."""
    def __init__(self, fd):
        import ctypes
        import msvcrt
        self.fd = fd
        self.ctypes = ctypes
        self.handle = msvcrt.get_osfhandle(fd)
        self.kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        self.kernel.PeekNamedPipe.argtypes = [ctypes.c_void_p, ctypes.c_void_p,
            ctypes.c_ulong, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p]
        self.kernel.PeekNamedPipe.restype = ctypes.c_int

    def read(self, length):
        while True:
            available = self.ctypes.c_ulong()
            if not self.kernel.PeekNamedPipe(self.handle, None, 0, None,
                    self.ctypes.byref(available), None):
                if self.ctypes.get_last_error() in (109, 232):
                    return b''
                raise OSError('Control pipe unavailable')
            if available.value:
                return os.read(self.fd, min(length, available.value))
            time.sleep(.02)


def run_worker(input_stream, output_stream):
    try:
        request = read_message(input_stream)
        if request['type'] != 'request':
            raise ProtocolError()
    except BaseException:
        return 2
    sequence = 0
    diagnostic_sequence = 0
    diagnostic_disabled = False
    deadline = time.monotonic() + request['timeoutMs'] / 1000
    lock = threading.RLock()
    finished = threading.Event()
    terminal = False
    stage_index = 0
    stages = [('checking', 10), ('loading-model', 40)]
    if request['method'] == 'mineru.ocr':
        stages.extend([('rendering', 50), ('recognizing', 60), ('writing', 90)])

    def emit(kind, **payload):
        nonlocal sequence
        sequence += 1
        data = json.dumps({**{key: request[key] for key in _IDENTITY}, 'type': kind,
            'sequence': sequence, **payload}, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
        output_stream.write(struct.pack('>I', len(data)) + data)
        output_stream.flush()

    def diagnostic(payload):
        nonlocal diagnostic_sequence, diagnostic_disabled
        with lock:
            if terminal or diagnostic_disabled or diagnostic_sequence >= 128:
                return
            try:
                diagnostic_sequence += 1
                data = json.dumps({**{key: request[key] for key in _IDENTITY}, 'type': 'diagnostic',
                    'diagnosticSequence': diagnostic_sequence, 'diagnostic': payload},
                    ensure_ascii=False, separators=(',', ':')).encode('utf-8')
                output_stream.write(struct.pack('>I', len(data)) + data)
                output_stream.flush()
            except BaseException:
                # A failed frame must not leave a gap before a later diagnostic.
                # Stop this observer; business writes retain their original path.
                diagnostic_disabled = True

    def fail(code, *, terminate=False):
        nonlocal terminal
        with lock:
            if terminal:
                return
            terminal = True
            finished.set()
            try:
                emit('error', error={'code': code, 'message': _ERRORS[code]})
            except BaseException:
                pass
        if terminate:
            # The native Job host still reaps all descendants and revokes grants.
            # Main's grace timer can force termination even if a native DLL holds
            # the GIL or loader lock and this watchdog cannot run/exit promptly.
            os._exit(2)

    def check():
        if terminal:
            raise WorkerError('CANCELLED')
        if time.monotonic() >= deadline:
            raise WorkerError('TIMEOUT')

    def read_controls():
        try:
            value = read_message(input_stream)
            if (value['type'] != 'cancel'
                    or any(value[key] != request[key] for key in _IDENTITY)):
                fail('PROTOCOL_ERROR', terminate=True)
            else:
                fail(value['reason'], terminate=True)
        except BaseException:
            fail('PROTOCOL_ERROR', terminate=True)

    def watchdog():
        if not finished.wait(max(0, deadline - time.monotonic())):
            fail('TIMEOUT', terminate=True)

    def progress(stage, percent):
        nonlocal stage_index
        with lock:
            check()
            if stage_index >= len(stages) or (stage, percent) != stages[stage_index]:
                raise WorkerError('INTERNAL_ERROR')
            stage_index += 1
            emit('progress', stage=stage, percent=percent)

    try:
        with lock:
            emit('progress', stage='starting', percent=0)
            check()
        threading.Thread(target=read_controls, daemon=True).start()
        threading.Thread(target=watchdog, daemon=True).start()
        # Windows native libraries initialize on the interpreter main thread.
        # The stdio reader/watchdog are independent; no parsing runs in Main.
        if threading.current_thread() is not threading.main_thread():
            raise WorkerError('INTERNAL_ERROR')
        # Old one-argument test injectors remain supported; never retry initialization.
        if 'diagnostic' in inspect.signature(initialize).parameters:
            value = initialize(progress, diagnostic=diagnostic)
        else:
            value = initialize(progress)
        with lock:
            check()
            if (type(value) is not dict or set(value) != set(_READY) | {'modelRevision'}
                    or any(type(value[key]) is not type(expected) or value[key] != expected
                        for key, expected in _READY.items())
                    or type(value['modelRevision']) is not str
                    or not re.fullmatch(r'[a-f0-9]{64}', value['modelRevision'])):
                raise WorkerError('INTERNAL_ERROR')
        if request['method'] == 'mineru.ocr':
            value = ocr(request['params'], progress)
            expected = {'engine', 'state', 'output', 'sha256', 'bytes', 'sourceSha256', 'pageCount',
                        'quality', 'productionReady'}
            try:
                from desensitizer_core.ocr_quality import validate_quality
                validate_quality(value['quality'] if type(value) is dict else None)
                quality_ok = True
            except BaseException:
                quality_ok = False
            if (type(value) is not dict or set(value) != expected or value.get('engine') != 'mineru'
                    or value.get('state') != 'ocr-complete' or value.get('output') != 'ocr.json'
                    or type(value.get('sha256')) is not str or not re.fullmatch(r'[0-9a-f]{64}', value['sha256'])
                    or type(value.get('bytes')) is not int or not 1 <= value['bytes'] <= 1048576
                    or value.get('sourceSha256') != request['params']['sourceSha256']
                    or type(value.get('pageCount')) is not int or not 1 <= value['pageCount'] <= 20
                    or not quality_ok
                    or value['quality']['pageCount'] != value['pageCount']
                    or value.get('productionReady') is not False):
                raise WorkerError('INTERNAL_ERROR')
            final_stage = 'complete'
            result = value
        else:
            final_stage = 'ready'
            result = dict(value)
        with lock:
            check()
            if stage_index != len(stages):
                raise WorkerError('INTERNAL_ERROR')
            terminal = True
            finished.set()
            emit('progress', stage=final_stage, percent=100)
            emit('result', result=result)
        return 0
    except BaseException as error:
        adapter = sys.modules.get('desensitizer_core.paddle_adapter')
        ocr_module = sys.modules.get('desensitizer_core.paddle_ocr')
        error_types = tuple(error_type for error_type in
            (getattr(adapter, 'PaddleError', None), getattr(ocr_module, 'OcrError', None)) if isinstance(error_type, type))
        if isinstance(error, WorkerError):
            code = error.code
        elif error_types and isinstance(error, error_types):
            code = error.code if error.code in _ERRORS else 'INTERNAL_ERROR'
        else:
            code = 'MEMORY_LIMIT' if isinstance(error, MemoryError) else 'INTERNAL_ERROR'
        fail(code)
        return 2


def main():
    protocol = redirect_standard_output()
    with os.fdopen(protocol, 'wb', buffering=0) as output:
        if len(sys.argv) != 1:
            return 2
        # Only this reader consumes stdin. Poll availability before reading so a
        # blocking reader cannot stall Windows native-library initialization.
        source = WindowsPipeReader(0) if os.name == 'nt' else os.fdopen(os.dup(0), 'rb', buffering=0)
        return run_worker(source, output)


if __name__ == '__main__':
    try:
        code = main()
    except BaseException:
        code = 2
    os._exit(code)

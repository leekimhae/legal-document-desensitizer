"""Private, fixed-target initialization observation; no document or model edits.

The native private host pins this wrapper and the original installation, grants
read-only access, admits only mineru.initialize, and owns the fixed Temp cwd.
Nothing is loaded from the target merely by importing this file for unit tests.
"""
import sys
sys.dont_write_bytecode = True

import hashlib
import json
import os
from pathlib import Path
import runpy
import stat
import time

TARGET = Path(r'C:\Users\T\Desktop\WB08验收\法律文书脱敏助手-便携版')
WORKER_RELATIVE = 'python-core/desensitizer_core/mineru_worker.py'
ADAPTER_RELATIVE = 'python-core/desensitizer_core/mineru_adapter.py'
BINDINGS = {
    WORKER_RELATIVE: 'a1948c957fd8da9114dabffffd3e8172b7e61dca87ce74ce9cc96318b18a129e',
    ADAPTER_RELATIVE: 'c774ca534a587cadab833a9cbe733f6ac2d579cb1bf73bc3cb9a401bc21f9d86',
    'python-core/desensitizer_core/stdio_runtime.py':
        'bef7e5435c65be6875f7b5d24867fedf11f72de415bf55dc2153d4ddf9a57072',
}
MAX_METADATA_BYTES = 8192
MAX_SOURCE_BYTES = 131072
METADATA_NAME = 'WB08-mineru-stage.json'
METADATA_STAGING_NAME = 'WB08-mineru-stage.next'
STAGES = (
    'preflight', 'worker-load', 'worker-main', 'isolation-check',
    'runtime-integrity', 'offline-guards', 'load-client', 'import-torch',
    'import-transformers', 'metadata', 'transformer-symbols',
    'mineru-client-import', 'versions', 'processor', 'model', 'cpu-check',
    'eval', 'client', 'identity-check', 'client-ready', 'network-policy-check',
    'network-policy-rejected', 'ready',
)
STATUSES = ('running', 'completed', 'failed', 'wrapper-failed')
CLIENT_LINES = {
    171: 'import-torch', 172: 'import-transformers', 173: 'metadata',
    174: 'transformer-symbols', 175: 'mineru-client-import',
    176: 'versions', 177: 'versions', 178: 'versions', 179: 'versions',
    181: 'processor', 182: 'model', 183: 'model', 184: 'model',
    185: 'cpu-check', 186: 'cpu-check', 187: 'eval',
    189: 'client', 190: 'client', 191: 'identity-check',
    192: 'identity-check', 193: 'client-ready',
}
INITIALIZE_LINES = {
    198: 'isolation-check', 199: 'isolation-check',
    200: 'isolation-check', 202: 'runtime-integrity',
    210: 'offline-guards', 211: 'offline-guards', 212: 'load-client',
    213: 'network-policy-check', 214: 'network-policy-check',
    215: 'network-policy-rejected', 216: 'ready',
}
ERROR_TYPES = (
    ModuleNotFoundError, ImportError, PermissionError, FileNotFoundError,
    NotADirectoryError, IsADirectoryError, OSError, MemoryError, RuntimeError,
    ValueError, TypeError, AssertionError, EOFError, KeyError, OverflowError,
    SystemError,
)
ERROR_KINDS = tuple(error_type.__name__ for error_type in ERROR_TYPES) + ('OtherError',)


class BindingError(Exception):
    pass


class MetadataError(Exception):
    pass


def _safe_integer(value):
    return value if type(value) is int and -(2**31) <= value <= 2**31 - 1 else None


def _error_metadata(error):
    # Do not access custom exception names/properties, str, repr, or traceback.
    kind = type(error)
    if kind not in ERROR_TYPES:
        return {'kind': 'OtherError', 'errno': None, 'winerror': None}
    os_error = kind in (PermissionError, FileNotFoundError, NotADirectoryError,
                        IsADirectoryError, OSError)
    return {'kind': kind.__name__,
            'errno': _safe_integer(getattr(error, 'errno', None)) if os_error else None,
            'winerror': _safe_integer(getattr(error, 'winerror', None)) if os_error else None}


def _validate_bindings(root):
    """Private helper accepts synthetic roots only when imported by tests."""
    for relative, expected in BINDINGS.items():
        source = root / relative
        before = source.lstat()
        if (not stat.S_ISREG(before.st_mode)
                or getattr(before, 'st_file_attributes', 0) & 0x400
                or not 1 <= before.st_size <= MAX_SOURCE_BYTES):
            raise BindingError()
        with source.open('rb') as stream:
            opened = os.fstat(stream.fileno())
            data = stream.read(MAX_SOURCE_BYTES + 1)
            after = os.fstat(stream.fileno())
        identity = lambda value: (value.st_dev, value.st_ino, value.st_size, value.st_mtime_ns)
        if (identity(before) != identity(opened) or identity(opened) != identity(after)
                or len(data) != before.st_size or hashlib.sha256(data).hexdigest() != expected):
            raise BindingError()


class StageRecorder:
    def __init__(self, adapter_filename, *, sink=None):
        self.adapter_filename = adapter_filename
        self.stage = 'preflight'
        self.completed = []
        self.error = None
        self.started = time.monotonic()
        self.sink = sink
        self._persist()

    def _persist(self):
        if self.sink is not None:
            try:
                self.sink(self.finish(2, 'running'))
            except BaseException:
                # Observer I/O must not introduce a failure into original model
                # initialization. The host can still distinguish a stale or
                # missing snapshot; main always attempts the final write.
                self.sink = None

    def advance(self, stage, *, previous_completed=True):
        if self.error is not None or stage == self.stage:
            return
        if stage not in STAGES:
            raise MetadataError()
        if previous_completed and self.stage not in self.completed:
            self.completed.append(self.stage)
        self.stage = stage
        self._persist()

    def capture(self, error):
        if self.error is None:
            self.error = _error_metadata(error)
            self._persist()

    def trace(self, frame, event, argument):
        code = frame.f_code
        if (code.co_filename != self.adapter_filename
                or code.co_name not in ('initialize', '_load_client')):
            return None
        if event == 'call':
            if code.co_name == 'initialize':
                self.advance('isolation-check', previous_completed=False)
            return self.trace
        if event == 'line':
            mapping = CLIENT_LINES if code.co_name == '_load_client' else INITIALIZE_LINES
            stage = mapping.get(frame.f_lineno)
            if stage is not None:
                # Entering the nested loader does not finish the load-client phase.
                self.advance(stage, previous_completed=self.stage != 'load-client')
        elif event == 'exception':
            # Only the primitive exception object from this exact frame is read.
            # The first error remains intact when initialize folds its error.
            self.capture(argument[1])
        return self.trace

    def finish(self, exit_code, status):
        elapsed = max(0, min(1800000, int((time.monotonic() - self.started) * 1000)))
        completed = list(self.completed)
        if exit_code == 0 and self.stage == 'ready' and 'ready' not in completed:
            completed.append('ready')
        return {'schemaVersion': 1, 'purpose': 'WB08MineruStageProbe',
                'stage': self.stage, 'completedStages': completed, 'error': self.error,
                'status': status, 'exitCode': exit_code, 'elapsedMs': elapsed,
                'productionReady': False}


def _encode_metadata(value):
    expected = {'schemaVersion', 'purpose', 'stage', 'completedStages', 'error',
                'status', 'exitCode', 'elapsedMs', 'productionReady'}
    if (type(value) is not dict or set(value) != expected
            or type(value['schemaVersion']) is not int or value['schemaVersion'] != 1
            or value['purpose'] != 'WB08MineruStageProbe'
            or type(value['stage']) is not str or value['stage'] not in STAGES
            or type(value['completedStages']) is not list
            or len(value['completedStages']) > len(STAGES)
            or any(type(stage) is not str or stage not in STAGES for stage in value['completedStages'])
            or len(set(value['completedStages'])) != len(value['completedStages'])
            or type(value['status']) is not str or value['status'] not in STATUSES
            or type(value['exitCode']) is not int or value['exitCode'] not in (0, 2)
            or type(value['elapsedMs']) is not int or not 0 <= value['elapsedMs'] <= 1800000
            or value['productionReady'] is not False
            or (value['status'] == 'completed') != (value['exitCode'] == 0)):
        raise MetadataError()
    error = value['error']
    if error is not None:
        if (type(error) is not dict or set(error) != {'kind', 'errno', 'winerror'}
                or type(error['kind']) is not str or error['kind'] not in ERROR_KINDS
                or any(error[key] is not None and _safe_integer(error[key]) is None
                       for key in ('errno', 'winerror'))):
            raise MetadataError()
    data = json.dumps(value, ensure_ascii=True, separators=(',', ':'), allow_nan=False).encode('ascii')
    if len(data) > MAX_METADATA_BYTES:
        raise MetadataError()
    return data


def _write_metadata(root, value):
    data = _encode_metadata(value)
    destination = root / METADATA_NAME
    staging = root / METADATA_STAGING_NAME
    def check_destination():
        try:
            node = destination.lstat()
        except FileNotFoundError:
            return
        if (not stat.S_ISREG(node.st_mode)
                or getattr(node, 'st_file_attributes', 0) & 0x400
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


def main():
    recorder = StageRecorder(str(TARGET / ADAPTER_RELATIVE),
                             sink=lambda value: _write_metadata(Path.cwd(), value))
    exit_code = 2
    status = 'wrapper-failed'
    try:
        if len(sys.argv) != 1 or sys.platform != 'win32' or not sys.flags.isolated:
            raise BindingError()
        _validate_bindings(TARGET)
        recorder.advance('worker-load')
        # A private run_name prevents the original script's os._exit epilogue.
        worker = runpy.run_path(str(TARGET / WORKER_RELATIVE), run_name='_wb08_original_mineru_worker')
        recorder.advance('worker-main')
        sys.argv = [str(TARGET / WORKER_RELATIVE)]
        sys.settrace(recorder.trace)
        exit_code = worker['main']()
        if type(exit_code) is not int or exit_code not in (0, 2):
            raise MetadataError()
        status = 'completed' if exit_code == 0 else 'failed'
    except BaseException as error:
        recorder.capture(error)
        exit_code = 2
    finally:
        sys.settrace(None)
        try:
            _write_metadata(Path.cwd(), recorder.finish(exit_code, status))
        except BaseException:
            # The private host separately records missing/invalid metadata.
            exit_code = 2
    return exit_code


if __name__ == '__main__':
    os._exit(main())

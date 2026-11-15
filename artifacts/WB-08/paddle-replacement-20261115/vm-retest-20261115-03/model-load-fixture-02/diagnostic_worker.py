"""Independent fixture bootstrap: initialize only, no material or OCR route."""
import sys
sys.dont_write_bytecode = True

import importlib
import json
import os
from pathlib import Path
import re

_INSTALL = Path(__file__).absolute().parents[2]
_CORE = str(_INSTALL / 'python-core')
if _CORE not in sys.path:
    sys.path.insert(0, _CORE)


def diagnostic(phase, outcome, error=None):
    event = {'event': 'paddle-load-diagnostic', 'fixtureOnly': True,
        'phase': phase, 'outcome': outcome}
    if error is not None:
        event['exceptionType'] = re.sub(r'[^A-Za-z0-9_]', '_', type(error).__name__)[:80]
        for name in ('errno', 'winerror'):
            value = getattr(error, name, None)
            event[name] = value if type(value) is int and -(2 ** 31) <= value < 2 ** 31 else None
        frames, tb = [], error.__traceback__
        while tb is not None:
            code = tb.tb_frame.f_code
            path = Path(code.co_filename).absolute()
            try:
                label = '<install>/' + path.relative_to(_INSTALL).as_posix()
            except ValueError:
                label = '<external-code>'
            frames.append({'file': label[:240], 'line': tb.tb_lineno,
                'function': re.sub(r'[^A-Za-z0-9_<>]', '_', code.co_name)[:80]})
            tb = tb.tb_next
        event['frames'] = frames[-12:]
        cause = error.__cause__ or (None if error.__suppress_context__ else error.__context__)
        if cause is not None and cause is not error:
            event['causeType'] = re.sub(r'[^A-Za-z0-9_]', '_', type(cause).__name__)[:80]
    # No exception message, source text, locals, request data or arbitrary paths.
    sys.stderr.write(json.dumps(event, ensure_ascii=True, separators=(',', ':')) + '\n')
    sys.stderr.flush()


def diagnostic_initialize(progress):
    phase, adapter = 'import-adapter', None
    try:
        diagnostic(phase, 'begin')
        adapter = importlib.import_module('desensitizer_core.paddle_adapter')
        adapter._client = None
        progress('checking', 10)
        phase = 'verify-runtime'
        diagnostic(phase, 'begin')
        lock = adapter._verify_runtime()
        diagnostic(phase, 'passed')
        phase = 'offline-guards'
        diagnostic(phase, 'begin')
        attempts = adapter._install_offline_guards()
        diagnostic(phase, 'installed')
        progress('loading-model', 40)
        for name in ('paddle', 'paddleocr'):
            phase = 'import-' + name
            diagnostic(phase, 'begin')
            importlib.import_module(name)
            diagnostic(phase, 'imported')
        # Use the exact production implementation. Its imports are now cached;
        # its model-path validation, version checks and constructor stay intact.
        phase = 'load-client'
        diagnostic(phase, 'begin')
        client = adapter._load_client(lock)
        diagnostic(phase, 'constructed')
        phase = 'check-network-attempts'
        if attempts:
            raise adapter.PaddleError('MODEL_LOAD_FAILED')
        adapter._client = client
        diagnostic('complete', 'initialized-diagnostic-only')
        return {'engine': 'mineru', 'state': 'ready', 'device': 'cpu',
            'modelRevision': lock['modelRevision'], 'productionReady': False}
    except BaseException as error:
        diagnostic(phase, 'failed', error)
        if adapter is not None and isinstance(error, adapter.PaddleError):
            raise
        code = 'MEMORY_LIMIT' if isinstance(error, MemoryError) else (
            'RUNTIME_INTEGRITY' if phase in {'import-adapter', 'verify-runtime'} else 'MODEL_LOAD_FAILED')
        if adapter is not None:
            raise adapter.PaddleError(code) from None
        raise


def install(worker):
    read = worker.read_message
    def initialize_only(stream):
        value = read(stream)
        if value.get('type') == 'request' and (
                value.get('method') != 'mineru.initialize' or value.get('params') != {}):
            raise worker.ProtocolError()
        return value
    def reject_ocr(*_args, **_kwargs):
        raise worker.ProtocolError()
    worker.read_message = initialize_only
    worker.initialize = diagnostic_initialize
    worker.ocr = reject_ocr


if __name__ == '__main__':
    from desensitizer_core import diagnostic_production_worker as worker
    install(worker)
    try:
        exit_code = worker.main()
    except BaseException as error:
        diagnostic('worker-main', 'failed', error)
        exit_code = 2
    os._exit(exit_code)

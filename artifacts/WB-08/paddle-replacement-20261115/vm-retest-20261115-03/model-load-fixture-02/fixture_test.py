import contextlib
import importlib.util
import io
import json
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import patch

HERE = Path(__file__).parent
spec = importlib.util.spec_from_file_location('fixture_worker', HERE / 'diagnostic_worker.py')
diagnostic = importlib.util.module_from_spec(spec)
spec.loader.exec_module(diagnostic)


class PaddleError(Exception):
    def __init__(self, code):
        self.code = code


class FixtureTests(unittest.TestCase):
    def adapter(self, *, failure=None, attempts=None):
        calls = []
        adapter = types.SimpleNamespace(PaddleError=PaddleError, _client=None)
        def verify():
            calls.append('verify-runtime')
            return {'modelRevision': 'a' * 64}
        def guards():
            calls.append('offline-guards')
            return [] if attempts is None else attempts
        def load(lock):
            calls.append('load-client')
            if failure:
                raise failure
            return object()
        adapter._verify_runtime, adapter._install_offline_guards, adapter._load_client = verify, guards, load
        def imports(name):
            calls.append(name)
            return types.SimpleNamespace()
        return adapter, calls, imports

    def run_diagnostic(self, adapter, imports):
        output = io.StringIO()
        with patch.object(diagnostic.importlib, 'import_module', side_effect=lambda name:
                adapter if name == 'desensitizer_core.paddle_adapter' else imports(name)), \
                contextlib.redirect_stderr(output):
            try:
                result = diagnostic.diagnostic_initialize(lambda *_: None)
                error = None
            except BaseException as caught:
                result, error = None, caught
        return result, error, [json.loads(line) for line in output.getvalue().splitlines()], output.getvalue()

    def test_only_initialization_and_real_guard_order(self):
        adapter, calls, imports = self.adapter()
        result, error, events, _ = self.run_diagnostic(adapter, imports)
        self.assertIsNone(error)
        self.assertEqual(calls, ['verify-runtime', 'offline-guards', 'paddle', 'paddleocr', 'load-client'])
        self.assertFalse(result['productionReady'])
        self.assertEqual(result['modelRevision'], 'a' * 64)
        self.assertIsNotNone(adapter._client)
        self.assertEqual(events[-1]['outcome'], 'initialized-diagnostic-only')

    def test_import_failure_is_captured_without_private_message(self):
        adapter, calls, _ = self.adapter()
        def imports(name):
            calls.append(name)
            raise PermissionError(5, 'SECRET_CASE_USER_PATH')
        _, error, events, text = self.run_diagnostic(adapter, imports)
        self.assertEqual(error.code, 'MODEL_LOAD_FAILED')
        self.assertEqual(events[-1]['phase'], 'import-paddle')
        self.assertEqual(events[-1]['exceptionType'], 'PermissionError')
        self.assertEqual(events[-1]['errno'], 5)
        self.assertNotIn('SECRET_CASE_USER_PATH', text)
        self.assertNotIn('load-client', calls)
        self.assertLessEqual(len(events[-1]['frames']), 12)

    def test_constructor_exception_preserves_numeric_winerror(self):
        error = OSError(5, 'SECRET_CASE_USER_PATH')
        error.winerror = 10013
        adapter, _, imports = self.adapter(failure=error)
        _, raised, events, text = self.run_diagnostic(adapter, imports)
        self.assertEqual(raised.code, 'MODEL_LOAD_FAILED')
        self.assertEqual(events[-1]['phase'], 'load-client')
        self.assertEqual(events[-1]['winerror'], 10013)
        self.assertNotIn('SECRET_CASE_USER_PATH', text)

    def test_integrity_failure_does_not_install_guards_or_import_paddle(self):
        adapter, calls, imports = self.adapter()
        adapter._verify_runtime = lambda: (_ for _ in ()).throw(PaddleError('RUNTIME_INTEGRITY'))
        _, error, events, _ = self.run_diagnostic(adapter, imports)
        self.assertEqual(error.code, 'RUNTIME_INTEGRITY')
        self.assertEqual(events[-1]['phase'], 'verify-runtime')
        self.assertEqual(calls, [])

    def test_recorded_network_attempt_still_fails_closed(self):
        adapter, _, imports = self.adapter(attempts=['socket.connect'])
        _, error, events, _ = self.run_diagnostic(adapter, imports)
        self.assertEqual(error.code, 'MODEL_LOAD_FAILED')
        self.assertEqual(events[-1]['phase'], 'check-network-attempts')
        self.assertIsNone(adapter._client)

    def test_non_initialize_request_is_rejected_by_bootstrap(self):
        class ProtocolError(Exception):
            pass
        worker = types.SimpleNamespace(ProtocolError=ProtocolError,
            read_message=lambda _: {'type': 'request', 'method': 'mineru.ocr', 'params': {}},
            initialize=None, ocr=None)
        diagnostic.install(worker)
        with self.assertRaises(ProtocolError):
            worker.read_message(None)
        with self.assertRaises(ProtocolError):
            worker.ocr({}, lambda *_: None)


if __name__ == '__main__':
    unittest.main()

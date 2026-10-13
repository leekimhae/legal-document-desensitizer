"""No native profile, Torch import, model, or document is used by these tests."""
import importlib.util
import ast
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

PROBE = Path(__file__).absolute().parents[1] / 'torch-token-control.py'
REPO = Path(__file__).absolute().parents[5]
spec = importlib.util.spec_from_file_location('_wb08_torch_control_tests', PROBE)
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)


class FakeFunction:
    def __init__(self, state, result=None, exception=None):
        self.state = state
        self.result = result
        self.exception = exception
        self.calls = []
        self.restype = 'original-restype'
        self.argtypes = 'original-argtypes'
        self.private_attribute = 'forwarded'
    def __call__(self, *args, **kwargs):
        self.calls.append((args, dict(kwargs), self.state['value']))
        self.state['value'] = 55
        if self.exception is not None:
            raise self.exception
        return self.result


class TorchObserverTests(unittest.TestCase):
    def function(self, result=None, exception=None, observer=None, names=None):
        state = {'value': 7}
        native = FakeFunction(state, result=result, exception=exception)
        records = []
        wrapped = probe.NativeFunctionObserver(
            native, 'LoadLibraryExW', names or {'fixed-native-path': 'c10.dll'},
            observer or (lambda *item: records.append(item)),
            lambda: state['value'], lambda value: state.__setitem__('value', value))
        return wrapped, native, state, records

    def test_none_and_integer_returns_are_identical_and_native_called_once(self):
        for result in (None, 0, 1, 0x12345678):
            wrapped, native, state, records = self.function(result=result)
            returned = wrapped('fixed-native-path', None, 0x1100, sample='unchanged')
            self.assertIs(returned, result)
            self.assertEqual(native.calls, [(('fixed-native-path', None, 0x1100), {'sample': 'unchanged'}, 7)])
            self.assertEqual(records, [('c10.dll', 'LoadLibraryExW', result not in (None, 0), 55)])
            self.assertEqual(state['value'], 55)

    def test_native_exception_identity_and_error_are_preserved(self):
        original = PermissionError(13, 'PRIVATE PATH AND MESSAGE')
        wrapped, native, state, records = self.function(exception=original)
        with self.assertRaises(PermissionError) as raised:
            wrapped('fixed-native-path', None, 0x1100)
        self.assertIs(raised.exception, original)
        self.assertEqual(len(native.calls), 1)
        self.assertEqual(records, [('c10.dll', 'LoadLibraryExW', False, 55)])
        self.assertEqual(state['value'], 55)

    def test_observer_failure_cannot_change_return_or_post_last_error(self):
        state_holder = {}
        def broken_observer(*ignored):
            state_holder['state']['value'] = 999
            raise RuntimeError('PRIVATE OBSERVER FAILURE')
        wrapped, native, state, records = self.function(result=17, observer=broken_observer)
        state_holder['state'] = state
        self.assertEqual(wrapped('fixed-native-path'), 17)
        self.assertEqual(state['value'], 55)
        self.assertEqual(len(native.calls), 1)

    def test_observer_failure_preserves_original_native_exception_identity(self):
        state_holder = {}
        original = OSError(5, 'PRIVATE NATIVE')
        def broken_observer(*ignored):
            state_holder['state']['value'] = 999
            raise ValueError('PRIVATE OBSERVER')
        wrapped, native, state, records = self.function(exception=original, observer=broken_observer)
        state_holder['state'] = state
        with self.assertRaises(OSError) as raised:
            wrapped('fixed-native-path')
        self.assertIs(raised.exception, original)
        self.assertEqual(len(native.calls), 1)
        self.assertEqual(state['value'], 55)

    def test_unexpected_return_object_is_returned_without_bool_repr_or_recording(self):
        class PrivatePointerLike:
            def __bool__(self):
                raise AssertionError('PRIVATE BOOL')
            def __repr__(self):
                raise AssertionError('PRIVATE REPR')
        original = PrivatePointerLike()
        wrapped, native, state, records = self.function(result=original)
        self.assertIs(wrapped('fixed-native-path'), original)
        self.assertEqual(len(native.calls), 1)
        self.assertEqual(records, [])
        self.assertEqual(state['value'], 55)

    def test_preclassification_changes_are_reset_before_native(self):
        state_holder = {}
        class PerturbingNames(dict):
            def get(self, key, default=None):
                state_holder['state']['value'] = 999
                return super().get(key, default)
        wrapped, native, state, records = self.function(result=17, names=PerturbingNames({'fixed-native-path': 'c10.dll'}))
        state_holder['state'] = state
        wrapped('fixed-native-path')
        self.assertEqual(native.calls[0][2], 7)
        self.assertEqual(state['value'], 55)

    def test_unknown_leaf_or_external_same_leaf_passes_without_record(self):
        wrapped, native, state, records = self.function(result=9)
        private = 'C:\\PRIVATE\\c10.dll'
        self.assertEqual(wrapped(private), 9)
        self.assertEqual(records, [])
        self.assertEqual(native.calls[0][0], (private,))
        self.assertEqual(state['value'], 55)

    def test_function_attributes_forward_both_directions(self):
        wrapped, native, state, records = self.function()
        token = object()
        wrapped.restype = token
        wrapped.argtypes = [token]
        self.assertIs(native.restype, token)
        self.assertEqual(native.argtypes, [token])
        self.assertIs(wrapped.restype, token)
        self.assertEqual(wrapped.private_attribute, 'forwarded')

    def test_factory_only_wraps_exact_kernel32_last_error_call_and_restores(self):
        state = {'value': 11}
        kernel = SimpleNamespace(LoadLibraryExW=FakeFunction(state, result=3),
                                 LoadLibraryW=FakeFunction(state), AddDllDirectory=object(),
                                 SetErrorMode=FakeFunction(state, result=8), sentinel='unchanged')
        calls = []
        def original(*args, **kwargs):
            calls.append((args, dict(kwargs)))
            return kernel
        ctypes_fake = SimpleNamespace(WinDLL=original, get_last_error=lambda: state['value'],
                                      set_last_error=lambda value: state.__setitem__('value', value))
        records = []
        with probe.observe_kernel32(ctypes_fake, {'fixed-native-path': 'c10.dll'}, lambda *item: records.append(item)):
            wrapped = ctypes_fake.WinDLL('kernel32.dll', use_last_error=True)
            self.assertIsNot(wrapped, kernel)
            self.assertIs(wrapped.AddDllDirectory, kernel.AddDllDirectory)
            self.assertIs(wrapped.SetErrorMode, kernel.SetErrorMode)
            self.assertEqual(wrapped.sentinel, 'unchanged')
            wrapped.sentinel = 'changed'
            self.assertEqual(kernel.sentinel, 'changed')
            wrapped.LoadLibraryExW('fixed-native-path', None, 0x1100)
            self.assertIs(ctypes_fake.WinDLL('kernel32.dll', use_last_error=False), kernel)
            self.assertIs(ctypes_fake.WinDLL('other.dll', use_last_error=True), kernel)
        self.assertIs(ctypes_fake.WinDLL, original)
        self.assertEqual(len(calls), 3)
        self.assertEqual(records, [('c10.dll', 'LoadLibraryExW', True, 55)])

    def test_factory_is_restored_when_importer_raises(self):
        original = lambda *args, **kwargs: object()
        ctypes_fake = SimpleNamespace(WinDLL=original, get_last_error=lambda: 0, set_last_error=lambda value: None)
        with self.assertRaises(ImportError):
            with probe.observe_kernel32(ctypes_fake, {}, lambda *items: None):
                raise ImportError('PRIVATE')
        self.assertIs(ctypes_fake.WinDLL, original)

    def test_only_actual_token_private_python_guard_then_torch_are_called(self):
        calls = []
        query = lambda: (calls.append('token-query'), (False, True, False))[1]
        guard = lambda: calls.append('python-guard')
        importer = lambda name: calls.append(name)
        recorder = probe.Recorder()
        probe.run_control(query, guard, importer, recorder)
        self.assertEqual(calls, ['token-query', 'python-guard', 'torch'])
        metadata = recorder.finish(0, 'completed')
        self.assertTrue(metadata['torchImported'])
        self.assertFalse(metadata['initializationCompleted'])
        self.assertFalse(metadata['productionReady'])
        self.assertEqual(metadata['stage'], 'torch-imported')
        self.assertEqual(metadata['control'], {'mode': 'ordinary-token', 'appContainer': False,
            'inJob': True, 'guardSkippedReason': 'NORMAL_TOKEN_CONTROL',
            'appContainerGuardExecuted': False, 'pythonNetworkGuardInstalled': True,
            'osNetworkIsolationVerified': False, 'comparison': 'observational-not-single-variable',
            'runtimeVerifierExecuted': False, 'osNetworkPrecheckExecuted': False,
            'originalOfflineGuardFullyExecuted': False, 'osPathIsolationVerified': False,
            'isElevated': False})
        probe.encode_metadata(metadata)

    def test_appcontainer_or_outside_job_stops_before_guard_or_import(self):
        for facts in ((True, True, False), (False, False, False), (None, True, False),
                      (0, 1, 0), (False, True, True)):
            calls = []
            recorder = probe.Recorder()
            with self.assertRaises(probe.BindingError):
                probe.run_control(lambda: facts, lambda: calls.append('guard'),
                                  lambda name: calls.append(name), recorder)
            self.assertEqual(calls, [])

    def test_actual_query_contract_reads_own_appcontainer_elevation_and_job(self):
        import ctypes
        from ctypes import wintypes
        for app_value, elevation_value, job_value in ((0, 0, 1), (1, 1, 0)):
            calls = []
            class Api:
                def __init__(self, function):
                    self.function = function
                def __call__(self, *args):
                    return self.function(*args)
            def open_token(process, rights, pointer):
                calls.append(('open', process, rights))
                pointer._obj.value = 123
                return 1
            def information(token, kind, value_pointer, length, returned_pointer):
                calls.append(('information', token.value, kind))
                value_pointer._obj.value = app_value if kind == 29 else elevation_value
                returned_pointer._obj.value = ctypes.sizeof(wintypes.DWORD)
                return 1
            def job(process, target, pointer):
                calls.append(('job', process, target))
                pointer._obj.value = job_value
                return 1
            def close(token):
                calls.append(('close', token.value))
                return 1
            kernel = SimpleNamespace(GetCurrentProcess=Api(lambda: -1), IsProcessInJob=Api(job),
                                     CloseHandle=Api(close))
            advapi = SimpleNamespace(OpenProcessToken=Api(open_token), GetTokenInformation=Api(information))
            factories = []
            def factory(name, **kwargs):
                factories.append((name, dict(kwargs)))
                return kernel if name == 'kernel32.dll' else advapi
            with patch.object(ctypes, 'WinDLL', side_effect=factory):
                facts = probe.query_control_token()
            self.assertEqual(facts, (app_value == 1, job_value == 1, elevation_value == 1))
            self.assertEqual(calls, [('open', -1, 8), ('information', 123, 29),
                                     ('information', 123, 20), ('job', -1, None), ('close', 123)])
            self.assertEqual(factories, [('kernel32.dll', {'use_last_error': True}),
                                         ('advapi32.dll', {'use_last_error': True})])

    def test_token_query_invalid_value_is_rejected_and_owned_token_closed(self):
        import ctypes
        class Api:
            def __init__(self, function):
                self.function = function
            def __call__(self, *args):
                return self.function(*args)
        closed = []
        def open_token(process, rights, pointer):
            pointer._obj.value = 123
            return 1
        def information(token, kind, value_pointer, length, returned_pointer):
            value_pointer._obj.value = 2
            returned_pointer._obj.value = length
            return 1
        kernel = SimpleNamespace(GetCurrentProcess=Api(lambda: -1), IsProcessInJob=Api(lambda *args: 1),
                                 CloseHandle=Api(lambda token: (closed.append(token.value), 1)[1]))
        advapi = SimpleNamespace(OpenProcessToken=Api(open_token), GetTokenInformation=Api(information))
        with patch.object(ctypes, 'WinDLL', side_effect=lambda name, **kwargs:
                          kernel if name == 'kernel32.dll' else advapi):
            with self.assertRaises(probe.BindingError):
                probe.query_control_token()
        self.assertEqual(closed, [123])

    def test_approved_observer_text_is_identical_and_old_probe_is_unchanged(self):
        old_path = PROBE.parent.parent / 'torch-dll-probe/torch-dll-probe.py'
        old_data = old_path.read_bytes()
        self.assertEqual(hashlib.sha256(old_data).hexdigest(),
                         '7e6afb890fbd11339c4309c2be2586d1e8afb525295533e2fcce8f8726d3693d')
        old = old_data.decode('utf-8')
        new = PROBE.read_text(encoding='utf-8')
        def observer(text):
            return text[text.index('class NativeFunctionObserver:'):text.index('class Recorder:')]
        self.assertEqual(observer(old), observer(new))

    def test_private_guard_removes_only_exact_initial_os_network_check(self):
        source = (REPO / 'python-core/desensitizer_core/mineru_adapter.py').read_bytes()
        original = next(node for node in ast.parse(source).body
                        if isinstance(node, ast.FunctionDef) and node.name == '_install_offline_guards')
        transformed = probe.private_guard_ast(source)
        self.assertEqual(ast.dump(transformed.body[0], include_attributes=True),
                         ast.dump(ast.FunctionDef(name=original.name, args=original.args,
                            body=original.body[1:], decorator_list=original.decorator_list,
                            returns=original.returns, type_comment=original.type_comment,
                            type_params=original.type_params,
                            lineno=original.lineno, col_offset=original.col_offset,
                            end_lineno=original.end_lineno, end_col_offset=original.end_col_offset),
                            include_attributes=True))
        with self.assertRaises(probe.BindingError):
            probe.private_guard_ast(source + b'\n')

    def test_private_tail_installs_original_audit_env_path_without_mutating_module(self):
        source = (REPO / 'python-core/desensitizer_core/mineru_adapter.py').read_bytes()
        hooks = []
        fake_sys = SimpleNamespace(path=['original'], addaudithook=hooks.append)
        fake_os = SimpleNamespace(environ={})
        sentinel = object()
        adapter = SimpleNamespace(sys=fake_sys, os=fake_os, Path=Path, RUNTIME=Path('fixed-runtime'),
            _require_network_denial=lambda: self.fail('OS denial must remain explicitly skipped'),
            _install_offline_guards=sentinel)
        original_globals = dict(adapter.__dict__)
        guard = probe.build_private_python_guard(adapter, source)
        self.assertEqual(adapter.__dict__, original_globals)
        self.assertIs(adapter._install_offline_guards, sentinel)
        blocked = guard()
        self.assertEqual(len(hooks), 1)
        for event in ('socket.connect', 'socket.connect_ex', 'socket.getaddrinfo', 'socket.sendto', 'urllib.Request'):
            with self.assertRaises(PermissionError):
                hooks[0](event, ('PRIVATE',))
        for event in ('socket.bind', 'subprocess.Popen', 'os.system', 'os.exec', 'os.spawn'):
            with self.assertRaises(PermissionError):
                hooks[0](event, ('PRIVATE',))
        self.assertEqual(blocked, ['socket.connect', 'socket.connect_ex', 'socket.getaddrinfo', 'socket.sendto', 'urllib.Request'])
        self.assertEqual(fake_sys.path, [str(Path('fixed-runtime') / 'packages'), 'original'])
        self.assertEqual(fake_os.environ['HF_HUB_OFFLINE'], '1')
        self.assertEqual(fake_os.environ['MINERU_DEVICE_MODE'], 'cpu')
        self.assertIs(adapter._install_offline_guards, sentinel)

    def test_source_and_nine_runtime_dll_bindings_match_without_loading_them(self):
        self.assertEqual(len(probe.DLL_BINDINGS), 9)
        self.assertEqual(set(probe.DLL_BINDINGS), {'c10.dll', 'libiomp5md.dll', 'libiompstubs5md.dll',
            'shm.dll', 'torch_cpu.dll', 'torch_global_deps.dll', 'torch_python.dll', 'torch.dll', 'uv.dll'})
        probe.validate_bindings(REPO)
        self.assertNotIn('torch', sys.modules)
        self.assertNotIn('transformers', sys.modules)

    def test_metadata_contains_no_pointer_path_or_error_message(self):
        recorder = probe.Recorder()
        recorder.advance('import-torch')
        recorder.record_attempt('c10.dll', 'LoadLibraryExW', False, 5)
        recorder.capture(PermissionError(13, 'PRIVATE PATH'))
        metadata = recorder.finish(2, 'failed')
        encoded = probe.encode_metadata(metadata)
        self.assertNotIn(b'PRIVATE', encoded)
        self.assertEqual(metadata['dllAttempts'], [{'dll': 'c10.dll', 'api': 'LoadLibraryExW',
                                                    'succeeded': False, 'winerror': 5}])
        self.assertEqual(set(metadata), {'schemaVersion', 'purpose', 'status', 'stage', 'error',
             'exitCode', 'elapsedMs', 'torchImported', 'initializationCompleted', 'productionReady',
             'dllAttempts', 'instrumentation', 'control'})
        self.assertLessEqual(len(encoded), 8192)

    def test_running_imported_snapshot_is_allowed_only_after_torch_success(self):
        recorder = probe.Recorder()
        recorder.torch_imported = True
        recorder.control.update(appContainer=False, inJob=True, isElevated=False, pythonNetworkGuardInstalled=True)
        recorder.advance('torch-imported')
        metadata = recorder.finish(2, 'running')
        self.assertEqual(json.loads(probe.encode_metadata(metadata)), metadata)
        for field, value in [('stage', 'import-torch'),
                             ('error', {'kind': 'OSError', 'errno': 13, 'winerror': 5})]:
            wrong = dict(metadata)
            wrong[field] = value
            with self.assertRaises(probe.MetadataError):
                probe.encode_metadata(wrong)
        for status in ('failed', 'wrapper-failed'):
            wrong = dict(metadata)
            wrong['status'] = status
            with self.assertRaises(probe.MetadataError):
                probe.encode_metadata(wrong)

    def test_completed_requires_imported_true_correct_stage_and_no_error(self):
        recorder = probe.Recorder()
        recorder.torch_imported = True
        recorder.control.update(appContainer=False, inJob=True, isElevated=False, pythonNetworkGuardInstalled=True)
        recorder.advance('torch-imported')
        metadata = recorder.finish(0, 'completed')
        self.assertEqual(json.loads(probe.encode_metadata(metadata)), metadata)
        for field, value in [('torchImported', False), ('stage', 'import-torch'),
                             ('error', {'kind': 'OSError', 'errno': 13, 'winerror': 5})]:
            wrong = dict(metadata)
            wrong[field] = value
            with self.assertRaises(probe.MetadataError):
                probe.encode_metadata(wrong)

    def test_control_metadata_is_exact_and_never_claims_appcontainer_or_os_denial(self):
        metadata = probe.Recorder().finish(2, 'running')
        self.assertIsNone(metadata['control']['appContainer'])
        self.assertIsNone(metadata['control']['inJob'])
        for key, value in [('appContainerGuardExecuted', True), ('osNetworkIsolationVerified', True),
                           ('nativeParentIntegrityVerified', True), ('mode', 'PRIVATE'),
                           ('guardSkippedReason', 'PRIVATE'), ('comparison', 'single-variable'),
                           ('pythonNetworkGuardInstalled', 1), ('appContainer', 1),
                           ('runtimeVerifierExecuted', True), ('osNetworkPrecheckExecuted', True),
                           ('originalOfflineGuardFullyExecuted', True), ('osPathIsolationVerified', True),
                           ('isElevated', 1)]:
            wrong = dict(metadata)
            wrong['control'] = dict(metadata['control'])
            wrong['control'][key] = value
            with self.assertRaises(probe.MetadataError):
                probe.encode_metadata(wrong)

    def test_import_success_requires_observed_normal_non_elevated_job_and_python_audit(self):
        recorder = probe.Recorder()
        recorder.control.update(appContainer=False, inJob=True, isElevated=False, pythonNetworkGuardInstalled=True)
        recorder.torch_imported = True
        recorder.advance('torch-imported')
        metadata = recorder.finish(0, 'completed')
        for key, value in [('appContainer', None), ('appContainer', True), ('inJob', None), ('inJob', False),
                           ('isElevated', None), ('isElevated', True), ('pythonNetworkGuardInstalled', False)]:
            wrong = dict(metadata)
            wrong['control'] = dict(metadata['control'])
            wrong['control'][key] = value
            with self.assertRaises(probe.MetadataError):
                probe.encode_metadata(wrong)

    def test_metadata_rejects_unknown_dll_api_dynamic_strings_or_excess_attempts(self):
        for field, value in [('dll', 'PRIVATE.dll'), ('api', 'PRIVATE'), ('succeeded', 1), ('winerror', True)]:
            recorder = probe.Recorder()
            recorder.record_attempt('c10.dll', 'LoadLibraryW', False, 126)
            metadata = recorder.finish(2, 'running')
            metadata['dllAttempts'][0][field] = value
            with self.assertRaises(probe.MetadataError):
                probe.encode_metadata(metadata)
        recorder = probe.Recorder()
        metadata = recorder.finish(2, 'running')
        for field, value in [('extra', 'PRIVATE'), ('instrumentation', 'PRIVATE'),
                             ('initializationCompleted', True), ('productionReady', True)]:
            wrong = dict(metadata)
            wrong[field] = value
            with self.assertRaises(probe.MetadataError):
                probe.encode_metadata(wrong)
        recorder.record_attempt('c10.dll', 'LoadLibraryW', False, 126)
        metadata = recorder.finish(2, 'running')
        metadata['dllAttempts'] *= 19
        with self.assertRaises(probe.MetadataError):
            probe.encode_metadata(metadata)

    def test_unknown_exception_properties_are_never_read(self):
        class Private(Exception):
            @property
            def errno(self):
                raise AssertionError('PRIVATE GETTER')
        self.assertEqual(probe.error_metadata(Private('PRIVATE')), {'kind': 'OtherError', 'errno': None, 'winerror': None})

    def test_running_sink_failure_does_not_change_import_or_dll_result(self):
        attempts = []
        def sink(metadata):
            attempts.append(metadata)
            raise PermissionError(13, 'PRIVATE SINK')
        recorder = probe.Recorder(sink=sink)
        recorder.advance('import-torch')
        recorder.record_attempt('c10.dll', 'LoadLibraryW', True, 0)
        self.assertEqual(recorder.stage, 'import-torch')
        self.assertIsNone(recorder.error)
        self.assertEqual(len(recorder.dll_attempts), 1)
        self.assertEqual(len(attempts), 1)

    def test_fixed_atomic_snapshots_and_failed_replace_preserves_previous(self):
        with tempfile.TemporaryDirectory(prefix='wb08-dll-metadata-') as directory:
            root = Path(directory)
            recorder = probe.Recorder()
            previous = recorder.finish(2, 'running')
            probe.write_metadata(root, previous)
            recorder.advance('import-torch')
            updated = recorder.finish(2, 'running')
            with patch.object(probe.os, 'replace', side_effect=PermissionError(13, 'PRIVATE')):
                with self.assertRaises(PermissionError):
                    probe.write_metadata(root, updated)
            self.assertEqual(json.loads((root / 'WB08-torch-token-control.json').read_bytes()), previous)
            self.assertEqual(json.loads((root / 'WB08-torch-token-control.next').read_bytes()), updated)
            with self.assertRaises(FileExistsError):
                probe.write_metadata(root, updated)

    def test_destination_reparse_directory_and_oversize_are_rejected(self):
        recorder = probe.Recorder()
        for kind in ('directory', 'oversize', 'reparse'):
            with tempfile.TemporaryDirectory(prefix='wb08-dll-metadata-') as directory:
                root = Path(directory)
                target = root / 'WB08-torch-token-control.json'
                if kind == 'directory':
                    target.mkdir()
                elif kind == 'oversize':
                    target.write_bytes(b'X' * 8193)
                if kind == 'reparse':
                    node = SimpleNamespace(st_mode=0o100600, st_file_attributes=0x400, st_size=3)
                    with patch.object(probe.Path, 'lstat', return_value=node):
                        with self.assertRaises(probe.MetadataError):
                            probe.write_metadata(root, recorder.finish(2, 'running'))
                else:
                    with self.assertRaises(probe.MetadataError):
                        probe.write_metadata(root, recorder.finish(2, 'running'))
                self.assertFalse((root / 'WB08-torch-token-control.next').exists())


if __name__ == '__main__':
    unittest.main(verbosity=2)

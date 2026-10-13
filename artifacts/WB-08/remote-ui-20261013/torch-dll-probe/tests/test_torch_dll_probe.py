"""No native profile, Torch import, model, or document is used by these tests."""
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

PROBE = Path(__file__).absolute().parents[1] / 'torch-dll-probe.py'
REPO = Path(__file__).absolute().parents[5]
spec = importlib.util.spec_from_file_location('_wb08_torch_probe_tests', PROBE)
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

    def test_only_original_runtime_guards_then_torch_import_are_called(self):
        calls = []
        adapter = SimpleNamespace(is_confined_job=lambda: (calls.append('isolation-check'), True)[1],
                                  _verify_runtime=lambda: calls.append('verify-runtime'),
                                  _install_offline_guards=lambda: calls.append('offline-guards'))
        importer = lambda name: calls.append(name)
        recorder = probe.Recorder()
        probe.torch_only(adapter, importer, recorder)
        self.assertEqual(calls, ['isolation-check', 'verify-runtime', 'offline-guards', 'torch'])
        metadata = recorder.finish(0, 'completed')
        self.assertTrue(metadata['torchImported'])
        self.assertFalse(metadata['initializationCompleted'])
        self.assertFalse(metadata['productionReady'])
        self.assertEqual(metadata['stage'], 'torch-imported')

    def test_original_isolation_gate_stops_before_runtime_or_import(self):
        class OriginalMineruError(Exception):
            pass
        calls = []
        adapter = SimpleNamespace(is_confined_job=lambda: False, MineruError=OriginalMineruError,
                                  _verify_runtime=lambda: calls.append('verify-runtime'),
                                  _install_offline_guards=lambda: calls.append('offline-guards'))
        with self.assertRaises(OriginalMineruError) as raised:
            probe.torch_only(adapter, lambda name: calls.append(name), probe.Recorder())
        self.assertEqual(raised.exception.args, ('ISOLATION_REQUIRED',))
        self.assertEqual(calls, [])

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
             'dllAttempts', 'instrumentation'})
        self.assertLessEqual(len(encoded), 8192)

    def test_running_imported_snapshot_is_allowed_only_after_torch_success(self):
        recorder = probe.Recorder()
        recorder.torch_imported = True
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
        recorder.advance('torch-imported')
        metadata = recorder.finish(0, 'completed')
        self.assertEqual(json.loads(probe.encode_metadata(metadata)), metadata)
        for field, value in [('torchImported', False), ('stage', 'import-torch'),
                             ('error', {'kind': 'OSError', 'errno': 13, 'winerror': 5})]:
            wrong = dict(metadata)
            wrong[field] = value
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
            self.assertEqual(json.loads((root / 'WB08-torch-dll.json').read_bytes()), previous)
            self.assertEqual(json.loads((root / 'WB08-torch-dll.next').read_bytes()), updated)
            with self.assertRaises(FileExistsError):
                probe.write_metadata(root, updated)

    def test_destination_reparse_directory_and_oversize_are_rejected(self):
        recorder = probe.Recorder()
        for kind in ('directory', 'oversize', 'reparse'):
            with tempfile.TemporaryDirectory(prefix='wb08-dll-metadata-') as directory:
                root = Path(directory)
                target = root / 'WB08-torch-dll.json'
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
                self.assertFalse((root / 'WB08-torch-dll.next').exists())


if __name__ == '__main__':
    unittest.main(verbosity=2)

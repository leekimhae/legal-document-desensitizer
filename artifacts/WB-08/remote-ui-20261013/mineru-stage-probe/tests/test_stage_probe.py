"""Metadata-only probe checks: never initialize a model or native profile."""
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import subprocess
import tempfile
import unittest
from unittest.mock import patch

PROBE = Path(__file__).absolute().parents[1] / 'mineru-stage-probe.py'
REPO = Path(__file__).absolute().parents[5]
spec = importlib.util.spec_from_file_location('_wb08_probe_tests', PROBE)
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)


class ProbeMetadataTests(unittest.TestCase):
    def test_import_does_not_load_target_or_alter_search_path(self):
        before = list(sys.path)
        name = '_wb08_probe_import_only'
        loaded = importlib.util.module_from_spec(importlib.util.spec_from_file_location(name, PROBE))
        loaded.__spec__.loader.exec_module(loaded)
        self.assertEqual(sys.path, before)
        self.assertNotIn('desensitizer_core.mineru_adapter', sys.modules)
        self.assertNotIn('torch', sys.modules)

    def test_original_worker_definition_load_adds_only_its_original_core_root(self):
        worker_path = str(REPO / 'python-core/desensitizer_core/mineru_worker.py')
        core_root = str(REPO / 'python-core')
        script = (
            'import runpy,sys,json; '
            'before=list(sys.path); '
            'worker=runpy.run_path(sys.argv[1],run_name="_wb08_original_mineru_worker_definition_check"); '
            'print(json.dumps({"onlyCoreAdded":sys.path==[sys.argv[2]]+before,'
            '"mainDefined":callable(worker.get("main")),'
            '"adapterLoaded":"desensitizer_core.mineru_adapter" in sys.modules,'
            '"torchLoaded":"torch" in sys.modules}))'
        )
        result = subprocess.run([sys.executable, '-I', '-B', '-c', script, worker_path, core_root],
                                capture_output=True, check=False, timeout=10)
        self.assertEqual(result.returncode, 0)
        self.assertEqual(result.stderr, b'')
        self.assertEqual(json.loads(result.stdout), {'onlyCoreAdded': True, 'mainDefined': True,
                                                     'adapterLoaded': False, 'torchLoaded': False})

    def test_current_source_bytes_match_all_three_fixed_bindings(self):
        with tempfile.TemporaryDirectory(prefix='wb08-probe-bindings-') as directory:
            root = Path(directory)
            for relative, expected in probe.BINDINGS.items():
                source = REPO / relative
                data = source.read_bytes()
                self.assertEqual(hashlib.sha256(data).hexdigest(), expected)
                destination = root / relative
                destination.parent.mkdir(parents=True, exist_ok=True)
                destination.write_bytes(data)
            probe._validate_bindings(root)
            worker = root / 'python-core/desensitizer_core/mineru_worker.py'
            worker.write_bytes(worker.read_bytes() + b'\n')
            with self.assertRaises(probe.BindingError):
                probe._validate_bindings(root)

    def test_stage_map_is_fixed_to_reviewed_lines(self):
        expected = {171: 'import-torch', 172: 'import-transformers', 173: 'metadata',
                    174: 'transformer-symbols', 175: 'mineru-client-import',
                    176: 'versions', 179: 'versions', 181: 'processor',
                    182: 'model', 184: 'model', 185: 'cpu-check', 186: 'cpu-check',
                    187: 'eval', 189: 'client', 190: 'client',
                    191: 'identity-check', 192: 'identity-check', 193: 'client-ready'}
        for line, stage in expected.items():
            self.assertEqual(probe.CLIENT_LINES[line], stage)
        self.assertNotIn(180, probe.CLIENT_LINES)
        self.assertEqual(probe.INITIALIZE_LINES[213], 'network-policy-check')
        self.assertEqual(probe.INITIALIZE_LINES[215], 'network-policy-rejected')
        self.assertEqual(probe.INITIALIZE_LINES[216], 'ready')

    def test_first_propagated_error_survives_fold_without_private_text(self):
        filename = str(Path('fixed-adapter.py').absolute())
        source = '\n' * 169 + (
            'def _load_client():\n'
            '    pass\n'  # import-torch line 171
            '    pass\n'  # import-transformers line 172
            '    pass\n'
            '    pass\n'
            '    pass\n'
            '    pass\n'
            '    pass\n'
            '    pass\n'
            '    pass\n'
            '    pass\n'
            '    raise PermissionError(13, "PRIVATE MESSAGE /case-secret")\n'
            + '\n' * 14 +
            'def initialize():\n'
            '    try:\n'
            '        _load_client()\n'
            '    except BaseException:\n'
            '        raise RuntimeError("PRIVATE FOLDED MESSAGE") from None\n'
        )
        namespace = {}
        exec(compile(source, filename, 'exec'), namespace)
        recorder = probe.StageRecorder(filename)
        previous = sys.gettrace()
        try:
            sys.settrace(recorder.trace)
            with self.assertRaises(RuntimeError):
                namespace['initialize']()
        finally:
            sys.settrace(previous)
        metadata = recorder.finish(2, 'failed')
        self.assertEqual(metadata['stage'], 'processor')
        self.assertEqual(metadata['error'], {'kind': 'PermissionError', 'errno': 13, 'winerror': None})
        encoded = probe._encode_metadata(metadata)
        self.assertNotIn(b'PRIVATE', encoded)
        self.assertNotIn(b'case-secret', encoded)
        self.assertNotIn(filename.encode(), encoded)
        self.assertIn('import-torch', metadata['completedStages'])
        self.assertNotIn('processor', metadata['completedStages'])

    def test_exact_filename_and_function_filter(self):
        recorder = probe.StageRecorder(str(Path('reviewed.py').absolute()))
        for filename, function in [('other.py', '_load_client'), ('reviewed.py', 'unreviewed')]:
            code = '\n' * 169 + 'def ' + function + '():\n    raise ValueError("SECRET")\n'
            namespace = {}
            exec(compile(code, str(Path(filename).absolute()), 'exec'), namespace)
            previous = sys.gettrace()
            try:
                sys.settrace(recorder.trace)
                with self.assertRaises(ValueError):
                    namespace[function]()
            finally:
                sys.settrace(previous)
        self.assertIsNone(recorder.error)
        self.assertEqual(recorder.stage, 'preflight')

    def test_unknown_exception_type_and_properties_are_never_read(self):
        class PrivateError(Exception):
            @property
            def errno(self):
                raise AssertionError('private getter must not run')
            @property
            def winerror(self):
                raise AssertionError('private getter must not run')
        self.assertEqual(probe._error_metadata(PrivateError('SECRET')),
                         {'kind': 'OtherError', 'errno': None, 'winerror': None})
        class DerivedPermission(PermissionError):
            pass
        self.assertEqual(probe._error_metadata(DerivedPermission(13, 'SECRET'))['kind'], 'OtherError')

    def test_error_numbers_are_plain_bounded_integers(self):
        self.assertEqual(probe._safe_integer(True), None)
        self.assertEqual(probe._safe_integer(2**32), None)
        self.assertEqual(probe._safe_integer(-2**31 - 1), None)
        self.assertEqual(probe._safe_integer(13), 13)
        self.assertEqual(probe._error_metadata(ModuleNotFoundError('SECRET'))['kind'], 'ModuleNotFoundError')

    def test_metadata_schema_is_exact_and_output_is_bounded(self):
        recorder = probe.StageRecorder(str(Path('reviewed.py').absolute()))
        metadata = recorder.finish(0, 'completed')
        self.assertEqual(set(metadata), {'schemaVersion', 'purpose', 'stage', 'completedStages',
                                         'error', 'status', 'exitCode', 'elapsedMs', 'productionReady'})
        encoded = probe._encode_metadata(metadata)
        self.assertLessEqual(len(encoded), 8192)
        self.assertEqual(json.loads(encoded), metadata)
        self.assertFalse(metadata['productionReady'])
        for field, value in [('privatePath', 'SECRET'), ('stage', 'SECRET'), ('status', 'SECRET'),
                             ('productionReady', True), ('elapsedMs', -1), ('exitCode', True)]:
            altered = dict(metadata)
            altered[field] = value
            with self.assertRaises(probe.MetadataError):
                probe._encode_metadata(altered)

    def test_running_snapshots_persist_transitions_and_first_error(self):
        snapshots = []
        recorder = probe.StageRecorder(str(Path('reviewed.py').absolute()), sink=snapshots.append)
        recorder.advance('runtime-integrity')
        recorder.advance('import-torch')
        recorder.capture(PermissionError(13, 'PRIVATE'))
        recorder.advance('model')
        self.assertEqual([snapshot['stage'] for snapshot in snapshots],
                         ['preflight', 'runtime-integrity', 'import-torch', 'import-torch'])
        self.assertTrue(all(snapshot['status'] == 'running' for snapshot in snapshots))
        self.assertTrue(all(snapshot['exitCode'] == 2 for snapshot in snapshots))
        self.assertEqual(snapshots[-1]['error']['kind'], 'PermissionError')
        for snapshot in snapshots:
            probe._encode_metadata(snapshot)

    def test_sink_failure_does_not_change_model_exception_or_stop_trace(self):
        calls = []
        def failing_sink(value):
            calls.append(value)
            raise PermissionError(13, 'PRIVATE DIAGNOSTIC ERROR')
        recorder = probe.StageRecorder(str(Path('reviewed.py').absolute()), sink=failing_sink)
        recorder.advance('import-torch')
        recorder.capture(MemoryError('PRIVATE MODEL ERROR'))
        self.assertEqual(len(calls), 1)
        self.assertEqual(recorder.stage, 'import-torch')
        self.assertEqual(recorder.error['kind'], 'MemoryError')

    def test_client_ready_does_not_hide_network_policy_rejection(self):
        filename = str(Path('fixed-adapter.py').absolute())
        lines = [''] * 217
        lines[169] = 'def _load_client():'
        for line in range(171, 193):
            lines[line - 1] = '    pass'
        lines[192] = '    return "client"'
        lines[195] = 'def initialize(reject):'
        for line in range(197, 212):
            lines[line - 1] = '    pass'
        lines[211] = '    _load_client()'
        lines[212] = '    if reject:'
        lines[213] = '        pass'
        lines[214] = '        raise RuntimeError("PRIVATE NETWORK POLICY")'
        lines[215] = '    return None'
        namespace = {}
        exec(compile('\n'.join(lines), filename, 'exec'), namespace)
        for rejected in (True, False):
            snapshots = []
            recorder = probe.StageRecorder(filename, sink=snapshots.append)
            previous = sys.gettrace()
            try:
                sys.settrace(recorder.trace)
                if rejected:
                    with self.assertRaises(RuntimeError):
                        namespace['initialize'](True)
                else:
                    namespace['initialize'](False)
            finally:
                sys.settrace(previous)
            self.assertIn('client-ready', recorder.completed)
            self.assertEqual(recorder.stage, 'network-policy-rejected' if rejected else 'ready')
            self.assertIn('network-policy-check', [item['stage'] for item in snapshots])
            if rejected:
                self.assertNotIn('ready', [item['stage'] for item in snapshots])

    def test_destination_reparse_attribute_is_rejected_without_following(self):
        from types import SimpleNamespace
        metadata = probe.StageRecorder(str(Path('reviewed.py').absolute())).finish(2, 'running')
        with tempfile.TemporaryDirectory(prefix='wb08-probe-metadata-') as directory:
            root = Path(directory)
            fake_node = SimpleNamespace(st_mode=0o100600, st_file_attributes=0x400, st_size=3)
            with patch.object(probe.Path, 'lstat', return_value=fake_node):
                with self.assertRaises(probe.MetadataError):
                    probe._write_metadata(root, metadata)
            self.assertEqual(list(root.iterdir()), [])

    def test_write_atomically_updates_only_fixed_file(self):
        recorder = probe.StageRecorder(str(Path('reviewed.py').absolute()))
        metadata = recorder.finish(2, 'wrapper-failed')
        with tempfile.TemporaryDirectory(prefix='wb08-probe-metadata-') as directory:
            root = Path(directory)
            probe._write_metadata(root, metadata)
            files = list(root.iterdir())
            self.assertEqual([item.name for item in files], ['WB08-mineru-stage.json'])
            self.assertEqual(json.loads(files[0].read_bytes()), metadata)
            recorder.advance('import-torch')
            updated = recorder.finish(2, 'running')
            probe._write_metadata(root, updated)
            self.assertEqual([item.name for item in root.iterdir()], ['WB08-mineru-stage.json'])
            self.assertEqual(json.loads(files[0].read_bytes()), updated)

    def test_existing_staging_file_blocks_overwrite(self):
        metadata = probe.StageRecorder(str(Path('reviewed.py').absolute())).finish(2, 'running')
        with tempfile.TemporaryDirectory(prefix='wb08-probe-metadata-') as directory:
            root = Path(directory)
            staging = root / 'WB08-mineru-stage.next'
            staging.write_bytes(b'PRIVATE EXISTING')
            with self.assertRaises(FileExistsError):
                probe._write_metadata(root, metadata)
            self.assertEqual(staging.read_bytes(), b'PRIVATE EXISTING')
            self.assertFalse((root / 'WB08-mineru-stage.json').exists())

    def test_destination_directory_or_oversize_is_rejected(self):
        metadata = probe.StageRecorder(str(Path('reviewed.py').absolute())).finish(2, 'running')
        for kind in ('directory', 'oversize'):
            with tempfile.TemporaryDirectory(prefix='wb08-probe-metadata-') as directory:
                root = Path(directory)
                destination = root / 'WB08-mineru-stage.json'
                if kind == 'directory':
                    destination.mkdir()
                else:
                    destination.write_bytes(b'X' * 8193)
                with self.assertRaises(probe.MetadataError):
                    probe._write_metadata(root, metadata)
                self.assertFalse((root / 'WB08-mineru-stage.next').exists())

    def test_failed_replace_preserves_previous_snapshot_and_staging_evidence(self):
        recorder = probe.StageRecorder(str(Path('reviewed.py').absolute()))
        previous = recorder.finish(2, 'running')
        with tempfile.TemporaryDirectory(prefix='wb08-probe-metadata-') as directory:
            root = Path(directory)
            probe._write_metadata(root, previous)
            recorder.advance('import-torch')
            updated = recorder.finish(2, 'running')
            with patch.object(probe.os, 'replace', side_effect=PermissionError(13, 'PRIVATE')):
                with self.assertRaises(PermissionError):
                    probe._write_metadata(root, updated)
            self.assertEqual(json.loads((root / 'WB08-mineru-stage.json').read_bytes()), previous)
            self.assertEqual(json.loads((root / 'WB08-mineru-stage.next').read_bytes()), updated)


if __name__ == '__main__':
    unittest.main(verbosity=2)

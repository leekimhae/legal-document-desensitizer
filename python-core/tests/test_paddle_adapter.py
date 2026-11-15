"""CPU/offline Paddle initialization and locked-runtime boundaries, without OCR."""
import hashlib
import importlib
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import types
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
REVISION = 'a' * 64


def fixture(root):
    models, files = [], []
    for kind, name in [('det', 'PP-OCRv6_small_det'), ('rec', 'PP-OCRv6_small_rec'),
                       ('cls', 'PP-LCNet_x1_0_textline_ori')]:
        directory = 'models/' + name
        records = []
        for filename in ('inference.json', 'inference.yml', 'inference.pdiparams'):
            path = root / directory / filename
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b'{}')
            record = {'path': directory + '/' + filename, 'bytes': 2,
                      'sha256': hashlib.sha256(b'{}').hexdigest()}
            files.append(record)
            records.append(record)
        models.append({'kind': kind, 'name': name, 'directory': directory, 'files': records})
    return {'schemaVersion': 1, 'python': '3.10.11', 'paddlepaddle': '3.3.1', 'paddlex': '3.7.2',
            'paddleocr': '3.7.0', 'modelRevision': REVISION, 'models': models, 'files': files}


class PaddleAdapterTests(unittest.TestCase):
    def module(self):
        self.assertTrue((REPO / 'python-core/desensitizer_core/paddle_adapter.py').is_file(),
                        'isolated Paddle adapter has not been implemented')
        return importlib.import_module('desensitizer_core.paddle_adapter')

    def test_unconfined_process_cannot_read_runtime(self):
        a = self.module()
        with patch.object(a, 'is_confined_job', return_value=False), \
                patch.object(a, '_verify_runtime', side_effect=AssertionError('runtime read')):
            with self.assertRaises(a.PaddleError) as error:
                a.initialize(lambda *_: None)
        self.assertEqual(error.exception.code, 'ISOLATION_REQUIRED')

    def test_complete_runtime_tree_rejects_changed_missing_or_extra_files(self):
        a = self.module()
        for mutation in ('changed', 'missing', 'extra'):
            with self.subTest(mutation=mutation), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                lock = fixture(root)
                a._validate_lock(lock)
                a._verify_tree(root, lock['files'])
                target = root / lock['files'][0]['path']
                if mutation == 'changed':
                    target.write_bytes(b'[]')
                elif mutation == 'missing':
                    target.unlink()
                else:
                    (root / 'downloaded-model.json').write_bytes(b'{}')
                with self.assertRaises(a.PaddleError) as error:
                    a._verify_tree(root, lock['files'])
                self.assertEqual(error.exception.code, 'RUNTIME_INTEGRITY')

    def test_lock_rejects_unsafe_paths_and_model_records_outside_locked_tree(self):
        a = self.module()
        for mutation in ('traversal', 'duplicate', 'wrong-model', 'unlocked-model', 'gpu-version'):
            with self.subTest(mutation=mutation), tempfile.TemporaryDirectory() as directory:
                lock = fixture(Path(directory))
                if mutation == 'traversal':
                    lock['files'][0]['path'] = '../model'
                elif mutation == 'duplicate':
                    lock['files'].append(dict(lock['files'][0]))
                elif mutation == 'wrong-model':
                    lock['models'][0]['directory'] = 'models/other'
                elif mutation == 'unlocked-model':
                    lock['models'][0]['files'] = []
                else:
                    lock['paddlepaddle'] = '3.3.1+gpu'
                with self.assertRaises(a.PaddleError):
                    a._validate_lock(lock)

    def test_reviewed_paddlex_runtime_is_accepted_and_other_versions_are_rejected(self):
        a = self.module()
        with tempfile.TemporaryDirectory() as directory:
            lock = fixture(Path(directory))
            self.assertIs(a._validate_lock(lock), lock)
            lock['paddlex'] = '3.7.1'
            with self.assertRaises(a.PaddleError):
                a._validate_lock(lock)

    def test_hardlinked_runtime_file_is_rejected_before_any_dependency_import(self):
        a = self.module()
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            lock = fixture(root)
            path = root / lock['files'][0]['path']
            original = Path.lstat
            # Sandbox tokens cannot create hard links. Substitute only the OS
            # link count; the verifier, directory walk and real files still run.
            def lstat(item):
                info = original(item)
                return types.SimpleNamespace(st_mode=info.st_mode, st_nlink=2,
                    st_file_attributes=0) if item == path else info
            with patch.object(Path, 'lstat', lstat), self.assertRaises(a.PaddleError):
                a._verify_tree(root, lock['files'])

    def test_incomplete_model_recipe_cannot_delegate_to_upstream_auto_download(self):
        a = self.module()
        with tempfile.TemporaryDirectory() as directory:
            lock = fixture(Path(directory))
            absent = 'models/PP-OCRv6_small_det/inference.yml'
            lock['files'] = [row for row in lock['files'] if row['path'] != absent]
            lock['models'][0]['files'] = [row for row in lock['models'][0]['files'] if row['path'] != absent]
            with self.assertRaises(a.PaddleError):
                a._validate_lock(lock)

    def test_offline_guards_set_local_cache_before_imports_and_record_outbound_attempts(self):
        a = self.module()
        with patch.object(a, '_require_network_denial'), patch.object(sys, 'addaudithook') as hook, \
                patch.dict(os.environ, {}, clear=True):
            attempts = a._install_offline_guards()
            self.assertEqual(os.environ['PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK'], 'True')
            self.assertEqual(os.environ['PADDLE_PDX_CACHE_HOME'], str(Path.cwd() / 'paddlex-cache'))
            self.assertEqual(os.environ['CUDA_VISIBLE_DEVICES'], '')
            audit = hook.call_args.args[0]
            with self.assertRaises(PermissionError):
                audit('socket.connect', ())
            with self.assertRaises(PermissionError):
                audit('subprocess.Popen', ())
            self.assertEqual(attempts, ['socket.connect'])

    def test_network_probe_accepts_only_denial_or_explicit_unreachability_in_confined_job(self):
        a = self.module()
        for code, outcome in [(10013, 'access-denied'), (10050, 'offline-unreachable'),
                              (10051, 'offline-unreachable'), (10065, 'offline-unreachable'),
                              (10060, 'unrecognized-error'), (10061, 'unrecognized-error'),
                              (10064, 'unrecognized-error'), (12345, 'unrecognized-error')]:
            for field in ('errno', 'winerror'):
                error = OSError(code if field == 'errno' else 101, 'PRIVATE error path')
                if field == 'winerror':
                    error.winerror = code
                connection = unittest.mock.MagicMock()
                connection.__enter__.return_value = connection
                connection.connect.side_effect = error
                diagnostic = io.StringIO()
                with self.subTest(code=code, field=field), \
                        patch.object(a, 'is_confined_job', return_value=True), \
                        patch.object(a.socket, 'socket', return_value=connection), \
                        patch.object(sys, 'stderr', diagnostic):
                    if outcome in {'access-denied', 'offline-unreachable'}:
                        a._require_network_denial()
                    else:
                        with self.assertRaises(a.PaddleError) as caught:
                            a._require_network_denial()
                        self.assertEqual(caught.exception.code, 'ISOLATION_REQUIRED')
                    self.assertTrue(diagnostic.getvalue(), 'network probe must retain numeric diagnostic')
                    self.assertEqual(json.loads(diagnostic.getvalue()), {
                        'event': 'paddle-network-probe', 'attempt': 'tcp-connect', 'outcome': outcome,
                        'errno': error.errno, 'winerror': getattr(error, 'winerror', None)})
                    self.assertNotIn('PRIVATE', diagnostic.getvalue())
                    connection.connect.assert_called_once_with(('1.1.1.1', 443))

    def test_network_probe_rejects_success_timeout_and_conflicting_winerror(self):
        a = self.module()
        conflicting = OSError(10013, 'PRIVATE')
        conflicting.winerror = 10061
        for error, outcome in [(None, 'connected'), (TimeoutError('PRIVATE'), 'unrecognized-error'),
                               (conflicting, 'unrecognized-error')]:
            connection = unittest.mock.MagicMock()
            connection.__enter__.return_value = connection
            connection.connect.side_effect = error
            diagnostic = io.StringIO()
            with self.subTest(error=type(error).__name__), \
                    patch.object(a, 'is_confined_job', return_value=True), \
                    patch.object(a.socket, 'socket', return_value=connection), \
                    patch.object(sys, 'stderr', diagnostic):
                with self.assertRaises(a.PaddleError) as caught:
                    a._require_network_denial()
                self.assertEqual(caught.exception.code, 'ISOLATION_REQUIRED')
                self.assertTrue(diagnostic.getvalue(), 'network probe must retain numeric diagnostic')
                self.assertEqual(json.loads(diagnostic.getvalue())['outcome'], outcome)

    def test_network_probe_does_not_replace_os_confinement_with_an_unreachable_route(self):
        a = self.module()
        diagnostic = io.StringIO()
        with patch.object(a, 'is_confined_job', return_value=False), \
                patch.object(a.socket, 'socket') as connect, patch.object(sys, 'stderr', diagnostic):
            with self.assertRaises(a.PaddleError) as caught:
                a._require_network_denial()
        self.assertEqual(caught.exception.code, 'ISOLATION_REQUIRED')
        connect.assert_not_called()
        self.assertEqual(json.loads(diagnostic.getvalue()), {
            'event': 'paddle-network-probe', 'attempt': 'precondition',
            'outcome': 'isolation-unverified', 'errno': None, 'winerror': None})

    def test_network_probe_socket_creation_denial_is_diagnosed_but_other_setup_errors_fail_closed(self):
        a = self.module()
        for code, accepted in [(10013, True), (10051, False), (12345, False)]:
            diagnostic = io.StringIO()
            with self.subTest(code=code), patch.object(a, 'is_confined_job', return_value=True), \
                    patch.object(a.socket, 'socket', side_effect=OSError(code, 'PRIVATE')), \
                    patch.object(sys, 'stderr', diagnostic):
                if accepted:
                    a._require_network_denial()
                else:
                    with self.assertRaises(a.PaddleError):
                        a._require_network_denial()
                self.assertTrue(diagnostic.getvalue(), 'network probe must retain numeric diagnostic')
                self.assertEqual(json.loads(diagnostic.getvalue()), {
                    'event': 'paddle-network-probe', 'attempt': 'socket-create',
                    'outcome': 'access-denied' if accepted else 'unrecognized-error',
                    'errno': code, 'winerror': None})

    def test_network_probe_setup_or_close_denial_cannot_masquerade_as_connect_denial(self):
        a = self.module()
        for stage in ('socket-configure', 'socket-close'):
            connection = unittest.mock.MagicMock()
            connection.__enter__.return_value = connection
            target = connection.settimeout if stage == 'socket-configure' else connection.__exit__
            target.side_effect = OSError(10013, 'PRIVATE')
            diagnostic = io.StringIO()
            with self.subTest(stage=stage), patch.object(a, 'is_confined_job', return_value=True), \
                    patch.object(a.socket, 'socket', return_value=connection), \
                    patch.object(sys, 'stderr', diagnostic):
                with self.assertRaises(a.PaddleError):
                    a._require_network_denial()
                self.assertTrue(diagnostic.getvalue(), 'network probe must retain numeric diagnostic')
                self.assertEqual(json.loads(diagnostic.getvalue()), {
                    'event': 'paddle-network-probe', 'attempt': stage,
                    'outcome': 'unrecognized-error', 'errno': 10013, 'winerror': None})

    def test_confinement_requires_actual_appcontainer_job_and_empty_token_capabilities(self):
        import ctypes
        from ctypes import wintypes
        a = self.module()
        for condition in ('empty', 'capability', 'not-container', 'not-in-job',
                          'query-failed', 'read-failed', 'short', 'oversized'):
            kernel, security = unittest.mock.MagicMock(), unittest.mock.MagicMock()
            def in_job(_process, _job, result):
                result._obj.value = condition != 'not-in-job'
                return True
            def token_information(_token, kind, buffer, length, needed):
                if kind == 29:
                    buffer._obj.value = condition != 'not-container'
                    needed._obj.value = ctypes.sizeof(wintypes.DWORD)
                    return True
                self.assertEqual(kind, 30)
                if buffer is None:
                    needed._obj.value = 0 if condition == 'query-failed' else 8
                    return False
                if condition == 'read-failed':
                    return False
                wintypes.DWORD.from_buffer(buffer).value = int(condition == 'capability')
                needed._obj.value = 1 if condition == 'short' else length + 1 if condition == 'oversized' else length
                return True
            kernel.IsProcessInJob.side_effect = in_job
            security.GetTokenInformation.side_effect = token_information
            with self.subTest(condition=condition), patch.object(sys, 'platform', 'win32'), \
                    patch.object(ctypes, 'WinDLL', side_effect=[kernel, security], create=True):
                self.assertEqual(a.is_confined_job(), condition == 'empty')
            if condition == 'not-in-job':
                kernel.CloseHandle.assert_not_called()
            else:
                kernel.CloseHandle.assert_called_once()

    def test_model_paths_reject_non_ascii_root_and_missing_files_before_loading(self):
        a = self.module()
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            lock = fixture(root)
            with patch.object(a, 'RUNTIME', root):
                paths = a._model_directories(lock)
                self.assertEqual(paths['det'], str(root / 'models/PP-OCRv6_small_det'))
                (root / lock['files'][0]['path']).unlink()
                with self.assertRaises(a.PaddleError):
                    a._model_directories(lock)
            with patch.object(a, 'RUNTIME', root / '\u6a21\u578b'):
                with self.assertRaises(a.PaddleError):
                    a._model_directories(lock)

    def test_runtime_accepts_embedded_pth_paths_and_rejects_added_import_roots(self):
        a = self.module()
        pth = (REPO / '.runtime/paddleocr-cpu/python/python310._pth').read_text('utf-8')
        entries = [line.strip() for line in pth.splitlines()
                   if line.strip() and not line.lstrip().startswith(('#', 'import '))]
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            runtime = root / '.runtime/paddleocr-cpu'
            lock = fixture(runtime)
            locked = root / 'references/paddle/runtime-lock.json'
            locked.parent.mkdir(parents=True)
            locked.write_text(json.dumps(lock), encoding='utf-8')
            paths = [str(root / 'python-core'), *(str(runtime / 'python' / line) for line in entries)]
            modules = {name: value for name, value in sys.modules.items() if name.split('.')[0]
                       not in {'paddle', 'paddleocr', 'paddlex', 'numpy', 'cv2',
                               'torch', 'transformers', 'mineru', 'mineru_vl_utils'}}
            for injected in (False, True):
                with self.subTest(injected=injected), patch.object(a, 'REPO', root), \
                        patch.object(a, 'RUNTIME', runtime), patch.object(a, 'LOCK', locked), \
                        patch.object(a, 'is_confined_job', return_value=True), \
                        patch.object(a, '_install_offline_guards', return_value=[]), \
                        patch.object(a, '_load_client', return_value=object()), \
                        patch.object(sys, 'version_info', (3, 10, 11)), \
                        patch.object(sys, 'flags', types.SimpleNamespace(isolated=True)), \
                        patch.object(sys, 'executable', str(runtime / 'python/python.exe')), \
                        patch.object(sys, 'path', paths + ([str(root / 'unreviewed-packages')] if injected else [])), \
                        patch.object(sys, 'modules', modules):
                    if injected:
                        with self.assertRaises(a.PaddleError) as error:
                            a.initialize(lambda *_: None)
                        self.assertEqual(error.exception.code, 'RUNTIME_INTEGRITY')
                    else:
                        ready = a.initialize(lambda *_: None)
                        self.assertEqual(ready['modelRevision'], REVISION)

    def test_loader_configures_only_bundled_models_and_cpu_without_geometry_changes(self):
        a = self.module()
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            lock = fixture(root)
            settings = {}
            class Client:
                def __init__(self, **kwargs):
                    settings.update(kwargs)
            fake_paddle = types.SimpleNamespace(__version__='3.3.1',
                is_compiled_with_cuda=lambda: False)
            fake_ocr = types.SimpleNamespace(__version__='3.7.0', PaddleOCR=Client)
            with patch.object(a, 'RUNTIME', root), patch('importlib.metadata.version', return_value='3.7.2'), patch.dict(sys.modules,
                    {'paddle': fake_paddle, 'paddleocr': fake_ocr}):
                client = a._load_client(lock)
            self.assertIsInstance(client, Client)
            self.assertEqual(settings, {
                'text_detection_model_name': 'PP-OCRv6_small_det',
                'text_detection_model_dir': str(root / 'models/PP-OCRv6_small_det'),
                'text_recognition_model_name': 'PP-OCRv6_small_rec',
                'text_recognition_model_dir': str(root / 'models/PP-OCRv6_small_rec'),
                'textline_orientation_model_name': 'PP-LCNet_x1_0_textline_ori',
                'textline_orientation_model_dir': str(root / 'models/PP-LCNet_x1_0_textline_ori'),
                'use_doc_orientation_classify': False, 'use_doc_unwarping': False,
                'use_textline_orientation': True, 'device': 'cpu', 'engine': 'paddle_static',
                'enable_mkldnn': False, 'cpu_threads': 4})

    def test_denied_network_attempts_cannot_be_swallowed_into_ready(self):
        a = self.module()
        with tempfile.TemporaryDirectory() as directory:
            lock = fixture(Path(directory))
            with patch.object(a, 'is_confined_job', return_value=True), \
                    patch.object(a, '_verify_runtime', return_value=lock), \
                    patch.object(a, '_install_offline_guards', return_value=['socket.connect']), \
                    patch.object(a, '_load_client', return_value=object()):
                with self.assertRaises(a.PaddleError) as error:
                    a.initialize(lambda *_: None)
            self.assertEqual(error.exception.code, 'MODEL_LOAD_FAILED')
            self.assertIsNone(a._client)

    def test_initialization_retains_client_and_reports_locked_revision(self):
        a = self.module()
        client, stages = object(), []
        with tempfile.TemporaryDirectory() as directory:
            lock = fixture(Path(directory))
            with patch.object(a, 'is_confined_job', return_value=True), \
                    patch.object(a, '_verify_runtime', return_value=lock), \
                    patch.object(a, '_install_offline_guards', return_value=[]), \
                    patch.object(a, '_load_client', return_value=client):
                ready = a.initialize(lambda *stage: stages.append(stage))
        self.assertEqual(ready, {'engine': 'mineru', 'state': 'ready', 'device': 'cpu',
                                'modelRevision': REVISION, 'productionReady': False})
        self.assertEqual(stages, [('checking', 10), ('loading-model', 40)])
        self.assertIs(a._client, client)

    def test_failure_messages_never_expose_dependency_or_path_details(self):
        a = self.module()
        for point, failure, code in [('_verify_runtime', ValueError('PRIVATE'), 'RUNTIME_INTEGRITY'),
                                     ('_load_client', RuntimeError('PRIVATE'), 'MODEL_LOAD_FAILED'),
                                     ('_load_client', MemoryError('PRIVATE'), 'MEMORY_LIMIT')]:
            with self.subTest(point=point, failure=type(failure).__name__), \
                    patch.object(a, 'is_confined_job', return_value=True), \
                    patch.object(a, '_verify_runtime', return_value={'modelRevision': REVISION}), \
                    patch.object(a, '_install_offline_guards', return_value=[]), \
                    patch.object(a, point, side_effect=failure):
                with self.assertRaises(a.PaddleError) as error:
                    a.initialize(lambda *_: None)
            self.assertEqual(str(error.exception), code)


if __name__ == '__main__':
    unittest.main()

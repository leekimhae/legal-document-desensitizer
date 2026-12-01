"""Darwin OCR integrity, Seatbelt isolation and private publication on any host."""
from contextlib import ExitStack
import ctypes
import hashlib
import json
import os
from pathlib import Path
import stat
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).absolute().parents[1]))
from desensitizer_core import paddle_adapter as paddle
from desensitizer_core import mineru_worker
from desensitizer_core import sidecar_worker
from desensitizer_core.publish import windows_acl as acl
from desensitizer_core.sensitive import checked_io


SANDBOX = 'darwin-sandbox-0123456789abcdef'


class DarwinWorkerDirectoryTests(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.root = Path(stack.enter_context(tempfile.TemporaryDirectory())).resolve()
        self.job = self.root / 'job'
        self.job.mkdir()
        previous = Path.cwd()
        os.chdir(self.job)
        stack.callback(os.chdir, previous)
        stack.enter_context(patch.object(sys, 'platform', 'darwin'))
        stack.enter_context(patch.dict(os.environ, {
            'CASE_REDACTOR_SANDBOX_ID': SANDBOX,
            'CASE_REDACTOR_JOB_DIRECTORY': str(self.job),
        }))

    def test_worker_uses_host_directory_when_getcwd_is_denied(self):
        with patch.object(os, 'getcwd', side_effect=PermissionError):
            self.assertEqual(sidecar_worker._job_directory(), self.job)

    def test_missing_relative_and_different_directories_are_rejected(self):
        for supplied in (None, '.', str(self.root), str(self.root / 'missing')):
            with self.subTest(supplied=supplied), patch.dict(os.environ):
                if supplied is None:
                    del os.environ['CASE_REDACTOR_JOB_DIRECTORY']
                else:
                    os.environ['CASE_REDACTOR_JOB_DIRECTORY'] = supplied
                with self.assertRaises((ValueError, OSError)):
                    sidecar_worker._job_directory()

    def test_symlink_to_actual_directory_is_rejected(self):
        alias = self.root / 'link'
        try:
            alias.symlink_to(self.job, target_is_directory=True)
        except OSError as error:
            if os.name == 'nt' and getattr(error, 'winerror', None) == 1314:
                self.skipTest('Windows account cannot create directory symlinks')
            raise
        with patch.dict(os.environ, {'CASE_REDACTOR_JOB_DIRECTORY': str(alias)}):
            with self.assertRaises((ValueError, OSError)):
                sidecar_worker._job_directory()

    def test_standalone_and_non_mac_workers_use_the_process_directory(self):
        with patch.dict(os.environ, {'CASE_REDACTOR_JOB_DIRECTORY': str(self.root)}):
            with patch.object(sys, 'platform', 'win32'):
                self.assertEqual(sidecar_worker._job_directory(), self.job)
            del os.environ['CASE_REDACTOR_SANDBOX_ID']
            self.assertEqual(sidecar_worker._job_directory(), self.job)

    def test_scan_authenticates_root_without_opening_it_for_directory_data(self):
        info = self.root.stat()
        root_identity = f'{info.st_dev & 0xffffffff:08x}:{info.st_ino:016x}'
        params = {'inputPath': str(self.root), 'inputIdentity': root_identity,
                  'outputPath': str(self.job), 'outputDirectoryIdentity': 'job-identity'}

        def open_job_only(path, identity, directory):
            self.assertEqual((path, identity, directory), (self.job, 'job-identity', True))
            return os.open(os.devnull, os.O_RDONLY)

        with patch.object(sidecar_worker, '_open_verified', side_effect=open_job_only):
            self.assertEqual(sidecar_worker._case_inputs({'params': params}, self.job), (self.root, self.job))
            params['inputIdentity'] = '00000000:0000000000000000'
            with self.assertRaises(sidecar_worker.WorkerError):
                sidecar_worker._case_inputs({'params': params}, self.job)


class DarwinSandboxTests(unittest.TestCase):
    def test_mineru_boot_failures_have_bounded_stage_codes(self):
        from io import BytesIO
        for platform, expected in [('darwin', (80, 81, 83, 84)), ('win32', (2, 2, 2, 2))]:
            with self.subTest(platform=platform), patch.object(sys, 'platform', platform):
                self.assertEqual(mineru_worker.run_worker(BytesIO(b''), BytesIO()), expected[1])
                with patch.object(sys, 'argv', ['mineru_worker.py', 'extra']), \
                        patch.object(mineru_worker, 'redirect_standard_output', return_value=os.dup(1)):
                    self.assertEqual(mineru_worker.main(), expected[0])
                with patch.object(mineru_worker, 'redirect_standard_output', side_effect=OSError):
                    self.assertEqual(mineru_worker.main(), expected[2])
                with patch.object(sys, 'argv', ['mineru_worker.py']), \
                        patch.object(mineru_worker, 'redirect_standard_output', return_value=os.dup(1)), \
                        patch.object(os, 'dup', side_effect=OSError), \
                        patch.object(mineru_worker, 'WindowsPipeReader', side_effect=OSError):
                    self.assertEqual(mineru_worker.main(), expected[3])

    def test_staged_paddle_cpu_probe_needs_no_child_process(self):
        import ast
        import platform
        import runpy
        from importlib.metadata import distribution

        repo = Path(__file__).absolute().parents[2]
        patcher = runpy.run_path(str(repo / 'tools/macos/patch-paddle-avx-probe.py'))
        if sys.platform == 'darwin':
            core = distribution('paddlepaddle').locate_file('paddle/base/core.py')
            source = Path(core).read_text(encoding='utf-8')
        else:
            core = repo / '.runtime/paddleocr-cpu/python/Lib/site-packages/paddle/base/core.py'
            if not core.is_file():
                self.skipTest('requires the pinned Paddle CPU module')
            original = core.read_text(encoding='utf-8')
            source = patcher['patch_source'](original)
            with self.assertRaises(ValueError):
                patcher['patch_source'](original.replace('sysctl machdep.cpu.features', 'unexpected probe'))
        probe = next(node for node in ast.parse(source).body if getattr(node, 'name', None) == 'avx_supported')
        scope = {'platform': platform, 'os': os, 'sys': sys}
        exec(compile(ast.Module([probe], []), 'core.py', 'exec'), scope)
        with patch.object(platform, 'system', return_value='Darwin'), \
                patch('subprocess.Popen', side_effect=AssertionError('unexpected subprocess')) as spawn, \
                patch.object(ctypes, 'CDLL') as library:
            with patch.object(platform, 'machine', return_value='arm64'):
                self.assertFalse(scope['avx_supported']())
                library.assert_not_called()
            with patch.object(platform, 'machine', return_value='x86_64'):
                def query(name, value, size, new_value, new_size):
                    self.assertEqual((name, new_value, new_size), (b'hw.optional.avx1_0', None, 0))
                    ctypes.cast(value, ctypes.POINTER(ctypes.c_int))[0] = 1
                    return 0
                library.return_value.sysctlbyname.side_effect = query
                self.assertTrue(scope['avx_supported']())
            spawn.assert_not_called()

    def test_posix_directory_pin_checks_the_open_descriptor_identity(self):
        with tempfile.TemporaryDirectory() as directory, ExitStack() as stack:
            path = str(Path(directory).resolve())
            info = os.stat(path)
            identity = f'{info.st_dev:08x}:{info.st_ino:016x}'
            if os.name == 'nt':
                # Windows cannot open a directory with POSIX os.open flags.
                stack.enter_context(patch.object(os, 'name', 'posix'))
                stack.enter_context(patch.object(os, 'open', return_value=73))
                stack.enter_context(patch.object(os, 'fstat', return_value=info))
                stack.enter_context(patch.object(os, 'close'))
            with checked_io.pinned_directory(path, expected_identity=identity) as pinned:
                self.assertEqual(pinned, identity)
            with self.assertRaises(OSError):
                with checked_io.pinned_directory(path, expected_identity='00000000:0000000000000000'):
                    self.fail('an incorrect directory identity reached the caller')

    def test_ocr_requires_all_four_isolation_checks(self):
        cases = [
            (SANDBOX, '1', 501, True, True),
            ('darwin-sandbox-' + 'a' * 64, '1', 501, True, True),
            (None, '1', 501, True, False),
            (SANDBOX[:-1], '1', 501, True, False),
            (SANDBOX + '\n', '1', 501, True, False),
            ('darwin-sandbox-' + 'a' * 65, '1', 501, True, False),
            (SANDBOX.upper(), '1', 501, True, False),
            (SANDBOX, None, 501, True, False),
            (SANDBOX, '0', 501, True, False),
            (SANDBOX, '1', 0, True, False),
            (SANDBOX, '1', 501, False, False),
        ]
        for identity, usersite, euid, denied, expected in cases:
            env = {key: value for key, value in (
                ('CASE_REDACTOR_SANDBOX_ID', identity), ('PYTHONNOUSERSITE', usersite)
            ) if value is not None}
            with self.subTest(identity=identity, usersite=usersite, euid=euid, denied=denied), \
                    patch.object(sys, 'platform', 'darwin'), patch.dict(os.environ, env, clear=True), \
                    patch.object(os, 'geteuid', return_value=euid, create=True), \
                    patch.object(paddle, '_darwin_sandbox_denies_network', return_value=denied, create=True):
                self.assertIs(paddle.is_confined_job(), expected)

    def test_seatbelt_checks_current_pid_outbound_operation(self):
        with patch.object(ctypes, 'CDLL') as library:
            check = library.return_value.sandbox_check
            for value, denied in ((0, False), (1, True), (-1, False)):
                with self.subTest(value=value):
                    check.return_value = value
                    self.assertIs(paddle._darwin_sandbox_denies_network(), denied)
                    self.assertEqual(library.call_args.args, ('/usr/lib/libSystem.B.dylib',))
                    check.assert_called_with(os.getpid(), b'network-outbound', 0)
        with patch.object(ctypes, 'CDLL', side_effect=OSError()):
            self.assertFalse(paddle._darwin_sandbox_denies_network())

    def test_offline_guard_depends_on_seatbelt_without_contacting_network(self):
        with patch.object(sys, 'platform', 'darwin'), \
                patch.object(paddle, 'is_confined_job', return_value=True) as confined, \
                patch.object(paddle.socket, 'socket', side_effect=AssertionError('unexpected socket')):
            paddle._require_network_denial()
            confined.return_value = False
            with self.assertRaises(paddle.PaddleError) as caught:
                paddle._require_network_denial()
            self.assertEqual(caught.exception.code, 'ISOLATION_REQUIRED')


class DarwinRuntimeTests(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        root = Path(stack.enter_context(tempfile.TemporaryDirectory())) / '案件工具'
        runtime = root / '.runtime/paddleocr-cpu'
        executable = root / '.runtime/python/bin/python3'
        executable.parent.mkdir(parents=True)
        executable.touch()
        self.lock_path = root / 'references/paddle/runtime-lock.json'
        self.lock_path.parent.mkdir(parents=True)
        self.models = runtime / 'models'
        models, files = [], []
        for kind, name in (('det', 'PP-OCRv6_small_det'), ('rec', 'PP-OCRv6_small_rec'),
                           ('cls', 'PP-LCNet_x1_0_textline_ori')):
            directory = self.models / name
            directory.mkdir(parents=True)
            rows = []
            for filename in ('inference.json', 'inference.yml', 'inference.pdiparams'):
                path = directory / filename
                content = (kind + filename).encode('ascii')
                path.write_bytes(content)
                rows.append({'path': path.relative_to(runtime).as_posix(), 'bytes': len(content),
                             'sha256': hashlib.sha256(content).hexdigest()})
            models.append({'kind': kind, 'name': name, 'directory': 'models/' + name, 'files': rows})
            files.extend(rows)
        # The shared lock lists the Windows interpreter too. A Mac installs only its models.
        files.append({'path': 'python/python.exe', 'bytes': 1, 'sha256': hashlib.sha256(b'M').hexdigest()})
        canonical = json.dumps(models, sort_keys=True, separators=(',', ':')).encode('utf-8')
        self.lock = {'schemaVersion': 1, 'python': '3.10.11', 'paddlepaddle': '3.3.1',
                     'paddlex': '3.7.2', 'paddleocr': '3.7.0', 'models': models, 'files': files,
                     'modelRevision': hashlib.sha256(canonical).hexdigest()}
        self.lock_path.write_text(json.dumps(self.lock), encoding='utf-8')
        stack.enter_context(patch.multiple(paddle, REPO=root, RUNTIME=runtime, LOCK=self.lock_path))
        stack.enter_context(patch.multiple(sys, platform='darwin', executable=str(executable),
                                          version_info=(3, 12, 1)))
        self.weights = self.models / 'PP-OCRv6_small_rec/inference.pdiparams'

    def assert_integrity_error(self):
        with self.assertRaises(paddle.PaddleError) as caught:
            paddle._verify_runtime()
        self.assertEqual(caught.exception.code, 'RUNTIME_INTEGRITY')

    def test_verified_models_return_locked_revision(self):
        self.assertEqual(paddle._verify_runtime()['modelRevision'], self.lock['modelRevision'])

    def test_ocr_client_receives_absolute_unicode_model_directories(self):
        fake_paddle = SimpleNamespace(__version__='3.3.1', is_compiled_with_cuda=lambda: False)
        fake_ocr = SimpleNamespace(__version__='3.7.0', PaddleOCR=dict)
        with patch('importlib.metadata.version', return_value='3.7.2'), \
                patch.dict(sys.modules, {'paddle': fake_paddle, 'paddleocr': fake_ocr}):
            settings = paddle._load_client(self.lock)
        self.assertEqual(settings['text_detection_model_dir'], str(self.models / 'PP-OCRv6_small_det'))
        self.assertEqual(settings['text_recognition_model_dir'], str(self.models / 'PP-OCRv6_small_rec'))
        self.assertEqual(settings['textline_orientation_model_dir'], str(self.models / 'PP-LCNet_x1_0_textline_ori'))

    def test_one_changed_byte_and_missing_weights_are_refused(self):
        content = self.weights.read_bytes()
        self.weights.write_bytes(b'?' + content[1:])
        self.assert_integrity_error()
        self.weights.unlink()
        self.assert_integrity_error()

    def test_forged_combined_model_revision_is_refused(self):
        self.lock['modelRevision'] = 'f' * 64
        self.lock_path.write_text(json.dumps(self.lock), encoding='utf-8')
        self.assert_integrity_error()

    def test_other_interpreter_or_version_is_refused(self):
        with patch.object(sys, 'executable', str(self.models.parent / 'bin/python3')):
            self.assert_integrity_error()
        with patch.object(sys, 'version_info', (3, 11, 9)):
            self.assert_integrity_error()

    def test_symbolic_link_in_model_tree_is_refused(self):
        # A Windows account may lack symlink creation rights. Change only lstat's type bits.
        lstat = Path.lstat
        for link in (self.weights, self.models):
            def linked_stat(path):
                info = lstat(path)
                if path == link:
                    return os.stat_result((stat.S_IFLNK | 0o777, *info[1:]))
                return info
            with self.subTest(link=link), patch.object(Path, 'lstat', linked_stat):
                self.assert_integrity_error()


class DarwinPublisherTests(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.root = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        stack.enter_context(patch.object(sys, 'platform', 'darwin'))
        stack.enter_context(patch.dict(os.environ, {'CASE_REDACTOR_SANDBOX_ID': SANDBOX}))
        self.geteuid = stack.enter_context(patch.object(os, 'geteuid', return_value=501, create=True))

    def test_sandbox_identity_is_bound_to_this_non_root_process(self):
        self.assertEqual(acl.current_appcontainer_sid(), SANDBOX)
        acl.require_job_sid(SANDBOX)
        with self.assertRaises(acl.JobAclError):
            acl.require_job_sid('darwin-sandbox-' + 'f' * 16)
        for invalid in (None, SANDBOX[:-1], SANDBOX + '\n', 'darwin-sandbox-' + 'a' * 65):
            env = {} if invalid is None else {'CASE_REDACTOR_SANDBOX_ID': invalid}
            with self.subTest(identity=invalid), patch.dict(os.environ, env, clear=True), \
                    self.assertRaises(acl.JobAclError):
                acl.current_appcontainer_sid()
        self.geteuid.return_value = 0
        with self.assertRaises(acl.JobAclError):
            acl.current_appcontainer_sid()

    def test_creation_is_private_and_exclusive(self):
        directory = str(self.root / 'stage')
        with patch.object(os, 'mkdir', wraps=os.mkdir) as mkdir, \
                patch.object(os, 'chmod', wraps=os.chmod) as chmod:
            acl.create_directory(directory, SANDBOX)
            mkdir.assert_called_once_with(directory, 0o700)
            chmod.assert_called_once_with(directory, 0o700)
        target = Path(directory) / 'journal.next'
        # Supply a valid, distinct host flag on Windows to detect an omitted Darwin O_NOFOLLOW.
        nofollow = os.O_NOINHERIT if os.name == 'nt' else os.O_NOFOLLOW
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | nofollow
        with patch.object(os, 'O_NOFOLLOW', nofollow, create=True), \
                patch.object(os, 'open', wraps=os.open) as open_file:
            with acl.create_file(str(target), SANDBOX) as stream:
                stream.write(b'original')
            open_file.assert_called_once_with(str(target), flags, 0o600)
        if os.name == 'posix':
            self.assertEqual(stat.S_IMODE(os.stat(directory).st_mode), 0o700)
            self.assertEqual(stat.S_IMODE(target.stat().st_mode), 0o600)
        with self.assertRaises(FileExistsError):
            acl.create_file(str(target), SANDBOX)
        self.assertEqual(target.read_bytes(), b'original')

    def test_mismatched_identity_cannot_create_objects(self):
        for create in (acl.create_directory, acl.create_file):
            target = self.root / 'wrong-job'
            with self.subTest(create=create.__name__), self.assertRaises(acl.JobAclError):
                create(str(target), 'darwin-sandbox-' + 'f' * 16)
            self.assertFalse(target.exists())


if __name__ == '__main__':
    unittest.main()

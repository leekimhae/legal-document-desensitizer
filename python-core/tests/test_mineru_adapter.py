"""Synthetic-only acceptance for the fixed MinerU initialization boundary."""
import hashlib
import importlib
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


class AdapterTests(unittest.TestCase):
    def test_denied_local_capability_probes_do_not_mask_outbound_attempts(self):
        a = self.adapter()
        with patch.object(a, '_require_network_denial'), patch.object(sys, 'addaudithook') as install, \
                patch.dict(os.environ, {}), patch.object(sys, 'path', list(sys.path)):
            outbound = a._install_offline_guards()
            audit = install.call_args.args[0]
            for event in ('subprocess.Popen', 'os.system', 'os.exec', 'os.spawn', 'socket.bind'):
                with self.assertRaises(PermissionError): audit(event, ())
            self.assertEqual(outbound, [])
            for event in ('socket.connect', 'socket.connect_ex', 'socket.getaddrinfo', 'socket.gethostbyname', 'socket.gethostbyaddr', 'socket.getnameinfo', 'socket.sendto', 'socket.sendmsg', 'urllib.Request'):
                with self.assertRaises(PermissionError): audit(event, ())
            self.assertEqual(outbound, ['socket.connect', 'socket.connect_ex', 'socket.getaddrinfo', 'socket.gethostbyname', 'socket.gethostbyaddr', 'socket.getnameinfo', 'socket.sendto', 'socket.sendmsg', 'urllib.Request'])

    def test_torch_cache_uses_job_temp_without_reading_windows_user_identity(self):
        a = self.adapter()
        with tempfile.TemporaryDirectory() as name, patch.dict(os.environ, {}, clear=True), \
                patch.object(a, '_require_network_denial'), patch.object(sys, 'addaudithook'), \
                patch.object(Path, 'cwd', return_value=Path(name)), patch.object(sys, 'path', list(sys.path)), \
                patch('getpass.getuser', side_effect=AssertionError('No user identity in AppContainer')), \
                patch.dict(sys.modules, {'torch._environment': types.SimpleNamespace(is_fbcode=lambda: False)}):
            a._install_offline_guards()
            cache = a._module('_test_torch_cache', a.RUNTIME / 'packages/torch/_inductor/runtime/cache_dir_utils.py')
            self.assertEqual(cache.cache_dir(), str(Path(name) / 'torch-cache'))
            self.assertTrue((Path(name) / 'torch-cache').is_dir())

    def adapter(self):
        self.assertTrue((REPO / 'python-core/desensitizer_core/mineru_adapter.py').is_file(),
                        'fixed isolated MinerU adapter is not implemented')
        return importlib.import_module('desensitizer_core.mineru_adapter')

    def test_unconfined_process_rejected_before_any_runtime_read(self):
        a = self.adapter()
        with patch.object(a, 'is_confined_job', return_value=False), patch.object(a, '_verify_runtime', side_effect=AssertionError('read')):
            with self.assertRaises(a.MineruError) as caught:
                a.initialize(lambda *_: None)
        self.assertEqual(caught.exception.code, 'ISOLATION_REQUIRED')

    def test_integrity_and_load_failures_never_expose_third_party_text(self):
        a = self.adapter()
        for name, error, expected in [('_verify_runtime', ValueError('PRIVATE_PATH'), 'RUNTIME_INTEGRITY'),
                                      ('_load_client', RuntimeError('PRIVATE_MODEL'), 'MODEL_LOAD_FAILED'),
                                      ('_load_client', MemoryError('PRIVATE_MODEL'), 'MEMORY_LIMIT')]:
            with self.subTest(name=name, error=type(error).__name__), patch.object(a, 'is_confined_job', return_value=True), \
                    patch.object(a, '_verify_runtime'), patch.object(a, '_install_offline_guards', return_value=[]), \
                    patch.object(a, name, side_effect=error):
                with self.assertRaises(a.MineruError) as caught:
                    a.initialize(lambda *_: None)
                self.assertEqual(caught.exception.code, expected)
                self.assertNotIn('PRIVATE', str(caught.exception))

    def test_initialized_client_retained_and_production_gate_stays_closed(self):
        a = self.adapter()
        client = object()
        stages = []
        with patch.object(a, 'is_confined_job', return_value=True), patch.object(a, '_verify_runtime'), \
                patch.object(a, '_install_offline_guards', return_value=[]), patch.object(a, '_load_client', return_value=client):
            result = a.initialize(lambda *event: stages.append(event))
        self.assertEqual(result, {'engine': 'mineru', 'state': 'ready', 'device': 'cpu',
            'modelRevision': 'bff20d4ae2bf202df9f45284b4d43681555a97ed', 'productionReady': False})
        self.assertEqual(stages, [('checking', 10), ('loading-model', 40)])
        self.assertIs(a._client, client)

    def test_swallowed_network_attempt_still_prevents_ready(self):
        a = self.adapter()
        for event in ('socket.connect', 'socket.getaddrinfo', 'socket.gethostbyname', 'socket.gethostbyaddr', 'socket.getnameinfo', 'socket.sendto', 'socket.sendmsg'):
            with self.subTest(event=event), patch.object(a, 'is_confined_job', return_value=True), patch.object(a, '_verify_runtime'), \
                    patch.object(a, '_install_offline_guards', return_value=[event]), patch.object(a, '_load_client', return_value=object()):
                with self.assertRaises(a.MineruError) as caught:
                    a.initialize(lambda *_: None)
            self.assertEqual(caught.exception.code, 'MODEL_LOAD_FAILED')

    def test_torch_memory_error_is_classified_by_existing_type_only(self):
        a = self.adapter()
        class TorchOutOfMemoryError(RuntimeError):
            pass
        for error, expected in [(TorchOutOfMemoryError('PRIVATE'), 'MEMORY_LIMIT'),
                                (RuntimeError('out of memory PRIVATE'), 'MODEL_LOAD_FAILED')]:
            with self.subTest(error=type(error).__name__), patch.dict(sys.modules,
                    {'torch': types.SimpleNamespace(OutOfMemoryError=TorchOutOfMemoryError)}), \
                    patch.object(a, 'is_confined_job', return_value=True), patch.object(a, '_verify_runtime'), \
                    patch.object(a, '_install_offline_guards', return_value=[]), patch.object(a, '_load_client', side_effect=error):
                with self.assertRaises(a.MineruError) as caught:
                    a.initialize(lambda *_: None)
                self.assertEqual(caught.exception.code, expected)
                self.assertNotIn('PRIVATE', str(caught.exception))

    def test_advisory_binding_and_recursive_model_policy_reject_before_loading(self):
        a = self.adapter()
        lock = json.loads((REPO / 'references/mineru/runtime-lock.json').read_text('utf-8'))
        policy_bytes = (REPO / 'references/mineru/advisory-policy.json').read_bytes()
        snapshot_bytes = (REPO / 'references/mineru/vulnerability-review.json').read_bytes()
        config = {'model_type': 'qwen2_vl', 'architectures': ['Qwen2VLForConditionalGeneration']}
        tokenizer = {'processor_class': 'Qwen2VLProcessor', 'tokenizer_class': 'Qwen2Tokenizer'}
        policy_module = a._module('_test_model_policy', REPO / 'tools/mineru/model_policy.py')
        for invalid in ['policy', 'snapshot', 'production', 'nested_config', 'tokenizer']:
            with self.subTest(invalid=invalid), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                runtime = root / '.runtime/mineru-3.4.5-cpu'
                (runtime / 'models').mkdir(parents=True)
                refs = root / 'references/mineru'; refs.mkdir(parents=True)
                (refs / 'advisory-policy.json').write_bytes(policy_bytes + (b' ' if invalid == 'policy' else b''))
                (refs / 'vulnerability-review.json').write_bytes(snapshot_bytes + (b' ' if invalid == 'snapshot' else b''))
                (runtime / 'models/config.json').write_text(json.dumps(config | ({'nested': [{'auto_map': {}}]} if invalid == 'nested_config' else {})), 'utf-8')
                (runtime / 'models/tokenizer_config.json').write_text(json.dumps(tokenizer | ({'tokenizer_class': 'Unknown'} if invalid == 'tokenizer' else {})), 'utf-8')
                current = json.loads(json.dumps(lock))
                if invalid == 'production': current['policy']['productionReady'] = True
                verifier = types.SimpleNamespace(load_lock=lambda _: current, stable_open=lambda p: p.open('rb'),
                    MAX_LOCK_BYTES=64 * 1024 * 1024, _unique_object=lambda pairs: dict(pairs), verify_tree=lambda *_: None)
                with patch.object(a, 'REPO', root), patch.object(a, 'RUNTIME', runtime), \
                        patch.object(a, '_integrity_module', return_value=verifier), patch.object(a, '_module', return_value=policy_module), \
                        patch.object(sys, 'executable', str(runtime / 'python/python.exe')), \
                        patch.object(sys, 'path', [str(root / 'python-core'), str(runtime / 'python/python312.zip'), str(runtime / 'python')]):
                    with self.assertRaises((a.MineruError, ValueError)):
                        a._verify_runtime()

    def test_private_integrity_module_bounds_ancestors_and_rejects_tampering(self):
        a = self.adapter()
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            runtime = root / '.runtime/test'
            (runtime / 'models').mkdir(parents=True)
            item = runtime / 'models/model.safetensors'
            item.write_bytes(b'synthetic')
            record = {'path': 'models/model.safetensors', 'bytes': 9,
                      'sha256': hashlib.sha256(b'synthetic').hexdigest()}
            with patch.object(a, 'REPO', root), patch.object(a, 'is_confined_job', return_value=True):
                verifier = a._integrity_module()
                self.assertEqual(verifier.verify_tree(runtime, [record])['files'], 1)
                with self.assertRaises(ValueError):
                    verifier.checked_directory(root.parent)
                item.write_bytes(b'tampered!')
                with self.assertRaises(ValueError):
                    verifier.verify_tree(runtime, [record])
                item.write_bytes(b'synthetic')
                (runtime / 'models/extra').write_bytes(b'')
                with self.assertRaises(ValueError):
                    verifier.verify_tree(runtime, [record])

    def test_network_denial_requires_actual_wsaeacces(self):
        a = self.adapter()
        class Connection:
            def __enter__(self): return self
            def __exit__(self, *_): pass
            def settimeout(self, _): pass
            def connect(self, address):
                self.address = address
                raise error
        for error, denied in [(TimeoutError(), False), (OSError(111, 'refused'), False), (PermissionError(13, 'not WSA'), False), (OSError(10013, 'blocked'), True)]:
            with self.subTest(error=repr(error)), patch.object(a.socket, 'socket', return_value=Connection()):
                if denied:
                    a._require_network_denial()
                else:
                    with self.assertRaises(a.MineruError) as caught:
                        a._require_network_denial()
                    self.assertEqual(caught.exception.code, 'ISOLATION_REQUIRED')

    def test_model_loader_forces_local_cpu_and_passes_objects_to_real_client_interface(self):
        a = self.adapter()
        calls = {}
        parameter = types.SimpleNamespace(device=types.SimpleNamespace(type='cpu'))
        model = types.SimpleNamespace(parameters=lambda: iter([parameter]), eval=lambda: None)
        processor = object()
        def load_model(path, **kwargs):
            calls['model'] = (path, kwargs)
            return model
        def load_processor(path, **kwargs):
            calls['processor'] = (path, kwargs)
            return processor
        def client(**kwargs):
            calls['client'] = kwargs
            return types.SimpleNamespace(client=types.SimpleNamespace(model=model, processor=processor))
        torch = types.SimpleNamespace(__version__='2.10.0+cpu', version=types.SimpleNamespace(cuda=None), float32='float32')
        transformers = types.SimpleNamespace(__version__='4.57.6', AutoProcessor=types.SimpleNamespace(from_pretrained=load_processor),
            Qwen2VLForConditionalGeneration=types.SimpleNamespace(from_pretrained=load_model))
        with patch.dict(sys.modules, {'torch': torch, 'transformers': transformers, 'mineru_vl_utils': types.SimpleNamespace(MinerUClient=client)}), \
                patch('importlib.metadata.version', side_effect=lambda name: {'mineru': '3.4.5', 'mineru-vl-utils': '1.2.1'}[name]):
            a._load_client()
        self.assertEqual(calls['model'], (str(a.RUNTIME / 'models'), {'local_files_only': True,
            'trust_remote_code': False, 'use_safetensors': True, 'dtype': 'float32',
            'device_map': {'': 'cpu'}, 'attn_implementation': 'eager'}))
        self.assertEqual(calls['processor'][1], {'local_files_only': True, 'trust_remote_code': False, 'use_fast': True})
        self.assertEqual(calls['client'], {'backend': 'transformers', 'model': model, 'processor': processor,
            'batch_size': 1, 'max_concurrency': 1, 'use_tqdm': False, 'debug': False})


if __name__ == '__main__':
    unittest.main()

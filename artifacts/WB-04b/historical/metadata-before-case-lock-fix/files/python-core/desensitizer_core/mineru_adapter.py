"""Fixed maintenance-only CPU initialization; there is deliberately no document API.

The native host pins installation ancestry and every immutable runtime file before
granting this AppContainer read access. Python repeats the reviewed T04.1 tree,
advisory and model-policy gates before importing third-party code.
"""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import socket
import sys

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
RUNTIME = REPO / '.runtime/mineru-3.4.5-cpu'
_INTEGRITY_SOURCE = REPO / 'tools/mineru/integrity.py'
MODEL_REVISION = 'bff20d4ae2bf202df9f45284b4d43681555a97ed'
READY = {'engine': 'mineru', 'state': 'ready', 'device': 'cpu',
         'modelRevision': MODEL_REVISION, 'productionReady': False}
_client = None


class MineruError(Exception):
    def __init__(self, code='MODEL_LOAD_FAILED'):
        self.code = code if code in {'RUNTIME_INTEGRITY', 'MODEL_LOAD_FAILED', 'ISOLATION_REQUIRED', 'MEMORY_LIMIT'} else 'MODEL_LOAD_FAILED'
        super().__init__(self.code)


def is_confined_job():
    """Read actual process token/Job membership, never trust environment flags."""
    if sys.platform != 'win32':
        return False
    import ctypes
    from ctypes import wintypes
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    security = ctypes.WinDLL('advapi32', use_last_error=True)
    kernel.GetCurrentProcess.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel.IsProcessInJob.argtypes = [wintypes.HANDLE, wintypes.HANDLE, ctypes.POINTER(wintypes.BOOL)]
    security.OpenProcessToken.argtypes = [wintypes.HANDLE, wintypes.DWORD, ctypes.POINTER(wintypes.HANDLE)]
    security.GetTokenInformation.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p,
        wintypes.DWORD, ctypes.POINTER(wintypes.DWORD)]
    token, in_job = wintypes.HANDLE(), wintypes.BOOL()
    process = kernel.GetCurrentProcess()
    if not kernel.IsProcessInJob(process, None, ctypes.byref(in_job)) or not in_job.value:
        return False
    if not security.OpenProcessToken(process, 0x0008, ctypes.byref(token)):
        return False
    try:
        contained, size = wintypes.DWORD(), wintypes.DWORD()
        return bool(security.GetTokenInformation(token, 29, ctypes.byref(contained),
            ctypes.sizeof(contained), ctypes.byref(size)) and contained.value == 1)
    finally:
        kernel.CloseHandle(token)


def _module(name, source):
    spec = importlib.util.spec_from_file_location(name, source)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _integrity_module():
    """A private copy adapts ancestry only; the reviewed verifier stays unchanged.

    The AppContainer cannot stat user-profile ancestors. Only after OS checks may
    we stop at the native-pinned installation root. No caller chooses this root.
    The original module is never imported/mutated globally.
    """
    if not is_confined_job():
        raise MineruError('ISOLATION_REQUIRED')
    verifier = _module('_mineru_private_integrity', _INTEGRITY_SOURCE)
    boundary = REPO.absolute()
    def checked_directory(path, *, create=False):
        path = Path(os.path.abspath(path))
        if create or (path != boundary and boundary not in path.parents):
            raise ValueError('Outside fixed installation boundary')
        nodes = [path]
        while nodes[-1] != boundary:
            nodes.append(nodes[-1].parent)
        for node in reversed(nodes):
            verifier._check_node(node, node.lstat(), directory=True)
        return path
    verifier.checked_directory = checked_directory
    return verifier


def _verify_runtime():
    if (sys.platform != 'win32' or sys.version_info[:3] != (3, 12, 10)
            or sys.maxsize <= 2**32 or not sys.flags.isolated
            or Path(sys.executable).absolute() != RUNTIME / 'python/python.exe'):
        raise MineruError('RUNTIME_INTEGRITY')
    allowed = {os.path.normcase(str(path)) for path in
        (REPO / 'python-core', RUNTIME / 'python', RUNTIME / 'python/python312.zip')}
    if any(os.path.normcase(str(Path(path).absolute())) not in allowed for path in sys.path):
        raise MineruError('RUNTIME_INTEGRITY')
    if any(name.split('.')[0] in {'torch', 'transformers', 'mineru', 'mineru_vl_utils', 'safetensors', 'accelerate'} for name in sys.modules):
        raise MineruError('RUNTIME_INTEGRITY')
    verifier = _integrity_module()
    lock = verifier.load_lock(REPO / 'references/mineru/runtime-lock.json')
    def bound_json(name, expected):
        with verifier.stable_open(REPO / 'references/mineru' / name) as source:
            data = source.read(verifier.MAX_LOCK_BYTES + 1)
        if len(data) > verifier.MAX_LOCK_BYTES or hashlib.sha256(data).hexdigest() != expected:
            raise MineruError('RUNTIME_INTEGRITY')
        return json.loads(data.decode('utf-8'), object_pairs_hook=verifier._unique_object)
    if lock['policy']['productionReady'] is not False:
        raise MineruError('RUNTIME_INTEGRITY')
    policy = bound_json('advisory-policy.json', lock['policy']['advisoryReviewSha256'])
    snapshot = bound_json('vulnerability-review.json', lock['policy']['advisorySnapshotSha256'])
    model_policy = _module('_mineru_private_model_policy', REPO / 'tools/mineru/model_policy.py')
    model_policy.review_advisories(snapshot['packages'], policy)
    if ({p['name']: p['version'] for p in snapshot['packages']} != {p['name']: p['version'] for p in lock['packages']}
            or any(p['name'] == 'kernels' for p in lock['packages'])):
        raise MineruError('RUNTIME_INTEGRITY')
    verifier.verify_tree(RUNTIME, lock['files'])
    configs = []
    for name in ('config.json', 'tokenizer_config.json'):
        with verifier.stable_open(RUNTIME / 'models' / name) as source:
            configs.append(json.loads(source.read().decode('utf-8'), object_pairs_hook=verifier._unique_object))
    model_policy.validate_configuration(*configs)


def _require_network_denial():
    denied = False
    try:
        with socket.socket() as connection:
            connection.settimeout(3)
            try:
                connection.connect(('1.1.1.1', 443))
            except OSError as error:
                denied = getattr(error, 'winerror', None) == 10013 or error.errno == 10013
    except OSError as error:
        denied = getattr(error, 'winerror', None) == 10013 or error.errno == 10013
    if not denied:
        raise MineruError('ISOLATION_REQUIRED')


def _install_offline_guards():
    # This real OS check runs before the Python hook; a Python denial cannot be
    # mistaken for AppContainer isolation. Destination/behavior is not in params.
    _require_network_denial()
    blocked_attempts = []
    def audit(event, _values):
        if event in {'socket.connect', 'socket.connect_ex', 'socket.getaddrinfo',
                     'socket.gethostbyname', 'socket.gethostbyaddr', 'socket.getnameinfo',
                     'socket.sendto', 'socket.sendmsg', 'urllib.Request'}:
            blocked_attempts.append(event)
            raise PermissionError('Fixed local model policy')
        if event in {'socket.bind', 'subprocess.Popen', 'os.system', 'os.exec', 'os.spawn'}:
            # Deny before execution. platform.win32_ver and urllib3's IPv6
            # probe catch this denial and use their local fallback; that does
            # not authorize a child/listener or constitute an outbound attempt.
            raise PermissionError('Fixed local model policy')
    sys.addaudithook(audit)
    os.environ.update(MINERU_MODEL_SOURCE='local', MINERU_DEVICE_MODE='cpu', MINERU_VL_DEBUG_ENABLE='false',
        HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1', HF_HUB_DISABLE_TELEMETRY='1', DO_NOT_TRACK='1',
        TOKENIZERS_PARALLELISM='false', CUDA_VISIBLE_DEVICES='', PYTHONDONTWRITEBYTECODE='1',
        # Native host fixes cwd to the disposable job profile Temp. Avoid the
        # library's username-dependent default; never write into the runtime.
        TORCHINDUCTOR_CACHE_DIR=str(Path.cwd() / 'torch-cache'),
        HF_HOME=str(RUNTIME / 'disabled-cache'), MODELSCOPE_CACHE=str(RUNTIME / 'disabled-cache'))
    sys.path.insert(0, str(RUNTIME / 'packages'))
    return blocked_attempts


def _load_client():
    import torch
    import transformers
    from importlib.metadata import version
    from transformers import AutoProcessor, Qwen2VLForConditionalGeneration
    from mineru_vl_utils import MinerUClient
    if (torch.__version__ != '2.10.0+cpu' or torch.version.cuda is not None
            or transformers.__version__ != '4.57.6' or version('mineru') != '3.4.5'
            or version('mineru-vl-utils') != '1.2.1'):
        raise MineruError('RUNTIME_INTEGRITY')
    models = str(RUNTIME / 'models')
    processor = AutoProcessor.from_pretrained(models, local_files_only=True, trust_remote_code=False, use_fast=True)
    model = Qwen2VLForConditionalGeneration.from_pretrained(models, local_files_only=True,
        trust_remote_code=False, use_safetensors=True, dtype=torch.float32,
        device_map={'': 'cpu'}, attn_implementation='eager')
    if any(parameter.device.type != 'cpu' for parameter in model.parameters()):
        raise MineruError('MODEL_LOAD_FAILED')
    model.eval()
    # Supplying both objects prevents MinerUClient's permissive automatic loader.
    client = MinerUClient(backend='transformers', model=model, processor=processor,
        batch_size=1, max_concurrency=1, use_tqdm=False, debug=False)
    if client.client.model is not model or client.client.processor is not processor:
        raise MineruError('MODEL_LOAD_FAILED')
    return client


def initialize(progress):
    global _client
    if not is_confined_job():
        raise MineruError('ISOLATION_REQUIRED')
    progress('checking', 10)
    try:
        _verify_runtime()
    except MineruError:
        raise
    except MemoryError:
        raise MineruError('MEMORY_LIMIT') from None
    except BaseException:
        raise MineruError('RUNTIME_INTEGRITY') from None
    try:
        blocked_attempts = _install_offline_guards()
        progress('loading-model', 40)
        _client = _load_client()
        if blocked_attempts:
            _client = None
            raise MineruError('MODEL_LOAD_FAILED')
        return dict(READY)
    except MineruError:
        raise
    except MemoryError:
        raise MineruError('MEMORY_LIMIT') from None
    except BaseException as error:
        # A CPU allocator can raise torch.OutOfMemoryError rather than Python's
        # MemoryError. Inspect only the already imported, verified torch module;
        # never import dependencies on the error path or infer from private text.
        memory_type = getattr(sys.modules.get('torch'), 'OutOfMemoryError', None)
        if isinstance(memory_type, type) and issubclass(memory_type, BaseException) and isinstance(error, memory_type):
            raise MineruError('MEMORY_LIMIT') from None
        raise MineruError('MODEL_LOAD_FAILED') from None

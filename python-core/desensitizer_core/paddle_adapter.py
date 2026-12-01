"""Fixed local PaddleOCR CPU backend behind the historical OCR wire protocol.

The native Host pins this source, the lock and every immutable runtime file
before granting AppContainer reads. Repeat the tree and OS isolation checks
before importing any third-party library; missing models never trigger a fetch.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import socket
import stat
import sys

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
RUNTIME = REPO / '.runtime/paddleocr-cpu'
LOCK = REPO / 'references/paddle/runtime-lock.json'
_HASH = re.compile(r'[0-9a-f]{64}\Z')
_MODELS = {'det': 'PP-OCRv6_small_det', 'rec': 'PP-OCRv6_small_rec',
           'cls': 'PP-LCNet_x1_0_textline_ori'}
_client = None


class PaddleError(Exception):
    def __init__(self, code='MODEL_LOAD_FAILED'):
        self.code = code if code in {'RUNTIME_INTEGRITY', 'MODEL_LOAD_FAILED',
            'ISOLATION_REQUIRED', 'MEMORY_LIMIT'} else 'MODEL_LOAD_FAILED'
        super().__init__(self.code)


def _darwin_sandbox_denies_network():
    import ctypes
    try:
        check = ctypes.CDLL('/usr/lib/libSystem.B.dylib').sandbox_check
        check.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int]
        check.restype = ctypes.c_int
        # Zero grants access; a negative result means the query itself failed.
        return check(os.getpid(), b'network-outbound', 0) > 0
    except (AttributeError, OSError):
        return False


def is_confined_job():
    """Check the OS isolation required by the current OCR host."""
    if sys.platform == 'darwin':
        return (bool(re.fullmatch(r'darwin-sandbox-[a-f0-9]{16,64}',
                                  os.environ.get('CASE_REDACTOR_SANDBOX_ID', '')))
                and os.environ.get('PYTHONNOUSERSITE') == '1' and os.geteuid() != 0
                and _darwin_sandbox_denies_network())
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
        if not (security.GetTokenInformation(token, 29, ctypes.byref(contained),
                ctypes.sizeof(contained), ctypes.byref(size)) and contained.value == 1):
            return False
        # TokenCapabilities is TOKEN_GROUPS. Even a real AppContainer can carry
        # internetClient; an unreachable route alone would not prove isolation.
        size.value = 0
        security.GetTokenInformation(token, 30, None, 0, ctypes.byref(size))
        if not ctypes.sizeof(wintypes.DWORD) <= size.value <= 65536:
            return False
        capabilities = ctypes.create_string_buffer(size.value)
        return bool(security.GetTokenInformation(token, 30, capabilities,
            ctypes.sizeof(capabilities), ctypes.byref(size))
            and ctypes.sizeof(wintypes.DWORD) <= size.value <= ctypes.sizeof(capabilities)
            and wintypes.DWORD.from_buffer(capabilities).value == 0)
    finally:
        kernel.CloseHandle(token)


def _fail():
    raise PaddleError('RUNTIME_INTEGRITY')


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            _fail()
        result[key] = value
    return result


def _relative(value):
    if type(value) is not str or not value or len(value) > 4096 or not value.isascii():
        _fail()
    reserved = re.compile(r'(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9]|LPT[1-9])(?:\..*)?\Z', re.I)
    for part in value.split('/'):
        if (not part or part in {'.', '..'} or part[-1] in ' .'
                or any(ord(c) < 32 or c in '\\:<>"|?*' for c in part)
                or reserved.fullmatch(part)):
            _fail()
    return value


def _records(records):
    if type(records) is not list or not 1 <= len(records) <= 200000:
        _fail()
    result, names, total = {}, {}, 0
    for row in records:
        if type(row) is not dict or set(row) != {'path', 'bytes', 'sha256'}:
            _fail()
        path = _relative(row['path'])
        if (type(row['bytes']) is not int or not 0 <= row['bytes'] <= 8 * 1024**3
                or type(row['sha256']) is not str or not _HASH.fullmatch(row['sha256'])):
            _fail()
        parts = path.split('/')
        for end in range(1, len(parts) + 1):
            name = '/'.join(parts[:end])
            node = (name, end < len(parts))
            previous = names.get(name.casefold())
            if previous is not None and (previous != node or not node[1]):
                _fail()
            names[name.casefold()] = node
        total += row['bytes']
        if total > 16 * 1024**3:
            _fail()
        result[path] = row
    return result


def _validate_lock(lock):
    if (type(lock) is not dict or set(lock) != {'schemaVersion', 'python', 'paddlepaddle', 'paddlex',
            'paddleocr', 'modelRevision', 'models', 'files'}
            or type(lock['schemaVersion']) is not int or lock['schemaVersion'] != 1
            or lock['python'] != '3.10.11' or lock['paddlepaddle'] != '3.3.1'
            or lock['paddleocr'] != '3.7.0' or lock['paddlex'] != '3.7.2'
            or type(lock['modelRevision']) is not str
            or not _HASH.fullmatch(lock['modelRevision'])
            or type(lock['models']) is not list or len(lock['models']) != len(_MODELS)):
        _fail()
    files = _records(lock['files'])
    if any(path.split('/')[0] not in {'python', 'models'} for path in files):
        _fail()
    seen = set()
    for model in lock['models']:
        if (type(model) is not dict or set(model) != {'kind', 'name', 'directory', 'files'}
                or type(model['kind']) is not str or model['kind'] not in _MODELS
                or model['kind'] in seen or model['name'] != _MODELS[model['kind']]
                or model['directory'] != 'models/' + model['name']):
            _fail()
        seen.add(model['kind'])
        records = _records(model['files'])
        prefix = model['directory'] + '/'
        required = {prefix + name for name in ('inference.json', 'inference.yml', 'inference.pdiparams')}
        expected = {path: row for path, row in files.items() if path.startswith(prefix)}
        if (not required.issubset(records) or records != expected
                or any(not path.startswith(prefix) for path in records)):
            _fail()
    if set(path.split('/')[1] for path in files if path.startswith('models/')) != set(_MODELS.values()):
        _fail()
    return lock


def _node(path, *, directory=False):
    info = path.lstat()
    if (stat.S_ISLNK(info.st_mode) or getattr(info, 'st_file_attributes', 0) & 0x400
            or (not stat.S_ISDIR(info.st_mode) if directory else
                not stat.S_ISREG(info.st_mode) or info.st_nlink != 1)):
        _fail()
    return info


def _fingerprint(info):
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns


def _file_digest(path, expected=None, *, read=False):
    before = _node(path)
    if expected is not None and before.st_size != expected['bytes']:
        _fail()
    digest, content = hashlib.sha256(), bytearray() if read else None
    with path.open('rb') as source:
        opened = os.fstat(source.fileno())
        if _fingerprint(opened) != _fingerprint(before):
            _fail()
        while chunk := source.read(1024 * 1024):
            digest.update(chunk)
            if read:
                content.extend(chunk)
                if len(content) > 16 * 1024**2:
                    _fail()
        if _fingerprint(os.fstat(source.fileno())) != _fingerprint(before):
            _fail()
    if _fingerprint(_node(path)) != _fingerprint(before):
        _fail()
    if expected is not None and digest.hexdigest() != expected['sha256']:
        _fail()
    return bytes(content) if read else digest.hexdigest()


def _verify_tree(root, records):
    """Reject every unlisted file, link and changed digest before imports."""
    try:
        expected = _records(records)
        _node(root, directory=True)
        found, pending = {}, [root]
        while pending:
            directory = pending.pop()
            with os.scandir(directory) as entries:
                for entry in entries:
                    path = Path(entry.path)
                    relative = _relative(path.relative_to(root).as_posix())
                    if entry.is_dir(follow_symlinks=False):
                        _node(path, directory=True)
                        pending.append(path)
                    else:
                        _node(path)
                        if relative not in expected or len(found) >= len(expected):
                            _fail()
                        _file_digest(path, expected[relative])
                        found[relative] = True
        if set(found) != set(expected):
            _fail()
    except PaddleError:
        raise
    except (OSError, ValueError, TypeError):
        _fail()


def _native_safe_dir(path):
    text = str(path)
    if text.isascii() or sys.platform != 'win32':
        return text
    try:
        import ctypes
        buf = ctypes.create_unicode_buffer(32768)
        length = ctypes.windll.kernel32.GetShortPathNameW(text, buf, len(buf))
        if 0 < length < len(buf) and buf.value:
            return buf.value
    except Exception:
        pass
    return text


def _model_directories(lock):
    try:
        if not RUNTIME.is_absolute():
            _fail()
        _validate_lock(lock)
        result = {}
        for model in lock['models']:
            path = RUNTIME / model['directory']
            _node(path, directory=True)
            for record in model['files']:
                _file_digest(RUNTIME / record['path'], record)
            result[model['kind']] = _native_safe_dir(path)
        return result
    except PaddleError:
        raise
    except (OSError, ValueError, TypeError):
        _fail()


def _verify_darwin_runtime():
    allowed_executables = {REPO / '.runtime/python/bin/python3', REPO / '.runtime/python/bin/python3.12'}
    if sys.version_info[:2] != (3, 12) or Path(sys.executable).absolute() not in allowed_executables:
        _fail()
    try:
        for path in (REPO, REPO / 'references', LOCK.parent, REPO / '.runtime', RUNTIME):
            _node(path, directory=True)
        lock = _validate_lock(json.loads(_file_digest(LOCK, read=True).decode('utf-8'),
            object_pairs_hook=_unique_object, parse_constant=lambda _: _fail()))
        models = lock['models']
        canonical = json.dumps(models, sort_keys=True, separators=(',', ':')).encode('utf-8')
        if hashlib.sha256(canonical).hexdigest() != lock['modelRevision']:
            _fail()
        # Only the model subtree is shared with the Windows runtime inventory.
        records = [{**row, 'path': row['path'].removeprefix('models/')}
                   for model in models for row in model['files']]
        _verify_tree(RUNTIME / 'models', records)
        return lock
    except (OSError, ValueError, TypeError):
        _fail()


def _verify_runtime():
    if sys.platform == 'darwin':
        return _verify_darwin_runtime()
    if (sys.platform != 'win32' or sys.version_info[:3] != (3, 10, 11)
            or sys.maxsize <= 2**32 or not sys.flags.isolated
            or Path(sys.executable).absolute() != RUNTIME / 'python/python.exe'):
        _fail()
    allowed = {os.path.normcase(str(path)) for path in (REPO / 'python-core', RUNTIME / 'python',
        RUNTIME / 'python/python310.zip', RUNTIME / 'python/Lib', RUNTIME / 'python/Lib/site-packages')}
    if (any(os.path.normcase(str(Path(path).absolute())) not in allowed for path in sys.path)
            or any(name.split('.')[0] in {'paddle', 'paddleocr', 'paddlex', 'numpy', 'cv2',
                'torch', 'transformers', 'mineru', 'mineru_vl_utils'} for name in sys.modules)):
        _fail()
    # Ancestors above the native-pinned installation are unreadable in the
    # AppContainer. Check from the installation boundary down without resolve().
    for path in (REPO, REPO / 'references', REPO / 'references/paddle', REPO / '.runtime', RUNTIME):
        _node(path, directory=True)
    lock = _validate_lock(json.loads(_file_digest(LOCK, read=True).decode('utf-8'),
        object_pairs_hook=_unique_object, parse_constant=lambda _: _fail()))
    _verify_tree(RUNTIME, lock['files'])
    _model_directories(lock)
    return lock


def _network_probe_diagnostic(attempt, outcome, error=None):
    def number(name):
        value = getattr(error, name, None)
        return value if type(value) is int and -2147483648 <= value <= 2147483647 else None
    # stderr is the Host's pre-opened private log, never the framed wire. Do not
    # emit exception text: dependency messages may contain paths or document data.
    print(json.dumps({'event': 'paddle-network-probe', 'attempt': attempt,
        'outcome': outcome, 'errno': number('errno'), 'winerror': number('winerror')},
        separators=(',', ':')), file=sys.stderr, flush=True)


def _require_network_denial():
    if not is_confined_job():
        _network_probe_diagnostic('precondition', 'isolation-unverified')
        raise PaddleError('ISOLATION_REQUIRED')
    if sys.platform == 'darwin':
        # is_confined_job already queried Seatbelt for this exact operation.
        _network_probe_diagnostic('sandbox-check', 'access-denied')
        return
    attempt, failure = 'socket-create', None
    try:
        with socket.socket() as connection:
            attempt = 'socket-configure'
            connection.settimeout(3)
            attempt = 'tcp-connect'
            try:
                connection.connect(('1.1.1.1', 443))
            except OSError as error:
                failure = error
            # A close failure must not be mistaken for a denied connection.
            attempt = 'socket-close'
    except OSError as error:
        failure = error
    else:
        attempt = 'tcp-connect'
    code = getattr(failure, 'winerror', None)
    if code is None:
        code = getattr(failure, 'errno', None)
    outcome = 'connected' if failure is None else 'unrecognized-error'
    if attempt in {'socket-create', 'tcp-connect'} and type(code) is int and code == 10013:
        outcome = 'access-denied'
    elif attempt == 'tcp-connect' and type(code) is int and code in {10050, 10051, 10065}:
        # Explicit network-down/no-route errors are useful only after the real
        # zero-capability AppContainer + Job check; never accept timeouts/refusals.
        outcome = 'offline-unreachable'
    _network_probe_diagnostic(attempt, outcome, failure)
    if outcome not in {'access-denied', 'offline-unreachable'}:
        raise PaddleError('ISOLATION_REQUIRED')


def _install_offline_guards():
    _require_network_denial()
    attempted = []
    def audit(event, _values):
        if event in {'socket.connect', 'socket.connect_ex', 'socket.getaddrinfo',
                'socket.gethostbyname', 'socket.gethostbyaddr', 'socket.getnameinfo',
                'socket.sendto', 'socket.sendmsg', 'urllib.Request'}:
            attempted.append(event)
            raise PermissionError('Fixed local model policy')
        if event in {'socket.bind', 'subprocess.Popen', 'os.system', 'os.exec', 'os.spawn'}:
            raise PermissionError('Fixed local model policy')
    sys.addaudithook(audit)
    # Set before Paddle/PaddleX imports. Native Host fixes cwd to disposable
    # job Temp; no username-derived global cache or model-source fallback.
    os.environ.update(PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK='True',
        PADDLE_PDX_CACHE_HOME=str(Path.cwd() / 'paddlex-cache'),
        PADDLE_HOME=str(Path.cwd() / 'paddle-cache'),
        HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1', HF_HUB_DISABLE_TELEMETRY='1',
        DO_NOT_TRACK='1', CUDA_VISIBLE_DEVICES='', PYTHONDONTWRITEBYTECODE='1',
        OMP_NUM_THREADS='4', FLAGS_use_mkldnn='0')
    return attempted


def _load_client(lock):
    paths = _model_directories(lock)
    from importlib.metadata import version
    import paddle
    import paddleocr
    if (paddle.__version__ != '3.3.1' or paddle.is_compiled_with_cuda()
            or paddleocr.__version__ != '3.7.0' or version('paddlex') != '3.7.2'):
        raise PaddleError('RUNTIME_INTEGRITY')
    previous_cwd = os.getcwd()
    try:
        if sys.platform != 'darwin' and not all(v.isascii() for v in paths.values()):
            os.chdir(str(RUNTIME / 'models'))
            effective = {k: Path(v).name for k, v in paths.items()}
        else:
            effective = paths
        return paddleocr.PaddleOCR(
            text_detection_model_name=_MODELS['det'], text_detection_model_dir=effective['det'],
            text_recognition_model_name=_MODELS['rec'], text_recognition_model_dir=effective['rec'],
            textline_orientation_model_name=_MODELS['cls'], textline_orientation_model_dir=effective['cls'],
            use_doc_orientation_classify=False, use_doc_unwarping=False,
            use_textline_orientation=True, device='cpu', engine='paddle_static',
            enable_mkldnn=False, cpu_threads=4)
    finally:
        os.chdir(previous_cwd)


def initialize(progress):
    global _client
    _client = None
    if not is_confined_job():
        raise PaddleError('ISOLATION_REQUIRED')
    progress('checking', 10)
    try:
        lock = _verify_runtime()
    except PaddleError:
        raise
    except MemoryError:
        raise PaddleError('MEMORY_LIMIT') from None
    except BaseException:
        raise PaddleError('RUNTIME_INTEGRITY') from None
    try:
        attempts = _install_offline_guards()
        progress('loading-model', 40)
        client = _load_client(lock)
        if attempts:
            raise PaddleError('MODEL_LOAD_FAILED')
        _client = client
        return {'engine': 'mineru', 'state': 'ready', 'device': 'cpu',
                'modelRevision': lock['modelRevision'], 'productionReady': True}
    except PaddleError:
        raise
    except MemoryError:
        raise PaddleError('MEMORY_LIMIT') from None
    except BaseException:
        raise PaddleError('MODEL_LOAD_FAILED') from None

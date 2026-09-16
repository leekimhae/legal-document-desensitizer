"""One-job private parser. The only public bytes are strictly framed safe metadata.

Main authorizes the material and pins its ancestry; the worker independently checks
the granted file handle, immutable source digest and fixed internal output layout.
No raw document, pathname, library log or exception enters the protocol channel.
"""
import sys
sys.dont_write_bytecode = True

import hashlib
import json
import os
from pathlib import Path
import queue
import re
import stat
import struct
import threading
import time

# Isolated embedded Python excludes the script directory and ignores PYTHONPATH.
# Only this fixed installation package root is added, never cwd or caller paths.
_CORE_ROOT = str(Path(__file__).absolute().parents[1])
if _CORE_ROOT not in sys.path:
    sys.path.insert(0, _CORE_ROOT)
MAX_INPUT_BYTES = 16 * 1024 * 1024
MAX_OUTPUT_BYTES = 32 * 1024 * 1024
MAX_FRAME_BYTES = 1048576
_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\Z")
_HASH = re.compile(r"[0-9a-f]{64}\Z")
_NATIVE_ID = re.compile(r"[0-9a-f]{8}:[0-9a-f]{16}\Z")
_IDENTITY = {"protocolVersion", "requestId", "caseId", "jobId"}
_ERRORS = {"PROTOCOL_ERROR": "通信协议校验失败。", "INTERNAL_ERROR": "操作未能完成。",
           "CANCELLED": "操作已取消。", "TIMEOUT": "操作已超时。",
           "PDF_ENCRYPTED": "PDF 已加密，无法读取。", "INVALID_PDF": "PDF 文件无效或已损坏。",
           "DOCUMENT_LIMIT_EXCEEDED": "文档超出处理限制。",
           "MARKITDOWN_RUNTIME_INTEGRITY": "MarkItDown 运行环境完整性校验失败。"}
_SAMPLE_ERRORS = frozenset(("PDF_ENCRYPTED", "INVALID_PDF", "DOCUMENT_LIMIT_EXCEEDED",
                            "MARKITDOWN_RUNTIME_INTEGRITY"))


def convert_document(data, format):
    # Import third-party integration only after main has protected all output
    # handles. Import-time logs and failures must be just as private as parsing.
    from desensitizer_core.markitdown_runtime import REPO, activate_runtime, is_confined_job
    if is_confined_job():
        activate_runtime(ancestry_boundary=REPO)
    from desensitizer_core.markitdown_adapter import convert_document as convert
    return convert(data, format)


def sample_pdf_document(data):
    from desensitizer_core.markitdown_runtime import REPO, activate_runtime, is_confined_job
    if is_confined_job():
        activate_runtime(ancestry_boundary=REPO)
    from desensitizer_core.markitdown_adapter import sample_pdf
    return sample_pdf(data)


class ProtocolError(Exception):
    def __init__(self):
        super().__init__("PROTOCOL_ERROR")


class WorkerError(Exception):
    def __init__(self, code="INTERNAL_ERROR"):
        self.code = code if code in _ERRORS else "INTERNAL_ERROR"
        super().__init__(self.code)


def _object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ProtocolError()
        result[key] = value
    return result


def _read_exact(stream, length):
    data = bytearray()
    while len(data) < length:
        chunk = stream.read(length - len(data))
        if not chunk:
            raise ProtocolError()
        data.extend(chunk)
    return bytes(data)


def _uuid(value):
    return type(value) is str and _UUID.fullmatch(value) is not None


def _validate(value):
    if (type(value) is not dict or type(value.get("protocolVersion")) is not int
            or value["protocolVersion"] != 1
            or any(not _uuid(value.get(key)) for key in ("requestId", "jobId", "caseId"))):
        raise ProtocolError()
    if value.get("type") == "cancel":
        if set(value) != _IDENTITY | {"type", "reason"} or value["reason"] not in ("CANCELLED", "TIMEOUT"):
            raise ProtocolError()
    elif value.get("type") == "request":
        if (set(value) != _IDENTITY | {"type", "method", "params", "timeoutMs"}
                or type(value["timeoutMs"]) is not int or not 1 <= value["timeoutMs"] <= 1800000
                or type(value["params"]) is not dict):
            raise ProtocolError()
        params = value["params"]
        if value["method"] == "core.status":
            if params:
                raise ProtocolError()
        elif value["method"] in ("document.convert", "document.pdf-sample"):
            if (set(params) != {"inputPath", "outputPath", "format", "sourceSha256", "inputIdentity", "outputDirectoryIdentity"}
                    or params["format"] not in ("txt", "html", "docx", "pdf")
                    or type(params["sourceSha256"]) is not str or not _HASH.fullmatch(params["sourceSha256"])
                    or any(type(params[key]) is not str or not _NATIVE_ID.fullmatch(params[key])
                           for key in ("inputIdentity", "outputDirectoryIdentity"))
                    or any(type(params[key]) is not str or not 1 <= len(params[key]) <= 32767
                           or "\0" in params[key] for key in ("inputPath", "outputPath"))):
                raise ProtocolError()
            if (value["method"] == "document.pdf-sample"
                    and (params["format"] != "pdf" or Path(params["outputPath"]).name != "pdf-sample.json")):
                raise ProtocolError()
        else:
            raise ProtocolError()
    else:
        raise ProtocolError()
    return value


def read_message(stream):
    try:
        length = struct.unpack(">I", _read_exact(stream, 4))[0]
        if not 1 <= length <= MAX_FRAME_BYTES:
            raise ProtocolError()
        body = _read_exact(stream, length).decode("utf-8", errors="strict")
        def invalid_constant(_):
            raise ProtocolError()
        return _validate(json.loads(body, object_pairs_hook=_object, parse_constant=invalid_constant))
    except (ValueError, TypeError, KeyError, UnicodeError, RecursionError, OSError):
        raise ProtocolError() from None


def _path(raw):
    path = Path(raw)
    if (not path.is_absolute() or any(part in (".", "..") for part in re.split(r"[\\/]", raw))
            or any(re.search(r'[\x00-\x1f<>:"|?*]', part) or part.endswith((".", " "))
                   for part in path.parts[1:])):
        raise WorkerError()
    if os.name == "nt" and not re.fullmatch(r"[A-Za-z]:\\", path.anchor):
        raise WorkerError()
    return path


def _same_path(left, right):
    return os.path.normcase(str(left)) == os.path.normcase(str(right))


def _plain(info, directory=False):
    if (getattr(info, "st_file_attributes", 0) & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400)
            or (not stat.S_ISDIR(info.st_mode) if directory else not stat.S_ISREG(info.st_mode) or info.st_nlink != 1)):
        raise WorkerError()


def _open_verified(path, expected_identity, directory=False):
    """Open only the granted object, never enumerate/read ancestor directories.

    Windows normalized final-name validation detects redirected ancestry. Main's
    checked volume/file identity binds the volume even when DOS volume-name
    resolution is unavailable inside AppContainer. Read-only sharing also pins
    the input identity/content until its bytes have been hashed.
    """
    if os.name == "nt":
        import ctypes
        from ctypes import wintypes
        import msvcrt
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel.CreateFileW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p,
                                      wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
        kernel.CreateFileW.restype = wintypes.HANDLE
        kernel.CloseHandle.argtypes = [wintypes.HANDLE]
        kernel.GetFinalPathNameByHandleW.argtypes = [wintypes.HANDLE, wintypes.LPWSTR, wintypes.DWORD, wintypes.DWORD]
        kernel.GetFinalPathNameByHandleW.restype = wintypes.DWORD
        kernel.GetFileInformationByHandle.argtypes = [wintypes.HANDLE, ctypes.c_void_p]
        handle = kernel.CreateFileW(str(path), 0x80 if directory else 0x80000000,
                                    3 if directory else 1, None, 3,
                                    0x00200000 | (0x02000000 if directory else 0), None)
        if handle == ctypes.c_void_p(-1).value:
            raise WorkerError()
        try:
            # BY_HANDLE_FILE_INFORMATION begins with the file attribute DWORD.
            information = (ctypes.c_byte * 52)()
            if not kernel.GetFileInformationByHandle(handle, information):
                raise WorkerError()
            attributes = ctypes.cast(information, ctypes.POINTER(wintypes.DWORD))[0]
            if attributes & 0x400 or bool(attributes & 0x10) != directory:
                raise WorkerError()
            fields = struct.unpack("<13I", bytes(information))
            actual_identity = f"{fields[7]:08x}:{fields[11]:08x}{fields[12]:08x}"
            if actual_identity != expected_identity:
                raise WorkerError()
            name = ctypes.create_unicode_buffer(32768)
            # VOLUME_NAME_NONE (4) retains FILE_NAME_NORMALIZED (0). Unlike a
            # DOS/volume-GUID query it does not require the blocked Mount Manager.
            # The checked volume serial + file index above prevents a same-name
            # cross-volume redirection from passing this full volume-relative check.
            length = kernel.GetFinalPathNameByHandleW(handle, name, len(name), 4)
            if not 0 < length < len(name) or not _same_path(name.value, str(path)[2:]):
                raise WorkerError()
            descriptor = msvcrt.open_osfhandle(handle, os.O_RDONLY | os.O_BINARY)
            handle = None
        finally:
            if handle is not None:
                kernel.CloseHandle(handle)
    else:
        if not _same_path(path.resolve(strict=True), path):
            raise WorkerError()
        descriptor = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    try:
        info = os.fstat(descriptor)
        _plain(info, directory)
        if os.name != "nt" and f"{info.st_dev:08x}:{info.st_ino:016x}" != expected_identity:
            raise WorkerError()
        return descriptor
    except BaseException:
        os.close(descriptor)
        raise


def prepare_conversion(request, cwd):
    """Return bounded verified bytes; callers never receive original exceptions."""
    try:
        params = request["params"]
        work = _path(str(cwd))
        source, output = _path(params["inputPath"]), _path(params["outputPath"])
        sample = request["method"] == "document.pdf-sample"
        extensions = (".html", ".htm") if params["format"] == "html" else ("." + params["format"],)
        expected_output = work / ('pdf-sample.json' if sample else 'document.md')
        if (work.name != request["jobId"] or work.parent.name != "02_解析中间产物"
                or work.parent.parent.name != request["caseId"] or not _same_path(output, expected_output)
                or source.parent.parent.name != "01_原始材料"
                or not _same_path(source.parent.parent.parent, work.parent.parent)
                or not _uuid(source.parent.name) or not _uuid(source.stem)
                or source.suffix not in extensions or os.path.lexists(output)
                or os.path.lexists(work / 'mineru-request.json') or os.path.lexists(work / 'pdf-sample.json')):
            raise WorkerError()
        directory = _open_verified(work, params["outputDirectoryIdentity"], True)
        os.close(directory)
        descriptor = _open_verified(source, params["inputIdentity"])
        with os.fdopen(descriptor, "rb") as stream:
            before = os.fstat(stream.fileno())
            if not 0 < before.st_size <= MAX_INPUT_BYTES:
                raise WorkerError()
            data = stream.read(MAX_INPUT_BYTES + 1)
            after = os.fstat(stream.fileno())
            if (len(data) != before.st_size or len(data) > MAX_INPUT_BYTES
                    or (before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns)
                    != (after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns)
                    or hashlib.sha256(data).hexdigest() != params["sourceSha256"]):
                raise WorkerError()
        return data
    except (OSError, ValueError, KeyError, TypeError):
        raise WorkerError() from None


class _Control:
    def __init__(self, request):
        self.request = request
        self.deadline = time.monotonic() + request["timeoutMs"] / 1000
        self.lock = threading.Lock()
        self.cancel_event = threading.Event()
        self.reason = None
        self.terminal = False

    def check(self):
        if self.reason:
            raise WorkerError(self.reason)
        if time.monotonic() >= self.deadline:
            raise WorkerError("TIMEOUT")

    def read_controls(self, stream):
        cancelled = False
        try:
            while True:
                message = read_message(stream)
                with self.lock:
                    if self.terminal:
                        return
                    if (message["type"] != "cancel" or cancelled
                            or any(message[key] != self.request[key] for key in _IDENTITY)):
                        self.reason = "PROTOCOL_ERROR"
                        self.cancel_event.set()
                        return
                    cancelled = True
                    self.reason = message["reason"]
                    self.cancel_event.set()
        except BaseException:
            with self.lock:
                if not self.terminal and self.reason is None:
                    self.reason = "PROTOCOL_ERROR"
                    self.cancel_event.set()


def _commit(data, cwd, control, filename='document.md'):
    if filename not in ('document.md', 'mineru-request.json', 'pdf-sample.json'):
        raise WorkerError()
    directory = _open_verified(cwd, control.request["params"]["outputDirectoryIdentity"], True)
    temporary = cwd / ("." + control.request["requestId"] + ".tmp")
    created = False
    try:
        with temporary.open("xb") as stream:
            created = True
            for offset in range(0, len(data), 65536):
                control.check()
                stream.write(data[offset:offset + 65536])
            stream.flush()
            os.fsync(stream.fileno())
        with control.lock:
            control.check()
            output = cwd / filename
            if os.name == "nt":
                os.rename(temporary, output)  # Windows rename fails if destination exists.
            else:
                os.link(temporary, output)  # Atomic no-replace publication on POSIX.
                temporary.unlink()
            control.terminal = True
    finally:
        if created:
            try:
                temporary.unlink(missing_ok=True)
            except OSError:
                pass
        os.close(directory)


def run_worker(input_stream, output_stream, cwd):
    try:
        request = read_message(input_stream)
        if request["type"] != "request":
            raise ProtocolError()
    except BaseException:
        return 2
    sequence = 0
    def emit(kind, **payload):
        nonlocal sequence
        sequence += 1
        body = json.dumps({**{key: request[key] for key in _IDENTITY}, "type": kind,
                           "sequence": sequence, **payload}, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        output_stream.write(struct.pack(">I", len(body)) + body)
        output_stream.flush()
    control = _Control(request)
    threading.Thread(target=control.read_controls, args=(input_stream,), daemon=True).start()
    try:
        emit("progress", stage="starting", percent=0)
        control.check()
        emit("progress", stage="checking", percent=10)
        if request["method"] == "core.status":
            with control.lock:
                control.check()
                control.terminal = True
            emit("result", result={"core": "ready"})
            return 0
        completed = queue.Queue(maxsize=1)
        def convert():
            try:
                data = prepare_conversion(request, cwd)
                control.check()
                completed.put(("prepared", None))
                if request['method'] == 'document.pdf-sample':
                    filename = 'pdf-sample.json'
                    sampled = sample_pdf_document(data)
                    markdown = (json.dumps(sampled, ensure_ascii=True, separators=(',', ':')) + '\n').encode('utf-8')
                else:
                    result = convert_document(data, request["params"]["format"])
                    handoff = getattr(result, 'mineru_request', None)
                    filename = 'mineru-request.json' if handoff else 'document.md'
                    if handoff:
                        if request['params']['format'] != 'pdf':
                            raise WorkerError()
                        handoff = {**handoff, 'workspaceId': request['caseId'], 'jobId': request['jobId'],
                                   'materialId': Path(request['params']['inputPath']).stem}
                        markdown = (json.dumps(handoff, ensure_ascii=True, separators=(',', ':')) + '\n').encode('utf-8')
                    else:
                        markdown = result.markdown.encode("utf-8")
                if len(markdown) > MAX_OUTPUT_BYTES:
                    raise WorkerError()
                completed.put(("result", (filename, markdown)))
            except BaseException as error:
                try:
                    candidate = getattr(error, "code", None)
                    allowed = type(candidate) is str and candidate in _SAMPLE_ERRORS
                except BaseException:
                    candidate, allowed = None, False
                code = candidate if request['method'] == 'document.pdf-sample' and allowed else "INTERNAL_ERROR"
                completed.put(("error", code))
        threading.Thread(target=convert, daemon=True).start()
        while True:
            control.check()
            try:
                kind, value = completed.get(timeout=0.01)
            except queue.Empty:
                continue
            control.check()
            if kind == "prepared":
                emit("progress", stage="sampling" if request['method'] == 'document.pdf-sample' else "converting", percent=20)
            elif kind == "error":
                raise WorkerError(value)
            else:
                filename, content = value
                if request['method'] == 'document.pdf-sample':
                    emit("progress", stage="writing", percent=90)
                _commit(content, Path(cwd), control, filename)
                emit("result", result={"output": filename, "sha256": hashlib.sha256(content).hexdigest(),
                                       "bytes": len(content), "sourceSha256": request["params"]["sourceSha256"]})
                return 0
    except BaseException as error:
        with control.lock:
            control.terminal = True
            code = error.code if isinstance(error, WorkerError) else "INTERNAL_ERROR"
        try:
            emit("error", error={"code": code, "message": _ERRORS[code]})
        except BaseException:
            pass
        return 2


def main():
    # Protect the real wire before a converter can write to Python streams, CRT
    # descriptors or Win32 standard handles. Reader is unbuffered: a blocked daemon
    # never holds sys.stdin's buffered lock during interpreter finalization.
    protocol = os.dup(1)
    null = os.open(os.devnull, os.O_WRONLY)
    os.dup2(null, 1)
    os.dup2(null, 2)
    if os.name == "nt":
        import ctypes
        import msvcrt
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel.SetStdHandle.argtypes = [ctypes.c_ulong, ctypes.c_void_p]
        kernel.SetStdHandle(ctypes.c_ulong(-11), msvcrt.get_osfhandle(1))
        kernel.SetStdHandle(ctypes.c_ulong(-12), msvcrt.get_osfhandle(2))
    os.close(null)
    with os.fdopen(protocol, "wb", buffering=0) as output:
        if len(sys.argv) != 1:
            return 2
        # Keep this object alive in the reader thread. Closing a CRT pipe while
        # another thread blocks in read can itself block on Windows. Process exit
        # owns descriptor cleanup, including when stdin deliberately remains open.
        source = os.fdopen(os.dup(0), "rb", buffering=0)
        return run_worker(source, output, Path.cwd())


if __name__ == "__main__":
    try:
        code = main()
    except BaseException:
        code = 2
    os._exit(code)

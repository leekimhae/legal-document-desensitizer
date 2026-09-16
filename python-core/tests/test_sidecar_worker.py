"""Synthetic documents and real pipe subprocesses exercise the private worker."""
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
import uuid

sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "python-core"))
WORKER = REPO / "python-core/desensitizer_core/sidecar_worker.py"
SENTINEL = "SYNTHETIC_PRIVATE_SENTINEL_不要公开"


def native_identity(path):
    if os.name != "nt":
        info = path.stat()
        return f"{info.st_dev:08x}:{info.st_ino:016x}"
    import ctypes
    from ctypes import wintypes
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateFileW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p,
                                  wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
    kernel.CreateFileW.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel.GetFileInformationByHandle.argtypes = [wintypes.HANDLE, ctypes.c_void_p]
    handle = kernel.CreateFileW(str(path), 0x80, 7, None, 3, 0x02000000, None)
    if handle == ctypes.c_void_p(-1).value:
        raise OSError("synthetic identity open failed")
    try:
        data = (ctypes.c_byte * 52)()
        if not kernel.GetFileInformationByHandle(handle, data):
            raise OSError("synthetic identity read failed")
        fields = struct.unpack("<13I", bytes(data))
        return f"{fields[7]:08x}:{fields[11]:08x}{fields[12]:08x}"
    finally:
        kernel.CloseHandle(handle)


def frame(value):
    body = value if isinstance(value, bytes) else json.dumps(value, ensure_ascii=False).encode("utf-8")
    return struct.pack(">I", len(body)) + body


def messages(data):
    result = []
    while data:
        if len(data) < 4:
            raise AssertionError("partial header")
        length = struct.unpack(">I", data[:4])[0]
        if not 0 < length <= 1048576 or len(data) < length + 4:
            raise AssertionError("invalid frame")
        result.append(json.loads(data[4:4 + length]))
        data = data[length + 4:]
    return result


class WorkerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.case_id, self.job_id = str(uuid.uuid4()), str(uuid.uuid4())
        self.case = Path(self.temp.name) / self.case_id
        self.work = self.case / "02_解析中间产物" / self.job_id
        self.work.mkdir(parents=True)
        self.source = self.case / "01_原始材料" / str(uuid.uuid4()) / (str(uuid.uuid4()) + ".txt")
        self.source.parent.mkdir(parents=True)
        self.source.write_text(SENTINEL, encoding="utf-8")
        self.request = dict(protocolVersion=1, type="request", requestId=str(uuid.uuid4()),
                            jobId=self.job_id, caseId=self.case_id, method="document.convert",
                            params=dict(inputPath=str(self.source), outputPath=str(self.work / "document.md"),
                                        inputIdentity=native_identity(self.source), outputDirectoryIdentity=native_identity(self.work),
                                        format="txt", sourceSha256=hashlib.sha256(self.source.read_bytes()).hexdigest()),
                            timeoutMs=30000)

    def start(self, extra=(), command=None):
        process = subprocess.Popen(command or [sys.executable, "-I", "-B", str(WORKER), *extra],
                                   cwd=self.work, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        def cleanup():
            if process.poll() is None:
                process.kill()
            process.wait(timeout=5)
            for stream in (process.stdin, process.stdout, process.stderr):
                stream.close()
        self.addCleanup(cleanup)
        return process

    def complete(self, request=None, raw=None):
        process = self.start()
        process.stdin.write(raw if raw is not None else frame(request or self.request))
        process.stdin.flush()
        process.wait(timeout=30)
        stdout, stderr = process.stdout.read(), process.stderr.read()
        self.assertEqual(stderr, b"")
        self.assertNotIn(SENTINEL.encode(), stdout)
        return process.returncode, messages(stdout)

    def worker(self):
        self.assertTrue(WORKER.is_file(), "controlled protocol worker is not implemented")
        from desensitizer_core import sidecar_worker
        return sidecar_worker

    def test_worker_entrypoint_exists(self):
        self.assertTrue(WORKER.is_file(), "controlled protocol worker is not implemented")

    def test_pdf_scan_creates_only_durable_mineru_request_and_metadata(self):
        source = self.source.with_suffix('.pdf')
        data = (REPO / 'tests/fixtures/T03.4/mixed-pages.pdf').read_bytes()
        source.write_bytes(data)
        request = {**self.request, 'params': {**self.request['params'], 'format': 'pdf', 'inputPath': str(source),
                   'inputIdentity': native_identity(source), 'sourceSha256': hashlib.sha256(data).hexdigest()}}
        code, output = self.complete(request)
        self.assertEqual(code, 0, output)
        result = output[-1]['result']
        self.assertEqual(result['output'], 'mineru-request.json')
        self.assertEqual([p.name for p in self.work.iterdir()], ['mineru-request.json'])
        contents = (self.work / 'mineru-request.json').read_bytes()
        self.assertEqual(result['sha256'], hashlib.sha256(contents).hexdigest())
        record = json.loads(contents)
        self.assertEqual(record['materialId'], source.stem)
        self.assertEqual(record['jobId'], self.job_id)
        self.assertEqual(record['workspaceId'], self.case_id)
        self.assertEqual(record['state'], 'pending-runtime')
        self.assertEqual(record['quality']['pageCount'], 2)
        self.assertNotIn('Local PDF evidence', json.dumps(output) + contents.decode())

    def test_pdf_sample_creates_only_strict_metadata_and_digest_result(self):
        source = self.source.with_suffix('.pdf')
        data = (REPO / 'tests/fixtures/T03.4/mixed-pages.pdf').read_bytes()
        source.write_bytes(data)
        request = {**self.request, 'method': 'document.pdf-sample',
                   'params': {**self.request['params'], 'format': 'pdf', 'inputPath': str(source),
                              'outputPath': str(self.work / 'pdf-sample.json'),
                              'inputIdentity': native_identity(source),
                              'sourceSha256': hashlib.sha256(data).hexdigest()}}
        code, output = self.complete(request)
        self.assertEqual(code, 0, output)
        self.assertEqual([message['stage'] for message in output[:-1]], ['starting', 'checking', 'sampling', 'writing'])
        result = output[-1]['result']
        self.assertEqual(result['output'], 'pdf-sample.json')
        self.assertEqual([path.name for path in self.work.iterdir()], ['pdf-sample.json'])
        contents = (self.work / 'pdf-sample.json').read_bytes()
        self.assertEqual(result['sha256'], hashlib.sha256(contents).hexdigest())
        sample = json.loads(contents)
        self.assertEqual(sample['sourceSha256'], request['params']['sourceSha256'])
        self.assertEqual(sample['preferredEngine'], 'mineru')
        self.assertEqual([page['page'] for page in sample['pages']], sample['samplePages'])
        self.assertEqual(sample['reasons'], sorted({reason for page in sample['pages'] for reason in page['reasons']}))
        self.assertNotIn('Local PDF evidence', json.dumps(output) + contents.decode())
        self.assertNotIn(str(source), json.dumps(output) + contents.decode())

    def test_pdf_sample_preserves_only_allowlisted_error_codes(self):
        worker = self.worker()
        source = self.source.with_suffix('.pdf')
        source.write_bytes(b'%PDF-synthetic-error-fixture')
        request = {**self.request, 'method': 'document.pdf-sample',
                   'params': {**self.request['params'], 'format': 'pdf', 'inputPath': str(source),
                              'outputPath': str(self.work / 'pdf-sample.json'),
                              'inputIdentity': native_identity(source),
                              'sourceSha256': hashlib.sha256(source.read_bytes()).hexdigest()}}
        expected = {
            'PDF_ENCRYPTED': 'PDF 已加密，无法读取。',
            'INVALID_PDF': 'PDF 文件无效或已损坏。',
            'DOCUMENT_LIMIT_EXCEEDED': '文档超出处理限制。',
            'MARKITDOWN_RUNTIME_INTEGRITY': 'MarkItDown 运行环境完整性校验失败。',
        }
        class SampleError(Exception):
            def __init__(self, code, detail=SENTINEL):
                self.code = code
                super().__init__(detail)
        cases = [(SampleError(code, SENTINEL + str(source)), code, message) for code, message in expected.items()]
        cases.append((RuntimeError(SENTINEL + str(source)), 'INTERNAL_ERROR', '操作未能完成。'))
        for failure, code, message in cases:
            release = threading.Event()
            class HoldingPipe:
                def __init__(inner): inner.data = io.BytesIO(frame(request))
                def read(inner, count):
                    chunk = inner.data.read(count)
                    if chunk: return chunk
                    release.wait(2)
                    return b''
            output = io.BytesIO()
            try:
                with self.subTest(code=code), patch.object(worker, 'sample_pdf_document', side_effect=failure):
                    status = worker.run_worker(HoldingPipe(), output, self.work)
                self.assertEqual(status, 2)
                terminal = messages(output.getvalue())[-1]
                self.assertEqual(terminal['error'], {'code': code, 'message': message})
                self.assertNotIn(SENTINEL, json.dumps(terminal))
                self.assertNotIn(str(source), json.dumps(terminal))
            finally:
                release.set()

    def test_cancelled_mineru_commit_leaves_no_request(self):
        worker = self.worker(); control = worker._Control(self.request)
        def cancel(_): control.reason = 'CANCELLED'
        with patch.object(worker.os, 'fsync', side_effect=cancel):
            with self.assertRaises(worker.WorkerError):
                worker._commit(b'{}', self.work, control, 'mineru-request.json')
        self.assertEqual(list(self.work.iterdir()), [])

    def test_real_status_preserves_old_result_and_exits_with_stdin_open(self):
        request = {**self.request, "method": "core.status", "params": {}}
        code, output = self.complete(request)
        self.assertEqual(code, 0)
        self.assertEqual(output[-1]["result"], {"core": "ready"})
        self.assertEqual([m["sequence"] for m in output], list(range(1, len(output) + 1)))

    def test_real_conversion_writes_private_markdown_and_only_digest_result(self):
        code, output = self.complete()
        self.assertEqual(code, 0, output)
        result = output[-1]["result"]
        content = (self.work / "document.md").read_bytes()
        self.assertIn(SENTINEL.encode(), content)
        self.assertEqual(result, dict(output="document.md", sha256=hashlib.sha256(content).hexdigest(),
                                      bytes=len(content), sourceSha256=self.request["params"]["sourceSha256"]))
        self.assertEqual([m["stage"] for m in output[:-1]], ["starting", "checking", "converting"])

    def test_imported_htm_extension_uses_the_html_converter(self):
        source = self.source.with_suffix(".htm")
        source.write_text("<p>Imported HTM evidence</p>", encoding="utf-8")
        request = {**self.request, "params": {**self.request["params"], "format": "html",
                   "inputPath": str(source), "inputIdentity": native_identity(source), "sourceSha256": hashlib.sha256(source.read_bytes()).hexdigest()}}
        code, output = self.complete(request)
        self.assertEqual(code, 0, output)
        self.assertIn("Imported HTM evidence", (self.work / "document.md").read_text("utf-8"))

    def test_strict_schema_rejects_nested_duplicates_extra_fields_bad_identity_and_constants(self):
        worker = self.worker()
        valid = json.dumps(self.request).encode()
        malformed = [valid.replace(b'"protocolVersion": 1', b'"protocolVersion": 1, "protocolVersion": 1'),
                     valid.replace(b'"format": "txt"', b'"format": "txt", "format": "txt"'),
                     b'\xff', b'\xef\xbb\xbf' + valid]
        for change in ({"extra": SENTINEL}, {"protocolVersion": True}, {"protocolVersion": 2},
                       {"requestId": self.request["requestId"].upper()}, {"jobId": str(uuid.uuid1())},
                       {"timeoutMs": True}, {"timeoutMs": 0}, {"timeoutMs": 1800001},
                       {"method": "shell.run"}, {"params": {**self.request["params"], "client": SENTINEL}}):
            malformed.append(json.dumps({**self.request, **change}).encode())
        for raw in malformed:
            with self.subTest(raw=raw[:30]), self.assertRaises(worker.ProtocolError):
                worker.read_message(io.BytesIO(frame(raw)))
        sample = {**self.request, 'method': 'document.pdf-sample',
                  'params': {**self.request['params'], 'format': 'pdf',
                             'inputPath': str(self.source.with_suffix('.pdf')),
                             'outputPath': str(self.work / 'pdf-sample.json')}}
        self.assertEqual(worker.read_message(io.BytesIO(frame(sample))), sample)
        for params in ({**sample['params'], 'format': 'txt'},
                       {**sample['params'], 'outputPath': str(self.work / 'document.md')},
                       {**sample['params'], 'content': SENTINEL}):
            with self.assertRaises(worker.ProtocolError):
                worker.read_message(io.BytesIO(frame({**sample, 'params': params})))

    def test_frames_reject_zero_oversized_truncated_header_and_body(self):
        worker = self.worker()
        for raw in (b"", b"\0", struct.pack(">I", 0), struct.pack(">I", 1048577), struct.pack(">I", 9) + b"{}"):
            with self.subTest(raw=raw), self.assertRaises(worker.ProtocolError):
                worker.read_message(io.BytesIO(raw))
        class Fragmented(io.BytesIO):
            def read(self, count=-1):
                return super().read(min(count, 1))
        self.assertEqual(worker.read_message(Fragmented(frame(self.request))), self.request)

    def test_wrong_hash_outside_input_wrong_job_and_existing_output_fail_closed(self):
        worker = self.worker()
        bad = [dict(sourceSha256="0" * 64), dict(inputIdentity="00000000:0000000000000000"),
               dict(inputIdentity="00000000:" + self.request["params"]["inputIdentity"].split(":")[1]),
               dict(inputIdentity=self.request["params"]["inputIdentity"].split(":")[0] + ":0000000000000000"),
               dict(outputDirectoryIdentity="00000000:0000000000000000"), dict(inputPath=str(Path(self.temp.name) / "secret.txt")),
               dict(outputPath=str(self.work / "else.md"))]
        for change in bad:
            with self.subTest(change=change), self.assertRaises(worker.WorkerError):
                worker.prepare_conversion({**self.request, "params": {**self.request["params"], **change}}, self.work)
        with self.assertRaises(worker.WorkerError):
            worker.prepare_conversion({**self.request, "jobId": str(uuid.uuid4())}, self.work)
        (self.work / "document.md").write_bytes(b"KEEP")
        code, output = self.complete()
        self.assertNotEqual(code, 0)
        self.assertEqual(output[-1]["type"], "error")
        self.assertEqual((self.work / "document.md").read_bytes(), b"KEEP")

    def test_hardlinked_input_is_denied(self):
        worker = self.worker()
        os.link(self.source, self.source.with_suffix(".alias"))
        with self.assertRaises(worker.WorkerError):
            worker.prepare_conversion(self.request, self.work)

    def test_oversized_input_is_rejected_without_loading_it(self):
        worker = self.worker()
        with self.source.open("r+b") as stream:
            stream.truncate(16 * 1024 * 1024 + 1)
        with self.assertRaises(worker.WorkerError):
            worker.prepare_conversion(self.request, self.work)

    def test_symlink_or_junction_source_is_rejected(self):
        worker = self.worker()
        target = self.source.with_suffix(".real")
        self.source.rename(target)
        try:
            self.source.symlink_to(target)
        except OSError as error:
            if getattr(error, "winerror", None) == 1314:
                # Junctions exercise redirected ancestry without requiring the
                # developer-mode symlink privilege on this Windows runner.
                target.rename(self.source)
                batch = self.source.parent
                destination = Path(self.temp.name) / "synthetic-junction-target"
                batch.rename(destination)
                created = subprocess.run(["cmd.exe", "/d", "/c", "mklink", "/J", str(batch), str(destination)],
                                         capture_output=True, check=False)
                self.assertEqual(created.returncode, 0, "synthetic junction creation failed")
            else:
                raise
        with self.assertRaises(worker.WorkerError):
            worker.prepare_conversion(self.request, self.work)

    def test_atomic_commit_cancellation_removes_temporary_and_never_publishes(self):
        worker = self.worker()
        control = worker._Control(self.request)
        def cancel_before_publish(_):
            control.reason = "CANCELLED"
            control.cancel_event.set()
        with patch.object(worker.os, "fsync", side_effect=cancel_before_publish):
            with self.assertRaises(worker.WorkerError):
                worker._commit(SENTINEL.encode(), self.work, control)
        self.assertEqual(list(self.work.iterdir()), [])

    def test_atomic_commit_preserves_output_created_during_conversion(self):
        worker = self.worker()
        control = worker._Control(self.request)
        def competing_writer(_):
            (self.work / "document.md").write_bytes(b"KEEP")
        with patch.object(worker.os, "fsync", side_effect=competing_writer):
            with self.assertRaises(OSError):
                worker._commit(SENTINEL.encode(), self.work, control)
        self.assertEqual((self.work / "document.md").read_bytes(), b"KEEP")
        self.assertEqual([p.name for p in self.work.iterdir()], ["document.md"])

    def test_atomic_commit_rejects_a_replaced_output_directory_identity(self):
        worker = self.worker()
        control = worker._Control(self.request)
        self.work.rename(self.work.with_name(str(uuid.uuid4())))
        self.work.mkdir()
        with self.assertRaises(worker.WorkerError):
            worker._commit(SENTINEL.encode(), self.work, control)
        self.assertEqual(list(self.work.iterdir()), [])

    def test_runtime_boundary_cannot_be_claimed_by_an_unconfined_caller(self):
        from desensitizer_core import markitdown_runtime as runtime
        with self.assertRaises(runtime.RuntimeIntegrityError):
            runtime.activate_runtime(ancestry_boundary=runtime.REPO)

    def test_runtime_boundary_rejects_any_non_installation_root(self):
        from desensitizer_core import markitdown_runtime as runtime
        with patch.object(runtime, "is_confined_job", return_value=True):
            with self.assertRaises(runtime.RuntimeIntegrityError):
                runtime.activate_runtime(ancestry_boundary=self.work)

    def test_four_formats_in_real_subprocesses(self):
        spec = importlib.util.spec_from_file_location("synthetic_adapter_fixtures", REPO / "python-core/tests/test_markitdown_adapter.py")
        fixtures = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(fixtures)
        docx, pdf = fixtures.docx, fixtures.pdf
        for format_name, data in (("docx", docx()), ("html", b"<p>Local HTML evidence</p>"), ("pdf", pdf())):
            with self.subTest(format=format_name):
                source = self.source.with_suffix("." + format_name)
                source.write_bytes(data)
                request = {**self.request, "params": {**self.request["params"], "format": format_name,
                           "inputPath": str(source), "inputIdentity": native_identity(source), "sourceSha256": hashlib.sha256(data).hexdigest()}}
                code, output = self.complete(request)
                self.assertEqual(code, 0, output)
                self.assertGreater(output[-1]["result"]["bytes"], 0)
                (self.work / "document.md").unlink()

    def test_cancellation_and_deadline_interrupt_slow_conversion_without_output(self):
        worker = self.worker()
        for reason in ("CANCELLED", "TIMEOUT"):
            entered, release = threading.Event(), threading.Event()
            class Pipe:
                def __init__(inner):
                    inner.first = io.BytesIO(frame({**self.request, "timeoutMs": 30 if reason == "TIMEOUT" else 1000}))
                    inner.control = io.BytesIO(frame({k: self.request[k] for k in ("protocolVersion", "requestId", "jobId", "caseId")} |
                                                   dict(type="cancel", reason=reason)))
                def read(inner, count):
                    data = inner.first.read(count)
                    if data:
                        return data
                    entered.wait(2)
                    if reason == "TIMEOUT":
                        release.wait(2)
                    data = inner.control.read(count)
                    if data:
                        return data
                    release.wait(2)
                    return b""
            def slow(data, format):
                entered.set()
                release.wait(2)
                return type("Result", (), {"markdown": SENTINEL})()
            output = io.BytesIO()
            try:
                with patch.object(worker, "convert_document", side_effect=slow):
                    start = time.monotonic()
                    code = worker.run_worker(Pipe(), output, self.work)
                self.assertLess(time.monotonic() - start, 1)
                self.assertNotEqual(code, 0)
                self.assertEqual(messages(output.getvalue())[-1]["error"]["code"], reason)
                self.assertFalse((self.work / "document.md").exists())
            finally:
                release.set()

    def probe(self, mode):
        return self.start(command=[sys.executable, "-I", "-B", str(REPO / "python-core/tests/sidecar_synthetic_probe.py"), mode])

    def test_real_subprocess_suppresses_print_logging_raw_fd_and_win32_output(self):
        process = self.probe("noise")
        process.stdin.write(frame(self.request))
        process.stdin.flush()
        process.wait(timeout=5)
        output, stderr = process.stdout.read(), process.stderr.read()
        self.assertNotIn(SENTINEL.encode(), output + stderr)
        self.assertEqual(stderr, b"")
        self.assertEqual(messages(output)[-1]["error"]["code"], "INTERNAL_ERROR")
        self.assertNotEqual(process.returncode, 0)

    def test_real_subprocess_cancel_timeout_wrong_identity_duplicate_and_eof(self):
        for scenario in ("cancel", "timeout", "wrong_identity", "duplicate", "eof"):
            with self.subTest(scenario=scenario):
                process = self.probe("slow")
                request = {**self.request, "timeoutMs": 100 if scenario == "timeout" else 30000}
                process.stdin.write(frame(request))
                process.stdin.flush()
                # Observe conversion has begun; this proves interruption of a
                # running converter, not merely cancellation before dispatch.
                beginning = [read_wire(process.stdout) for _ in range(3)]
                self.assertEqual(beginning[-1]["stage"], "converting")
                start = time.monotonic()
                if scenario == "eof":
                    process.stdin.close()
                elif scenario != "timeout":
                    cancel = {k: self.request[k] for k in ("protocolVersion", "requestId", "jobId", "caseId")}
                    cancel.update(type="cancel", reason="CANCELLED")
                    if scenario == "wrong_identity":
                        cancel["caseId"] = str(uuid.uuid4())
                    process.stdin.write(frame(request if scenario == "duplicate" else cancel))
                    process.stdin.flush()
                process.wait(timeout=2)
                self.assertLess(time.monotonic() - start, 1.5)
                output, stderr = process.stdout.read(), process.stderr.read()
                terminal = messages(output)
                self.assertEqual(len(terminal), 1)
                expected = {"cancel": "CANCELLED", "timeout": "TIMEOUT"}.get(scenario, "PROTOCOL_ERROR")
                self.assertEqual(terminal[0]["error"]["code"], expected)
                self.assertEqual(terminal[0]["sequence"], 4)
                self.assertEqual(stderr, b"")
                self.assertFalse((self.work / "document.md").exists())
                self.assertEqual(list(self.work.iterdir()), [])

    def test_real_invalid_frames_and_extra_arguments_are_silent_failures(self):
        for raw in (b"\0\0\0\0", struct.pack(">I", 1048577), frame(b"\xff"), b"\0\0", frame(self.request)[:-3]):
            with self.subTest(raw=raw[:8]):
                process = self.start()
                stdout, stderr = process.communicate(raw, timeout=5)
                self.assertNotEqual(process.returncode, 0)
                self.assertEqual((stdout, stderr), (b"", b""))
        process = self.start(extra=("--log-path=" + SENTINEL,))
        stdout, stderr = process.communicate(timeout=5)
        self.assertNotEqual(process.returncode, 0)
        self.assertEqual((stdout, stderr), (b"", b""))


def read_wire(stream):
    header = stream.read(4)
    if len(header) != 4:
        raise AssertionError("worker closed before expected frame")
    size = struct.unpack(">I", header)[0]
    return json.loads(stream.read(size))


if __name__ == "__main__":
    unittest.main()

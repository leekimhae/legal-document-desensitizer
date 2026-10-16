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

# The name the seal's envelope travels under is the worker's to define, and this
# file imports it rather than spelling it a second time: a rename that left the
# test asserting a path nothing writes would be a red test about a name, not
# about the product.
from desensitizer_core.sidecar_worker import ENVELOPE_PRODUCT_NAME  # noqa: E402

MAPPING_PATH = ("03_实体与映射", "mapping.json")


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

    def start(self, extra=(), command=None, cwd=None):
        process = subprocess.Popen(command or [sys.executable, "-I", "-B", str(WORKER), *extra],
                                   cwd=cwd or self.work, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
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

    def test_agent_material_reads_only_bound_document_without_pointer(self):
        worker = self.worker()
        release_id, document_id = str(uuid.uuid4()), str(uuid.uuid4())
        relative = 'documents/%s.md' % document_id
        document = self.case / '02_Agent脱敏材料' / 'versions' / release_id / 'documents' / (document_id + '.md')
        document.parent.mkdir(parents=True)
        body = '# 安全标题\n\n第一段\n第二行\n'
        document.write_text(body, encoding='utf-8')
        raw = document.read_bytes()
        params = {'filePath': str(document), 'fileIdentity': native_identity(document),
                  'relativePath': relative, 'sourceSha256': hashlib.sha256(raw).hexdigest(),
                  'sourceBytes': len(raw), 'releaseId': release_id}
        request = {**self.request, 'method': 'agent.read-material', 'params': params}
        self.assertEqual(worker._validate(request), request)
        result = worker._bound_agent_material(request)
        self.assertEqual(result['engine'], 'agent')
        self.assertEqual(result['operation'], 'read-material')
        self.assertEqual(result['material']['documentId'], document_id)
        self.assertEqual(result['material']['path'], relative)
        self.assertEqual(result['material']['heading'], '安全标题')
        self.assertEqual(result['headingOrigin'], 'markdown')
        self.assertEqual(result['material']['paragraphs'], ['第一段\n第二行'])
        self.assertNotIn(str(document), json.dumps(result, ensure_ascii=False))
        selected = (Path(self.temp.name) / 'lawyer-selected-root' /
                    '02_Agent脱敏材料' / 'versions' / release_id /
                    'documents' / (document_id + '.md'))
        selected.parent.mkdir(parents=True)
        selected.write_bytes(raw)
        selected_params = {**params, 'filePath': str(selected),
                           'fileIdentity': native_identity(selected)}
        self.assertEqual(worker._bound_agent_material({**request,
                         'params': selected_params})['material'], result['material'])
        code, events = self.complete(request)
        self.assertEqual(code, 0, events)
        self.assertEqual(events[-1]['result'], result)
        for patch in ({'relativePath': 'current.json'},
                      {'relativePath': '../current.json'},
                      {'releaseId': str(uuid.uuid4())},
                      {'filePath': str(self.source)},
                      {'fileIdentity': '00000000:0000000000000000'},
                      {'sourceSha256': 'a' * 64},
                      {'sourceBytes': len(raw) + 1}):
            with self.subTest(patch=patch):
                with self.assertRaises((worker.ProtocolError, worker.EngineError,
                                        worker.WorkerError)):
                    worker._bound_agent_material({**request, 'params': {**params, **patch}})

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

    # ---- The secret frame -------------------------------------------------
    # A passphrase travels on the same stdin the JSON frames use, in a shape
    # that is not JSON, and its sender is told only what it must not do (no
    # argument list, no environment, no temporary file) - never that it has to
    # wait for the request to be written first.  So both orders are legal, and
    # the tests below are the two of them plus the ways a delivery can be
    # wrong.  What they are *not* allowed to do is pass because the reader was
    # loosened: each refusal is asserted by its own code.

    PASSPHRASE = b"synthetic-passphrase-not-a-real-one"

    def secret_frame(self, secret=None, salt=bytes(8), label=b"SEN1", declared=None):
        body = secret if secret is not None else self.PASSPHRASE
        inner = struct.pack(">I", len(body) if declared is None else declared)
        return frame(label + salt + inner + body)

    def seal_request(self, case_root, output, envelope_salt_hex, timeout=30000):
        """A `vault-seal` request the worker can accept on shape alone.

        The record is a synthetic one in an implemented category: an empty
        record list is refused by the vault itself, and a test about frame order
        must fail for frame-order reasons or not at all.
        """
        from desensitizer_core.sensitive import vault
        return dict(protocolVersion=1, type="request", requestId=str(uuid.uuid4()),
                    jobId=self.job_id, caseId=self.case_id, method="sensitive.vault-seal",
                    params=dict(inputPath=str(case_root), outputPath=str(output),
                                inputIdentity=native_identity(case_root),
                                outputDirectoryIdentity=native_identity(output),
                                format="txt", sourceSha256=hashlib.sha256(b"{}").hexdigest(),
                                input={"records": [{"token": "[电话#1]",
                                                    "categoryId": vault.LINKED_CATEGORIES[0],
                                                    "values": ["13800138000"]}],
                                       "envelopeSaltHex": envelope_salt_hex}),
                    timeoutMs=timeout)

    def seal_case(self):
        """A case root with its own output directory, and a salt record on disk.

        The record is written because a seal without one is refused before the
        passphrase is ever looked at, and these tests are about the passphrase.
        """
        from desensitizer_core.sensitive import passphrase
        root = Path(self.temp.name) / ("seal-" + str(uuid.uuid4()))
        output = root / "02_解析中间产物" / str(uuid.uuid4())
        output.mkdir(parents=True)
        (root / "03_实体与映射").mkdir(parents=True, exist_ok=True)
        envelope_salt_hex = "ab" * 16
        record = passphrase.salt_record(bytes.fromhex("cd" * 16))
        (root / passphrase.salt_file_relative()).write_bytes(passphrase.salt_file_bytes(record))
        return root, output, envelope_salt_hex

    def run_seal(self, request, frames, close_after=None, timeout=30):
        """Drive a seal and stop at its terminal frame.

        The stream is left open while the job runs, which is what the host does:
        closing it is itself an event the worker is entitled to read - it means
        "no further frame is coming", which for a seal is an answer about the
        passphrase.  `close_after` is for the tests that mean to send that
        event, and it is the number of frames to write before doing so; without
        it the stream is closed only once the worker has answered, so that the
        answer under test is the one the frames produced.
        """
        process = self.start(cwd=request["params"]["outputPath"])
        for raw in frames:
            process.stdin.write(raw)
            process.stdin.flush()
            time.sleep(0.05)
        if close_after is not None and close_after <= len(frames):
            process.stdin.close()
            close_after = None
        pending = bytearray()
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if pending:
                seen = messages(bytes(pending))
                if seen and seen[-1]["type"] in ("result", "error"):
                    break
            chunk = process.stdout.read1(65536)
            if not chunk:
                break
            pending.extend(chunk)
        process.stdin.close()
        process.wait(timeout=timeout)
        stderr = process.stderr.read()
        return process.returncode, messages(bytes(pending) + process.stdout.read()), stderr

    def test_a_secret_sent_before_the_request_is_read_in_that_order(self):
        root, output, salt = self.seal_case()
        request = self.seal_request(root, output, salt)
        # The sender decided the order; the worker must not decide it back.
        code, events, stderr = self.run_seal(request, [self.secret_frame(), frame(request)])
        self.assertEqual(stderr, b"")
        self.assertEqual(code, 0)
        self.assertEqual(events[-1]["type"], "result")
        self.assertEqual(events[-1]["result"]["state"], "complete")
        # The envelope lands on the job's own write surface, and the case's
        # mapping path is left alone.  Both halves are the claim: the first says
        # the body was produced, the second says the engine did not write the
        # case's artefact - that path holds the container, which Main assembles,
        # and a bare envelope there is a product shaped by the wrong layer.
        self.assertTrue((output / ENVELOPE_PRODUCT_NAME).is_file())
        self.assertFalse((root / "03_实体与映射" / "mapping.json").exists())

    def test_a_secret_sent_after_the_request_is_read_in_that_order(self):
        root, output, salt = self.seal_case()
        request = self.seal_request(root, output, salt)
        code, events, stderr = self.run_seal(request, [frame(request), self.secret_frame()])
        self.assertEqual(stderr, b"")
        self.assertEqual(code, 0)
        self.assertEqual(events[-1]["type"], "result")

    def test_a_second_secret_frame_for_one_vault_is_refused(self):
        """Two passphrases for one vault is a refusal, and it is coded.

        The request is written first so that the job *has* an identity: only
        then can the worker name the job it is refusing.  Two secrets with no
        request at all would be refused earlier, where naming is impossible -
        that case is its own test above.
        """
        root, output, salt = self.seal_case()
        request = self.seal_request(root, output, salt)
        code, events, stderr = self.run_seal(
            request, [frame(request), self.secret_frame(),
                      self.secret_frame(secret=b"another-passphrase")])
        self.assertEqual(stderr, b"")
        self.assertNotEqual(code, 0)
        self.assertEqual(events[-1]["error"]["code"], "PROTOCOL_ERROR")
        self.assertFalse((root / "03_实体与映射" / "mapping.json").exists())

    def test_two_secrets_with_no_request_at_all_are_refused_silently(self):
        """The staging holds one early secret; a second is not a job either."""
        root, output, salt = self.seal_case()
        request = self.seal_request(root, output, salt)
        started = time.monotonic()
        code, events, stderr = self.run_seal(
            request, [self.secret_frame(), self.secret_frame(secret=b"another-passphrase")])
        self.assertLess(time.monotonic() - started, 5, "EOF must not consume the frame deadline")
        self.assertNotEqual(code, 0)
        self.assertEqual(events, [])
        self.assertEqual(stderr, b"")
        self.assertFalse((root / "03_实体与映射" / "mapping.json").exists())

    def test_a_stream_that_ends_without_a_secret_names_the_key_not_the_deadline(self):
        root, output, salt = self.seal_case()
        # A deadline that cannot possibly have been reached in the test's own
        # runtime: `TIMEOUT` here would be the clock talking, not the truth.
        request = self.seal_request(root, output, salt, timeout=60000)
        started = time.monotonic()
        # One frame in, then the stream ends: the passphrase is not coming.
        code, events, stderr = self.run_seal(request, [frame(request)], close_after=1)
        elapsed = time.monotonic() - started
        self.assertEqual(stderr, b"")
        self.assertNotEqual(code, 0)
        self.assertEqual(events[-1]["error"]["code"], "SENSITIVE_VAULT_KEY_UNAVAILABLE")
        self.assertLess(elapsed, 20, "the refusal had to be immediate, not a deadline")
        self.assertFalse((root / "03_实体与映射" / "mapping.json").exists())

    def test_a_secret_frame_whose_two_lengths_disagree_is_refused(self):
        """Both lengths have to agree, and disagreement is silent.

        The outer length is the transport's, the inner one is the sender's; a
        frame that disagrees with itself is not one to guess about.  It is also
        a frame that arrives *before* the request, so there is no identity to
        answer with yet: the refusal is the silent non-zero exit that
        `test_real_invalid_frames_and_extra_arguments_are_silent_failures`
        already fixes for parse-stage failures.  Asserting a coded `error` frame
        here would be asking the worker to name a job it has not read.
        """
        root, output, salt = self.seal_case()
        request = self.seal_request(root, output, salt)
        code, events, stderr = self.run_seal(
            request, [self.secret_frame(declared=len(self.PASSPHRASE) + 1), frame(request)])
        self.assertNotEqual(code, 0)
        self.assertEqual(events, [])
        self.assertEqual(stderr, b"")
        self.assertFalse((root / "03_实体与映射" / "mapping.json").exists())
        self.assertFalse((output / ENVELOPE_PRODUCT_NAME).exists())

    def test_no_passphrase_bytes_reach_any_frame_or_output(self):
        root, output, salt = self.seal_case()
        request = self.seal_request(root, output, salt)
        code, events, stderr = self.run_seal(request, [self.secret_frame(), frame(request)])
        wire = json.dumps(events, ensure_ascii=False).encode("utf-8")
        self.assertNotIn(self.PASSPHRASE, wire)
        self.assertNotIn(self.PASSPHRASE, stderr)
        written = (output / ENVELOPE_PRODUCT_NAME).read_bytes()
        self.assertNotIn(self.PASSPHRASE, written)

    def test_the_envelope_lands_on_the_job_surface_and_never_on_the_mapping_path(self):
        """The engine's half of §4.7.4.4 的 (i), stated as four readings.

        The body has to exist, has to be the 12-field envelope `vault.py` pins
        (not a container, which is Main's shape), has to be the byte string the
        receipt's `envelopeSha256` describes, and the case's mapping path has to
        be untouched - because that path holds the container, and the engine has
        neither the `operationId` nor the ledger's predecessor digest to build
        one.  A test that asserted only "the file exists" would pass for all four
        of the wrong shapes above.
        """
        root, output, salt = self.seal_case()
        request = self.seal_request(root, output, salt)
        code, events, stderr = self.run_seal(request, [self.secret_frame(), frame(request)])
        self.assertEqual(code, 0)
        self.assertEqual(stderr, b"")
        result = events[-1]["result"]
        self.assertEqual(result["state"], "complete")

        written = (output / ENVELOPE_PRODUCT_NAME).read_bytes()
        envelope = json.loads(written.decode("utf-8"))
        # 12 fields and no thirteenth: `_checked_envelope` compares the set
        # exactly, so an extra key is a refusal rather than a superset.
        self.assertEqual(len(envelope), 12)
        # Byte-for-byte the string the receipt describes, which is what makes the
        # reading of the file checkable without either side canonicalising again.
        self.assertEqual(hashlib.sha256(written).hexdigest(),
                         result["receipt"]["envelopeSha256"])
        # And the answer is `envelope_receipt`'s own 16 fields: a seventeenth key
        # is not a harmless extra - `sensitiveVaultReceiptSchema` is a
        # `strictObject`, so it is a parse failure on the far side.
        self.assertEqual(len(result["receipt"]), 16)
        self.assertNotIn("keyFingerprint", result["receipt"])
        self.assertFalse((root / "03_实体与映射" / "mapping.json").exists())

    def test_the_worker_acks_nothing_before_the_request_arrives(self):
        """A secret on its own is not a job; silence is the correct answer.

        This is the guard rail the staging must not break: holding an early
        secret is not the same as starting to answer frames for a request that
        has not been read.
        """
        process = self.start(cwd=self.work)
        process.stdin.write(self.secret_frame())
        process.stdin.flush()
        time.sleep(0.3)
        self.assertIsNone(process.poll(), "the worker answered a request it had not read")
        process.kill()
        process.wait(timeout=5)

    def publish_request(self, method, root=None, **extra):
        root = root or self.case / "02_Agent脱敏材料"
        root.mkdir(parents=True, exist_ok=True)
        canonical = str(root.resolve()).lower().replace('\\', '/')
        params = dict(rootPath=str(root), rootIdentity=native_identity(root),
                      rootKey=hashlib.sha256(canonical.encode('utf-8')).hexdigest(), **extra)
        return root, {**self.request, 'method': method, 'params': params}

    def complete_publish_version(self, root, release_id):
        from desensitizer_core.publish import agent_index, atomic_release
        staging = root.parent / ('candidate-' + release_id)
        (staging / 'documents').mkdir(parents=True)
        (staging / 'assets').mkdir()
        (staging / 'documents' / 'd1.md').write_text('# 安全材料\n', encoding='utf-8')
        (staging / 'assets' / 'a1.png').write_bytes(
            bytes.fromhex('89504e470d0a1a0a') + b'\x00' * 24)
        (staging / agent_index.BOUNDARY_FILES[0][0]).write_text('# 说明\n', encoding='utf-8')
        (staging / agent_index.SAFETY_REPORT_NAME).write_text('{}\n', encoding='utf-8')
        prepared = atomic_release.prepare(str(staging), release_id)
        atomic_release.commit(str(root), str(staging), release_id,
                              prepared['manifestDigest'])

    def test_publish_inspect_is_read_only_and_returns_no_absolute_path(self):
        root, request = self.publish_request('publish.inspect')
        process = self.start(cwd=root)
        process.stdin.write(frame(request))
        process.stdin.flush()
        process.wait(timeout=30)
        events = messages(process.stdout.read())
        self.assertEqual(process.returncode, 0, events)
        self.assertEqual(events[-1]['result']['engine'], 'publish')
        self.assertEqual(events[-1]['result']['operation'], 'inspect')
        receipt = events[-1]['result']['receipt']
        self.assertEqual(set(receipt), {'current', 'versions', 'unclaimed', 'issues'})
        self.assertIsNone(receipt['current'])
        self.assertNotIn(str(root), json.dumps(events, ensure_ascii=False))
        self.assertEqual(list(root.iterdir()), [])

    def test_publish_inspect_projects_only_version_membership_not_ledger_records(self):
        from desensitizer_core.publish import atomic_release
        root, request = self.publish_request('publish.inspect')
        published, candidate = str(uuid.uuid4()), str(uuid.uuid4())
        for release_id in (published, candidate):
            self.complete_publish_version(root, release_id)
        ledger = {'schemaVersion': 1, 'releaseVersion': atomic_release.RELEASE_VERSION,
                  'entries': [{'kind': 'published', 'releaseId': published,
                               'previousReleaseId': None, 'manifestDigest': 'a' * 64}]}
        Path(atomic_release._ledger_path(str(root))).write_text(json.dumps(ledger), encoding='utf-8')
        process = self.start(cwd=root)
        process.stdin.write(frame(request))
        process.stdin.flush()
        process.wait(timeout=30)
        events = messages(process.stdout.read())
        self.assertEqual(process.returncode, 0, events)
        receipt = events[-1]['result']['receipt']
        self.assertEqual(set(receipt), {'current', 'versions', 'unclaimed', 'issues'})
        self.assertEqual(set(receipt['versions']), {published, candidate})
        self.assertEqual(receipt['unclaimed'], [candidate])
        self.assertNotIn('manifestDigest', json.dumps(receipt))

    def test_publish_inspect_refuses_more_than_512_versions(self):
        from desensitizer_core.publish import atomic_release
        root = self.case / 'versions' / '02_Agent脱敏材料'
        root.mkdir(parents=True)
        for _ in range(513):
            (root / 'versions' / str(uuid.uuid4())).mkdir(parents=True)
        _root, request = self.publish_request('publish.inspect', root=root)
        worker = self.worker()
        with self.assertRaises(worker.EngineError) as refusal:
            worker._dispatch_publish(request, root)
        self.assertEqual(refusal.exception.code, 'SENSITIVE_PUBLISH_TOO_MANY_ENTRIES')

    def test_publish_inspect_history_count_does_not_consume_candidate_entry_budget(self):
        from desensitizer_core.publish import atomic_release
        root, request = self.publish_request('publish.inspect')
        release_id = str(uuid.uuid4())
        self.complete_publish_version(root, release_id)
        manifest_digest = atomic_release._list_versions(str(root))[0]['manifestDigest']
        entries = [{'kind': 'published' if i == 0 else 'rolled-back',
                    'releaseId': release_id, 'previousReleaseId': None,
                    'manifestDigest': manifest_digest} for i in range(513)]
        ledger = {'schemaVersion': 1, 'releaseVersion': atomic_release.RELEASE_VERSION,
                  'entries': entries}
        Path(atomic_release._ledger_path(str(root))).write_text(
            json.dumps(ledger), encoding='utf-8')
        process = self.start(cwd=root)
        process.stdin.write(frame(request))
        process.stdin.flush()
        process.wait(timeout=30)
        events = messages(process.stdout.read())
        self.assertEqual(process.returncode, 0, events)
        receipt = events[-1]['result']['receipt']
        self.assertEqual(receipt['versions'], [release_id])
        self.assertEqual(receipt['unclaimed'], [])
        self.assertNotIn('entries', receipt)

    def test_publish_inspect_refuses_published_ledger_version_missing_from_disk(self):
        from desensitizer_core.publish import atomic_release
        root, request = self.publish_request('publish.inspect')
        missing = str(uuid.uuid4())
        ledger = {'schemaVersion': 1, 'releaseVersion': atomic_release.RELEASE_VERSION,
                  'entries': [{'kind': 'published', 'releaseId': missing,
                               'previousReleaseId': None, 'manifestDigest': 'a' * 64}]}
        Path(atomic_release._ledger_path(str(root))).write_text(
            json.dumps(ledger), encoding='utf-8')
        worker = self.worker()
        with self.assertRaises(worker.EngineError) as refusal:
            worker._dispatch_publish(request, root)
        self.assertEqual(refusal.exception.code, 'SENSITIVE_PUBLISH_CANDIDATE_INVALID')

    def test_publish_inspect_refuses_unknown_pointer_or_ledger_truth(self):
        from desensitizer_core.publish import atomic_release
        worker = self.worker()
        for source, expected in (('pointer', 'SENSITIVE_PUBLISH_POINTER_INVALID'),
                                 ('ledger', 'SENSITIVE_PUBLISH_LEDGER_INVALID')):
            with self.subTest(source=source):
                root = self.case / source / '02_Agent脱敏材料'
                _root, request = self.publish_request('publish.inspect', root=root)
                damaged = root / 'current.json' if source == 'pointer' else Path(
                    atomic_release._ledger_path(str(root)))
                damaged.write_text('{"foreign":true}', encoding='utf-8')
                with self.assertRaises(worker.EngineError) as refusal:
                    worker._dispatch_publish(request, root)
                self.assertEqual(refusal.exception.code, expected)

    def test_publish_inspect_never_offers_an_incomplete_version_as_unclaimed(self):
        worker = self.worker()
        for manifest in (None, '{"foreign":true}'):
            with self.subTest(manifest=manifest):
                root = self.case / ('missing' if manifest is None else 'malformed') / '02_Agent脱敏材料'
                _root, request = self.publish_request('publish.inspect', root=root)
                version = root / 'versions' / str(uuid.uuid4())
                version.mkdir(parents=True)
                if manifest is not None:
                    (version / 'manifest.json').write_text(manifest, encoding='utf-8')
                with self.assertRaises(worker.EngineError) as refusal:
                    worker._dispatch_publish(request, root)
                self.assertEqual(refusal.exception.code, 'SENSITIVE_PUBLISH_CANDIDATE_INVALID')

    def test_publish_writes_require_appcontainer_and_pinned_inputs(self):
        worker = self.worker()
        root, request = self.publish_request('publish.recover', adopt=False)
        self.assertEqual(worker._validate(request), request)
        rollback = {**request, 'method': 'publish.rollback',
                    'params': {key: value for key, value in request['params'].items()
                               if key != 'adopt'}}
        rollback['params']['releaseId'] = str(uuid.uuid4())
        self.assertEqual(worker._validate(rollback), rollback)
        for invalid in (
            {**request, 'params': {**request['params'], 'adopt': 'false'}},
            {**request, 'params': {**request['params'], 'rootKey': '0' * 64}},
            {**rollback, 'params': {**rollback['params'], 'releaseId': 'outside'}}):
            if invalid['params'].get('rootKey') == '0' * 64:
                # Syntactically legal: the worker must reject the mismatched key
                # before invoking an engine operation.
                with self.assertRaises(worker.EngineError):
                    worker._publish_root(invalid, root)
            else:
                with self.assertRaises(worker.ProtocolError):
                    worker._validate(invalid)
        for operation in (request, rollback):
            process = self.start(cwd=root)
            process.stdin.write(frame(operation))
            process.stdin.flush()
            process.wait(timeout=30)
            events = messages(process.stdout.read())
            self.assertNotEqual(process.returncode, 0)
            self.assertEqual(events[-1]['type'], 'error')
            self.assertNotIn(str(root), json.dumps(events, ensure_ascii=False))
        self.assertEqual(list(root.iterdir()), [])

    def test_publish_adoption_requires_the_named_candidate(self):
        worker = self.worker()
        _, discard = self.publish_request('publish.recover', adopt=False)
        release_id = str(uuid.uuid4())
        adoption = {**discard, 'params': {**discard['params'],
                                           'adopt': True, 'releaseId': release_id,
                                           'expectedPointerSha256': 'a' * 64,
                                           'expectedManifestSha256': 'b' * 64}}
        self.assertEqual(worker._validate(adoption), adoption)
        for invalid in (
            {**adoption, 'params': {key: value for key, value in adoption['params'].items()
                                    if key != 'releaseId'}},
            {**adoption, 'params': {**adoption['params'], 'releaseId': 'outside'}},
            {**adoption, 'params': {key: value for key, value in adoption['params'].items()
                                    if key != 'expectedPointerSha256'}},
            {**adoption, 'params': {**adoption['params'],
                                    'expectedPointerSha256': 'outside'}},
            {**adoption, 'params': {key: value for key, value in adoption['params'].items()
                                    if key != 'expectedManifestSha256'}},
            {**adoption, 'params': {**adoption['params'], 'expectedManifestSha256': None}},
            {**adoption, 'params': {**adoption['params'], 'expectedManifestSha256': 'outside'}},
            {**discard, 'params': {**discard['params'], 'releaseId': release_id}},
        ):
            with self.assertRaises(worker.ProtocolError):
                worker._validate(invalid)

    def test_publish_receipt_cannot_embed_local_paths_even_as_keys(self):
        worker = self.worker()
        for unsafe in ({'C:\\private\\mapping.json': 1},
                       {'issue': 'unsafe C:\\private\\mapping.json'},
                       {'version': {'path': '..\\original.txt'}}):
            with self.assertRaises(worker.WorkerError):
                worker._publish_receipt(unsafe, 'recover')

    def test_publish_recover_receipt_drops_nested_engine_state_and_ledger(self):
        worker = self.worker()
        raw = {'schemaVersion': 1, 'releaseVersion': 'atomic-release-v1',
               'pointerRepaired': False, 'current': None, 'actions': ['nothing-to-do'],
               'unreferenced': [], 'removedStaging': [], 'pending': None,
               'after': {'ledger': {'entries': [{'secret': 'never-on-wire'}]}}}
        result = worker._publish_receipt(raw, 'recover')
        self.assertEqual(set(result['receipt']),
                         {'pointerRepaired', 'current', 'actions', 'unreferenced'})
        self.assertNotIn('secret', json.dumps(result))

    def test_publish_recover_refuses_an_oversized_report_before_any_write(self):
        from desensitizer_core.publish import atomic_release
        worker = self.worker()
        root, request = self.publish_request('publish.recover', adopt=False)
        release_id = str(uuid.uuid4())
        self.complete_publish_version(root, release_id)
        siblings = [root.parent / (atomic_release._staging_prefix(str(root)) + str(i))
                    for i in range(512)]
        for sibling in siblings:
            sibling.write_bytes(b'')
        before = sorted(path.name for path in (root / 'versions').iterdir())
        with self.assertRaises(worker.EngineError) as refusal:
            worker._dispatch_publish(request, root)
        self.assertEqual(refusal.exception.code, 'SENSITIVE_PUBLISH_TOO_MANY_ENTRIES')
        self.assertEqual(before, sorted(path.name for path in (root / 'versions').iterdir()))
        self.assertTrue(all(sibling.is_file() for sibling in siblings))
        self.assertFalse((root / 'current.json').exists())

    def test_publish_rollback_receipt_is_closed_and_bound_to_requested_version(self):
        worker = self.worker()
        target, previous = str(uuid.uuid4()), str(uuid.uuid4())
        raw = {'schemaVersion': 1, 'releaseVersion': 'atomic-release-v1',
               'releaseId': target, 'versionPath': 'versions/' + target,
               'previousReleaseId': previous,
               'current': {'schemaVersion': 1, 'releaseId': target,
                           'manifestSha256': 'a' * 64}}
        receipt = worker._publish_receipt(raw, 'rollback', target)['receipt']
        self.assertEqual(set(receipt), {'releaseId', 'previousReleaseId', 'current'})
        self.assertEqual(receipt['current'], {'releaseId': target, 'manifestSha256': 'a' * 64})
        self.assertNotIn('versionPath', json.dumps(receipt))
        for bad in ({}, {**raw, 'releaseId': previous},
                    {**raw, 'current': {**raw['current'], 'releaseId': previous}},
                    {key: value for key, value in raw.items() if key != 'previousReleaseId'},
                    {**raw, 'previousReleaseId': 'foreign'}):
            with self.subTest(bad=bad):
                with self.assertRaises(worker.WorkerError):
                    worker._publish_receipt(bad, 'rollback', target)

    def test_publish_rollback_refuses_a_legacy_pointer_before_switch(self):
        worker = self.worker()
        root, request = self.publish_request('publish.rollback', releaseId=str(uuid.uuid4()))
        pointer = root / 'current.json'
        original = json.dumps({'schemaVersion': 1, 'releaseId': 'v1',
                               'manifestSha256': 'a' * 64})
        pointer.write_text(original, encoding='utf-8')
        with self.assertRaises(worker.EngineError) as refusal:
            worker._dispatch_publish(request, root)
        self.assertEqual(refusal.exception.code, 'SENSITIVE_PUBLISH_POINTER_INVALID')
        self.assertEqual(pointer.read_text(encoding='utf-8'), original)


def read_wire(stream):
    header = stream.read(4)
    if len(header) != 4:
        raise AssertionError("worker closed before expected frame")
    size = struct.unpack(">I", header)[0]
    return json.loads(stream.read(size))


if __name__ == "__main__":
    unittest.main()

"""Synthetic adapters exercise framing; one pinned Paddle import guards Windows pipe/DLL startup."""
import importlib
import io
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import threading
import unittest
import uuid

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
WORKER = REPO / 'python-core/desensitizer_core/mineru_worker.py'


def frame(value):
    data = value if isinstance(value, bytes) else json.dumps(value).encode()
    return struct.pack('>I', len(data)) + data


def messages(data):
    output = []
    while data:
        size = struct.unpack('>I', data[:4])[0]
        output.append(json.loads(data[4:size + 4]))
        data = data[size + 4:]
    return output


def quality_report(pages=1, chars=3, reason='MODEL_GENERATE_UNAVAILABLE'):
    """A structurally valid `ocr-quality-v1` report for the synthetic worker bodies."""
    unavailable = {'available': False, 'tokenCount': 0, 'meanLogprobMilli': None, 'minLogprobMilli': None,
                   'perplexityMilli': None, 'scoredBlocks': 0, 'totalBlocks': 1, 'reason': reason}
    return {'policyVersion': 'ocr-quality-v1', 'pageCount': pages, 'totalChars': chars * pages, 'totalBadChars': 0,
            'blankRatePermille': 0, 'garbledRatePermille': 0, 'blankPages': [], 'lowConfidencePages': [],
            'confidence': dict(unavailable, totalBlocks=pages),
            'pages': [{'page': number, 'chars': chars, 'badChars': 0, 'blank': False, 'lowConfidence': False,
                       'confidence': dict(unavailable)} for number in range(1, pages + 1)]}


class WorkerTests(unittest.TestCase):
    def setUp(self):
        self.request = dict(protocolVersion=1, requestId=str(uuid.uuid4()), caseId=str(uuid.uuid4()),
            jobId=str(uuid.uuid4()), type='request', method='mineru.initialize', params={}, timeoutMs=30000)

    def worker(self):
        self.assertTrue(WORKER.is_file(), 'MinerU protocol worker is not implemented')
        return importlib.import_module('desensitizer_core.mineru_worker')

    def test_schema_rejects_documents_paths_unknown_fields_duplicates_and_boolean_timeout(self):
        w = self.worker()
        bad = [{**self.request, 'params': {'inputPath': 'PRIVATE'}}, {**self.request, 'params': {'model': 'PRIVATE'}},
               {**self.request, 'method': 'document.convert'}, {**self.request, 'timeoutMs': True},
               {**self.request, 'timeoutMs': 840001}, {**self.request, 'caseId': 'bad'},
               {**self.request, 'extra': 1}, {**self.request, 'params': []},
               json.dumps(self.request).replace('"params": {}', '"params": {}, "params": {}').encode()]
        for value in bad:
            with self.subTest(value=value), self.assertRaises(w.ProtocolError):
                w.read_message(io.BytesIO(frame(value)))
        self.assertEqual(w.read_message(io.BytesIO(frame(self.request))), self.request)

    def test_ocr_schema_accepts_all_importable_document_formats(self):
        w = self.worker()
        params = dict(inputPath='C:\\case\\source.pdf', outputPath='C:\\case\\ocr.json', format='pdf',
                      sourceSha256='a' * 64, inputIdentity='00000000:0000000000000001',
                      outputDirectoryIdentity='00000000:0000000000000002')
        request = {**self.request, 'method': 'mineru.ocr', 'params': params}
        for fmt in ('pdf', 'txt', 'docx', 'html'):
            typed = {**request, 'params': {**params, 'format': fmt}}
            self.assertEqual(w.read_message(io.BytesIO(frame(typed))), typed)
            long_job = {**typed, 'timeoutMs': 86_400_000}
            if fmt == 'pdf':
                self.assertEqual(w.read_message(io.BytesIO(frame(long_job))), long_job)
                with self.assertRaises(w.ProtocolError):
                    w.read_message(io.BytesIO(frame({**long_job, 'timeoutMs': 86_400_001})))
            else:
                with self.assertRaises(w.ProtocolError):
                    w.read_message(io.BytesIO(frame(long_job)))
        for changed in [dict(format='exe'), dict(outputPath='C:\\case\\document.md'), dict(extra='x')]:
            with self.subTest(changed=changed), self.assertRaises(w.ProtocolError):
                w.read_message(io.BytesIO(frame({**request, 'params': params | changed})))

    def start(self, body):
        self.worker()
        script = ('import sys,os,time;sys.dont_write_bytecode=True;sys.path.insert(0,' + repr(str(REPO / 'python-core')) + ');'
                  'from desensitizer_core import mineru_worker as w\n' + body + '\nw.initialize=initialize\nos._exit(w.main())')
        process = subprocess.Popen([sys.executable, '-I', '-B', '-c', script], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        def cleanup():
            if process.poll() is None: process.kill()
            process.wait(timeout=5)
            for stream in (process.stdin, process.stdout, process.stderr): stream.close()
        self.addCleanup(cleanup)
        return process

    def send(self, process, value):
        process.stdin.write(frame(value)); process.stdin.flush()

    def complete(self, process):
        # Drain concurrently with the worker. A thousand-page quality receipt is
        # larger than the OS pipe buffer and the control pipe must stay open.
        captured = []
        reader = threading.Thread(target=lambda: captured.append(process.stdout.read()), daemon=True)
        reader.start()
        process.wait(timeout=15)
        reader.join(timeout=5)
        self.assertFalse(reader.is_alive())
        data, err = captured[0], process.stderr.read()
        self.assertEqual(err, b'')
        self.assertNotIn(b'PRIVATE', data)
        result = messages(data)
        self.assertEqual([m['sequence'] for m in result], list(range(1, len(result) + 1)))
        return result

    def test_success_suppresses_python_crt_win32_logs_and_retains_gate(self):
        body = '''def initialize(progress):
 print("PRIVATE", flush=True); print("PRIVATE",file=sys.stderr,flush=True)
 os.write(1,b"PRIVATE");os.write(2,b"PRIVATE")
 if os.name=='nt':
  import ctypes
  from ctypes import wintypes
  k=ctypes.WinDLL('kernel32');k.GetStdHandle.restype=wintypes.HANDLE
  k.WriteFile.argtypes=[wintypes.HANDLE,ctypes.c_void_p,wintypes.DWORD,ctypes.c_void_p,ctypes.c_void_p]
  for h in [-11,-12]:
   written=wintypes.DWORD();k.WriteFile(k.GetStdHandle(h),b'PRIVATE',7,ctypes.byref(written),None)
 progress('checking',10);progress('loading-model',40)
 return {'engine':'mineru','state':'ready','device':'cpu','modelRevision':'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','productionReady':False}
'''
        p = self.start(body)
        self.send(p, self.request)
        output = self.complete(p)
        self.assertEqual(p.returncode, 0)
        self.assertEqual([m['stage'] for m in output[:-1]], ['starting', 'checking', 'loading-model', 'ready'])
        self.assertIs(output[-1]['result']['productionReady'], False)

    def test_cancellation_and_timeout_preempt_blocking_model_load(self):
        for reason in ['CANCELLED', 'TIMEOUT']:
            with self.subTest(reason=reason):
                p = self.start("def initialize(progress):\n progress('checking',10);time.sleep(60)")
                self.send(p, self.request)
                self.send(p, {key: self.request[key] for key in ('protocolVersion','requestId','caseId','jobId')} | {'type':'cancel','reason':reason})
                output = self.complete(p)
                self.assertEqual(output[-1]['error']['code'], reason)
        p = self.start('def initialize(progress):\n time.sleep(60)')
        self.send(p, {**self.request, 'timeoutMs': 5})
        self.assertEqual(self.complete(p)[-1]['error']['code'], 'TIMEOUT')

    def test_forged_cancel_and_disconnected_parent_fail_closed(self):
        for forged in [True, False]:
            p = self.start('def initialize(progress):\n time.sleep(60)')
            self.send(p, self.request)
            if forged:
                self.send(p, {key: self.request[key] for key in ('protocolVersion','requestId','caseId','jobId')} |
                          {'type':'cancel','reason':'CANCELLED','jobId':str(uuid.uuid4())})
            else:
                p.stdin.close()
            self.assertEqual(self.complete(p)[-1]['error']['code'], 'PROTOCOL_ERROR')

    def test_failure_text_and_untrusted_success_result_cannot_cross_wire(self):
        for body, expected in [('def initialize(progress):\n raise RuntimeError("PRIVATE")', 'INTERNAL_ERROR'),
                               ('def initialize(progress):\n return {"text":"PRIVATE"}', 'INTERNAL_ERROR')]:
            p = self.start(body)
            self.send(p, self.request)
            self.assertEqual(self.complete(p)[-1]['error']['code'], expected)

    def test_adapter_import_failure_immediately_returns_fixed_error(self):
        body = '''import builtins
original_import = builtins.__import__
def reject_adapter(name, *args, **kwargs):
 if name == 'desensitizer_core.paddle_adapter':
  raise ImportError('PRIVATE')
 return original_import(name, *args, **kwargs)
builtins.__import__ = reject_adapter
initialize = w.initialize
'''
        p = self.start(body)
        self.send(p, {**self.request, 'timeoutMs': 500})
        self.assertEqual(self.complete(p)[-1]['error']['code'], 'INTERNAL_ERROR')

    def test_native_model_initialization_runs_on_the_interpreter_main_thread(self):
        p = self.start("def initialize(progress):\n import threading\n assert threading.current_thread() is threading.main_thread()\n progress('checking',10);progress('loading-model',40)\n return dict(w._READY, productionReady=False, modelRevision='aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')")
        self.send(p, self.request)
        output = self.complete(p)
        self.assertEqual(p.returncode, 0)
        self.assertEqual(output[-1]['type'], 'result')

    def test_ocr_preserves_initialization_then_emits_fixed_progress_and_result(self):
        body = '''sys.path.insert(0, TESTS_DIR)
from test_mineru_worker import quality_report
def initialize(progress):
 progress('checking',10);progress('loading-model',40);return dict(w._READY, productionReady=False, modelRevision='aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')
def ocr(params,progress):
 assert params['format']=='pdf'
 progress('rendering',50);progress('recognizing',60);progress('writing',90)
 return {'engine':'mineru','state':'ocr-complete','output':'ocr.json','sha256':'a'*64,'bytes':1048577,
  'sourceSha256':params['sourceSha256'],'pageCount':1000,'quality':quality_report(1000),'productionReady':False}
w.ocr=ocr
'''.replace('TESTS_DIR', repr(str(Path(__file__).resolve().parent)))
        p = self.start(body)
        params = dict(inputPath='C:\\case\\source.pdf', outputPath='C:\\case\\ocr.json', format='pdf',
                      sourceSha256='b' * 64, inputIdentity='00000000:0000000000000001',
                      outputDirectoryIdentity='00000000:0000000000000002')
        self.send(p, {**self.request, 'method': 'mineru.ocr', 'params': params})
        output = self.complete(p)
        self.assertEqual(p.returncode, 0)
        self.assertEqual([m.get('stage') for m in output[:-1]],
                         ['starting', 'checking', 'loading-model', 'rendering', 'recognizing', 'writing', 'complete'])
        self.assertEqual(output[-1]['result']['state'], 'ocr-complete')
        self.assertEqual(output[-1]['result']['sourceSha256'], 'b' * 64)
        self.assertEqual(output[-1]['result']['quality']['pageCount'], 1000)
        for message in output:
            self.assertLessEqual(len(frame(message)) - 4, self.worker().MAX_FRAME_BYTES)

    def test_ocr_oversized_result_reports_document_limit(self):
        body = '''def initialize(progress):
 progress('checking',10);progress('loading-model',40);return dict(w._READY, productionReady=False, modelRevision='aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')
def ocr(params,progress):
 progress('rendering',50);progress('recognizing',60);progress('writing',90)
 return {'engine':'mineru','state':'ocr-complete','output':'ocr.json','sha256':'a'*64,'bytes':67108865,
  'sourceSha256':params['sourceSha256'],'pageCount':2,'quality':QUALITY_REPORT,'productionReady':False}
w.ocr=ocr
'''.replace('QUALITY_REPORT', repr(quality_report(2)))
        p = self.start(body)
        params = dict(inputPath='C:\\case\\source.pdf', outputPath='C:\\case\\ocr.json', format='pdf',
                      sourceSha256='b' * 64, inputIdentity='00000000:0000000000000001',
                      outputDirectoryIdentity='00000000:0000000000000002')
        self.send(p, {**self.request, 'method': 'mineru.ocr', 'params': params})
        self.assertEqual(self.complete(p)[-1]['error']['code'], 'DOCUMENT_LIMIT_EXCEEDED')

    def test_pdf_failures_keep_codes_and_chinese_explanations_on_the_wire(self):
        params = dict(inputPath='C:\\case\\source.pdf', outputPath='C:\\case\\ocr.json', format='pdf',
                      sourceSha256='b' * 64, inputIdentity='00000000:0000000000000001',
                      outputDirectoryIdentity='00000000:0000000000000002')
        for code, message in {
                'PDF_ENCRYPTED': 'PDF 已加密，请先解除打开密码后再导入。',
                'INVALID_PDF': 'PDF 文件损坏或格式不受支持，无法解析。',
                'DOCUMENT_LIMIT_EXCEEDED': '文档页数或体积超出单份处理上限（当前单份 PDF 最多 1000 页），请拆分后再导入。'}.items():
            with self.subTest(code=code):
                body = '''from desensitizer_core.paddle_ocr import OcrError
def initialize(progress):
 progress('checking',10);progress('loading-model',40)
 return dict(w._READY, productionReady=True, modelRevision='a'*64)
def ocr(params, progress):
 progress('rendering',50)
 raise OcrError(ERROR_CODE)
w.ocr=ocr
'''.replace('ERROR_CODE', repr(code))
                p = self.start(body)
                self.send(p, {**self.request, 'method': 'mineru.ocr', 'params': params})
                self.assertEqual(self.complete(p)[-1]['error'], {'code': code, 'message': message})

    def test_ocr_quality_that_cannot_be_revalidated_or_belongs_to_another_page_count_fails_closed(self):
        broken = {'missing-report': 'PRIVATE', 'inconsistent-pages': quality_report(2) | {'pageCount': 1},
                  'wrong-page-count': quality_report(1), 'forged-low-confidence': None}
        forged = quality_report(2)
        forged['pages'][0]['lowConfidence'] = True
        broken['forged-low-confidence'] = forged
        for name, value in broken.items():
            with self.subTest(case=name):
                body = ('def initialize(progress):\n progress("checking",10);progress("loading-model",40)\n'
                        ' return dict(w._READY, productionReady=False, modelRevision="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")\n'
                        'def ocr(params,progress):\n progress("rendering",50)\n'
                        ' return {"engine":"mineru","state":"ocr-complete","output":"ocr.json","sha256":"a"*64,'
                        '"bytes":123,"sourceSha256":params["sourceSha256"],"pageCount":2,'
                        '"quality":QUALITY,"productionReady":False}\nw.ocr=ocr\n').replace('QUALITY', repr(value))
                p = self.start(body)
                params = dict(inputPath='C:\\case\\source.pdf', outputPath='C:\\case\\ocr.json', format='pdf',
                              sourceSha256='b' * 64, inputIdentity='00000000:0000000000000001',
                              outputDirectoryIdentity='00000000:0000000000000002')
                self.send(p, {**self.request, 'method': 'mineru.ocr', 'params': params})
                self.assertEqual(self.complete(p)[-1]['error']['code'], 'INTERNAL_ERROR')

    @unittest.skipUnless(os.name == 'nt', 'Windows DLL/pipe regression')
    def test_paddle_import_with_open_control_pipe_does_not_deadlock(self):
        if Path(sys.executable).resolve() != (REPO / '.runtime/paddleocr-cpu/python/python.exe').resolve():
            self.skipTest('Requires pinned Paddle interpreter')
        p = self.start("def initialize(progress):\n progress('checking',10);progress('loading-model',40)\n import paddle\n assert paddle.__version__ == '3.3.1'\n return dict(w._READY, productionReady=False, modelRevision='a'*64)")
        self.send(p, self.request)
        output = self.complete(p)
        self.assertEqual(p.returncode, 0)
        self.assertEqual(output[-1]['type'], 'result')


if __name__ == '__main__':
    unittest.main()

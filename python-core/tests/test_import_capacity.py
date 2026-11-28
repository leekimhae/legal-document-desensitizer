"""Input and output boundaries for the 32 MiB import/parser agreement."""
import hashlib
import json
import os
from io import BytesIO
from zipfile import ZipFile, ZIP_DEFLATED
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import uuid

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'python-core'))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_mineru_ocr import native_identity
from desensitizer_core import mineru_ocr as artifacts, paddle_documents, paddle_ocr, sidecar_worker as worker


class ImportCapacityTests(unittest.TestCase):
    def test_import_parser_and_worker_share_32_mib_input_limit(self):
        self.assertEqual(worker.MAX_INPUT_BYTES, 32 * 1024 ** 2)
        self.assertEqual(artifacts.MAX_ARTIFACT_BYTES, worker.MAX_INPUT_BYTES)

    def test_exact_32_mib_text_converts(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / str(uuid.uuid4())
            source = root / '01_原始材料' / str(uuid.uuid4()) / (str(uuid.uuid4()) + '.txt')
            output = root / '02_解析中间产物' / str(uuid.uuid4()) / 'ocr.json'
            source.parent.mkdir(parents=True)
            output.parent.mkdir(parents=True)
            data = b'x' * worker.MAX_INPUT_BYTES
            source.write_bytes(data)
            digest = hashlib.sha256(data).hexdigest()
            result = paddle_ocr.ocr(dict(inputPath=str(source), outputPath=str(output), format='txt',
                inputIdentity=native_identity(source), outputDirectoryIdentity=native_identity(output.parent),
                sourceSha256=digest), lambda *_: None)
            self.assertEqual(result['sourceSha256'], digest)
            self.assertEqual(result['quality']['totalChars'], len(data))
            self.assertEqual((output.parent / 'document.md').read_bytes(), data)
            self.assertLessEqual(result['bytes'], paddle_documents.MAX_TEXT_MANIFEST)
            doc = json.loads(output.read_bytes())
            self.assertEqual(sum(len(block['text']) for block in doc['blocks']), len(data))

    def test_output_and_archive_bomb_guards_remain_independent(self):
        with patch.object(paddle_documents, 'MAX_ARTIFACT_BYTES', 4):
            with self.assertRaisesRegex(artifacts.OcrError, 'DOCUMENT_LIMIT_EXCEEDED'):
                paddle_documents.structured_text(b'12345', 'txt')
        buffer = BytesIO()
        with ZipFile(buffer, 'w', ZIP_DEFLATED) as z:
            z.writestr('word/document.xml', b'x' * 2_000_000)
        with self.assertRaises(artifacts.OcrError):
            paddle_documents.structured_text(buffer.getvalue(), 'docx')

    def test_worker_reads_exact_32_mib_and_refuses_oversize_or_hash_change(self):
        with tempfile.TemporaryDirectory(prefix='capacity-worker-') as temp:
            root = Path(temp) / str(uuid.uuid4())
            source = root / '01_原始材料' / str(uuid.uuid4()) / (str(uuid.uuid4()) + '.txt')
            work = root / '02_解析中间产物' / str(uuid.uuid4())
            source.parent.mkdir(parents=True); work.mkdir(parents=True)
            data = b'x' * (32 * 1024 ** 2); source.write_bytes(data)
            params = {'inputPath': str(source), 'outputPath': str(work / 'ocr.json'),
                'format': 'txt', 'inputIdentity': 'unused', 'outputDirectoryIdentity': 'unused',
                'sourceSha256': hashlib.sha256(data).hexdigest()}
            def verified(path, _identity, directory=False):
                # The identity/ACL implementation has its own native tests. Here
                # the opened source descriptor and its before/after checks are real.
                return os.open(path if not directory else source, os.O_RDONLY)
            with patch.object(worker, '_open_verified', side_effect=verified):
                self.assertEqual(artifacts._prepare(params, policy_path=paddle_ocr.POLICY, formats=('txt',))[0], data)
                params['sourceSha256'] = '0' * 64
                with self.assertRaises(artifacts.OcrError): artifacts._prepare(params, policy_path=paddle_ocr.POLICY, formats=('txt',))[0]
                with source.open('ab') as stream: stream.write(b'x')
                with self.assertRaises(artifacts.OcrError): artifacts._prepare(params, policy_path=paddle_ocr.POLICY, formats=('txt',))[0]


if __name__ == '__main__':
    unittest.main()

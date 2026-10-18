"""Input and output boundaries for the 32 MiB import/parser agreement."""
import hashlib
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import uuid

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'python-core'))
from desensitizer_core import markitdown_adapter as adapter, sidecar_worker as worker


class ImportCapacityTests(unittest.TestCase):
    def test_import_parser_and_worker_share_32_mib_input_limit(self):
        self.assertEqual(adapter.MAX_INPUT_BYTES, 32 * 1024 ** 2)
        self.assertEqual(worker.MAX_INPUT_BYTES, adapter.MAX_INPUT_BYTES)

    def test_exact_32_mib_text_converts_and_one_extra_byte_is_rejected(self):
        data = b'x' * (32 * 1024 ** 2)
        class Converter:
            def convert(self, stream, _info, strict):
                self_data = stream.read()
                return SimpleNamespace(markdown=self_data.decode())
        with patch.object(adapter, 'activate_runtime'), patch.object(adapter, '_load_converters',
                return_value=(lambda **kwargs: kwargs, {'txt': Converter})):
            result = adapter.convert_document(data, 'txt')
            self.assertEqual(len(result.markdown), len(data))
            self.assertEqual(result.source_sha256, hashlib.sha256(data).hexdigest())
            with self.assertRaises(adapter.AdapterError) as error:
                adapter.convert_document(data + b'x', 'txt')
            self.assertEqual(error.exception.code, 'DOCUMENT_LIMIT_EXCEEDED')

    def test_output_and_archive_bomb_guards_remain_independent(self):
        self.assertEqual(adapter.MAX_OUTPUT_BYTES, 32 * 1024 ** 2)
        self.assertEqual(adapter.MAX_DOCX_EXPANDED, 64 * 1024 ** 2)
        class Converter:
            def convert(self, *_args, **_kwargs):
                return SimpleNamespace(markdown='x' * (adapter.MAX_OUTPUT_BYTES + 1))
        with patch.object(adapter, 'activate_runtime'), patch.object(adapter, '_load_converters',
                return_value=(lambda **kwargs: kwargs, {'txt': Converter})):
            with self.assertRaises(adapter.AdapterError) as error:
                adapter.convert_document(b'synthetic', 'txt')
            self.assertEqual(error.exception.code, 'DOCUMENT_LIMIT_EXCEEDED')

    def test_worker_reads_exact_32_mib_and_refuses_oversize_or_hash_change(self):
        with tempfile.TemporaryDirectory(prefix='capacity-worker-') as temp:
            root = Path(temp) / str(uuid.uuid4())
            source = root / '01_原始材料' / str(uuid.uuid4()) / (str(uuid.uuid4()) + '.txt')
            work = root / '02_解析中间产物' / str(uuid.uuid4())
            source.parent.mkdir(parents=True); work.mkdir(parents=True)
            data = b'x' * (32 * 1024 ** 2); source.write_bytes(data)
            request = {'params': {'inputPath': str(source), 'outputPath': str(work / 'document.md'),
                'format': 'txt', 'inputIdentity': 'unused', 'outputDirectoryIdentity': 'unused',
                'sourceSha256': hashlib.sha256(data).hexdigest()}, 'method': 'document.convert',
                'jobId': work.name, 'caseId': root.name}
            def verified(path, _identity, directory=False):
                # The identity/ACL implementation has its own native tests. Here
                # the opened source descriptor and its before/after checks are real.
                return os.open(path if not directory else source, os.O_RDONLY)
            with patch.object(worker, '_open_verified', side_effect=verified):
                self.assertEqual(worker.prepare_conversion(request, work), data)
                request['params']['sourceSha256'] = '0' * 64
                with self.assertRaises(worker.WorkerError): worker.prepare_conversion(request, work)
                with source.open('ab') as stream: stream.write(b'x')
                with self.assertRaises(worker.WorkerError): worker.prepare_conversion(request, work)


if __name__ == '__main__':
    unittest.main()

import hashlib
import importlib.util
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]


class SourcesTests(unittest.TestCase):
    def test_range_identity(self):
        path = ROOT / 'tools/mineru/fetch_ranges.py'
        self.assertTrue(path.is_file(), 'range verifier is missing')
        spec = importlib.util.spec_from_file_location('mineru_ranges', path)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        self.assertTrue(hasattr(mod, 'workspace_target'), 'download target confinement is missing')
        with self.assertRaises(ValueError):
            mod.workspace_target(ROOT, ROOT / '..' / 'outside-review.bin')
        mod.validate_range('HTTP/1.1 206 Partial Content\r\ncontent-range: bytes 0-9/20\r\n', 0, 9, 20, 10)
        mod.validate_range('content-range: bytes 0-9/20\r\ncontent-range: bytes 0-9/20\r\n', 0, 9, 20, 10)
        for header, length in [('HTTP/1.1 200 OK', 10), ('content-range: bytes 1-10/20', 10), ('content-range: bytes 0-9/20', 9)]:
            with self.assertRaises(ValueError):
                mod.validate_range(header, 0, 9, 20, length)

    def test_acquisition_has_content_identity_gate(self):
        path = ROOT / 'tools/mineru/acquire.py'
        self.assertTrue(path.is_file(), 'official source identity verifier is missing')
        spec = importlib.util.spec_from_file_location('mineru_acquire', path)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        content = b'fixed model config'
        record = {'size': len(content), 'blobId': hashlib.sha1(b'blob ' + str(len(content)).encode() + b'\0' + content).hexdigest()}
        self.assertEqual(mod.verify_small_blob(content, record), hashlib.sha256(content).hexdigest())
        for bad in (b'changed model config', content + b'!'):
            with self.assertRaises(ValueError):
                mod.verify_small_blob(bad, record)
        with self.assertRaises(ValueError):
            mod.verify_small_blob(content, {**record, 'blobId': '0' * 40})


if __name__ == '__main__':
    unittest.main()

"""Corpus-based structure, exact Unicode decoding and explicit failure regressions."""
import hashlib
import json
from pathlib import Path
import sys
import unittest

sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core.markitdown_adapter import AdapterError, convert_document

ROOT = REPO / 'tests/fixtures/T03.3'
CASES = json.loads((ROOT / 'cases.json').read_text('utf-8'))['cases']


class OfficeTextTests(unittest.TestCase):
    pass


def regression(case):
    def check(self):
        data = (ROOT / case['file']).read_bytes()
        self.assertEqual(hashlib.sha256(data).hexdigest(), case['sha256'])
        if 'error' in case:
            with self.assertRaises(AdapterError) as raised:
                convert_document(data, case['format'])
            self.assertEqual(raised.exception.code, case['error'])
            self.assertEqual(str(raised.exception), case['error'])
        else:
            result = convert_document(data, case['format'])
            self.assertEqual(result.source_sha256, case['sha256'])
            if 'expected' in case:
                self.assertEqual(result.markdown, (ROOT / case['expected']).read_text('utf-8'))
            for text in case.get('contains', []): self.assertIn(text, result.markdown)
            for text in case.get('absent', []): self.assertNotIn(text, result.markdown)
    return check


for case in CASES:
    setattr(OfficeTextTests, 'test_' + case['id'].replace('-', '_'), regression(case))

if __name__ == '__main__':
    unittest.main()

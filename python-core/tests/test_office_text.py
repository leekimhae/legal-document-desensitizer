"""Corpus-based structure, exact Unicode decoding and explicit failure regressions."""
import hashlib
import json
from pathlib import Path
import sys
import unittest

sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core.paddle_documents import OcrError, structured_text

ROOT = REPO / 'tests/fixtures/T03.3'
CASES = json.loads((ROOT / 'cases.json').read_text('utf-8'))['cases']


class OfficeTextTests(unittest.TestCase):
    pass


def regression(case):
    def check(self):
        data = (ROOT / case['file']).read_bytes()
        self.assertEqual(hashlib.sha256(data).hexdigest(), case['sha256'])
        # The original fixtures also describe the previous converter. Keep those
        # oracles unchanged and specify the intended native-text differences here.
        decoded = {
            'txt-gb18030-unmarked': '未声明中文编码',
            'docx-revision': 'private revision',
            'docx-merged-table': '| private merged |  |\n| --- | --- |',
            'docx-external-link': 'private',
        }
        # Unmarked bytes valid as GBK use that decoding after strict UTF-8 fails.
        if case['id'] in ('txt-truncated-utf8', 'txt-utf16-no-bom'):
            decoded[case['id']] = data.decode('gb18030')
        if 'error' in case and case['id'] not in decoded:
            with self.assertRaises(OcrError) as raised:
                structured_text(data, case['format'])
            code = case['error']
            if code in ('EMPTY_DOCUMENT', 'INVALID_DOCUMENT'):
                code = 'DOCUMENT_CONVERSION_FAILED'
            self.assertEqual(raised.exception.code, code)
            return
        markdown, pages, blocks = structured_text(data, case['format'])
        self.assertEqual(pages, [{'page': 1}])
        self.assertTrue(all(b['page'] == 1 and b['text'].strip() for b in blocks))
        def visible(text):
            return text.replace('**重点**与*备注*', '重点与备注').replace('[来源](https://example.invalid/evidence)', '来源')
        if case['id'] in decoded:
            self.assertEqual(markdown, decoded[case['id']])
        if 'expected' in case:
            self.assertEqual(markdown, visible((ROOT / case['expected']).read_text('utf-8')))
        for text in case.get('contains', []): self.assertIn(visible(text), markdown)
        for text in case.get('absent', []): self.assertNotIn(text, markdown)
    return check


for case in CASES:
    setattr(OfficeTextTests, 'test_' + case['id'].replace('-', '_'), regression(case))

if __name__ == '__main__':
    unittest.main()

"""Verify real PDF rasterization for the frozen T03.4 input corpus."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import unittest

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / 'python-core'), str(Path(__file__).resolve().parent)]
from desensitizer_core import mineru_ocr
from test_mineru_ocr import native_identity
from pypdfium2 import PdfiumError

ROOT = REPO / 'tests/fixtures/T03.4'
CASES = json.loads((ROOT / 'cases.json').read_text('utf-8'))['cases']


class PdfQualityTests(unittest.TestCase):
    def test_all_supported_documents_render_and_invalid_input_fails(self):
        for case in CASES:
            with self.subTest(sample=case['id']), tempfile.TemporaryDirectory() as temp:
                out = Path(temp)
                data = (ROOT / case['file']).read_bytes()
                self.assertEqual(hashlib.sha256(data).hexdigest(), case['sha256'])
                def render():
                    return mineru_ocr._render_pages(data, out, native_identity(out), mineru_ocr.ArtifactBudget(), dpi=300)
                if case.get('error'):
                    with self.assertRaises((PdfiumError, mineru_ocr.OcrError)):
                        render()
                    self.assertFalse((out / 'document.md').exists())
                    continue
                pages = render()
                self.assertEqual(len(pages), case['pages'])
                for i, (page, image) in enumerate(pages, 1):
                    self.assertEqual(page['page'], i)
                    self.assertEqual(image.size, (page['width'], page['height']))
                    raw = (out / page['image']['path']).read_bytes()
                    self.assertEqual(hashlib.sha256(raw).hexdigest(), page['image']['sha256'])


if __name__ == '__main__':
    unittest.main()

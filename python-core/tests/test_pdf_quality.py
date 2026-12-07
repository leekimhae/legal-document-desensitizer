"""Verify real PDF rasterization for the frozen T03.4 input corpus."""
import hashlib
from contextlib import closing, nullcontext
from io import BytesIO
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import uuid

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / 'python-core'), str(Path(__file__).resolve().parent)]
from desensitizer_core import mineru_ocr, paddle_ocr
from test_mineru_ocr import native_identity
from pypdfium2 import PdfDocument, PdfPage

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
                    with self.assertRaisesRegex(mineru_ocr.OcrError, '^' + case['error'] + '$'):
                        list(render())
                    self.assertFalse((out / 'document.md').exists())
                    continue
                count = 0
                with closing(render()) as pages:
                    for count, (page, image) in enumerate(pages, 1):
                        self.assertEqual(page['page'], count)
                        self.assertEqual(image.size, (page['width'], page['height']))
                        raw = (out / page['image']['path']).read_bytes()
                        self.assertEqual(hashlib.sha256(raw).hexdigest(), page['image']['sha256'])
                self.assertEqual(count, case['pages'])

    @staticmethod
    def blank_pdf(count, width=10, height=10):
        buffer = BytesIO()
        with PdfDocument.new() as doc:
            for _ in range(count):
                doc.new_page(width, height).close()
            doc.save(buffer)
        return buffer.getvalue()

    def test_scan_at_render_size_limit_cannot_gain_a_pixel_from_float_roundoff(self):
        data = self.blank_pdf(1, width=596, height=100)
        with tempfile.TemporaryDirectory() as temp:
            out = Path(temp)
            with closing(mineru_ocr._render_pages(data, out, native_identity(out),
                                                  mineru_ocr.ArtifactBudget(), dpi=300)) as rendered:
                page, image = next(rendered)
                self.assertEqual(page['width'], image.width)
                self.assertEqual(image.width, 2400)

    def test_large_source_renders_from_the_hashed_file_handle(self):
        data = self.blank_pdf(1)
        # Place 40 MiB of PDF whitespace in front of the cross-reference table.
        # Existing object offsets stay valid; only the table's location changes.
        header, reference = data.rsplit(b'startxref', 1)
        offset = int(reference.split()[0])
        padding = 40 * 1024 ** 2
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            source = root / '01_原始材料' / str(uuid.uuid4()) / (str(uuid.uuid4()) + '.pdf')
            out = root / '02_解析中间产物' / str(uuid.uuid4()) / 'ocr.json'
            source.parent.mkdir(parents=True)
            out.parent.mkdir(parents=True)
            with source.open('wb') as stream:
                stream.write(header[:offset])
                stream.seek(offset + padding)
                stream.write(header[offset:] + b'startxref\n' + str(offset + padding).encode() + b'\n%%EOF\n')
            with source.open('rb') as stream:
                digest = hashlib.sha256()
                for chunk in iter(lambda: stream.read(1024 ** 2), b''):
                    digest.update(chunk)
            params = dict(inputPath=str(source), outputPath=str(out), format='pdf',
                          inputIdentity=native_identity(source), outputDirectoryIdentity=native_identity(out.parent),
                          sourceSha256=digest.hexdigest())
            with patch.object(paddle_ocr, 'recognize_page', return_value=[]):
                result = paddle_ocr.ocr(params, lambda *_: None)
            self.assertEqual(result['pageCount'], 1)
            self.assertEqual(result['sourceSha256'], digest.hexdigest())
            self.assertTrue((out.parent / 'pages/page-0001.png').is_file())

    def test_large_pdf_releases_each_pil_image_before_next_render_and_passes_quality(self):
        data = self.blank_pdf(250)
        with tempfile.TemporaryDirectory() as temp:
            out = Path(temp)
            params = {'format': 'pdf', 'sourceSha256': hashlib.sha256(data).hexdigest(),
                      'outputDirectoryIdentity': native_identity(out)}
            previous = []
            render = PdfPage.render
            def check_closed():
                if previous:
                    with self.assertRaises(ValueError):
                        previous[0].getpixel((0, 0))
            def render_page(page, **kw):
                check_closed()
                return render(page, **kw)
            def recognize(image):
                image.getpixel((0, 0))
                previous[:] = [image]
                return []
            with patch.object(mineru_ocr, '_prepare', return_value=nullcontext((data, out / 'ocr.json', out))), \
                    patch.object(PdfPage, 'render', render_page), \
                    patch.object(paddle_ocr, 'recognize_page', recognize):
                result = paddle_ocr.ocr(params, lambda *_: None)
            self.assertEqual(result['quality']['blankPages'], list(range(1, 251)))
            self.assertTrue((out / 'pages/page-0250.png').is_file())
            check_closed()

    def test_page_count_and_password_report_specific_errors_before_rendering(self):
        encrypted = (ROOT.parent / 'ocr-password.pdf').read_bytes()
        with PdfDocument(encrypted, password='test-open') as document:
            self.assertEqual(len(document), 1)
        for data, code in [(encrypted, 'PDF_ENCRYPTED'), (self.blank_pdf(0), 'INVALID_PDF'),
                           (self.blank_pdf(1001), 'DOCUMENT_LIMIT_EXCEEDED')]:
            with self.subTest(code=code), tempfile.TemporaryDirectory() as temp:
                out = Path(temp)
                with self.assertRaisesRegex(mineru_ocr.OcrError, '^' + code + '$'):
                    list(mineru_ocr._render_pages(data, out, native_identity(out), mineru_ocr.ArtifactBudget()))
                self.assertEqual(list((out / 'pages').glob('*.png')), [])

    def test_recognition_failure_closes_borrowed_image_before_returning(self):
        data = self.blank_pdf(2)
        with tempfile.TemporaryDirectory() as temp:
            out, seen = Path(temp), []
            params = {'format': 'pdf', 'sourceSha256': hashlib.sha256(data).hexdigest(),
                      'outputDirectoryIdentity': native_identity(out)}
            def fail(image):
                seen.append(image)
                raise paddle_ocr.OcrError('MODEL_LOAD_FAILED')
            with patch.object(mineru_ocr, '_prepare', return_value=nullcontext((data, out / 'ocr.json', out))), \
                    patch.object(paddle_ocr, 'recognize_page', side_effect=fail), \
                    self.assertRaisesRegex(paddle_ocr.OcrError, '^MODEL_LOAD_FAILED$'):
                paddle_ocr.ocr(params, lambda *_: None)
            self.assertEqual(len(seen), 1)
            with self.assertRaises(ValueError):
                seen[0].getpixel((0, 0))
            self.assertFalse((out / 'pages/page-0002.png').exists())
            self.assertFalse((out / 'ocr.json').exists())


if __name__ == '__main__':
    unittest.main()

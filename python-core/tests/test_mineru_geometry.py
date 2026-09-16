"""Real fixed PDFium geometry, independent of model inference."""
import sys
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / 'python-core'), str(ROOT / '.runtime/mineru-3.4.5-cpu/packages')]
import pypdfium2
from desensitizer_core.mineru_ocr import pixel_to_pdf


class Geometry(unittest.TestCase):
    def test_rotated_cropped_page_maps_back_to_original_pdf_space(self):
        with pypdfium2.PdfDocument(ROOT / 'tests/fixtures/T04.3/rotated-cropped.pdf') as pdf:
            page = pdf[0]
            bitmap = page.render(scale=1)
            try:
                self.assertEqual((bitmap.width, bitmap.height), (680, 540))
                self.assertEqual(page.get_rotation(), 90)
                actual = pixel_to_pdf(bitmap, page)
                for got, want in zip(actual, [0, 1, 1, 0, 30, 80]):
                    self.assertAlmostEqual(got, want, places=6)
            finally:
                bitmap.close()
                page.close()

    def test_upright_scanned_page_uses_top_left_pixel_origin(self):
        with pypdfium2.PdfDocument(ROOT / 'tests/fixtures/T04.3/synthetic-scan.pdf') as pdf:
            page = pdf[0]
            bitmap = page.render(scale=2)
            try:
                for got, want in zip(pixel_to_pdf(bitmap, page), [.5, 0, 0, -.5, 0, 800]):
                    self.assertAlmostEqual(got, want, places=6)
                self.assertEqual(page.get_textpage().get_text_range(), '')
            finally:
                bitmap.close()
                page.close()


if __name__ == '__main__':
    unittest.main()

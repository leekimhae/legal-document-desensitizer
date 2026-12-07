"""Paddle page output is converted into the existing safe OCR document shape."""
import hashlib
import importlib
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import uuid

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from test_mineru_ocr import _Document, _Page, native_identity


class PaddleOcrTests(unittest.TestCase):
    def module(self):
        self.assertTrue((REPO / 'python-core/desensitizer_core/paddle_ocr.py').is_file(),
                        'Paddle OCR conversion has not been implemented')
        return importlib.import_module('desensitizer_core.paddle_ocr')

    def test_pixel_quadrilaterals_become_normalized_boxes_in_original_image_space(self):
        o = self.module()
        result = {'rec_texts': ['日期208元', '第二行'],
                  'rec_polys': [[[20, 40], [100, 45], [95, 120], [25, 115]],
                                [[0, 0], [40, 0], [40, 20], [0, 20]]],
                  'rec_scores': [0.98, 0.25]}
        self.assertEqual(o.normalize_result(result, 200, 200), [
            {'type': 'text', 'bbox': [0.1, 0.2, 0.5, 0.6], 'content': '日期208元'},
            {'type': 'text', 'bbox': [0, 0, 0.2, 0.1], 'content': '第二行'}])

    def test_bad_or_misaligned_recognition_outputs_are_rejected(self):
        o = self.module()
        good = [[0, 0], [10, 0], [10, 20], [0, 20]]
        bad = [
            {'rec_texts': ['one'], 'rec_polys': []},
            {'rec_texts': ['one'], 'dt_polys': [good]},
            {'rec_texts': ['one'], 'rec_polys': [[[True, 0], [10, 0], [10, 20], [0, 20]]]},
            {'rec_texts': ['one'], 'rec_polys': [[[float('nan'), 0], [10, 0], [10, 20], [0, 20]]]},
            {'rec_texts': ['one'], 'rec_polys': [[[0, 0]] * 3]},
            {'rec_texts': ['one'], 'rec_polys': [[[0, float('inf')]] * 4]},
            {'rec_texts': [None], 'rec_polys': [good]},
        ]
        for result in bad:
            with self.subTest(result=result), self.assertRaises(o.OcrError):
                o.normalize_result(result, 200, 200)
        self.assertEqual(o.normalize_result({'rec_texts': [], 'rec_polys': []}, 200, 200), [])

    def test_edge_coordinates_are_clipped_and_zero_area_noise_is_skipped(self):
        o = self.module()
        result = {'rec_texts': ['edge', 'flat', 'past-edge', 'valid'],
                  'rec_polys': [[[-2, -1], [202, 0], [201, 102], [0, 99]],
                                [[10, 20], [20, 20], [18, 20], [10, 20]],
                                [[-3, 0], [-1, 0], [-1, 5], [-3, 5]],
                                [[25, 10], [50, 10], [50, 80], [25, 80]]]}
        self.assertEqual(o.normalize_result(result, 200, 100), [
            {'type': 'text', 'bbox': [0, 0, 1, 1], 'content': 'edge'},
            {'type': 'text', 'bbox': [.125, .1, .25, .8], 'content': 'valid'}])

    def test_too_many_raw_boxes_have_a_document_limit_code(self):
        o = self.module()
        count = o._artifacts.MAX_BLOCKS_PER_PAGE + 1
        with self.assertRaisesRegex(o.OcrError, '^DOCUMENT_LIMIT_EXCEEDED$'):
            o.normalize_result({'rec_texts': [''] * count,
                                'rec_polys': [[[0, 0]] * 4] * count}, 1, 1)

    def test_predict_receives_contiguous_bgr_and_uses_recognition_polygons(self):
        o = self.module()
        import numpy
        from PIL import Image
        inputs = []
        class Client:
            def predict(self, image):
                inputs.append(image)
                yield {'rec_texts': ['208元'],
                       'rec_polys': numpy.array([[[0, 0], [2, 0], [2, 1], [0, 1]]]),
                       'dt_polys': numpy.array([[[0, 0], [1, 0], [1, 1], [0, 1]]]),
                       'rec_scores': numpy.array([0.99])}
        with patch.object(o.paddle_adapter, '_client', Client()):
            blocks = o.recognize_page(Image.new('RGB', (2, 1), (10, 20, 30)))
        self.assertEqual(inputs[0].tolist(), [[[30, 20, 10], [30, 20, 10]]])
        self.assertTrue(inputs[0].flags['C_CONTIGUOUS'])
        self.assertEqual(blocks, [{'type': 'text', 'bbox': [0, 0, 1, 1], 'content': '208元'}])

    def test_predict_must_return_exactly_one_page(self):
        o = self.module()
        from PIL import Image
        page = {'rec_texts': [], 'rec_polys': []}
        for results in ([], [page, page]):
            class Client:
                def predict(self, _image):
                    return iter(results)
            with self.subTest(count=len(results)), patch.object(o.paddle_adapter, '_client', Client()), \
                    self.assertRaises(o.OcrError):
                o.recognize_page(Image.new('RGB', (2, 2)))

    def run_ocr(self, recognize, data=b'%PDF synthetic'):
        o = self.module()
        h = importlib.import_module('desensitizer_core.mineru_ocr')
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / '01_原始材料' / str(uuid.uuid4()) / (str(uuid.uuid4()) + '.pdf')
            source.parent.mkdir(parents=True)
            source.write_bytes(data)
            digest = hashlib.sha256(source.read_bytes()).hexdigest()
            output = root / '02_解析中间产物' / str(uuid.uuid4()) / 'ocr.json'
            output.parent.mkdir(parents=True)
            policy = root / 'policy.json'
            policy.write_text(json.dumps({'schemaVersion': 1, 'scope': 'synthetic-ocr-only',
                'productionReady': False, 'allowedSourceSha256': [digest]}), encoding='utf-8')
            params = {'inputPath': str(source), 'outputPath': str(output), 'format': 'pdf',
                      'sourceSha256': digest, 'inputIdentity': native_identity(source),
                      'outputDirectoryIdentity': native_identity(output.parent)}
            trace, stages = [], []
            fake_pdfium = type('Pdfium', (), {'PdfDocument': lambda _, data: _Document(data, trace)})()
            def recognize_page(image):
                trace.append('recognize-%d' % image.page)
                return recognize(image.page)
            with patch.object(o, 'POLICY', policy, create=True), \
                    patch.object(h, 'POLICY', root / 'old-policy-must-not-be-read.json'), \
                    patch.object(h, '_pdfium', return_value=fake_pdfium), \
                    patch.object(o, 'recognize_page', side_effect=recognize_page):
                result = o.ocr(params, lambda *stage: stages.append(stage))
            manifest = json.loads(output.read_bytes())
            return result, manifest, trace, stages

    def test_every_page_keeps_pdf_coordinates_and_real_quality_without_fake_logprobs(self):
        result, manifest, trace, stages = self.run_ocr(lambda page: [
            {'type': 'text', 'bbox': [0.1, 0.2, 0.5, 0.6], 'content': '第%d页208元' % page}])
        self.assertEqual(trace, ['render-1', 'recognize-1', 'close-1',
                                 'render-2', 'recognize-2', 'close-2'])
        self.assertEqual(stages, [('rendering', 50), ('recognizing', 60), ('writing', 90)])
        self.assertEqual(manifest['engine'], 'mineru')
        self.assertEqual(manifest['blocks'][0]['bbox'], [20, 40, 100, 120])
        self.assertEqual(manifest['blocks'][0]['pdfQuad'], [30, 170, 110, 170, 110, 90, 30, 90])
        self.assertEqual(result['quality']['confidence'], {'available': False, 'tokenCount': 0,
            'meanLogprobMilli': None, 'minLogprobMilli': None, 'perplexityMilli': None,
            'scoredBlocks': 0, 'totalBlocks': 2, 'reason': 'LOGPROBS_UNAVAILABLE'})
        self.assertIs(result['productionReady'], False)

    def test_blank_pages_are_preserved_for_quality_review(self):
        result, manifest, _, _ = self.run_ocr(lambda page: [] if page == 1 else [
            {'type': 'text', 'bbox': [0.1, 0.2, 0.5, 0.6], 'content': '有效文字'}])
        self.assertEqual(result['pageCount'], 2)
        self.assertEqual(result['quality']['blankPages'], [1])
        self.assertEqual(result['quality']['blankRatePermille'], 500)
        self.assertEqual([block['page'] for block in manifest['blocks']], [2])

    def test_subpixel_noise_cannot_collapse_a_box_in_the_final_manifest(self):
        o = self.module()
        result = {'rec_texts': ['unrepresentable', 'thin', 'normal'],
                  'rec_polys': [[[1, 2], [1 + 1e-11, 2], [1 + 1e-11, 6], [1, 6]],
                                [[6, 2], [6.00000003, 2], [6.00000003, 8], [6, 8]],
                                [[20, 20], [22, 20], [22, 21], [20, 21]]]}
        _, manifest, _, _ = self.run_ocr(lambda _: o.normalize_result(result, 200, 200))
        blocks = [block for block in manifest['blocks'] if block['page'] == 1]
        self.assertEqual([(b['id'], b['text'], b['bbox']) for b in blocks], [
            ('p0001-b0001', 'thin', [6, 2, 6.00000003, 8]),
            ('p0001-b0002', 'normal', [20, 20, 22, 21])])

    def test_zero_byte_pdf_source_reports_invalid_pdf(self):
        with self.assertRaisesRegex(self.module().OcrError, '^INVALID_PDF$'):
            self.run_ocr(lambda _: [], data=b'')

    def test_paddle_requests_300_dpi_while_shared_mineru_default_is_unchanged(self):
        scales = []
        render = _Page.render
        def record(page, scale):
            scales.append(scale)
            return render(page, scale)
        with patch.object(_Page, 'render', record):
            result, _, _, _ = self.run_ocr(lambda _page: [])
        self.assertEqual(scales, [300 / 72, 300 / 72])
        self.assertEqual(result['quality']['blankPages'], [1, 2])
        self.assertEqual(result['quality']['blankRatePermille'], 1000)


if __name__ == '__main__':
    unittest.main()

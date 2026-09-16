"""Actual text layers, whole-document routing and non-content quality reports."""
import hashlib
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from types import SimpleNamespace

sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core.markitdown_adapter import (
    AdapterError, _sample_page_numbers, convert_document, sample_pdf,
)

ROOT = REPO / 'tests/fixtures/T03.4'
CASES = json.loads((ROOT / 'cases.json').read_text('utf-8'))['cases']


class PdfQualityTests(unittest.TestCase):
    def test_pdf_route_sampling_positions_are_literal_and_deterministic(self):
        self.assertEqual(_sample_page_numbers(1), [1])
        self.assertEqual(_sample_page_numbers(4), [1, 2, 3, 4])
        self.assertEqual(_sample_page_numbers(20), [1, 5, 10, 15, 20])

    def test_pdf_route_sample_reads_only_selected_pages(self):
        from desensitizer_core import markitdown_adapter as adapter
        convert_document((ROOT / 'text-english.pdf').read_bytes(), 'pdf')
        import pdfplumber
        touched = []
        class Pages:
            def __len__(self): return 20
            def __getitem__(self, index):
                touched.append(index + 1)
                return object()
        class Document:
            pages = Pages()
            doc = SimpleNamespace(encryption=None)
            def __enter__(self): return self
            def __exit__(self, *_): return False
        metric = lambda _page, number: {'page': number, 'chars': 20, 'badChars': 0,
                                         'imageCoveragePermille': 0, 'reasons': []}
        with patch.object(pdfplumber, 'open', return_value=Document()), \
             patch.object(adapter, '_pdf_page_metric', side_effect=metric):
            result = sample_pdf(b'%PDF-synthetic sampling fixture')
        self.assertEqual(touched, [1, 5, 10, 15, 20])
        self.assertEqual(result['samplePages'], touched)
        self.assertEqual([page['page'] for page in result['pages']], touched)
        self.assertEqual(result['preferredEngine'], 'markitdown')

    def test_pdf_route_sample_is_metadata_only_and_aggregates_reasons(self):
        from desensitizer_core import markitdown_adapter as adapter
        data = (ROOT / 'mixed-pages.pdf').read_bytes()
        with patch.object(adapter, '_load_converters', side_effect=AssertionError('MarkItDown converter invoked')):
            result = sample_pdf(data)
        self.assertEqual(set(result), {'policyVersion', 'pageCount', 'totalChars', 'samplePages', 'pages',
                                      'reasons', 'preferredEngine', 'sourceSha256'})
        self.assertEqual(result['policyVersion'], 'pdf-route-v1')
        self.assertEqual(result['pageCount'], 2)
        self.assertEqual(result['samplePages'], [1, 2])
        self.assertEqual([page['page'] for page in result['pages']], result['samplePages'])
        self.assertEqual(result['totalChars'], sum(page['chars'] for page in result['pages']))
        self.assertEqual(result['reasons'], sorted({reason for page in result['pages']
                                                    for reason in page['reasons']}))
        self.assertEqual(result['preferredEngine'], 'mineru')
        self.assertEqual(result['sourceSha256'], hashlib.sha256(data).hexdigest())
        self.assertNotIn('Local PDF evidence', json.dumps(result))

    def test_final_markdown_loss_and_failure_are_routed(self):
        from desensitizer_core import markitdown_adapter as adapter
        data = (ROOT / 'text-english.pdf').read_bytes()
        convert_document(data, 'pdf')  # Activate verified dependencies before isolating this one call.
        stream_info, converters = adapter._load_converters()
        for output, reason in [('', 'TEXT_LOSS'), ('\ufffd' * 100, 'GARBLED_TEXT'), (None, 'MARKITDOWN_FAILED')]:
            class Converter:
                def convert(self, *args, **kwargs):
                    if output is None: raise ValueError('SYNTHETIC_PRIVATE_EXCEPTION')
                    return SimpleNamespace(markdown=output)
            with patch.object(adapter, '_load_converters', return_value=(stream_info, {**converters, 'pdf': Converter})):
                result = convert_document(data, 'pdf')
            self.assertEqual(result.markdown, '')
            self.assertIn(reason, result.mineru_request['quality']['reasons'])
            self.assertNotIn('SYNTHETIC_PRIVATE_EXCEPTION', json.dumps(result.mineru_request))

    def test_low_quality_does_not_execute_primary_converter(self):
        from desensitizer_core import markitdown_adapter as adapter
        data = (ROOT / 'scan-only.pdf').read_bytes()
        convert_document(data, 'pdf')
        stream_info, converters = adapter._load_converters()
        with patch.object(adapter, '_load_converters', return_value=(stream_info, {**converters, 'pdf': lambda: self.fail('primary invoked for scan')})):
            self.assertEqual(convert_document(data, 'pdf').mineru_request['engine'], 'mineru')


def regression(case):
    def check(self):
        data = (ROOT / case['file']).read_bytes()
        self.assertEqual(hashlib.sha256(data).hexdigest(), case['sha256'])
        if case.get('error'):
            with self.assertRaises(AdapterError) as caught: convert_document(data, 'pdf')
            self.assertEqual(caught.exception.code, case['error'])
            return
        result = convert_document(data, 'pdf')
        self.assertEqual(result.source_sha256, case['sha256'])
        self.assertEqual(result.pdf_quality['pageCount'], case['pages'])
        if case['engine'] == 'mineru':
            self.assertEqual(result.markdown, '')
            self.assertEqual(result.mineru_request['engine'], 'mineru')
            self.assertEqual(result.mineru_request['state'], 'pending-runtime')
            self.assertEqual(result.mineru_request['sourceSha256'], case['sha256'])
            self.assertIn(case['reason'], result.pdf_quality['reasons'])
            self.assertNotIn('synthetic text', json.dumps(result.mineru_request))
        else:
            self.assertIsNone(result.mineru_request)
            self.assertTrue(result.markdown.strip())
            self.assertEqual(result.pdf_quality['reasons'], [])
            self.assertIn('合成民事案件材料' if case['id'] == 'text-chinese' else 'Local PDF evidence', result.markdown)
    return check


for case in CASES: setattr(PdfQualityTests, 'test_' + case['id'].replace('-', '_'), regression(case))
if __name__ == '__main__': unittest.main()

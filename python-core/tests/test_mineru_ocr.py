"""Synthetic-only tests for bounded per-page MinerU OCR."""
import hashlib
import importlib
import io
import json
import math
import os
from pathlib import Path
import struct
import sys
import tempfile
import types
import unittest
from unittest.mock import patch
import uuid

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
MODULE = REPO / 'python-core/desensitizer_core/mineru_ocr.py'


def native_identity(path):
    if os.name != 'nt':
        info = path.stat()
        return f'{info.st_dev:08x}:{info.st_ino:016x}'
    import ctypes
    from ctypes import wintypes
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.CreateFileW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD,
                                  ctypes.c_void_p, wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
    kernel.CreateFileW.restype = wintypes.HANDLE
    kernel.GetFileInformationByHandle.argtypes = [wintypes.HANDLE, ctypes.c_void_p]
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    handle = kernel.CreateFileW(str(path), 0x80, 7, None, 3, 0x02000000, None)
    if handle == ctypes.c_void_p(-1).value:
        raise OSError('identity open failed')
    try:
        data = (ctypes.c_byte * 52)()
        if not kernel.GetFileInformationByHandle(handle, data):
            raise OSError('identity read failed')
        fields = struct.unpack('<13I', bytes(data))
        return f'{fields[7]:08x}:{fields[11]:08x}{fields[12]:08x}'
    finally:
        kernel.CloseHandle(handle)


class _Image:
    def __init__(self, page, size=(200, 200), trace=None):
        self.page = page
        self.size = size
        self.width, self.height = size
        self.trace = trace

    def close(self):
        if self.trace is not None:
            self.trace.append('close-%d' % self.page)

    def crop(self, box):
        return _Image(self.page, (max(1, int(math.ceil(box[2]) - math.floor(box[0]))),
                                  max(1, int(math.ceil(box[3]) - math.floor(box[1])))))

    def save(self, stream, format):
        assert format == 'PNG'
        stream.write(('PNG-%s-%sx%s' % (self.page, self.width, self.height)).encode())


class _Position:
    def to_page(self, x, y):
        return x + 10, 210 - y


class _Bitmap:
    def __init__(self, page, trace):
        self.width = self.height = 200
        self.image = _Image(page, (200, 200), trace)
        self.trace = trace

    def to_pil(self):
        return self.image

    def get_posconv(self, _page):
        return _Position()

    def close(self):
        pass


class _Page:
    def __init__(self, number, trace):
        self.number, self.trace = number, trace

    def get_size(self):
        return 72.0, 72.0

    def get_rotation(self):
        return 0

    def get_cropbox(self):
        return 0.0, 0.0, 72.0, 72.0

    def render(self, scale):
        self.trace.append('render-%d' % self.number)
        self.scale = scale
        return _Bitmap(self.number, self.trace)

    def close(self):
        pass


class _Document:
    def __init__(self, _data, trace):
        self.pages = [_Page(1, trace), _Page(2, trace)]

    def __len__(self):
        return len(self.pages)

    def __getitem__(self, index):
        return self.pages[index]

    def close(self):
        pass


class OcrTests(unittest.TestCase):
    def module(self):
        self.assertTrue(MODULE.is_file(), 'bounded MinerU OCR module is not implemented')
        return importlib.import_module('desensitizer_core.mineru_ocr')

    def test_normalized_bbox_maps_to_literal_pixels_and_pdf_quad(self):
        o = self.module()
        page = {'page': 1, 'width': 200, 'height': 200, 'pixelToPdf': [1, 0, 0, -1, 10, 210]}
        blocks = o.normalize_blocks([{'type': 'text', 'bbox': [.1, .2, .5, .6], 'content': '正文'}], page, None, None)
        self.assertEqual(blocks, [{'id': 'p0001-b0001', 'kind': 'paragraph', 'sourceType': 'text', 'page': 1,
            'bbox': [20, 40, 100, 120], 'pdfQuad': [30, 170, 110, 170, 110, 90, 30, 90],
            'text': '正文', 'html': None, 'crop': None}])

    def test_real_mineru_list_and_dict_subclasses_are_accepted(self):
        o = self.module()
        class ExtractResult(list):
            pass
        class ContentBlock(dict):
            pass
        page = {'page': 1, 'width': 200, 'height': 200, 'pixelToPdf': [1, 0, 0, -1, 10, 210]}
        blocks = o.normalize_blocks(ExtractResult([ContentBlock(type='text', bbox=[.1, .2, .5, .6], content='正文')]),
                                    page, None, None)
        self.assertEqual(blocks[0]['bbox'], [20, 40, 100, 120])

    def test_nonfinite_out_of_range_reversed_and_invalid_source_type_are_rejected(self):
        o = self.module()
        page = {'page': 1, 'width': 200, 'height': 200, 'pixelToPdf': [1, 0, 0, -1, 10, 210]}
        bad = [[0, 0, math.nan, 1], [-.1, 0, .5, .5], [.7, .1, .5, .8], [0, 0, 1.1, 1]]
        for bbox in bad:
            with self.subTest(bbox=bbox), self.assertRaises(o.OcrError):
                o.normalize_blocks([{'type': 'text', 'bbox': bbox, 'content': ''}], page, None, None)
        with self.assertRaises(o.OcrError):
            o.normalize_blocks([{'type': 'External-Link', 'bbox': [0, 0, 1, 1], 'content': ''}], page, None, None)

    def test_table_html_is_inert_and_visual_blocks_require_crops(self):
        o = self.module()
        page = {'page': 1, 'width': 200, 'height': 200, 'pixelToPdf': [1, 0, 0, -1, 10, 210]}
        source = ('<table onclick="x"><tr><td colspan="2"><script>bad()</script>A</td>'
                  '<td><a href="https://bad.invalid">B</a><img onerror="x"></td></tr></table>')
        artifact = {'path': 'crops/p0001-b0001.png', 'sha256': 'a' * 64, 'bytes': 3}
        blocks = o.normalize_blocks([{'type': 'table', 'bbox': [.1, .2, .5, .6], 'content': source}],
                                    page, _Image(1), lambda *_: artifact)
        self.assertEqual(blocks[0]['html'], '<table><tr><td colspan="2">A</td><td>B</td></tr></table>')
        self.assertEqual(blocks[0]['crop'], artifact)
        self.assertNotIn('script', blocks[0]['html'])
        self.assertNotIn('http', blocks[0]['html'])
        plain = o.normalize_blocks([{'type': 'table', 'bbox': [.1, .2, .5, .6], 'content': '甲乙'}],
                                   page, _Image(1), lambda *_: artifact)
        self.assertEqual(plain[0]['html'], '<table><tr><td>甲乙</td></tr></table>')
        with self.assertRaises(o.OcrError):
            o.normalize_blocks([{'type': 'image', 'bbox': [.1, .2, .5, .6], 'content': '图'}], page, _Image(1), None)

    def test_duplicate_ids_fail_and_pdf_manifest_has_a_64_mib_limit(self):
        o = self.module()
        page = {'page': 1, 'width': 200, 'height': 200, 'pdfWidth': 72, 'pdfHeight': 72, 'rotation': 0,
                'cropBox': [0, 0, 72, 72], 'pixelToPdf': [1, 0, 0, -1, 10, 210],
                'image': {'path': 'pages/page-0001.png', 'sha256': 'a' * 64, 'bytes': 3}}
        block = {'id': 'p0001-b0001', 'kind': 'paragraph', 'sourceType': 'text', 'page': 1,
                 'bbox': [20, 40, 100, 120], 'pdfQuad': [30, 170, 110, 170, 110, 90, 30, 90],
                 'text': 'x', 'html': None, 'crop': None}
        doc = {'schemaVersion': 1, 'engine': 'mineru', 'productionReady': False, 'sourceSha256': 'b' * 64,
               'pageCount': 1, 'markdown': {'path': 'document.md', 'sha256': 'c' * 64, 'bytes': 1},
               'pages': [page], 'blocks': [block, dict(block)]}
        with self.assertRaises(o.OcrError):
            o.validate_document(doc)
        text = 'x' * 1_000_000
        doc['blocks'] = [dict(block, text=text, id=f'p0001-b{i:04d}') for i in range(1, 3)]
        self.assertGreater(len(o.encode_manifest(doc)), 1024**2)
        doc['blocks'] = [dict(block, text=text, id=f'p0001-b{i:04d}') for i in range(1, 69)]
        with self.assertRaisesRegex(o.OcrError, '^DOCUMENT_LIMIT_EXCEEDED$'):
            o.encode_manifest(doc)

    def test_total_artifact_budget_rejects_before_writing_excess_bytes(self):
        o = self.module()
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            budget = o.ArtifactBudget(4)
            self.assertEqual(o.ArtifactBudget().limit, 4 * 1024**3)
            with self.assertRaisesRegex(o.OcrError, '^DOCUMENT_LIMIT_EXCEEDED$'):
                o._write_new(root / 'too-large.bin', b'12345', root, native_identity(root), budget)
            self.assertFalse((root / 'too-large.bin').exists())

    def test_pdfium_position_converter_defines_matrix_without_rotation_guessing(self):
        o = self.module()
        self.assertEqual(o.pixel_to_pdf(_Bitmap(1, []), object()), [1, 0, 0, -1, 10, 210])

    @unittest.skipUnless((REPO / '.runtime/mineru-3.4.5-cpu/packages').is_dir(), 'Legacy MinerU runtime only')
    def test_generation_budget_preserves_real_pinned_layout_and_crop_quality_defaults_without_model(self):
        o = self.module()
        packages = str(REPO / '.runtime/mineru-3.4.5-cpu/packages')
        if packages not in sys.path:
            sys.path.insert(0, packages)
        from PIL import Image
        from mineru_vl_utils.mineru_client import MinerUClientHelper
        from transformers.models.qwen2_vl.image_processing_qwen2_vl import Qwen2VLImageProcessor

        helper = MinerUClientHelper('transformers', {}, {}, (1036, 1036), 28, 50, False, True, False, False, False, False)
        image_processor = Qwen2VLImageProcessor(min_pixels=50176, max_pixels=1605632)
        client = types.SimpleNamespace(helper=helper, sampling_params={},
            client=types.SimpleNamespace(processor=types.SimpleNamespace(image_processor=image_processor)))

        o._cap_generation(client)

        self.assertEqual(helper.prepare_for_layout(Image.new('RGB', (2400, 1200))).size, (1036, 1036))
        self.assertEqual(image_processor.get_number_of_image_patches(2400, 2400, {}), 8100)
        self.assertEqual(image_processor.max_pixels, 1605632)
        self.assertEqual(image_processor.size['longest_edge'], 1605632)

    def test_generation_budget_rejects_invalid_client_state_before_recognition(self):
        o = self.module()
        with self.assertRaises(o.OcrError):
            o._cap_generation(object())

    @unittest.skipUnless((REPO / '.runtime/mineru-3.4.5-cpu/packages').is_dir(), 'Legacy MinerU runtime only')
    def test_cpu_sdpa_switches_real_minimal_qwen_vision_and_text_and_matches_eager_vision_tokens(self):
        o = self.module()
        packages = str(REPO / '.runtime/mineru-3.4.5-cpu/packages')
        if packages not in sys.path:
            sys.path.insert(0, packages)
        import torch
        from transformers import Qwen2VLConfig, Qwen2VLForConditionalGeneration

        torch.manual_seed(41)
        config = Qwen2VLConfig(
            vision_config={'depth': 1, 'embed_dim': 32, 'hidden_size': 32, 'mlp_ratio': 2, 'num_heads': 4},
            text_config={'vocab_size': 256, 'hidden_size': 32, 'intermediate_size': 64,
                         'num_hidden_layers': 1, 'num_attention_heads': 4, 'num_key_value_heads': 2,
                         'max_position_embeddings': 64},
            image_token_id=250, video_token_id=251, vision_start_token_id=252, vision_end_token_id=253,
        )
        model = Qwen2VLForConditionalGeneration(config).eval()
        model.set_attn_implementation('eager')
        visual = model.visual
        grid = torch.tensor([[1, 2, 2]], dtype=torch.long)
        rotary = visual.rot_pos_emb(grid)
        position_embeddings = (torch.cat((rotary, rotary), dim=-1).cos(),
                               torch.cat((rotary, rotary), dim=-1).sin())
        tokens = torch.linspace(-1, 1, steps=128, dtype=torch.float32).reshape(4, 32)
        eager = visual.blocks[0].attn(tokens, torch.tensor([0, 4], dtype=torch.int32),
                                      position_embeddings=position_embeddings)

        o._enable_cpu_sdpa(types.SimpleNamespace(client=types.SimpleNamespace(model=model)))

        self.assertEqual(model.config.vision_config._attn_implementation, 'sdpa')
        self.assertEqual(model.config.text_config._attn_implementation, 'sdpa')
        sdpa = visual.blocks[0].attn(tokens, torch.tensor([0, 4], dtype=torch.int32),
                                     position_embeddings=position_embeddings)
        self.assertTrue(torch.allclose(eager, sdpa, rtol=1e-5, atol=1e-6))

    def test_cpu_sdpa_rejects_missing_dynamic_qwen_interface_before_recognition(self):
        o = self.module()
        with self.assertRaises(o.OcrError) as caught:
            o._enable_cpu_sdpa(types.SimpleNamespace(client=types.SimpleNamespace(model=object())))
        self.assertEqual(caught.exception.code, 'MODEL_LOAD_FAILED')

    def test_markdown_emitter_escapes_untrusted_paragraph_and_caption_syntax(self):
        o = self.module()
        raw = ('![outside](https://outside.invalid/image.png)\n'
               '[outside]: https://outside.invalid/reference\n'
               '```html\n<img src="https://outside.invalid/tag.png">\n```\n'
               '[click](https://outside.invalid/link)')
        crop = {'path': 'crops/p0001-b0002.png', 'sha256': 'a' * 64, 'bytes': 3}
        blocks = [
            {'id': 'p0001-b0001', 'kind': 'paragraph', 'page': 1, 'text': raw, 'html': None, 'crop': None},
            {'id': 'p0001-b0002', 'kind': 'image', 'page': 1, 'text': raw, 'html': None, 'crop': crop},
        ]

        markdown = o._markdown(blocks, 1).decode('utf-8')

        self.assertIn('![p0001-b0002](crops/p0001-b0002.png)', markdown)
        self.assertIn('!\\[outside\\]\\(https\\://outside.invalid/image.png\\)', markdown)
        self.assertIn('\\[outside\\]\\: https\\://outside.invalid/reference', markdown)
        self.assertIn('\\`\\`\\`html', markdown)
        self.assertIn('\\[click\\]\\(https\\://outside.invalid/link\\)', markdown)

    def run_synthetic_ocr(self, o, recognize, scores_enabled=False, verify_layout_context=False):
        """Run `ocr` over a synthetic two-page PDF; return what the caller can observe.

        `scores_enabled` states whether the pinned model is able to report
        log-probabilities, so the quality reports of both the scored and the
        degraded path stay deterministic without the fixed runtime.
        """
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            case_id, job_id = str(uuid.uuid4()), str(uuid.uuid4())
            source = root / case_id / '01_原始材料' / str(uuid.uuid4()) / (str(uuid.uuid4()) + '.pdf')
            output = root / case_id / '02_解析中间产物' / job_id / 'ocr.json'
            source.parent.mkdir(parents=True); output.parent.mkdir(parents=True)
            source.write_bytes(b'%PDF synthetic')
            digest = hashlib.sha256(source.read_bytes()).hexdigest()
            policy = root / 'ocr-policy.json'
            policy.write_text(json.dumps({'schemaVersion': 1, 'scope': 'synthetic-ocr-only',
                                          'productionReady': False, 'allowedSourceSha256': [digest]}), 'utf-8')
            trace = []
            class Client:
                def __init__(self):
                    self.scored = True
                    self.helper = types.SimpleNamespace(sampling_params={}, layout_image_size=(1036, 1036))
                    vision = types.SimpleNamespace(_attn_implementation='eager')
                    text = types.SimpleNamespace(_attn_implementation='eager')
                    class Model:
                        config = types.SimpleNamespace(vision_config=vision, text_config=text)

                        def set_attn_implementation(self, implementations):
                            vision._attn_implementation = implementations['vision_config']
                            text._attn_implementation = implementations['text_config']

                    self.client = types.SimpleNamespace(processor=types.SimpleNamespace(image_processor=types.SimpleNamespace(
                        min_pixels=50176, max_pixels=1605632,
                        size={'shortest_edge': 50176, 'longest_edge': 1605632})), model=Model())
                    self.sampling_params = {}

                def layout_detect(self, image, priority=None, scored=None):
                    return types.SimpleNamespace(layout_scored=object() if
                        (self.scored if scored is None else scored) else None)

                def two_step_extract(self, image):
                    if verify_layout_context and self.layout_detect(image).layout_scored is not None:
                        raise AssertionError('OCR unnecessarily requested whole-page layout scores')
                    trace.append('recognize-%d' % image.page)
                    return recognize(image.page)
            params = {'inputPath': str(source), 'outputPath': str(output), 'format': 'pdf', 'sourceSha256': digest,
                      'inputIdentity': native_identity(source), 'outputDirectoryIdentity': native_identity(output.parent)}
            sources = []
            def open_document(stream):
                self.assertEqual(stream.read(4), b'%PDF')
                sources.append(stream)
                return _Document(stream, trace)
            fake_pdfium = types.SimpleNamespace(PdfDocument=open_document)
            stages = []
            reason = None if scores_enabled else 'MODEL_GENERATE_UNAVAILABLE'
            with patch.object(o, 'POLICY', policy), patch.object(o, '_pdfium', return_value=fake_pdfium), \
                    patch.object(o, '_initialized_client', return_value=Client()), \
                    patch.object(o, '_enable_scored_confidence', return_value=reason):
                result = o.ocr(params, lambda *event: stages.append(event))
            self.assertTrue(sources[0].closed)
            return result, output.read_bytes(), trace, stages, digest

    def test_ocr_renders_and_releases_each_page_around_extraction_and_writes_manifest_last(self):
        o = self.module()
        result, payload, trace, stages, digest = self.run_synthetic_ocr(
            o, lambda page: [{'type': 'text', 'bbox': [.1, .2, .5, .6], 'content': '第%d页' % page}])

        self.assertEqual(trace, ['render-1', 'recognize-1', 'close-1', 'render-2', 'recognize-2', 'close-2'])
        self.assertEqual(stages, [('rendering', 50), ('recognizing', 60), ('writing', 90)])
        self.assertEqual({key: value for key, value in result.items() if key != 'quality'},
                         {'engine': 'mineru', 'state': 'ocr-complete', 'output': 'ocr.json',
                          'sha256': hashlib.sha256(payload).hexdigest(), 'bytes': len(payload),
                          'sourceSha256': digest, 'pageCount': 2, 'productionReady': False})
        manifest = json.loads(payload.decode('utf-8'))
        self.assertEqual(manifest['pageCount'], 2)
        self.assertEqual([b['bbox'] for b in manifest['blocks']], [[20, 40, 100, 120], [20, 40, 100, 120]])
        self.assertLessEqual(len(payload), 1024 * 1024)

    def test_ocr_disables_only_the_unused_layout_scores_inside_two_step_extraction(self):
        o = self.module()
        try:
            result, payload, trace, _stages, _digest = self.run_synthetic_ocr(
                o, lambda page: [{'type': 'text', 'bbox': [.1, .2, .5, .6], 'content': '第%d页' % page}],
                verify_layout_context=True)
        except o.OcrError:
            self.fail('OCR must finish while layout confidence is disabled inside two_step_extract')
        self.assertEqual(result['pageCount'], 2)
        self.assertEqual(trace, ['render-1', 'recognize-1', 'close-1', 'render-2', 'recognize-2', 'close-2'])
        self.assertEqual([block['text'] for block in json.loads(payload)['blocks']], ['第1页', '第2页'])

    def test_ocr_still_reports_quality_when_the_model_cannot_be_scored(self):
        o = self.module()
        result, payload, _trace, _stages, _digest = self.run_synthetic_ocr(
            o, lambda page: [{'type': 'text', 'bbox': [.1, .2, .5, .6], 'content': '第%d页' % page}])

        unavailable = {'available': False, 'tokenCount': 0, 'meanLogprobMilli': None, 'minLogprobMilli': None,
                       'perplexityMilli': None, 'scoredBlocks': 0, 'totalBlocks': 1,
                       'reason': 'MODEL_GENERATE_UNAVAILABLE'}
        self.assertEqual(result['quality'], {
            'policyVersion': 'ocr-quality-v1', 'pageCount': 2, 'totalChars': 6, 'totalBadChars': 0,
            'blankRatePermille': 0, 'garbledRatePermille': 0, 'blankPages': [], 'lowConfidencePages': [],
            'confidence': dict(unavailable, totalBlocks=2),
            'pages': [{'page': number, 'chars': 3, 'badChars': 0, 'blank': False, 'lowConfidence': False,
                       'confidence': dict(unavailable)} for number in (1, 2)]})
        # A missing score is a measurement gap, never a rewrite of the text.
        self.assertEqual([b['text'] for b in json.loads(payload.decode('utf-8'))['blocks']], ['第1页', '第2页'])

    def test_ocr_flags_the_low_confidence_page_from_real_model_logprobs(self):
        o = self.module()

        def recognize(page):
            logprobs = [-2.0, -3.0] if page == 1 else [-0.1, -0.2]
            return [{'type': 'text', 'bbox': [.1, .2, .5, .6], 'content': '第%d页' % page,
                     'scored': types.SimpleNamespace(logprobs=logprobs)}]

        result, payload, _trace, _stages, _digest = self.run_synthetic_ocr(o, recognize, scores_enabled=True)

        quality = result['quality']
        self.assertEqual(quality['totalChars'], 6)
        self.assertEqual(quality['lowConfidencePages'], [1])
        self.assertEqual(quality['confidence'], {'available': True, 'tokenCount': 4, 'meanLogprobMilli': -1325,
            'minLogprobMilli': -3000, 'perplexityMilli': 3762, 'scoredBlocks': 2, 'totalBlocks': 2, 'reason': None})
        self.assertEqual(quality['pages'][0]['confidence'], {'available': True, 'tokenCount': 2,
            'meanLogprobMilli': -2500, 'minLogprobMilli': -3000, 'perplexityMilli': 12182,
            'scoredBlocks': 1, 'totalBlocks': 1, 'reason': None})
        self.assertTrue(quality['pages'][0]['lowConfidence'])
        self.assertEqual(quality['pages'][1]['confidence'], {'available': True, 'tokenCount': 2,
            'meanLogprobMilli': -150, 'minLogprobMilli': -200, 'perplexityMilli': 1162,
            'scoredBlocks': 1, 'totalBlocks': 1, 'reason': None})
        self.assertFalse(quality['pages'][1]['lowConfidence'])
        self.assertEqual([b['text'] for b in json.loads(payload.decode('utf-8'))['blocks']], ['第1页', '第2页'])


if __name__ == '__main__':
    unittest.main()

"""Fixed-name WB-03 Sidecar input and pagewise safe products."""
import base64
import copy
import hashlib
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path[:0] = [str(REPO / 'python-core'), str(Path(__file__).parent)]

from desensitizer_core import sidecar_worker as worker  # noqa: E402
from desensitizer_core.sensitive import regions  # noqa: E402
from test_final_regions import case, mixed_case, source_documents  # noqa: E402

IDENTITY = '00000000:0000000000000000'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def prepare(root, *, all_keep=False, mixed=False, fixture=None):
    if fixture is not None:
        materials, receipt, decision, draft, documents = fixture
    elif mixed:
        materials, receipt, decision, draft, documents = mixed_case()
    else:
        materials, receipt, decision, draft = case(all_keep=all_keep)
        documents = source_documents([{'documentId': item['documentId'], 'text': item['text']}
                                      for item in materials], {item['documentId'] for item in materials})
    job = root / 'job'
    source = job / 'region-input'
    source.mkdir(parents=True)
    metadata = copy.deepcopy(materials)
    pages = []
    for material_index, item in enumerate(metadata, 1):
        for page_index, page in enumerate(item['pages'], 1):
            blob = base64.b64decode(page.pop('image'))
            name = f'page-{material_index:04d}-{page_index:04d}.png'
            (source / name).write_bytes(blob)
            page['imageSha256'] = digest(blob)
            page['channels'] = 3
            pages.append({'documentId': item['documentId'], 'page': page_index,
                          'name': name, 'bytes': len(blob), 'sha256': digest(blob),
                          'identity': IDENTITY})
    index = {'version': 'region-input-v2', 'sourceKind': 'ocr-verified-files', 'caseDocuments': documents,
             'materials': metadata, 'receipt': receipt, 'decision': decision,
             'manualDraft': draft, 'pages': pages}
    body = json.dumps(index, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    (source / 'index.json').write_bytes(body)
    request = {'method': 'sensitive.region-final-plan',
               'params': {'inputPath': str(root), 'outputPath': str(job),
                          'inputIdentity': IDENTITY, 'outputDirectoryIdentity': IDENTITY,
                          'input': {'indexSha256': digest(body), 'indexBytes': len(body),
                                    'indexIdentity': IDENTITY}}}
    return request, job, index, materials


class RegionFiles(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.request, self.job, self.index, self.materials = prepare(self.root)
        self.open = patch.object(worker, '_open_verified',
                                 side_effect=lambda path, _identity, directory=False:
                                 os.open(path, os.O_RDONLY))
        self.inputs = patch.object(worker, '_case_inputs', return_value=(self.root, self.job))
        self.open.start()
        self.inputs.start()
        self.addCleanup(self.open.stop)
        self.addCleanup(self.inputs.stop)

    def test_final_plan_and_pagewise_products_use_fixed_job_files(self):
        planned = worker.case_region_final_plan(self.request, self.job)['receipt']
        self.assertEqual(planned['planDigest'], regions.plan_final_regions(
            self.index['materials'], self.index['receipt'], self.index['decision'],
            self.index['manualDraft'], verified_images=True,
            case_documents=self.index['caseDocuments'])['planDigest'])
        rendering = copy.deepcopy(self.request)
        rendering['method'] = 'sensitive.region-render'
        rendering['params']['input']['planDigest'] = planned['planDigest']
        result = worker.case_region_render(rendering, self.job)['receipt']
        self.assertEqual(result['planDigest'], planned['planDigest'])
        self.assertEqual(len(result['pages']), 1)
        output = self.job / 'region-output' / result['pages'][0]['name']
        self.assertEqual(digest(output.read_bytes()), result['pages'][0]['sha256'])
        self.assertGreater(result['pages'][0]['changedPixelCount'], 0)

    def test_staged_page_at_macos_fixture_resolution_keeps_its_original_pixels(self):
        # PDFium rasterizes the 1500 x 700, 145 dpi acceptance PDF to this size.
        width, height = 2400, 1121
        blob = regions.encode_image(width, height, 3, b'\xff' * (width * height * 3))
        source = self.index['pages'][0]
        source.update(bytes=len(blob), sha256=digest(blob))
        staging = self.job / 'region-input'
        (staging / source['name']).write_bytes(blob)
        page = self.index['materials'][0]['pages'][0]
        page.update(width=width, height=height, imageSha256=digest(blob))
        body = json.dumps(self.index, ensure_ascii=False).encode()
        (staging / 'index.json').write_bytes(body)
        reference = self.request['params']['input']
        reference.update(indexSha256=digest(body), indexBytes=len(body))

        with self.assertRaisesRegex(regions.PngError, 'too many pixels'):
            regions.decode_image(blob)  # The in-memory preview has a smaller pixel budget.
        plan = worker.case_region_final_plan(self.request, self.job)['receipt']
        self.assertTrue(plan['publishable'])
        reference['planDigest'] = plan['planDigest']
        rendered = worker.case_region_render(self.request, self.job)['receipt']['pages'][0]
        result = (self.job / 'region-output' / rendered['name']).read_bytes()
        self.assertEqual(regions.read_dimensions(result), (width, height, 3))
        self.assertEqual(digest(result), rendered['sha256'])
        self.assertGreater(rendered['changedPixelCount'], 0)
        self.assertEqual(rendered['outsideChangedPixelCount'], 0)

    def test_v1_and_missing_case_scope_are_refused(self):
        for field in ('version', 'caseDocuments'):
            changed = copy.deepcopy(self.index)
            if field == 'version':
                changed[field] = 'region-input-v1'
            else:
                del changed[field]
            body = json.dumps(changed, ensure_ascii=False, separators=(',', ':')).encode()
            (self.job / 'region-input' / 'index.json').write_bytes(body)
            self.request['params']['input'].update(indexSha256=digest(body), indexBytes=len(body))
            with self.assertRaises(worker.EngineError):
                worker.case_region_final_plan(self.request, self.job)

    def test_mixed_worker_plans_and_renders_only_ocr_pages(self):
        root = self.root / 'mixed'
        request, job, index, _ = prepare(root, mixed=True)
        with patch.object(worker, '_case_inputs', return_value=(root, job)):
            try:
                plan = worker.case_region_final_plan(request, job)['receipt']
            except worker.EngineError as error:
                self.fail('The v2 mixed source index must be accepted: ' + error.code)
            request['method'] = 'sensitive.region-render'
            request['params']['input']['planDigest'] = plan['planDigest']
            rendered = worker.case_region_render(request, job)['receipt']
        self.assertEqual([item['documentId'] for item in rendered['pages']], ['m1'])
        self.assertEqual(len(index['caseDocuments']), 4)

    def test_ocr_suggestion_plan_uses_the_same_fixed_index(self):
        preview = copy.deepcopy(self.request)
        preview['method'] = 'sensitive.region-plan'
        answer = worker.case_region_plan(preview, self.job)['receipt']
        self.assertEqual(answer['regionVersion'], regions.REGIONS_VERSION)
        self.assertEqual(answer['materials'][0]['documentId'], 'm1')

    def test_wrong_index_digest_and_forged_page_name_refuse(self):
        changed = copy.deepcopy(self.request)
        changed['params']['input']['indexSha256'] = '0' * 64
        with self.assertRaises(worker.EngineError):
            worker.case_region_final_plan(changed, self.job)
        forged = copy.deepcopy(self.index)
        forged['pages'][0]['name'] = '../outside.png'
        body = json.dumps(forged, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
        (self.job / 'region-input' / 'index.json').write_bytes(body)
        changed['params']['input']['indexSha256'] = digest(body)
        changed['params']['input']['indexBytes'] = len(body)
        with self.assertRaises(worker.EngineError):
            worker.case_region_final_plan(changed, self.job)

    def test_stale_plan_refuses_before_output_directory_exists(self):
        rendering = copy.deepcopy(self.request)
        rendering['method'] = 'sensitive.region-render'
        rendering['params']['input']['planDigest'] = '0' * 64
        with self.assertRaises(worker.EngineError) as caught:
            worker.case_region_render(rendering, self.job)
        self.assertEqual(caught.exception.code, 'SENSITIVE_REGION_REGION_STALE')
        self.assertFalse((self.job / 'region-output').exists())

    def test_declared_page_over_ocr_file_limit_has_named_resource_refusal(self):
        forged = copy.deepcopy(self.index)
        forged['pages'][0]['bytes'] = regions.MAX_IMAGE_BYTES + 1
        body = json.dumps(forged, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
        (self.job / 'region-input' / 'index.json').write_bytes(body)
        changed = copy.deepcopy(self.request)
        changed['params']['input']['indexSha256'] = digest(body)
        changed['params']['input']['indexBytes'] = len(body)
        with self.assertRaises(worker.EngineError) as caught:
            worker.case_region_final_plan(changed, self.job)
        self.assertEqual(caught.exception.code, 'RESOURCE_LIMIT')

    def test_kept_page_is_byte_identical_in_output_file(self):
        root = self.root / 'kept'
        root.mkdir()
        request, job, _index, _materials = prepare(root, all_keep=True)
        plan = worker.case_region_final_plan(request, job)['receipt']
        request['method'] = 'sensitive.region-render'
        request['params']['input']['planDigest'] = plan['planDigest']
        result = worker.case_region_render(request, job)['receipt']
        name = result['pages'][0]['name']
        self.assertEqual((job / 'region-input' / name).read_bytes(),
                         (job / 'region-output' / name).read_bytes())
        self.assertFalse(result['pages'][0]['reencoded'])

    def test_cancel_after_first_page_leaves_no_committed_receipt(self):
        plan = worker.case_region_final_plan(self.request, self.job)['receipt']
        rendering = copy.deepcopy(self.request)
        rendering['method'] = 'sensitive.region-render'
        rendering['params']['input']['planDigest'] = plan['planDigest']

        class CancelAfterPage:
            checks = 0

            def check_running(self):
                self.checks += 1
                if self.checks == 3:
                    raise worker.WorkerError('CANCELLED')

        with self.assertRaises(worker.WorkerError) as caught:
            worker.case_region_render(rendering, self.job, CancelAfterPage())
        self.assertEqual(caught.exception.code, 'CANCELLED')
        output = self.job / 'region-output'
        self.assertTrue((output / 'page-0001-0001.png').exists())
        self.assertFalse((output / 'receipt.json').exists())

    def test_output_job_bound_refuses_before_first_page_commit(self):
        plan = worker.case_region_final_plan(self.request, self.job)['receipt']
        rendering = copy.deepcopy(self.request)
        rendering['method'] = 'sensitive.region-render'
        rendering['params']['input']['planDigest'] = plan['planDigest']
        with patch.object(worker, 'REGION_JOB_OUTPUT_LIMIT', 1):
            with self.assertRaises(worker.EngineError) as caught:
                worker.case_region_render(rendering, self.job)
        self.assertEqual(caught.exception.code, 'RESOURCE_LIMIT')
        self.assertFalse((self.job / 'region-output' / 'receipt.json').exists())
        self.assertFalse((self.job / 'region-output' / 'page-0001-0001.png').exists())


if __name__ == '__main__':
    unittest.main()

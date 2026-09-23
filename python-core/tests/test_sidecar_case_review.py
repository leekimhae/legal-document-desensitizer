"""The new case methods keep transport routing separate from review algorithms."""
import json
import base64
import hashlib
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core import sensitive, sidecar_worker  # noqa: E402


class ReviewCaseMethods(unittest.TestCase):
    def test_region_plan_uses_the_bound_case_materials(self):
        corpus = json.loads((REPO / 'tests/product/fixtures/region-materials.json').read_text(encoding='utf-8'))
        materials = corpus['cases'][0]['materials']
        documents = [{'documentId': item['documentId'], 'text': item['text']} for item in materials]
        policy = {'policyVersion': sensitive.POLICY_VERSION, 'enabled': list(sensitive.IMPLEMENTED_IDS)}
        receipt = sensitive.resolve(documents, policy, [])
        compact = []
        for material in materials:
            pages = []
            for page in material['pages']:
                image = base64.b64decode(page['image'])
                pages.append({'page': page['page'], 'width': page['width'], 'height': page['height'],
                              'imageSha256': hashlib.sha256(image).hexdigest(),
                              'channels': 3 if image[25] == 2 else 4, 'blocks': page['blocks']})
            compact.append({'documentId': material['documentId'], 'text': material['text'], 'pages': pages})
        request = {'method': 'sensitive.region-plan',
                   'params': {'input': {'materials': compact, 'receipt': receipt,
                                        'sourceKind': 'ocr-verified'}}}
        with patch.object(sidecar_worker, '_case_inputs'):
            answer = sidecar_worker.case_region_plan(request, REPO)
        self.assertEqual(answer['receipt']['regionVersion'], 'sensitive-regions-v1')
        self.assertEqual(answer['receipt']['stats']['materialCount'], len(materials))
        for material in answer['receipt']['materials']:
            for page in material['pages']:
                self.assertNotIn('image', page)

    def test_region_plan_rejects_extra_business_fields(self):
        request = {'method': 'sensitive.region-plan',
                   'params': {'input': {'materials': [], 'receipt': {}, 'path': 'outside'}}}
        with patch.object(sidecar_worker, '_case_inputs'):
            with self.assertRaises(sidecar_worker.WorkerError):
                sidecar_worker.case_region_plan(request, REPO)

    def test_manual_route_does_not_take_a_secret(self):
        request = {'method': 'sensitive.manual', 'params': {'input': {}}}
        with patch.object(sidecar_worker, 'case_manual', return_value={'receipt': {}}):
            answer = sidecar_worker._dispatch_case(request, REPO, object())
        self.assertEqual(answer, {'receipt': {}})


if __name__ == '__main__':
    unittest.main()

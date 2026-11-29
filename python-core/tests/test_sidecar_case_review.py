"""The new case methods keep transport routing separate from review algorithms."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core import sidecar_worker  # noqa: E402


class ReviewCaseMethods(unittest.TestCase):
    def test_region_plan_rejects_embedded_materials_after_file_migration(self):
        request = {'method': 'sensitive.region-plan',
                   'params': {'input': {'materials': [], 'receipt': {},
                                        'sourceKind': 'ocr-verified'}}}
        with patch.object(sidecar_worker, '_case_inputs', return_value=(REPO, REPO)):
            with self.assertRaises(sidecar_worker.EngineError) as caught:
                sidecar_worker.case_region_plan(request, REPO)
        self.assertEqual(caught.exception.code, 'SENSITIVE_REGION_INPUT_INVALID')

    def test_region_plan_rejects_extra_business_fields(self):
        request = {'method': 'sensitive.region-plan',
                   'params': {'input': {'materials': [], 'receipt': {}, 'path': 'outside'}}}
        with patch.object(sidecar_worker, '_case_inputs', return_value=(REPO, REPO)):
            with self.assertRaises(sidecar_worker.EngineError) as caught:
                sidecar_worker.case_region_plan(request, REPO)
        self.assertEqual(caught.exception.code, 'SENSITIVE_REGION_INPUT_INVALID')

    def test_manual_route_does_not_take_a_secret(self):
        request = {'method': 'sensitive.manual', 'params': {'input': {}}}
        with patch.object(sidecar_worker, 'case_manual', return_value={'receipt': {}}):
            answer = sidecar_worker._dispatch_case(request, REPO, object())
        self.assertEqual(answer, {'receipt': {}})


if __name__ == '__main__':
    unittest.main()

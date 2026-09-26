"""The sealed package must belong to the case named by the worker frame."""

from pathlib import Path
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).absolute().parents[1]))

from desensitizer_core import sidecar_worker as worker  # noqa: E402


class SealedCaseBinding(unittest.TestCase):
    def test_package_case_must_match_frame_case_id_before_any_publication_io(self):
        case_id = 'e19cb57a-d904-4516-bcc4-a959ed58d0ce'
        other_case = 'd10ab4be-5a1e-472d-9afd-569044d87350'
        case_job = 'e2fef54f-25a6-4e0e-a6aa-3822856980bf'
        publisher_job = 'e965479b-e4a7-4ca3-9da0-d485a9c63980'
        def frame(owner):
            package = Path(tempfile.gettempdir()) / owner / '02_解析中间产物' / case_job / 'publish-safe-text'
            return {'caseId': case_id, 'jobId': publisher_job,
                    'params': {'safeText': {'packagePath': str(package)}}}

        allowed, _pages = worker._sealed_package_root(frame(case_id))
        self.assertEqual(allowed.parent.name, case_job)
        with self.assertRaises(worker.EngineError) as caught:
            worker._sealed_package_root(frame(other_case))
        self.assertEqual(caught.exception.code, 'SENSITIVE_PUBLISH_CANDIDATE_INVALID')


if __name__ == '__main__':
    unittest.main()

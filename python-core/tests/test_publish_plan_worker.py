"""The publish plan reads only sealed case outputs and never opens a release root."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).absolute().parent))
sys.path.insert(0, str(Path(__file__).absolute().parents[1]))

from desensitizer_core import sidecar_worker as worker  # noqa: E402
from desensitizer_core.publish import atomic_release  # noqa: E402
import test_publish_sealed_package_worker as sealed_fixture  # noqa: E402


class PublishPlanWorker(unittest.TestCase):
    def setUp(self):
        self.fixture = sealed_fixture.SealedPublisher(
            'test_valid_package_publishes_only_sealed_files_and_derived_index')
        self.fixture.setUp()
        self.addCleanup(self.fixture.doCleanups)
        self.request = copy.deepcopy(self.fixture.request)
        self.request['method'] = 'publish.plan'
        self.request['params'] = {key: self.request['params'][key]
                                  for key in ('releaseId', 'safeText', 'safePages')}

    def expected_entries(self):
        bodies = {
            self.fixture.doc_name: self.fixture.doc_body,
            f'assets/{self.fixture.page_digest}.png': sealed_fixture.PNG,
            'safety-report.json': self.fixture.report_body,
            '案件材料索引.md': self.fixture.instructions.encode('utf-8'),
        }
        return [
            {'path': name, 'byteSize': len(body),
             'digest': hashlib.sha256(body).hexdigest()}
            for name, body in sorted(bodies.items(), key=lambda item: item[0].encode('utf-8'))
        ]

    def expected_content_digest(self):
        return atomic_release.content_digest(self.expected_entries())

    def test_plan_content_digest_matches_the_actual_published_tree(self):
        plan = worker._dispatch_publish(self.request, self.fixture.case)['receipt']
        worker._dispatch_publish(self.fixture.request, self.fixture.root)
        path = self.fixture.root / 'versions' / sealed_fixture.RELEASE_ID / atomic_release.MANIFEST_NAME
        manifest = json.loads(path.read_text(encoding='utf-8'))
        self.assertEqual(plan.get('candidateContentDigest'), manifest['contentDigest'])
        self.assertEqual(manifest['contentDigest'], self.expected_content_digest())
        self.assertEqual(plan['manifestDigest'], hashlib.sha256(path.read_bytes()).hexdigest())

    def test_plan_reads_sealed_sources_without_external_root_or_write(self):
        self.assertEqual(worker._validate(self.request), self.request)
        with patch.object(atomic_release, 'publish', side_effect=AssertionError('write')):
            result = worker._dispatch_publish(self.request, self.fixture.case)
        self.assertEqual(result['operation'], 'plan')
        self.assertEqual(result['receipt'], {
            'releaseId': sealed_fixture.RELEASE_ID,
            'sourcePlanDigest': self.fixture.request['params']['sourcePlanDigest'],
            'indexDigest': self.fixture.request['params']['indexDigest'],
            'reportDigest': self.fixture.request['params']['reportDigest'],
            'candidateContentDigest': self.expected_content_digest(),
            'manifestDigest': hashlib.sha256(atomic_release.manifest_bytes(
                sealed_fixture.RELEASE_ID, self.expected_entries(), {
                    key: self.fixture.request['params'][key]
                    for key in ('sourcePlanDigest', 'indexDigest', 'reportDigest')})).hexdigest(),
            'materialByteSizes': [len(self.fixture.doc_body), len(sealed_fixture.PNG)],
            'reportBytes': len(self.fixture.report_body),
            'indexBytes': len(self.fixture.instructions.encode('utf-8')),
        })
        self.assertEqual(list(self.fixture.root.iterdir()), [])
        self.assertFalse(any(p.name.startswith('.CaseRedactor.publish-')
                             for p in self.fixture.root.parent.iterdir()))
        self.assertNotIn(str(self.fixture.case), json.dumps(result, ensure_ascii=False))

    def test_plan_refuses_drift_and_budget_before_external_write(self):
        document = self.fixture.package / self.fixture.doc_name
        document.write_bytes(b'tampered')
        with self.assertRaises(worker.EngineError) as caught:
            worker._dispatch_publish(self.request, self.fixture.case)
        self.assertEqual(caught.exception.code, 'SENSITIVE_RELEASE_PLAN_STALE')
        self.assertEqual(list(self.fixture.root.iterdir()), [])
        document.write_bytes(self.fixture.doc_body)
        self.request['params']['safePages'][0]['bytes'] = atomic_release.MAX_FILE_BYTES + 1
        with self.assertRaises(worker.EngineError) as caught:
            worker._dispatch_publish(self.request, self.fixture.case)
        self.assertEqual(caught.exception.code, 'SENSITIVE_PUBLISH_ENTRY_TOO_LARGE')
        self.assertEqual(list(self.fixture.root.iterdir()), [])

    def test_plan_rejects_external_root_and_unsealed_fields(self):
        for field in ('rootPath', 'rootIdentity', 'rootKey', 'sourcePlanDigest', 'rawOcrPath'):
            with self.subTest(field=field):
                changed = copy.deepcopy(self.request)
                changed['params'][field] = self.fixture.request['params'].get(field, 'raw')
                with self.assertRaises(worker.ProtocolError):
                    worker._validate(changed)

    def test_plan_binds_case_root_and_package_native_identity(self):
        with self.assertRaises(worker.EngineError) as caught:
            worker._dispatch_publish(self.request, self.fixture.root)
        self.assertEqual(caught.exception.code, 'SENSITIVE_PUBLISH_CANDIDATE_INVALID')
        changed = copy.deepcopy(self.request)
        changed['params']['safeText']['packageIdentity'] = '00000000:0000000000000000'
        with self.assertRaises(worker.EngineError) as caught:
            worker._dispatch_publish(changed, self.fixture.case)
        self.assertEqual(caught.exception.code, 'SENSITIVE_RELEASE_PLAN_STALE')
        self.assertEqual(list(self.fixture.root.iterdir()), [])


if __name__ == '__main__':
    unittest.main()

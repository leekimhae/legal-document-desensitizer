"""A v2 worker prepares private bytes; only Main/Native can activate them."""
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
from desensitizer_core import sidecar_worker as worker
from desensitizer_core.publish import atomic_release, publication_v2
import test_publish_sealed_package_worker as fixture

EPOCH = '743b295a-2b85-4bd5-877e-f7b1572269b4'


class PrepareV2(unittest.TestCase):
    def setUp(self):
        self.fx = fixture.SealedPublisher('test_valid_package_publishes_only_sealed_files_and_derived_index')
        self.fx.setUp()
        self.addCleanup(self.fx.doCleanups)
        self.target = self.fx.case / '05_发布暂存' / 'publication-candidates' / fixture.JOB_ID
        self.target.mkdir(parents=True)
        self.plan = copy.deepcopy(self.fx.request)
        self.plan['method'] = 'publish.plan'
        self.plan['params'] = {key: self.plan['params'][key] for key in ('releaseId', 'safeText', 'safePages')}
        self.plan['params']['publicationBinding'] = {'workspaceId': fixture.CASE_ID, 'epochId': EPOCH}
        self.prepare = copy.deepcopy(self.fx.request)
        self.prepare['method'] = 'publish.prepare'
        for key in ('rootPath', 'rootIdentity', 'rootKey'):
            del self.prepare['params'][key]
        self.prepare['params']['publicationBinding'] = self.plan['params']['publicationBinding'].copy()
        names = [item['name'] for item in self.prepare['params']['safeText']['files']]
        names += ['assets/' + item['sha256'] + '.png' for item in self.prepare['params']['safePages']]
        names += ['案件材料索引.md']
        for name in names:
            path = self.target / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b'')
        self.prepare['params']['candidate'] = {'path': str(self.target), 'identity': fixture.identity(self.target),
            'files': [{'name': name, 'identity': fixture.identity(self.target / name)} for name in names]}

    def test_plan_manifest_binds_registered_workspace_and_epoch(self):
        self.assertEqual(worker._validate(self.plan), self.plan)
        answer = worker._dispatch_publish(self.plan, self.fx.case)['receipt']
        bodies = {self.fx.doc_name: self.fx.doc_body,
                  'assets/' + self.fx.page_digest + '.png': fixture.PNG,
                  'safety-report.json': self.fx.report_body,
                  '案件材料索引.md': self.fx.instructions.encode('utf-8')}
        entries = [{'path': name, 'byteSize': len(body), 'digest': hashlib.sha256(body).hexdigest()}
                   for name, body in sorted(bodies.items(), key=lambda pair: pair[0].encode('utf-8'))]
        expected = {'schemaVersion': 2, 'releaseVersion': publication_v2.PUBLICATION_VERSION,
                    **self.plan['params']['publicationBinding'], 'releaseId': fixture.RELEASE_ID,
                    'entries': entries, 'counts': {'entryCount': len(entries), 'byteCount': sum(len(b) for b in bodies.values())},
                    'contentDigest': atomic_release.content_digest(entries),
                    'provenance': {key: self.fx.request['params'][key] for key in ('sourcePlanDigest', 'indexDigest', 'reportDigest')}}
        raw = publication_v2.canonical_bytes(expected)
        publication_v2.parse_manifest(raw)
        self.assertEqual(answer['manifestDigest'], hashlib.sha256(raw).hexdigest())
        self.assertTrue(all((self.target / item['name']).read_bytes() == b'' for item in self.prepare['params']['candidate']['files']))

    def test_prepare_has_no_publication_authority_or_completion_receipt(self):
        self.assertEqual(worker._validate(self.prepare), self.prepare)
        with patch.object(atomic_release, 'publish', side_effect=AssertionError('external write')):
            answer = worker._dispatch_publish(self.prepare, self.fx.case)
        self.assertEqual(answer['operation'], 'prepare')
        self.assertEqual(answer['receipt'], worker._dispatch_publish(self.plan, self.fx.case)['receipt'])
        self.assertNotIn('current', answer['receipt'])
        self.assertEqual((self.target / self.fx.doc_name).read_bytes(), self.fx.doc_body)
        self.assertEqual((self.target / '案件材料索引.md').read_text(encoding='utf-8'), self.fx.instructions)
        self.assertFalse((self.target / 'manifest.json').exists())
        self.assertEqual(list(self.fx.root.iterdir()), [])

    def test_darwin_plan_and_prepare_only_need_metadata_on_the_sealed_package(self):
        def named_file(path, identity, directory=False):
            if directory:
                raise PermissionError('sealed package has a metadata-only anchor grant')
            return fixture.checked_open(path, identity)

        with patch.object(sys, 'platform', 'darwin'), patch.object(worker, '_open_verified', side_effect=named_file):
            plan = worker._dispatch_publish(self.plan, self.fx.case)
            prepared = worker._dispatch_publish(self.prepare, self.fx.case)
            self.assertEqual(prepared['receipt'], plan['receipt'])
            self.assertEqual((self.target / self.fx.doc_name).read_bytes(), self.fx.doc_body)
            self.assertEqual((self.target / 'assets' / (self.fx.page_digest + '.png')).read_bytes(), fixture.PNG)
            for request in (self.plan, self.prepare):
                stale = copy.deepcopy(request)
                stale['params']['safeText']['packageIdentity'] = '00000000:0000000000000000'
                with self.assertRaisesRegex(worker.EngineError, 'SENSITIVE_RELEASE_PLAN_STALE'):
                    worker._dispatch_publish(stale, self.fx.case)

    def test_prepare_rejects_external_or_nonempty_or_changed_candidate(self):
        cases = [({'path': str(self.fx.root), 'identity': fixture.identity(self.fx.root)}, False),
                 ({'path': str(self.target), 'identity': '00000000:0000000000000000'}, False),
                 (self.prepare['params']['candidate'], True)]
        for candidate, occupied in cases:
            changed = copy.deepcopy(self.prepare)
            changed['params']['candidate'] = candidate
            if occupied:
                (self.target / 'foreign').write_bytes(b'keep')
            with self.assertRaises((worker.EngineError, worker.WorkerError)):
                worker._dispatch_publish(changed, self.fx.case)
        self.assertEqual((self.target / 'foreign').read_bytes(), b'keep')

    def test_prepare_refuses_source_or_expected_plan_drift(self):
        changed = copy.deepcopy(self.prepare)
        changed['params']['sourcePlanDigest'] = '0' * 64
        with self.assertRaises(worker.EngineError):
            worker._dispatch_publish(changed, self.fx.case)
        (self.fx.package / self.fx.doc_name).write_bytes(b'changed')
        with self.assertRaises(worker.EngineError):
            worker._dispatch_publish(self.prepare, self.fx.case)
        self.assertTrue(all((self.target / item['name']).read_bytes() == b'' for item in self.prepare['params']['candidate']['files']))

    def test_prepare_refuses_a_replaced_output_before_truncating_any_leaf(self):
        changed = self.target / 'safety-report.json'
        original = self.target / 'original-report'
        changed.rename(original)
        changed.write_bytes(b'foreign')
        original.unlink()
        with self.assertRaises((worker.EngineError, worker.WorkerError)):
            worker._dispatch_publish(self.prepare, self.fx.case)
        self.assertEqual(changed.read_bytes(), b'foreign')
        self.assertEqual((self.target / self.fx.doc_name).read_bytes(), b'')

    def test_binding_and_prepare_frame_are_strict(self):
        for field, value in [('rootPath', str(self.fx.root)), ('current', {}), ('manifest', {})]:
            changed = copy.deepcopy(self.prepare)
            changed['params'][field] = value
            with self.assertRaises(worker.ProtocolError):
                worker._validate(changed)
        for key, value in [('workspaceId', fixture.RELEASE_ID), ('epochId', 'bad')]:
            changed = copy.deepcopy(self.plan)
            changed['params']['publicationBinding'][key] = value
            with self.assertRaises(worker.ProtocolError):
                worker._validate(changed)


if __name__ == '__main__':
    unittest.main()

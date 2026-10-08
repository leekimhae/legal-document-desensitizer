"""Applied-pointer interruption history, guarded recovery, and later rollback eligibility."""
import hashlib
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from test_atomic_release import ar, fill_candidate, make_root, snapshot
from desensitizer_core.sensitive import checked_io

class PublicationHistoryWitnessTest(unittest.TestCase):
    def test_secure_create_new_reclaims_failed_promotion_and_converges_after_retry(self):
        with tempfile.TemporaryDirectory() as base:
            root = make_root(base)
            def interrupted(point):
                if point == 'pointer-switched':
                    raise RuntimeError('pointer applied')
            with self.assertRaises(RuntimeError):
                ar.publish(root, 'v1', fill_candidate, checkpoint=interrupted)
            pointer = ar._read_pointer(root)
            witness = {'releaseId': 'v1', 'manifestSha256': pointer['manifestSha256'],
                'expectedPointerSha256': hashlib.sha256(ar._read_bytes(
                    os.path.join(root, ar.POINTER_NAME))).hexdigest(), 'previousReleaseId': None}
            next_file = ar._ledger_path(root) + '.next'
            with open(next_file, 'wb') as output:
                output.write(b'interrupted append; never use as published history')
            before = snapshot(root)
            actual_promote, failures, created = checked_io.promote, [], []
            def create_exclusively(path, sid):
                if path == next_file:
                    created.append(path)
                return open(path, 'xb')
            def promote_once(source, target, identity, expected_sha256=None):
                if target == ar._ledger_path(root) and not failures:
                    self.assertEqual(hashlib.sha256(Path(source).read_bytes()).hexdigest(), expected_sha256)
                    failures.append(target)
                    raise OSError('interrupted after exclusive .next create')
                return actual_promote(source, target, identity, expected_sha256)
            # Exercise the secure branch and CREATE_NEW failure semantics. The
            # SID query and ACL allocation are unit substitutes, not ACL proof.
            with patch.object(ar.windows_acl, 'require_job_sid'), \
                 patch.object(ar.windows_acl, 'create_file', side_effect=create_exclusively), \
                 patch.object(checked_io, 'promote', side_effect=promote_once):
                with self.assertRaises(OSError):
                    ar.recover(root, adopt=False, published_witness=witness, secure_sid='synthetic-job-token')
                self.assertFalse(os.path.exists(next_file), 'a failed promotion must reclaim its own temporary file')
                result = ar.recover(root, adopt=False, published_witness=witness, secure_sid='synthetic-job-token')
            self.assertEqual(failures, [ar._ledger_path(root)])
            self.assertEqual(created, [next_file, next_file], 'both attempts must use CREATE_NEW after removing the untrusted sibling')
            self.assertFalse(os.path.exists(next_file))
            self.assertNotIn('removed-stray:' + ar.LEDGER_STRAY, result['actions'], 'the failed writer already reclaimed its sibling')
            self.assertIn('recorded-publication:v1', result['actions'])
            self.assertEqual(snapshot(root), before)
            self.assertEqual(len(ar._read_ledger(root)['entries']), 1)
            ar.publish(root, 'v2', fill_candidate)
            self.assertEqual(ar.rollback(root, to='v1')['current']['releaseId'], 'v1')

    def test_adoption_preserves_old_current_before_replacing_pointer(self):
        with tempfile.TemporaryDirectory() as base:
            root = make_root(base)
            def stop_at(expected):
                def interrupted(point):
                    if point == expected:
                        raise RuntimeError('interrupted')
                return interrupted
            with self.assertRaises(RuntimeError):
                ar.publish(root, 'v2', fill_candidate, checkpoint=stop_at('version-committed'))
            ar.recover(root, adopt=False)
            with self.assertRaises(RuntimeError):
                ar.publish(root, 'v1', fill_candidate, checkpoint=stop_at('pointer-switched'))
            pointer = ar._read_pointer(root)
            witness = {'releaseId': 'v1', 'manifestSha256': pointer['manifestSha256'],
                       'expectedPointerSha256': hashlib.sha256(ar._read_bytes(
                           os.path.join(root, ar.POINTER_NAME))).hexdigest(), 'previousReleaseId': None}
            target = ar._usable_version(root, 'v2', ar.CODE_CANDIDATE_DRIFT)
            before = snapshot(base)
            with self.assertRaises(ar.AtomicReleaseError):
                ar.recover(root, adopt=True, to='v2', published_witness=witness,
                           expected_pointer_sha256=witness['expectedPointerSha256'],
                           expected_manifest_sha256='e' * 64)
            self.assertEqual(snapshot(base), before, 'target refusal precedes history writes')
            result = ar.recover(root, adopt=True, to='v2', published_witness=witness,
                                expected_pointer_sha256=witness['expectedPointerSha256'],
                                expected_manifest_sha256=target['manifestDigest'])
            self.assertEqual(result['current']['releaseId'], 'v2')
            self.assertIn('recorded-publication:v1', result['actions'])
            entries = ar._read_ledger(root)['entries']
            self.assertEqual([entry['releaseId'] for entry in entries], ['v1', 'v2'])
            self.assertEqual(ar.rollback(root, to='v1')['current']['releaseId'], 'v1')

    def test_applied_pointer_interruption_preserves_later_rollback_membership(self):
        for point in ('pointer-switched', 'instructions-written'):
            with self.subTest(point=point), tempfile.TemporaryDirectory() as base:
                root = make_root(base)
                def interrupted(name):
                    if name == point:
                        raise RuntimeError('simulated process interruption')
                with self.assertRaises(RuntimeError):
                    ar.publish(root, 'v1', fill_candidate, checkpoint=interrupted)
                pointer = ar._read_pointer(root)
                witness = {'releaseId': pointer['releaseId'],
                    'manifestSha256': pointer['manifestSha256'], 'expectedPointerSha256': hashlib.sha256(
                    ar._read_bytes(os.path.join(root, ar.POINTER_NAME))).hexdigest(), 'previousReleaseId': None}
                before = snapshot(root)
                ar.recover(root, adopt=False, published_witness=witness)
                self.assertEqual(snapshot(root), before, 'only the sibling history is repaired')
                ar.recover(root, adopt=False, published_witness=witness)
                entries = ar._read_ledger(root)['entries']
                self.assertEqual(sum(entry['kind'] == ar.LEDGER_KIND_PUBLISHED and
                                     entry['releaseId'] == 'v1' for entry in entries), 1)
                ar.publish(root, 'v2', fill_candidate)
                result = ar.rollback(root, to='v1')
                self.assertEqual(result['current']['releaseId'], 'v1')

    def test_raw_pointer_alone_or_plain_cleanup_cannot_promote_a_candidate(self):
        with tempfile.TemporaryDirectory() as base:
            root = make_root(base)
            def interrupted(point):
                if point == 'version-committed':
                    raise RuntimeError('before pointer switch')
            with self.assertRaises(RuntimeError):
                ar.publish(root, 'v1', fill_candidate, checkpoint=interrupted)
            version = ar._usable_version(root, 'v1', ar.CODE_CANDIDATE_DRIFT)
            witness = {'releaseId': 'v1', 'manifestSha256': version['manifestDigest'],
                       'expectedPointerSha256': 'a' * 64, 'previousReleaseId': None}
            before = snapshot(base)
            with self.assertRaises(ar.AtomicReleaseError) as caught:
                ar.recover(root, adopt=False, published_witness=witness)
            self.assertEqual(caught.exception.code, ar.CODE_POINTER_DRIFT)
            self.assertEqual(snapshot(base), before)
            ar.recover(root, adopt=False)
            ar.publish(root, 'v2', fill_candidate)
            with self.assertRaises(ar.AtomicReleaseError) as caught:
                ar.rollback(root, to='v1')
            self.assertEqual(caught.exception.code, ar.CODE_NO_VERSION)

    def test_drift_or_extra_history_fields_refuse_before_clearing_evidence(self):
        with tempfile.TemporaryDirectory() as base:
            root = make_root(base)
            def interrupted(point):
                if point == 'pointer-switched':
                    raise RuntimeError('pointer applied')
            with self.assertRaises(RuntimeError):
                ar.publish(root, 'v1', fill_candidate, checkpoint=interrupted)
            pointer = ar._read_pointer(root)
            good = {'releaseId': 'v1', 'manifestSha256': pointer['manifestSha256'],
                    'expectedPointerSha256': hashlib.sha256(ar._read_bytes(
                        os.path.join(root, ar.POINTER_NAME))).hexdigest(), 'previousReleaseId': None}
            with open(ar._ledger_path(root) + '.next', 'wb') as output:
                output.write(b'preserve refusal evidence')
            before = snapshot(base)
            for bad in ({**good, 'expectedPointerSha256': 'f' * 64},
                        {**good, 'manifestSha256': 'e' * 64},
                        {**good, 'extra': True}, {**good, 'expectedPointerSha256': None}):
                with self.subTest(witness=bad), self.assertRaises(ar.AtomicReleaseError):
                    ar.recover(root, adopt=False, published_witness=bad)
                self.assertEqual(snapshot(base), before)

    def test_existing_history_conflict_refuses_before_clearing_evidence(self):
        with tempfile.TemporaryDirectory() as base:
            root = make_root(base)
            ar.publish(root, 'v1', fill_candidate)
            pointer = ar._read_pointer(root)
            witness = {'releaseId': 'v1', 'manifestSha256': pointer['manifestSha256'],
                       'expectedPointerSha256': hashlib.sha256(ar._read_bytes(
                           os.path.join(root, ar.POINTER_NAME))).hexdigest(), 'previousReleaseId': 'v2'}
            before = snapshot(base)
            with self.assertRaises(ar.AtomicReleaseError) as caught:
                ar.recover(root, adopt=False, published_witness=witness)
            self.assertEqual(caught.exception.code, ar.CODE_CANDIDATE_DRIFT)
            self.assertEqual(snapshot(base), before)


from pathlib import Path
import hashlib
import tempfile
import unittest
import uuid
from unittest.mock import patch
from desensitizer_core import sidecar_worker as worker
from test_atomic_release import ar, fill_candidate, make_root, snapshot
from test_sidecar_worker import native_identity

class PublicationHistoryWorkerTest(unittest.TestCase):
    def setUp(self):
        # Unit dispatch covers the actual receipt chain. AppContainer/ACL behavior
        # is reserved for the serialized real Main/Native acceptance.
        token = patch('desensitizer_core.publish.windows_acl.current_appcontainer_sid', return_value=None)
        token.start()
        self.addCleanup(token.stop)

    def request(self, root, **extra):
        return {'protocolVersion': 1, 'type': 'request', 'requestId': str(uuid.uuid4()),
                'jobId': str(uuid.uuid4()), 'caseId': str(uuid.uuid4()),
                'method': 'publish.recover', 'timeoutMs': 30000,
                'params': {'rootPath': root, 'rootIdentity': native_identity(Path(root)),
                           'rootKey': ar._root_key(root), **extra}}

    def interrupted(self, root, release_id, point='pointer-switched'):
        def checkpoint(name):
            if name == point:
                raise RuntimeError('interrupted')
        with self.assertRaises(RuntimeError):
            ar.publish(root, release_id, fill_candidate, checkpoint=checkpoint)

    def witness(self, root):
        pointer = ar._read_pointer(root)
        return {'releaseId': pointer['releaseId'], 'manifestSha256': pointer['manifestSha256'],
                'expectedPointerSha256': hashlib.sha256(ar._read_bytes(
                    str(Path(root) / ar.POINTER_NAME))).hexdigest(), 'previousReleaseId': None}

    def test_dispatch_discard_reports_history_and_later_rollback_is_eligible(self):
        with tempfile.TemporaryDirectory() as base:
            root = make_root(base)
            release_id, second = str(uuid.uuid4()), str(uuid.uuid4())
            self.interrupted(root, release_id)
            witness = self.witness(root)
            request = self.request(root, adopt=False, publishedWitness=witness)
            worker._validate(request)
            before = snapshot(root)
            result = worker._dispatch_publish(request, Path(root))
            self.assertIn('recorded-publication:' + release_id, result['receipt']['actions'])
            self.assertEqual(snapshot(root), before)
            retry = worker._dispatch_publish(request, Path(root))
            self.assertNotIn('recorded-publication:' + release_id, retry['receipt']['actions'])
            ar.publish(root, second, fill_candidate)
            rollback = self.request(root, releaseId=release_id)
            rollback['method'] = 'publish.rollback'
            worker._validate(rollback)
            result = worker._dispatch_publish(rollback, Path(root))
            self.assertEqual(result['receipt']['current']['releaseId'], release_id)

    def test_dispatch_adoption_reports_both_old_history_and_selected_pointer(self):
        with tempfile.TemporaryDirectory() as base:
            root = make_root(base)
            old, target = str(uuid.uuid4()), str(uuid.uuid4())
            self.interrupted(root, target, 'version-committed')
            ar.recover(root, adopt=False)
            self.interrupted(root, old)
            witness = self.witness(root)
            selected = ar._usable_version(root, target, ar.CODE_CANDIDATE_DRIFT)
            request = self.request(root, adopt=True, releaseId=target,
                expectedPointerSha256=witness['expectedPointerSha256'],
                expectedManifestSha256=selected['manifestDigest'], publishedWitness=witness)
            worker._validate(request)
            result = worker._dispatch_publish(request, Path(root))
            self.assertIn('recorded-publication:' + old, result['receipt']['actions'])
            self.assertIn('repaired-pointer:' + target, result['receipt']['actions'])
            self.assertEqual(result['receipt']['current']['releaseId'], target)
            self.assertEqual(ar.rollback(root, to=old)['current']['releaseId'], old)

    def test_witness_input_and_recorded_action_reject_open_fields_paths_and_invalid_ids(self):
        with tempfile.TemporaryDirectory() as base:
            root = make_root(base)
            release_id = str(uuid.uuid4())
            self.interrupted(root, release_id)
            witness = self.witness(root)
            for adopt in (False, True):
                fields = {'releaseId': str(uuid.uuid4()), 'expectedPointerSha256': 'a' * 64,
                          'expectedManifestSha256': 'b' * 64} if adopt else {}
                for bad in (None, {**witness, 'extra': True},
                            {**witness, 'expectedPointerSha256': None},
                            {**witness, 'releaseId': 'outside'},
                            {**witness, 'manifestSha256': 'A' * 64}):
                    request = self.request(root, adopt=adopt, publishedWitness=bad, **fields)
                    with self.assertRaises(worker.ProtocolError):
                        worker._validate(request)
            for action in ('recorded-publication', 'recorded-publication:v1',
                           'recorded-publication:C:\\case',
                           'recorded-publication:' + release_id + ':extra'):
                with self.assertRaises(worker.WorkerError):
                    worker._publish_receipt({'pointerRepaired': False, 'current': None,
                        'actions': [action], 'unreferenced': []}, 'recover')


if __name__ == '__main__':
    unittest.main()

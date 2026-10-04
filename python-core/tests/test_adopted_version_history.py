"""An explicitly adopted release remains published history after losing current.

This uses private temporary directories and the real version-committed failpoint.
No AppContainer, native host, ACL grant, subprocess, OCR, or acceptance producer
is needed: every atomic-release call uses the ordinary secure_sid=None path.
"""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from desensitizer_core import sidecar_worker  # noqa: E402
from desensitizer_core.publish import atomic_release as ar  # noqa: E402
from test_atomic_release import fill_candidate, make_root, snapshot  # noqa: E402


FIRST = '10000000-0000-4000-8000-000000000001'
ADOPTED = '20000000-0000-4000-8000-000000000002'
DOCUMENT = '30000000-0000-4000-8000-000000000003'


class InterruptedAfterCommit(RuntimeError):
    pass


class AdoptedVersionHistoryTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix='wb04a-adopt-history-')
        self.addCleanup(self.temporary.cleanup)
        self.root = make_root(self.temporary.name)

    def _fill(self, staging):
        fill_candidate(staging,
                       documents=((DOCUMENT, '# Synthetic safe material\n\nRedacted.\n'),),
                       assets=())

    def _adopt_then_replace(self):
        ar.publish(self.root, FIRST, self._fill)
        pointer_path = Path(self.root, ar.POINTER_NAME)
        first_pointer = pointer_path.read_bytes()
        first_ledger = Path(ar._ledger_path(self.root)).read_bytes()

        def interrupt(stage):
            if stage == 'version-committed':
                raise InterruptedAfterCommit(stage)

        with self.assertRaisesRegex(InterruptedAfterCommit, 'version-committed'):
            ar.publish(self.root, ADOPTED, self._fill, checkpoint=interrupt)
        self.assertEqual(pointer_path.read_bytes(), first_pointer)
        self.assertEqual(Path(ar._ledger_path(self.root)).read_bytes(), first_ledger)
        pending = sidecar_worker._publish_status(ar.inspect(self.root), self.root)
        self.assertEqual(pending['current']['releaseId'], FIRST)
        self.assertEqual(pending['unclaimed'], [ADOPTED])

        manifest = Path(self.root, ar.VERSIONS_DIR, ADOPTED, ar.MANIFEST_NAME)
        adopted = ar.recover(
            self.root, adopt=True, to=ADOPTED,
            expected_pointer_sha256=hashlib.sha256(first_pointer).hexdigest(),
            expected_manifest_sha256=hashlib.sha256(manifest.read_bytes()).hexdigest())
        self.assertTrue(adopted['pointerRepaired'])
        self.assertEqual(adopted['current']['releaseId'], ADOPTED)
        self.assertIn('%s:%s' % (ar.ACTION_REPAIRED_POINTER, ADOPTED), adopted['actions'])
        versions = snapshot(str(Path(self.root, ar.VERSIONS_DIR)))

        left = ar.rollback(self.root, to=FIRST)
        self.assertEqual(left['previousReleaseId'], ADOPTED)
        self.assertEqual(left['current']['releaseId'], FIRST)
        self.assertEqual(snapshot(str(Path(self.root, ar.VERSIONS_DIR))), versions)
        return pointer_path, versions

    def test_adopted_release_stays_out_of_unclaimed_after_rollback(self):
        self._adopt_then_replace()
        status = sidecar_worker._publish_status(ar.inspect(self.root), self.root)
        published = [entry['releaseId'] for entry in ar.ledger(self.root)['entries']
                     if entry['kind'] == ar.LEDGER_KIND_PUBLISHED]
        print('ADOPT_HISTORY_STATUS ' + json.dumps(
            {'current': status['current']['releaseId'],
             'unclaimed': status['unclaimed'], 'published': published}, sort_keys=True))
        self.assertNotIn(ADOPTED, status['unclaimed'],
                         'An adopted release must retain its published membership after losing current')
        self.assertEqual(published.count(ADOPTED), 1)

    def test_rollback_can_return_to_an_explicitly_adopted_release(self):
        pointer_path, versions = self._adopt_then_replace()
        pointer_before = pointer_path.read_bytes()
        ledger_before = Path(ar._ledger_path(self.root)).read_bytes()
        try:
            restored = ar.rollback(self.root, to=ADOPTED)
        except ar.AtomicReleaseError as error:
            self.assertEqual(pointer_path.read_bytes(), pointer_before)
            self.assertEqual(Path(ar._ledger_path(self.root)).read_bytes(), ledger_before)
            self.assertEqual(snapshot(str(Path(self.root, ar.VERSIONS_DIR))), versions)
            print('ADOPT_HISTORY_ROLLBACK ' + json.dumps(
                {'target': ADOPTED, 'actualCode': error.code,
                 'pointerUnchanged': True, 'versionsUnchanged': True}, sort_keys=True))
            self.fail('Previously adopted release was rejected by rollback: %s' % error.code)
        self.assertEqual(restored['previousReleaseId'], FIRST)
        self.assertEqual(restored['current']['releaseId'], ADOPTED)
        self.assertEqual(snapshot(str(Path(self.root, ar.VERSIONS_DIR))), versions)
        status = sidecar_worker._publish_status(ar.inspect(self.root), self.root)
        self.assertEqual(status['unclaimed'], [])


if __name__ == '__main__':
    unittest.main()

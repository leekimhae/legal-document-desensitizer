"""Real-file controls for remaining WB-05 read/write and content seams."""
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from desensitizer_core.publish import atomic_release as ar
from desensitizer_core.sensitive import recovery
from desensitizer_core.sensitive import checked_io
from test_atomic_release import fill_candidate
from test_sensitive_recovery import _Workspace, _recovery_commit_context


class RemainingIOTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='wb05-remaining-io-')
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)

    def test_prepare_refuses_existing_manifest_hardlink_before_truncation(self):
        stage = self.root / 'candidate'
        stage.mkdir()
        fill_candidate(str(stage))
        outside = self.root / 'outside'
        original = b'external-manifest-sentinel'
        outside.write_bytes(original)
        checked = ar._checked_candidate
        reached = []
        def after_check(*args):
            result = checked(*args)
            os.link(outside, stage / ar.MANIFEST_NAME)
            reached.append(True)
            return result
        refused = False
        try:
            with patch.object(ar, '_checked_candidate', after_check):
                ar.prepare(str(stage), 'v1')
        except (OSError, ar.AtomicReleaseError):
            refused = True
        self.assertEqual(outside.read_bytes(), original, 'prepare must never truncate external bytes')
        self.assertTrue(refused, 'the hardlink must produce a refusal')
        self.assertEqual(reached, [True])

    def test_reader_excludes_concurrent_writes_and_releases_its_handle(self):
        target = self.root / 'source'
        target.write_bytes(b'approved-content')
        with checked_io.reader(str(target)) as stream:
            with self.assertRaises(OSError):
                target.write_bytes(b'forbidden-content')
            self.assertEqual(stream.read(), b'approved-content')
        target.write_bytes(b'after-close')
        self.assertEqual(target.read_bytes(), b'after-close')

    def test_publication_read_refuses_external_hardlink(self):
        outside = self.root / 'outside'
        outside.write_bytes(b'external-content')
        alias = self.root / 'alias'
        os.link(outside, alias)
        with self.assertRaises(OSError):
            ar._read_bytes(str(alias))
        self.assertEqual(outside.read_bytes(), b'external-content')

    def test_publication_stage_same_identity_content_change_is_refused(self):
        target = self.root / 'current.json'
        stage = Path(str(target) + '.next')
        reached = []
        def mutate(point):
            reached.append(point)
            stage.write_bytes(b'unapproved-stage-content')
        with self.assertRaises(OSError):
            ar._write_by_single_rename(str(target), b'approved-content',
                                      checkpoint=mutate, flushed='written')
        self.assertEqual(reached, ['written'])
        self.assertFalse(target.exists(), 'tampered bytes must not become the pointer')
        self.assertFalse(stage.exists(), 'owned tampered stage must be removed')

    def test_recovery_stage_same_identity_content_change_is_refused(self):
        fixture = _Workspace()
        fixture.setUp()
        self.addCleanup(fixture.doCleanups)
        session, grant = fixture.confirmed()
        reached = []
        def mutate(point):
            reached.append(point)
            Path(fixture.staging()).write_bytes(b'unapproved-recovered-content')
        with self.assertRaises(recovery.RecoveryError) as refused:
            session.recover(grant, fixture.target, fixture.master, checkpoint=mutate,
                            commit_context=_recovery_commit_context())
        self.assertEqual(refused.exception.code, 'SENSITIVE_RECOVERY_WRITE_FAILED')
        self.assertEqual(reached, [recovery.CHECKPOINTS[0]])
        self.assertFalse(Path(fixture.target).exists())
        self.assertFalse(Path(fixture.staging()).exists())


if __name__ == '__main__':
    unittest.main()

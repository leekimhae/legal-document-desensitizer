"""The publisher's per-job ACL must be bound to its actual AppContainer token."""
import os
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from desensitizer_core.publish import windows_acl
from desensitizer_core.publish import atomic_release


class WindowsPublisherAclTests(unittest.TestCase):
    def test_normal_process_cannot_claim_a_job_sid(self):
        with tempfile.TemporaryDirectory(prefix='wb04-token-') as root:
            path = os.path.join(root, 'candidate')
            with self.assertRaises(windows_acl.JobAclError):
                windows_acl.create_directory(path, 'S-1-15-2-103-203-303-403-503-603-703')
            self.assertFalse(os.path.exists(path))

    def test_invalid_sid_refused_before_writing(self):
        with tempfile.TemporaryDirectory(prefix='wb04-token-') as root:
            path = os.path.join(root, 'next')
            with self.assertRaises(windows_acl.JobAclError):
                windows_acl.create_file(path, 'S-1-15-2-1')
            self.assertFalse(os.path.exists(path))

    def test_engine_secure_begin_refuses_non_container_without_side_effect(self):
        with tempfile.TemporaryDirectory(prefix='wb04-token-') as parent:
            root = os.path.join(parent, '02_Agent脱敏材料')
            os.mkdir(root)
            before = set(os.listdir(parent))
            with self.assertRaises(atomic_release.AtomicReleaseError) as caught:
                atomic_release.begin(root, 'synthetic-version',
                                     secure_sid='S-1-15-2-103-203-303-403-503-603-703')
            self.assertEqual(caught.exception.code, atomic_release.CODE_STAGING_INVALID)
            self.assertEqual(set(os.listdir(parent)), before)

    def test_root_key_and_job_uuid_are_checked_before_staging_creation(self):
        with tempfile.TemporaryDirectory(prefix='wb04-token-') as parent:
            root = os.path.join(parent, '02_Agent脱敏材料')
            os.mkdir(root)
            for options in ({'expected_root_key': '0' * 64},
                            {'staging_uuid': 'not-a-uuid'}):
                with self.assertRaises(atomic_release.AtomicReleaseError):
                    atomic_release.begin(root, 'synthetic-version', **options)
                self.assertEqual(os.listdir(parent), ['02_Agent脱敏材料'])

            job = 'fdcb5f6b-1647-4af4-9d11-e39976bd8437'
            started = atomic_release.begin(
                root, 'synthetic-version', staging_uuid=job,
                expected_root_key=atomic_release._root_key(root))
            self.assertEqual(started['stagingName'],
                             atomic_release._staging_prefix(root) + job)

    def test_publish_and_recover_preflight_sid_before_any_write_or_delete(self):
        sid = 'S-1-15-2-103-203-303-403-503-603-703'
        with tempfile.TemporaryDirectory(prefix='wb04-token-') as parent:
            root = os.path.join(parent, '02_Agent脱敏材料')
            os.mkdir(root)
            stray = atomic_release._journal_path(root) + '.next'
            with open(stray, 'wb') as stream:
                stream.write(b'synthetic stray')
            for operation in (
                    lambda: atomic_release.publish(root, 'synthetic-version',
                                                   lambda _path: None, secure_sid=sid),
                    lambda: atomic_release.recover(root, adopt=False,
                                                   secure_sid=sid),
                    lambda: atomic_release.rollback(root, to='synthetic-version',
                                                    secure_sid=sid)):
                with self.assertRaises(windows_acl.JobAclError):
                    operation()
                self.assertEqual(set(os.listdir(parent)),
                                 {'02_Agent脱敏材料', os.path.basename(stray)})
                with open(stray, 'rb') as stream:
                    self.assertEqual(stream.read(), b'synthetic stray')


if __name__ == '__main__':
    unittest.main()

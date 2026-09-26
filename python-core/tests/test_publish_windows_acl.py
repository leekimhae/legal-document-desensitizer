"""The publisher's per-job ACL must be bound to its actual AppContainer token."""
import os
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from desensitizer_core.publish import windows_acl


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


if __name__ == '__main__':
    unittest.main()

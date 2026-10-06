"""Real byte/identity controls for WB-05's retained checked writers."""
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core.sensitive import checked_io


class CheckedWriterTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='wb05-checked-io-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def test_normal_create_append_and_identity_bound_promotion(self):
        stage, target = self.root / '.staged', self.root / 'target.json'
        with checked_io.pinned_directory(str(self.root)):
            with checked_io.writer(str(stage)) as stream:
                stream.write(b'first')
                stream.flush()
                os.fsync(stream.fileno())
                identity = stream.checked_identity
            checked_io.promote(str(stage), str(target), identity)
            with checked_io.writer(str(target), append=True) as stream:
                stream.write(b'\nsecond\n')
                stream.flush()
                os.fsync(stream.fileno())
        self.assertEqual(target.read_bytes(), b'first\nsecond\n')
        self.assertFalse(stage.exists())

    def test_checked_handle_refuses_hardlink_before_truncation(self):
        outside, target = self.root / 'outside', self.root / 'target'
        outside.write_bytes(b'untouched')
        os.link(outside, target)
        with checked_io.pinned_directory(str(self.root)):
            with self.assertRaises(OSError):
                with checked_io.writer(str(target)) as stream:
                    stream.write(b'forbidden')
        self.assertEqual(outside.read_bytes(), b'untouched')

    def _assert_startup_failure_cleans_new_file(self, operation):
        target = self.root / 'new-staging'
        with mock.patch(operation, side_effect=OSError('synthetic-startup-failure')):
            with self.assertRaises(OSError):
                with checked_io.writer(str(target)):
                    self.fail('startup failure must precede the caller receiving a stream')
        self.assertFalse(target.exists(), 'failed new-file startup must delete through the owned handle')

    def test_descriptor_conversion_failure_cleans_new_file(self):
        self._assert_startup_failure_cleans_new_file('msvcrt.open_osfhandle')

    def test_stream_conversion_failure_cleans_new_file(self):
        self._assert_startup_failure_cleans_new_file('os.fdopen')

    def test_truncate_failure_cleans_new_file(self):
        self._assert_startup_failure_cleans_new_file('os.ftruncate')

    def test_existing_file_survives_descriptor_conversion_failure(self):
        target = self.root / 'existing'
        target.write_bytes(b'existing-bytes')
        with mock.patch('msvcrt.open_osfhandle', side_effect=OSError('synthetic-startup-failure')):
            with self.assertRaises(OSError):
                with checked_io.writer(str(target)):
                    self.fail('failed startup cannot yield')
        self.assertEqual(target.read_bytes(), b'existing-bytes')

    def test_new_file_delete_failure_is_reported_explicitly(self):
        kernel = checked_io._kernel()
        proxy = mock.Mock(wraps=kernel)
        proxy.SetFileInformationByHandle.return_value = 0
        target = self.root / 'new-staging'
        with mock.patch.object(checked_io, '_kernel', return_value=proxy), \
                mock.patch('msvcrt.open_osfhandle', side_effect=OSError('synthetic-startup-failure')):
            with self.assertRaisesRegex(OSError, '^CHECKED_IO_CLEANUP_FAILED$'):
                with checked_io.writer(str(target)):
                    self.fail('failed startup cannot yield')
        self.assertTrue(target.exists(), 'the simulated delete refusal must remain observable')

    def test_promotion_refuses_destination_hardlink_without_external_write(self):
        stage, target, outside = self.root / 'stage', self.root / 'target', self.root / 'outside'
        outside.write_bytes(b'external-bytes')
        os.link(outside, target)
        with checked_io.pinned_directory(str(self.root)):
            with checked_io.writer(str(stage)) as stream:
                stream.write(b'approved')
                identity = stream.checked_identity
            with self.assertRaises(OSError):
                checked_io.promote(str(stage), str(target), identity)
        self.assertEqual(outside.read_bytes(), b'external-bytes')

    def test_owned_cleanup_preserves_replaced_file(self):
        stage = self.root / 'stage'
        with checked_io.writer(str(stage)) as stream:
            identity = stream.checked_identity
        stage.rename(self.root / 'retired')
        stage.write_bytes(b'replacement')
        with self.assertRaises(OSError):
            checked_io.remove_owned(str(stage), identity)
        self.assertEqual(stage.read_bytes(), b'replacement')

    def test_source_replacement_before_promotion_is_refused(self):
        stage, target = self.root / '.staged', self.root / 'target'
        with checked_io.pinned_directory(str(self.root)):
            with checked_io.writer(str(stage)) as stream:
                stream.write(b'approved')
                identity = stream.checked_identity
            stage.rename(self.root / 'retired')
            stage.write_bytes(b'replacement')
            with self.assertRaises(OSError):
                checked_io.promote(str(stage), str(target), identity)
        self.assertFalse(target.exists())
        self.assertEqual(stage.read_bytes(), b'replacement')

    def test_directory_junction_is_rejected_before_any_payload(self):
        if os.name != 'nt':
            self.fail('This acceptance requires Windows junctions')
        outside, alias = self.root / 'outside', self.root / 'alias'
        outside.mkdir()
        made = subprocess.run(['cmd', '/c', 'mklink', '/J', str(alias), str(outside)], capture_output=True)
        self.assertEqual(made.returncode, 0, 'actual junction must be created')
        with self.assertRaises(OSError):
            with checked_io.pinned_directory(str(alias)):
                with checked_io.writer(str(alias / 'forbidden')) as stream:
                    stream.write(b'forbidden')
        self.assertEqual(list(outside.iterdir()), [])

    def test_directory_cannot_be_renamed_while_checked_writer_fence_is_active(self):
        directory = self.root / 'section'
        directory.mkdir()
        with checked_io.pinned_directory(str(directory)):
            with self.assertRaises(OSError):
                directory.rename(self.root / 'retired')
        directory.rename(self.root / 'retired')

    def test_retained_audit_append_uses_the_real_checked_writer(self):
        runpy.run_path(str(REPO / 'artifacts/WB-05/closeout-audit-probe.py'))

    def test_retained_recovery_and_publication_use_the_real_checked_writer(self):
        runpy.run_path(str(REPO / 'artifacts/WB-05/closeout-recovery-publish-probe.py'))

    def test_real_version_directory_replacement_is_refused_before_external_promotion(self):
        runpy.run_path(str(REPO / 'artifacts/WB-05/closeout-version-directory-probe.py'))


if __name__ == '__main__':
    unittest.main()

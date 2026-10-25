import importlib.util
from pathlib import Path
import subprocess
import tempfile
import unittest
import zipfile

spec = importlib.util.spec_from_file_location('cleanup_verify', Path(__file__).with_name('verify-redundant-extractions.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class VerificationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='.cleanup-verification-test-', dir=Path(__file__).resolve().parents[2])
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        subprocess.run(['git', 'init', '-q', str(self.root)], check=True)
        self.directory = self.root / 'extracted'
        self.directory.mkdir()
        (self.directory / 'a.txt').write_bytes(b'original')
        self.archive = self.root / 'keep.zip'
        with zipfile.ZipFile(self.archive, 'w') as archive:
            archive.writestr('prefix/a.txt', b'original')

    def verify(self):
        return module.verify(self.root, self.directory, self.archive, 'prefix/')

    def test_identical(self):
        self.assertEqual(self.verify()['verifiedFiles'], 1)

    def test_changed_same_size(self):
        (self.directory / 'a.txt').write_bytes(b'modified')
        with self.assertRaisesRegex(ValueError, 'Content mismatch'):
            self.verify()

    def test_extra_file(self):
        (self.directory / 'unique.txt').write_bytes(b'keep')
        with self.assertRaisesRegex(ValueError, 'Extra files'):
            self.verify()

    def test_tracked_file(self):
        subprocess.run(['git', 'add', 'extracted/a.txt'], cwd=self.root, check=True)
        with self.assertRaisesRegex(ValueError, 'tracked'):
            self.verify()

    def test_root_boundary(self):
        with self.assertRaisesRegex(ValueError, 'boundary'):
            module.verify(self.root, self.root, self.archive, 'prefix/')

    def test_missing_file(self):
        (self.directory / 'a.txt').unlink()
        with self.assertRaisesRegex(ValueError, 'Missing file'):
            self.verify()

    def test_archive_inside_target(self):
        with self.assertRaisesRegex(ValueError, 'boundary'):
            module.verify(self.root, self.directory, self.directory / 'keep.zip', '')

    def test_archive_path_traversal(self):
        with zipfile.ZipFile(self.archive, 'w') as archive:
            archive.writestr('prefix/../a.txt', b'original')
        with self.assertRaisesRegex(ValueError, 'Unsafe ZIP path'):
            self.verify()


if __name__ == '__main__':
    unittest.main()

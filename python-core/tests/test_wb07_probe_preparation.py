"""Real Windows junction and exact-scratch boundaries for the disposable probe."""
import importlib.util
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location(
    'wb07_prepare_probe', ROOT / 'artifacts/WB-07/reentry-20261019/prepare-docx-probe.py')
prepare = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(prepare)


class ProbePreparationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='wb07-probe-save-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.work = self.root / '.task-work/probe'
        self.work.mkdir(parents=True)
        old_root, old_work = prepare.ROOT, prepare.WORK
        prepare.ROOT, prepare.WORK = self.root, self.work
        self.addCleanup(setattr, prepare, 'ROOT', old_root)
        self.addCleanup(setattr, prepare, 'WORK', old_work)

    def test_only_exact_scratch_is_writable(self):
        destination = self.root / '.runtime/do-not-write.txt'
        with self.assertRaises(ValueError):
            prepare.save(destination, b'probe bytes')
        self.assertFalse(destination.exists())

    def test_existing_bytes_are_not_silently_replaced(self):
        destination = self.work / 'packages/data.txt'
        prepare.save(destination, b'original')
        prepare.save(destination, b'original')
        with self.assertRaises(ValueError):
            prepare.save(destination, b'changed')
        self.assertEqual(destination.read_bytes(), b'original')

    def junction(self, link, target):
        target.mkdir(parents=True, exist_ok=True)
        run = subprocess.run(['cmd', '/c', 'mklink', '/J', str(link), str(target)],
                             capture_output=True, timeout=10, check=False,
                             creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        self.assertEqual(run.returncode, 0, 'Real junction creation must pass; no skip')
        self.assertTrue(link.is_junction())
        self.addCleanup(link.rmdir)

    def test_real_child_junction_cannot_redirect_to_product_directory(self):
        target = self.root / '.runtime/protected'
        link = self.work / 'python'
        self.junction(link, target)
        with self.assertRaises(ValueError):
            prepare.save(link / 'injected.py', b'probe bytes')
        self.assertEqual(list(target.iterdir()), [])

    def test_real_scratch_root_junction_is_rejected(self):
        target = self.root / '.runtime/protected'
        link = self.root / '.task-work/alias'
        self.junction(link, target)
        prepare.WORK = link
        with self.assertRaises(ValueError):
            prepare.save(link / 'injected.py', b'probe bytes')
        self.assertEqual(list(target.iterdir()), [])


if __name__ == '__main__':
    unittest.main()

import hashlib
import importlib.util
from pathlib import Path
import tempfile
import subprocess
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[2]


class BundleTests(unittest.TestCase):
    def test_bootstrap_rejects_bad_python_under_inherited_module_paths(self):
        with tempfile.TemporaryDirectory(dir=ROOT / '.runtime') as temporary:
            base = Path(temporary)
            refs = base / 'references/mineru'
            refs.mkdir(parents=True)
            (refs / 'runtime-lock.json').write_bytes(b'{}')
            sources = base / '.runtime/mineru-artifacts'
            sources.mkdir(parents=True)
            (sources / 'python.zip').write_bytes(b'not an official interpreter')
            template = (ROOT / 'tools/mineru/install.ps1').read_text('utf-8')
            script = base / 'Install.ps1'
            script.write_text(template.replace('__LOCK_SHA256__',hashlib.sha256(b'{}').hexdigest()),'utf-8-sig')
            result = subprocess.run(['powershell.exe','-NoProfile','-ExecutionPolicy','Bypass','-File',str(script)],
                                    capture_output=True,timeout=30,creationflags=0x08000000)
            self.assertNotEqual(result.returncode,0)
            self.assertIn(b'Official Python archive checksum mismatch.',result.stderr)
            self.assertFalse((base / '.runtime/bootstrap-python-3.12.10').exists())

    def test_streaming_archive_records_every_member_and_rejects_collision(self):
        path = ROOT / 'tools/mineru/bundle.py'
        self.assertTrue(path.is_file(), 'offline bundle builder is missing')
        spec = importlib.util.spec_from_file_location('mineru_bundle', path)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        with tempfile.TemporaryDirectory(dir=ROOT / '.runtime') as temporary:
            base = Path(temporary)
            source = base / 'source'
            source.write_bytes(b'fixed payload')
            target = base / 'offline.zip'
            entries = mod.build_archive(target, [('models/config.json', source)])
            self.assertEqual(entries, [{'path': 'models/config.json', 'bytes': 13, 'sha256': hashlib.sha256(b'fixed payload').hexdigest()}])
            with zipfile.ZipFile(target) as archive:
                self.assertEqual(archive.read('models/config.json'), b'fixed payload')
            self.assertTrue(hasattr(mod, 'verify_sources'), 'bundle must verify artifact namespace independently')
            original = {'path':'source', 'bytes':13, 'sha256':hashlib.sha256(b'fixed payload').hexdigest()}
            target.unlink()
            mod.verify_sources(base, [original])
            source.write_bytes(b'altered bytes')
            with self.assertRaises(ValueError):
                mod.verify_sources(base, [original])
            for members in [[('../outside', source)], [('a', source), ('A', source)]]:
                with self.assertRaises(ValueError):
                    mod.build_archive(base / 'bad.zip', members)
            self.assertFalse((base / 'bad.zip').exists())


if __name__ == '__main__':
    unittest.main()

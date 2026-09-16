import importlib.util
from pathlib import Path
import sys
import tempfile
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[2]
# Import directly from this task's immutable wheel: tests must not write cache
# files into either installed parser tree or borrow another channel's runtime.
sys.dont_write_bytecode = True
packaging_wheel, = (ROOT / '.runtime/mineru-artifacts/wheels').glob('packaging-*.whl')
sys.path.insert(0, str(packaging_wheel))


class LockTests(unittest.TestCase):
    def test_wheel_metadata_ignores_vendored_distribution_identity(self):
        spec = importlib.util.spec_from_file_location('mineru_lock', ROOT / 'tools/mineru/lock.py')
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        with tempfile.TemporaryDirectory(dir=ROOT / '.runtime') as folder:
            path = Path(folder) / 'example-1-py3-none-any.whl'
            with zipfile.ZipFile(path, 'w') as archive:
                archive.writestr('example-1.dist-info/METADATA','Name: example\nVersion: 1\n')
                archive.writestr('example/_vendor/other-2.dist-info/METADATA','Name: other\nVersion: 2\n')
            files, package = mod.inspect_archive(path, 'packages')
            self.assertEqual(package['name'], 'example')
            self.assertEqual(len(files), 2)

    def test_dependency_closure_rejects_missing_versions_and_expands_extras(self):
        path = ROOT / 'tools/mineru/lock.py'
        self.assertTrue(path.is_file(), 'dependency closure validator is missing')
        spec = importlib.util.spec_from_file_location('mineru_lock', path)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        packages = [
            {'name': 'a', 'version': '1.0', 'requiresDist': ['b[local]>=2']},
            {'name': 'b', 'version': '2.0', 'requiresDist': ['c==3; extra == "local"', 'linux-only; sys_platform == "linux"']},
            {'name': 'c', 'version': '3', 'requiresDist': []},
        ]
        edges = mod.dependency_closure(packages, {'a': set()})
        self.assertEqual(edges, {'a': ['b'], 'b': ['c'], 'c': []})
        with self.assertRaises(ValueError):
            mod.dependency_closure(packages[:2], {'a': set()})
        with self.assertRaises(ValueError):
            mod.dependency_closure([packages[0], {**packages[1], 'version': '1'}, packages[2]], {'a': set()})
        with self.assertRaises(ValueError):
            mod.dependency_closure(packages + [{'name':'unused', 'version':'1', 'requiresDist':[]}], {'a':set()})


if __name__ == '__main__':
    unittest.main()

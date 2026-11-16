import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
import zipfile

MODULE = Path(__file__).resolve().parents[3] / 'tools/wb08/agent-handoff/verify_export.py'
spec = importlib.util.spec_from_file_location('handoff_verify', MODULE)
v = importlib.util.module_from_spec(spec)
spec.loader.exec_module(v)

class ExportTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name) / 'bundle'
        self.root.mkdir()
        content = {'00-read.md': b'agent read-only', 'repo/a.py': b'code', 'candidate/main.js': b'main'}
        inventory = {'groups': [{'originKind': 'GIT_HEAD', 'count': 1, 'paths': ['repo/a.py']}, {'originKind': 'CANDIDATE_SOURCE', 'count': 1, 'paths': ['candidate/main.js']}]}
        content['inventory.json'] = json.dumps(inventory).encode()
        rows = []
        for name, data in content.items():
            p = self.root / name
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(data)
            rows.append({'path': name, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest(), 'originKind': 'GIT_HEAD' if name.startswith('repo/') else 'CANDIDATE_SOURCE' if name.startswith('candidate/') else 'METADATA'})
        self.manifest = {'kind': 'WB08_AGENT_REVIEW_EXPORT', 'readOnlyExport': True, 'round18Allowed': False, 'r4Result': 'FAIL_STEP01_TOOL_BLOCKED', 'files': rows, 'requiredFiles': ['00-read.md'], 'sourceInventory': 'inventory.json', 'candidateMain': {'path': 'candidate/main.js', 'sha256': hashlib.sha256(b'main').hexdigest()}}
        self.save()
    def tearDown(self): self.tmp.cleanup()
    def save(self): (self.root / 'MANIFEST.json').write_text(json.dumps(self.manifest), encoding='utf-8')
    def test_tree_and_zip_exact(self):
        archive = Path(self.tmp.name) / 'code.zip'
        with zipfile.ZipFile(archive, 'w') as z:
            for p in self.root.rglob('*'):
                if p.is_file(): z.write(p, 'bundle/' + p.relative_to(self.root).as_posix())
        self.assertEqual(v.verify(self.root, archive)['status'], 'PASS')
    def test_content_tamper(self):
        (self.root / 'repo/a.py').write_bytes(b'evil')
        with self.assertRaisesRegex(ValueError, 'FILE_HASH'): v.verify(self.root)
    def test_extra_file(self):
        (self.root / 'extra').write_bytes(b'x')
        with self.assertRaisesRegex(ValueError, 'EXACT_FILE_SET'): v.verify(self.root)
    def test_traversal_path(self):
        self.manifest['files'][0]['path'] = '../escape'
        self.save()
        with self.assertRaisesRegex(ValueError, 'UNSAFE'): v.verify(self.root)
    def test_round18_not_authorized(self):
        self.manifest['round18Allowed'] = True
        self.save()
        with self.assertRaisesRegex(ValueError, 'EXPORT_SCOPE'): v.verify(self.root)
    def test_source_coverage_declared(self):
        self.manifest['files'][1]['originKind'] = 'METADATA'
        self.save()
        with self.assertRaisesRegex(ValueError, 'SOURCE_COVERAGE'): v.verify(self.root)

if __name__ == '__main__': unittest.main()

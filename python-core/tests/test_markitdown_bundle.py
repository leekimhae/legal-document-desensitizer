import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

REPO = Path(__file__).resolve().parents[2]


class BundleTests(unittest.TestCase):
    def test_offline_bundle_matches_every_declared_member(self):
        manifest = json.loads((REPO / "references/markitdown/offline-bundle-20261115.json").read_text("utf-8"))
        path = REPO / manifest["file"]
        with path.open("rb") as source:
            self.assertEqual(hashlib.file_digest(source, "sha256").hexdigest(), manifest["sha256"])
        with zipfile.ZipFile(path) as archive:
            self.assertEqual(sorted(archive.namelist()), [e["path"] for e in manifest["entries"]])
            self.assertEqual(len(archive.namelist()), len(set(archive.namelist())))
            for entry in manifest["entries"]:
                data = archive.read(entry["path"])
                self.assertEqual(len(data), entry["bytes"])
                self.assertEqual(hashlib.sha256(data).hexdigest(), entry["sha256"])
                self.assertEqual(hashlib.sha256((REPO / entry["path"]).read_bytes()).hexdigest(), entry["sha256"])
        self.assertEqual(sum(e["path"].endswith(".whl") for e in manifest["entries"]), 35)


class BundleOutputTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix='markitdown-bundle-output-')
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        spec = importlib.util.spec_from_file_location('bundle_builder', REPO / 'tools/markitdown/bundle.py')
        self.builder = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.builder)
        runtime = self.root / '.runtime/markitdown-0.1.7'
        runtime.mkdir(parents=True)
        wheel = b'locked synthetic wheel bytes'
        paths = {
            '.runtime/markitdown-wheelhouse/probe.whl': wheel,
            'references/markitdown/README.md': b'synthetic reference',
            'tools/markitdown/prepare.py': b'synthetic prepare source',
            'python-core/desensitizer_core/markitdown_runtime.py': b'synthetic runtime source',
            'python-core/desensitizer_core/markitdown_adapter.py': b'synthetic adapter source',
            'python-core/requirements-markitdown.lock': b'synthetic pinned requirements',
        }
        for relative, content in paths.items():
            path = self.root / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(content)
        lock_path = self.root / 'references/markitdown/runtime-lock.json'
        lock_path.write_text(json.dumps({'files': [], 'artifacts': [
            {'filename': 'probe.whl', 'bytes': len(wheel), 'sha256': hashlib.sha256(wheel).hexdigest()}
        ]}), encoding='utf-8')
        self.old_zip = self.root / 'releases/markitdown/markitdown-0.1.7-cp312-win_amd64-offline.zip'
        self.old_zip.parent.mkdir(parents=True)
        self.old_zip.write_bytes(b'preserve original ZIP')
        self.old_manifest = self.root / 'references/markitdown/offline-bundle.json'
        self.old_manifest.write_bytes(b'preserve original manifest')
        self.output = self.root / 'releases/markitdown/new-bundle.zip'
        self.manifest = self.root / 'references/markitdown/offline-bundle-current.json'
        patches = patch.multiple(self.builder, REPO=self.root, RUNTIME=runtime, LOCK_PATH=lock_path)
        patches.start()
        self.addCleanup(patches.stop)

    def test_new_bundle_and_manifest_bind_actual_bytes_and_preserve_existing_artifacts(self):
        record = self.builder.build_bundle(self.output, self.manifest)
        self.assertEqual(json.loads(self.manifest.read_text('utf-8')), record)
        self.assertEqual(hashlib.sha256(self.output.read_bytes()).hexdigest(), record['sha256'])
        with zipfile.ZipFile(self.output) as archive:
            self.assertEqual(sorted(archive.namelist()), [entry['path'] for entry in record['entries']])
            for entry in record['entries']:
                data = archive.read(entry['path'])
                self.assertEqual(len(data), entry['bytes'])
                self.assertEqual(hashlib.sha256(data).hexdigest(), entry['sha256'])
                self.assertEqual((self.root / entry['path']).read_bytes(), data)
            self.assertNotIn('references/markitdown/offline-bundle.json', archive.namelist())
            self.assertNotIn(self.manifest.relative_to(self.root).as_posix(), archive.namelist())
        self.assertEqual(self.old_zip.read_bytes(), b'preserve original ZIP')
        self.assertEqual(self.old_manifest.read_bytes(), b'preserve original manifest')

    def test_existing_output_or_manifest_is_refused_without_creating_its_partner(self):
        for occupied in ('zip', 'manifest'):
            with self.subTest(occupied=occupied):
                output = self.output.with_name(occupied + '.zip')
                manifest = self.manifest.with_name(occupied + '.json')
                existing, absent = (output, manifest) if occupied == 'zip' else (manifest, output)
                existing.write_bytes(b'preserve occupied output')
                with self.assertRaises(FileExistsError):
                    self.builder.build_bundle(output, manifest)
                self.assertEqual(existing.read_bytes(), b'preserve occupied output')
                self.assertFalse(absent.exists())

    def test_output_outside_repository_is_refused_before_writes(self):
        outside = self.root.parent / (self.root.name + '-outside.zip')
        with self.assertRaises(ValueError):
            self.builder.build_bundle(outside, self.manifest)
        self.assertFalse(outside.exists())
        self.assertFalse(self.manifest.exists())

    def test_legacy_default_call_refuses_to_replace_existing_artifacts(self):
        with self.assertRaises(FileExistsError):
            self.builder.main([])
        self.assertEqual(self.old_zip.read_bytes(), b'preserve original ZIP')
        self.assertEqual(self.old_manifest.read_bytes(), b'preserve original manifest')

    def test_archive_write_failure_leaves_no_new_partial_outputs(self):
        with patch.object(zipfile.ZipFile, 'writestr', side_effect=OSError('synthetic disk failure')):
            with self.assertRaises(OSError):
                self.builder.build_bundle(self.output, self.manifest)
        self.assertFalse(self.output.exists())
        self.assertFalse(self.manifest.exists())

    def test_manifest_created_concurrently_is_preserved_and_new_zip_is_cleaned(self):
        real_open = Path.open

        def open_with_race(path, mode='r', *args, **kwargs):
            if path == self.manifest and mode == 'x':
                with real_open(path, 'xb') as writer:
                    writer.write(b'preserve concurrent manifest')
            return real_open(path, mode, *args, **kwargs)

        with patch.object(Path, 'open', open_with_race):
            with self.assertRaises(FileExistsError):
                self.builder.build_bundle(self.output, self.manifest)
        self.assertFalse(self.output.exists())
        self.assertEqual(self.manifest.read_bytes(), b'preserve concurrent manifest')


if __name__ == "__main__":
    unittest.main()

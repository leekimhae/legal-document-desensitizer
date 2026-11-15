"""Paddle maintenance builder: verified archives, isolation and complete inventories."""
from __future__ import annotations

import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "tools/paddle/acquire.py"
if SCRIPT.exists():
    spec = importlib.util.spec_from_file_location("paddle_acquire", SCRIPT)
    installer = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(installer)
else:
    installer = None


class PaddleInstallTests(unittest.TestCase):
    def setUp(self):
        self.assertIsNotNone(installer, "Paddle maintenance builder must exist")
        test_root = ROOT / ".runtime/paddle-install-tests"
        test_root.mkdir(parents=True, exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=test_root)
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def zip(self, members):
        target = self.root / "fixture.whl"
        with zipfile.ZipFile(target, "w") as archive:
            for name, data in members:
                archive.writestr(name, data)
        return target

    def test_zip_rejects_escape_without_partial_extraction(self):
        archive = self.zip([("safe.py", b"safe"), ("../escape.py", b"escape")])
        target = self.root / "target"
        with self.assertRaises(ValueError):
            installer.extract_zip(archive, target)
        self.assertFalse((target / "safe.py").exists())
        self.assertFalse((self.root / "escape.py").exists())

    def test_zip_rejects_windows_drives_and_backslash_escape(self):
        for name in ["C:/escape.py", "..\\escape.py", "/absolute.py", "a:stream"]:
            with self.subTest(name=name):
                with self.assertRaises(ValueError):
                    installer.extract_zip(self.zip([(name, b"bad")]), self.root / "target")

    def test_wheel_installs_data_purelib_and_platlib_into_site_packages(self):
        archive = self.zip([
            ("demo/__init__.py", b"OK=1\n"),
            ("demo-1.0.data/purelib/helper.py", b"OK=2\n"),
            ("demo-1.0.data/platlib/helper.pyd", b"native"),
            ("demo-1.0.data/scripts/demo.exe", b"script"),
        ])
        runtime = self.root / "runtime"
        installer.extract_wheel(archive, runtime)
        self.assertEqual((runtime / "python/Lib/site-packages/helper.py").read_bytes(), b"OK=2\n")
        self.assertTrue((runtime / "python/Lib/site-packages/helper.pyd").is_file())
        self.assertTrue((runtime / "python/Scripts/demo.exe").is_file())

    def test_wheel_identity_ignores_vendored_distribution_metadata(self):
        archive = self.zip([
            ("pip-25.3.dist-info/METADATA", b"Name: pip\nVersion: 25.3\n"),
            ("pip/_vendor/demo-1.0.dist-info/METADATA", b"Name: demo\nVersion: 1.0\n"),
        ])
        self.assertEqual(installer.wheel_identity(archive), ("pip", "25.3"))

    def test_tar_rejects_links_without_partial_extraction(self):
        archive = self.root / "bad.tar"
        with tarfile.open(archive, "w") as stream:
            good = tarfile.TarInfo("model/good")
            good.size = 2
            stream.addfile(good, io.BytesIO(b"ok"))
            bad = tarfile.TarInfo("model/link")
            bad.type = tarfile.SYMTYPE
            bad.linkname = "../../escape"
            stream.addfile(bad)
        target = self.root / "models"
        with self.assertRaises(ValueError):
            installer.extract_tar(archive, target)
        self.assertFalse((target / "model/good").exists())

    def test_existing_download_is_verified_before_reuse(self):
        target = self.root / "download"
        target.write_bytes(b"wrong")
        with self.assertRaises(ValueError):
            installer.download("https://unused.invalid", target, sha256="0" * 64)
        self.assertEqual(target.read_bytes(), b"wrong")

    def test_inventory_ignores_only_bytecode_cache(self):
        (self.root / "file.txt").write_bytes(b"sample")
        (self.root / "__pycache__").mkdir()
        (self.root / "__pycache__/cache.pyc").write_bytes(b"cache")
        records = installer.inventory(self.root)
        self.assertEqual(records, [{"path": "file.txt", "bytes": 6,
            "sha256": hashlib.sha256(b"sample").hexdigest()}])

    def test_model_revision_canonical_and_changes_with_model_content(self):
        a = [{"kind": "det", "name": "model", "directory": "models/model",
              "files": [{"path": "inference.json", "bytes": 1, "sha256": "a" * 64}]}]
        b = json.loads(json.dumps(a))
        self.assertEqual(installer.model_revision(a), installer.model_revision(b))
        b[0]["files"][0]["sha256"] = "b" * 64
        self.assertNotEqual(installer.model_revision(a), installer.model_revision(b))

    def test_lock_covers_every_runtime_file_and_all_models(self):
        runtime = self.root / "runtime"
        (runtime / "python").mkdir(parents=True)
        (runtime / "python/python.exe").write_bytes(b"python")
        for model in installer.MODELS:
            directory = runtime / "models" / model["name"]
            directory.mkdir(parents=True)
            for name in ["inference.json", "inference.yml", "inference.pdiparams"]:
                (directory / name).write_bytes(name.encode())
        lock = installer.make_runtime_lock(runtime)
        self.assertEqual(len(lock["models"]), 3)
        self.assertEqual(len(lock["files"]), 10)
        self.assertEqual(lock["modelRevision"], installer.model_revision(lock["models"]))
        self.assertEqual(lock["python"], "3.10.11")
        self.assertEqual(lock["paddleocr"], "3.7.0")
        self.assertEqual(lock["models"][0]["files"][0]["path"],
                         "models/PP-OCRv6_small_det/inference.json")

    def test_lock_rejects_missing_model_files(self):
        runtime = self.root / "runtime"
        runtime.mkdir()
        with self.assertRaises(ValueError):
            installer.make_runtime_lock(runtime)

    def test_build_refuses_nonempty_destination(self):
        destination = self.root / "destination"
        destination.mkdir()
        (destination / "keep").write_text("existing")
        with self.assertRaises(ValueError):
            installer.build_runtime(self.root, destination, {})
        self.assertEqual((destination / "keep").read_text(), "existing")

    def test_assembly_rejects_mismatched_runtime_versions_before_writing(self):
        artifact = self.root / "python.zip"
        artifact.write_bytes(b"wrong-version")
        manifest = {"schemaVersion": 1, **installer.VERSIONS, "paddleocr": "2.8.1",
                    "artifacts": [{"path": "python.zip", "bytes": artifact.stat().st_size,
                                   "sha256": installer.digest(artifact)}]}
        destination = self.root / "runtime"
        with self.assertRaisesRegex(ValueError, "version"):
            installer.build_runtime(self.root, destination, manifest)
        self.assertFalse(destination.exists())

    def test_assembly_rejects_missing_python310_conditional_dependencies(self):
        manifest = {"schemaVersion": 1, **installer.VERSIONS,
                    "artifacts": [{"path": name + ".whl", "package": name, "version": version}
                                  for name, version in installer.VERSIONS.items() if name != "python"]}
        destination = self.root / "runtime"
        with self.assertRaisesRegex(ValueError, "Python 3.10"):
            installer.build_runtime(self.root, destination, manifest)
        self.assertFalse(destination.exists())

    def test_runtime_verification_rejects_gpu_and_wrong_python_before_lock_release(self):
        validate = getattr(installer, "validate_runtime_versions", None)
        self.assertIsNotNone(validate, "assembly must verify the actual embedded interpreter")
        self.assertEqual(validate({**installer.VERSIONS, "cuda": False}),
                         {**installer.VERSIONS, "cuda": False})
        for override in [{"cuda": True}, {"python": "3.12.10"}, {"paddleocr": "2.8.1"}]:
            with self.subTest(override=override), self.assertRaises(ValueError):
                validate({**installer.VERSIONS, "cuda": False, **override})


if __name__ == "__main__":
    unittest.main()

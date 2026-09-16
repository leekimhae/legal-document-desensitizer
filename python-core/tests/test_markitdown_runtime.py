"""Offline preparation and integrity failures; no network is needed."""
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "python-core"))
from desensitizer_core.markitdown_runtime import RuntimeIntegrityError, verify_runtime

spec = importlib.util.spec_from_file_location("prepare", REPO / "tools/markitdown/prepare.py")
prepare = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prepare)


class RuntimeTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(dir=REPO / ".runtime")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.tree = self.root / "deps"
        self.tree.mkdir()
        (self.tree / "module.py").write_bytes(b"value = 1\n")
        self.inventory = [{"path": "module.py", "bytes": 10,
                           "sha256": hashlib.sha256(b"value = 1\n").hexdigest()}]

    def test_exact_inventory_and_tamper_detection(self):
        verify_runtime(self.tree, self.inventory)
        (self.tree / "module.py").write_bytes(b"value = 2\n")
        with self.assertRaises(RuntimeIntegrityError):
            verify_runtime(self.tree, self.inventory)

    def test_missing_and_extra_files_fail_closed(self):
        (self.tree / "module.py").unlink()
        with self.assertRaises(RuntimeIntegrityError):
            verify_runtime(self.tree, self.inventory)

    def test_hardlinks_and_unexpected_empty_directories_are_rejected(self):
        import os
        os.link(self.tree / "module.py", self.root / "hardlink.py")
        with self.assertRaises(RuntimeIntegrityError):
            verify_runtime(self.tree, self.inventory)
        (self.root / "hardlink.py").unlink()
        (self.tree / "extra").mkdir()
        with self.assertRaises(RuntimeIntegrityError):
            verify_runtime(self.tree, self.inventory)
        (self.tree / "module.py").write_bytes(b"value = 1\n")
        (self.tree / "sitecustomize.py").write_bytes(b"pass")
        with self.assertRaises(RuntimeIntegrityError):
            verify_runtime(self.tree, self.inventory)

    def test_manifest_cannot_escape(self):
        for path in ["../outside", "/absolute", "a\\b", "C:/data", "a/../b", "file:ads"]:
            with self.subTest(path=path), self.assertRaises(RuntimeIntegrityError):
                verify_runtime(self.tree, [{**self.inventory[0], "path": path}])

    def test_archive_preflight(self):
        for path in ["../escape.py", "C:/x", "a\\b", "a/../b", "x:ads", "con.py"]:
            with self.subTest(path=path), self.assertRaises(RuntimeIntegrityError):
                prepare.validate_member(zipfile.ZipInfo(path))
        link = zipfile.ZipInfo("link.py")
        link.create_system = 3
        link.external_attr = 0o120777 << 16
        with self.assertRaises(RuntimeIntegrityError):
            prepare.validate_member(link)

    def test_preparation_hash_failure_leaves_no_destination(self):
        wheel = self.root / "fake.whl"
        wheel.write_bytes(b"not an archive")
        lock = {"artifacts": [{"filename": wheel.name, "bytes": wheel.stat().st_size,
                               "sha256": "0" * 64}], "files": []}
        target = self.root / "installed"
        with self.assertRaises(RuntimeIntegrityError):
            prepare.prepare(self.root, target, lock)
        self.assertFalse(target.exists())

    def test_verified_archive_collision_rolls_back_staging(self):
        wheel = self.root / "collision.whl"
        with zipfile.ZipFile(wheel, "w") as archive:
            archive.writestr("module.py", "one")
            archive.writestr("MODULE.py", "two")
        lock = {"artifacts": [{"filename": wheel.name, "bytes": wheel.stat().st_size,
                               "sha256": hashlib.sha256(wheel.read_bytes()).hexdigest()}], "files": []}
        with self.assertRaises(RuntimeIntegrityError):
            prepare.prepare(self.root, self.root / "installed", lock)
        self.assertFalse((self.root / "installed").exists())
        self.assertEqual(list(self.root.glob(".markitdown-staging-*")), [])

    def test_real_offline_rebuild_and_idempotency(self):
        lock = json.loads((REPO / "references/markitdown/runtime-lock.json").read_text("utf-8"))
        target = self.root / "rebuilt"
        with patch("socket.socket.connect", side_effect=AssertionError("network forbidden")):
            prepare.prepare(REPO / ".runtime/markitdown-wheelhouse", target, lock)
            before = target.stat().st_ino
            prepare.prepare(REPO / ".runtime/markitdown-wheelhouse", target, lock)
            self.assertEqual(target.stat().st_ino, before)
        self.assertEqual(list(self.root.glob(".markitdown-staging-*")), [])

    def test_bootstrap_rejects_foreign_paths_and_preloaded_dependencies(self):
        import subprocess
        base = "import sys,types; sys.dont_write_bytecode=True; sys.path.insert(0,'python-core'); "
        for injection in ["sys.path.insert(0,'foreign-site'); ", "sys.modules['mammoth']=types.ModuleType('mammoth'); "]:
            code = base + injection + "from desensitizer_core.markitdown_runtime import activate_runtime; activate_runtime()"
            result = subprocess.run([sys.executable, "-c", code], cwd=REPO, capture_output=True, timeout=30)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn(b"MARKITDOWN_RUNTIME_INTEGRITY", result.stderr)

    def test_real_offline_tree_matches_committed_inventory(self):
        lock = json.loads((REPO / "references/markitdown/runtime-lock.json").read_text("utf-8"))
        verify_runtime(REPO / ".runtime/markitdown-0.1.7", lock["files"])


if __name__ == "__main__":
    unittest.main()

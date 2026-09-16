"""Offline installer rejection tests, using only tiny synthetic artifacts."""
from __future__ import annotations

import copy
import hashlib
import json
import os
from pathlib import Path
import stat
import struct
import subprocess
import sys
import tempfile
import unittest
import warnings
import zipfile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools" / "mineru"))

try:
    import integrity
    import prepare as installer
except ModuleNotFoundError:
    integrity = installer = None


def record(path, data):
    return {"path": path, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}


class InstallerTests(unittest.TestCase):
    def setUp(self):
        self.assertIsNotNone(installer, "offline MinerU installer must exist")
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.source = self.root / "source"
        self.source.mkdir()
        self.destination = self.root / "runtime"
        self.lock = {
            "schemaVersion": 1, "mineru": "3.4.5", "python": "3.12.10",
            "platform": "win_amd64", "backend": "transformers", "device": "cpu",
            "model": {"repository": "opendatalab/MinerU2.5-Pro-2605-1.2B",
                      "revision": "bff20d4ae2bf202df9f45284b4d43681555a97ed"},
            "artifacts": [], "files": [],
        }
        self.add_zip("wheels/demo.whl", "packages", [("demo/a.py", b"value = 7\n")])
        self.add_file("models/config.json", "models/config.json", b'{"test": true}\n')
        self.add_zip("python.zip", "python", [("python.exe", b"synthetic interpreter")])

    def add_zip(self, path, target, members, *, compression=zipfile.ZIP_STORED):
        file = self.source / path
        file.parent.mkdir(parents=True, exist_ok=True)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            with zipfile.ZipFile(file, "w", compression=compression) as archive:
                for name, data in members:
                    archive.writestr(name, data)
        artifact = record(path, file.read_bytes())
        artifact.update(kind="zip", target=target, url="https://example.org/" + path)
        self.lock["artifacts"] = [a for a in self.lock["artifacts"] if a["path"] != path]
        self.lock["artifacts"].append(artifact)
        for name, data in members:
            if isinstance(name, str) and not name.endswith("/"):
                final = target + "/" + name
                self.lock["files"] = [f for f in self.lock["files"] if f["path"] != final]
                self.lock["files"].append(record(final, data))

    def add_file(self, path, target, data):
        file = self.source / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(data)
        artifact = record(path, data)
        artifact.update(kind="file", target=target, url="https://example.org/" + path)
        self.lock["artifacts"].append(artifact)
        self.lock["files"].append(record(target, data))

    def rejected(self, lock=None):
        with self.assertRaises((ValueError, OSError, zipfile.BadZipFile)):
            installer.prepare(self.source, self.destination, lock or self.lock)
        self.assertFalse(self.destination.exists(), "failed install must not publish")
        self.assertEqual(sorted(p.name for p in self.root.iterdir()), ["source"])

    def test_success_and_read_only_source(self):
        before = {p.relative_to(self.source): p.read_bytes() for p in self.source.rglob("*") if p.is_file()}
        installer.prepare(self.source, self.destination, self.lock)
        self.assertEqual((self.destination / "packages/demo/a.py").read_bytes(), b"value = 7\n")
        self.assertEqual((self.destination / "models/config.json").read_bytes(), b'{"test": true}\n')
        self.assertEqual((self.destination / "python/python.exe").read_bytes(), b"synthetic interpreter")
        self.assertEqual(before, {p.relative_to(self.source): p.read_bytes() for p in self.source.rglob("*") if p.is_file()})
        integrity.verify_tree(self.destination, self.lock["files"])

    def test_existing_valid_target_is_idempotent_without_source(self):
        installer.prepare(self.source, self.destination, self.lock)
        stamp = (self.destination / "python/python.exe").stat().st_mtime_ns
        installer.prepare(self.root / "missing-source", self.destination, self.lock)
        self.assertEqual(stamp, (self.destination / "python/python.exe").stat().st_mtime_ns)

    def test_existing_corrupt_target_is_never_overwritten(self):
        installer.prepare(self.source, self.destination, self.lock)
        file = self.destination / "python/python.exe"
        file.write_bytes(b"changed")
        with self.assertRaises(ValueError):
            installer.prepare(self.source, self.destination, self.lock)
        self.assertEqual(file.read_bytes(), b"changed")

    def test_artifact_hash_mismatch(self):
        (self.source / "models/config.json").write_bytes(b"tampered")
        self.rejected()

    def test_missing_artifact(self):
        (self.source / "python.zip").unlink()
        self.rejected()

    def test_extra_source_file(self):
        (self.source / "untrusted.exe").write_bytes(b"x")
        self.rejected()

    def test_empty_source_directories_allowed(self):
        (self.source / "unused/empty").mkdir(parents=True)
        installer.prepare(self.source, self.destination, self.lock)

    def test_final_hash_mismatch_cleans_staging(self):
        self.lock["files"][0]["sha256"] = "0" * 64
        self.rejected()

    def test_unlisted_archive_member(self):
        self.add_zip("wheels/demo.whl", "packages", [("demo/a.py", b"value = 7\n"), ("extra.py", b"bad")])
        self.lock["files"] = [f for f in self.lock["files"] if f["path"] != "packages/extra.py"]
        self.rejected()

    def test_duplicate_zip_member(self):
        self.add_zip("wheels/demo.whl", "packages", [("demo/a.py", b"a"), ("demo/a.py", b"a")])
        self.rejected()

    def test_zip_path_traversal(self):
        self.add_zip("wheels/demo.whl", "packages", [("../escape", b"bad")])
        self.rejected()
        self.assertFalse((self.root / "escape").exists())

    def test_zip_case_collision(self):
        self.add_zip("wheels/demo.whl", "packages", [("demo/a.py", b"a"), ("DEMO/b.py", b"b")])
        self.rejected()

    def test_zip_file_directory_conflict(self):
        self.add_zip("wheels/demo.whl", "packages", [("demo", b"a"), ("demo/b", b"b")])
        self.rejected()

    def test_zip_symlink(self):
        info = zipfile.ZipInfo("link")
        info.create_system = 3
        info.external_attr = (stat.S_IFLNK | 0o777) << 16
        self.add_zip("wheels/demo.whl", "packages", [(info, b"../outside")])
        self.rejected()

    def test_zip_encrypted_flag(self):
        path = self.source / "wheels/demo.whl"
        data = bytearray(path.read_bytes())
        data[6] |= 1
        offset = data.index(b"PK\x01\x02")
        data[offset + 8] |= 1
        path.write_bytes(data)
        artifact = next(a for a in self.lock["artifacts"] if a["path"] == "wheels/demo.whl")
        artifact.update(record("wheels/demo.whl", data))
        self.rejected()

    def test_archive_expansion_ratio_limit(self):
        self.add_zip("wheels/demo.whl", "packages", [("demo/a.py", b"\x00" * (2 * 1024 * 1024))], compression=zipfile.ZIP_DEFLATED)
        self.rejected()

    def test_locked_size_limit_rejects_before_install(self):
        self.lock["files"][0]["bytes"] = 17 * 1024 ** 3
        self.rejected()

    def test_zip64_excessive_directory_count_is_rejected_before_expansion(self):
        path = self.source / "wheels/demo.whl"
        data = path.read_bytes()
        ending = list(struct.unpack("<4s4H2IH", data[-22:]))
        central_bytes, central_offset = ending[5:7]
        zip64 = struct.pack("<4sQ2H2I4Q", b"PK\x06\x06", 44, 45, 45, 0, 0,
                            200001, 200001, central_bytes, central_offset)
        locator = struct.pack("<4sIQI", b"PK\x06\x07", 0, len(data) - 22, 1)
        ending[3:5] = [65535, 65535]
        ending[5:7] = [0xFFFFFFFF, 0xFFFFFFFF]
        changed = data[:-22] + zip64 + locator + struct.pack("<4s4H2IH", *ending)
        path.write_bytes(changed)
        artifact = next(a for a in self.lock["artifacts"] if a["path"] == "wheels/demo.whl")
        artifact.update(record("wheels/demo.whl", changed))
        self.rejected()

    @unittest.skipUnless(os.name == "nt", "NTFS alternate stream behavior")
    def test_source_named_data_stream_is_rejected(self):
        stream = Path(str(self.source / "models/config.json") + ":hidden")
        stream.write_bytes(b"unlisted data")
        self.rejected()

    def test_cross_artifact_overwrite(self):
        self.add_zip("wheels/other.whl", "packages", [("demo/a.py", b"value = 7\n")])
        self.rejected()

    def test_source_hardlink(self):
        file = self.source / "models/config.json"
        outside = self.root / "outside"
        os.link(file, outside)
        try:
            with self.assertRaises(ValueError):
                installer.prepare(self.source, self.destination, self.lock)
            self.assertFalse(self.destination.exists())
        finally:
            outside.unlink()

    def test_source_junction_or_symlink(self):
        outside = self.root / "outside"
        outside.mkdir()
        (outside / "config.json").write_bytes(b'{"test": true}\n')
        (self.source / "models/config.json").unlink()
        (self.source / "models").rmdir()
        if os.name == "nt":
            result = subprocess.run(["cmd", "/c", "mklink", "/J", str(self.source / "models"), str(outside)], capture_output=True)
            self.assertEqual(result.returncode, 0, result.stderr)
        else:
            (self.source / "models").symlink_to(outside, target_is_directory=True)
        try:
            with self.assertRaises(ValueError):
                installer.prepare(self.source, self.destination, self.lock)
            self.assertFalse(self.destination.exists())
        finally:
            if os.name == "nt":
                os.rmdir(self.source / "models")
            else:
                (self.source / "models").unlink()

    def test_installed_missing_extra_and_hardlink_rejected(self):
        installer.prepare(self.source, self.destination, self.lock)
        file = self.destination / "extra"
        file.write_bytes(b"x")
        with self.assertRaises(ValueError):
            integrity.verify_tree(self.destination, self.lock["files"])
        file.unlink()
        os.link(self.destination / "python/python.exe", file)
        with self.assertRaises(ValueError):
            integrity.verify_tree(self.destination, self.lock["files"])
        file.unlink()
        (self.destination / "python/python.exe").unlink()
        with self.assertRaises(ValueError):
            integrity.verify_tree(self.destination, self.lock["files"])

    def test_lock_rejects_unsafe_paths(self):
        for path in ("../a", "/a", "C:/a", "a\\b", "a//b", "a/./b", "a/file:ads", "a/NUL.txt", "a/CON", "a/COM1", "a/LPT9.log", "a/trailing.", "a/trailing ", "a/\x00b"):
            with self.subTest(path=path):
                lock = copy.deepcopy(self.lock)
                lock["files"][0]["path"] = path
                self.rejected(lock)

    def test_lock_rejects_version_and_engine_drift(self):
        for key, value in (("mineru", "3.4.6"), ("python", "3.13.0"), ("platform", "linux_x64"), ("backend", "pipeline"), ("device", "cuda"), ("schemaVersion", 2)):
            with self.subTest(key=key):
                lock = copy.deepcopy(self.lock)
                lock[key] = value
                self.rejected(lock)
        lock = copy.deepcopy(self.lock)
        lock["model"]["revision"] = "main"
        self.rejected(lock)

    def test_lock_rejects_malformed_hash_size_and_url(self):
        for key, value in (("sha256", "abc"), ("bytes", -1), ("bytes", True), ("url", "http://example.org/a"), ("kind", "tar"), ("target", "outside")):
            with self.subTest(key=key, value=value):
                lock = copy.deepcopy(self.lock)
                lock["artifacts"][0][key] = value
                self.rejected(lock)

    def test_lock_rejects_duplicate_case_and_reserved_final_paths(self):
        for path in ("packages/demo/a.py", "PACKAGES/demo/a.py", "models/config.json/child", "other/file"):
            with self.subTest(path=path):
                lock = copy.deepcopy(self.lock)
                lock["files"].append(record(path, b"x"))
                self.rejected(lock)

    def test_load_lock_rejects_duplicate_json_keys(self):
        file = self.root / "lock.json"
        file.write_text('{"schemaVersion":1,"schemaVersion":1}', encoding="utf-8")
        with self.assertRaises(ValueError):
            integrity.load_lock(file)

    def test_cli_install_and_verify_only(self):
        lockfile = self.root / "lock.json"
        lockfile.write_text(json.dumps(self.lock), encoding="utf-8")
        command = [sys.executable, str(ROOT / "tools/mineru/prepare.py"), "--lock", str(lockfile), "--source", str(self.source), "--destination", str(self.destination)]
        result = subprocess.run(command, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        result = subprocess.run(command + ["--verify-only"], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        (self.destination / "python/python.exe").write_bytes(b"tamper")
        result = subprocess.run(command + ["--verify-only"], capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)

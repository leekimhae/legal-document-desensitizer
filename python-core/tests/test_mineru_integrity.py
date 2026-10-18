"""Tiny regression fixtures for locked runtime verification; no model or native host."""
from __future__ import annotations

import ctypes
import hashlib
import importlib.util
import os
from pathlib import Path
import stat
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("locked_mineru_integrity", ROOT / "tools/mineru/integrity.py")
integrity = importlib.util.module_from_spec(spec)
spec.loader.exec_module(integrity)


class StatView:
    def __init__(self, original, **changes):
        self.original, self.changes = original, changes

    def __getattr__(self, name):
        return self.changes[name] if name in self.changes else getattr(self.original, name)


class OsView:
    """Select only this module's non-Windows branch without changing pathlib/os globally."""
    def __init__(self, **changes):
        self.changes = changes

    def __getattr__(self, name):
        return self.changes[name] if name in self.changes else getattr(os, name)


class RuntimeFixture:
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.file = self.root / "fixture.bin"
        self.body = b"Pinned synthetic runtime payload.\n"
        self.file.write_bytes(self.body)
        self.real_fstat = os.fstat

    @staticmethod
    def close_if_open(fd):
        try:
            os.close(fd)
        except OSError:
            pass

    def replay_fstat(self, changes):
        pending = iter(changes)
        return lambda fd: StatView(self.real_fstat(fd), **next(pending))

class StableOpenTests(RuntimeFixture, unittest.TestCase):
    def test_complete_digest_is_still_required(self):
        with integrity.stable_open(self.file) as source:
            with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
                integrity.verify_stream(source, {"path": "models/fixture.bin", "bytes": len(self.body),
                                                "sha256": "0" * 64})

    def test_identity_size_mtime_and_type_changes_are_still_rejected(self):
        info = self.file.stat()
        changes = {"st_dev": info.st_dev + 1, "st_ino": info.st_ino + 1,
                   "st_size": info.st_size + 1, "st_mtime_ns": info.st_mtime_ns + 1,
                   "st_nlink": 2, "st_mode": stat.S_IFDIR | 0o700,
                   "st_file_attributes": getattr(info, "st_file_attributes", 0) ^ 1}
        for key, value in changes.items():
            with self.subTest(field=key), patch.object(integrity.os, "fstat",
                    side_effect=self.replay_fstat([{}, {key: value}])):
                with self.assertRaises(ValueError):
                    with integrity.stable_open(self.file) as source:
                        self.assertEqual(source.read(), self.body)

    def test_end_path_ctime_is_still_checked(self):
        original_lstat = Path.lstat
        seen = 0
        def lstat(path, *args, **kwargs):
            nonlocal seen
            info = original_lstat(path, *args, **kwargs)
            if path == self.file:
                seen += 1
                if seen == 2:
                    return StatView(info, st_ctime_ns=info.st_ctime_ns + 1)
            return info
        with patch.object(Path, "lstat", new=lstat), self.assertRaisesRegex(ValueError, "File changed"):
            with integrity.stable_open(self.file) as source:
                source.read()

    def test_non_windows_handle_ctime_is_still_checked(self):
        replay = self.replay_fstat([{"st_ctime_ns": 100}, {"st_ctime_ns": 101}])
        with patch.object(integrity, "os", OsView(name="posix", fstat=replay)):
            with self.assertRaisesRegex(ValueError, "File changed"):
                with integrity.stable_open(self.file) as source:
                    self.assertEqual(source.read(), self.body)

    def test_fdopen_failure_closes_descriptor(self):
        descriptors = []
        def fail_fdopen(fd, *args, **kwargs):
            descriptors.append(fd)
            self.addCleanup(self.close_if_open, fd)
            raise OSError("injected fdopen failure")
        with patch.object(integrity.os, "fdopen", side_effect=fail_fdopen):
            with self.assertRaisesRegex(OSError, "injected fdopen"):
                with integrity.stable_open(self.file):
                    self.fail("failed wrapper must not yield")
        self.assertEqual(len(descriptors), 1)
        with self.assertRaises(OSError):
            self.real_fstat(descriptors[0])

    def test_consumer_failure_closes_file(self):
        descriptor = None
        with self.assertRaisesRegex(RuntimeError, "consumer"):
            with integrity.stable_open(self.file) as source:
                descriptor = source.fileno()
                raise RuntimeError("consumer failure")
        with self.assertRaises(OSError):
            self.real_fstat(descriptor)
        self.file.write_bytes(self.body)


@unittest.skipUnless(os.name == "nt", "Windows share/handle semantics")
class WindowsLockedReadTests(RuntimeFixture, unittest.TestCase):
    def test_run04_handle_ctime_change_does_not_reject_pinned_bytes(self):
        # Captured in the real four-material AppContainer run04. Every original
        # identity field and the complete SHA remained equal; handle ChangeTime
        # changed while the path query retained its creation-time representation.
        replay = self.replay_fstat([{"st_ctime_ns": 1792301868871662400},
                                   {"st_ctime_ns": 1792301872065579100}])
        try:
            with patch.object(integrity.os, "fstat", side_effect=replay):
                with integrity.stable_open(self.file) as source:
                    integrity.verify_stream(source, {"path": "models/fixture.bin", "bytes": len(self.body),
                                                    "sha256": hashlib.sha256(self.body).hexdigest()})
        except ValueError as error:
            self.fail("run04 fstat-only ChangeTime must not reject locked bytes: " + str(error))
        self.file.write_bytes(self.body)

    def test_write_access_is_denied_while_verification_handle_is_open(self):
        with integrity.stable_open(self.file) as source:
            with self.assertRaises(OSError):
                writer = os.open(self.file, os.O_WRONLY | os.O_BINARY)
                os.close(writer)
            self.assertEqual(source.read(), self.body)
        writer = os.open(self.file, os.O_WRONLY | os.O_BINARY)
        os.close(writer)

    def test_replace_and_delete_are_denied_while_open(self):
        replacement = self.root / "replacement.bin"
        replacement.write_bytes(b"replacement")
        with integrity.stable_open(self.file) as source:
            with self.assertRaises(OSError):
                os.replace(replacement, self.file)
            with self.assertRaises(OSError):
                self.file.unlink()
            self.assertEqual(source.read(), self.body)
        os.replace(replacement, self.file)
        self.assertEqual(self.file.read_bytes(), b"replacement")

    def test_existing_writer_prevents_locked_verification(self):
        with self.file.open("r+b"):
            with self.assertRaises(OSError):
                with integrity.stable_open(self.file) as source:
                    source.read()

    def test_open_osfhandle_failure_closes_native_handle(self):
        import msvcrt
        from ctypes import wintypes
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel.GetHandleInformation.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
        kernel.GetHandleInformation.restype = wintypes.BOOL
        kernel.CloseHandle.argtypes = [wintypes.HANDLE]
        handles = []
        def fail_transfer(handle, _flags):
            handles.append(handle)
            self.addCleanup(lambda: kernel.CloseHandle(handle))
            raise OSError("injected handle transfer failure")
        with patch.object(msvcrt, "open_osfhandle", side_effect=fail_transfer):
            with self.assertRaisesRegex(OSError, "injected handle transfer"):
                with integrity.stable_open(self.file):
                    self.fail("failed transfer must not yield")
        self.assertEqual(len(handles), 1)
        flags = wintypes.DWORD()
        self.assertFalse(kernel.GetHandleInformation(handles[0], ctypes.byref(flags)))
        self.assertEqual(ctypes.get_last_error(), 6)

    def test_named_stream_is_still_rejected(self):
        Path(str(self.file) + ":unlisted").write_bytes(b"unlisted")
        with self.assertRaisesRegex(ValueError, "Named data streams"):
            with integrity.stable_open(self.file):
                self.fail("alternate stream must not be accepted")


if __name__ == "__main__":
    unittest.main()

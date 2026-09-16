"""Maintenance tooling must reject hostile artifacts before any output writes."""
import importlib.util
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "python-core"))
spec = importlib.util.spec_from_file_location("lock_builder", REPO / "tools/markitdown/lock.py")
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)


class LockBuilderTests(unittest.TestCase):
    def test_hostile_wheels_are_rejected_before_writing(self):
        with tempfile.TemporaryDirectory(dir=REPO / ".runtime") as directory:
            path = Path(directory) / "probe.whl"
            for name, package in [("../../../../review-license.txt", "probe"),
                                  ("probe/LICENSE", "../../outside")]:
                with zipfile.ZipFile(path, "w") as archive:
                    archive.writestr("probe-1.dist-info/METADATA", f"Name: {package}\nVersion: 1\n")
                    archive.writestr(name, "probe")
                with patch.object(Path, "write_bytes") as writes:
                    with self.assertRaises(ValueError):
                        builder.inspect_wheel(path)
                    writes.assert_not_called()

    def test_inspection_is_read_only_until_official_hash_review(self):
        with patch.object(Path, "write_bytes") as writes, patch.object(Path, "mkdir") as mkdir:
            builder.inspect_wheel(REPO / ".runtime/markitdown-wheelhouse/mammoth-1.11.0-py2.py3-none-any.whl")
            writes.assert_not_called()
            mkdir.assert_not_called()


if __name__ == "__main__":
    unittest.main()

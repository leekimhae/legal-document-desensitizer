import hashlib
import json
from pathlib import Path
import unittest
import zipfile

REPO = Path(__file__).resolve().parents[2]


class BundleTests(unittest.TestCase):
    def test_offline_bundle_matches_every_declared_member(self):
        manifest = json.loads((REPO / "references/markitdown/offline-bundle.json").read_text("utf-8"))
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


if __name__ == "__main__":
    unittest.main()

"""Small, offline negative cases for WB-07 evidence reassessment."""
import copy
import hashlib
import importlib.util
import io
from pathlib import Path
import tarfile
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location(
    "wb07_reentry_audit", ROOT / "tools/wb07/reentry_audit.py"
)
audit = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(audit)


def digest(data):
    return hashlib.sha256(data).hexdigest()


class ReentryAuditTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="wb07-reentry-")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.body = b"exact selected DLL bytes\x00\xff"
        (self.root / "selected.dll").write_bytes(self.body)

    def archive(self, members):
        path = self.root / "fixture.tgz"
        with tarfile.open(path, "w:gz") as archive:
            for name, body, kind in members:
                member = tarfile.TarInfo(name)
                if kind == "link":
                    member.type = tarfile.SYMTYPE
                    member.linkname = "selected.dll"
                    archive.addfile(member)
                else:
                    member.size = len(body)
                    archive.addfile(member, io.BytesIO(body))
        return digest(path.read_bytes())

    def specs(self):
        return [{"name": "bin/pdfium.dll", "selectedPath": "selected.dll",
                 "sha256": digest(self.body), "bytes": len(self.body)}]

    def certificate(self):
        return {
            "assertions": [
                {"id": "actual-build-inputs", "status": "unknown"},
                {"id": "exceptional-third-party-coverage", "status": "unknown"},
                {"id": "delivered-notice-reachability", "status": "required-release-check"},
                {"id": "behavior-dependent-conditions", "status": "required-release-check"},
            ],
            "closed": False, "formalAcceptance": False,
            "distributionAllowed": False, "productionReady": False,
        }

    def test_fresh_file_hash_and_length(self):
        result = audit.checked_file(self.root, "selected.dll", digest(self.body), len(self.body))
        self.assertEqual(result["sha256"], digest(self.body))
        self.assertEqual(result["bytes"], len(self.body))

    def test_file_hash_or_length_drift_is_rejected(self):
        for sha, size in [("0" * 64, len(self.body)), (digest(self.body), 1)]:
            with self.subTest(sha=sha, size=size), self.assertRaises(audit.AuditError):
                audit.checked_file(self.root, "selected.dll", sha, size)

    def test_paths_cannot_escape_or_use_foreign_drives(self):
        for path in ["../outside", "/absolute", "C:/outside", "safe/../../outside", "safe\\..\\outside", "file:stream"]:
            with self.subTest(path=path), self.assertRaises(audit.AuditError):
                audit.scoped_file(self.root, path)

    def test_tar_member_and_selected_bytes_are_checked(self):
        sha = self.archive([("bin/pdfium.dll", self.body, "file")])
        result = audit.inspect_archive(self.root, "fixture.tgz", sha, self.specs())
        self.assertEqual(result["members"][0]["sha256"], digest(self.body))
        self.assertEqual(result["members"][0]["selectedFile"]["sha256"], digest(self.body))

    def test_tar_content_cannot_be_substituted(self):
        sha = self.archive([("bin/pdfium.dll", b"different bytes", "file")])
        with self.assertRaises(audit.AuditError):
            audit.inspect_archive(self.root, "fixture.tgz", sha, self.specs())

    def test_tar_duplicate_members_are_rejected(self):
        sha = self.archive([("bin/pdfium.dll", self.body, "file"),
                            ("./bin/pdfium.dll", self.body, "file")])
        with self.assertRaises(audit.AuditError):
            audit.inspect_archive(self.root, "fixture.tgz", sha, self.specs())

    def test_tar_traversal_and_links_are_rejected_without_extraction(self):
        for name, kind in [("../outside", "file"), ("bin/pdfium.dll", "link")]:
            with self.subTest(name=name, kind=kind):
                sha = self.archive([(name, self.body, kind)])
                with self.assertRaises(audit.AuditError):
                    audit.inspect_archive(self.root, "fixture.tgz", sha, self.specs())
        self.assertEqual(sorted(p.name for p in self.root.iterdir()), ["fixture.tgz", "selected.dll"])

    def test_tar_missing_or_oversized_member_is_rejected(self):
        for members in [[], [("bin/pdfium.dll", b"x" * 65, "file")]]:
            with self.subTest(members=members):
                sha = self.archive(members)
                with self.assertRaises(audit.AuditError):
                    audit.inspect_archive(self.root, "fixture.tgz", sha, self.specs(), max_member_bytes=64)

    def test_coordinate_omission_or_duplicate_cannot_fill_counts(self):
        expected = {"licenses/a", "licenses/b"}
        audit.validate_coordinates([{"path": p} for p in sorted(expected)], expected)
        for paths in [["licenses/a"], ["licenses/a", "licenses/a"], ["licenses/a", "licenses/c"]]:
            with self.subTest(paths=paths), self.assertRaises(audit.AuditError):
                audit.validate_coordinates([{"path": p} for p in paths], expected)

    def test_unknown_or_release_checks_cannot_be_promoted(self):
        original = self.certificate()
        audit.validate_certificate(original)
        for index in range(4):
            changed = copy.deepcopy(original)
            changed["assertions"][index]["status"] = "pass"
            with self.subTest(index=index), self.assertRaises(audit.AuditError):
                audit.validate_certificate(changed)

    def test_flags_and_missing_or_duplicate_assertions_are_rejected(self):
        for key in ["closed", "formalAcceptance", "distributionAllowed", "productionReady"]:
            changed = self.certificate()
            changed[key] = True
            with self.subTest(key=key), self.assertRaises(audit.AuditError):
                audit.validate_certificate(changed)
        for mode in ["missing", "duplicate"]:
            changed = self.certificate()
            if mode == "missing":
                changed["assertions"].pop()
            else:
                changed["assertions"].append(copy.deepcopy(changed["assertions"][0]))
            with self.subTest(mode=mode), self.assertRaises(audit.AuditError):
                audit.validate_certificate(changed)


if __name__ == "__main__":
    unittest.main()

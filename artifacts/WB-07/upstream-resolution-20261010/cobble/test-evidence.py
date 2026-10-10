"""Focused tests for capture integrity and original-added-file reconstruction."""
from pathlib import Path
import copy
import importlib.util
import unittest

ROOT = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("local_evidence_validator", ROOT / "verify-evidence.py")
validator = importlib.util.module_from_spec(spec)
spec.loader.exec_module(validator)


class EvidenceTests(unittest.TestCase):
    def setUp(self):
        self.record = copy.deepcopy(validator.read_json(ROOT / "download-records.json")[0])
        self.raw = (ROOT / self.record["file"]).read_bytes()

    def test_real_capture(self):
        validator.validate_capture(self.record, self.raw)

    def test_same_length_tamper_rejected(self):
        with self.assertRaisesRegex(ValueError, "SHA-256"):
            validator.validate_capture(self.record, bytes([self.raw[0] ^ 1]) + self.raw[1:])

    def test_truncation_rejected(self):
        with self.assertRaisesRegex(ValueError, "byte size"):
            validator.validate_capture(self.record, self.raw[:-1])

    def test_unsafe_filename_rejected(self):
        self.record["file"] = "../outside.json"
        with self.assertRaisesRegex(ValueError, "unsafe"):
            validator.validate_capture(self.record, self.raw)

    def test_non_https_rejected(self):
        self.record["url"] = "http://example.test"
        with self.assertRaisesRegex(ValueError, "HTTPS"):
            validator.validate_capture(self.record, self.raw)

    def test_failed_request_rejected(self):
        self.record["error"] = "network failed"
        with self.assertRaisesRegex(ValueError, "request failed"):
            validator.validate_capture(self.record, self.raw)

    def test_unexpected_status_rejected(self):
        self.record["status"] = 403
        with self.assertRaisesRegex(ValueError, "HTTP"):
            validator.validate_capture(self.record, self.raw)

    def test_patch_preserves_notice_bytes(self):
        patch = (ROOT / "staged-recipes-28581.patch").read_text(encoding="utf-8")
        self.assertEqual(validator.added_file(patch, "recipes/cobble/LICENSE"), (ROOT / "conda-origin-recipe-LICENSE").read_bytes())

    def test_missing_patch_file_rejected(self):
        with self.assertRaisesRegex(ValueError, "missing"):
            validator.added_file("", "recipes/cobble/LICENSE")

    def test_patch_without_final_newline_remains_without_final_newline(self):
        patch = "diff --git a/LICENSE b/LICENSE\nnew file mode 100644\n@@ -0,0 +1 @@\n+notice\n\\ No newline at end of file\n"
        self.assertEqual(validator.added_file(patch, "LICENSE"), b"notice")

    def test_patch_with_final_newline_preserves_it(self):
        patch = "diff --git a/LICENSE b/LICENSE\nnew file mode 100644\n@@ -0,0 +1 @@\n+notice\n"
        self.assertEqual(validator.added_file(patch, "LICENSE"), b"notice\n")

    def test_modified_file_cannot_be_called_original_addition(self):
        patch = "diff --git a/LICENSE b/LICENSE\n@@ -1 +1 @@\n-old\n+new\n"
        with self.assertRaisesRegex(ValueError, "newly added"):
            validator.added_file(patch, "LICENSE")

    def test_real_evidence_bindings_keep_main_package_unresolved(self):
        result = validator.validate()
        self.assertTrue(result["verification"]["allDataAssertionsPassed"])
        self.assertTrue(result["findings"]["condaCandidate"]["actualPackageTextLocated"])
        self.assertFalse(result["findings"]["condaCandidate"]["authorConfirmedCopyrightAndVersionBinding"])
        for gate in ("closed", "formalAcceptance", "distributionAllowed", "productionReady"):
            self.assertFalse(result[gate])


if __name__ == "__main__":
    unittest.main(verbosity=2)

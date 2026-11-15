"""Published Paddle acquisition, policy and runtime locks remain mutually bound."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
REFS = ROOT / "references/paddle"


class PaddleInstallLockTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.lock = json.loads((REFS / "runtime-lock.json").read_text("utf-8"))
        cls.models = json.loads((REFS / "model-lock.json").read_text("utf-8"))
        cls.acquisition = json.loads((REFS / "acquisition.json").read_text("utf-8"))

    def test_versions_are_current_pinned_cpu_release(self):
        expected = {"python": "3.10.11", "paddlepaddle": "3.3.1", "paddleocr": "3.7.0", "paddlex": "3.7.2"}
        for name, version in expected.items():
            self.assertEqual(self.lock[name], version)
            self.assertEqual(self.acquisition[name], version)

    def test_model_records_bind_to_complete_runtime_inventory(self):
        records = {item["path"]: item for item in self.lock["files"]}
        self.assertEqual(len(records), len(self.lock["files"]))
        self.assertEqual(self.lock["models"], self.models["models"])
        self.assertEqual({item["kind"] for item in self.models["models"]}, {"det", "rec", "cls"})
        for model in self.models["models"]:
            for item in model["files"]:
                self.assertTrue(item["path"].startswith(model["directory"] + "/"))
                self.assertEqual(records[item["path"]], item)
        canonical = json.dumps(self.models["models"], ensure_ascii=True, sort_keys=True,
                               separators=(",", ":")).encode("utf-8")
        revision = hashlib.sha256(canonical).hexdigest()
        self.assertEqual(self.lock["modelRevision"], revision)
        self.assertEqual(self.models["modelRevision"], revision)
        self.assertLess((REFS / "runtime-lock.json").stat().st_size, 16 * 1024**2)

    def test_source_allowlist_adds_only_the_approved_two_page_scan(self):
        prior = json.loads((ROOT / "references/mineru/ocr-policy.json").read_text("utf-8"))
        policy = json.loads((REFS / "ocr-policy.json").read_text("utf-8"))
        self.assertEqual(policy["allowedSourceSha256"], prior["allowedSourceSha256"] + [
            "b5d6b2c4bc61950080effe98cd9b85dbe0e154f7d989e8ac875aaa4feb5296ba"])
        self.assertEqual(policy["scope"], "synthetic-ocr-only")
        self.assertFalse(policy["productionReady"])

    def test_all_wheels_are_frozen_with_hash_and_python310_marker_dependencies(self):
        wheels = [item for item in self.acquisition["artifacts"] if item["path"].endswith(".whl")]
        expected = {f'{item["package"]}=={item["version"]} --hash=sha256:{item["sha256"]}' for item in wheels}
        actual = {line for line in (ROOT / "tools/paddle/requirements.txt").read_text("utf-8").splitlines()
                  if line and not line.startswith("#")}
        self.assertEqual(actual, expected)
        names = {item["package"].lower().replace("_", "-") for item in wheels}
        self.assertTrue({"async-timeout", "exceptiongroup", "tomli"}.issubset(names))
        self.assertFalse({"torch", "torchvision", "mineru", "paddlepaddle-gpu"} & names)


if __name__ == "__main__":
    unittest.main()

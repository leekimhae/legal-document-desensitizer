"""Independent synthetic boundary checks; failures are audit findings, not exemptions."""
import json
import os
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'python-core/tests'))
from test_sensitive_signature import _Base, signature, SIGNED_AT


class SignatureBoundaryProbes(_Base):
    def target(self):
        target = self.scratch / signature.SIGNATURE_SECTION / signature.SIGNATURE_NAME
        target.parent.mkdir(exist_ok=True)
        return target

    def test_control_valid_signature_can_be_persisted(self):
        self.assertEqual(signature.seal([self.document()], self.target()), 1)

    def test_modified_reviewer_must_not_be_persisted(self):
        document = self.document()
        document['reviewer'] = 'synthetic-private-reviewer@example.test'
        target = self.target()
        with self.assertRaises(signature.SignatureError):
            signature.seal([document], target)

    def test_missing_required_fields_must_not_be_persisted(self):
        document = self.document()
        target = self.target()
        with self.assertRaises(signature.SignatureError):
            signature.seal([{'releaseId': document['releaseId']}], target)

    def test_disk_manifest_must_match_validated_manifest(self):
        directory, manifest, report = self.fixture()
        changed = dict(manifest, releaseId='22222222-2222-4222-8222-222222222222')
        (directory / signature.MANIFEST_NAME).write_text(json.dumps(changed), encoding='utf-8')
        with self.assertRaises(signature.SignatureError):
            signature.record(manifest, report, directory, 'lawyer-001', SIGNED_AT, 'run-7')

    def test_junction_must_not_redirect_ledger_into_publish_directory(self):
        publish = self.scratch / signature.vault.PUBLISH_ROOT_NAME
        publish.mkdir()
        section = self.scratch / signature.SIGNATURE_SECTION
        made = subprocess.run(['cmd.exe', '/d', '/c', 'mklink', '/J', str(section), str(publish)],
                              capture_output=True)
        self.assertEqual(made.returncode, 0, 'junction setup failed: ' + repr(made.stderr))
        self.addCleanup(os.rmdir, section)
        self.assertEqual(section.resolve(), publish.resolve())
        with self.assertRaises(signature.SignatureError):
            signature.seal([self.document()], section / signature.SIGNATURE_NAME)


if __name__ == '__main__':
    unittest.main(verbosity=2)

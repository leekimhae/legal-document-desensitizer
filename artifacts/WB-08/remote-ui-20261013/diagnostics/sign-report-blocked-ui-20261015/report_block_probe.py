"""Pure replay of the previously received synthetic DOCX Markdown; not T's report."""
import copy
import hashlib
import json
import sys
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
REPO = HERE.parents[4]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core.publish import safe_markdown
from desensitizer_core.sensitive import signature

RELEASE = '17bfe905-f281-42bd-8c3a-c7badd2115ec'
DOCUMENT = '1ad3aa57-f524-4f5c-ab9c-1c7019419802'
SOURCE = HERE.parent / 'raw-region-source-review-20261015/parsed/9157fc91-6126-49d7-9630-ac85a49ae461/document.md'


def build(markdown):
    report = safe_markdown.sanitize([{'documentId': DOCUMENT,
        'path': f'versions/{RELEASE}/documents/{DOCUMENT}.md', 'markdown': markdown}], RELEASE)
    manifest = {'releaseId': RELEASE, 'provenance': {'reportDigest': report['reportDigest']}}
    return manifest, report


class ReportBoundaryTests(unittest.TestCase):
    def test_received_docx_markdown_is_the_pinned_original(self):
        raw = SOURCE.read_bytes()
        self.assertEqual(len(raw), 209)
        self.assertEqual(hashlib.sha256(raw).hexdigest(),
                         '9d4c95a394311108a87d417c4387e2b9f9ce84c479e59f4bd8c56e97843bb784')

    def test_received_external_link_can_converge_but_still_block_signature(self):
        manifest, report = build(SOURCE.read_text(encoding='utf-8'))
        self.assertTrue(report['stats']['converged'])
        self.assertEqual(report['stats']['refusedReferenceCount'], 1)
        self.assertEqual([item['kind'] for item in report['findings']], ['external-link'])
        with self.assertRaises(signature.SignatureError) as caught:
            signature._checked_report(manifest, report)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_REPORT_BLOCKED')

    def test_link_free_control_passes_the_report_gate_only(self):
        manifest, report = build('# Synthetic control\n\nNo references.\n')
        self.assertEqual(report['stats']['refusedReferenceCount'], 0)
        self.assertEqual(signature._checked_report(manifest, report),
                         (report['reportDigest'], 1, 0))

    def test_changing_report_stats_without_rebinding_is_drift(self):
        manifest, report = build(SOURCE.read_text(encoding='utf-8'))
        changed = copy.deepcopy(report)
        changed['stats']['refusedReferenceCount'] = 0
        with self.assertRaises(signature.SignatureError) as caught:
            signature._checked_report(manifest, changed)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_REPORT_DRIFT')


if __name__ == '__main__':
    result = unittest.TextTestRunner(verbosity=2).run(
        unittest.defaultTestLoader.loadTestsFromTestCase(ReportBoundaryTests))
    if result.wasSuccessful():
        _, report = build(SOURCE.read_text(encoding='utf-8'))
        print(json.dumps({'scope': 'local pure replay of received synthetic DOCX only',
            'targetReportReceived': False, 'targetCauseConfirmed': False,
            'sourceSha256': hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
            'converged': report['stats']['converged'],
            'refusedReferenceCount': report['stats']['refusedReferenceCount'],
            'findingKinds': [item['kind'] for item in report['findings']],
            'signatureReportGate': 'SENSITIVE_SIGN_REPORT_BLOCKED',
            'productModified': False}, sort_keys=True))
    raise SystemExit(0 if result.wasSuccessful() else 1)

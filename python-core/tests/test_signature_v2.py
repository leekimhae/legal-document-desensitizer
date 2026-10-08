"""V2 attestations bind the elected publication without worker filesystem access."""
import copy
import base64
import hashlib
import importlib
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).absolute().parent))
from test_sensitive_signature import RELEASE, SIGNED_AT, _report, signature
from desensitizer_core.publish import publication_v2

WORKSPACE = '11111111-1111-4111-8111-111111111111'
EPOCH = '22222222-2222-4222-8222-222222222222'


class SignatureV2Tests(unittest.TestCase):
    def setUp(self):
        self.engine = importlib.import_module('desensitizer_core.publish.signature_v2')
        self.report = _report()
        materials = {'documents/summary.md': b'# safe\n',
                     'safety-report.json': publication_v2.canonical_bytes(self.report),
                     '案件材料索引.md': b'# index\n'}
        self.entries = [{'path': path, 'byteSize': len(body),
                         'digest': hashlib.sha256(body).hexdigest()}
                        for path, body in sorted(materials.items(), key=lambda pair: pair[0].encode())]
        self.manifest = {'schemaVersion': 2, 'releaseVersion': publication_v2.PUBLICATION_VERSION,
                         'workspaceId': WORKSPACE, 'epochId': EPOCH, 'releaseId': RELEASE,
                         'entries': self.entries, 'counts': {'entryCount': len(self.entries),
                         'byteCount': sum(row['byteSize'] for row in self.entries)},
                         'contentDigest': hashlib.sha256(publication_v2.canonical_bytes(self.entries)).hexdigest(),
                         'provenance': {'sourcePlanDigest': 'a' * 64, 'indexDigest': 'b' * 64,
                                        'reportDigest': self.report['reportDigest']}}
        self.raw = publication_v2.canonical_bytes(self.manifest)
        self.binding = {'workspaceId': WORKSPACE, 'epochId': EPOCH, 'headDigest': 'c' * 64,
                        'sourcePlanDigest': 'a' * 64}

    def produce(self, binding=None, entries=None, raw=None, report=None):
        with patch('builtins.open', side_effect=AssertionError('pure engine must not open files')):
            return self.engine.record_from_snapshot(self.raw if raw is None else raw,
                self.report if report is None else report, self.entries if entries is None else entries,
                'lawyer-001', SIGNED_AT, 'run-7', self.binding if binding is None else binding)[0]

    def test_record_binds_actual_v2_bytes_epoch_head_and_source_plan(self):
        document = self.produce()
        self.assertEqual(document['recordVersion'], 'release-signature-v2')
        self.assertEqual(document['manifestDigest'], hashlib.sha256(self.raw).hexdigest())
        for key, value in self.binding.items():
            self.assertEqual(document[key], value)
        content = {key: value for key, value in document.items() if key != 'recordDigest'}
        self.assertEqual(document['recordDigest'], signature.digest(content))
        self.assertEqual(self.engine.checked_record(document), document)

    def test_wrong_context_plan_extra_keys_and_noncanonical_bytes_refuse(self):
        for key, value in [('workspaceId', EPOCH), ('epochId', WORKSPACE),
                           ('sourcePlanDigest', 'd' * 64), ('headDigest', 'bad'), ('extra', True)]:
            with self.subTest(key=key), self.assertRaises(signature.SignatureError):
                self.produce(binding={**self.binding, key: value})
        with self.assertRaises(signature.SignatureError):
            self.produce(raw=self.raw + b'\n')

    def test_material_and_report_changes_are_not_attested(self):
        with self.assertRaises(signature.SignatureError) as caught:
            self.produce(entries=[{**self.entries[0], 'digest': '0' * 64}] + self.entries[1:])
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_MATERIAL_MISMATCH')
        with self.assertRaises(signature.SignatureError) as caught:
            self.produce(report={**self.report, 'reportDigest': '0' * 64})
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_REPORT_DRIFT')

    def test_one_signature_per_head_new_rollback_head_requires_new_signature(self):
        first = self.produce()
        line = self.engine.prepare_append([first], None)['line'].encode()
        with self.assertRaises(signature.SignatureError) as caught:
            self.engine.prepare_append([first], line)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_ALREADY_SIGNED')
        second = self.produce(binding={**self.binding, 'headDigest': 'd' * 64})
        self.assertEqual(json.loads(self.engine.prepare_append([second], line)['line']), second)

    def test_strict_records_and_mixed_readonly_history(self):
        document = self.produce()
        for mutate in (lambda row: row.update(headDigest='f' * 64),
                       lambda row: row.update(extra=True), lambda row: row.pop('epochId')):
            bad = copy.deepcopy(document)
            mutate(bad)
            with self.assertRaises(signature.SignatureError):
                self.engine.checked_record(bad)
        projection = {key: value for key, value in self.manifest.items()
                      if key not in ('workspaceId', 'epochId')}
        projection.update(schemaVersion=1, releaseVersion='atomic-release-v1')
        old, _ = signature.record_from_snapshot(publication_v2.canonical_bytes(projection),
            self.report, self.entries, 'lawyer-001', SIGNED_AT, 'run-old')
        old_line = signature.prepare_append([old], None)['line'].encode()
        self.assertEqual(json.loads(self.engine.prepare_append([document], old_line)['line']), document)
        with self.assertRaises(signature.SignatureError) as caught:
            self.engine.prepare_append([document], old_line[:-1])
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_LEDGER_TRUNCATED')

    def test_worker_closed_binding_and_case_identity(self):
        from desensitizer_core import sidecar_worker as worker
        request = {'protocolVersion': 1, 'type': 'request', 'method': 'sensitive.signature',
                   'caseId': WORKSPACE, 'requestId': WORKSPACE, 'jobId': EPOCH, 'timeoutMs': 60000,
                   'params': {'manifestBase64': base64.b64encode(self.raw).decode(),
                   'manifestSha256': hashlib.sha256(self.raw).hexdigest(), 'report': self.report,
                   'materialReadings': self.entries, 'reviewer': 'lawyer-001', 'signedAt': SIGNED_AT,
                   'correlationId': WORKSPACE, 'ledgerBase64': None, 'publicationBinding': self.binding}}
        self.assertEqual(worker._validate(request), request)
        self.assertEqual(worker.case_signature(request)['receipt']['record']['headDigest'], 'c' * 64)
        with self.assertRaises(worker.ProtocolError):
            worker._validate({**request, 'caseId': EPOCH})
        with self.assertRaises(worker.EngineError):
            worker.case_signature({**request, 'caseId': EPOCH})


if __name__ == '__main__':
    unittest.main()

import base64
import hashlib
import json
import sys
import unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from desensitizer_core import sidecar_worker as worker
from desensitizer_core.sensitive import vault, passphrase, audit

class AuditWorkerTests(unittest.TestCase):
    def setUp(self):
        self.case = 'case-test'
        self.secret = bytearray(b'synthetic-audit-worker-secret')
        record = passphrase.salt_record(bytes(range(16)), params={'n': 16, 'r': 1, 'p': 1})
        master = passphrase.derive_master(self.secret, bytes(range(16)), 'scrypt', record['params'])
        envelope = vault.CaseVault(self.case, master, bytes(range(16,32))).seal(
            [{'token': '【姓名1】', 'categoryId': 'name', 'values': ['合成审计甲']}])
        self.envelope = envelope
        self.params = {'envelopeBase64': base64.b64encode(audit._canonical(envelope)).decode(),
                       'saltRecordBase64': base64.b64encode(passphrase.salt_file_bytes(record)).decode(),
                       'entities': [{'entityId': 'entity-1', 'categoryId': 'name', 'token': '【姓名1】', 'ordinal': 1}],
                       'documents': [{'documentId': 'doc-1', 'findings': [{'entityId': 'entity-1', 'suggestedToken': '【姓名1】'}]}]}
    def verify(self, params=None, case=None, cancel=False):
        owner = self
        class Control:
            def check(self): pass
            def take_secret(self):
                if cancel: raise worker.WorkerError('CANCELLED')
                return bytearray(owner.secret)
        return worker.case_audit_verify({'caseId': case or self.case, 'params': params or self.params}, Control())['receipt']
    def test_actual_mapping_three_claims_and_unchecked_tokens(self):
        self.assertTrue(callable(getattr(worker, 'case_audit_verify', None)))
        result = self.verify()
        self.assertEqual(result, {'ok': True, 'claims': {'tokens': True, 'envelope': True, 'binding': True}, 'issues': []})
        self.assertIsNone(self.verify(dict(self.params, entities=None, documents=None))['claims']['tokens'])
        self.assertNotIn('合成审计甲', json.dumps(result, ensure_ascii=False))
    def test_duplicate_malformed_tokens_and_finding_binding_report_names_only(self):
        rows = self.params['entities']
        for entities, expected in [(rows * 2, 'SENSITIVE_INTEGRITY_TOKEN_DUPLICATE'),
                                   ([dict(rows[0], token='bad')], 'SENSITIVE_INTEGRITY_TOKEN_MALFORMED')]:
            result = self.verify(dict(self.params, entities=entities))
            self.assertFalse(result['claims']['tokens']); self.assertIn(expected, result['issues'])
        docs = [{'documentId': 'doc-1', 'findings': [{'entityId': 'entity-1', 'suggestedToken': '【姓名2】'}]}]
        self.assertIn('SENSITIVE_INTEGRITY_FINDING_TOKEN_MISMATCH', self.verify(dict(self.params, documents=docs))['issues'])
    def test_cipher_and_wrong_case_binding_are_real_failures(self):
        changed = dict(self.envelope, ciphertext='00' + self.envelope['ciphertext'][2:])
        changed['ciphertext'] = ('ff' if self.envelope['ciphertext'][:2] != 'ff' else '00') + self.envelope['ciphertext'][2:]
        params = dict(self.params, envelopeBase64=base64.b64encode(audit._canonical(changed)).decode())
        self.assertFalse(self.verify(params)['claims']['envelope'])
        self.assertFalse(self.verify(case='other-case')['claims']['binding'])
    def test_cancel_and_closed_params_cannot_become_recovery(self):
        with self.assertRaises(worker.WorkerError): self.verify(cancel=True)
        with self.assertRaises(worker.EngineError): self.verify(dict(self.params, grantId='a' * 32))
    def test_read_uses_current_digest_and_bounded_projection(self):
        row = audit.entry(self.case, 'lawyer-001', 'mapping-verified', 'succeeded', '2026-10-04T01:00:00Z', 'request-1')[0]
        raw = audit._canonical(row) + b'\n'
        params = {'logBase64': base64.b64encode(raw).decode(), 'logSha256': hashlib.sha256(raw).hexdigest(), 'limit': 50}
        result = worker.case_audit_read({'caseId': self.case, 'params': params})['receipt']
        self.assertEqual(result['entries'], [row])
        with self.assertRaises(worker.EngineError): worker.case_audit_read({'caseId': self.case, 'params': dict(params, logSha256='a'*64)})

if __name__ == '__main__': unittest.main()

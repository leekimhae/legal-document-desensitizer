import json
import unittest
import uuid
import base64
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from desensitizer_core.sensitive import vault, passphrase


class MigrationV2Tests(unittest.TestCase):
    def setUp(self):
        self.old, self.new = str(uuid.uuid4()), str(uuid.uuid4())
        self.old_secret, self.new_secret = bytearray(b'old-synthetic-password'), bytearray(b'new-synthetic-password')
        self.record = passphrase.salt_record(bytes.fromhex('11' * 16), 'pbkdf2-sha256', {'iterations': 100000})
        self.target_record = passphrase.salt_record(bytes.fromhex('22' * 16), 'pbkdf2-sha256', {'iterations': 100000})
        self.records = [{'token': '[姓名_001]', 'categoryId': 'name', 'values': ['WB05_SYNTHETIC_SECRET_VALUE']}]
        master = passphrase.derive_master(self.old_secret, bytes.fromhex(self.record['saltHex']), self.record['kdf'], self.record['params'])
        source = vault.CaseVault(self.old, master, bytes.fromhex('33' * 16))
        try:
            self.envelope = source.seal(self.records)
        finally:
            source.close()

    def api(self):
        from desensitizer_core.sensitive import migration_v2
        return migration_v2

    def migrate(self, **extra):
        args = dict(old_case_id=self.old, new_case_id=self.new, envelope=self.envelope,
                    old_record_bytes=passphrase.salt_file_bytes(self.record), new_record_bytes=passphrase.salt_file_bytes(self.target_record),
                    old_secret=self.old_secret, new_secret=self.new_secret)
        args.update(extra)
        return self.api().reencrypt(**args)

    def test_new_identity_salts_nonce_and_authenticated_target_without_plaintext_output(self):
        before = vault.canonical(self.envelope)
        result = self.migrate()
        self.assertEqual(vault.canonical(self.envelope), before)
        self.assertEqual(result['envelope']['caseId'], self.new)
        self.assertNotIn(result['envelope']['salt'], [self.envelope['salt'], self.record['saltHex'], self.target_record['saltHex']])
        self.assertNotEqual(result['envelope']['nonce'], self.envelope['nonce'])
        self.assertNotIn('WB05_SYNTHETIC_SECRET_VALUE', json.dumps(result))
        self.assertTrue(result['verified'])
        self.assertTrue(self.api().verify_target(self.old, self.new, self.envelope, result['envelope'],
            passphrase.salt_file_bytes(self.record), passphrase.salt_file_bytes(self.target_record), self.old_secret, self.new_secret)['verified'])

    def test_wrong_old_password_refuses_without_source_mutation(self):
        before = vault.canonical(self.envelope)
        with self.assertRaises(vault.VaultError):
            self.migrate(old_secret=bytearray(b'wrong'))
        self.assertEqual(vault.canonical(self.envelope), before)

    def test_same_identity_and_reused_password_salt_refuse(self):
        for changes in [dict(new_case_id=self.old), dict(new_record_bytes=passphrase.salt_file_bytes(self.record))]:
            with self.assertRaises(self.api().MigrationError):
                self.migrate(**changes)

    def test_target_authentication_rejects_wrong_password_and_changed_ciphertext(self):
        result = self.migrate()
        for target, secret in [(result['envelope'], bytearray(b'wrong')), ({**result['envelope'], 'tag': '00'*16}, self.new_secret)]:
            with self.assertRaises(vault.VaultError):
                self.api().verify_target(self.old, self.new, self.envelope, target,
                    passphrase.salt_file_bytes(self.record), passphrase.salt_file_bytes(self.target_record), self.old_secret, secret)

    def test_worker_accepts_closed_identity_bound_request_and_uses_only_secret_channel(self):
        from desensitizer_core import sidecar_worker as worker
        params = dict(oldCaseId=self.old, newCaseId=self.new, mode='reencrypt',
                      envelopeBase64=base64.b64encode(vault.canonical(self.envelope)).decode(),
                      oldSaltRecordBase64=base64.b64encode(passphrase.salt_file_bytes(self.record)).decode(),
                      newSaltRecordBase64=base64.b64encode(passphrase.salt_file_bytes(self.target_record)).decode(), targetEnvelopeBase64=None)
        request = dict(protocolVersion=1, type='request', requestId=str(uuid.uuid4()), jobId=str(uuid.uuid4()),
                       caseId=self.new, method='sensitive.migrate-vault', params=params, timeoutMs=60000)
        worker._validate(request)
        for changed in ({**params, 'secret': 'invalid'}, {**params, 'newCaseId': self.old}, {**params, 'mode': 'verify'}):
            with self.assertRaises(worker.ProtocolError):
                worker._validate({**request, 'params': changed})
        secret = bytearray(b'MIG1' + len(self.old_secret).to_bytes(4, 'big') + self.old_secret + self.new_secret)
        class Control:
            def check(self): pass
            def take_secret(self): return secret
        result = worker.case_migrate_vault(request, Control())
        self.assertEqual(result['receipt']['envelope']['caseId'], self.new)
        self.assertNotIn('WB05_SYNTHETIC_SECRET_VALUE', json.dumps(result))
        self.assertTrue(all(byte == 0 for byte in secret))


if __name__ == '__main__':
    unittest.main()

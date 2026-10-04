"""WB-04b: the recovery writer owns the entire operation-bound container."""
import hashlib
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_sensitive_recovery import _Workspace, _records
from desensitizer_core.sensitive import recovery


def context(**changes):
    return dict(operationId='12345678-1234-4234-8234-123456789abc',
                requestDigest='1' * 64, inputDigest='2' * 64,
                preStateDigest=None, **changes)


class ContainerTests(_Workspace):
    def test_missing_master_is_named_and_never_spends(self):
        session, grant = self.confirmed()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(grant, self.target, None, commit_context=context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_INPUT_INVALID')
        self.assertFalse(session.spent)

    def test_missing_context_refuses_before_spending_or_decryption(self):
        session, grant = self.confirmed()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(grant, self.target, self.master)
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_INPUT_INVALID')
        self.assertFalse(session.spent)
        self.assertFalse(session.key_loaded)
        self.assertFalse(self.target.exists())

    def test_closed_context_and_digest_types_are_required(self):
        for bad in ({}, dict(context(), extra=True), dict(context(), operationId='bad'),
                    dict(context(), inputDigest=True), dict(context(), preStateDigest='short')):
            with self.subTest(bad=bad):
                session, grant = self.confirmed()
                with self.assertRaises(recovery.RecoveryError) as caught:
                    session.recover(grant, self.target, self.master, commit_context=bad)
                self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_INPUT_INVALID')
                self.assertFalse(session.spent)

    def test_writer_binds_one_container_and_keeps_wire_receipt_value_free(self):
        session, grant = self.confirmed()
        receipt = session.recover(grant, self.target, self.master, commit_context=context())
        raw = self.target.read_bytes()
        value = json.loads(raw)
        self.assertEqual(set(value), {'schemaVersion', 'action', 'operationId', 'requestDigest',
                         'inputDigest', 'preStateDigest', 'containerSha256', 'resultPayload',
                         'stableDigest', 'payload'})
        self.assertEqual(value['payload']['records'], _records())
        self.assertEqual(value['action'], 'recovery.run')
        for key, expected in context().items():
            self.assertEqual(value[key], expected)
        unsigned = dict(value)
        unsigned.pop('containerSha256')
        self.assertEqual(value['containerSha256'], hashlib.sha256(recovery._canonical(unsigned)).hexdigest())
        self.assertEqual(value['stableDigest'], hashlib.sha256(recovery._canonical(value['resultPayload'])).hexdigest())
        self.assertEqual(receipt['plaintextSha256'], hashlib.sha256(raw).hexdigest())
        self.assertEqual(receipt['plaintextBytes'], len(raw))
        self.assertEqual(receipt['containerSha256'], value['containerSha256'])
        for record in _records():
            for secret in record['values']:
                self.assertNotIn(secret, json.dumps(value['resultPayload'], ensure_ascii=False))
                self.assertNotIn(secret, json.dumps(receipt, ensure_ascii=False))
        self.assertTrue(session.spent)
        self.assertTrue(session.closed)
        self.assertFalse(session.key_loaded)

    def test_old_naked_payload_is_refused_and_preserved(self):
        raw = recovery._canonical({'caseId': self.session().case_id,
                                   'recoveryVersion': recovery.RECOVERY_VERSION, 'records': _records()})
        self.target.write_bytes(raw)
        session, grant = self.confirmed()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(grant, self.target, self.master,
                            commit_context=dict(context(), preStateDigest=hashlib.sha256(raw).hexdigest()))
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_INPUT_INVALID')
        self.assertEqual(self.target.read_bytes(), raw)
        self.assertFalse(session.spent)

    def test_prestate_drift_refuses_without_overwriting(self):
        session, grant = self.confirmed()
        session.recover(grant, self.target, self.master, commit_context=context())
        original = self.target.read_bytes()
        session, grant = self.confirmed()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(grant, self.target, self.master, commit_context=context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_INPUT_INVALID')
        self.assertEqual(self.target.read_bytes(), original)
        self.assertFalse(session.spent)

    def test_post_decryption_drift_closes_spent_session_and_removes_staging(self):
        session, grant = self.confirmed()
        def changed(_):
            self.target.write_bytes(b'concurrent writer')
        with self.assertRaises(recovery.RecoveryError):
            session.recover(grant, self.target, self.master, checkpoint=changed, commit_context=context())
        self.assertEqual(self.target.read_bytes(), b'concurrent writer')
        self.assertFalse(self.staging().exists())
        self.assertTrue(session.spent)
        self.assertTrue(session.closed)
        self.assertFalse(session.key_loaded)

    def test_reader_rejects_half_container_and_rehashed_private_receipt(self):
        session, grant = self.confirmed()
        session.recover(grant, self.target, self.master, commit_context=context())
        raw = self.target.read_bytes()
        with self.assertRaises(recovery.RecoveryError):
            recovery.validate_container(raw[:-8])
        value = json.loads(raw)
        value['resultPayload']['records'] = _records()
        value['stableDigest'] = recovery._digest(value['resultPayload'])
        value.pop('containerSha256')
        value['containerSha256'] = recovery._digest(value)
        with self.assertRaises(recovery.RecoveryError) as caught:
            recovery.validate_container(recovery._canonical(value))
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_INPUT_INVALID')

    def test_confirmation_is_spent_before_key_loader_runs(self):
        session, grant = self.confirmed()
        produced = bytearray(self.master)
        def load():
            self.assertTrue(session.spent)
            self.assertFalse(session.key_loaded)
            return produced
        session.recover_with_key_loader(grant, self.target, load, commit_context=context())
        self.assertEqual(produced, bytearray(len(produced)))
        self.assertTrue(session.closed)

    def test_cancelled_key_collection_closes_and_cannot_reuse_confirmation(self):
        session, grant = self.confirmed()
        def cancelled():
            self.assertTrue(session.spent)
            raise InterruptedError()
        with self.assertRaises(InterruptedError):
            session.recover_with_key_loader(grant, self.target, cancelled, commit_context=context())
        self.assertTrue(session.spent)
        self.assertTrue(session.closed)
        self.assertFalse(self.target.exists())
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(grant, self.target, self.master, commit_context=context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_GRANT_SPENT')


if __name__ == '__main__':
    unittest.main()

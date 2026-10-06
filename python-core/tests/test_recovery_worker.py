"""Real recovery algorithms behind the worker's closed live-session controls.

Native identity/ACL checks are measured separately on Windows; this unit pins
the algorithm/transport boundary while using real temporary disk products.
"""
import base64
import hashlib
import json
import os
import sys
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from desensitizer_core import sidecar_worker as worker
from desensitizer_core.sensitive import recovery, vault, passphrase, checked_io


class WorkerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.directory = self.root / recovery.RECOVERY_SECTION
        self.directory.mkdir()
        with checked_io.pinned_directory(str(self.directory)) as directory_identity:
            self.directory_identity = directory_identity
        self.case = str(uuid.uuid4())
        self.secret = bytearray(b'synthetic-recovery-unit-passphrase')
        self.salt = bytes(range(16))
        self.record = passphrase.salt_record(self.salt, params={'n': 16, 'r': 1, 'p': 1})
        master = passphrase.derive_master(self.secret, self.salt, 'scrypt', self.record['params'])
        self.records = [{'token': '【姓名1】', 'categoryId': 'name', 'values': ['合成恢复甲']}]
        self.envelope = vault.CaseVault(self.case, master, bytes(range(16, 32))).seal(self.records)
        self.identity = dict(protocolVersion=1, requestId=str(uuid.uuid4()), jobId=str(uuid.uuid4()), caseId=self.case)
        self.params = {'envelopeBase64': base64.b64encode(recovery._canonical(self.envelope)).decode(),
                       'saltRecordBase64': base64.b64encode(passphrase.salt_file_bytes(self.record)).decode(),
                       'caseRootIdentity': '00000001:0000000000000001',
                       'recoveryDirectoryIdentity': self.directory_identity, 'inputDigest': 'a' * 64}
        self.request = dict(self.identity, type='request', method='sensitive.recovery-session',
                            timeoutMs=60_000, params=self.params)

    def run_flow(self, wrong=False, bad_commit=False):
        owner = self
        engine = recovery.open_session(self.case, self.envelope)
        states = []
        class Control:
            def check(self):
                pass
            def take_secret(self):
                owner.assertTrue(engine.spent)
                return bytearray(b'wrong-passphrase' if wrong else owner.secret)
            def emit(self, kind, **value):
                owner.assertEqual(kind, 'recovery.state')
                states.append(value)
                if value['stage'] == 'secret-required':
                    owner.assertTrue(engine.spent)
                    owner.assertFalse(engine.key_loaded)
            def next_recovery_command(self, stage):
                if stage == 'confirm':
                    return {'warningSha256': engine.warning_sha256,
                            'warningText': '\n'.join(engine.challenge['warning']['lines'][fact]
                                                    for fact in recovery.WARNING_FACTS), 'actor': 'lawyer-001'}
                if stage == 'run':
                    return {'grantId': engine._grant['grantId'], 'commitContext': {
                        'operationId': str(uuid.uuid4()), 'requestDigest': 'b' * 64,
                        'inputDigest': owner.params['inputDigest'], 'preStateDigest': None}}
                return {'containerSha256': 'f' * 64 if bad_commit else states[-1]['data']['containerSha256']}
        def native_open(path, _identity, directory=False):
            self.assertTrue(directory)
            self.assertIn(path, (self.root, self.directory))
            return os.open(os.devnull, os.O_RDONLY)
        with patch.object(worker, '_open_verified', side_effect=native_open), \
             patch.object(recovery, 'open_session', return_value=engine):
            result = worker.case_recovery_session(self.request, self.root, Control())
        return result, states, engine

    def test_request_and_commands_are_closed_and_cannot_name_output_or_key(self):
        self.assertEqual(worker._validate(self.request), self.request)
        command = dict(self.identity, type='recovery.command', stage='commit',
                       data={'containerSha256': 'c' * 64})
        self.assertEqual(worker._validate(command), command)
        for extra in ({'key': 'secret'}, {'target': 'C:\\outside'}, {'records': []}):
            with self.assertRaises(worker.ProtocolError):
                worker._validate(dict(command, data=dict(command['data'], **extra)))

    def test_live_flow_spends_before_secret_and_acknowledges_atomic_container(self):
        self.assertTrue(callable(getattr(worker, 'case_recovery_session', None)))
        result, states, engine = self.run_flow()
        self.assertEqual([row['stage'] for row in states], ['warning', 'confirmed', 'secret-required', 'staged'])
        raw = (self.directory / recovery.RECOVERED_NAME).read_bytes()
        container = recovery.validate_container(raw)
        self.assertEqual(container['payload']['records'], self.records)
        self.assertEqual(states[-1]['data']['artifactSha256'], hashlib.sha256(raw).hexdigest())
        self.assertEqual(result['receipt']['containerSha256'], container['containerSha256'])
        for secret in self.records[0]['values']:
            self.assertNotIn(secret, json.dumps(states, ensure_ascii=False))
            self.assertNotIn(secret, json.dumps(result, ensure_ascii=False))
            self.assertNotIn(secret, (self.directory / 'audit-log.jsonl').read_text(encoding='utf-8'))
        self.assertTrue(engine.closed)
        self.assertTrue(engine.spent)
        self.assertFalse(engine.key_loaded)

    def test_wrong_secret_closes_without_product_or_staging(self):
        with self.assertRaises(worker.EngineError) as caught:
            self.run_flow(wrong=True)
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_DECRYPT_FAILED')
        self.assertFalse((self.directory / recovery.RECOVERED_NAME).exists())
        self.assertFalse((self.directory / ('.' + recovery.RECOVERED_NAME + recovery.STAGING_SUFFIX)).exists())

    def test_commit_ack_must_bind_the_staged_container(self):
        with self.assertRaises(worker.EngineError) as caught:
            self.run_flow(bad_commit=True)
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_INPUT_INVALID')
        self.assertFalse((self.directory / recovery.RECOVERED_NAME).exists())
        self.assertFalse((self.directory / ('.' + recovery.RECOVERED_NAME + recovery.STAGING_SUFFIX)).exists())


if __name__ == '__main__':
    unittest.main()

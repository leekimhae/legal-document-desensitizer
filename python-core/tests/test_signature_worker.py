"""Closed pure worker inputs: raw manifest binding and ledger preparation."""
import base64
import hashlib
import sys
import unittest
import uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).absolute().parent))
from test_sensitive_signature import _Base, SIGNED_AT, signature
from desensitizer_core import sidecar_worker as worker


class SignatureWorkerTests(_Base):
    def request(self):
        directory, manifest, report = self.fixture()
        raw = (directory / signature.MANIFEST_NAME).read_bytes()
        return {'method': 'sensitive.signature', 'params': {
            'manifestBase64': base64.b64encode(raw).decode('ascii'),
            'manifestSha256': hashlib.sha256(raw).hexdigest(), 'report': report,
            'materialReadings': manifest['entries'], 'reviewer': 'lawyer-001',
            'signedAt': SIGNED_AT, 'correlationId': 'run-7', 'ledgerBase64': None}}

    def call(self, request):
        self.assertTrue(callable(getattr(worker, 'case_signature', None)),
                        'worker must dispatch the pure signing job')
        return worker.case_signature(request)

    def test_worker_prepares_one_record_and_line(self):
        request = self.request()
        result = self.call(request)
        self.assertEqual(result['receipt']['record']['manifestDigest'],
                         request['params']['manifestSha256'])
        self.assertEqual(result['receipt']['line'].count('\n'), 1)
        self.assertFalse(result['productionReady'])

    def test_request_parser_routes_only_closed_pure_signature_params(self):
        request = {**self.request(), 'protocolVersion': 1, 'type': 'request',
                   'requestId': str(uuid.uuid4()), 'jobId': str(uuid.uuid4()),
                   'caseId': str(uuid.uuid4()), 'timeoutMs': 60000}
        self.assertEqual(worker._validate(request), request)
        request['params']['target'] = 'C:\\outside'
        with self.assertRaises(worker.ProtocolError):
            worker._validate(request)

    def test_manifest_wire_digest_and_unknown_keys_are_rejected(self):
        for extra in ({'manifestSha256': '0' * 64}, {'target': 'C:\\outside'},
                      {'manifestBase64': 'invalid!'}):
            request = self.request()
            request['params'].update(extra)
            with self.subTest(extra=extra), self.assertRaises(worker.EngineError):
                self.call(request)

    def test_second_signature_is_named_refusal(self):
        request = self.request()
        first = self.call(request)
        request['params']['ledgerBase64'] = base64.b64encode(
            first['receipt']['line'].encode('utf-8')).decode('ascii')
        with self.assertRaises(worker.EngineError) as caught:
            self.call(request)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_ALREADY_SIGNED')


if __name__ == '__main__':
    unittest.main()

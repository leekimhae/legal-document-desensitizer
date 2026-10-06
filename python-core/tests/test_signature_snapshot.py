"""Main-owned I/O facts enter the signature engine without engine filesystem access."""
import hashlib
import json
import unittest
import sys
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).absolute().parent))
from test_sensitive_signature import _Base, RELEASE, SIGNED_AT, _canonical, signature


class SnapshotTests(_Base):
    def snapshot(self):
        directory, manifest, report = self.fixture()
        raw = (directory / signature.MANIFEST_NAME).read_bytes()
        readings = []
        for entry in manifest['entries']:
            data = (directory / entry['path']).read_bytes()
            readings.append({'path': entry['path'], 'byteSize': len(data),
                             'digest': hashlib.sha256(data).hexdigest()})
        return directory, manifest, raw, report, readings

    def produce(self, raw, report, readings, reviewer='lawyer-001'):
        self.assertTrue(callable(getattr(signature, 'record_from_snapshot', None)),
                        'signature must offer a pure snapshot constructor')
        with patch('builtins.open', side_effect=AssertionError('engine must not open files')):
            return signature.record_from_snapshot(raw, report, readings, reviewer,
                                                  SIGNED_AT, 'run-7')

    def test_pure_record_matches_legacy_validated_disk_snapshot(self):
        directory, manifest, raw, report, readings = self.snapshot()
        expected, receipt = signature.record(manifest, report, directory, 'lawyer-001',
                                              SIGNED_AT, 'run-7')
        actual, screened = self.produce(raw, report, readings)
        self.assertEqual(actual, expected)
        self.assertEqual(screened.as_receipt(), receipt.as_receipt())

    def test_actual_publisher_index_name_is_signable_but_other_unicode_paths_are_not(self):
        directory, manifest, report = self.fixture(files=[('案件材料索引.md', '合成索引')])
        raw = (directory / signature.MANIFEST_NAME).read_bytes()
        document, _ = self.produce(raw, report, manifest['entries'])
        self.assertEqual(document['materialCount'], 1)
        directory, manifest, report = self.fixture(files=[('原始姓名.md', '合成')], name='invalid')
        with self.assertRaises(signature.SignatureError):
            self.produce((directory / signature.MANIFEST_NAME).read_bytes(), report, manifest['entries'])

    def test_material_readings_cannot_repeat_omit_or_change_a_material(self):
        _, _, raw, report, readings = self.snapshot()
        for changed in (readings[:-1], readings + readings[:1],
                        [{**readings[0], 'digest': '0' * 64}] + readings[1:],
                        [{**readings[0], 'byteSize': True}] + readings[1:],
                        [{**readings[0], 'body': 'sensitive'}] + readings[1:]):
            with self.subTest(changed=changed), self.assertRaises(signature.SignatureError) as caught:
                self.produce(raw, report, changed)
            self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_MATERIAL_MISMATCH')

    def test_duplicate_manifest_json_key_is_rejected(self):
        _, _, raw, report, readings = self.snapshot()
        raw = b'{"schemaVersion":1,' + raw[1:]
        with self.assertRaises(signature.SignatureError) as caught:
            self.produce(raw, report, readings)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_MANIFEST_INVALID')

    def test_report_and_reviewer_refusals_survive_pure_path(self):
        _, _, raw, report, readings = self.snapshot()
        for supplied, reviewer, code in (
            (None, 'lawyer-001', 'SENSITIVE_SIGN_REPORT_ABSENT'),
            ({**report, 'reportDigest': '0' * 64}, 'lawyer-001', 'SENSITIVE_SIGN_REPORT_DRIFT'),
            (report, '张三', 'SENSITIVE_SIGN_REVIEWER_INVALID')):
            with self.subTest(code=code), self.assertRaises(signature.SignatureError) as caught:
                self.produce(raw, supplied, readings, reviewer)
            self.assertEqual(caught.exception.code, code)

    def test_self_consistent_blocked_report_is_refused_in_pure_path(self):
        directory, manifest, report = self.fixture(converged=False)
        with self.assertRaises(signature.SignatureError) as caught:
            self.produce((directory / signature.MANIFEST_NAME).read_bytes(), report, manifest['entries'])
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_REPORT_BLOCKED')

    def prepare(self, records, ledger):
        self.assertTrue(callable(getattr(signature, 'prepare_append', None)),
                        'signature must offer pure append preparation')
        with patch('builtins.open', side_effect=AssertionError('engine must not open files')):
            return signature.prepare_append(records, ledger)

    def test_prepare_returns_one_validated_line_without_io(self):
        document = self.document()
        result = self.prepare([document], None)
        self.assertEqual(json.loads(result['line']), document)
        self.assertTrue(result['line'].endswith('\n'))
        self.assertEqual(result['line'].count('\n'), 1)
        self.assertEqual(result['count'], 1)

    def test_prepare_refuses_duplicate_release_and_mutable_record_tampering(self):
        document = self.document()
        ledger = _canonical(document) + b'\n'
        with self.assertRaises(signature.SignatureError) as caught:
            self.prepare([document], ledger)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_ALREADY_SIGNED')
        changed = {**document, 'reportRefusedCount': 1}
        changed['recordDigest'] = signature.digest({k: v for k, v in changed.items()
                                                    if k != 'recordDigest'})
        with self.assertRaises(signature.SignatureError):
            self.prepare([changed], None)

    def test_prepare_refuses_malformed_incomplete_or_unknown_ledger(self):
        document = self.document()
        for ledger in (b'{', b'{}\n', _canonical(document),
                       _canonical({**document, 'body': 'secret'}) + b'\n',
                       _canonical(document) + b'\n' + _canonical(document) + b'\n'):
            with self.subTest(ledger=ledger), self.assertRaises(signature.SignatureError) as caught:
                self.prepare([document], ledger)
            expected = ('SENSITIVE_SIGN_LEDGER_TRUNCATED' if ledger and not ledger.endswith(b'\n')
                        else 'SENSITIVE_SIGN_LEDGER_INVALID')
            self.assertEqual(caught.exception.code, expected)


if __name__ == '__main__':
    unittest.main()

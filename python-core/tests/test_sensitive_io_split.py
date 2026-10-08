"""The signature engine prepares bytes; it cannot open a caller's path."""
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).absolute().parent))
from test_sensitive_signature import _Base, SIGNED_AT, signature

class PureSignatureTests(_Base):
    def document(self):
        directory, manifest, report = self.fixture()
        return signature.record(manifest, report, directory, 'lawyer-001', SIGNED_AT, 'wb05')[0]

    def test_seal_is_pure_preparation_without_filesystem_access(self):
        record = self.document()
        with patch('builtins.open', side_effect=AssertionError('no engine I/O')), \
             patch.object(signature.os, 'lstat', side_effect=AssertionError('no path checks')):
            result = signature.seal([record], None)
        self.assertEqual(result['count'], 1)
        self.assertEqual(json.loads(result['line']), record)

    def test_old_path_api_refuses_before_touching_external_files(self):
        record = self.document()
        external = self.scratch / 'outside.jsonl'
        external.write_bytes(b'preserve')
        with patch('builtins.open', side_effect=AssertionError('no engine I/O')):
            with self.assertRaises(signature.SignatureError) as caught:
                signature.seal([record], external)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_TARGET_FORBIDDEN')
        self.assertEqual(external.read_bytes(), b'preserve')

    def test_missing_final_newline_is_truncated_not_generic_invalid(self):
        record = self.document()
        for content in (json.dumps(record).encode(), b'{"torn":'):
            with self.subTest(content=content), self.assertRaises(signature.SignatureError) as caught:
                signature.prepare_append([record], content)
            self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_LEDGER_TRUNCATED')
        with self.assertRaises(signature.SignatureError) as caught:
            signature.prepare_append([record], b'{bad}\n')
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_LEDGER_INVALID')


if __name__ == '__main__':
    unittest.main()

import json
import sys
import unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from desensitizer_core.sensitive import audit

class ReaderTests(unittest.TestCase):
    def record(self):
        return audit.entry('case-test', 'lawyer-001', 'mapping-recovered', 'succeeded',
                           '2026-10-04T01:00:00.123456Z', 'request-001', record_count=1)[0]
    def raw(self, item):
        return audit._canonical(item) + b'\n'
    def test_empty_and_bounded_tail_preserve_existing_entry_shape(self):
        self.assertTrue(callable(getattr(audit, 'validate_product_entries', None)))
        self.assertEqual(audit.validate_product_entries(b'', 'case-test', 1), {'entries': [], 'total': 0, 'truncated': False})
        row = self.record()
        result = audit.validate_product_entries(self.raw(row) * 3, 'case-test', 2)
        self.assertEqual(result, {'entries': [row, row], 'total': 3, 'truncated': True})
        self.assertEqual(len(result['entries'][0]), 13)
    def test_unknown_fields_missing_fields_and_duplicate_keys_refuse(self):
        row = self.record()
        for raw in [self.raw(dict(row, documentText='sensitive body')),
                    self.raw({key: value for key, value in row.items() if key != 'outcome'}),
                    self.raw(row).replace(b'{', b'{"actor":"duplicate",', 1)]:
            with self.assertRaises(audit.AuditError): audit.validate_product_entries(raw, 'case-test', 2)
    def test_truncated_tail_digest_drift_wrong_case_and_non_utf8_refuse(self):
        row = self.record()
        for raw in [self.raw(row)[:-1], self.raw(dict(row, entryDigest='a' * 32)),
                    self.raw(dict(row, caseId='other-case')), b'\xff\n']:
            with self.assertRaises(audit.AuditError): audit.validate_product_entries(raw, 'case-test', 2)
    def test_sensitive_handle_and_absolute_path_refuse_even_after_rehash(self):
        for actor in ['13812345678', 'C:\\private\\document.txt', '恢复明文姓名甲']:
            row = dict(self.record(), actor=actor)
            row['entryDigest'] = audit.digest({key: value for key, value in row.items() if key != 'entryDigest'})
            with self.assertRaises(audit.AuditError): audit.validate_product_entries(self.raw(row), 'case-test', 2)
    def test_existing_redaction_marker_is_safe_and_does_not_become_free_prose(self):
        row = audit.entry('case-test', 'lawyer-13812345678', 'mapping-recovered', 'succeeded',
                          '2026-10-04T01:00:00Z', '13812345678', object_id='object:case')[0]
        self.assertEqual(audit.validate_product_entries(self.raw(row), 'case-test', 2)['entries'], [row])
    def test_invalid_closed_values_and_budgets_refuse(self):
        for changes in [{'recordCount': True}, {'action': 'document-body'}, {'redactionLabels': ['unknown']}, {'actor': '\n'}]:
            row = dict(self.record(), **changes)
            row['entryDigest'] = audit.digest({key: value for key, value in row.items() if key != 'entryDigest'})
            with self.assertRaises(audit.AuditError): audit.validate_product_entries(self.raw(row), 'case-test', 2)
        for raw, limit in [(b'x' * 1048577, 1), (b'', 0), (b'', 101), (b'', True)]:
            with self.assertRaises(audit.AuditError): audit.validate_product_entries(raw, 'case-test', limit)

if __name__ == '__main__': unittest.main()

"""Old findings and approvals must never authorize changed material."""
from copy import deepcopy
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from desensitizer_core import sensitive
from desensitizer_core.sensitive import decisions, preview, review

POLICY = {'policyVersion': sensitive.POLICY_VERSION, 'enabled': list(sensitive.IMPLEMENTED_IDS)}
SALT = 'synthetic-case-salt-0001'


def approve(listing):
    journal = decisions.new_journal(listing['resolutionVersion'], SALT)
    for row in listing['rows']:
        journal = decisions.decide(journal, listing, SALT, row['rowId'],
                                   'confirm', 'lawyer', '2026-09-16T12:00:00Z')
    return journal


class SourceBindingTests(unittest.TestCase):
    def setUp(self):
        self.docs = [{'documentId': 'd1', 'text': '联系电话13800138000。普通材料。'},
                     {'documentId': 'd2', 'text': '普通材料。'}]
        self.receipt = sensitive.resolve(self.docs, POLICY)
        self.listing = review.findings_list(self.receipt)
        self.journal = approve(self.listing)

    def refuse(self, docs, receipt=None, listing=None):
        for name, error, run in [
            ('resolution', sensitive.ResolutionError, lambda: sensitive.redacted_case(docs, receipt or self.receipt)),
            ('preview', preview.PreviewError, lambda: preview.build_preview(docs, receipt or self.receipt)),
            ('decisions', decisions.DecisionError, lambda: decisions.apply_decisions(docs, listing or self.listing, self.journal, SALT)),
        ]:
            with self.subTest(consumer=name), self.assertRaises(error):
                run()

    def test_unchanged_snapshot_and_fresh_review_can_publish(self):
        self.assertTrue(preview.build_preview(self.docs, self.receipt)['publishable'])
        self.assertEqual(decisions.apply_decisions(self.docs, self.listing, self.journal, SALT)['state'], 'ready')
        changed = deepcopy(self.docs)
        changed[1]['text'] += '电话13900139000。'
        receipt = sensitive.resolve(changed, POLICY)
        listing = review.findings_list(receipt)
        result = decisions.apply_decisions(changed, listing, approve(listing), SALT)
        self.assertEqual(result['state'], 'ready')
        self.assertNotIn('13900139000', str(result['documents']))

    def test_changes_outside_findings_are_refused(self):
        for index in (0, 1):
            for text in ('电话13900139000。', '普通材料。'):
                with self.subTest(index=index, text=text):
                    changed = deepcopy(self.docs)
                    changed[index]['text'] += text
                    self.refuse(changed)
        changed = deepcopy(self.docs)
        changed[0]['text'] = changed[0]['text'].replace('普通材料', '账号甲乙')
        self.assertEqual(len(changed[0]['text']), len(self.docs[0]['text']))
        self.refuse(changed)

    def test_document_set_order_and_duplicate_receipt_are_refused(self):
        for changed in (self.docs[:1], list(reversed(self.docs)),
                        self.docs + [{'documentId': 'd3', 'text': '电话13900139000。'}]):
            self.refuse(changed)
        receipt = deepcopy(self.receipt)
        receipt['documents'][1] = deepcopy(receipt['documents'][0])
        with self.assertRaises(sensitive.ResolutionError):
            sensitive.redacted_case(self.docs, receipt)

    def test_legacy_receipts_and_lists_without_bindings_fail_closed(self):
        receipt, listing = deepcopy(self.receipt), deepcopy(self.listing)
        for document in receipt['documents']:
            document.pop('textSha256', None)
        listing.pop('documents', None)
        self.refuse(self.docs, receipt, listing)

    def test_old_approvals_cannot_be_replayed_on_new_snapshot(self):
        changed = deepcopy(self.docs)
        changed[1]['text'] += '新材料。'
        listing = review.findings_list(sensitive.resolve(changed, POLICY))
        # Identical finding text and row identifiers are insufficient.
        self.assertEqual(listing['rows'], self.listing['rows'])
        with self.assertRaises(decisions.DecisionError):
            decisions.replay(self.journal, listing, SALT)

    def test_zero_findings_still_bind_all_material(self):
        docs = [{'documentId': 'empty', 'text': ''}]
        receipt = sensitive.resolve(docs, POLICY)
        listing = review.findings_list(receipt)
        journal = approve(listing)
        self.assertTrue(preview.build_preview(docs, receipt)['publishable'])
        changed = [{'documentId': 'empty', 'text': '电话13900139000。'}]
        with self.assertRaises(sensitive.ResolutionError):
            sensitive.redacted_case(changed, receipt)
        with self.assertRaises(preview.PreviewError):
            preview.build_preview(changed, receipt)
        with self.assertRaises(decisions.DecisionError):
            decisions.apply_decisions(changed, listing, journal, SALT)


if __name__ == '__main__':
    unittest.main()

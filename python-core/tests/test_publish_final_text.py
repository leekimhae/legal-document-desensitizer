"""WB-04a: one original-coordinate text projection for the release source."""
import copy
import sys
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path[:0] = [str(REPO / 'python-core'), str(Path(__file__).parent)]

from desensitizer_core.publish import safe_markdown  # noqa: E402
from desensitizer_core.publish.final_text import derive_final_text  # noqa: E402
from desensitizer_core.sensitive import manual, review  # noqa: E402
from test_final_regions import ACTOR, AT, SALT, IDENTITY, case  # noqa: E402

RELEASE_ID = 'a02f3515-77bb-4f28-96d5-b33c4ad73911'
DOCUMENT_UUID = '57fd9f61-050c-4ff3-b1ef-c9c3b03b0c89'


def with_rule(materials, receipt, needle):
    listing = review.findings_list(receipt)
    documents = [{'documentId': item['documentId'], 'text': item['text']}
                 for item in materials]
    text = documents[0]['text']
    start = text.index(needle)
    added = manual.add_rule(
        manual.new_journal(listing['reviewVersion'], SALT), documents, listing,
        {'documentId': documents[0]['documentId'], 'start': start,
         'end': start + len(needle), 'categoryId': 'name',
         'scope': manual.SCOPE_THIS, 'token': None}, ACTOR, AT, SALT)
    return manual.compose(documents, listing, added['journal'], SALT)


def empty_draft(materials, receipt):
    listing = review.findings_list(receipt)
    documents = [{'documentId': item['documentId'], 'text': item['text']}
                 for item in materials]
    return manual.compose(documents, listing,
                          manual.new_journal(listing['reviewVersion'], SALT), SALT)


class FinalReleaseText(unittest.TestCase):
    def test_manual_keep_and_restore_use_bound_coordinates_in_the_export(self):
        materials, receipt, decision, _ = case()
        documents = [{'documentId': 'm1', 'text': materials[0]['text']}]
        listing = review.findings_list(receipt)
        start = documents[0]['text'].index('到庭')
        added = manual.add_rule(manual.new_journal(listing['reviewVersion'], SALT), documents, listing,
            {'documentId': 'm1', 'start': start, 'end': start + 2, 'scope': 'every-unmarked',
             'categoryId': 'name', 'token': '【到场人2】'}, ACTOR, AT, SALT)
        kept = manual.revoke_rule(added['journal'], documents, listing, 'rule-000001', ACTOR, AT, SALT, mode='keep')
        draft = manual.compose(documents, listing, kept, SALT)
        self.assertIn('到庭', derive_final_text(materials, receipt, decision, draft)[0]['markdown'])
        stale = copy.deepcopy(draft)
        stale['keptHits'][0]['start'] += 1
        with self.assertRaises(safe_markdown.PublishError):
            derive_final_text(materials, receipt, decision, stale)
        restored = manual.revoke_rule(kept, documents, listing, 'rule-000001', ACTOR, AT, SALT, mode='restore')
        markdown = derive_final_text(materials, receipt, decision,
                                     manual.compose(documents, listing, restored, SALT))[0]['markdown']
        self.assertIn('【到场人2】', markdown)
        self.assertNotIn('到庭', markdown)

    def test_decision_and_manual_tokens_are_both_applied_from_original_offsets(self):
        materials, receipt, decision, _ = case()
        manual_draft = with_rule(materials, receipt, '到庭')
        result = derive_final_text(materials, receipt, decision, manual_draft)
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]['documentId'], 'm1')
        markdown = result[0]['markdown']
        self.assertIn('李四', markdown)  # this finding was explicitly kept
        self.assertNotIn(IDENTITY, markdown)
        self.assertNotIn('到庭', markdown)
        self.assertIn(decision['entries'][-1]['token'], markdown)
        self.assertIn(manual_draft['rules'][0]['token'], markdown)
        report = safe_markdown.sanitize([
            {'documentId': 'm1',
             'path': f'versions/{RELEASE_ID}/documents/{DOCUMENT_UUID}.md',
             'markdown': markdown}], RELEASE_ID)
        self.assertTrue(report['documents'][0]['converged'])

    def test_all_kept_values_remain_unchanged_without_manual_rule(self):
        materials, receipt, decision, _ = case(all_keep=True)
        manual_draft = empty_draft(materials, receipt)
        result = derive_final_text(materials, receipt, decision, manual_draft)
        self.assertEqual(result, [{'documentId': 'm1',
                                   'markdown': materials[0]['text']}])

    def test_lawyer_edited_token_wins_over_engine_suggestion(self):
        materials, receipt, decision, _ = case(edit_identity=True)
        result = derive_final_text(materials, receipt, decision,
                                   empty_draft(materials, receipt))
        self.assertIn('【身份证3】', result[0]['markdown'])
        self.assertNotIn(IDENTITY, result[0]['markdown'])

    def test_manual_rule_overlapping_even_a_kept_row_is_refused(self):
        materials, receipt, decision, _ = case()
        manual_draft = with_rule(materials, receipt, '李四')
        with self.assertRaises(safe_markdown.PublishError) as caught:
            derive_final_text(materials, receipt, decision, manual_draft)
        self.assertEqual(caught.exception.code, 'SENSITIVE_PUBLISH_REMOVALS_OVERLAP')
        self.assertNotIn('李四', str(caught.exception))

    def test_changed_ocr_source_is_refused_without_echoing_it(self):
        materials, receipt, decision, _ = case()
        manual_draft = empty_draft(materials, receipt)
        altered = copy.deepcopy(materials)
        altered[0]['text'] += '秘密'
        with self.assertRaises(safe_markdown.PublishError) as caught:
            derive_final_text(altered, receipt, decision, manual_draft)
        self.assertEqual(caught.exception.code, 'SENSITIVE_RELEASE_PLAN_STALE')
        self.assertNotIn('秘密', str(caught.exception))

    def test_undecided_row_and_unresolved_receipt_have_no_output(self):
        materials, receipt, decision, _ = case()
        manual_draft = empty_draft(materials, receipt)
        pending = copy.deepcopy(decision)
        pending['entries'][-1]['state'] = 'undecided'
        pending['entries'][-1]['token'] = None
        with self.assertRaises(safe_markdown.PublishError) as caught:
            derive_final_text(materials, receipt, pending, manual_draft)
        self.assertEqual(caught.exception.code, 'SENSITIVE_PUBLISH_INPUT_INVALID')
        unresolved = copy.deepcopy(receipt)
        unresolved['resolved'] = False
        with self.assertRaises(safe_markdown.PublishError) as caught:
            derive_final_text(materials, unresolved, decision, manual_draft)
        self.assertEqual(caught.exception.code, 'SENSITIVE_PUBLISH_INPUT_INVALID')

    def test_tampered_manual_hit_or_decision_token_is_refused(self):
        materials, receipt, decision, _ = case()
        manual_draft = with_rule(materials, receipt, '到庭')
        tampered = copy.deepcopy(manual_draft)
        tampered['hits'][0]['text'] = '伪造'
        with self.assertRaises(safe_markdown.PublishError) as caught:
            derive_final_text(materials, receipt, decision, tampered)
        self.assertEqual(caught.exception.code, 'SENSITIVE_RELEASE_PLAN_STALE')
        bad_decision = copy.deepcopy(decision)
        bad_decision['entries'][-1]['token'] = '身份证号 ' + IDENTITY
        with self.assertRaises(safe_markdown.PublishError) as caught:
            derive_final_text(materials, receipt, bad_decision, manual_draft)
        self.assertEqual(caught.exception.code, 'SENSITIVE_PUBLISH_INPUT_INVALID')
        self.assertNotIn(IDENTITY, str(caught.exception))

    def test_unknown_manual_document_and_invalid_unicode_fail_by_name(self):
        materials, receipt, decision, _ = case()
        manual_draft = with_rule(materials, receipt, '到庭')
        tampered = copy.deepcopy(manual_draft)
        tampered['hits'][0]['documentId'] = 'other-case'
        with self.assertRaises(safe_markdown.PublishError) as caught:
            derive_final_text(materials, receipt, decision, tampered)
        self.assertEqual(caught.exception.code, 'SENSITIVE_PUBLISH_INPUT_INVALID')
        altered = copy.deepcopy(materials)
        altered[0]['text'] = '\ud800' + altered[0]['text'][1:]
        with self.assertRaises(safe_markdown.PublishError) as caught:
            derive_final_text(altered, receipt, decision, manual_draft)
        self.assertEqual(caught.exception.code, 'SENSITIVE_RELEASE_PLAN_STALE')


if __name__ == '__main__':
    unittest.main()

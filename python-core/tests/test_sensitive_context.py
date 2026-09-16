"""The T05.2 evidence layer: context verdicts and the record they are appended to.

Two halves, tested together because they only mean anything in combination:

- `context.verdict` decides what the words *before* a candidate say about it.
  The precedence is the point, so each branch is pinned individually rather
  than only through an end-to-end scan: a scan test would still pass if
  `confirmed` and `vetoed` were swapped for a category whose candidates happen
  to be vetoed by something else.
- `_evidence` defines the tri-state record and the derived `verified` flag.  The
  asymmetry it encodes - an integrity failure downgrades, a definitional failure
  drops - is what the whole T05.2 false-positive reduction rests on, so it is
  asserted directly.

T05.3 changes both, and the changes are what the boundary cases below pin:

* the record grows from three checked keys to five, because for an open-set name
  the word list and the layering *are* the evidence;
* the foreign-label veto narrows from "every other category" to "the categories
  that can produce the same shape" (`context.SHAPE_GROUPS`).  With twelve
  categories the T05.2 rule would delete real findings - a name label in front of
  a telephone number would suppress the number;
* the label window widens from twelve characters to fourteen, because the entity
  labels (`委托诉讼代理人`, `经常居住地`) are longer than the numeric ones.

`verdict` is a pure function of `(text, start, category_id)`; it is never given
a number's own evidence.  That separation is deliberate (context must not be
able to rescue a candidate the checksum rejected) and is asserted in
`test_the_verdict_does_not_depend_on_the_numbers_own_evidence` by calling it at
a position whose number is irrelevant.
"""
import importlib
from pathlib import Path
import sys
import unittest

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
context = importlib.import_module('desensitizer_core.sensitive.context')
evidence = importlib.import_module('desensitizer_core.sensitive.rules._evidence')

ID = '110101198503050039'
CARD = '6222020200001235'


class LabelBeforeTests(unittest.TestCase):
    def test_separators_are_skipped_and_never_join_two_tokens(self):
        self.assertEqual(context.label_before('身份证号 ' + ID, 5), '身份证号')
        self.assertEqual(context.label_before('身份证号：' + ID, 5), '身份证号')
        self.assertEqual(context.label_before('身份证号:' + ID, 5), '身份证号')
        # A separator ends the label: without the comma the label would swallow
        # the preceding clause, which is exactly what a wide window must not do.
        self.assertEqual(context.label_before('材料号牌 湘A12345', 5), '材料号牌')
        self.assertEqual(context.label_before('材料，号牌 湘A12345', 6), '号牌')

    def test_only_the_nearest_fourteen_characters_are_kept(self):
        # Fourteen characters is the window; the label further left is out of it.
        # T05.3 widened it from twelve, because the entity labels are longer than
        # the numeric ones (`委托诉讼代理人`, `经常居住地`) and a window that
        # truncated them would lose the confirmation entirely.
        text = '编号' + 'A' * 20 + ' ' + ID
        self.assertEqual(context.label_before(text, len('编号' + 'A' * 20) + 1), 'A' * 14)
        self.assertEqual(context.LABEL_CHARS, 14)

    def test_no_label_before_the_start_of_the_text(self):
        self.assertEqual(context.label_before(ID, 0), '')
        self.assertEqual(context.verdict(ID, 0, 'id_card'), 'none')


class VerdictTests(unittest.TestCase):
    def test_a_label_of_the_same_category_confirms(self):
        cases = (
            ('身份证号', 'id_card'),
            ('身份号码', 'id_card'),
            ('统一社会信用代码', 'credit_code'),
            ('银行卡号', 'bank_card'),
            ('车牌号', 'plate'),
            ('联系电话', 'phone'),
            ('电子邮箱', 'email'),
        )
        for label, category_id in cases:
            self.assertEqual(context.verdict(label + ' ' + ID, len(label) + 1, category_id),
                             'confirmed', label)

    def test_a_label_of_a_same_shape_category_vetoes(self):
        # The same digits in a different field: T05.1 could only resolve this by
        # directory priority, so the text side has to say something.
        self.assertEqual(context.verdict('卡号 ' + ID, 3, 'id_card'), 'vetoed')
        self.assertEqual(context.verdict('身份证号 ' + ID, 5, 'bank_card'), 'vetoed')
        self.assertEqual(context.verdict('联系电话 ' + ID, 5, 'id_card'), 'vetoed')
        self.assertEqual(context.verdict('统一社会信用代码 ' + ID, 9, 'bank_card'), 'vetoed')
        self.assertEqual(context.verdict('卡号 ' + CARD, 3, 'account'), 'vetoed')

    def test_a_label_of_another_shape_does_not_veto(self):
        # T05.3 narrows the foreign-label veto to categories that can produce the
        # *same shape*.  Comparing against every other category, as T05.2 did,
        # was survivable with six numeric categories; with twelve it would delete
        # real findings - `原告 13800138000` would lose a telephone number to a
        # name label, and `被告人张三，13800138000` would lose one to the label
        # in front of the person.
        self.assertEqual(context.verdict('被告人 ' + ID, 4, 'id_card'), 'none')
        self.assertEqual(context.verdict('原告 13800138000', 3, 'phone'), 'none')
        self.assertEqual(context.verdict('邮箱 ' + ID, 3, 'phone'), 'none')
        self.assertEqual(context.verdict('车牌号 ' + CARD, 4, 'bank_card'), 'none')
        # The narrowing is a property of the vocabulary, not of these examples:
        # a category's foreign labels are drawn from its own shape group and from
        # nowhere else.  Asserted structurally because a per-token loop would be
        # wrong - `甲方` is a label of both `name` and `organization`, so it
        # confirms under one of them rather than vetoing.
        for group in context.SHAPE_GROUPS:
            for category_id in group:
                allowed = {token for other in group if other != category_id
                           for token in context.PII_LABELS.get(other, ())}
                self.assertEqual(set(context._FOREIGN_LABELS[category_id]), allowed, category_id)
        # `email` and `plate` are in no shape group, so nothing can veto them and
        # they can veto nothing: no digit run is ever a mistyped e-mail address.
        for category_id in ('email', 'plate'):
            self.assertNotIn(category_id, context._FOREIGN_LABELS, category_id)
            self.assertEqual(context.verdict('身份证号 ' + ID, 5, category_id), 'none', category_id)

    def test_a_record_descriptor_vetoes(self):
        for label in ('编号', '序号', '档案编号', '流水号', '页码', '版本号'):
            self.assertEqual(context.verdict(label + ' ' + ID, len(label) + 1, 'id_card'),
                             'vetoed', label)

    def test_a_neutral_or_absent_label_says_nothing(self):
        self.assertEqual(context.verdict('详见附件 ' + ID, 5, 'id_card'), 'none')
        self.assertEqual(context.verdict('答：' + ID, 2, 'id_card'), 'none')
        self.assertEqual(context.verdict(ID, 0, 'id_card'), 'none')

    def test_the_label_match_is_case_insensitive(self):
        for label in ('EMAIL', 'Email', 'email'):
            self.assertEqual(context.verdict(label + ' a@b.com', len(label) + 1, 'email'),
                             'confirmed', label)

    def test_the_verdict_does_not_depend_on_the_numbers_own_evidence(self):
        # `verdict` never sees the evidence record, so a checksum-invalid number
        # under a confirming label is still `confirmed` - the scanner decides
        # separately that a failed checksum downgrades rather than vetoes.
        self.assertEqual(context.verdict('身份证号 110101198503050030', 5, 'id_card'), 'confirmed')

    def test_an_unknown_category_never_confirms_and_never_vetoes(self):
        # A category with no label table cannot be corroborated from the text;
        # it must fall through to `none` rather than to a default `confirmed`.
        # `case_number` served as the example in T05.2, when it had no table;
        # T05.3 gave it one, so the example is an id that does not exist.
        self.assertEqual(context.verdict('任何词 ' + ID, 4, 'nope'), 'none')
        self.assertEqual(context.verdict('案号 ' + ID, 3, 'case_number'), 'confirmed')

    def test_the_label_tables_cover_every_implemented_category(self):
        # Every selectable category needs a label table, and for three different
        # reasons: for the six structured ones the label is corroboration, for
        # `name` and `account` it is the definitional field itself, and for
        # `organization`, `court`, `case_number` and `address` it records the
        # context on a finding the rule found by shape.  Bound to the catalogue
        # rather than listed, so a category added without a table fails here.
        categories = importlib.import_module('desensitizer_core.sensitive.categories')
        self.assertEqual(sorted(context.PII_LABELS), sorted(categories.IMPLEMENTED_IDS))
        self.assertEqual(context.PII_LABELS['email'], ('邮箱', '邮件', '电邮', 'email'))
        # `案号` is a category, not a descriptor: it must not appear among the
        # non-personal labels, or the two ideas would be conflated.
        self.assertNotIn('案号', context.NON_PII_LABELS)


class EvidenceRecordTests(unittest.TestCase):
    def test_the_record_carries_the_five_checked_keys_only(self):
        record = evidence.evidence()
        # T05.2 had three checked keys; T05.3 adds the two entity ones, because
        # for an open-set name the word list and the layering *are* the evidence.
        self.assertEqual(tuple(record), ('checksum', 'date', 'plan', 'lexicon', 'structure'))
        self.assertEqual(evidence.EVIDENCE_KEYS,
                         ('checksum', 'date', 'plan', 'lexicon', 'structure', 'context', 'fold'))
        # The derivation is one-directional: `context` is appended by the
        # scanner, so the rule-side record is exactly the checked keys.
        self.assertEqual(tuple(evidence.CHECKED_KEYS), tuple(record))
        for state in record.values():
            self.assertEqual(state, evidence.NOT_APPLICABLE)

    def test_verified_is_false_only_when_a_checked_property_failed(self):
        self.assertTrue(evidence.verified(evidence.evidence()))
        self.assertTrue(evidence.verified(evidence.evidence(checksum='valid')))
        self.assertTrue(evidence.verified(evidence.evidence(date='valid', plan='valid')))
        self.assertFalse(evidence.verified(evidence.evidence(checksum='failed')))
        self.assertFalse(evidence.verified(evidence.evidence(date='failed')))
        self.assertFalse(evidence.verified(evidence.evidence(plan='failed')))
        # The two T05.3 keys are checked keys as well, so a failed one has to
        # downgrade.  No shipped entity rule emits `failed` for either - a
        # definitional field that does not hold drops the candidate instead of
        # demoting it - but the derivation must not quietly stop covering them.
        self.assertFalse(evidence.verified(evidence.evidence(lexicon='failed')))
        self.assertFalse(evidence.verified(evidence.evidence(structure='failed')))
        # `context` is the scanner's key and must not affect `verified`.
        self.assertTrue(evidence.verified(dict(evidence.evidence(checksum='valid'), context='vetoed')))
        self.assertTrue(evidence.verified(dict(evidence.evidence(), context='none')))

    def test_the_states_are_exactly_the_contract_states(self):
        self.assertEqual(evidence.STATES, ('valid', 'failed', 'not-applicable'))
        self.assertEqual(evidence.CONTEXT_STATES, ('confirmed', 'none', 'vetoed'))
        self.assertEqual(evidence.UNVERIFIED_SUFFIX, '-unverified')


if __name__ == '__main__':
    unittest.main()

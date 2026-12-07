"""Unit tests for the bounded scanner: policy honouring, offsets, residue, limits.

T05.2 added two scanner-level decisions that are asserted here rather than in a
rule module, because neither belongs to one rule:

* the context verdict for the label in front of a candidate, including the
  asymmetry that a verified number is never vetoed by a nearby word;
* the `evidence`/`verified` record on every finding.

The cross-category cases matter most.  In T05.1 an 18-character run satisfied the
resident-ID shape and the credit-code shape at once and the catalogue priority
had to arbitrate; each such loss was counted in `supersededByCategory`.  In T05.2
the definitional fields and the label decide first, so the priority tie-break is
no longer reached - and the label's decision is counted in `vetoedByCategory`
instead.  Both counters exist for the same reason: a candidate that disappears
without a count is indistinguishable from one that was never found.

The policy this file scans under is the six **structured** categories, named
below as `STRUCTURED`.  They are what the scanner's own mechanics are measured
on - offsets, ordering, counters, residue, limits - and holding the policy to six
keeps those measurements readable.  The six legal entities T05.3 adds go through
the same scanner and the same Finding model; their rules are asserted in
`test_sensitive_entities.py` and their end-to-end behaviour in the corpus, so
they are not re-measured here.  A policy is a *sub*-selection in any case, which
is why the `disabled` expectations are derived from the catalogue rather than
listed: twelve categories mean eleven disabled, not five.
"""
import importlib
from pathlib import Path
import sys
import unittest

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
MODULE = REPO / 'python-core/desensitizer_core/sensitive/scan.py'

DOCUMENT = ('被告人张三，身份证号11010119850305008X，住广东省深圳市南山区科技园。'
            '手机13800138000，座机0755-88886666转3021，邮箱zhang.san@example.com。'
            '车牌粤BD12345，银行卡6222 0202 0000 1234 562，统一社会信用代码91440300MA5DA1234H。')
# The six structured categories, which is what this file's measurements cover.
STRUCTURED = ('id_card', 'credit_code', 'bank_card', 'plate', 'phone', 'email')


class ScanTests(unittest.TestCase):
    def setUp(self):
        self.assertTrue(MODULE.is_file(), 'scanner is not implemented')
        self.s = importlib.import_module('desensitizer_core.sensitive.scan')
        self.categories = importlib.import_module('desensitizer_core.sensitive.categories')
        self.evidence = importlib.import_module('desensitizer_core.sensitive.rules._evidence')

    def scan(self, text, enabled=STRUCTURED):
        # The policy version comes from the catalogue, not from a literal: a
        # version bump must not have to be repeated in every scanner test.
        return self.s.scan(text, {'policyVersion': self.categories.POLICY_VERSION,
                                  'enabled': list(enabled)})

    def test_meeting_notes_find_people_and_institutions_at_exact_offsets(self):
        cases = [
            ('⑤强化企业廉洁合规：要求跨境经营企业建立合规制度。', []),
            ('对方帮助其女儿成立公司并违规给予钢材供应资格。', []),
            ('该公司、下属公司、某建筑工程公司、为某建筑工程公司、通过跨境经营企业。', []),
            ('1. 崔丽丽职场性侵工伤认定及劳动争议案', [('name', '崔丽丽')]),
            ('2023年9月，崔丽丽赴杭州出差期间遭公司实际控制人实施性侵。', [('name', '崔丽丽')]),
            ('此后，崔丽丽被诊断为工伤。', [('name', '崔丽丽')]),
            ('被判赔偿崔丽丽137万元。', [('name', '崔丽丽')]),
            ('张伟、刘晓敏和李娜分别出庭。', [('name', '张伟'), ('name', '刘晓敏'), ('name', '李娜')]),
            ('王某向陈某某支付费用。', [('name', '王某'), ('name', '陈某某')]),
            ('随后发现王某已离开，通知陈明到庭。', [('name', '王某'), ('name', '陈明')]),
            ('联系人高明，李娜在北京向某地寄送材料。', [('name', '高明'), ('name', '李娜')]),
            ('原告赵明被诊断受伤。', [('name', '赵明')]),
            ('法律、规定、公司、期间、实施、责任、北京、天津、杭州。', []),
            ('通过金桥百信刑事业务中心联系律师。', [('organization', '金桥百信刑事业务中心')]),
            ('委托金桥律所、启明事务所及远航银行。', [
                ('organization', '金桥律所'), ('organization', '启明事务所'), ('organization', '远航银行')]),
            ('帮助新设星河建筑工程有限责任公司。', [('organization', '星河建筑工程有限责任公司')]),
            ('属于华为技术有限公司的分支。', [('organization', '华为技术有限公司')]),
            ('要求远航集团通过星河科技股份有限公司采购。', [
                ('organization', '远航集团'), ('organization', '星河科技股份有限公司')]),
            ('向某公司询价，申请人依据规定向某建筑工程公司付款。', []),
            ('支持企业发展，保护企业权益；申请成立一家有限责任公司。', []),
            ('审理工作坚持以证据为中心，改革强调以审判为中心。', []),
            ('本次讨论国际合作和企业发展。', []),
            ('项目公司付款，并授意关联公司借款。', []),
            ('虚假转让关联公司资产，结合关联公司交易记录核对。', []),
            ('蓝海规划中心及华为中心。', [('organization', '蓝海规划中心'), ('organization', '华为中心')]),
        ]
        for text, expected in cases:
            with self.subTest(text=text):
                findings = self.scan(text, ['name', 'organization'])['findings']
                self.assertEqual([(f['categoryId'], f['text']) for f in findings], expected)
                for f in findings:
                    self.assertEqual(text[f['start']:f['end']], f['text'])

    def test_only_enabled_categories_are_reported_and_the_rest_keep_their_text(self):
        receipt = self.scan(DOCUMENT, ['email'])
        self.assertEqual([f['text'] for f in receipt['findings']], ['zhang.san@example.com'])
        self.assertEqual(receipt['enabled'], ['email'])
        # Derived from the catalogue: `disabled` names every category the policy
        # left out, and how many that is depends on how many exist.
        self.assertEqual(receipt['disabled'],
                         [cid for cid in self.categories.IMPLEMENTED_IDS if cid != 'email'])
        # The scanner returns the original; nothing outside a finding is touched,
        # so a disabled category cannot be redacted by accident.
        redacted = self.s.redacted_text(DOCUMENT, receipt)
        self.assertIn('11010119850305008X', redacted)
        self.assertIn('13800138000', redacted)
        self.assertNotIn('zhang.san@example.com', redacted)
        self.assertEqual(len(redacted), len(DOCUMENT) - len('zhang.san@example.com') + len('【邮箱1】'))

    def test_every_category_can_be_selected_alone(self):
        every = {category_id: [f['text'] for f in self.scan(DOCUMENT, [category_id])['findings']]
                 for category_id in STRUCTURED}
        self.assertEqual(every['id_card'], ['11010119850305008X'])
        self.assertEqual(every['credit_code'], ['91440300MA5DA1234H'])
        # The ID-shaped run is a credit-code *shape* over the standard alphabet,
        # so only the label in front of it keeps the two categories apart.  The
        # rule is not under-reporting: asked about the run alone it claims it.
        self.assertEqual([(f['text'], f['variant']) for f in self.scan('11010119850305008X', ['credit_code'])['findings']],
                         [('11010119850305008X', 'credit-code-unverified')])
        self.assertEqual(every['bank_card'], ['6222 0202 0000 1234 562'])
        self.assertEqual(every['plate'], ['粤BD12345'])
        self.assertEqual(every['phone'], ['13800138000', '0755-88886666转3021'])
        self.assertEqual(every['email'], ['zhang.san@example.com'])
        # T05.2: the seventeen-digit prefix of the ID above is no longer a
        # bank-card candidate at all, because a bare digit run that fails Luhn is
        # dropped rather than demoted.
        self.assertEqual([f['text'] for f in self.scan('11010119850305008', ['bank_card'])['findings']], [])
        for category_id, texts in every.items():
            self.assertTrue(texts, category_id)

    def test_offsets_are_code_point_offsets_not_utf16_units(self):
        # Three astral code points precede the number: UTF-16 would say 6.
        receipt = self.scan('𝔘𝔫𝔦13800138000', ['phone'])
        finding = receipt['findings'][0]
        self.assertEqual((finding['start'], finding['end'], finding['length']), (3, 14, 11))
        self.assertEqual(finding['contextBefore'], '𝔘𝔫𝔦')

    def test_a_finding_carries_position_context_token_and_a_fixed_confidence(self):
        receipt = self.scan('被告人张三，身份证号11010119850305008X，住深圳市。', ['id_card'])
        finding = receipt['findings'][0]
        self.assertEqual(set(finding), {'categoryId', 'ruleId', 'variant', 'start', 'end', 'length', 'text',
                                        'contextBefore', 'contextAfter', 'suggestedToken', 'confidencePermille',
                                        'evidence', 'verified'})
        self.assertEqual(finding['ruleId'], 'id_card:id18')
        self.assertEqual(finding['confidencePermille'], 970)
        self.assertEqual(finding['suggestedToken'], '【身份证1】')
        self.assertTrue(finding['contextBefore'].endswith('身份证号'))
        self.assertTrue(finding['contextAfter'].startswith('，住深圳市。'))
        self.assertEqual(receipt['textLength'], len('被告人张三，身份证号11010119850305008X，住深圳市。'))

    def test_the_label_decides_a_run_that_two_categories_would_claim(self):
        # Seventeen digits plus `X` satisfies the resident-ID shape and the credit
        # code shape at once.  The label in front of it is a label of the ID
        # category, so the ID keeps the run and the credit-code candidate is
        # vetoed - and counted, rather than dropped in silence.
        receipt = self.scan('身份证号110101198503050039')
        self.assertEqual([(f['categoryId'], f['text'], f['variant']) for f in receipt['findings']],
                         [('id_card', '110101198503050039', 'id18')])
        self.assertEqual(receipt['stats']['vetoedByCategory'], {'credit_code': 1})
        self.assertEqual(receipt['stats']['vetoedCount'], 1)
        # Nothing was resolved by catalogue priority in this pass: the losing
        # claim was removed by context before ordering ever saw it.
        self.assertEqual(receipt['stats']['supersededCount'], 0)

    def test_a_verified_number_is_never_vetoed_by_a_nearby_word(self):
        # `编号` describes a record, not a person, so it removes the unverified
        # credit-code candidate - but the ID verified itself, and a check
        # character outranks a word.  The verdict is recorded as `none`, not as
        # `confirmed`: the word said nothing about the number's own evidence.
        receipt = self.scan('编号 110101198503050039')
        finding = receipt['findings'][0]
        self.assertEqual((finding['categoryId'], finding['verified'], finding['evidence']['context']),
                         ('id_card', True, 'none'))
        self.assertEqual(receipt['stats']['vetoedByCategory'], {'credit_code': 1})
        # With no verified candidate left, the same label does suppress.  This is
        # the veto path, and it is the reason the corpus pins a vetoed example.
        empty = self.scan('档案编号 110101198503050030')
        self.assertEqual(empty['findings'], [])
        self.assertEqual(empty['stats']['vetoedByCategory'], {'id_card': 1, 'credit_code': 1})

    def test_the_evidence_record_is_reported_and_verified_is_derived(self):
        receipt = self.scan('身份证号 110101198503050040')
        finding = receipt['findings'][0]
        self.assertEqual(finding['variant'], 'id18-unverified')
        self.assertEqual(finding['confidencePermille'], 380)
        # All seven keys, always, whatever the category: a structured number leaves
        # the two entity keys `not-applicable` rather than omitting them, which is
        # what lets one Finding model carry both halves of the engine.  `fold`
        # (T05.6) is reported on un-folded text as `none`, which is a claim about
        # the document rather than a checked property.
        self.assertEqual(tuple(finding['evidence']), tuple(self.evidence.EVIDENCE_KEYS))
        self.assertEqual(finding['evidence'],
                         {'checksum': 'failed', 'date': 'valid', 'plan': 'not-applicable',
                          'lexicon': 'not-applicable', 'structure': 'not-applicable',
                          'context': 'confirmed', 'fold': 'none'})
        self.assertFalse(finding['verified'])
        # `verified` is derived from the record, never stored beside it, so an
        # `-unverified` variant must always be an unverified finding and vice
        # versa.  Checked here on real output rather than on a hand-built value,
        # against the shared key list rather than a copy of it.
        for scan_text in (DOCUMENT, '身份证号 110101198503050040', '手机 13800138000'):
            for item in self.scan(scan_text)['findings']:
                self.assertEqual(tuple(item['evidence']), tuple(self.evidence.EVIDENCE_KEYS))
                self.assertEqual(item['verified'],
                                 all(item['evidence'][key] != 'failed'
                                     for key in self.evidence.CHECKED_KEYS))
                self.assertEqual(item['variant'].endswith('-unverified'), not item['verified'])
        self.assertEqual(receipt['stats']['verifiedCount'], 0)
        self.assertEqual(receipt['stats']['unverifiedCount'], 1)

    def test_a_verified_document_reports_every_finding_as_verified(self):
        receipt = self.scan(DOCUMENT)
        self.assertEqual([f['text'] for f in receipt['findings']],
                         ['11010119850305008X', '13800138000', '0755-88886666转3021', 'zhang.san@example.com',
                          '粤BD12345', '6222 0202 0000 1234 562', '91440300MA5DA1234H'])
        self.assertEqual(receipt['stats']['verifiedCount'], 7)
        self.assertEqual(receipt['stats']['unverifiedCount'], 0)
        self.assertTrue(all(f['verified'] for f in receipt['findings']))

    def test_context_is_flattened_so_one_finding_stays_one_line(self):
        receipt = self.scan('电话号码\n13800138000\t分机', ['phone'])
        finding = receipt['findings'][0]
        self.assertEqual(finding['contextBefore'], '电话号码 ')
        self.assertEqual(finding['contextAfter'], ' 分机')

    def test_suggested_tokens_are_numbered_per_category_and_leave_no_residue(self):
        receipt = self.scan(DOCUMENT)
        # Findings are reported in document order, and each category numbers its
        # own tokens from one, so the receipt reads in the order a reviewer does.
        tokens = [f['suggestedToken'] for f in receipt['findings']]
        self.assertEqual(tokens, ['【身份证1】', '【电话1】', '【电话2】', '【邮箱1】', '【车牌1】',
                                  '【银行卡1】', '【信用代码1】'])
        counts = [f['categoryId'] for f in receipt['findings']]
        self.assertEqual(counts.count('phone'), 2)
        self.assertEqual([f['suggestedToken'] for f in receipt['findings'] if f['categoryId'] == 'phone'],
                         ['【电话1】', '【电话2】'])
        redacted = self.s.redacted_text(DOCUMENT, receipt)
        for finding in receipt['findings']:
            self.assertNotIn(finding['text'], redacted)
        # Re-scanning the redacted text is the residue measurement: a bracketed
        # token cannot be spliced with its neighbours into a new match.
        self.assertEqual(self.scan(redacted)['stats']['findingCount'], 0)
        self.assertEqual(len(receipt['findings']), len({f['start'] for f in receipt['findings']}))

    def test_one_code_point_belongs_to_at_most_one_finding(self):
        receipt = self.scan(DOCUMENT)
        spans = [(f['start'], f['end']) for f in receipt['findings']]
        for (start, end), (next_start, _) in zip(spans, spans[1:]):
            self.assertLess(end, next_start)
        self.assertEqual([f['start'] for f in receipt['findings']], sorted(f['start'] for f in receipt['findings']))

    def test_the_receipt_is_deterministic_for_the_same_input(self):
        first, second = self.scan(DOCUMENT), self.scan(DOCUMENT)
        self.assertEqual(first, second)
        self.assertEqual(self.scan(DOCUMENT, ['email', 'phone'])['findings'],
                         self.scan(DOCUMENT, ['phone', 'email'])['findings'])

    def test_unusable_input_and_unusable_policies_fail_closed(self):
        for text in (None, 7, b''):
            with self.assertRaises(self.s.ScanError) as raised:
                self.scan(text)
            self.assertEqual(raised.exception.code, 'SENSITIVE_TEXT_INVALID')
        # T05.3 implements every declared category, so "declared but not
        # implemented" is no longer reachable through the shipped catalogue.  The
        # fail-closed rule it protects is still live, so it is driven through an
        # injected catalogue instead of being dropped with the last unimplemented
        # category.  This is the one refusal no shipped selection can trigger.
        entries = tuple(dict(entry, implemented=(entry['id'] != 'name'))
                        for entry in self.categories.CATEGORIES)
        with self.assertRaises(self.categories.CategoryError) as raised:
            self.categories.resolve_policy({'enabled': ['name']}, entries=entries)
        self.assertEqual(raised.exception.code, 'SENSITIVE_CATEGORY_NOT_IMPLEMENTED')
        # A misspelt or retired id is a different refusal: unknown, not planned.
        with self.assertRaises(self.categories.CategoryError) as raised:
            self.scan(DOCUMENT, ['names'])
        self.assertEqual(raised.exception.code, 'SENSITIVE_CATEGORY_UNKNOWN')
        with self.assertRaises(self.categories.CategoryError) as raised:
            self.scan(DOCUMENT, [])
        self.assertEqual(raised.exception.code, 'SENSITIVE_POLICY_EMPTY')

    def test_document_text_capacity_has_a_named_limit(self):
        tail = '。138 0013 8000。'
        at_limit = '文' * (10_000_000 - len(tail)) + tail
        receipt = self.scan(at_limit, ['phone'])
        self.assertEqual(receipt['textLength'], len(at_limit))
        self.assertEqual(receipt['findings'][0]['text'], tail[1:-1])
        self.assertEqual(receipt['findings'][0]['start'], len(at_limit) - len(tail) + 1)
        with self.assertRaises(self.s.ScanError) as raised:
            self.scan(at_limit + '文', ['phone'])
        self.assertEqual(raised.exception.code, 'SENSITIVE_SCAN_LIMIT_EXCEEDED')

    def test_the_finding_limit_refuses_rather_than_truncating(self):
        self.assertGreaterEqual(self.s.MAX_FINDINGS, 50_000)
        at_limit = '13800138000；' * self.s.MAX_FINDINGS
        self.assertEqual(self.scan(at_limit, ['phone'])['stats']['findingCount'], self.s.MAX_FINDINGS)
        with self.assertRaises(self.s.ScanError) as raised:
            self.scan(at_limit + '13800138000；', ['phone'])
        self.assertEqual(raised.exception.code, 'SENSITIVE_SCAN_LIMIT_EXCEEDED')

    def test_redaction_refuses_a_receipt_that_is_not_ordered(self):
        receipt = self.scan(DOCUMENT, ['phone'])
        broken = {'findings': list(reversed(receipt['findings']))}
        with self.assertRaises(self.s.ScanError):
            self.s.redacted_text(DOCUMENT, broken)
        for value in (None, {}, {'findings': None}, {'findings': [{}]}):
            with self.assertRaises(self.s.ScanError):
                self.s.redacted_text(DOCUMENT, value)


if __name__ == '__main__':
    unittest.main()

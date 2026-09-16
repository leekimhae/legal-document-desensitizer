"""Per-category rule tests, one section per rule module.

Each rule is exercised on its own, independent of the scanner, so a regression
names the rule that broke.  The boundary cases are the point of the file: they
are the inputs a rule must *not* claim, and T05.2 adds the ones it must *demote*
rather than drop - a real number with one digit mistyped.

The demotion cases are the ones to read carefully.  A rule that dropped them
would still pass a "no false positives" measurement, because a missing finding
is invisible to a corpus that only counts what was reported.  They are asserted
here so the asymmetry between a definitional field and an integrity field cannot
silently collapse into "drop everything doubtful".

This file covers the six closed-form categories of T05.1/T05.2 plus the shared
evidence shape across all twelve.  The six open-set legal entities T05.3 adds
have their own file, `test_sensitive_entities.py`, because their boundary cases
are a different kind of argument - a definitional field (a label, a suffix, a
layer) rather than a form.
"""
import importlib
from pathlib import Path
import sys
import unittest

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
BASE = REPO / 'python-core/desensitizer_core/sensitive/rules'


class RuleTests(unittest.TestCase):
    def rule(self, name):
        self.assertTrue((BASE / (name + '.py')).is_file(), 'rule module missing: ' + name)
        return importlib.import_module('desensitizer_core.sensitive.rules.' + name)

    def hits(self, module, text):
        """`[(span, variant, evidence), ...]` - the four-tuple `find` returns."""
        return [(text[start:end], variant, record) for start, end, variant, record in module.find(text)]

    def assertHits(self, module, text, expected):
        self.assertEqual([(span, variant) for span, variant, _ in self.hits(module, text)], expected, text)

    def assertNone(self, module, *texts):
        for text in texts:
            self.assertEqual(module.find(text), (), text)

    def test_id_card_claims_18_and_15_character_forms_only(self):
        m = self.rule('id_card')
        self.assertEqual(m.CATEGORY, 'id_card')
        self.assertEqual(dict(m.VARIANTS), {'id18': 970, 'id18-unverified': 380, 'id15': 700})
        self.assertHits(m, '身份证号11010119850305008X。', [('11010119850305008X', 'id18')])
        self.assertHits(m, '旧证号110101900307001已换发。', [('110101900307001', 'id15')])
        self.assertHits(m, '末位小写x：11010119850305008x。', [('11010119850305008x', 'id18')])
        self.assertHits(m, '11010119850305008X', [('11010119850305008X', 'id18')])
        # A definitional field that does not hold means the run is not a resident
        # ID whatever else it looks like, so it is dropped: `78901234` is not a
        # date and `00` is not an issuing province.  This is what removes
        # T05.1's eighteen-digit internal-number false positive.
        self.assertNone(m, '123456789012345678', '000101198503050039')
        # A check character that does not hold is a damaged real number, so the
        # candidate stays on the list as `id18-unverified`.  Dropping it would
        # turn "one digit was mistyped" into "the identity was not reported".
        self.assertHits(m, '110101198503050040', [('110101198503050040', 'id18-unverified')])
        self.assertHits(m, '11010119900307001X', [('11010119900307001X', 'id18-unverified')])
        # A longer digit run must not be mined for a shorter ID inside it.
        self.assertNone(m, '12345678901234567', '1234567890123456789',
                        'A11010119850305008X', '11010119850305008X1', '')

    def test_id_card_records_which_fields_it_actually_checked(self):
        m = self.rule('id_card')
        records = {span: record for span, _, record in
                   self.hits(m, '11010119850305008X 110101198503050040 110101900307001')}
        # Since T05.3 a record has five checked keys, and a structured number
        # leaves the two entity keys `not-applicable` rather than omitting them -
        # which is what lets one Finding model carry both halves of the engine.
        self.assertEqual(records['11010119850305008X'],
                         {'checksum': 'valid', 'date': 'valid', 'plan': 'not-applicable',
                          'lexicon': 'not-applicable', 'structure': 'not-applicable'})
        self.assertEqual(records['110101198503050040'],
                         {'checksum': 'failed', 'date': 'valid', 'plan': 'not-applicable',
                          'lexicon': 'not-applicable', 'structure': 'not-applicable'})
        # The retired 15-character form carries no check character, so the field
        # reads `not-applicable` rather than claiming a pass it never performed.
        self.assertEqual(records['110101900307001'],
                         {'checksum': 'not-applicable', 'date': 'valid', 'plan': 'not-applicable',
                          'lexicon': 'not-applicable', 'structure': 'not-applicable'})

    def test_telephone_covers_mobile_country_code_landline_and_extension(self):
        m = self.rule('phone')
        self.assertEqual(m.CATEGORY, 'phone')
        self.assertEqual(dict(m.VARIANTS),
                         {'mobile-cn': 660, 'mobile': 620, 'landline-extension': 620, 'landline': 560})
        self.assertHits(m, '手机13800138000。', [('13800138000', 'mobile')])
        self.assertHits(m, '境外来电+8613800138000。', [('+8613800138000', 'mobile-cn')])
        self.assertHits(m, '总机010-12345678。', [('010-12345678', 'landline')])
        self.assertHits(m, '座机0755-88886666转3021。', [('0755-88886666转3021', 'landline-extension')])
        self.assertHits(m, '座机0755-88886666-3021。', [('0755-88886666-3021', 'landline-extension')])
        self.assertHits(m, '总机010-12345678 转 8001。', [('010-12345678 转 8001', 'landline-extension')])
        self.assertHits(m, '手机18612345678、座机020-12345678。',
                        [('18612345678', 'mobile'), ('020-12345678', 'landline')])
        # T05.2 number-plan rules.  Beijing and the 02x cities use eight-digit
        # local numbers and everywhere else accepts seven or eight, and an area
        # code is either 010, 02x or 0 plus three digits - so `0188` is not one.
        self.assertNone(m, '010-1234567', '021-1234567', '020-123456', '0188-1234567')
        self.assertHits(m, '0755-8888666', [('0755-8888666', 'landline')])
        # The area code is matched non-greedily, so an unseparated number is read
        # as `010` + eight digits rather than as the four-digit `0101` - which
        # the plan rule would then have dropped as a real number missed.
        self.assertHits(m, '01012345678', [('01012345678', 'landline')])
        self.assertNone(m, '1380013800', '12800138000', '113800138000', '')

    def test_bank_card_separates_deliberate_grouping_from_a_bare_digit_run(self):
        m = self.rule('bank_card')
        self.assertEqual(m.CATEGORY, 'bank_card')
        self.assertEqual(dict(m.VARIANTS), {'grouped': 900, 'grouped-unverified': 500, 'plain': 760})
        self.assertHits(m, '卡号6222 0202 0000 1234 562。', [('6222 0202 0000 1234 562', 'grouped')])
        self.assertHits(m, '卡号6222-0202-0000-1234-562。', [('6222-0202-0000-1234-562', 'grouped')])
        self.assertHits(m, '卡号6222020200001235。', [('6222020200001235', 'plain')])
        # A grouped run keeps a failed Luhn on the list: the four-digit layout is
        # independent evidence, banks print cards that way, and an OCR-corrupted
        # card number usually survives as a grouped run.
        self.assertHits(m, '卡号6222 0202 0000 1234 567。', [('6222 0202 0000 1234 567', 'grouped-unverified')])
        self.assertHits(m, '卡号6222-0202-0000-1234。', [('6222-0202-0000-1234', 'grouped-unverified')])
        # A bare digit run has nothing but its check character to go on, so a
        # failed Luhn drops it.  That asymmetry is what *removes* T05.1's
        # seventeen-digit false positive instead of merely demoting it.
        self.assertNone(m, '卡号6222020200001234', '卡号6222020200001234567', '12345678901234567')
        self.assertNone(m, '12345678901234', '1234 5678 9012', '6222 02020000 1234',
                        '6222--0202-0000-1234', '1234567.89', '')

    def test_email_requires_a_dot_atom_local_part_and_a_real_tld(self):
        m = self.rule('email')
        self.assertEqual(m.CATEGORY, 'email')
        self.assertEqual(dict(m.VARIANTS), {'email': 820})
        self.assertHits(m, '邮箱zhang.san+law@example.com。', [('zhang.san+law@example.com', 'email')])
        self.assertHits(m, 'first.last@sub.example.co.uk', [('first.last@sub.example.co.uk', 'email')])
        self.assertHits(m, 'a@b.cn', [('a@b.cn', 'email')])
        self.assertNone(m, 'a.@b.com', 'a..b@c.com', '.a@b.com', 'user@localhost', 'user@example.c',
                        'user@@example.com', '@example.com', '')

    def test_plate_covers_standard_new_energy_and_diplomatic_forms(self):
        m = self.rule('plate')
        self.assertEqual(m.CATEGORY, 'plate')
        self.assertEqual(dict(m.VARIANTS), {'new-energy': 700, 'standard': 650, 'embassy': 620})
        self.assertEqual(len(m.PROVINCES), 31)
        self.assertHits(m, '车辆粤B12345。', [('粤B12345', 'standard')])
        self.assertHits(m, '涉案粤BD12345车辆。', [('粤BD12345', 'new-energy')])
        self.assertHits(m, '挂车粤B1234挂。', [('粤B1234挂', 'standard')])
        self.assertHits(m, '号牌使123456。', [('使123456', 'embassy')])
        # The left boundary guards ASCII only: a plate written straight after
        # Chinese prose is still a plate.
        self.assertHits(m, '涉案粤B12345车', [('粤B12345', 'standard')])
        self.assertNone(m, '粤B1234', '粤I12345', '粤B1234567', '京A1234', '')

    def test_credit_code_uses_the_gb32100_alphabet_and_reports_lower_case(self):
        m = self.rule('credit_code')
        self.assertEqual(m.CATEGORY, 'credit_code')
        self.assertEqual(dict(m.VARIANTS), {'credit-code': 980, 'credit-code-unverified': 400,
                                            'credit-code-lower': 880, 'credit-code-lower-unverified': 360})
        self.assertHits(m, '代码91440300MA5DA1234H。', [('91440300MA5DA1234H', 'credit-code')])
        self.assertHits(m, '代码91440300ma5da1234h。', [('91440300ma5da1234h', 'credit-code-lower')])
        # A failed MOD 31-2 check character demotes rather than drops, for the
        # same reason as a grouped bank card: the eighteen characters over the
        # standard alphabet are deliberate, so only the check digit is doubtful.
        self.assertHits(m, '91440300MA5DA1234X', [('91440300MA5DA1234X', 'credit-code-unverified')])
        self.assertHits(m, '91440300ma5da1234x', [('91440300ma5da1234x', 'credit-code-lower-unverified')])
        # I, O, S, V and Z are outside the standard alphabet and must not match,
        # in the body or as a check character.
        self.assertNone(m, '91440300IA5DA1234H', '91440300MO5DA1234H', '91440300MS5DA1234H',
                        '91440300MA5DA1234V', '91440300MA5DA1234Z', '91440300MA5DA1234', '')

    def test_every_rule_reports_the_same_evidence_shape(self):
        rules = importlib.import_module('desensitizer_core.sensitive.rules')
        states = importlib.import_module('desensitizer_core.sensitive.rules._evidence')
        # All twelve, not just the six structured ones: "one Finding model" is a
        # claim about the whole engine, so the entity categories are sampled here
        # too.  Their boundary behaviour is asserted in test_sensitive_entities.py.
        samples = {'id_card': '11010119850305008X', 'credit_code': '91440300MA5DA1234H',
                   'bank_card': '6222 0202 0000 1234 562', 'plate': '粤BD12345',
                   'phone': '13800138000', 'email': 'a@b.cn',
                   'name': '被告人张三。', 'organization': '深圳市腾讯计算机系统有限公司。',
                   'court': '北京市第一中级人民法院。', 'case_number': '（2023）粤0305民初12345号。',
                   'address': '广东省深圳市南山区。', 'account': '账号12345678901234567。'}
        self.assertEqual(sorted(samples), sorted(rules.RULES))
        for category_id, text in samples.items():
            hits = rules.find(category_id, text)
            self.assertEqual(len(hits), 1, category_id)
            record = hits[0][3]
            # A rule answers for the five properties it can check, in the shared
            # order.  `context` needs the document text and the candidate's
            # position, so it belongs to the scanner; a rule that invented it
            # would be guessing.
            self.assertEqual(tuple(record), tuple(states.CHECKED_KEYS), category_id)
            for state in record.values():
                self.assertIn(state, states.STATES, (category_id, state))

    def test_the_registry_answers_for_exactly_the_implemented_categories(self):
        rules = importlib.import_module('desensitizer_core.sensitive.rules')
        categories = importlib.import_module('desensitizer_core.sensitive.categories')
        self.assertEqual(tuple(module.CATEGORY for module in rules.MODULES), categories.IMPLEMENTED_IDS)
        self.assertEqual(frozenset(rules.RULES), frozenset(categories.IMPLEMENTED_IDS))
        for category_id in categories.IMPLEMENTED_IDS:
            # Confidence is a fixed property of the shape, always an integer
            # permille so the value cannot drift into the JSON receipt.
            self.assertEqual(list(rules.variants(category_id)), list(rules.RULES[category_id].VARIANTS))
            for variant, confidence in rules.variants(category_id):
                self.assertIs(type(confidence), int)
                self.assertTrue(0 < confidence <= 1000, (category_id, variant))
            # A category whose every variant was `-unverified` could only ever
            # produce doubtful finds, which is not what an implemented rule
            # claims - the same invariant the offline contract enforces.
            self.assertTrue([variant for variant, _ in rules.variants(category_id)
                             if not variant.endswith(rules.UNVERIFIED_SUFFIX)], category_id)
        # T05.1 landed with `name` deliberately unimplemented and asserted the
        # refusal here.  T05.3 implements it, so the same test now asserts the
        # opposite direction rather than dropping the check: every declared
        # category answers, and only an unknown id raises.
        for category_id in categories.IMPLEMENTED_IDS:
            self.assertIsInstance(rules.find(category_id, '张三'), tuple, category_id)
        with self.assertRaises(KeyError):
            rules.find('nope', '张三')


if __name__ == '__main__':
    unittest.main()

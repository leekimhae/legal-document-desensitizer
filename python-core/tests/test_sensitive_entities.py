"""The six legal-entity rules (T05.3), one section per rule module.

The structured categories of T05.1/T05.2 are *closed-form*: a number satisfies
the form or it does not, and a wrong form means the candidate is dropped.  The
six entities here are **open-set names**, and that changes what a test can
assert.  There is no algorithm that decides `张三` is a person from the string,
so each rule is built on a *definitional field* and this file pins the field
rather than a form:

``name`` / ``account``
    the label in front.  `张三` is a name only where the text introduces it as
    one, because every surname character is also an ordinary word; `12345678`
    is an account only because the text calls it one.  Both modules therefore
    drop the candidate before the scanner sees it, and the consequence is
    asserted here: a labelled run that the field disqualifies is **absent**, not
    demoted - these two categories have no `-unverified` variant and no vetoed
    candidates, because there was never a candidate to veto.
``organization`` / ``court``
    the legal-form or court suffix, plus a trade name / qualifier of a minimum
    length.
``case_number``
    the bracketed year, the court code, the case-type code and `号`.
``address``
    the layers - two or more administrative levels, or one level with a street,
    a village group or a house number.

The boundary cases are the point.  A rule for an open set cannot be proven
correct by its hits alone, so the file asserts what must *not* be claimed just as
thoroughly: `深圳市人民政府` is not an organisation (no trade name, no legal
form), `人民法院` on its own is not a court (that is how a judgment refers to
itself), `深圳市` is not an address (one level), and `张某某` is not a name
(whoever wrote the document already anonymised it, so redacting it again would
change the text without protecting anything).

Three of these assertions exist because T05.3's own self-check found the rules
failing them: `计算机系统有限公司` was cut at `系` down to a one-character trade
name and dropped whole, `中华人民共和国广东省…` matched from `民` because `人` is
a boundary character, and the two trades `无线`/`未来` were cut the same way.
They are asserted here so the two repairs cannot silently come undone.
"""
import importlib
from pathlib import Path
import sys
import unittest

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
BASE = REPO / 'python-core/desensitizer_core/sensitive/rules'

ENTITY_RULES = ('name', 'organization', 'court', 'case_number', 'address', 'account')
LABEL_GATED = ('name', 'account')
ENTITY_EVIDENCE = {'checksum': 'not-applicable', 'date': 'not-applicable', 'plan': 'not-applicable',
                   'lexicon': 'valid', 'structure': 'valid'}


class EntityTests(unittest.TestCase):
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

    # ------------------------------------------------------------------
    # 姓名：标签是定义性条件
    # ------------------------------------------------------------------
    def test_name_requires_the_role_word_in_front_of_it(self):
        m = self.rule('name')
        self.assertEqual(m.CATEGORY, 'name')
        self.assertEqual(dict(m.VARIANTS), {'name-role': 880})
        # Every one of these runs starts with a surname character and would be a
        # plausible name; only the label separates them from ordinary prose.
        self.assertHits(m, '被告人张三犯盗窃罪。', [('张三', 'name-role')])
        self.assertHits(m, '原告：李四，男。', [('李四', 'name-role')])
        self.assertHits(m, '委托诉讼代理人王五。', [('王五', 'name-role')])
        self.assertHits(m, '联系人王小明。', [('王小明', 'name-role')])
        self.assertHits(m, '被告人张三，男，1985 年生。', [('张三', 'name-role')])
        # `行为`, `单位`, `南方`, `千万` all begin with a surname character.
        # Without a label the run is prose and must not be reported.
        self.assertNone(m, '张三犯盗窃罪。', '行为、单位、南方、千万都与本案无关。',
                        '马路对面是长安镇。', '')

    def test_name_reads_a_compound_surname_before_a_single_one(self):
        m = self.rule('name')
        # `欧阳` must win over the single surname `欧` plus the name character
        # `阳`, or the reported span would be a fragment of the real name.
        self.assertHits(m, '被告人欧阳修文。', [('欧阳修文', 'name-role')])
        self.assertHits(m, '被告人司马光。', [('司马光', 'name-role')])
        self.assertHits(m, '被告人上官婉儿。', [('上官婉儿', 'name-role')])
        self.assertHits(m, '被告人欧阳修。', [('欧阳修', 'name-role')])

    def test_name_never_cuts_a_real_name_in_the_middle(self):
        m = self.rule('name')
        # `明` and `为` are ordinary words *and* ordinary name characters, so
        # they are deliberately not boundary characters: treating them as one
        # would leave a character of a real name in the clear.
        self.assertHits(m, '被告人张明。', [('张明', 'name-role')])
        # The cost of that choice, accepted in the other direction: a name
        # followed by an unlisted character is redacted one character too long.
        # Over-redacting is undoable; leaving a character in the clear is not.
        self.assertHits(m, '被告人张三出庭受审。', [('张三出', 'name-role')])
        # A character that cannot carry a name ends it at its own length.
        self.assertHits(m, '被告人李四男。', [('李四', 'name-role')])
        self.assertHits(m, '被告人王五系深圳市腾讯计算机系统有限公司员工。', [('王五', 'name-role')])

    def test_an_already_anonymised_name_is_left_alone(self):
        m = self.rule('name')
        # `张某某` has already been anonymised by whoever wrote the document, so
        # reporting it again protects nothing and edits the text.  `向法院` is
        # not the surname `向` either: the character after a surname decides
        # whether the run opened a name at all.
        self.assertNone(m, '被告人张某某。', '被告人向法院提起诉讼。', '受害人为和平。',
                        '被告人某某。')

    # ------------------------------------------------------------------
    # 企业：组织形式后缀是定义性字段
    # ------------------------------------------------------------------
    def test_organization_requires_a_legal_form_suffix(self):
        m = self.rule('organization')
        self.assertEqual(m.CATEGORY, 'organization')
        self.assertEqual(dict(m.VARIANTS), {'org-legal-form': 820})
        self.assertHits(m, '广东金桥百信律师事务所。', [('广东金桥百信律师事务所', 'org-legal-form')])
        self.assertHits(m, '北京百度网讯科技有限公司。', [('北京百度网讯科技有限公司', 'org-legal-form')])
        # No trade name and no legal form: a state organ described by its
        # administrative division plus a common noun is not this category.
        self.assertNone(m, '深圳市人民政府。', '市场监督管理局。', '最高人民法院。', '')

    def test_organization_takes_its_own_length_out_of_a_clause(self):
        m = self.rule('organization')
        # The domain `系` of `计算机系统` and the clausal `系` of `王五系` are the
        # same character, and the two must be told apart: the first is part of
        # the trade name, the second ends it.  Getting this wrong is not a
        # shortened span - the one-character trade name `统` fails the minimum
        # and the whole company disappears from the finding list.
        self.assertHits(m, '被告人王五系深圳市腾讯计算机系统有限公司员工。',
                        [('深圳市腾讯计算机系统有限公司', 'org-legal-form')])
        # Same mechanism, two more trades that begin with a prose marker.
        self.assertHits(m, '北京未来科技有限公司。', [('北京未来科技有限公司', 'org-legal-form')])
        self.assertHits(m, '深圳市无线通信设备有限公司。', [('深圳市无线通信设备有限公司', 'org-legal-form')])
        self.assertHits(m, '中国工商银行深圳分行。', [('中国工商银行深圳分行', 'org-legal-form')])
        self.assertHits(m, '本案涉及北京百度网讯科技有限公司与上海携程商务有限公司。',
                        [('北京百度网讯科技有限公司', 'org-legal-form'),
                         ('上海携程商务有限公司', 'org-legal-form')])

    def test_organization_keeps_a_bracket_pair_and_refuses_an_unbalanced_one(self):
        m = self.rule('organization')
        # `广东金桥百信（长沙）律师事务所` is one name.  A walk that stopped at
        # `）` would report `律师事务所` with an empty trade name and then drop it -
        # a miss, not a trim - so the walk counts brackets instead.
        self.assertHits(m, '广东金桥百信（长沙）律师事务所。',
                        [('广东金桥百信（长沙）律师事务所', 'org-legal-form')])
        self.assertHits(m, '被告人（深圳市腾讯计算机系统有限公司）员工。',
                        [('深圳市腾讯计算机系统有限公司', 'org-legal-form')])
        # A closing bracket with no opening one to its left means the run is a
        # parenthetical remark rather than a name, so the fragment is refused.
        self.assertNone(m, '张三）律师事务所。', '某某公司）有限公司。')

    def test_organization_refuses_a_trade_name_it_cannot_see(self):
        m = self.rule('organization')
        # `某某科技有限公司` is an organisation whose name the writer has already
        # masked, and `某科技有限公司` leaves no readable trade name at all.
        self.assertNone(m, '某某科技有限公司。', '某科技有限公司。', '被告某某有限公司。', '公司。')

    # ------------------------------------------------------------------
    # 法院：限定语把具体法院与通称分开
    # ------------------------------------------------------------------
    def test_court_requires_a_qualifier_so_a_self_reference_is_not_a_court(self):
        m = self.rule('court')
        self.assertEqual(m.CATEGORY, 'court')
        self.assertEqual(dict(m.VARIANTS), {'court-name': 860})
        self.assertHits(m, '北京市第一中级人民法院。', [('北京市第一中级人民法院', 'court-name')])
        self.assertHits(m, '最高人民法院。', [('最高人民法院', 'court-name')])
        self.assertHits(m, '深圳市南山区人民法院。', [('深圳市南山区人民法院', 'court-name')])
        # `人民法院` alone is how every judgment in the country refers to
        # itself; requiring a level word or a division character in front is
        # what keeps it out of the finding list.
        self.assertNone(m, '本院认为，人民法院应当受理。', '向人民法院提起诉讼。',
                        '向法院起诉。', '人民法院。', '法庭。')

    def test_court_accepts_a_specialised_suffix_with_a_plain_qualifier(self):
        m = self.rule('court')
        # For `上海金融法院` the specialty word *is* the suffix, so it cannot
        # also be looked for in the qualifier: the specialised suffixes take any
        # two characters, the generic ones still demand a level or a division.
        self.assertHits(m, '上海金融法院。', [('上海金融法院', 'court-name')])
        self.assertHits(m, '北京互联网法院。', [('北京互联网法院', 'court-name')])
        self.assertHits(m, '广州知识产权法院。', [('广州知识产权法院', 'court-name')])
        self.assertHits(m, '中国人民解放军军事法院。', [('中国人民解放军军事法院', 'court-name')])
        self.assertHits(m, '广东深圳前海合作区人民法院。', [('广东深圳前海合作区人民法院', 'court-name')])

    def test_court_stops_at_the_prose_that_introduces_it(self):
        m = self.rule('court')
        self.assertHits(m, '由广东省深圳市南山区人民法院审理。',
                        [('广东省深圳市南山区人民法院', 'court-name')])
        self.assertHits(m, '向北京市朝阳区人民法院提起诉讼。',
                        [('北京市朝阳区人民法院', 'court-name')])
        # `与` joins two institutions; the court must be taken at its own length
        # rather than as the whole coordination.
        self.assertHits(m, '本案涉及深圳市人民政府与最高人民法院。',
                        [('最高人民法院', 'court-name')])

    # ------------------------------------------------------------------
    # 案号：年份窗口 + 封闭的案件类型代字表
    # ------------------------------------------------------------------
    def test_case_number_requires_a_known_type_code_and_a_real_year(self):
        m = self.rule('case_number')
        self.assertEqual(m.CATEGORY, 'case_number')
        self.assertEqual(dict(m.VARIANTS), {'case-number': 900})
        self.assertHits(m, '（2023）粤0305民初12345号。', [('（2023）粤0305民初12345号', 'case-number')])
        self.assertHits(m, '(2019)京01民终1234号。', [('(2019)京01民终1234号', 'case-number')])
        self.assertHits(m, '（2020）最高法民申123号。', [('（2020）最高法民申123号', 'case-number')])
        self.assertHits(m, '（2021）粤0305执异12号。', [('（2021）粤0305执异12号', 'case-number')])
        # A year outside the window, and a case-type code the table does not
        # carry: the code table is closed, so an unknown code is not a doubtful
        # case number, it is not one.
        self.assertNone(m, '（1850）粤0305民初1号。', '（2023）粤0305未知12345号。',
                        '（2023）粤0305民初号。', '2023粤0305民初12345号', '')

    def test_case_number_does_not_mine_a_longer_identifier(self):
        m = self.rule('case_number')
        # Guarded by ASCII boundaries on both sides, so a case number embedded
        # in an identifier is not carved out of it.
        self.assertHits(m, '案号为（2023）粤0305民初12345号，另见x（2023）粤0305民初1号y。',
                        [('（2023）粤0305民初12345号', 'case-number')])
        self.assertNone(m, 'x（2023）粤0305民初1号y')

    # ------------------------------------------------------------------
    # 地址：层次即定义性字段
    # ------------------------------------------------------------------
    def test_address_requires_two_levels_or_an_identifying_layer(self):
        m = self.rule('address')
        self.assertEqual(m.CATEGORY, 'address')
        self.assertEqual(dict(m.VARIANTS), {'address-detail': 840, 'address-area': 620})
        # Two administrative levels and nothing else: a coarse-but-real address.
        self.assertHits(m, '户籍地广东省深圳市南山区。', [('广东省深圳市南山区', 'address-area')])
        self.assertHits(m, '现住址湖南省长沙市。', [('湖南省长沙市', 'address-area')])
        self.assertHits(m, '经常居住地深圳市福田区。', [('深圳市福田区', 'address-area')])
        # One level plus a street, a village group or a house number.
        self.assertHits(m, '住北京市朝阳区建国路88号。', [('北京市朝阳区建国路88号', 'address-detail')])
        self.assertHits(m, '住所地上海市浦东新区世纪大道100号。',
                        [('上海市浦东新区世纪大道100号', 'address-detail')])
        self.assertHits(m, '粤海街道科技园社区。', [('粤海街道科技园社区', 'address-detail')])
        self.assertHits(m, '建国路88号。', [('建国路88号', 'address-detail')])
        # One level is not an address, and neither is an organisation or a court
        # that happens to sit next to a division word.
        self.assertNone(m, '深圳市。', '长安镇。', '人民法院。', '市场监督管理局。',
                        '粤海街道。', '广东省。', '')

    def test_address_stops_at_the_words_that_introduce_it(self):
        m = self.rule('address')
        # `住` is a boundary character, so the descriptive word in front of an
        # address is not taken into the span.
        self.assertHits(m, '住北京市朝阳区建国路 88 号。', [('北京市朝阳区建国路 88 号', 'address-detail')])
        self.assertHits(m, '送达地址北京市朝阳区建国路 88 号。',
                        [('北京市朝阳区建国路 88 号', 'address-detail')])
        self.assertHits(m, '住址：中国广东省深圳市南山区。', [('广东省深圳市南山区', 'address-area')])
        self.assertHits(m, '住上海市浦东新区世纪大道100号。',
                        [('上海市浦东新区世纪大道100号', 'address-detail')])

    def test_address_trims_the_country_name_it_had_to_admit(self):
        m = self.rule('address')
        # `人` is a boundary character, so `中华人民共和国` cannot be walked over
        # and has to be admitted literally and trimmed off again.  Without both
        # halves the span starts three characters into the country's name.
        self.assertHits(m, '中华人民共和国广东省深圳市南山区科技园路 1 号。',
                        [('广东省深圳市南山区科技园路 1 号', 'address-detail')])

    def test_community_is_a_village_layer_not_a_county(self):
        m = self.rule('address')
        # `社区` ends in the county term `区`; reading it as a county would eat
        # the village group, leave a single level standing, and drop a real
        # address - a miss caused by a one-character misreading.
        self.assertHits(m, '粤海街道科技园社区。', [('粤海街道科技园社区', 'address-detail')])
        self.assertHits(m, '深圳市南山区科技园社区。', [('深圳市南山区科技园社区', 'address-detail')])

    # ------------------------------------------------------------------
    # 账户：标签是定义性条件，与银行卡互补
    # ------------------------------------------------------------------
    def test_account_is_defined_by_its_label_not_by_its_shape(self):
        m = self.rule('account')
        self.assertEqual(m.CATEGORY, 'account')
        self.assertEqual(dict(m.VARIANTS), {'account-number': 700})
        self.assertHits(m, '账号12345678901234567。', [('12345678901234567', 'account-number')])
        self.assertHits(m, '银行账户：12345678901234567。', [('12345678901234567', 'account-number')])
        self.assertHits(m, '收款账号12345678。', [('12345678', 'account-number')])
        # Long account numbers are printed in groups, so the separators are read
        # as separators only when they sit between digit groups.
        self.assertHits(m, '账号1234 5678 9012 3456。', [('1234 5678 9012 3456', 'account-number')])
        self.assertHits(m, '账号1234-5678-9012-3456。', [('1234-5678-9012-3456', 'account-number')])
        # No label means no candidate at all: a bare digit run belongs to
        # whatever its own shape says, and this rule has no shape of its own.
        self.assertNone(m, '12345678901234567。', '序号：12345678。', '编号 12345678。',
                        '账号1234567。', '账号 12345678901234567890123456789012345。', '')

    def test_account_covers_the_run_bank_card_drops(self):
        m = self.rule('account')
        card = self.rule('bank_card')
        # A corporate account has no Luhn character and is often longer, so the
        # card rule drops it for want of the only evidence it accepts - and a
        # dropped number stays in the clear.  The label is what replaces it.
        self.assertNone(card, '12345678901234567')
        self.assertHits(m, '银行账号：12345678901234567。', [('12345678901234567', 'account-number')])
        # Where both rules do match, the card rule is the stronger one and the
        # scan settles it by catalogue priority (measured in the acceptance).
        self.assertHits(m, '账户：6222020200001235。', [('6222020200001235', 'account-number')])
        self.assertHits(card, '账户：6222020200001235。', [('6222020200001235', 'plain')])

    # ------------------------------------------------------------------
    # 统一 Finding 模型：六个类别报同一种证据记录
    # ------------------------------------------------------------------
    def test_every_entity_rule_reports_the_six_key_evidence_record(self):
        states = importlib.import_module('desensitizer_core.sensitive.rules._evidence')
        samples = {'name': '被告人张三。', 'organization': '深圳市腾讯计算机系统有限公司。',
                   'court': '北京市第一中级人民法院。', 'case_number': '（2023）粤0305民初12345号。',
                   'address': '广东省深圳市南山区。', 'account': '账号12345678901234567。'}
        self.assertEqual(sorted(samples), sorted(ENTITY_RULES))
        for category_id, text in samples.items():
            hits = self.rule(category_id).find(text)
            self.assertEqual(len(hits), 1, category_id)
            record = hits[0][3]
            # Five keys for every category, whether or not the rule used one:
            # `context` and `fold` are the scanner's to add, the other five are
            # the rule's, and the scanner completes the record from the same
            # shared list.
            self.assertEqual(tuple(record), tuple(states.CHECKED_KEYS), category_id)
            self.assertEqual(tuple(states.EVIDENCE_KEYS),
                             tuple(states.CHECKED_KEYS) + ('context', 'fold'))
            for state in record.values():
                self.assertIn(state, states.STATES, (category_id, state))
            # An entity is recognised by its lexicon and its structure; neither
            # has a check character, and only `account` is label-gated, so no
            # entity claims a checksum it never computed.
            expected = dict(ENTITY_EVIDENCE)
            if category_id == 'account':
                expected['lexicon'] = 'not-applicable'
            self.assertEqual(record, expected, category_id)

    def test_the_label_gated_categories_have_no_candidates_to_veto(self):
        # For `name` and `account` the label is a definitional condition, not
        # weak evidence, so the candidate search cannot be pattern-driven and
        # the module drops what the field disqualifies before the scanner sees
        # it.  The consequence is asserted rather than left implicit: there is
        # no doubtful variant to report and nothing for the veto to remove -
        # which is why the scanner's veto counter stays at zero for these two.
        for category_id in LABEL_GATED:
            module = self.rule(category_id)
            self.assertEqual(module.PATTERNS, (), category_id)
            self.assertTrue(all(not variant.endswith('-unverified')
                                for variant, _confidence in module.VARIANTS), category_id)
        # The four suffix/field-driven entities do have a pattern or a field to
        # scan for, and every entity reports only verified findings: an entity
        # either has the required layers or is not that kind of name.
        for category_id in ENTITY_RULES:
            records = self.rule(category_id).find({'name': '被告人张三。',
                                                   'organization': '深圳市腾讯计算机系统有限公司。',
                                                   'court': '北京市第一中级人民法院。',
                                                   'case_number': '（2023）粤0305民初12345号。',
                                                   'address': '广东省深圳市南山区。',
                                                   'account': '账号12345678901234567。'}[category_id])
            self.assertTrue(records, category_id)
            states = importlib.import_module('desensitizer_core.sensitive.rules._evidence')
            for record in (hit[3] for hit in records):
                self.assertTrue(states.verified(record), category_id)


class WalkLeftTests(unittest.TestCase):
    """The shared left walk, tested directly because both name-shaped rules rest on it."""

    def setUp(self):
        self.entity = importlib.import_module('desensitizer_core.sensitive.rules._entity')
        self.lexicon = importlib.import_module('desensitizer_core.sensitive.rules._lexicon')

    def test_it_stops_at_a_boundary_character(self):
        text = '被告人王五系深圳市腾讯计算机系统有限公司'  # len 20, 有限公司 at 16
        self.assertEqual(len(text), 20)
        start, ok = self.entity.walk_left(text, 20, self.lexicon.CLAUSE_BOUNDARY_CHARS, 30,
                                          self.lexicon.BOUNDARY_WORD_EXCEPTIONS)
        self.assertTrue(ok)
        # The clausal `系` after 王五 ends the walk; the `系` of `系统` does not.
        self.assertEqual(text[start:20], '深圳市腾讯计算机系统有限公司')

    def test_the_walk_is_bounded(self):
        text = '被告人王五系深圳市腾讯计算机系统有限公司'
        # With no boundary characters and a four-character budget the walk takes
        # exactly four characters, so a long ideograph run cannot become a name.
        start, ok = self.entity.walk_left(text, 20, frozenset(), 4)
        self.assertTrue(ok)
        self.assertEqual(text[start:20], '有限公司')
        # A non-ideograph ends it wherever it sits.
        start, ok = self.entity.walk_left('A有限公司', 4, frozenset(), 30)
        self.assertTrue(ok)
        self.assertEqual(start, 1)

    def test_a_boundary_word_exception_keeps_the_trade_name_whole(self):
        text = '深圳市腾讯计算机系统有限公司'  # len 14, 有限公司 at 10
        self.assertEqual(len(text), 14)
        start, ok = self.entity.walk_left(text, 10, self.lexicon.CLAUSE_BOUNDARY_CHARS, 30,
                                          self.lexicon.BOUNDARY_WORD_EXCEPTIONS)
        self.assertTrue(ok)
        self.assertEqual(text[start:10], '深圳市腾讯计算机系统')
        # Without the exception the walk stops inside `系统` and leaves a
        # one-character trade name, which the rule then rejects - the company
        # disappears from the finding list rather than being shortened.
        start, ok = self.entity.walk_left(text, 10, self.lexicon.CLAUSE_BOUNDARY_CHARS, 30)
        self.assertTrue(ok)
        self.assertEqual(text[start:10], '统')
        self.assertTrue('系统' in self.lexicon.BOUNDARY_WORD_EXCEPTIONS)

    def test_an_unbalanced_bracket_means_the_run_is_not_a_name(self):
        text = '张三）律师事务所'  # len 8
        start, ok = self.entity.walk_left(text, len(text), self.lexicon.CLAUSE_BOUNDARY_CHARS, 30)
        self.assertFalse(ok)
        self.assertEqual(start, 0)

    def test_a_balanced_pair_is_walked_over_instead_of_stopping_at_it(self):
        text = '广东金桥百信（长沙）律师事务所'  # 律师事务所 at 10
        start, ok = self.entity.walk_left(text, 10, self.lexicon.CLAUSE_BOUNDARY_CHARS, 30)
        self.assertTrue(ok)
        self.assertEqual(text[start:10], '广东金桥百信（长沙）')
        self.assertEqual(text[start:len(text)], '广东金桥百信（长沙）律师事务所')


if __name__ == '__main__':
    unittest.main()

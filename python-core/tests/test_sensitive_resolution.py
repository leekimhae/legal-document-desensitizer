"""Cross-file entity resolution (T05.4), by contract.

The scanner answers "what is in this document"; this layer answers "is it the same
thing as over there".  Three claims carry the task, and each one is asserted on the
engine's own output rather than restated in prose:

**one entity, one token, case-wide.**  The failure this replaces is per-document
numbering, where each document starts again at 1 - so a document that mentions a
person second prints the token the first document used for a different person.
`CaseWideTokenTests` builds exactly that document pair and pins the case-wide
answer.

**a shared name is not a shared person.**  `张三` with one resident ID and `张三`
with another are two people, and the engine separates them without asking.  The
rule that makes this possible is that **a resident ID is the only anchor consulted**:
a person has one ID and many phone numbers, cards and accounts, so anchoring on any
of those would split one person the moment a document mentioned both his ID card and
his account.  `AnchoringTests` pins that restriction, and `NameSplitTests` pins the
separation itself.

**what cannot be decided is not decided.**  A name occurrence that no identifier
speaks for, in a case that already has two separated candidates, is left without a
token, the case is reported `resolved: false`, and `redacted_case` refuses.  That
refusal is the fail-closed boundary - the alternative is a token that asserts an
identity nobody established.  `ConflictTests` and `DecisionTests` pin it, including
the decisions the layer must refuse by name instead of guessing what was meant.
"""
from pathlib import Path
import json
import sys
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core import sensitive  # noqa: E402
from desensitizer_core.sensitive import categories, decisions, resolution, review  # noqa: E402

ALL = list(sensitive.IMPLEMENTED_IDS)
# Synthetic values, checksum-valid: an 18-digit resident ID with a correct
# ISO 7064 MOD 11-2 character, and one written with a wrong character so the
# scanner demotes it to `id18-unverified`.
ID_CHEN = '110101198503050039'
ID_OTHER = '110101199003070011'
ID_DAMAGED = '110101198503050040'
ACCOUNT = '12345678901234567'
CARD_GROUPED = '6222 0202 0000 1234 562'
CARD_PLAIN = '6222020200001234562'


def policy(enabled=ALL):
    return {'policyVersion': sensitive.POLICY_VERSION, 'enabled': list(enabled)}


def documents(*pairs):
    return [{'documentId': document_id, 'text': text} for document_id, text in pairs]


def resolve(pairs, decisions=(), enabled=ALL):
    return resolution.resolve(documents(*pairs), policy(enabled), decisions)


def entity_of(receipt, document_id, text):
    """The entity that owns one specific finding, located by document and text."""
    for document in receipt['documents']:
        for finding in document['findings']:
            if document['documentId'] == document_id and finding['text'] == text:
                for entity in receipt['entities']:
                    if entity['entityId'] == finding['entityId']:
                        return entity
    raise AssertionError('no entity at %s/%s' % (document_id, text))


def finding_of(receipt, document_id, text):
    for document in receipt['documents']:
        for finding in document['findings']:
            if document['documentId'] == document_id and finding['text'] == text:
                return finding
    raise AssertionError('no finding at %s/%s' % (document_id, text))


class NormalizationTests(unittest.TestCase):
    def test_whitespace_carries_no_identity(self):
        self.assertEqual(resolution.normalize(CARD_GROUPED), resolution.normalize(CARD_PLAIN))

    def test_full_width_ascii_folds_to_half_width(self):
        self.assertEqual(resolution.normalize('（2023）粤0305民初1号'), resolution.normalize('(2023)粤0305民初1号'))

    def test_dash_and_bracket_variants_fold_to_one_character_each(self):
        self.assertEqual(resolution.normalize('010－12345678'), resolution.normalize('010-12345678'))
        self.assertEqual(resolution.normalize('【甲】'), resolution.normalize('[甲]'))

    def test_case_folds_so_a_trailing_x_is_one_identity(self):
        # A resident ID may carry `x` or `X` as its check character; the two spellings
        # name one person, so case must not survive normalisation.
        self.assertEqual(resolution.normalize('11010119850305003x'),
                         resolution.normalize('11010119850305003X'))
        self.assertNotEqual(resolution.normalize('11010119850305003x'), resolution.normalize(ID_CHEN))

    def test_normalization_refuses_to_guess_what_it_cannot_know(self):
        # Traditional/simplified folding is T05.6's problem: doing it here would
        # merge entities on a guess, so the two forms must stay distinct.
        self.assertNotEqual(resolution.normalize('廣東'), resolution.normalize('广东'))
        # And an address is not abbreviated: `深南大道` is not `深圳市南山区深南大道`.
        self.assertNotEqual(resolution.normalize('深圳市南山区'), resolution.normalize('南山区'))

    def test_normalization_version_is_declared(self):
        self.assertEqual(resolution.NORMALIZATION_VERSION, 'resolution-normalization-v1')


class IdentityValueTests(unittest.TestCase):
    """Eleven categories are their own identity: equal value, equal entity."""

    def test_one_value_written_two_ways_is_one_entity_across_documents(self):
        receipt = resolve((('d1', '被告住所地为北京市朝阳区建国路 88 号，卡号 ' + CARD_GROUPED + '。'),
                           ('d2', '原告称其住北京市朝阳区建国路88号，卡号 ' + CARD_PLAIN + '。')))
        card = entity_of(receipt, 'd1', CARD_GROUPED)
        self.assertEqual(len(card['mentionIds']), 2)
        self.assertEqual(card['documentIds'], ['d1', 'd2'])
        self.assertEqual(card['basis'], 'identity')
        address = entity_of(receipt, 'd2', '北京市朝阳区建国路88号')
        self.assertEqual(address['entityId'], entity_of(receipt, 'd1', '北京市朝阳区建国路 88 号')['entityId'])
        self.assertTrue(receipt['resolved'])

    def test_two_values_are_two_entities(self):
        receipt = resolve((('d1', '被告人张三，身份证号 ' + ID_CHEN + '。'),
                           ('d2', '审判长张三，身份证号 ' + ID_OTHER + '。')))
        self.assertNotEqual(entity_of(receipt, 'd1', ID_CHEN)['entityId'],
                            entity_of(receipt, 'd2', ID_OTHER)['entityId'])
        self.assertEqual(receipt['stats']['byCategory']['id_card'], 2)

    def test_an_identity_entity_never_carries_two_spanning_values(self):
        receipt = resolve((('d1', '账号 ' + ACCOUNT + '。'),
                           ('d2', '账号 ' + ACCOUNT + '。'),
                           ('d3', '卡号 ' + CARD_PLAIN + '。')))
        for entity in receipt['entities']:
            self.assertEqual(len({resolution.normalize(form) for form in entity['surfaceForms']}), 1,
                             'identity entity grouped two different values: ' + entity['entityId'])

    def test_identity_categories_can_never_conflict(self):
        receipt = resolve((('d1', '联系方式 13800138000。'), ('d2', '联系方式 13800138001。')))
        self.assertEqual(receipt['conflicts'], [])
        self.assertTrue(receipt['resolved'])
        for conflict in receipt['conflicts']:
            self.assertIn(conflict['categoryId'], resolution.AMBIGUOUS_CATEGORIES)


class CaseWideTokenTests(unittest.TestCase):
    def test_numbering_is_case_wide_not_per_document(self):
        receipt = resolve((('d1', '原告张三，到庭。'),
                           ('d2', '被告李四，到庭。证人张三，到庭。')))
        # Redacting each document on its own would print 【姓名1】 for 李四 here,
        # because he is the first name in his own document.
        self.assertEqual(finding_of(receipt, 'd2', '李四')['suggestedToken'], '【姓名2】')
        self.assertEqual(finding_of(receipt, 'd2', '张三')['suggestedToken'], '【姓名1】')
        self.assertEqual(finding_of(receipt, 'd1', '张三')['suggestedToken'], '【姓名1】')

    def test_distinct_entities_never_share_a_token(self):
        receipt = resolve((('d1', '原告张三，到庭。被告李四，到庭。'),
                           ('d2', '证人王五，到庭。第三人赵六，到庭。')))
        tokens = [entity['token'] for entity in receipt['entities']]
        self.assertEqual(len(tokens), len(set(tokens)))
        self.assertEqual(sorted(tokens), ['【姓名1】', '【姓名2】', '【姓名3】', '【姓名4】'])

    def test_the_layer_adds_two_keys_to_a_finding_and_replaces_the_token(self):
        text = '原告张三，到庭。'
        scanned = sensitive.scan(text, policy())
        receipt = resolve((('d1', text),))
        self.assertEqual(set(receipt['documents'][0]['findings'][0]),
                         set(scanned['findings'][0]) | {'mentionId', 'entityId'})
        self.assertEqual(scanned['findings'][0]['suggestedToken'], '【姓名1】')

    def test_every_mention_is_either_placed_or_reported_unresolved(self):
        receipt = resolve((('d1', '原告张三，到庭。被告李四，到庭。'),))
        placed = sum(len(entity['mentionIds']) for entity in receipt['entities'])
        self.assertEqual(placed + receipt['stats']['unresolvedMentionCount'],
                         receipt['stats']['mentionCount'])


class NameSplitTests(unittest.TestCase):
    def test_two_people_with_one_spelling_are_split_by_their_own_id(self):
        receipt = resolve((('d1', '被告人张三，身份证号 ' + ID_CHEN + '，因涉嫌犯罪被起诉。'),
                           ('d2', '审判长张三，身份证号 ' + ID_OTHER + '，主持本案庭审。')))
        first = entity_of(receipt, 'd1', '张三')
        second = entity_of(receipt, 'd2', '张三')
        self.assertEqual(len(first['mentionIds']), 1)
        self.assertEqual(len(second['mentionIds']), 1)
        self.assertNotEqual(first['token'], second['token'])
        self.assertEqual(first['basis'], 'anchor')
        self.assertTrue(receipt['resolved'])
        self.assertEqual(receipt['conflicts'], [])

    def test_one_person_mentioned_twice_with_one_id_is_one_entity(self):
        receipt = resolve((('d1', '原告张三，身份证号 ' + ID_CHEN + '。'),
                           ('d2', '证人张三，身份证号 ' + ID_CHEN + '。')))
        self.assertEqual(len(entity_of(receipt, 'd1', '张三')['mentionIds']), 2)
        self.assertEqual(entity_of(receipt, 'd1', '张三')['documentIds'], ['d1', 'd2'])
        self.assertEqual(receipt['stats']['unifiedEntityCount'], 2)  # name and id_card

    def test_an_unanchored_mention_joins_the_one_compatible_candidate(self):
        receipt = resolve((('d1', '原告张三，身份证号 ' + ID_CHEN + '。'),
                           ('d2', '被告李四的委托诉讼代理人张三，其结算账号为 ' + ACCOUNT + '。')))
        self.assertEqual(entity_of(receipt, 'd1', '张三')['entityId'],
                         entity_of(receipt, 'd2', '张三')['entityId'])
        self.assertEqual(len(entity_of(receipt, 'd1', '张三')['mentionIds']), 2)

    def test_the_rules_over_capture_does_not_split_one_person_in_two(self):
        # `证人张三出庭作证` is read as `张三出`: the T05.3 rule takes one extra
        # character rather than cut a name.  One person, two spellings, one token.
        receipt = resolve((('d1', '原告张三，住广东省深圳市南山区科技园路 1 号。'),
                           ('d2', '证人张三出庭作证。')))
        entity = entity_of(receipt, 'd1', '张三')
        self.assertEqual(entity['entityId'], entity_of(receipt, 'd2', '张三出')['entityId'])
        self.assertEqual(entity['surfaceForms'], ['张三', '张三出'])
        self.assertEqual(receipt['stats']['byCategory']['name'], 1)

    def test_a_different_surname_is_never_related(self):
        receipt = resolve((('d1', '原告张三，到庭。'), ('d2', '证人张四，到庭。')))
        self.assertNotEqual(entity_of(receipt, 'd1', '张三')['entityId'],
                            entity_of(receipt, 'd2', '张四')['entityId'])

    def test_a_compound_surname_alone_never_relates_two_people(self):
        receipt = resolve((('d1', '原告欧阳锋，到庭。'), ('d2', '证人欧阳明，到庭。')))
        self.assertNotEqual(entity_of(receipt, 'd1', '欧阳锋')['entityId'],
                            entity_of(receipt, 'd2', '欧阳明')['entityId'])

    def test_two_surnames_that_differ_after_the_first_character_never_relate(self):
        receipt = resolve((('d1', '原告张丰，到庭。'), ('d2', '证人张明，到庭。')))
        self.assertNotEqual(entity_of(receipt, 'd1', '张丰')['entityId'],
                            entity_of(receipt, 'd2', '张明')['entityId'])


class AnchoringTests(unittest.TestCase):
    """Only a resident ID anchors - see the module docstring and `_compatible`."""

    def test_an_account_next_to_a_name_does_not_anchor_it(self):
        receipt = resolve((('d1', '原告张三，其结算账号为 ' + ACCOUNT + '。'),))
        self.assertEqual(entity_of(receipt, 'd1', '张三')['basis'], 'surface')

    def test_a_phone_next_to_a_name_does_not_anchor_it(self):
        receipt = resolve((('d1', '原告张三，联系电话 13800138000。'),))
        self.assertEqual(entity_of(receipt, 'd1', '张三')['basis'], 'surface')

    def test_an_identifier_in_another_sentence_does_not_anchor(self):
        receipt = resolve((('d1', '被告人张三。身份证号 ' + ID_CHEN + '。'),))
        self.assertEqual(entity_of(receipt, 'd1', '张三')['basis'], 'surface')

    def test_a_comma_does_not_end_the_search_window(self):
        # The identifiers of one person are listed inside one sentence.
        receipt = resolve((('d1', '被告人张三，男，1985 年生，身份证号 ' + ID_CHEN + '。'),))
        self.assertEqual(entity_of(receipt, 'd1', '张三')['basis'], 'anchor')

    def test_an_identifier_belongs_to_the_nearest_name_only(self):
        receipt = resolve((('d1', '被告人张三，被害人李四，其身份证号为 ' + ID_CHEN + '。'),))
        self.assertEqual(entity_of(receipt, 'd1', '李四')['basis'], 'anchor')
        self.assertEqual(entity_of(receipt, 'd1', '张三')['basis'], 'surface')

    def test_a_damaged_identifier_does_not_anchor(self):
        receipt = resolve((('d1', '被告人张三，身份证号 ' + ID_DAMAGED + '。'),))
        self.assertFalse(finding_of(receipt, 'd1', ID_DAMAGED)['verified'])
        self.assertEqual(entity_of(receipt, 'd1', '张三')['basis'], 'surface')

    def test_a_distant_identifier_does_not_anchor(self):
        filler = '男，' * (resolution.ANCHOR_MAX_GAP // 2 + 2)
        receipt = resolve((('d1', '被告人张三，' + filler + '身份证号 ' + ID_CHEN + '。'),))
        self.assertEqual(entity_of(receipt, 'd1', '张三')['basis'], 'surface')


class ConflictTests(unittest.TestCase):
    pairs = (('c1', '被告人张三，身份证号 ' + ID_CHEN + '。'),
             ('c2', '被害人张三，身份证号为 ' + ID_OTHER + '。'),
             ('c3', '另有证人张三到庭陈述。'))

    def test_an_unattributable_mention_is_escalated_not_guessed(self):
        receipt = resolve(self.pairs)
        self.assertFalse(receipt['resolved'])
        self.assertEqual(receipt['stats']['conflictCount'], 1)
        self.assertEqual(receipt['stats']['unresolvedMentionCount'], 1)
        stray = finding_of(receipt, 'c3', '张三到')
        self.assertIsNone(stray['entityId'])
        self.assertIsNone(stray['suggestedToken'])
        self.assertEqual(len(receipt['conflicts'][0]['candidateGroups']), 2)
        self.assertIn(receipt['conflicts'][0]['kind'], resolution.CONFLICT_KINDS)

    def test_the_two_identified_people_are_still_separated(self):
        receipt = resolve(self.pairs)
        self.assertNotEqual(entity_of(receipt, 'c1', '张三')['entityId'],
                            entity_of(receipt, 'c2', '张三')['entityId'])

    def test_an_unresolved_case_refuses_to_produce_output(self):
        receipt = resolve(self.pairs)
        with self.assertRaises(resolution.ResolutionError) as caught:
            resolution.redacted_case(documents(*self.pairs), receipt)
        self.assertEqual(caught.exception.code, 'SENSITIVE_RESOLUTION_INCOMPLETE')

    def test_a_conflict_reasons_without_quoting_any_surface_string(self):
        receipt = resolve(self.pairs)
        reason = receipt['conflicts'][0]['reason']
        self.assertTrue(reason)
        for entity in receipt['entities']:
            for form in entity['surfaceForms']:
                self.assertNotIn(form, reason)


class DecisionTests(unittest.TestCase):
    pairs = ConflictTests.pairs
    good = ({'kind': 'partition', 'clusters': [['c1:3'], ['c2:3', 'c3:4']]},)

    def test_a_decision_places_the_mention_and_resolves_the_case(self):
        receipt = resolve(self.pairs, self.good)
        self.assertTrue(receipt['resolved'])
        self.assertEqual(receipt['conflicts'], [])
        entity = entity_of(receipt, 'c2', '张三')
        self.assertEqual(len(entity['mentionIds']), 2)
        self.assertEqual(entity['basis'], 'decision')
        self.assertEqual(entity['documentIds'], ['c2', 'c3'])
        self.assertEqual(entity_of(receipt, 'c1', '张三')['basis'], 'decision')

    def test_the_receipt_records_what_the_lawyer_asserted(self):
        receipt = resolve(self.pairs, self.good)
        self.assertEqual(len(receipt['decisions']), 1)
        self.assertEqual(receipt['decisions'][0]['kind'], 'partition')
        self.assertEqual(sorted(receipt['decisions'][0]['mentionIds']), ['c1:3', 'c2:3', 'c3:4'])
        self.assertEqual(receipt['stats']['decisionCount'], 1)

    def test_a_resolved_case_redacts_and_leaves_no_residue(self):
        receipt = resolve(self.pairs, self.good)
        redacted = resolution.redacted_case(documents(*self.pairs), receipt)
        self.assertEqual(redacted[2]['text'], '另有证人【姓名2】庭陈述。')
        for entry in redacted:
            self.assertEqual(sensitive.scan(entry['text'], policy())['stats']['findingCount'], 0)

    def test_a_decision_may_override_identifier_evidence(self):
        # The lawyer may know the two numbers are one person.  Overriding the
        # anchor is the point of a decision, and the receipt says so by basis.
        split = (('b1', '被告人张三，身份证号 ' + ID_CHEN + '。'),
                 ('b2', '审判长张三，身份证号 ' + ID_OTHER + '。'))
        merged = ({'kind': 'partition', 'clusters': [['b1:3', 'b2:3']]},)
        receipt = resolve(split, merged)
        entity = entity_of(receipt, 'b1', '张三')
        self.assertEqual(len(entity['mentionIds']), 2)
        self.assertEqual(entity['basis'], 'decision')
        self.assertEqual(entity['documentIds'], ['b1', 'b2'])

    def test_an_insufficient_decision_leaves_the_case_unresolved(self):
        receipt = resolve(self.pairs, ({'kind': 'partition', 'clusters': [['c1:3']]},))
        self.assertFalse(receipt['resolved'])
        self.assertEqual(receipt['stats']['unresolvedMentionCount'], 1)

    def test_a_partial_decision_keeps_the_automatic_placement(self):
        # `c1:3` is detached from nothing, so the other two keep the identifier
        # clustering the engine produced rather than being erased by the decision.
        receipt = resolve((('d1', '原告张三，身份证号 ' + ID_CHEN + '。'),
                           ('d2', '证人张三，身份证号 ' + ID_CHEN + '。'),
                           ('d3', '被告李四，到庭。')),
                          ({'kind': 'partition', 'clusters': [['d3:2']]},))
        self.assertEqual(len(entity_of(receipt, 'd1', '张三')['mentionIds']), 2)
        self.assertEqual(entity_of(receipt, 'd1', '张三')['basis'], 'anchor')
        self.assertEqual(entity_of(receipt, 'd3', '李四')['basis'], 'decision')

    def test_decisions_are_refused_by_name_rather_than_guessed(self):
        cases = (
            ('SENSITIVE_RESOLUTION_DECISION_UNKNOWN', ({'kind': 'partition', 'clusters': [['c1:3', 'nope:1']]},)),
            ('SENSITIVE_RESOLUTION_DECISION_INVALID', ({'kind': 'partition', 'clusters': [['c1:3', 'c1:11']]},)),
            ('SENSITIVE_RESOLUTION_DECISION_INVALID', ({'kind': 'partition', 'clusters': [['c1:3'], ['c1:3']]},)),
            ('SENSITIVE_RESOLUTION_DECISION_INVALID', ({'kind': 'partition', 'clusters': [['c1:11'], ['c2:12']]},)),
            ('SENSITIVE_RESOLUTION_DECISION_INVALID', ({'kind': 'merge', 'clusters': [['c1:3']]},)),
            ('SENSITIVE_RESOLUTION_DECISION_INVALID', ({'kind': 'partition', 'clusters': []},)),
            ('SENSITIVE_RESOLUTION_DECISION_INVALID', ({'kind': 'partition', 'clusters': [['c1:3'], []]},)),
            ('SENSITIVE_RESOLUTION_DECISION_INVALID', ({'kind': 'partition'},)),
            ('SENSITIVE_RESOLUTION_DECISION_INVALID', ({'clusters': [['c1:3']]},)),
            ('SENSITIVE_RESOLUTION_DECISION_CONFLICT',
             ({'kind': 'partition', 'clusters': [['c1:3']]}, {'kind': 'partition', 'clusters': [['c2:3']]})),
        )
        for code, decisions in cases:
            with self.assertRaises(resolution.ResolutionError, msg=code) as caught:
                resolve(self.pairs, decisions)
            self.assertEqual(caught.exception.code, code)

    def test_no_decision_is_the_same_as_no_change(self):
        with_decisions = resolve(self.pairs, ())
        self.assertEqual(with_decisions['stats']['decisionCount'], 0)
        self.assertEqual(with_decisions['decisions'], [])

    def test_decisions_must_be_a_sequence(self):
        with self.assertRaises(resolution.ResolutionError) as caught:
            resolution.resolve(documents(*self.pairs), policy(), {'kind': 'partition'})
        self.assertEqual(caught.exception.code, 'SENSITIVE_RESOLUTION_DECISION_INVALID')


class LargeCaseTests(unittest.TestCase):
    def test_all_categories_scan_resolve_review_and_decide_above_old_limits(self):
        clause = '被告人张三，身份证号 %s。联系电话 138 0013 8000。' % ID_CHEN
        text = clause * 2_100
        receipt = sensitive.scan(text, policy())
        self.assertEqual(len(receipt['enabled']), 12)
        self.assertEqual(receipt['stats']['findingCount'], 6_300)
        self.assertGreater(len(json.dumps(receipt, ensure_ascii=False).encode('utf-8')), 1_048_576)

        resolved = resolve((('d1', text), ('d2', clause)))
        self.assertEqual(resolved['stats']['mentionCount'], 6_303)
        self.assertEqual(resolved['stats']['unifiedEntityCount'], 3)
        self.assertEqual(resolved['stats']['basisCounts']['anchor'], 1)
        listing = review.findings_list(resolved)
        self.assertEqual(listing['stats']['rowCount'], 6_303)
        row = listing['rows'][-1]
        salt = 'synthetic-large-review'
        journal = decisions.new_journal(resolution.RESOLUTION_VERSION, salt)
        journal = decisions.decide(journal, listing, salt, row['rowId'], 'confirm',
                                   'reviewer', '2026-12-07T00:00:00Z')
        replayed = decisions.replay(journal, listing, salt)
        self.assertEqual(replayed['entries'][-1]['state'], 'confirm')

    def test_case_budget_exceeds_one_document_budget(self):
        self.assertEqual(resolution.MAX_MENTIONS, 100_000)
        self.assertEqual(review.MAX_ROWS, resolution.MAX_MENTIONS)
        self.assertEqual(decisions.MAX_RECORDS, review.MAX_ROWS)
        text = '13800138000；' * 10_001
        result = resolve((('d1', text), ('d2', text)), enabled=['phone'])
        self.assertEqual(review.findings_list(result)['stats']['rowCount'], 20_002)


class InputRefusalTests(unittest.TestCase):
    def test_unusable_case_input_is_refused(self):
        cases = (
            (([], policy()), 'SENSITIVE_RESOLUTION_INPUT_INVALID'),
            (([{'documentId': 'x1', 'text': '无。'}, {'documentId': 'x1', 'text': '无。'}], policy()),
             'SENSITIVE_RESOLUTION_INPUT_INVALID'),
            (([{'documentId': 'x1'}], policy()), 'SENSITIVE_RESOLUTION_INPUT_INVALID'),
            (([{'documentId': 'x1', 'text': 123}], policy()), 'SENSITIVE_RESOLUTION_INPUT_INVALID'),
            (([{'documentId': 'x:1', 'text': '无。'}], policy()), 'SENSITIVE_RESOLUTION_INPUT_INVALID'),
            (([{'documentId': 'x1', 'text': '无。', 'extra': 1}], policy()),
             'SENSITIVE_RESOLUTION_INPUT_INVALID'),
        )
        for arguments, code in cases:
            with self.assertRaises(resolution.ResolutionError, msg=code) as caught:
                resolution.resolve(*arguments)
            self.assertEqual(caught.exception.code, code)

    def test_too_many_documents_is_refused_not_truncated(self):
        many = documents(*[('d%d' % index, '无。') for index in range(resolution.MAX_DOCUMENTS + 1)])
        with self.assertRaises(resolution.ResolutionError) as caught:
            resolution.resolve(many, policy())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RESOLUTION_LIMIT_EXCEEDED')

    def test_too_many_mentions_is_refused_not_truncated(self):
        with patch.object(resolution, 'MAX_MENTIONS', 1):
            with self.assertRaises(resolution.ResolutionError) as caught:
                resolve((('d1', '原告张三，到庭。'), ('d2', '被告李四，到庭。')))
            self.assertEqual(caught.exception.code, 'SENSITIVE_RESOLUTION_LIMIT_EXCEEDED')

    def test_too_many_conflict_references_are_refused_not_truncated(self):
        pairs = (('d1', '被告人张三，身份证号 %s。' % ID_CHEN),
                 ('d2', '被害人张三，身份证号 %s。' % ID_OTHER),
                 ('d3', '另有证人张三到庭陈述。'))
        self.assertEqual(len(resolve(pairs)['conflicts'][0]['candidateGroups']), 2)
        with patch.object(resolution, 'MAX_CONFLICT_REFERENCES', 1):
            with self.assertRaises(resolution.ResolutionError) as caught:
                resolve(pairs)
        self.assertEqual(caught.exception.code, 'SENSITIVE_RESOLUTION_LIMIT_EXCEEDED')

    def test_the_policy_is_resolved_by_the_same_rule_as_the_scanner(self):
        with self.assertRaises(categories.CategoryError) as caught:
            resolution.resolve(documents(('x1', '无。')), {'enabled': []})
        self.assertEqual(caught.exception.code, 'SENSITIVE_POLICY_EMPTY')
        with self.assertRaises(categories.CategoryError) as caught:
            resolution.resolve(documents(('x1', '无。')), {'enabled': ['nope']})
        self.assertEqual(caught.exception.code, 'SENSITIVE_CATEGORY_UNKNOWN')

    def test_a_policy_that_is_not_a_policy_is_refused_by_the_category_layer(self):
        # The split is by *which* input is wrong, not by which layer complains: a
        # malformed case is `ResolutionError`, a malformed policy is
        # `CategoryError`.  Keeping one policy vocabulary across `scan` and
        # `resolve` is what lets the interface surface a policy mistake the same
        # way whichever entry point the lawyer reached it through.
        for bad in (object(), None, ['name'], {'enabled': 'name'}):
            with self.assertRaises(categories.CategoryError, msg=repr(bad)) as caught:
                resolution.resolve(documents(('x1', '无。')), bad)
            self.assertEqual(caught.exception.code, 'SENSITIVE_POLICY_INVALID')

    def test_the_resolved_policy_is_recorded_on_the_receipt(self):
        receipt = resolve((('d1', '原告张三，到庭。'),), enabled=['name'])
        self.assertEqual(receipt['enabled'], ['name'])
        self.assertEqual(receipt['ruleSetVersion'], sensitive.RULE_SET_VERSION)
        self.assertEqual(receipt['policyVersion'], sensitive.POLICY_VERSION)
        self.assertEqual([entity['categoryId'] for entity in receipt['entities']], ['name'])


class RedactionGuardTests(unittest.TestCase):
    pairs = ConflictTests.pairs
    good = DecisionTests.good

    def test_a_receipt_that_did_not_come_from_this_version_is_refused(self):
        receipt = resolve(self.pairs, self.good)
        for broken in ({}, {'resolutionVersion': 'sensitive-resolution-v0', 'resolved': True},
                       dict(receipt, resolutionVersion='sensitive-resolution-v0')):
            with self.assertRaises(resolution.ResolutionError):
                resolution.redacted_case(documents(*self.pairs), broken)

    def test_a_receipt_that_forgot_its_documents_is_refused(self):
        receipt = resolve(self.pairs, self.good)
        with self.assertRaises(resolution.ResolutionError):
            resolution.redacted_case(documents(*self.pairs), dict(receipt, documents=[]))

    def test_markings_that_disagree_with_the_text_are_refused(self):
        receipt = resolve(self.pairs, self.good)
        tampered = dict(receipt, documents=[dict(receipt['documents'][0]),
                                            dict(receipt['documents'][1]),
                                            dict(receipt['documents'][2])])
        tampered['documents'][2] = dict(tampered['documents'][2],
                                        findings=[dict(tampered['documents'][2]['findings'][0], start=10)])
        with self.assertRaises(resolution.ResolutionError):
            resolution.redacted_case(documents(*self.pairs), tampered)


class ContractTests(unittest.TestCase):
    def test_every_selectable_category_has_a_resolution_rule(self):
        self.assertEqual(frozenset(resolution.LINKED_CATEGORIES),
                         frozenset(sensitive.IMPLEMENTED_IDS))
        self.assertEqual(frozenset(resolution.IDENTITY_CATEGORIES) | frozenset(resolution.AMBIGUOUS_CATEGORIES),
                         frozenset(sensitive.IMPLEMENTED_IDS))
        self.assertEqual(frozenset(resolution.IDENTITY_CATEGORIES) & frozenset(resolution.AMBIGUOUS_CATEGORIES),
                         frozenset())

    def test_the_contract_reports_the_layer_sown_vocabulary(self):
        contract = resolution.contract()
        self.assertEqual(contract['resolutionVersion'], resolution.RESOLUTION_VERSION)
        self.assertEqual(contract['ruleSetVersion'], categories.RULE_SET_VERSION)
        self.assertEqual(contract['codes'], list(resolution.ResolutionError.CODES))
        self.assertEqual(contract['bases'], sorted(resolution.BASES))
        self.assertEqual(contract['outcomes'], sorted(resolution.OUTCOMES))
        self.assertEqual(contract['conflictKinds'], sorted(resolution.CONFLICT_KINDS))
        self.assertEqual(contract['decisionKinds'], sorted(resolution.DECISION_KINDS))
        self.assertEqual(contract['anchorCategoryIds'], list(resolution.ANCHOR_CATEGORIES))
        self.assertEqual(contract['segmentBreaks'], list(resolution.SEGMENT_BREAKS))

    def test_every_reported_basis_and_outcome_is_in_the_vocabulary(self):
        receipt = resolve((('d1', '原告张三，身份证号 ' + ID_CHEN + '。'),
                           ('d2', '被告李四，到庭。')))
        for entity in receipt['entities']:
            self.assertIn(entity['basis'], resolution.BASES)
        for group in receipt['groups']:
            self.assertIn(group['outcome'], resolution.OUTCOMES)

    def test_a_reported_conflict_kind_is_in_the_vocabulary(self):
        receipt = resolve(ConflictTests.pairs)
        self.assertTrue(receipt['conflicts'])
        for conflict in receipt['conflicts']:
            self.assertIn(conflict['kind'], resolution.CONFLICT_KINDS)

    def test_public_exports_are_wired(self):
        self.assertIs(sensitive.resolve, resolution.resolve)
        self.assertIs(sensitive.redacted_case, resolution.redacted_case)
        self.assertEqual(sensitive.RESOLUTION_CODES, resolution.ResolutionError.CODES)
        self.assertEqual(sensitive.resolution_contract(), resolution.contract())


if __name__ == '__main__':
    unittest.main()

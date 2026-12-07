"""The lawyer's findings list (T06.1), by contract.

Two claims carry the task, and each is asserted on the engine's own output rather
than restated in prose.

**the list is a projection, and a projection loses nothing.**  One row per
occurrence, in the receipt's own order, so the count on the screen equals the
receipt's own `mentionCount`.  `ProjectionTests` pins that equality against a
receipt the engine just produced, which is what makes "a finding can never be
dropped on the way to the screen" a measurement instead of an intention.

**a filter may not hide what still awaits a decision.**  The risk level of a row
is derived - unplaced means waiting for a decision, a failed integrity check
means waiting for a human to read it, everything else is verified - and the
visible list is the matches *union* the rows awaiting confirmation.  The sharp
tests are the two that a filter is most tempted to break: a demoted bank card
under "show me only verified rows", and an unplaced name in a document that a
file filter did not select.  `FilterTests` sweeps the selectors a small case
admits exhaustively instead of testing one example, and recomputes the expected
union here rather than reading the implementation's counters back.
"""
from pathlib import Path
import itertools
import sys
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core import sensitive  # noqa: E402
from desensitizer_core.sensitive import review  # noqa: E402

ALL = list(sensitive.IMPLEMENTED_IDS)
ID_CHEN = '110101198503050039'
ID_OTHER = '110101199003070011'
# A grouped bank card whose check character does not hold: T05.2 keeps it as
# `grouped-unverified` instead of deleting it, so it is the one shape of row that
# reaches this layer as "doubtful but reported".
CARD_DEMOTED = '6222 0202 0000 0000'
# A name occurrence no identifier speaks for, in a case that already has two
# separated candidates: the engine abstains and the case stays unresolved.
UNPLACED = [('w1', '被告人张三，身份证号 %s。' % ID_CHEN),
            ('w2', '被害人张三，身份证号为 %s。' % ID_OTHER),
            ('w3', '另有证人张三到庭陈述。')]


def policy(enabled=ALL):
    return {'policyVersion': sensitive.POLICY_VERSION, 'enabled': list(enabled)}


def documents(*pairs):
    return [{'documentId': document_id, 'text': text} for document_id, text in pairs]


def listing_for(*pairs):
    return review.findings_list(sensitive.resolve(documents(*pairs), policy()))


def awaiting(row):
    """The independent reading of "still needs a person": not verified."""
    return row['risk'] != 'verified'


class ProjectionTests(unittest.TestCase):
    def test_one_row_per_occurrence_and_the_counts_agree(self):
        for pairs in ([('a1', '原告李四，身份证号 %s，到庭。' % ID_CHEN)],
                      UNPLACED,
                      [('c1', '涉案卡号为 %s，开户行为某支行。' % CARD_DEMOTED)]):
            receipt = sensitive.resolve(documents(*pairs), policy())
            listing = review.findings_list(receipt)
            self.assertEqual(listing['stats']['rowCount'], receipt['stats']['mentionCount'])
            self.assertEqual(len(listing['rows']), receipt['stats']['mentionCount'])
            self.assertEqual(len({row['rowId'] for row in listing['rows']}), len(listing['rows']))

    def test_rows_keep_the_receipt_order(self):
        listing = listing_for(*UNPLACED)
        positions = [(row['documentId'], row['start']) for row in listing['rows']]
        self.assertEqual(positions, sorted(positions))
        self.assertEqual([row['documentId'] for row in listing['rows']],
                         ['w1', 'w1', 'w2', 'w2', 'w3'])

    def test_every_row_carries_the_finding_it_projects(self):
        listing = listing_for(*UNPLACED)
        for row in listing['rows']:
            self.assertEqual(row['length'], row['end'] - row['start'])
            self.assertTrue(row['text'])
            self.assertTrue(row['ruleId'])
            self.assertTrue(row['variant'])
            # A token and an entity travel together, because a row with one and
            # not the other could not be rendered honestly.
            self.assertEqual(row['entityId'] is None, row['suggestedToken'] is None)

    def test_a_document_with_no_findings_contributes_no_rows(self):
        listing = listing_for(('d1', '本院依法组成合议庭审理本案。'))
        self.assertEqual(listing['stats']['rowCount'], 0)
        self.assertEqual(listing['stats']['documentCount'], 1)

    def test_risk_counts_are_the_rows_themselves(self):
        listing = listing_for(*UNPLACED)
        counted = {}
        for row in listing['rows']:
            counted[row['risk']] = counted.get(row['risk'], 0) + 1
        self.assertEqual(listing['stats']['riskCounts'], counted)
        self.assertEqual(listing['stats']['pendingCount'], sum(1 for row in listing['rows'] if awaiting(row)))


class RiskDerivationTests(unittest.TestCase):
    def test_a_demoted_card_awaits_confirmation(self):
        listing = listing_for(('v1', '涉案卡号为 %s，开户行为某支行。' % CARD_DEMOTED))
        self.assertEqual(len(listing['rows']), 1)
        row = listing['rows'][0]
        self.assertFalse(row['verified'])
        self.assertEqual(row['risk'], 'unverified')

    def test_an_unplaced_name_waits_for_a_decision(self):
        receipt = sensitive.resolve(documents(*UNPLACED), policy())
        listing = review.findings_list(receipt)
        unplaced = [row for row in listing['rows'] if row['risk'] == 'pending-decision']
        self.assertTrue(unplaced)
        self.assertTrue(all(row['entityId'] is None and row['suggestedToken'] is None for row in unplaced))
        self.assertTrue(all(row['conflictIds'] for row in unplaced))
        # The derivation is not a coincidence of this corpus: the layer's
        # "needs a decision" count and the receipt's own unresolved count are the
        # same number.
        self.assertEqual(len(unplaced), receipt['stats']['unresolvedMentionCount'])

    def test_a_placed_verified_row_is_verified(self):
        listing = listing_for(('x1', '原告李四，身份证号 %s，到庭。' % ID_CHEN))
        self.assertTrue(all(row['risk'] == 'verified' for row in listing['rows']))

    def test_only_a_waiting_row_carries_a_conflict(self):
        for pairs in (UNPLACED, (('x1', '原告李四，身份证号 %s，到庭。' % ID_CHEN),)):
            listing = listing_for(*pairs)
            for row in listing['rows']:
                self.assertEqual(row['risk'] == 'pending-decision', bool(row['conflictIds']))


class SelectionTests(unittest.TestCase):
    """Every selector a small case admits, against an oracle written here."""

    def _cases(self):
        return {'unplaced': listing_for(*UNPLACED),
                'cleared': listing_for(('x1', '原告李四，身份证号 %s，到庭。' % ID_CHEN)),
                'demoted': listing_for(('v1', '涉案卡号为 %s，开户行为某支行。' % CARD_DEMOTED))}

    @staticmethod
    def _oracle_matches(row, selector):
        for axis, field in (('risks', 'risk'), ('documentIds', 'documentId'), ('categoryIds', 'categoryId')):
            if axis in selector and row[field] not in selector[axis]:
                return False
        return True

    def _selectors(self, rows):
        documents = list(dict.fromkeys(row['documentId'] for row in rows))
        categories = list(dict.fromkeys(row['categoryId'] for row in rows))
        out = [{}]

        def subsets(values):
            return [list(combo) for size in range(1, len(values) + 1)
                    for combo in itertools.combinations(values, size)]

        for risks in subsets(list(review.RISKS)):
            out.append({'risks': risks})
            for document_set in subsets(documents):
                out.append({'risks': risks, 'documentIds': document_set})
            for category_set in subsets(categories):
                out.append({'risks': risks, 'categoryIds': category_set})
        for document_set in subsets(documents):
            out.append({'documentIds': document_set})
            for category_set in subsets(categories):
                out.append({'documentIds': document_set, 'categoryIds': category_set})
        for category_set in subsets(categories):
            out.append({'categoryIds': category_set})
        return out

    def test_every_selector_is_the_union_of_matches_and_waiting_rows(self):
        swept = 0
        for label, listing in self._cases().items():
            rows = listing['rows']
            if not rows:
                continue
            for selector in self._selectors(rows):
                swept += 1
                view = review.apply_filter(listing, selector)
                expected = [row['rowId'] for row in rows
                            if self._oracle_matches(row, selector) or awaiting(row)]
                self.assertEqual([row['rowId'] for row in view['rows']], expected,
                                 '%s %s' % (label, selector))
                stats = view['stats']
                self.assertEqual(stats['visibleCount'], len(expected))
                self.assertEqual(stats['matchedCount'],
                                 sum(1 for row in rows if self._oracle_matches(row, selector)))
                self.assertEqual(stats['hiddenCount'], len(rows) - len(expected))
                # The headline promise, restated from the oracle each time.
                self.assertEqual(stats['pendingVisibleCount'],
                                 sum(1 for row in rows if awaiting(row)))
                self.assertEqual(stats['pendingHiddenCount'], 0)
        self.assertGreater(swept, 30, '需要覆盖足够多的筛选条件，否则「未被隐藏」是空洞的')

    def test_a_filter_that_matches_nothing_still_shows_the_waiting_row(self):
        # The demoted card is the only row in its case and it is not verified, so
        # "show me only verified rows" matches nothing at all - and the list must
        # still not be empty.
        listing = self._cases()['demoted']
        view = review.apply_filter(listing, {'risks': ['verified']})
        waiting = [row for row in listing['rows'] if awaiting(row)]
        self.assertTrue(waiting)
        self.assertEqual(view['stats']['matchedCount'], 0)
        self.assertEqual({row['rowId'] for row in view['rows']}, {row['rowId'] for row in waiting})
        self.assertEqual(view['stats']['pinnedBySelectorCount'], len(waiting))
        # The same selector on a case with nothing awaiting may legitimately empty
        # the list: the promise is about rows that need a person, not about never
        # showing an empty list.
        cleared = self._cases()['cleared']
        self.assertEqual(review.apply_filter(cleared, {'risks': ['unverified']})['stats']['visibleCount'], 0)

    def test_a_deselected_document_keeps_its_waiting_row_on_screen(self):
        listing = self._cases()['unplaced']
        view = review.apply_filter(listing, {'documentIds': ['w1']})
        visible = {row['rowId'] for row in view['rows']}
        # w3 was not selected, and its occurrence is exactly the one no
        # identifier speaks for.
        self.assertTrue(any(row['documentId'] == 'w3' and row['rowId'] in visible for row in listing['rows']))
        self.assertEqual(view['stats']['pendingHiddenCount'], 0)
        self.assertLess(view['stats']['matchedCount'], view['stats']['rowCount'])

    def test_the_filter_really_filters(self):
        listing = self._cases()['cleared']
        view = review.apply_filter(listing, {'risks': ['pending-decision']})
        self.assertEqual(view['stats']['visibleCount'], 0)
        self.assertEqual(view['stats']['hiddenCount'], view['stats']['rowCount'])
        self.assertTrue(view['stats']['rowCount'])

    def test_an_unconstrained_selector_returns_the_whole_list(self):
        listing = self._cases()['unplaced']
        view = review.apply_filter(listing, {})
        self.assertTrue(view['unconstrained'])
        self.assertEqual(view['stats']['hiddenCount'], 0)
        self.assertEqual(view['selector'], {})

    def test_the_three_axes_are_independent(self):
        listing = self._cases()['unplaced']
        by_document = review.apply_filter(listing, {'documentIds': ['w1']})
        by_category = review.apply_filter(listing, {'categoryIds': ['id_card']})
        both = review.apply_filter(listing, {'documentIds': ['w1'], 'categoryIds': ['id_card']})
        self.assertLessEqual(both['stats']['matchedCount'], by_document['stats']['matchedCount'])
        self.assertLessEqual(both['stats']['matchedCount'], by_category['stats']['matchedCount'])
        self.assertTrue(both['stats']['matchedCount'])
        self.assertEqual(list(review.RISKS), ['pending-decision', 'unverified', 'verified'])
        self.assertEqual(list(review.FILTER_AXES), ['risk', 'document', 'category'])

    def test_the_selector_is_reported_in_the_cases_own_order(self):
        listing = self._cases()['unplaced']
        view = review.apply_filter(listing, {'documentIds': ['w2', 'w1'], 'risks': ['verified', 'unverified']})
        self.assertEqual(view['selector']['documentIds'], ['w1', 'w2'])
        self.assertEqual(view['selector']['risks'], ['unverified', 'verified'])


class RefusalTests(unittest.TestCase):
    def test_row_overflow_has_a_named_limit(self):
        resolved = sensitive.resolve(documents(('d1', '13800138000；13900139000。')), policy(['phone']))
        with patch.object(review, 'MAX_ROWS', 1):
            with self.assertRaises(review.ReviewError) as raised:
                review.findings_list(resolved)
        self.assertEqual(raised.exception.code, 'SENSITIVE_REVIEW_LIMIT_EXCEEDED')

    def setUp(self):
        self.listing = listing_for(*UNPLACED)

    def test_a_document_the_case_does_not_hold_is_refused(self):
        with self.assertRaises(review.ReviewError) as caught:
            review.apply_filter(self.listing, {'documentIds': ['nope']})
        self.assertEqual(caught.exception.code, 'SENSITIVE_REVIEW_FILTER_TARGET_UNKNOWN')

    def test_a_category_that_was_not_scanned_is_refused(self):
        with self.assertRaises(review.ReviewError) as caught:
            review.apply_filter(self.listing, {'categoryIds': ['court']})
        self.assertEqual(caught.exception.code, 'SENSITIVE_REVIEW_FILTER_TARGET_UNKNOWN')

    def test_a_present_axis_that_selects_nothing_is_refused(self):
        # `{'risks': []}` reads as "no filter" to a hurried reader and as "nothing
        # selected" to the code, and the two readings produce opposite lists.
        for selector in ({'risks': []}, {'documentIds': []}, {'categoryIds': []}):
            with self.assertRaises(review.ReviewError) as caught:
                review.apply_filter(self.listing, selector)
            self.assertEqual(caught.exception.code, 'SENSITIVE_REVIEW_FILTER_INVALID')

    def test_an_unknown_axis_is_refused_rather_than_ignored(self):
        with self.assertRaises(review.ReviewError) as caught:
            review.apply_filter(self.listing, {'files': ['w1']})
        self.assertEqual(caught.exception.code, 'SENSITIVE_REVIEW_FILTER_INVALID')

    def test_an_unknown_risk_or_a_duplicate_value_is_refused(self):
        for selector in ({'risks': ['unknown']}, {'risks': ['verified', 'verified']}):
            with self.assertRaises(review.ReviewError) as caught:
                review.apply_filter(self.listing, selector)
            self.assertEqual(caught.exception.code, 'SENSITIVE_REVIEW_FILTER_INVALID')

    def test_an_unusable_receipt_is_refused(self):
        for receipt in ({}, {'resolutionVersion': 'nope'}, None,
                        {'resolutionVersion': review.RESOLUTION_VERSION, 'documents': []}):
            with self.assertRaises(review.ReviewError) as caught:
                review.findings_list(receipt)
            self.assertEqual(caught.exception.code, 'SENSITIVE_REVIEW_INPUT_INVALID')

    def test_a_torn_token_pair_is_refused(self):
        receipt = {'resolutionVersion': review.RESOLUTION_VERSION, 'resolved': True, 'conflicts': [],
                   'documents': [{'documentId': 'z1', 'findings': [{
                       'mentionId': 'z1:0', 'categoryId': 'bank_card', 'ruleId': 'bank_card:plain',
                       'variant': 'plain', 'start': 0, 'end': 4, 'text': '1234',
                       'confidencePermille': 700, 'evidence': {}, 'verified': True,
                       'entityId': 'bank_card-1', 'suggestedToken': None}]}]}
        with self.assertRaises(review.ReviewError) as caught:
            review.findings_list(receipt)
        self.assertEqual(caught.exception.code, 'SENSITIVE_REVIEW_INPUT_INVALID')

    def test_every_code_is_reachable_and_has_one_entry(self):
        self.assertEqual(len(set(review.ReviewError.CODES)), len(review.ReviewError.CODES))
        # An unrecognised code falls back to the input refusal rather than
        # travelling as itself.
        self.assertEqual(review.ReviewError('NOPE').code, 'SENSITIVE_REVIEW_INPUT_INVALID')


class ContractTests(unittest.TestCase):
    def test_the_awaiting_levels_are_the_head_of_the_risk_vocabulary(self):
        # "Cannot be hidden" is then a consequence of the vocabulary rather than a
        # rule a renderer could forget.
        self.assertEqual(list(review.PENDING_RISKS), list(review.RISKS[:len(review.PENDING_RISKS)]))
        self.assertIn('verified', review.RISKS)
        self.assertNotIn('verified', review.PENDING_RISKS)

    def test_the_contract_names_the_axes_and_the_codes(self):
        contract = review.contract()
        self.assertEqual(contract['axes'], list(review.FILTER_AXES))
        self.assertEqual(contract['selectorKeys'], list(review.SELECTOR_KEYS))
        self.assertEqual(contract['codes'], list(review.ReviewError.CODES))
        self.assertEqual(contract['resolutionVersion'], review.RESOLUTION_VERSION)
        self.assertEqual(contract['pendingRisks'], list(review.PENDING_RISKS))


if __name__ == '__main__':
    unittest.main()

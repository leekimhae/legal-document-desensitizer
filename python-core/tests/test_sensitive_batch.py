"""Unit tests for batch review (`sensitive-batch-v1`, T06.4).

The acceptance's sweep measures what the task asks for; these pin the smaller
pieces it would be tedious to reach from there - the shape of a request, the two
ways a merge can be malformed, the identities a plan has to satisfy, and the
vocabulary each refusal code belongs to.

Two facts about this module shape every expectation below.  A request carries
**exactly** its five keys, so a call spelled with four is a refusal and not a
defaulted one; and a row is `undecided` until a record says otherwise, so a case
that has been listed but not decided has *every* row undecided - the number a
plan reports before is the whole case, not the number of rows the engine is
unsure about.
"""
import json
import copy
import sys
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core.sensitive import batch, decisions, review  # noqa: E402

FIXTURES = REPO / 'tests' / 'product' / 'fixtures'
SALT = 'synthetic-batch-salt-0001'
OTHER_SALT = 'synthetic-batch-salt-0002'
ACTOR = '刘律师'
AT = '2026-09-12T19:00:00Z'

# The case the sweep carries as well: three documents, seven occurrences, six of
# them verified and one left unplaced.
ROW_COUNT = 7
VERIFIED_COUNT = 6
UNPLACED = 'q3#q3:2'


def receipt():
    return json.loads((FIXTURES / 'batch-case-receipt.json').read_text(encoding='utf-8'))


def listing():
    return review.findings_list(receipt())


def request(**overrides):
    """A well-formed request, so every test below differs in one thing only."""
    base = {'kind': 'replace', 'method': 'confirm', 'axis': 'row',
            'values': ['q1#q1:3'], 'token': None}
    base.update(overrides)
    return base


def confirm_all_verified(**overrides):
    return request(axis='risk', values=['verified'], **overrides)


class Fixture:
    """The case, the two journals, and a helper that plans against them."""

    def __init__(self):
        self.listing = listing()
        self.rows = self.listing['rows']
        self.trail = decisions.new_journal(self.listing['resolutionVersion'], SALT)
        self.ledger = batch.new_batch_journal(self.listing['resolutionVersion'], SALT)

    def row(self, index):
        return self.rows[index]['rowId']

    def plan(self, raw):
        return batch.plan_batch(self.listing, self.trail, self.ledger, raw, SALT)

    def apply(self, raw):
        plan = self.plan(raw)
        result = batch.confirm_batch(self.listing, self.trail, self.ledger, raw, plan['scopeDigest'],
                                     ACTOR, AT, SALT)
        self.trail, self.ledger = result['decisions'], result['batches']
        return result['applied']

    def refuse(self, raw):
        try:
            self.plan(raw)
        except batch.BatchError as error:
            return error.code
        return None


class RequestTests(unittest.TestCase):
    def setUp(self):
        self.case = Fixture()

    def test_a_request_carries_exactly_its_own_keys(self):
        # Four keys is not a request with a defaulted fifth: it is a different
        # question, and answering it with an act is the failure this refuses.
        self.assertEqual(self.case.refuse({'kind': 'replace', 'method': 'confirm', 'axis': 'row',
                                           'values': [self.case.row(0)]}),
                         'SENSITIVE_BATCH_INPUT_INVALID')

    def test_an_unknown_act_and_an_unknown_method_are_one_refusal(self):
        self.assertEqual(self.case.refuse(request(kind='purge')), 'SENSITIVE_BATCH_KIND_INVALID')
        self.assertEqual(self.case.refuse(request(method='purge', token=None)),
                         'SENSITIVE_BATCH_KIND_INVALID')

    def test_an_unknown_axis_is_its_own_refusal(self):
        self.assertEqual(self.case.refuse(request(axis='colour', values=['red'])),
                         'SENSITIVE_BATCH_AXIS_INVALID')

    def test_a_present_axis_must_name_at_least_one_value(self):
        self.assertEqual(self.case.refuse(request(values=[])), 'SENSITIVE_BATCH_INPUT_INVALID')

    def test_a_repeated_value_is_refused_rather_than_de_duplicated(self):
        self.assertEqual(self.case.refuse(request(values=[self.case.row(0), self.case.row(0)])),
                         'SENSITIVE_BATCH_INPUT_INVALID')

    def test_a_token_belongs_exactly_to_the_method_that_names_one(self):
        self.assertEqual(self.case.refuse(request(token='【姓名1】')), 'SENSITIVE_BATCH_TOKEN_INVALID')
        self.assertEqual(self.case.refuse(request(method='token', token=None)),
                         'SENSITIVE_BATCH_TOKEN_INVALID')
        self.assertEqual(self.case.refuse(request(method='token', token='nonsense')),
                         'SENSITIVE_BATCH_TOKEN_INVALID')

    def test_a_merge_of_one_entity_with_itself_is_not_a_merge(self):
        self.assertEqual(self.case.refuse({'kind': 'merge', 'method': 'token', 'axis': 'entity',
                                           'values': [self.case.rows[0]['entityId']],
                                           'token': '【姓名1】'}),
                         'SENSITIVE_BATCH_MERGE_INCOMPLETE')

    def test_a_merge_may_not_accept_the_engine_suggestions(self):
        # Accepting each side's suggestion would leave two entities with two
        # tokens while the act calls them one person.
        self.assertEqual(self.case.refuse({'kind': 'merge', 'method': 'confirm', 'axis': 'entity',
                                           'values': ['name-1', 'name-2'], 'token': None}),
                         'SENSITIVE_BATCH_MERGE_INCOMPLETE')

    def test_a_merge_selects_by_entity_only(self):
        self.assertEqual(self.case.refuse({'kind': 'merge', 'method': 'token', 'axis': 'category',
                                           'values': ['name', 'phone'], 'token': '【姓名1】'}),
                         'SENSITIVE_BATCH_MERGE_INCOMPLETE')


class SelectionTests(unittest.TestCase):
    def test_three_confirmed_aliases_and_later_merge_of_an_existing_group(self):
        case = Fixture()
        ordinals = [1, 2, 3, 1, 2, 4, 4]
        for row, ordinal in zip(case.rows, ordinals):
            row.update(categoryId='organization', entityId=f'organization-{ordinal}',
                       suggestedToken=f'【企业{ordinal}】', text=f'合成企业{ordinal}')
        case.apply(request(axis='category', values=['organization']))
        def combine(ids, token):
            return case.apply(request(kind='merge', method='token', axis='entity',
                                      values=[f'organization-{i}' for i in ids], token=token))
        self.assertEqual(combine([2, 1, 3], '【客户88】')['selectedCount'], 5)
        self.assertEqual(len(case.ledger['records']), 2)
        self.assertEqual(combine([4, 1], '【企业4】')['selectedCount'], 7)
        self.assertEqual(len(set(e['token'] for e in decisions.replay(
            case.trail, case.listing, SALT)['entries'])), 1)
        self.assertEqual(batch.replay_batches(case.ledger, case.trail)['mergedGroups'],
                         [{'into': 'organization-4', 'from': [f'organization-{i}' for i in range(1, 5)]}])

    def setUp(self):
        self.case = Fixture()

    def test_a_target_the_case_does_not_have_is_refused_by_name(self):
        self.assertEqual(self.case.refuse(request(axis='entity', values=['zz-9'])),
                         'SENSITIVE_BATCH_TARGET_UNKNOWN')
        self.assertEqual(self.case.refuse(request(axis='document', values=['zz'])),
                         'SENSITIVE_BATCH_TARGET_UNKNOWN')
        self.assertEqual(self.case.refuse(request(axis='row', values=['q1#q1:99'])),
                         'SENSITIVE_BATCH_TARGET_UNKNOWN')

    def test_a_level_with_no_occurrence_is_an_empty_selection_not_an_unknown_target(self):
        # `unverified` is a level this case could have and does not; `red` is not
        # a level at all.  Collapsing the two would tell a lawyer "nothing here"
        # when the truth is "you asked for something that does not exist".
        self.assertEqual(self.case.refuse(request(axis='risk', values=['unverified'])),
                         'SENSITIVE_BATCH_SELECTION_EMPTY')
        self.assertEqual(self.case.refuse(request(axis='risk', values=['red'])),
                         'SENSITIVE_BATCH_INPUT_INVALID')

    def test_an_unplaced_occurrence_cannot_be_confirmed(self):
        # "Confirm" means the engine was right; where the engine said nothing
        # there is nothing to accept, and treating it as "keep" is the collapse
        # the per-row vocabulary refuses.
        unplaced = next(row for row in self.case.rows if row['entityId'] is None)
        self.assertEqual(unplaced['rowId'], UNPLACED)
        self.assertEqual(self.case.refuse(request(values=[unplaced['rowId']])),
                         'SENSITIVE_BATCH_UNPLACED_SELECTED')
        # Naming a token for it is a different act, and a legal one.
        self.assertIsNotNone(self.case.plan(request(method='token', values=[unplaced['rowId']],
                                                    token='【姓名3】')))

    def test_matched_and_changed_are_counted_apart(self):
        plan = self.case.apply(request(method='token', axis='entity', values=['name-1'],
                                       token='【姓名9】'))
        again = self.case.plan(request(method='token', axis='entity', values=['name-1'],
                                       token='【姓名9】'))
        self.assertEqual((plan['selectedCount'], plan['affectedCount'], plan['unchangedCount']), (1, 1, 0))
        self.assertEqual((again['selectedCount'], again['affectedCount'], again['unchangedCount']), (1, 0, 1))
        self.assertEqual(again['unchanged'][0]['reason'], 'already-in-force')


class PlanTests(unittest.TestCase):
    def setUp(self):
        self.case = Fixture()

    def test_a_plan_is_an_enumeration_and_its_counts_are_its_lists_lengths(self):
        plan = self.case.plan(confirm_all_verified())
        self.assertEqual(plan['affectedCount'], len(plan['affected']))
        self.assertEqual(plan['unchangedCount'], len(plan['unchanged']))
        self.assertEqual(plan['selectedCount'], plan['affectedCount'] + plan['unchangedCount'])
        self.assertEqual(plan['selectedCount'], VERIFIED_COUNT)
        self.assertEqual([item['rowId'] for item in plan['affected']],
                         [row['rowId'] for row in self.case.rows if row['risk'] == 'verified'])

    def test_planning_writes_nothing(self):
        before = (decisions.encode(self.case.trail), batch.encode(self.case.ledger))
        self.case.plan(confirm_all_verified())
        self.assertEqual((decisions.encode(self.case.trail), batch.encode(self.case.ledger)), before)

    def test_the_scope_digest_covers_the_value_at_each_occurrence(self):
        plan = self.case.plan(request(method='token', token='【姓名9】'))
        self.assertEqual(plan['scopeDigest'], batch._scope_digest(plan['affected']))
        self.assertEqual(plan['affected'][0]['rowId'], self.case.rows[0]['rowId'])
        self.assertEqual(plan['affected'][0]['valueDigest'],
                         decisions.value_digest(SALT, self.case.rows[0]['categoryId'],
                                                self.case.rows[0]['text']))

    def test_edit_scope_changes_with_group_even_when_token_and_value_do_not(self):
        raw = request(method='token', token='【姓名9】')
        before = self.case.plan(raw)
        changed = copy.deepcopy(self.case.listing)
        extra = next(row for row in changed['rows'] if row['rowId'] == 'q2#q2:3')
        extra['entityId'] = 'name-1'
        extra['suggestedToken'] = self.case.rows[0]['suggestedToken']
        after = batch.plan_batch(changed, self.case.trail, self.case.ledger, raw, SALT)
        self.assertEqual(before['affected'][0]['valueDigest'], after['affected'][0]['valueDigest'])
        self.assertEqual(before['affected'][0]['nextToken'], after['affected'][0]['nextToken'])
        self.assertNotEqual(before['scopeDigest'], after['scopeDigest'])
        with self.assertRaises(batch.BatchError) as caught:
            batch.confirm_batch(changed, self.case.trail, self.case.ledger, raw,
                                before['scopeDigest'], ACTOR, AT, SALT)
        self.assertEqual(caught.exception.code, 'SENSITIVE_BATCH_SCOPE_STALE')

    def test_existing_batch_header_can_remain_on_v1_decision_reference(self):
        old = copy.deepcopy(self.case.ledger)
        old['decisionsVersion'] = decisions.LEGACY_DECISIONS_VERSION
        raw = request(method='token', token='【姓名9】')
        plan = batch.plan_batch(self.case.listing, self.case.trail, old, raw, SALT)
        applied = batch.confirm_batch(self.case.listing, self.case.trail, old, raw,
                                      plan['scopeDigest'], ACTOR, AT, SALT)
        self.assertEqual(applied['batches']['decisionsVersion'], decisions.LEGACY_DECISIONS_VERSION)
        self.assertEqual(applied['decisions']['decisionsVersion'], decisions.DECISIONS_VERSION)

    def test_a_plan_reports_whether_the_case_would_be_ready(self):
        # Every row is undecided until a record says otherwise, so the case is
        # blocked with all seven undecided, and confirming what the engine is
        # sure about leaves exactly the unplaced one.
        first = self.case.plan(confirm_all_verified())
        self.assertEqual(first['stateBefore'], 'blocked')
        self.assertEqual((first['undecidedBefore'], first['undecidedAfter']), (ROW_COUNT, 1))
        self.assertFalse(first['readyAfter'])

        self.case.apply(confirm_all_verified())
        last = self.case.plan(request(method='token', values=[UNPLACED], token='【姓名3】'))
        self.assertEqual(last['stateBefore'], 'blocked')
        self.assertEqual((last['undecidedBefore'], last['undecidedAfter']), (1, 0))
        self.assertTrue(last['readyAfter'])


class MergeTests(unittest.TestCase):
    def setUp(self):
        self.case = Fixture()

    def merge_request(self):
        return {'kind': 'merge', 'method': 'token', 'axis': 'entity',
                'values': ['name-1', 'name-2'], 'token': '【姓名1】'}

    def test_a_merge_leaves_every_row_of_both_entities_with_one_token(self):
        self.case.apply(self.merge_request())
        view = decisions.replay(self.case.trail, self.case.listing, SALT)
        entry_of = {entry['rowId']: entry for entry in view['entries']}
        merged = [row for row in self.case.rows if row['entityId'] in ('name-1', 'name-2')]
        self.assertEqual([row['rowId'] for row in merged], ['q1#q1:3', 'q2#q2:3'])
        self.assertEqual({entry_of[row['rowId']]['token'] for row in merged}, {'【姓名1】'})
        self.assertEqual({entry_of[row['rowId']]['state'] for row in merged}, {'edit'})

    def test_the_merge_map_is_derived_from_the_ledger_and_not_from_a_field(self):
        self.case.apply(self.merge_request())
        state = batch.replay_batches(self.case.ledger, self.case.trail)
        self.assertEqual(state['merges'], {'name-2': 'name-1'})
        self.assertEqual(state['mergedGroups'], [{'into': 'name-1', 'from': ['name-1', 'name-2']}])
        self.assertEqual(batch.canonical_entity(state['merges'], 'name-2'), 'name-1')

    def test_the_same_expansion_is_refused_without_the_declared_merge(self):
        plan = self.case.plan(self.merge_request())
        first, second = plan['affected'][0], plan['affected'][1]
        trail = decisions.decide(self.case.trail, self.case.listing, SALT, first['rowId'],
                                 first['nextKind'], ACTOR, AT, token=first['nextToken'])
        # The first record lands; the second is the one that would give one token
        # to two entities, and only the declaration makes it legal.
        self.assertEqual(len(trail['records']), 1)
        with self.assertRaises(decisions.DecisionError) as caught:
            decisions.decide(trail, self.case.listing, SALT, second['rowId'], 'edit',
                             ACTOR, AT, token='【姓名1】')
        self.assertEqual(caught.exception.code, 'SENSITIVE_DECISION_TOKEN_CONFLICT')

    def test_a_replace_may_not_do_what_a_merge_does(self):
        self.assertEqual(self.case.refuse({'kind': 'replace', 'method': 'token', 'axis': 'entity',
                                           'values': ['name-1', 'name-2'], 'token': '【姓名1】'}),
                         'SENSITIVE_BATCH_CONFLICT')

    def test_a_merge_across_different_categories_is_refused(self):
        by_category = {}
        for row in self.case.rows:
            if row.get('entityId') and row.get('categoryId'):
                by_category.setdefault(row['categoryId'], row['entityId'])
        self.assertGreaterEqual(len(by_category), 2)
        first, second = list(by_category.values())[:2]
        self.assertEqual(self.case.refuse({'kind': 'merge', 'method': 'token', 'axis': 'entity',
                                           'values': [first, second], 'token': '【姓名1】'}),
                         'SENSITIVE_BATCH_CONFLICT')

    def test_a_merge_of_a_merge_still_follows_the_chain(self):
        # A chain, not a hop: `name-3` is `name-2` is `name-1`, so every rule
        # that says "one token per entity" has to see all three as one.
        merges = {'name-2': 'name-1', 'name-3': 'name-2'}
        self.assertEqual(batch.canonical_entity(merges, 'name-3'), 'name-1')
        self.assertEqual(batch.canonical_entity(merges, 'name-2'), 'name-1')
        self.assertEqual(batch.canonical_entity(merges, 'name-1'), 'name-1')
        self.assertIsNone(batch.canonical_entity(merges, None))

    def test_a_cyclic_merge_map_is_refused(self):
        # A cycle is not a statement about anyone, and walking it would not
        # terminate; the decision layer refuses it as malformed input.
        with self.assertRaises(decisions.DecisionError) as caught:
            decisions.decide(self.case.trail, self.case.listing, SALT, self.case.row(0), 'keep',
                             ACTOR, AT, merges={'a': 'b', 'b': 'a'})
        self.assertEqual(caught.exception.code, 'SENSITIVE_DECISION_INPUT_INVALID')
        with self.assertRaises(batch.BatchError):
            batch.canonical_entity({'a': 'b', 'b': 'a'}, 'a')


class ScopeTests(unittest.TestCase):
    def setUp(self):
        self.case = Fixture()
        self.plan = self.case.plan(request(method='token', token='【姓名9】'))

    def test_a_confirmation_must_present_the_scope_it_was_shown(self):
        with self.assertRaises(batch.BatchError) as caught:
            batch.confirm_batch(self.case.listing, self.case.trail, self.case.ledger,
                                request(method='token', token='【姓名9】'), 'f' * 64, ACTOR, AT, SALT)
        self.assertEqual(caught.exception.code, 'SENSITIVE_BATCH_SCOPE_STALE')

    def test_a_scope_taken_against_another_state_is_refused(self):
        self.case.apply(request(method='token', token='【姓名9】'))
        with self.assertRaises(batch.BatchError) as caught:
            batch.confirm_batch(self.case.listing, self.case.trail, self.case.ledger,
                                request(method='token', token='【姓名9】'),
                                self.plan['scopeDigest'], ACTOR, AT, SALT)
        self.assertEqual(caught.exception.code, 'SENSITIVE_BATCH_SCOPE_STALE')

    def test_a_batch_that_changes_nothing_is_refused(self):
        # The digest is the *current* one, so this is not a stale scope: it is an
        # act whose scope no longer changes anything, and writing nothing while
        # reporting success is what must not happen.
        self.case.apply(request(method='token', token='【姓名9】'))
        plan = self.case.plan(request(method='token', token='【姓名9】'))
        self.assertEqual(plan['affectedCount'], 0)
        with self.assertRaises(batch.BatchError) as caught:
            batch.confirm_batch(self.case.listing, self.case.trail, self.case.ledger,
                                request(method='token', token='【姓名9】'),
                                plan['scopeDigest'], ACTOR, AT, SALT)
        self.assertEqual(caught.exception.code, 'SENSITIVE_BATCH_NO_EFFECT')

    def test_a_malformed_scope_digest_is_refused_before_the_plan_is_read(self):
        with self.assertRaises(batch.BatchError) as caught:
            batch.confirm_batch(self.case.listing, self.case.trail, self.case.ledger,
                                request(method='token', token='【姓名9】'), 'not-a-digest', ACTOR, AT, SALT)
        self.assertEqual(caught.exception.code, 'SENSITIVE_BATCH_INPUT_INVALID')

    def test_a_confirmation_needs_an_actor_and_a_clock_it_was_given(self):
        for actor, at in ((None, AT), (ACTOR, None), ('', AT), (ACTOR, 'yesterday')):
            with self.assertRaises(batch.BatchError) as caught:
                batch.confirm_batch(self.case.listing, self.case.trail, self.case.ledger,
                                    request(method='token', token='【姓名9】'),
                                    self.plan['scopeDigest'], actor, at, SALT)
            self.assertEqual(caught.exception.code, 'SENSITIVE_BATCH_INPUT_INVALID')


class LedgerTests(unittest.TestCase):
    def setUp(self):
        self.case = Fixture()
        self.case.apply(confirm_all_verified())

    def test_the_ledger_verifies_from_its_bytes_alone(self):
        encoded = batch.encode(self.case.ledger)
        self.assertEqual(batch.decode(encoded), self.case.ledger)
        self.assertEqual(batch.encode(batch.decode(encoded)), encoded)

    def test_a_batch_is_named_by_its_place_in_the_ledger(self):
        self.assertEqual([record['batchId'] for record in self.case.ledger['records']], ['batch-000001'])

    def test_an_act_that_changed_the_whole_case_keeps_the_whole_window(self):
        record = self.case.ledger['records'][0]
        self.assertEqual(record['kind'], 'replace')
        self.assertEqual(record['method'], 'confirm')
        self.assertEqual(record['axis'], 'risk')
        self.assertEqual(record['values'], ['verified'])
        self.assertIsNone(record['token'])
        self.assertEqual(record['affectedCount'], VERIFIED_COUNT)

    def test_a_ledger_names_the_decisions_it_produced(self):
        record = self.case.ledger['records'][0]
        window = self.case.trail['records'][record['decisionSeqFrom'] - 1:record['decisionSeqTo']]
        self.assertEqual(len(window), record['affectedCount'])
        self.assertEqual(window[-1]['digest'], record['decisionDigest'])
        self.assertEqual(len(self.case.trail['records']), record['decisionSeqTo'])

    def test_a_trail_that_lost_a_record_makes_the_ledger_unverifiable(self):
        shortened = decisions.decode(decisions.encode(self.case.trail))
        shortened['records'] = shortened['records'][:-1]
        with self.assertRaises(batch.BatchError) as caught:
            batch.replay_batches(self.case.ledger, shortened)
        self.assertEqual(caught.exception.code, 'SENSITIVE_BATCH_JOURNAL_TAMPERED')

    def test_a_ledger_sealed_for_another_case_is_refused(self):
        other = decisions.new_journal(self.case.listing['resolutionVersion'], OTHER_SALT)
        with self.assertRaises(batch.BatchError):
            batch.replay_batches(self.case.ledger, other)

    def test_the_ledger_carries_no_value_it_changed(self):
        encoded = batch.encode(self.case.ledger)
        for row in self.case.rows:
            self.assertNotIn(row['text'].encode('utf-8'), encoded)
        self.assertNotIn(SALT.encode('utf-8'), encoded)

    def test_a_record_cannot_hold_a_recovered_value(self):
        for record in self.case.ledger['records']:
            self.assertEqual(frozenset(record), frozenset(batch.BATCH_RECORD_KEYS))
            self.assertFalse({'text', 'entityId', 'categoryId'} & set(record))

    def test_a_ledger_that_changed_nothing_is_not_a_record_a_reader_would_accept(self):
        forged = batch.decode(batch.encode(self.case.ledger))
        forged['records'][0]['affectedCount'] = 0
        forged['records'][0]['digest'] = batch._record_digest(forged['records'][0])
        with self.assertRaises(batch.BatchError) as caught:
            batch.decode(batch.encode(forged))
        self.assertEqual(caught.exception.code, 'SENSITIVE_BATCH_JOURNAL_TAMPERED')


class TamperTests(unittest.TestCase):
    def setUp(self):
        # Two records, so dropping, reversing and truncating each move at least
        # one record out of the place its `seq` claims.
        self.case = Fixture()
        self.case.apply(request(method='token', values=['q1#q1:3'], token='【姓名9】'))
        self.case.apply(request(method='token', values=['q1#q1:35'], token='【电话9】'))
        self.encoded = batch.encode(self.case.ledger)

    def refuse(self, mutate):
        forged = batch.decode(self.encoded)
        mutate(forged)
        try:
            batch.decode(batch.encode(forged))
        except batch.BatchError as error:
            return error.code
        return None

    def test_two_records_are_two_named_batches(self):
        self.assertEqual([record['batchId'] for record in self.case.ledger['records']],
                         ['batch-000001', 'batch-000002'])

    def test_a_rewritten_ledger_is_refused_by_name(self):
        families = {
            'edited': lambda f: f['records'][0].update({'actor': 'somebody else'}),
            'dropped': lambda f: f['records'].pop(0),
            'reordered': lambda f: f['records'].reverse(),
            'truncated': lambda f: f.update({'records': [f['records'][-1]]}),
            'renamed': lambda f: f['records'][0].update({'batchId': 'batch-000009'}),
            'extra-field': lambda f: f['records'][0].update({'entityId': 'name-1'}),
        }
        for name, mutate in families.items():
            self.assertEqual(self.refuse(mutate), 'SENSITIVE_BATCH_JOURNAL_TAMPERED', name)

    def test_nonsense_bytes_are_refused(self):
        self.assertEqual(self.refuse_bytes(b'nonsense'), 'SENSITIVE_BATCH_JOURNAL_TAMPERED')

    def refuse_bytes(self, raw):
        try:
            batch.decode(raw)
        except batch.BatchError as error:
            return error.code
        return None


class RefusalTests(unittest.TestCase):
    def test_every_refusal_code_is_reachable_from_a_real_input(self):
        case = Fixture()
        reached = set()
        inputs = [
            {'kind': 'purge', 'method': 'confirm', 'axis': 'row', 'values': ['q1#q1:3'], 'token': None},
            {'kind': 'replace', 'method': 'confirm', 'axis': 'colour', 'values': ['red'], 'token': None},
            {'kind': 'replace', 'method': 'confirm', 'axis': 'entity', 'values': ['zz-9'], 'token': None},
            {'kind': 'replace', 'method': 'confirm', 'axis': 'risk', 'values': ['unverified'], 'token': None},
            {'kind': 'merge', 'method': 'token', 'axis': 'entity', 'values': ['name-1'], 'token': '【姓名1】'},
            {'kind': 'replace', 'method': 'token', 'axis': 'entity', 'values': ['name-1'], 'token': 'x'},
            {'kind': 'replace', 'method': 'confirm', 'axis': 'row', 'values': [UNPLACED], 'token': None},
            {'kind': 'replace', 'method': 'token', 'axis': 'entity', 'values': ['name-1', 'name-2'],
             'token': '【姓名1】'},
            {'kind': 'replace', 'method': 'token', 'axis': 'entity', 'values': ['name-1'], 'token': '【姓名9】'},
            {'kind': 'replace', 'method': 'confirm', 'axis': 'row', 'values': [], 'token': None},
        ]
        for raw in inputs:
            try:
                case.plan(raw)
            except batch.BatchError as error:
                reached.add(error.code)
        try:
            batch.confirm_batch(case.listing, case.trail, case.ledger, inputs[8],
                                'f' * 64, ACTOR, AT, SALT)
        except batch.BatchError as error:
            reached.add(error.code)
        case.apply(inputs[8])
        settle = case.plan(inputs[8])
        self.assertEqual(settle['affectedCount'], 0)
        try:
            batch.confirm_batch(case.listing, case.trail, case.ledger, inputs[8],
                                settle['scopeDigest'], ACTOR, AT, SALT)
        except batch.BatchError as error:
            reached.add(error.code)
        try:
            batch.decode(b'nonsense')
        except batch.BatchError as error:
            reached.add(error.code)
        self.assertEqual(reached, set(batch.BatchError.CODES))

    def test_a_request_that_is_not_a_request_is_the_input_refusal(self):
        case = Fixture()
        for raw in ('nonsense', [], {}, request(values=[])):
            with self.assertRaises(batch.BatchError) as caught:
                case.plan(raw)
            self.assertEqual(caught.exception.code, 'SENSITIVE_BATCH_INPUT_INVALID')

    def test_a_different_salt_cannot_open_this_case(self):
        case = Fixture()
        with self.assertRaises(batch.BatchError) as caught:
            batch.plan_batch(case.listing, case.trail, case.ledger, request(), OTHER_SALT)
        self.assertEqual(caught.exception.code, 'SENSITIVE_BATCH_INPUT_INVALID')


class ContractTests(unittest.TestCase):
    def test_the_contract_is_derivable_from_the_module(self):
        document = json.loads((REPO / 'contracts' / 'review' / 'batch-v1.json').read_text(encoding='utf-8'))
        contract = batch.contract()
        self.assertEqual(len(document), len(contract))
        for key, value in document.items():
            self.assertEqual(contract.get(key), value, key)

    def test_the_two_acts_are_two_words(self):
        self.assertEqual(batch.KINDS, ('merge', 'replace'))
        self.assertNotEqual(batch.MERGE_KIND, batch.REPLACE_KIND)

    def test_the_request_keys_are_the_five_the_engine_will_read(self):
        self.assertEqual(tuple(batch.REQUEST_KEYS),
                         ('kind', 'method', 'axis', 'values', 'token'))
        self.assertEqual(len(batch.AXES), len(set(batch.AXES)))
        self.assertEqual(len(batch.METHODS), len(set(batch.METHODS)))

    def test_the_record_keys_hold_no_value(self):
        for key in batch.BATCH_RECORD_KEYS:
            self.assertNotIn(key, ('text', 'entityId', 'categoryId', 'confidencePermille'))

    def test_the_lockstep_between_the_ledger_and_its_fingerprint(self):
        # The ledger's own field is a fingerprint of the salt and never the salt,
        # so a reader with the bytes still cannot recompute a value digest.
        case = Fixture()
        self.assertEqual(case.ledger['saltFingerprint'], decisions.salt_fingerprint(SALT))
        self.assertNotEqual(case.ledger['saltFingerprint'], SALT)


if __name__ == '__main__':
    unittest.main()

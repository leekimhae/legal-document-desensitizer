"""The lawyer's decisions and their trail (T06.3), by contract.

Three claims carry the task, and each is asserted on the engine's own output
rather than restated in prose.

**a revoke is appended, never deleted.**  The trail is a fold, not a stack: the
record stays, the row goes back to undecided, and an earlier statement never
comes back into force on its own.  `RevokeTests` pins both halves - the record
count grows, the state falls back - and `TamperTests` then rewrites, drops,
reorders and truncates the trail to check that a reader with only the bytes can
tell.  The sharpest of them does not break the chain at all: it moves a decision
onto another occurrence and repairs every digest, which a chain check alone would
accept and a **value binding** must refuse.

**`keep` is an answer; undecided is not.**  `StateTests` requires the two to be
distinguishable and, just as importantly, requires the draft to keep them
indistinguishable - the difference lives in the record, and the acceptance
measures that the kept spans plus the undecided spans equal every span left
untouched, rather than trusting one counter.

**the trail must not carry what it audits.**  `SecrecyTests` reads the encoded
bytes and the record shape: no raw value and no salt may appear in either, and
the same value under two different case salts must digest to two different names
- an unsalted digest of an identity number is a lookup, not a secret.
`RefusalTests` requires every named refusal to be reachable from a real input, so
none of them is decoration.
"""
from pathlib import Path
import copy
import hashlib
import json
import sys
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core import sensitive  # noqa: E402
from desensitizer_core.sensitive import decisions, review  # noqa: E402

POLICY = {'policyVersion': sensitive.POLICY_VERSION, 'enabled': list(sensitive.IMPLEMENTED_IDS)}
ID_ONE = '110101198503050039'
ID_TWO = '110101199003070011'
PHONE = '13800138000'
SALT = 'synthetic-case-salt-0001'
OTHER_SALT = 'synthetic-case-salt-0002'
ACTOR = '刘律师'
AT = '2026-09-12T18:30:00Z'
LATER = '2026-09-12T18:31:00Z'

# A case the engine can finish: one person named in two files, both occurrences
# anchored by the same identity number, so every row has a token to confirm.
CLEARED = [('p1', '被告人张三，身份证号 %s。' % ID_ONE),
           ('p2', '被害人张三，身份证号为 %s。另查明，联系电话 %s。' % (ID_ONE, PHONE))]
# A case it cannot: the third name has no identifier speaking for it, so the
# engine abstains and `b3` arrives with no token at all.
BLOCKED = [('b1', '被告人张三，身份证号 %s。' % ID_ONE),
           ('b2', '被害人张三，身份证号为 %s。' % ID_TWO),
           ('b3', '另有证人张三到庭陈述。')]


def listing_for(pairs):
    return review.findings_list(sensitive.resolve([{'documentId': i, 'text': t} for i, t in pairs], POLICY))


def documents(pairs):
    return [{'documentId': i, 'text': t} for i, t in pairs]


def row_of(listing, document_id, category_id=None):
    for row in listing['rows']:
        if row['documentId'] == document_id and (category_id is None or row['categoryId'] == category_id):
            return row
    raise AssertionError('no row for %s' % document_id)


def journal_for(listing, salt=SALT):
    return decisions.new_journal(listing['resolutionVersion'], salt)


def record(journal, index):
    return journal['records'][index]


def legacy_journal(listing, row):
    """A sealed v1 prefix, built with the original ten-field wire shape."""
    current = decisions.new_journal(listing['resolutionVersion'], SALT)
    legacy = {'decisionsVersion': 'sensitive-decisions-v1',
              'resolutionVersion': current['resolutionVersion'],
              'saltFingerprint': current['saltFingerprint'], 'records': []}
    old = {'seq': 1, 'rowId': row['rowId'], 'kind': 'confirm', 'actor': ACTOR,
           'at': AT, 'token': None, 'revokes': None,
           'valueDigest': decisions._bound_value_digest(SALT, row, listing),
           'previousDigest': None}
    old['digest'] = hashlib.sha256(json.dumps(old, sort_keys=True, separators=(',', ':'),
                                           ensure_ascii=False).encode('utf-8')).hexdigest()
    legacy['records'].append(old)
    return legacy


class ContextRebindingTests(unittest.TestCase):
    def setUp(self):
        self.listing = listing_for(CLEARED)
        self.row = row_of(self.listing, 'p1', 'name')

    def entry(self, trail, listing=None):
        view = decisions.replay(trail, listing or self.listing, SALT)
        return next(item for item in view['entries'] if item['rowId'] == self.row['rowId'])

    def test_replay_digests_a_shared_entity_once(self):
        first = self.row
        other = row_of(self.listing, 'p2', 'name')
        self.assertEqual(first['entityId'], other['entityId'])
        trail = decisions.decide(journal_for(self.listing), self.listing, SALT,
                                 first['rowId'], 'confirm', ACTOR, AT)
        trail = decisions.decide(trail, self.listing, SALT, other['rowId'], 'confirm', ACTOR, LATER)
        with patch.object(decisions, 'group_digest', wraps=decisions.group_digest) as digest:
            view = decisions.replay(trail, self.listing, SALT)
        self.assertEqual(view['stats']['settledCount'], 2)
        self.assertEqual(digest.call_count, 1)

    def test_v2_records_bind_group_and_printed_replacement(self):
        for kind, token in [('confirm', None), ('edit', '【姓名9】'), ('keep', None)]:
            trail = decisions.decide(journal_for(self.listing), self.listing, SALT,
                                     self.row['rowId'], kind, ACTOR, AT, token=token)
            self.assertEqual(trail['decisionsVersion'], 'sensitive-decisions-v2')
            self.assertEqual(len(trail['records'][0]['contextDigest']), 64)
            changed = copy.deepcopy(self.listing)
            changed_row = next(item for item in changed['rows'] if item['rowId'] == self.row['rowId'])
            changed_row['suggestedToken'] = '【姓名8】'
            if kind == 'confirm':
                self.assertEqual(self.entry(trail, changed)['state'], 'undecided')
            else:
                self.assertEqual(self.entry(trail, changed)['state'], kind)

    def test_group_membership_change_invalidates_only_touched_rows(self):
        other = row_of(self.listing, 'p2', 'phone')
        same_document = row_of(self.listing, 'p1', 'id_card')
        other_document = row_of(self.listing, 'p2', 'id_card')
        trail = decisions.decide(journal_for(self.listing), self.listing, SALT,
                                 self.row['rowId'], 'keep', ACTOR, AT)
        trail = decisions.decide(trail, self.listing, SALT, other['rowId'], 'keep', ACTOR, LATER)
        for row in (same_document, other_document):
            trail = decisions.decide(trail, self.listing, SALT, row['rowId'], 'keep', ACTOR, LATER)
        changed = copy.deepcopy(self.listing)
        member = next(item for item in changed['rows'] if item['rowId'] == other['rowId'])
        member['entityId'] = self.row['entityId']
        member['suggestedToken'] = self.row['suggestedToken']
        view = decisions.replay(trail, changed, SALT)
        states = {item['rowId']: item['state'] for item in view['entries']}
        self.assertEqual(states[self.row['rowId']], 'undecided')
        self.assertEqual(states[other['rowId']], 'undecided')
        self.assertEqual(states[same_document['rowId']], 'keep')
        self.assertEqual(states[other_document['rowId']], 'keep')

    def test_entity_renumber_with_identical_members_and_tokens_keeps_decision(self):
        trail = decisions.decide(journal_for(self.listing), self.listing, SALT,
                                 self.row['rowId'], 'confirm', ACTOR, AT)
        changed = copy.deepcopy(self.listing)
        for row in changed['rows']:
            if row['entityId'] == self.row['entityId']:
                row['entityId'] = 'renumbered-entity'
        self.assertEqual(self.entry(trail, changed)['state'], 'confirm')

    def test_value_mismatch_remains_a_named_refusal(self):
        trail = decisions.decide(journal_for(self.listing), self.listing, SALT,
                                 self.row['rowId'], 'keep', ACTOR, AT)
        changed = copy.deepcopy(self.listing)
        next(item for item in changed['rows'] if item['rowId'] == self.row['rowId'])['text'] += '改'
        with self.assertRaises(decisions.DecisionError) as caught:
            decisions.replay(trail, changed, SALT)
        self.assertEqual(caught.exception.code, 'SENSITIVE_DECISION_VALUE_MISMATCH')

    def test_v1_history_is_inert_and_v2_append_keeps_continuous_sequence(self):
        old = legacy_journal(self.listing, self.row)
        self.assertEqual(self.entry(old)['state'], 'undecided')
        trail = decisions.decide(old, self.listing, SALT, self.row['rowId'], 'confirm', ACTOR, LATER)
        self.assertEqual(trail['legacyHeaderPresent'], True)
        self.assertEqual(trail['legacyRecordCount'], 1)
        self.assertEqual([r['seq'] for r in trail['records']], [1, 2])
        self.assertEqual(trail['records'][0], old['records'][0])
        self.assertEqual(self.entry(trail)['seq'], 2)
        with self.assertRaises(decisions.DecisionError):
            decisions.decide(trail, self.listing, SALT, self.row['rowId'], 'revoke', ACTOR, AT,
                             revokes=1)

    def test_revoke_does_not_revive_older_decision_after_context_change(self):
        trail = decisions.decide(journal_for(self.listing), self.listing, SALT,
                                 self.row['rowId'], 'confirm', ACTOR, AT)
        changed = copy.deepcopy(self.listing)
        next(item for item in changed['rows'] if item['rowId'] == self.row['rowId'])['suggestedToken'] = '【姓名8】'
        trail = decisions.decide(trail, changed, SALT, self.row['rowId'], 'confirm', ACTOR, LATER)
        trail = decisions.decide(trail, changed, SALT, self.row['rowId'], 'revoke',
                                 ACTOR, LATER, revokes=2)
        self.assertIsNone(trail['records'][2]['contextDigest'])
        # The first approval would match this context again; the revoke must
        # still prevent its return after the second approval became inapplicable.
        self.assertEqual(self.entry(trail)['state'], 'undecided')

    def test_later_inapplicable_decision_does_not_revive_earlier_approval(self):
        trail = decisions.decide(journal_for(self.listing), self.listing, SALT,
                                 self.row['rowId'], 'confirm', ACTOR, AT)
        changed = copy.deepcopy(self.listing)
        next(item for item in changed['rows'] if item['rowId'] == self.row['rowId'])['suggestedToken'] = '【姓名8】'
        trail = decisions.decide(trail, changed, SALT, self.row['rowId'], 'confirm', ACTOR, LATER)
        # Decision 1 matches the original context again. Decision 2 superseded
        # it and is now invalid, leaving the row undecided.
        self.assertEqual(self.entry(trail)['state'], 'undecided')

    def test_v2_missing_context_cannot_be_decoded_as_v1(self):
        trail = decisions.decide(journal_for(self.listing), self.listing, SALT,
                                 self.row['rowId'], 'confirm', ACTOR, AT)
        forged = copy.deepcopy(trail)
        del forged['records'][0]['contextDigest']
        with self.assertRaises(decisions.DecisionError) as caught:
            decisions.decode(json.dumps(forged, ensure_ascii=False).encode('utf-8'))
        self.assertEqual(caught.exception.code, 'SENSITIVE_DECISION_JOURNAL_TAMPERED')


class StateTests(unittest.TestCase):
    """A decision settles a row, and the fold - not a field - says which."""

    def setUp(self):
        self.listing = listing_for(CLEARED)
        self.row = row_of(self.listing, 'p1', 'name')
        self.journal = journal_for(self.listing)

    def test_a_row_with_no_record_is_undecided_and_the_case_is_not_ready(self):
        view = decisions.replay(self.journal, self.listing, SALT)
        entry = next(item for item in view['entries'] if item['rowId'] == self.row['rowId'])
        self.assertEqual(entry['state'], decisions.UNDECIDED)
        self.assertIsNone(entry['seq'])
        self.assertEqual(view['stats']['undecidedCount'], len(self.listing['rows']))
        self.assertFalse(view['stats']['readyToPublish'])

    def test_confirm_takes_the_engines_token_and_settles_the_row(self):
        after = decisions.decide(self.journal, self.listing, SALT, self.row['rowId'],
                                 'confirm', ACTOR, AT)
        self.assertEqual(len(after['records']), 1)
        entry = self.__entry(after)
        self.assertEqual(entry['state'], 'confirm')
        self.assertEqual(entry['token'], self.row['suggestedToken'])
        self.assertEqual(entry['actor'], ACTOR)
        self.assertEqual(entry['at'], AT)

    def test_keep_is_a_decision_and_leaves_the_value_in_place(self):
        after = decisions.decide(self.journal, self.listing, SALT, self.row['rowId'],
                                 decisions.KEEP_KIND, ACTOR, AT)
        entry = self.__entry(after)
        self.assertEqual(entry['state'], decisions.KEEP_KIND)
        self.assertIsNone(entry['token'])
        view = decisions.replay(after, self.listing, SALT)
        self.assertEqual(view['stats']['keptCount'], 1)
        self.assertEqual(view['stats']['undecidedCount'], len(self.listing['rows']) - 1)
        # A kept row is settled: it is an answer, and the case is no longer
        # blocked *by this row*.
        self.assertEqual(view['stats']['settledCount'], 1)

    def test_edit_uses_the_lawyers_own_token_on_every_occurrence_of_one_entity(self):
        first, second = row_of(self.listing, 'p1', 'name'), row_of(self.listing, 'p2', 'name')
        self.assertEqual(first['entityId'], second['entityId'])
        after = decisions.decide(self.journal, self.listing, SALT, first['rowId'], 'edit', ACTOR, AT,
                                 token='【姓名9】')
        after = decisions.decide(after, self.listing, SALT, second['rowId'], 'edit', ACTOR, LATER,
                                 token='【姓名9】')
        view = decisions.replay(after, self.listing, SALT)
        tokens = {entry['rowId']: entry['token'] for entry in view['entries']}
        self.assertEqual(tokens[first['rowId']], '【姓名9】')
        self.assertEqual(tokens[second['rowId']], '【姓名9】')

    def __entry(self, journal):
        view = decisions.replay(journal, self.listing, SALT)
        return next(item for item in view['entries'] if item['rowId'] == self.row['rowId'])


class RevokeTests(unittest.TestCase):
    """Undo appends.  The history it leaves behind is the point of the feature."""

    def setUp(self):
        self.listing = listing_for(CLEARED)
        self.row = row_of(self.listing, 'p1', 'name')
        self.journal = decisions.decide(journal_for(self.listing), self.listing, SALT,
                                        self.row['rowId'], 'confirm', ACTOR, AT)

    def test_revoke_appends_a_record_and_returns_the_row_to_undecided(self):
        after = decisions.decide(self.journal, self.listing, SALT, self.row['rowId'],
                                 decisions.REVOKE_KIND, ACTOR, LATER, revokes=1)
        self.assertEqual(len(after['records']), 2)
        self.assertEqual(record(after, 0), record(self.journal, 0))
        self.assertEqual(record(after, 1)['kind'], decisions.REVOKE_KIND)
        self.assertEqual(record(after, 1)['revokes'], 1)
        view = decisions.replay(after, self.listing, SALT)
        entry = next(item for item in view['entries'] if item['rowId'] == self.row['rowId'])
        self.assertEqual(entry['state'], decisions.UNDECIDED)
        self.assertIsNone(entry['seq'])
        self.assertEqual(entry['revokedSeq'], 2)
        self.assertEqual(view['stats']['revokedRecordCount'], 1)
        # The row has been changed after the fact, and that is countable.
        self.assertEqual(entry['revisionCount'], 2)
        self.assertEqual(view['stats']['revisedRowCount'], 1)

    def test_revoke_leaves_other_rows_untouched(self):
        other = row_of(self.listing, 'p2', 'name')
        journal = decisions.decide(self.journal, self.listing, SALT, other['rowId'], 'confirm', ACTOR, AT)
        before = decisions.replay(journal, self.listing, SALT)
        after = decisions.decide(journal, self.listing, SALT, self.row['rowId'],
                                 decisions.REVOKE_KIND, ACTOR, LATER, revokes=1)
        view = decisions.replay(after, self.listing, SALT)
        states = {entry['rowId']: entry['state'] for entry in view['entries']}
        self.assertEqual(states[other['rowId']], 'confirm')
        self.assertEqual(states[self.row['rowId']], decisions.UNDECIDED)
        kept_entry = next(item for item in before['entries'] if item['rowId'] == other['rowId'])
        now_entry = next(item for item in view['entries'] if item['rowId'] == other['rowId'])
        self.assertEqual(kept_entry, now_entry)

    def test_a_revoked_row_can_be_decided_again_without_resurrecting_the_old_record(self):
        revoked = decisions.decide(self.journal, self.listing, SALT, self.row['rowId'],
                                   decisions.REVOKE_KIND, ACTOR, LATER, revokes=1)
        kept = decisions.decide(revoked, self.listing, SALT, self.row['rowId'],
                                decisions.KEEP_KIND, ACTOR, LATER)
        view = decisions.replay(kept, self.listing, SALT)
        entry = next(item for item in view['entries'] if item['rowId'] == self.row['rowId'])
        self.assertEqual(entry['state'], decisions.KEEP_KIND)
        self.assertEqual(entry['seq'], 3)
        self.assertEqual(entry['revokedSeq'], 2)

    def test_revoking_anything_but_the_standing_record_is_refused(self):
        for stale in (2, 3, 99):
            with self.assertRaises(decisions.DecisionError) as caught:
                decisions.decide(self.journal, self.listing, SALT, self.row['rowId'],
                                 decisions.REVOKE_KIND, ACTOR, LATER, revokes=stale)
            self.assertEqual(caught.exception.code, 'SENSITIVE_DECISION_REVOKE_STALE')
        # Nothing is standing, so there is nothing to withdraw either.
        revoked = decisions.decide(self.journal, self.listing, SALT, self.row['rowId'],
                                   decisions.REVOKE_KIND, ACTOR, LATER, revokes=1)
        with self.assertRaises(decisions.DecisionError) as caught:
            decisions.decide(revoked, self.listing, SALT, self.row['rowId'],
                             decisions.REVOKE_KIND, ACTOR, LATER, revokes=1)
        self.assertEqual(caught.exception.code, 'SENSITIVE_DECISION_REVOKE_STALE')


class BindingTests(unittest.TestCase):
    """A decision is about one occurrence's own value, and about nothing else."""

    def setUp(self):
        self.listing = listing_for(CLEARED)

    def test_a_decision_cannot_be_moved_onto_another_value(self):
        first, second = row_of(self.listing, 'p1', 'name'), row_of(self.listing, 'p2', 'phone')
        journal = decisions.decide(journal_for(self.listing), self.listing, SALT,
                                   first['rowId'], 'confirm', ACTOR, AT)
        # Re-point the record at a different occurrence and repair the chain, so
        # only the value binding can catch it.
        forged = decisions.decode(decisions.encode(journal))
        forged['records'][0]['rowId'] = second['rowId']
        forged['records'][0]['digest'] = decisions._record_digest(forged['records'][0])
        decisions.decode(decisions.encode(forged))  # the chain is intact
        with self.assertRaises(decisions.DecisionError) as caught:
            decisions.replay(forged, self.listing, SALT)
        self.assertEqual(caught.exception.code, 'SENSITIVE_DECISION_VALUE_MISMATCH')

    def test_a_record_naming_a_row_the_case_does_not_have_is_refused(self):
        journal = decisions.decide(journal_for(self.listing), self.listing, SALT,
                                   row_of(self.listing, 'p1', 'name')['rowId'], 'confirm', ACTOR, AT)
        forged = decisions.decode(decisions.encode(journal))
        forged['records'][0]['rowId'] = 'zz#zz:1'
        forged['records'][0]['digest'] = decisions._record_digest(forged['records'][0])
        with self.assertRaises(decisions.DecisionError) as caught:
            decisions.replay(forged, self.listing, SALT)
        self.assertEqual(caught.exception.code, 'SENSITIVE_DECISION_ROW_UNKNOWN')

    def test_a_different_case_salt_refuses_rather_than_rebinding(self):
        journal = journal_for(self.listing)
        with self.assertRaises(decisions.DecisionError) as caught:
            decisions.replay(journal, self.listing, OTHER_SALT)
        self.assertEqual(caught.exception.code, 'SENSITIVE_DECISION_INPUT_INVALID')
        with self.assertRaises(decisions.DecisionError):
            decisions.decide(journal, self.listing, OTHER_SALT,
                             row_of(self.listing, 'p1', 'name')['rowId'], 'confirm', ACTOR, AT)

    def test_an_unknown_row_is_refused_by_name(self):
        with self.assertRaises(decisions.DecisionError) as caught:
            decisions.decide(journal_for(self.listing), self.listing, SALT, 'p9#p9:1', 'confirm', ACTOR, AT)
        self.assertEqual(caught.exception.code, 'SENSITIVE_DECISION_ROW_UNKNOWN')


class UnplacedTests(unittest.TestCase):
    """The row T06.2 refuses to publish is the row this layer must be able to settle."""

    def setUp(self):
        self.listing = listing_for(BLOCKED)
        self.unplaced = row_of(self.listing, 'b3')

    def test_an_unplaced_row_has_no_token_to_confirm(self):
        self.assertIsNone(self.unplaced['suggestedToken'])
        self.assertEqual(self.unplaced['risk'], 'pending-decision')
        with self.assertRaises(decisions.DecisionError) as caught:
            decisions.decide(journal_for(self.listing), self.listing, SALT,
                             self.unplaced['rowId'], 'confirm', ACTOR, AT)
        self.assertEqual(caught.exception.code, 'SENSITIVE_DECISION_ROW_UNPLACED')

    def test_the_lawyer_settles_it_by_keeping_or_by_naming_it(self):
        for kind, token in ((decisions.KEEP_KIND, None), ('edit', '【姓名7】')):
            journal = decisions.decide(journal_for(self.listing), self.listing, SALT,
                                       self.unplaced['rowId'], kind, ACTOR, AT, token=token)
            view = decisions.replay(journal, self.listing, SALT)
            entry = next(item for item in view['entries'] if item['rowId'] == self.unplaced['rowId'])
            self.assertEqual(entry['state'], kind)
            self.assertFalse(entry['placed'])
            self.assertEqual(view['stats']['unplacedSettledCount'], 1)
            self.assertEqual(view['stats']['unplacedCount'], 1)


class TokenTests(unittest.TestCase):
    """One entity, one token - in both directions."""

    def setUp(self):
        self.listing = listing_for(CLEARED)
        self.first, self.second = row_of(self.listing, 'p1', 'name'), row_of(self.listing, 'p2', 'name')

    def test_two_entities_may_not_share_one_token(self):
        journal = decisions.decide(journal_for(self.listing), self.listing, SALT,
                                   self.first['rowId'], 'edit', ACTOR, AT, token='【姓名9】')
        with self.assertRaises(decisions.DecisionError) as caught:
            decisions.decide(journal, self.listing, SALT, row_of(self.listing, 'p2', 'phone')['rowId'],
                             'edit', ACTOR, AT, token='【姓名9】')
        self.assertEqual(caught.exception.code, 'SENSITIVE_DECISION_TOKEN_CONFLICT')

    def test_one_entity_may_not_carry_two_tokens(self):
        journal = decisions.decide(journal_for(self.listing), self.listing, SALT,
                                   self.first['rowId'], 'edit', ACTOR, AT, token='【姓名9】')
        with self.assertRaises(decisions.DecisionError) as caught:
            decisions.decide(journal, self.listing, SALT, self.second['rowId'],
                             'edit', ACTOR, AT, token='【姓名8】')
        self.assertEqual(caught.exception.code, 'SENSITIVE_DECISION_TOKEN_CONFLICT')

    def test_a_confirmed_token_still_has_to_agree_with_the_entity(self):
        journal = decisions.decide(journal_for(self.listing), self.listing, SALT,
                                   self.first['rowId'], 'edit', ACTOR, AT, token='【姓名9】')
        # The second occurrence's own suggestion now contradicts the entity.
        with self.assertRaises(decisions.DecisionError) as caught:
            decisions.decide(journal, self.listing, SALT, self.second['rowId'], 'confirm', ACTOR, AT)
        self.assertEqual(caught.exception.code, 'SENSITIVE_DECISION_TOKEN_CONFLICT')

    def test_a_token_that_is_not_a_token_is_refused(self):
        for bad in ('张三', '【】', '【a】', '需要更多字符' * 4, '【姓名1', '【姓名 一】'):
            with self.assertRaises(decisions.DecisionError) as caught:
                decisions.decide(journal_for(self.listing), self.listing, SALT,
                                 self.first['rowId'], 'edit', ACTOR, AT, token=bad)
            self.assertEqual(caught.exception.code, 'SENSITIVE_DECISION_TOKEN_INVALID')


    def test_a_character_the_two_languages_spell_differently_is_refused(self):
        # U+2028 is not a C0 control, but JavaScript escapes it inside a JSON
        # string while Python does not, so a name carrying one would digest to
        # two different names depending on which side wrote the record.  The
        # trail refuses such a name rather than letting the two disagree.
        for bad in ('【姓名 1】', '【姓名 1】'):
            with self.assertRaises(decisions.DecisionError) as caught:
                decisions.decide(journal_for(self.listing), self.listing, SALT,
                                 self.first['rowId'], 'edit', ACTOR, AT, token=bad)
            self.assertEqual(caught.exception.code, 'SENSITIVE_DECISION_TOKEN_INVALID')
        with self.assertRaises(decisions.DecisionError) as caught:
            decisions.decide(journal_for(self.listing), self.listing, SALT,
                             self.first['rowId'], 'keep', '刘 律师', AT)
        self.assertEqual(caught.exception.code, 'SENSITIVE_DECISION_INPUT_INVALID')


class TamperTests(unittest.TestCase):
    """A reader with only the bytes can tell the history was rewritten."""

    def setUp(self):
        self.listing = listing_for(CLEARED)
        self.row = row_of(self.listing, 'p1', 'name')
        journal = journal_for(self.listing)
        self.journal = decisions.decide(journal, self.listing, SALT, self.row['rowId'], 'confirm', ACTOR, AT)
        second = row_of(self.listing, 'p2', 'name')
        self.journal = decisions.decide(self.journal, self.listing, SALT, second['rowId'], 'keep', ACTOR, LATER)

    def __refuses(self, mutate):
        forged = decisions.decode(decisions.encode(self.journal))
        mutate(forged)
        with self.assertRaises(decisions.DecisionError) as caught:
            decisions.decode(decisions.encode(forged))
        self.assertEqual(caught.exception.code, 'SENSITIVE_DECISION_JOURNAL_TAMPERED')

    def test_editing_a_record_breaks_the_chain(self):
        self.__refuses(lambda forged: forged['records'][0].update({'actor': 'someone else'}))

    def test_changing_when_something_was_decided_breaks_the_chain(self):
        self.__refuses(lambda forged: forged['records'][1].update({'at': '2020-01-01T00:00:00Z'}))

    def test_dropping_a_record_breaks_the_sequence(self):
        self.__refuses(lambda forged: forged['records'].pop(0))

    def test_reordering_records_breaks_the_link(self):
        self.__refuses(lambda forged: forged['records'].reverse())

    def test_truncating_the_trail_breaks_the_link_of_the_survivor(self):
        # A truncated history is not a shorter history: record two names record
        # one as its predecessor, and record one is gone.
        def mutate(forged):
            forged['records'] = [forged['records'][1]]
        self.__refuses(mutate)

    def test_inserting_a_record_breaks_the_sequence(self):
        def mutate(forged):
            extra = dict(forged['records'][0])
            extra['seq'] = 2
            forged['records'].insert(1, extra)
        self.__refuses(mutate)

    def test_a_record_carrying_an_extra_field_is_refused(self):
        self.__refuses(lambda forged: forged['records'][0].update({'entityId': 'person-1'}))

    def test_a_kind_with_the_wrong_payload_is_refused(self):
        def mutate(forged):
            forged['records'][0].update({'kind': 'edit', 'token': None})
            forged['records'][0]['digest'] = decisions._record_digest(forged['records'][0])
        self.__refuses(mutate)

    def test_an_unparsable_trail_is_refused(self):
        for bad in (b'', b'{', b'[]', b'null', 'not bytes'):
            with self.assertRaises(decisions.DecisionError) as caught:
                decisions.decode(bad)
            self.assertEqual(caught.exception.code, 'SENSITIVE_DECISION_JOURNAL_TAMPERED')


class SecrecyTests(unittest.TestCase):
    """The trail names what it audits without carrying it."""

    def setUp(self):
        self.listing = listing_for(CLEARED)
        self.journal = journal_for(self.listing)
        for row in self.listing['rows']:
            kind = 'confirm' if row['suggestedToken'] is not None else decisions.KEEP_KIND
            self.journal = decisions.decide(self.journal, self.listing, SALT, row['rowId'], kind, ACTOR, AT)
        self.encoded = decisions.encode(self.journal)

    def test_no_raw_value_appears_anywhere_in_the_trail(self):
        reported = {row['text'] for row in self.listing['rows']}
        self.assertTrue(reported)
        for value in reported:
            self.assertNotIn(value.encode('utf-8'), self.encoded)
        for value in (ID_ONE, ID_TWO, PHONE):
            self.assertNotIn(value.encode('utf-8'), self.encoded)

    def test_no_salt_appears_in_the_trail(self):
        self.assertNotIn(SALT.encode('utf-8'), self.encoded)
        self.assertIn(self.journal['saltFingerprint'].encode('utf-8'), self.encoded)

    def test_the_record_shape_cannot_hold_a_recovered_value(self):
        for record_ in self.journal['records']:
            self.assertEqual(tuple(sorted(record_)), tuple(sorted(decisions.RECORD_KEYS)))
            for key, value in record_.items():
                if key in ('token',):
                    continue
                self.assertNotIn(value, {row['text'] for row in self.listing['rows']})

    def test_the_same_value_under_two_salts_digests_to_two_names(self):
        row = self.listing['rows'][0]
        one = decisions.value_digest(SALT, row['categoryId'], row['text'])
        two = decisions.value_digest(OTHER_SALT, row['categoryId'], row['text'])
        self.assertNotEqual(one, two)
        self.assertEqual(len(one), 64)
        # The category is inside the digest: one string, read two ways, is two
        # different values and must not produce one name.
        self.assertNotEqual(one, decisions.value_digest(SALT, 'phone', row['text']))

    def test_encoding_is_a_fixpoint(self):
        again = decisions.encode(decisions.decode(self.encoded))
        self.assertEqual(again, self.encoded)
        self.assertTrue(self.encoded.endswith(b'\n'))


class DraftTests(unittest.TestCase):
    """Confirm, edit and keep differ in the text; undecided differs in the state."""

    def setUp(self):
        self.listing = listing_for(CLEARED)
        self.documents = documents(CLEARED)

    def test_confirmed_and_edited_rows_are_replaced_and_kept_rows_are_not(self):
        name = row_of(self.listing, 'p1', 'name')
        phone = row_of(self.listing, 'p2', 'phone')
        journal = journal_for(self.listing)
        journal = decisions.decide(journal, self.listing, SALT, name['rowId'], 'edit', ACTOR, AT,
                                   token='【姓名9】')
        journal = decisions.decide(journal, self.listing, SALT, phone['rowId'], decisions.KEEP_KIND, ACTOR, AT)
        result = decisions.apply_decisions(self.documents, self.listing, journal, SALT)
        self.assertIn('【姓名9】', result['documents'][0]['text'])
        self.assertNotIn(name['text'], result['documents'][0]['text'])
        self.assertIn(PHONE, result['documents'][1]['text'])
        self.assertEqual(result['state'], 'blocked')
        self.assertTrue(result['stats']['undecidedCount'] > 0)

    def test_a_case_with_every_row_settled_is_ready_and_every_decision_shows(self):
        journal = journal_for(self.listing)
        # One row is kept rather than confirmed on purpose: "the case is ready"
        # and "everything was replaced" must not be the same claim.
        kept = self.listing['rows'][0]['rowId']
        for row in self.listing['rows']:
            kind = decisions.KEEP_KIND if row['rowId'] == kept else 'confirm'
            journal = decisions.decide(journal, self.listing, SALT, row['rowId'], kind, ACTOR, AT)
        result = decisions.apply_decisions(self.documents, self.listing, journal, SALT)
        self.assertEqual(result['state'], 'ready')
        self.assertEqual(result['stats']['undecidedCount'], 0)
        self.assertEqual(result['stats']['substitutedCount'] + result['stats']['keptCount'],
                         len(self.listing['rows']))
        # The sharp half: an undecided row and a kept row look the same in the
        # text, so the acceptance must be able to tell them apart by state.
        per_state = {row['state'] for row in result['rows']}
        self.assertEqual(per_state, {'confirm', 'keep'})
        self.assertEqual(sum(document['substitutedCount'] for document in result['documents']),
                         result['stats']['substitutedCount'])

    def test_the_draft_cannot_say_which_untouched_span_was_kept_and_which_was_not(self):
        kept_row = row_of(self.listing, 'p1', 'name')
        journal = decisions.decide(journal_for(self.listing), self.listing, SALT,
                                   kept_row['rowId'], decisions.KEEP_KIND, ACTOR, AT)
        result = decisions.apply_decisions(self.documents, self.listing, journal, SALT)
        untouched = sum(len(row['text']) for row in self.listing['rows']) - sum(
            len(row['text']) for row in self.listing['rows'] if row['rowId'] == kept_row['rowId'])
        self.assertEqual(result['stats']['keptCharacterCount'], len(kept_row['text']))
        self.assertEqual(result['stats']['undecidedCharacterCount'], untouched)
        self.assertEqual(result['stats']['keptCharacterCount'] + result['stats']['undecidedCharacterCount'],
                         sum(len(row['text']) for row in self.listing['rows']))
        # One value each: the sum is only meaningful because the two words are.
        same_text = decisions.apply_decisions(
            self.documents, self.listing,
            decisions.decide(journal_for(self.listing), self.listing, SALT,
                             kept_row['rowId'], 'confirm', ACTOR, AT), SALT)
        self.assertNotEqual(same_text['documents'][0]['text'], result['documents'][0]['text'])

    def test_documents_that_are_not_plain_text_are_refused(self):
        with self.assertRaises(decisions.DecisionError):
            decisions.apply_decisions([{'documentId': 'p1', 'text': '😀 身份证号 %s' % ID_ONE}],
                                      self.listing, journal_for(self.listing), SALT)
        with self.assertRaises(decisions.DecisionError):
            decisions.apply_decisions([{'documentId': 'p1', 'text': 'x', 'extra': 1}],
                                      self.listing, journal_for(self.listing), SALT)
        with self.assertRaises(decisions.DecisionError):
            decisions.apply_decisions([], self.listing, journal_for(self.listing), SALT)


class RefusalTests(unittest.TestCase):
    """Every named refusal is reachable, so none of them is decoration."""

    def setUp(self):
        self.listing = listing_for(CLEARED)
        self.row = row_of(self.listing, 'p1', 'name')

    def test_every_code_can_actually_be_produced(self):
        reached = set()
        base = journal_for(self.listing)
        attempts = [
            lambda: decisions.decide(base, self.listing, SALT, self.row['rowId'], 'approve', ACTOR, AT),
            lambda: decisions.decide(base, self.listing, SALT, 'p9#p9:1', 'confirm', ACTOR, AT),
            lambda: decisions.decide(base, self.listing, SALT, self.row['rowId'], 'edit', '', AT, token='【甲1】'),
            lambda: decisions.decide(base, self.listing, SALT, self.row['rowId'], 'edit', ACTOR, 'yesterday',
                                     token='【甲1】'),
            lambda: decisions.decide(base, self.listing, SALT, self.row['rowId'], 'edit', ACTOR, AT, token='甲'),
            lambda: decisions.decide(base, self.listing, SALT, self.row['rowId'], 'keep', ACTOR, AT,
                                     token='【甲1】'),
            lambda: decisions.decide(base, self.listing, SALT, self.row['rowId'], decisions.REVOKE_KIND,
                                     ACTOR, AT, revokes=1),
            lambda: decisions.decode(b'nope'),
        ]
        for attempt in attempts:
            with self.assertRaises(decisions.DecisionError) as caught:
                attempt()
            reached.add(caught.exception.code)
        unplaced = listing_for(BLOCKED)
        with self.assertRaises(decisions.DecisionError) as caught:
            decisions.decide(journal_for(unplaced), unplaced, SALT,
                             row_of(unplaced, 'b3')['rowId'], 'confirm', ACTOR, AT)
        reached.add(caught.exception.code)
        other = decisions.decide(base, self.listing, SALT, self.row['rowId'], 'edit', ACTOR, AT,
                                 token='【甲1】')
        with self.assertRaises(decisions.DecisionError) as caught:
            decisions.decide(other, self.listing, SALT, row_of(self.listing, 'p2', 'phone')['rowId'],
                             'edit', ACTOR, AT, token='【甲1】')
        reached.add(caught.exception.code)
        forged = decisions.decode(decisions.encode(base))
        forged['records'] = []
        forged['saltFingerprint'] = 'not a digest'
        with self.assertRaises(decisions.DecisionError) as caught:
            decisions.decode(decisions.encode(forged))
        reached.add(caught.exception.code)
        moved = decisions.decode(decisions.encode(other))
        moved['records'][0]['rowId'] = row_of(self.listing, 'p2', 'phone')['rowId']
        moved['records'][0]['digest'] = decisions._record_digest(moved['records'][0])
        with self.assertRaises(decisions.DecisionError) as caught:
            decisions.replay(moved, self.listing, SALT)
        reached.add(caught.exception.code)
        with patch.object(decisions, 'MAX_RECORDS', 0):
            with self.assertRaises(decisions.DecisionError) as caught:
                decisions.decide(base, self.listing, SALT, self.row['rowId'], 'confirm', ACTOR, AT)
        reached.add(caught.exception.code)
        self.assertEqual(reached, set(decisions.DecisionError.CODES))


class ContractTests(unittest.TestCase):
    """The printed vocabulary is the code's, not a copy that happens to agree."""

    def test_the_contract_is_the_module(self):
        contract = decisions.contract()
        self.assertEqual(contract['decisionsVersion'], decisions.DECISIONS_VERSION)
        self.assertEqual(contract['kinds'], list(decisions.KINDS))
        self.assertEqual(contract['settlingKinds'], list(decisions.SETTLING_KINDS))
        self.assertEqual(contract['rowStates'], list(decisions.ROW_STATES))
        self.assertEqual(contract['recordKeys'], list(decisions.RECORD_KEYS))
        self.assertEqual(contract['journalKeys'], list(decisions.JOURNAL_KEYS))
        self.assertEqual(contract['codes'], list(decisions.DecisionError.CODES))
        self.assertEqual(contract['reviewVersion'], review.REVIEW_VERSION)
        # Revoke settles nothing: the vocabulary must not let it drift into the
        # settling kinds, which is what a careless tuple would do.
        self.assertNotIn(decisions.REVOKE_KIND, decisions.SETTLING_KINDS)
        self.assertNotIn(decisions.UNDECIDED, decisions.KINDS)
        # The unsettled state is exactly the one that blocks publication.
        view = decisions.replay(journal_for(listing_for(CLEARED)), listing_for(CLEARED), SALT)
        self.assertEqual(view['stats']['readyToPublish'], view['stats']['undecidedCount'] == 0)


if __name__ == '__main__':
    unittest.main()

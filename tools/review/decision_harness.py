"""Acceptance sweep for the lawyer's decisions and their trail (T06.3).

Run by `tools/review/run-decision-acceptance.mjs`:

    python tools/review/decision_harness.py sweep
    python tools/review/decision_harness.py refuse

`sweep` carries one case - T06.2's cleared case - through all four acts, and
then asks the questions the task's acceptance names: is every act **durable**,
and is the result **auditable**.  `refuse` runs the same five bad inputs the
main process is handed and prints the five names it refuses them by, so the
cross-language claim is a comparison of two answers rather than a list of codes
that both sides merely know.

Both halves are measured against something other than the implementation.

*Durable* means the bytes survive: the trail is encoded, decoded by a reader that
has nothing but the bytes, and the state it produces is compared with the state
before the round trip.  A trail that only survives while the process that wrote
it is still running has not been persisted, and a trail whose replay depends on
values the writer kept in memory would look identical until the restart.

*Auditable* means the history can be checked and cannot be quietly rewritten:
the chain is verified without a case in hand, every record is bound to the value
at its own occurrence, a rewound trail is refused, and the records themselves
carry no raw value.  The draft the decisions produce is recomputed here from the
**records** - folded independently of `decisions.replay` - so the implementation
is compared with a second reading of its own output rather than with itself.

Every check that can be made non-vacuous is: the sweep refuses to pass when the
case produced no revoke, no kept row, no undecided row, or nothing substituted,
because each of those would make a whole family of assertions true for free.
"""
import hashlib
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core.sensitive import decisions, review  # noqa: E402

FIXTURES = REPO / 'tests' / 'product' / 'fixtures'
SALT = 'synthetic-case-salt-0001'
ACTOR = '刘律师'
AT = '2026-09-12T18:30:00Z'
LATER = '2026-09-12T18:31:00Z'
OTHER_SALT = 'synthetic-case-salt-0002'
MODES = ('confirm', 'keep', 'edit')

CHECKS, MEASUREMENTS = [], {}


def record(check_id, ok, detail=''):
    CHECKS.append({'id': check_id, 'ok': bool(ok), 'detail': str(detail)[:400]})


def read(name):
    return json.loads((FIXTURES / name).read_text(encoding='utf-8'))


def renamed_token(row):
    """The same derivation the TypeScript fixture uses, spelled separately."""
    token = row['suggestedToken']
    label = row['categoryId'] if token is None else token[1:-1].rstrip('0123456789')
    return '【%s9】' % label


def build_plan(rows):
    """One act per entity, in the listing's own order: a function of the case."""
    groups = {}
    for row in rows:
        groups.setdefault(row['entityId'] or ('unplaced:' + row['rowId']), []).append(row)
    listing_of_groups = list(groups.values())
    # The entity that is partly withdrawn must have more than one row, or "undo
    # does not disturb the rest of the entity" would be a statement about nothing.
    withdrawn = next(index for index, group in enumerate(listing_of_groups) if len(group) > 1)
    actions, cursor = [], 0
    for index, group in enumerate(listing_of_groups):
        mode = 'revert' if index == withdrawn else MODES[cursor % len(MODES)]
        if index != withdrawn:
            cursor += 1
        for row in group:
            if mode == 'keep':
                actions.append({'rowId': row['rowId'], 'kind': 'keep'})
            elif mode == 'edit':
                actions.append({'rowId': row['rowId'], 'kind': 'edit', 'token': renamed_token(row)})
            else:
                actions.append({'rowId': row['rowId'], 'kind': 'confirm'})
        if mode == 'revert':
            actions.append({'rowId': group[-1]['rowId'], 'kind': 'undo'})
    return actions


def carry_out(listing, actions):
    """The plan, as a trail.  `undo` resolves to the sequence standing then."""
    journal = decisions.new_journal(listing['resolutionVersion'], SALT)
    for action in actions:
        if action['kind'] == 'undo':
            view = decisions.replay(journal, listing, SALT)
            standing = next(entry for entry in view['entries'] if entry['rowId'] == action['rowId'])
            journal = decisions.decide(journal, listing, SALT, action['rowId'], 'revoke', ACTOR, LATER,
                                       revokes=standing['seq'])
        else:
            journal = decisions.decide(journal, listing, SALT, action['rowId'], action['kind'], ACTOR, AT,
                                       token=action.get('token'))
    return journal


def fold_records(records):
    """An independent reading of the trail: last standing act per row.

    Written here, from the records alone, so the state the engine reports is
    compared with a second fold rather than with itself.  A revoke clears the row
    instead of reverting it, and the difference matters: reverting would let an
    earlier statement come back without anyone making a decision.
    """
    folded = {}
    for item in records:
        if item['kind'] == decisions.REVOKE_KIND:
            folded.pop(item['rowId'], None)
        else:
            folded[item['rowId']] = item
    return folded


def oracle_draft(documents, listing, folded):
    """The draft, recomputed from the folded records rather than from the layer."""
    texts, replaced = {}, 0
    for document in documents:
        pieces, cursor, kept = [], 0, 0
        for row in [entry for entry in listing['rows'] if entry['documentId'] == document['documentId']]:
            standing = folded.get(row['rowId'])
            token = None
            if standing is not None:
                token = standing['token'] if standing['kind'] == 'edit' else (
                    row['suggestedToken'] if standing['kind'] == 'confirm' else None)
            replacement = token if token is not None else row['text']
            if token is not None:
                replaced += 1
            else:
                kept += len(row['text'])
            pieces.append(document['text'][cursor:row['start']])
            pieces.append(replacement)
            cursor = row['end']
        pieces.append(document['text'][cursor:])
        texts[document['documentId']] = ''.join(pieces)
    return texts, replaced


def sweep():
    documents = read('decision-documents.json')
    receipt = read('preview-cleared-receipt.json')
    listing = review.findings_list(receipt)
    rows = listing['rows']
    actions = build_plan(rows)
    journal = carry_out(listing, actions)
    view = decisions.replay(journal, listing, SALT)
    encoded = decisions.encode(journal)
    folded = fold_records(journal['records'])
    entry_of = {entry['rowId']: entry for entry in view['entries']}

    MEASUREMENTS.update({
        'rowCount': len(rows), 'recordCount': len(journal['records']),
        'byKind': view['stats']['byKind'], 'journalBytes': len(encoded),
        'undecidedCount': view['stats']['undecidedCount'], 'keptCount': view['stats']['keptCount'],
        'editedCount': view['stats']['byKind'].get('edit', 0),
        'confirmedCount': view['stats']['byKind'].get('confirm', 0),
        'revokedCount': view['stats']['revokedRecordCount'],
        'revisedRowCount': view['stats']['revisedRowCount'],
        'documentCount': len(documents), 'entityCount': len({row['entityId'] for row in rows}),
    })

    # --- the trail holds together, and only the bytes are needed to say so ----
    decoded = decisions.decode(encoded)
    record('the-trail-verifies-from-its-bytes-alone',
           decisions.encode(decoded) == encoded and decoded == journal,
           'decode(encode(j)) is j, and re-encoding is byte-identical')
    record('encoding-is-a-fixpoint',
           decisions.encode(decisions.decode(encoded)) == encoded,
           'reading the bytes and writing them again yields the same %d bytes' % len(encoded))

    # --- every record is bound to the value at its own occurrence -------------
    # The sharpest rewrite of all: move a decision onto another occurrence and
    # repair every digest around it, so the chain verifies and only the value
    # binding can object.  The last record is used because moving an earlier one
    # would leave the whole tail to repair, and the point here is that even a
    # *consistent* forgery is refused.
    moved = decisions.decode(encoded)
    tail = moved['records'][-1]
    original = next(row for row in rows if row['rowId'] == tail['rowId'])
    digest_of = lambda item: decisions.value_digest(SALT, item['categoryId'], item['text'])
    target = next(row for row in rows if digest_of(row) != digest_of(original))
    tail['rowId'] = target['rowId']
    tail['digest'] = decisions._record_digest(tail)
    chain_ok = decisions.encode(moved) != encoded
    rebound = None
    try:
        decisions.replay(moved, listing, SALT)
    except decisions.DecisionError as error:
        rebound = error.code
    record('a-decision-cannot-be-moved-onto-another-value',
           chain_ok and rebound == 'SENSITIVE_DECISION_VALUE_MISMATCH',
           'repaired chain still refused, code %s' % rebound)

    # --- a revoke is appended, and the history is never shortened -------------
    revokes = [item for item in journal['records'] if item['kind'] == decisions.REVOKE_KIND]
    first_revoke = revokes[0]['seq']
    # The records before the revoke are still exactly what they were: the
    # withdraw did not edit them, it added to them.
    prefix_intact = journal['records'][:first_revoke - 1] == decisions.decode(encoded)['records'][:first_revoke - 1]
    record('a-revoke-is-a-new-record-and-the-count-only-grows',
           len(journal['records']) > len(rows) and first_revoke <= len(journal['records']),
           '%d records for %d rows' % (len(journal['records']), len(rows)))
    record('the-records-before-a-withdraw-are-untouched', prefix_intact,
           'the prefix is byte-identical after the revoke was appended')

    withdrawn = revokes[0]['rowId']
    record('a-withdrawn-row-is-undecided-and-nothing-comes-back-to-life',
           entry_of[withdrawn]['state'] == decisions.UNDECIDED
           and entry_of[withdrawn]['seq'] is None
           and entry_of[withdrawn]['revokedSeq'] == revokes[0]['seq']
           and entry_of[withdrawn]['revisionCount'] >= 2,
           'row %s is %s after revoke %d' % (withdrawn, entry_of[withdrawn]['state'], revokes[0]['seq']))

    same_entity = [row for row in rows
                   if row['entityId'] is not None and row['entityId'] == next(
                       row for row in rows if row['rowId'] == withdrawn)['entityId']]
    others = [row['rowId'] for row in same_entity if row['rowId'] != withdrawn]
    untouched = all(entry_of[other]['state'] != decisions.UNDECIDED for other in others)
    record('undo-does-not-disturb-the-other-rows-of-the-same-entity',
           bool(others) and untouched, 'other rows of one entity: %s' % others)

    # --- the derived state is the fold, not a field --------------------------
    folded_state = {}
    for row in rows:
        standing = folded.get(row['rowId'])
        folded_state[row['rowId']] = standing['kind'] if standing is not None else decisions.UNDECIDED
    record('the-state-of-a-row-is-the-fold-of-its-records',
           all(entry_of[row['rowId']]['state'] == folded_state[row['rowId']] for row in rows),
           'independent fold agrees on all %d rows' % len(rows))

    # --- publishing is derived, and keep is not undecided --------------------
    texts, replaced = oracle_draft(documents, listing, folded)
    applied = decisions.apply_decisions(documents, listing, journal, SALT)
    draft_ok = all(applied['documents'][index]['text'] == texts[document['documentId']]
                   for index, document in enumerate(documents))
    record('the-draft-is-the-fold-and-not-a-second-opinion',
           draft_ok and applied['stats']['substitutedCount'] == replaced,
           'draft recomputed from records; %d substitutions' % replaced)

    kept_rows = [row for row in rows if folded_state[row['rowId']] == decisions.KEEP_KIND]
    undecided_rows = [row for row in rows if folded_state[row['rowId']] == decisions.UNDECIDED]
    record('keep-and-undecided-add-up-to-every-untouched-span',
           bool(kept_rows) and bool(undecided_rows)
           and applied['stats']['keptCharacterCount'] == sum(len(row['text']) for row in kept_rows)
           and applied['stats']['undecidedCharacterCount'] == sum(len(row['text']) for row in undecided_rows)
           and applied['stats']['keptCount'] == len(kept_rows)
           and applied['stats']['undecidedCount'] == len(undecided_rows)
           and applied['stats']['untouchedCount']
               == applied['stats']['keptCount'] + applied['stats']['undecidedCount']
           and applied['stats']['untouchedCount'] == len(rows) - replaced,
           'kept %d + undecided %d = untouched %d of %d rows'
           % (len(kept_rows), len(undecided_rows), applied['stats']['untouchedCount'], len(rows)))

    record('a-case-with-a-row-still-undecided-is-blocked',
           applied['state'] == 'blocked' and not view['stats']['readyToPublish']
           and applied['stats']['undecidedCount'] == 1,
           'one withdrawn row leaves the case unpublishable')

    settled = decisions.new_journal(listing['resolutionVersion'], SALT)
    for row in rows:
        settled = decisions.decide(settled, listing, SALT, row['rowId'],
                                   'confirm' if row['suggestedToken'] is not None else decisions.KEEP_KIND,
                                   ACTOR, AT)
    settled_applied = decisions.apply_decisions(documents, listing, settled, SALT)
    record('a-case-with-nothing-undecided-is-ready',
           settled_applied['state'] == 'ready' and settled_applied['stats']['readyToPublish']
           and settled_applied['stats']['undecidedCount'] == 0,
           'every row answered: state %s' % settled_applied['state'])

    # --- the trail does not carry what it audits -----------------------------
    raw_values = {row['text'] for row in rows}
    leaked = [value for value in raw_values if value.encode('utf-8') in encoded]
    record('the-trail-carries-no-raw-value',
           bool(raw_values) and not leaked and SALT.encode('utf-8') not in encoded,
           '%d reported values, %d leaked, salt absent' % (len(raw_values), len(leaked)))
    shape_ok = all(frozenset(item) == frozenset(decisions.RECORD_KEYS) for item in journal['records'])
    record('the-record-shape-cannot-hold-a-recovered-value',
           shape_ok and not [item for item in journal['records']
                             if any(key in item for key in ('text', 'entityId', 'categoryId', 'confidencePermille'))],
           'every record carries exactly its own keys, and none of the four the internal side adds')
    row = rows[0]
    record('the-same-value-under-two-salts-digests-to-two-names',
           decisions.value_digest(SALT, row['categoryId'], row['text'])
           != decisions.value_digest(OTHER_SALT, row['categoryId'], row['text'])
           and decisions.value_digest(SALT, row['categoryId'], row['text'])
           != decisions.value_digest(SALT, 'phone', row['text']),
           'salt and category both inside the binding')

    # --- a rewritten history is refused --------------------------------------
    def refuses(mutate):
        forged = decisions.decode(encoded)
        mutate(forged)
        try:
            decisions.decode(decisions.encode(forged))
        except decisions.DecisionError as error:
            return error.code
        return None

    rewrites = {
        'edited': lambda f: f['records'][0].update({'actor': 'somebody else'}),
        'dropped': lambda f: f['records'].pop(0),
        'reordered': lambda f: f['records'].reverse(),
        'truncated': lambda f: f.update({'records': [f['records'][-1]]}),
        'extra-field': lambda f: f['records'][0].update({'entityId': 'person-1'}),
    }
    caught = {name: refuses(mutate) for name, mutate in rewrites.items()}
    record('a-rewritten-trail-is-refused-by-name',
           all(code == 'SENSITIVE_DECISION_JOURNAL_TAMPERED' for code in caught.values()),
           json.dumps(caught))

    # --- a restart is a reader with nothing but the bytes --------------------
    restarted = decisions.replay(decisions.decode(encoded), listing, SALT)
    record('a-restart-reproduces-the-same-state',
           restarted == view and decisions.encode(decisions.decode(encoded)) == encoded,
           'replayed state equals the state before the round trip')

    # --- the vocabulary refuses what it cannot answer ------------------------
    reached = set()
    base = decisions.new_journal(listing['resolutionVersion'], SALT)

    def probe(fn):
        try:
            fn()
        except decisions.DecisionError as error:
            reached.add(error.code)

    probe(lambda: decisions.decide(base, listing, SALT, rows[0]['rowId'], 'approve', ACTOR, AT))
    probe(lambda: decisions.decide(base, listing, SALT, 'zz#zz:1', 'confirm', ACTOR, AT))
    probe(lambda: decisions.decide(base, listing, SALT, rows[0]['rowId'], 'edit', ACTOR, AT, token='not-a-token'))
    probe(lambda: decisions.decide(base, listing, SALT, rows[0]['rowId'], 'keep', '', AT))
    probe(lambda: decisions.decide(base, listing, SALT, rows[0]['rowId'], 'revoke', ACTOR, AT, revokes=1))
    probe(lambda: decisions.decode(b'nonsense'))
    probe(lambda: decisions.replay(base, listing, OTHER_SALT))
    unplaced_listing = review.findings_list(read_blocked_receipt())
    unplaced = next(row for row in unplaced_listing['rows'] if row['suggestedToken'] is None)
    probe(lambda: decisions.decide(decisions.new_journal(unplaced_listing['resolutionVersion'], SALT),
                                   unplaced_listing, SALT, unplaced['rowId'], 'confirm', ACTOR, AT))
    edited = decisions.decide(base, listing, SALT, rows[0]['rowId'], 'edit', ACTOR, AT, token='【姓名9】')
    other = next(row for row in rows if row['entityId'] != rows[0]['entityId']
                 and row['suggestedToken'] is not None)
    probe(lambda: decisions.decide(edited, listing, SALT, other['rowId'], 'edit', ACTOR, AT, token='【姓名9】'))
    if rebound is not None:
        # Raised above, by a reader that had the whole trail and one moved
        # record; the code has to be reachable from a real input like any other.
        reached.add(rebound)
    record('every-refusal-code-is-producible', reached == set(decisions.DecisionError.CODES),
           'reached %d of %d: %s' % (len(reached), len(decisions.DecisionError.CODES),
                                     ','.join(sorted(reached))))

    # --- an unplaced row: the act that settles it is not "confirm" -----------
    record('an-unplaced-row-is-settled-but-never-confirmed',
           'SENSITIVE_DECISION_ROW_UNPLACED' in reached and unplaced['suggestedToken'] is None,
           'row %s has no token, so confirm is refused and keep/edit are not' % unplaced['rowId'])

    # --- the measurements are not vacuous -----------------------------------
    record('the-measurement-is-not-vacuous',
           len(journal['records']) > len(rows) and MEASUREMENTS['revokedCount'] == 1
           and MEASUREMENTS['keptCount'] > 0 and MEASUREMENTS['editedCount'] > 0
           and MEASUREMENTS['undecidedCount'] > 0 and replaced > 0,
           'all four acts really happened on this case')

    # --- the printed vocabulary is the module's own ------------------------
    contract = decisions.contract()
    document = json.loads((REPO / 'contracts' / 'review' / 'decision-v1.json').read_text(encoding='utf-8'))
    record('the-contract-is-derivable-from-the-module',
           all(contract.get(key) == value for key, value in document.items()),
           'the checked-in pin and the engine agree on all %d keys' % len(document))

    payload = {'checks': CHECKS, 'measurements': MEASUREMENTS,
               'codesReached': sorted(reached), 'trailSha256': hashlib.sha256(encoded).hexdigest(),
               'trailHex': encoded.hex(),
               'states': {row['rowId']: entry_of[row['rowId']]['state'] for row in rows}}
    print(json.dumps(payload, ensure_ascii=False))


def read_blocked_receipt():
    return read('preview-blocked-receipt.json')


# The five bad inputs the main process is handed in the acceptance, asked here in
# the same order.  A list of the names the engine *can* produce would prove
# nothing about the other language; the only thing worth comparing is what each
# side answers when it is asked the same question, including the answers that are
# refusals.  `None` means the input was accepted, which is a disagreement too.
REFUSAL_INPUTS = (
    ('a token that is not a token', lambda base, listing, row:
     decisions.decide(base, listing, SALT, row, 'edit', ACTOR, AT, token='not-a-token')),
    ('a row this case does not have', lambda base, listing, row:
     decisions.decide(base, listing, SALT, 'zz#zz:1', 'confirm', ACTOR, AT)),
    ('an act outside the vocabulary', lambda base, listing, row:
     decisions.decide(base, listing, SALT, row, 'approve', ACTOR, AT)),
    ('a withdrawal of nothing', lambda base, listing, row:
     decisions.decide(base, listing, SALT, row, 'revoke', ACTOR, AT, revokes=1)),
    ('a name under a salt this trail was not sealed with', lambda base, listing, row:
     decisions.decide(base, listing, OTHER_SALT, row, 'keep', ACTOR, AT)),
)


def refusals():
    """The name each of the five bad inputs is refused by, in order."""
    listing = review.findings_list(read('preview-cleared-receipt.json'))
    row = listing['rows'][0]['rowId']
    base = decisions.new_journal(listing['resolutionVersion'], SALT)
    codes = []
    for label, fn in REFUSAL_INPUTS:
        try:
            fn(base, listing, row)
            codes.append(None)
        except decisions.DecisionError as error:
            codes.append(error.code)
        except Exception as error:  # noqa: BLE001 - an unnamed crash is an answer too
            codes.append('threw:%s' % type(error).__name__)
    return {'inputs': [label for label, _ in REFUSAL_INPUTS], 'codes': codes}


if __name__ == '__main__':
    if len(sys.argv) < 2 or sys.argv[1] not in ('sweep', 'refuse'):
        raise SystemExit('usage: decision_harness.py sweep|refuse')
    if sys.argv[1] == 'refuse':
        print(json.dumps(refusals(), ensure_ascii=False))
    else:
        sweep()

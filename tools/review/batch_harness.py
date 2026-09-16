"""Acceptance sweep for batch review (T06.4).

Run by `tools/review/run-batch-acceptance.mjs`:

    python tools/review/batch_harness.py sweep
    python tools/review/batch_harness.py refuse

`sweep` carries one case through a merge and four replaces and then asks the
task's two questions - is the *impact* known before it is applied, and is the
*confirmation* bound to what was shown.  `refuse` runs the same bad inputs the
main process is handed and prints the names each is refused by, so the
cross-language claim is a comparison of two answers rather than a list of codes
both sides merely know.

Both halves are measured against something other than the implementation.

*The impact is known* means: nothing is written while planning, the enumeration
is the affected occurrences and not an estimate, and the number of occurrences a
selector *matched* is reported separately from the number the act would
*change*.  A preview that merged the two counts would tell a lawyer that ten
things changed when seven did, and the case is built so the two numbers differ.

*The confirmation is bound* means: the act is refused if the set moved between
being read and being signed, the ledger names the decision records it produced
so a later rewrite of the trail is visible, and the records themselves carry no
value.  The expansion the ledger claims is recomputed here from the ledger's own
axis and values - independently of `batch.plan_batch` - and compared with the
decision records it says it wrote, so the implementation is checked against a
second reading of its output rather than against itself.
"""
import hashlib
import json
import sys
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
LATER = '2026-09-12T19:05:00Z'

CHECKS, MEASUREMENTS = [], {}


def record(check_id, ok, detail=''):
    CHECKS.append({'id': check_id, 'ok': bool(ok), 'detail': str(detail)[:400]})


def read(name):
    return json.loads((FIXTURES / name).read_text(encoding='utf-8'))


def build_requests(rows):
    """The same acts the TypeScript fixture derives, spelled separately."""
    groups = {}
    for row in rows:
        if row['entityId'] is None:
            continue
        groups.setdefault(row['entityId'], []).append(row)
    entities = [{'entityId': entity_id, 'categoryId': items[0]['categoryId'],
                 'text': items[0]['text'], 'token': items[0]['suggestedToken'],
                 'documents': {item['documentId'] for item in items}}
                for entity_id, items in groups.items()]
    first = entities[0]
    twin = next(other for other in entities[1:]
                if other['categoryId'] == first['categoryId'] and other['text'] == first['text'])
    requests = [{'kind': 'merge', 'method': 'token', 'axis': 'entity',
                 'values': [first['entityId'], twin['entityId']], 'token': first['token']},
                {'kind': 'replace', 'method': 'confirm', 'axis': 'document',
                 'values': [rows[0]['documentId']], 'token': None}]
    spanning = next(entity for entity in entities if len(entity['documents']) > 1)
    requests.append({'kind': 'replace', 'method': 'confirm', 'axis': 'category',
                     'values': [spanning['categoryId']], 'token': None})
    siblings = [entity for entity in entities
                if entity['categoryId'] not in (first['categoryId'], spanning['categoryId'])
                and len([other for other in entities
                         if other['categoryId'] == entity['categoryId']]) > 1]
    requests.append({'kind': 'replace', 'method': 'confirm', 'axis': 'category',
                     'values': [siblings[0]['categoryId']], 'token': None})
    loose = next(row for row in rows if row['entityId'] is None)
    label = first['token'][1:-1].rstrip('0123456789')
    ordinal = len([entity for entity in entities if entity['categoryId'] == loose['categoryId']]) + 1
    requests.append({'kind': 'replace', 'method': 'token', 'axis': 'row',
                     'values': [loose['rowId']], 'token': '【%s%d】' % (label, ordinal)})
    return requests


def select(rows, request):
    """An independent enumeration of a request's occurrences, from its own words.

    Written here rather than borrowed from `batch._selected`, so "the ledger
    wrote the records it claims" is checked by a second reading of the axis and
    the values instead of by the code that produced them.  A ledger record
    carries the same two fields, so the same reading serves both.
    """
    axis, values = request['axis'], set(request['values'])
    if axis == 'row':
        return [row for row in rows if row['rowId'] in values]
    if axis == 'risk':
        return [row for row in rows if row['risk'] in values]
    field = {'entity': 'entityId', 'category': 'categoryId', 'document': 'documentId'}[axis]
    return [row for row in rows if row[field] in values]


def carry_out(listing, requests):
    """The acts, as a ledger and a trail."""
    trail = decisions.new_journal(listing['resolutionVersion'], SALT)
    ledger = batch.new_batch_journal(listing['resolutionVersion'], SALT)
    steps = []
    for request in requests:
        plan = batch.plan_batch(listing, trail, ledger, request, SALT)
        result = batch.confirm_batch(listing, trail, ledger, request, plan['scopeDigest'], ACTOR, AT, SALT)
        trail, ledger = result['decisions'], result['batches']
        steps.append({'request': request, 'applied': result['applied']})
    return trail, ledger, steps


def fold_records(records):
    """An independent reading of the trail: the last standing act per row."""
    folded = {}
    for item in records:
        if item['kind'] == decisions.REVOKE_KIND:
            folded.pop(item['rowId'], None)
        else:
            folded[item['rowId']] = item
    return folded


def sweep():
    receipt = read('batch-case-receipt.json')
    documents = read('batch-documents.json')
    listing = review.findings_list(receipt)
    rows = listing['rows']
    requests = build_requests(rows)

    # --- the impact is known before it is applied ----------------------------
    empty_trail = decisions.new_journal(listing['resolutionVersion'], SALT)
    empty_ledger = batch.new_batch_journal(listing['resolutionVersion'], SALT)
    before_bytes = decisions.encode(empty_trail) + batch.encode(empty_ledger)
    first = batch.plan_batch(listing, empty_trail, empty_ledger, requests[0], SALT)
    again = batch.plan_batch(listing, empty_trail, empty_ledger, requests[0], SALT)
    record('the-preview-changes-nothing',
           before_bytes == decisions.encode(empty_trail) + batch.encode(empty_ledger)
           and empty_trail['records'] == [] and empty_ledger['records'] == [],
           'planning wrote no record to either journal')
    record('the-same-request-plans-the-same-scope-twice',
           first['scopeDigest'] == again['scopeDigest'] and first['affected'] == again['affected'],
           'scope %s… planned twice' % first['scopeDigest'][:12])

    trail, ledger, steps = carry_out(listing, requests)
    view = decisions.replay(trail, listing, SALT)
    applied = decisions.apply_decisions(documents, listing, trail, SALT)
    folded = fold_records(trail['records'])
    entry_of = {entry['rowId']: entry for entry in view['entries']}

    affected_total = sum(step['applied']['affectedCount'] for step in steps)
    unchanged_total = sum(step['applied']['unchangedCount'] for step in steps)
    selected_total = sum(step['applied']['selectedCount'] for step in steps)
    by_kind = review.count_by(ledger['records'], lambda item: item['kind'])
    methods = sorted({item['method'] for item in ledger['records']})
    MEASUREMENTS.update({
        'rowCount': len(rows), 'documentCount': len(documents), 'batchCount': len(ledger['records']),
        'decisionRecordCount': len(trail['records']), 'affectedTotal': affected_total,
        'unchangedTotal': unchanged_total, 'selectedTotal': selected_total,
        'batchesByKind': by_kind, 'methodsUsed': methods,
        'mergedGroups': batch.replay_batches(ledger, trail)['mergedGroups'],
        'ledgerBytes': len(batch.encode(ledger)), 'trailBytes': len(decisions.encode(trail)),
        'substitutedCount': applied['stats']['substitutedCount'],
        'undecidedAfter': applied['stats']['undecidedCount'],
    })

    # The enumeration is the occurrences, in the listing's own order, and the
    # number a selector matched is reported apart from the number that changes.
    ordered = [item['rowId'] for step in steps for item in step['applied']['affected']]
    record('the-scope-names-every-occurrence-it-will-change',
           len(ordered) == len(set(ordered)) == affected_total
           and ordered == [item['rowId'] for item in trail['records']],
           '%d affected occurrences, each named once, in list order' % affected_total)
    record('selected-and-affected-are-not-the-same-number',
           selected_total > affected_total and unchanged_total == selected_total - affected_total
           and unchanged_total > 0,
           '%d selected, %d changed, %d already carried the token'
           % (selected_total, affected_total, unchanged_total))

    # --- the confirmation is bound to the scope that was shown ---------------
    plan = batch.plan_batch(listing, empty_trail, empty_ledger, requests[0], SALT)
    moved = batch.confirm_batch(listing, trail, ledger, requests[0], plan['scopeDigest'], ACTOR, AT, SALT) \
        if False else None
    stale = None
    try:
        # The digest was taken against an empty case; by now the case has been
        # revised, so the set it names is not the set that would change.
        batch.confirm_batch(listing, trail, ledger, requests[0], plan['scopeDigest'], ACTOR, AT, SALT)
    except batch.BatchError as error:
        stale = error.code
    record('a-confirmation-whose-scope-moved-is-refused',
           stale == 'SENSITIVE_BATCH_SCOPE_STALE' and moved is None,
           'the digest from the empty case is refused, code %s' % stale)

    # Re-planning the third act finds nothing left to change.  Confirming *that*
    # plan - the one that says zero - is what is refused: a confirmation whose
    # digest belongs to a set that no longer changes anything is either a stale
    # click or an act with no content, and the two must not be told apart by
    # silently writing nothing.
    settle = batch.plan_batch(listing, trail, ledger, requests[2], SALT)
    repeat = None
    try:
        batch.confirm_batch(listing, trail, ledger, requests[2], settle['scopeDigest'], ACTOR, LATER, SALT)
    except batch.BatchError as error:
        repeat = error.code
    record('a-batch-that-changes-nothing-is-refused',
           repeat == 'SENSITIVE_BATCH_NO_EFFECT' and settle['affectedCount'] == 0
           and settle['unchangedCount'] == settle['selectedCount'],
           'the third act re-planned: %d matched, %d changed, refused by %s'
           % (settle['selectedCount'], settle['affectedCount'], repeat))

    # --- a merge is what makes one token legal for two entities --------------
    rival = {'kind': 'replace', 'method': 'token', 'axis': 'entity',
             'values': list(requests[0]['values']), 'token': requests[0]['token']}
    conflict = None
    try:
        batch.plan_batch(listing, empty_trail, empty_ledger, rival, SALT)
    except batch.BatchError as error:
        conflict = error.code
    record('a-replace-cannot-merge-two-entities',
           conflict == 'SENSITIVE_BATCH_CONFLICT' and requests[0]['kind'] == batch.MERGE_KIND,
           'the same values asked for as a replace: %s' % conflict)

    # The three ways a merge can fail to be a merge, each its own check because a
    # merge that names one entity, one asked for by category, and one asked to
    # accept each side's suggestion are three different sentences - and none of
    # them is a smaller merge.  A crash counts as an answer and not as a match, so
    # a probe that dies is a failed check rather than a dead sweep.
    def refused(build):
        try:
            batch.plan_batch(listing, empty_trail, empty_ledger, build, SALT)
        except batch.BatchError as error:
            return error.code
        except Exception as error:  # noqa: BLE001 - an unnamed crash is an answer too
            return 'threw:%s' % type(error).__name__
        return None

    alone = refused({'kind': 'merge', 'method': 'token', 'axis': 'entity',
                     'values': [rows[0]['entityId']], 'token': '【姓名1】'})
    record('a-merge-of-one-entity-with-itself-is-not-a-merge',
           alone == 'SENSITIVE_BATCH_MERGE_INCOMPLETE',
           'a merge naming one entity is refused by %s' % alone)
    by_category = refused({'kind': 'merge', 'method': 'token', 'axis': 'category',
                           'values': ['name', 'phone'], 'token': '【姓名1】'})
    record('a-merge-may-only-select-by-entity',
           by_category == 'SENSITIVE_BATCH_MERGE_INCOMPLETE',
           'a merge asked for by category is refused by %s' % by_category)
    engine_choice = refused({'kind': 'merge', 'method': 'confirm', 'axis': 'entity',
                             'values': ['name-1', 'name-2'], 'token': None})
    record('a-merge-cannot-accept-the-engines-suggestions',
           engine_choice == 'SENSITIVE_BATCH_MERGE_INCOMPLETE',
           "a merge accepting each side's suggestion is refused by %s" % engine_choice)

    # The sharpest measurement here: the merge's own expansion, carried out one
    # record at a time through the ordinary vocabulary, is refused - because as
    # far as the trail knows the two ids are still two people.  Declared as a
    # merge, the same expansion is accepted.
    without, with_map = None, None
    outcome = batch.plan_batch(listing, empty_trail, empty_ledger, requests[0], SALT)
    plain = empty_trail
    try:
        for item in outcome['affected']:
            plain = decisions.decide(plain, listing, SALT, item['rowId'], item['nextKind'],
                                     ACTOR, AT, token=item['nextToken'] if item['nextKind'] == 'edit' else None)
    except decisions.DecisionError as error:
        without = error.code
    for item in outcome['affected']:
        with_map = decisions.decide(with_map if with_map is not None else decisions.new_journal(
            listing['resolutionVersion'], SALT), listing, SALT, item['rowId'], item['nextKind'],
            ACTOR, AT, token=item['nextToken'] if item['nextKind'] == 'edit' else None,
            merges=outcome['merges'])
    record('a-merge-is-what-makes-one-token-legal-for-two-entities',
           without == 'SENSITIVE_DECISION_TOKEN_CONFLICT' and len(with_map['records']) == 2,
           'the same two records: refused without the merge map (%s), accepted with it' % without)

    merged = [row for row in rows if row['entityId'] in set(requests[0]['values'])]
    tokens = {entry_of[row['rowId']]['token'] for row in merged}
    record('the-merge-leaves-every-row-of-both-entities-with-one-token',
           len(merged) == 2 and len(tokens) == 1
           and all(entry_of[row['rowId']]['state'] == 'edit' for row in merged),
           '%d occurrences of two entities carry %s' % (len(merged), sorted(tokens)))

    marked = [document['text'] for document in applied['documents'] if document['documentId'] in ('q1', 'q2')]
    record('the-draft-shows-one-token-where-two-entities-used-to-be',
           all('张三' not in text for text in marked)
           and all('【姓名1】' in text for text in marked)
           and '【姓名2】' not in ''.join(text for text in marked),
           'both documents carry the merged token and neither the old one')

    record('the-case-reaches-ready-through-the-batch-path',
           applied['state'] == 'ready' and applied['stats']['readyToPublish']
           and applied['stats']['undecidedCount'] == 0,
           'every occurrence settled by a batch: state %s' % applied['state'])

    # --- the ledger as bytes, and the trail it names -------------------------
    encoded = batch.encode(ledger)
    record('the-ledger-verifies-from-its-bytes-alone',
           batch.decode(encoded) == ledger and batch.encode(batch.decode(encoded)) == encoded,
           'decode(encode(l)) is l, and re-encoding is byte-identical')
    record('encoding-is-a-fixpoint',
           batch.encode(batch.decode(encoded)) == encoded,
           'reading the ledger and writing it again yields the same %d bytes' % len(encoded))

    # The ledger names the decisions it produced; a trail that lost one of them
    # makes the ledger's claim unverifiable, and that is a refusal.
    shortened = decisions.decode(decisions.encode(trail))
    shortened['records'] = shortened['records'][:-1]
    lost = None
    try:
        batch.replay_batches(ledger, shortened)
    except batch.BatchError as error:
        lost = error.code
    record('a-trail-that-lost-a-record-is-refused-by-the-ledger',
           lost == 'SENSITIVE_BATCH_JOURNAL_TAMPERED',
           'the last batch named a record the trail no longer holds: %s' % lost)

    # The other half of the same binding: a trail of the right *length* whose
    # last record was rewritten.  A length guard cannot see this one, so this is
    # what makes the digest comparison load-bearing rather than decoration.
    rewritten = decisions.decode(decisions.encode(trail))
    last_record = rewritten['records'][-1]
    last_record['actor'] = 'somebody else'
    last_record['digest'] = decisions._record_digest(last_record)
    replaced = None
    try:
        batch.replay_batches(ledger, rewritten)
    except batch.BatchError as error:
        replaced = error.code
    record('a-ledger-refuses-a-trail-whose-last-record-was-rewritten',
           replaced == 'SENSITIVE_BATCH_JOURNAL_TAMPERED',
           'same length, rewritten tail: the batch digest no longer matches, %s' % replaced)

    def refuses(mutate):
        forged = batch.decode(encoded)
        mutate(forged)
        try:
            batch.decode(batch.encode(forged))
        except batch.BatchError as error:
            return error.code
        return None

    rewrites = {
        'edited': lambda f: f['records'][0].update({'actor': 'somebody else'}),
        'dropped': lambda f: f['records'].pop(0),
        'reordered': lambda f: f['records'].reverse(),
        'truncated': lambda f: f.update({'records': [f['records'][-1]]}),
        'renamed': lambda f: f['records'][0].update({'batchId': 'batch-000009'}),
        'extra-field': lambda f: f['records'][0].update({'entityId': 'name-1'}),
    }
    caught = {name: refuses(mutate) for name, mutate in rewrites.items()}
    record('a-rewritten-ledger-is-refused-by-name',
           all(code == 'SENSITIVE_BATCH_JOURNAL_TAMPERED' for code in caught.values()),
           json.dumps(caught))

    # The ledger's own account of what it did, re-read from its axis and values
    # and compared with the decision records it says it wrote.
    claim_ok = True
    for entry in ledger['records']:
        window = trail['records'][entry['decisionSeqFrom'] - 1:entry['decisionSeqTo']]
        allowed = {row['rowId'] for row in select(rows, entry)}
        claim_ok = (claim_ok and len(window) == entry['affectedCount']
                    and all(record_item['rowId'] in allowed for record_item in window)
                    and window[-1]['digest'] == entry['decisionDigest'])
    record('the-ledger-names-the-records-it-produced',
           claim_ok, '%d batches re-expanded from their own axis and values' % len(ledger['records']))

    # --- what the ledger must not carry -------------------------------------
    values = {row['text'] for row in rows}
    leaked = [value for value in values if value.encode('utf-8') in encoded]
    record('the-ledger-carries-no-value-it-changed',
           bool(values) and not leaked and SALT.encode('utf-8') not in encoded,
           '%d reported values, %d leaked, salt absent' % (len(values), len(leaked)))
    shape_ok = all(frozenset(item) == frozenset(batch.BATCH_RECORD_KEYS) for item in ledger['records'])
    record('the-record-shape-cannot-hold-a-recovered-value',
           shape_ok and not [item for item in ledger['records']
                             if any(key in item for key in ('text', 'entityId', 'categoryId'))],
           'every batch record carries exactly its own keys, and none of the three the internal side adds')

    # --- a restart is a reader with nothing but the bytes -------------------
    restarted = batch.replay_batches(batch.decode(encoded), decisions.decode(decisions.encode(trail)))
    record('a-restart-reproduces-the-same-state',
           restarted == batch.replay_batches(ledger, trail),
           'the merges, the groups and the counts survive the round trip')

    # --- the fold, and the vocabulary ---------------------------------------
    folded_state = {row['rowId']: (folded[row['rowId']]['kind']
                                   if row['rowId'] in folded else decisions.UNDECIDED) for row in rows}
    record('the-state-of-a-row-is-the-fold-of-its-records',
           all(entry_of[row['rowId']]['state'] == folded_state[row['rowId']] for row in rows),
           'an independent fold agrees on all %d rows' % len(rows))

    cycle = None
    try:
        decisions.decide(decisions.new_journal(listing['resolutionVersion'], SALT), listing, SALT,
                         rows[0]['rowId'], 'keep', ACTOR, AT,
                         merges={'a': 'b', 'b': 'a'})
    except decisions.DecisionError as error:
        cycle = error.code
    record('a-merge-that-would-cycle-is-refused', cycle == 'SENSITIVE_DECISION_INPUT_INVALID',
           'a cyclic merge is not a statement about anyone: %s' % cycle)

    reached = set()
    base_trail = decisions.new_journal(listing['resolutionVersion'], SALT)
    base_ledger = batch.new_batch_journal(listing['resolutionVersion'], SALT)

    def probe(fn, mark):
        try:
            fn()
        except batch.BatchError as error:
            reached.add(error.code)
        except decisions.DecisionError as error:
            mark.append(error.code)
        except Exception as error:  # noqa: BLE001 - a probe that dies is a failed check
            # Not absorbed: a crash adds a name no check can equal, so
            # `every-refusal-code-is-producible` goes red instead of the sweep
            # dying with no verdict at all.
            reached.add('threw:%s' % type(error).__name__)

    spare = []
    probe(lambda: batch.plan_batch(listing, base_trail, base_ledger,
                                   {'kind': 'purge', 'method': 'confirm', 'axis': 'row',
                                    'values': [rows[0]['rowId']], 'token': None}, SALT), spare)
    probe(lambda: batch.plan_batch(listing, base_trail, base_ledger,
                                   {'kind': 'replace', 'method': 'confirm', 'axis': 'colour',
                                    'values': ['red'], 'token': None}, SALT), spare)
    probe(lambda: batch.plan_batch(listing, base_trail, base_ledger,
                                   {'kind': 'replace', 'method': 'confirm', 'axis': 'entity',
                                    'values': ['zz-9'], 'token': None}, SALT), spare)
    probe(lambda: batch.plan_batch(listing, base_trail, base_ledger,
                                   {'kind': 'replace', 'method': 'confirm', 'axis': 'risk',
                                    'values': ['unverified'], 'token': None}, SALT), spare)
    probe(lambda: batch.plan_batch(listing, base_trail, base_ledger,
                                   {'kind': 'merge', 'method': 'token', 'axis': 'entity',
                                    'values': [rows[0]['entityId']], 'token': '【姓名1】'}, SALT), spare)
    probe(lambda: batch.plan_batch(listing, base_trail, base_ledger,
                                   {'kind': 'replace', 'method': 'token', 'axis': 'entity',
                                    'values': [rows[0]['entityId']], 'token': 'nonsense'}, SALT), spare)
    probe(lambda: batch.plan_batch(listing, base_trail, base_ledger,
                                   {'kind': 'replace', 'method': 'confirm', 'axis': 'row',
                                    'values': [rows[-1]['rowId']], 'token': None}, SALT), spare)
    probe(lambda: batch.plan_batch(listing, base_trail, base_ledger,
                                   {'kind': 'replace', 'method': 'confirm', 'axis': 'row',
                                    'values': [rows[0]['rowId'], rows[0]['rowId']], 'token': None}, SALT), spare)
    probe(lambda: batch.plan_batch(listing, base_trail, base_ledger,
                                   {'kind': 'merge', 'method': 'token', 'axis': 'entity',
                                    'values': ['name-1', 'name-2'], 'token': '【姓名1】'}, SALT), spare)
    probe(lambda: batch.decode(b'nonsense'), spare)
    probe(lambda: batch.replay_batches(base_ledger,
                                       decisions.new_journal(listing['resolutionVersion'], OTHER_SALT)), spare)
    probe(lambda: batch.confirm_batch(listing, trail, ledger, requests[2],
                                      settle['scopeDigest'], ACTOR, AT, SALT), spare)
    for code in ('SENSITIVE_BATCH_CONFLICT', 'SENSITIVE_BATCH_SCOPE_STALE',
                 'SENSITIVE_BATCH_NO_EFFECT', 'SENSITIVE_BATCH_INPUT_INVALID'):
        if code in (conflict, stale, repeat):
            reached.add(code)
    record('every-refusal-code-is-producible', reached == set(batch.BatchError.CODES),
           'reached %d of %d: %s' % (len(reached), len(batch.BatchError.CODES),
                                     ','.join(sorted(reached))))

    # --- the measurements are not vacuous -----------------------------------
    record('the-measurement-is-not-vacuous',
           by_kind.get('merge', 0) == 1 and by_kind.get('replace', 0) == 4
           and methods == ['confirm', 'token'] and affected_total == len(rows)
           and unchanged_total > 0 and len(trail['records']) > len(ledger['records']),
           'one merge and four replaces; both methods; %d records for %d acts'
           % (len(trail['records']), len(ledger['records'])))

    contract = batch.contract()
    document = json.loads((REPO / 'contracts' / 'review' / 'batch-v1.json').read_text(encoding='utf-8'))
    record('the-contract-is-derivable-from-the-module',
           all(contract.get(key) == value for key, value in document.items()),
           'the checked-in pin and the engine agree on all %d keys' % len(document))

    payload = {'checks': CHECKS, 'measurements': MEASUREMENTS, 'codesReached': sorted(reached),
               'spareCodes': sorted(set(spare)),
               'ledgerSha256': hashlib.sha256(encoded).hexdigest(), 'ledgerHex': encoded.hex(),
               'trailHex': decisions.encode(trail).hex(),
               'states': {row['rowId']: entry_of[row['rowId']]['state'] for row in rows}}
    print(json.dumps(payload, ensure_ascii=False))


# The five bad inputs the main process is handed, asked here in the same order.
# A list of the names the engine *can* produce would prove nothing about the
# other language; the only thing worth comparing is what each side answers when
# it is asked the same question, refusals included.
def _row_ids():
    listing = review.findings_list(read('batch-case-receipt.json'))
    return listing, listing['rows']


REFUSAL_INPUTS = (
    ('an act outside the vocabulary', lambda rows:
     {'kind': 'purge', 'method': 'confirm', 'axis': 'row', 'values': [rows[0]['rowId']], 'token': None}),
    ('a replacement that is not a token', lambda rows:
     {'kind': 'replace', 'method': 'token', 'axis': 'entity', 'values': [rows[0]['entityId']],
      'token': 'nonsense'}),
    ('a level no occurrence is at', lambda rows:
     {'kind': 'replace', 'method': 'confirm', 'axis': 'risk', 'values': ['unverified'], 'token': None}),
    ('an entity this case does not have', lambda rows:
     {'kind': 'replace', 'method': 'confirm', 'axis': 'entity', 'values': ['zz-9'], 'token': None}),
    ('a merge of one entity with itself', lambda rows:
     {'kind': 'merge', 'method': 'token', 'axis': 'entity', 'values': [rows[0]['entityId']],
      'token': '【姓名1】'}),
)


def refusals():
    """The name each of the five bad inputs is refused by, in order."""
    listing, rows = _row_ids()
    trail = decisions.new_journal(listing['resolutionVersion'], SALT)
    ledger = batch.new_batch_journal(listing['resolutionVersion'], SALT)
    codes = []
    for _label, build in REFUSAL_INPUTS:
        try:
            batch.plan_batch(listing, trail, ledger, build(rows), SALT)
            codes.append(None)
        except batch.BatchError as error:
            codes.append(error.code)
        except Exception as error:  # noqa: BLE001 - an unnamed crash is an answer too
            codes.append('threw:%s' % type(error).__name__)
    return {'inputs': [label for label, _ in REFUSAL_INPUTS], 'codes': codes}


if __name__ == '__main__':
    if len(sys.argv) < 2 or sys.argv[1] not in ('sweep', 'refuse'):
        raise SystemExit('usage: batch_harness.py sweep|refuse')
    if sys.argv[1] == 'refuse':
        print(json.dumps(refusals(), ensure_ascii=False))
    else:
        sweep()

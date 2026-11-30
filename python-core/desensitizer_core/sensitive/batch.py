"""Batch review: merging entities and replacing in bulk, with the scope shown
before it is applied (`sensitive-batch-v1`).

T06.3 decides one occurrence at a time.  A real case is decided in batches: the
same person is called two things across files and has to become one entity, and
twenty occurrences of one category in one document are all going to become the
same token.  Clicking twenty times is not the same act as asking for twenty at
once - it produces twenty records with twenty chances to get the twentieth
wrong - and the lawyer cannot see, before they commit, how far the act reaches.
This layer is that act, and three choices shape it.

**The scope is enumerated, not estimated.**  A batch never reports "about
twenty rows".  It resolves its selector against the case and prints the
occurrences it will touch, in the list's own order, each with the state it is in
now and the state it will be in after.  Rows the selector matched but which the
act would not change are printed too, and separately: a row already carrying the
token that is about to be applied is *selected*, not *affected*, and a preview
that merged the two counts would tell a lawyer that nineteen things changed when
eighteen did.  That is the same distinction `keep` and undecided needed, in a
different place.

**Confirmation is bound to the scope that was shown.**  The preview produces a
digest of exactly what it enumerated - the affected occurrences, the value at
each of them, and what each will become - and the confirmation must present it.
If anything in that set moved in between (a colleague decided one of the rows,
a different case was opened), the digest no longer matches and the act is
refused by name rather than applied to a set nobody looked at.  A batch that
silently grew between the reading and the signing is the failure mode this exists
to make impossible.

**`replace` renames one entity; `merge` says two entities are one person, and
only then may they share a token.**  The decision layer already refuses two
entities sharing a token, because on the published side that is two people
merged without anyone asking.  That rule is *not* relaxed here.  A merge is an
explicit declaration - recorded as its own act, with the two entity ids - and
the token assignment it carries is permitted *because* the declaration is part
of the same act.  So the same expansion is refused when asked for as a replace
and accepted when asked for as a merge, and the difference is a measurement
rather than a wording.

A merge also cannot be carried out through the ordinary per-row vocabulary at
all: applying `edit` to both entities' rows one at a time would be refused on
the second entity's first row, because as far as the trail knows they are still
two people.  That is why the merge map this journal derives is an **input** to
the decision layer, and why the acceptance shows the same act refused without
it and accepted with it.

Nothing here reads a file, a clock or a log, and the actor and the timestamp are
injected for the same reason they are in `decisions.py`: a trail whose entries
carry a time this module invented would be reproducible in name only.
"""
import sys
sys.dont_write_bytecode = True

import hashlib
import json
import re

from . import decisions
from . import review
from .resolution import RESOLUTION_VERSION

BATCH_VERSION = 'sensitive-batch-v1'

# Two acts.  Both expand into ordinary decisions - this layer adds no fifth way
# of settling an occurrence - and they differ in what they assert: a replace
# changes what a set of occurrences becomes, a merge additionally asserts that
# two entity ids were the same person all along.
KINDS = ('merge', 'replace')
MERGE_KIND = 'merge'
REPLACE_KIND = 'replace'

# How the target is named.  `confirm` accepts whatever the engine proposed for
# each occurrence, so one batch of twenty rows can carry twenty different tokens;
# `token` names one replacement for all of them.  They are not two spellings of
# one thing: the first is "the engine was right about all of these", the second
# is "all of these are this".
METHODS = ('confirm', 'token')
CONFIRM_METHOD = 'confirm'
TOKEN_METHOD = 'token'

# What a batch may select by.  `risk` is here because the honest batch for a
# case the engine is sure about is "confirm everything verified", and because a
# level with no occurrences is a selection that is empty rather than a target
# that is unknown - two refusals that must not be collapsed.
AXES = ('entity', 'category', 'document', 'row', 'risk')

REQUEST_KEYS = ('kind', 'method', 'axis', 'values', 'token')

# The whole batch record, and nothing beyond it.  `values` holds ids and
# `scopeDigest` a digest of ids, values and digests - no field here can hold the
# text of an occurrence, so a later edit cannot smuggle one in.
BATCH_RECORD_KEYS = ('seq', 'batchId', 'kind', 'method', 'axis', 'values', 'actor', 'at',
                     'affectedCount', 'scopeDigest', 'token',
                     'decisionSeqFrom', 'decisionSeqTo', 'decisionDigest',
                     'previousDigest', 'digest')
BATCH_JOURNAL_KEYS = ('batchVersion', 'decisionsVersion', 'resolutionVersion',
                      'saltFingerprint', 'records')

MAX_BATCHES = review.MAX_ROWS
MAX_VALUES = 64
MAX_VALUE_LENGTH = 128
MAX_ACTOR = decisions.MAX_ACTOR
MAX_SALT = decisions.MAX_SALT

_DIGEST = re.compile(r'^[a-f0-9]{64}$')
_ACTOR = re.compile(r'^[^\x00-\x1f\x7f\u2028\u2029]{1,64}$')
_AT = re.compile(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$')
# Repeated rather than imported from `decisions.py`: this layer must not become
# a reason for that board's file to move, and the two spellings are held together
# by the contract pin the acceptance compares key by key.
_TOKEN = re.compile(r'^【[^【】\n\u2028\u2029]{1,20}\d{1,6}】$')


class BatchError(Exception):
    """A batch that cannot be planned or applied, or a ledger that cannot be read.

    Every code names a different thing a caller could have got wrong.  The two
    that matter most are adjacent and must not be one: `SCOPE_STALE` says the set
    the lawyer was shown is no longer the set that would be changed, and
    `NO_EFFECT` says the set is the one they were shown but changing it changes
    nothing.  Answering the first with the second would apply an act to a scope
    nobody read.
    """

    CODES = ('SENSITIVE_BATCH_INPUT_INVALID',
             'SENSITIVE_BATCH_KIND_INVALID',
             'SENSITIVE_BATCH_AXIS_INVALID',
             'SENSITIVE_BATCH_TARGET_UNKNOWN',
             'SENSITIVE_BATCH_SELECTION_EMPTY',
             'SENSITIVE_BATCH_MERGE_INCOMPLETE',
             'SENSITIVE_BATCH_TOKEN_INVALID',
             'SENSITIVE_BATCH_UNPLACED_SELECTED',
             'SENSITIVE_BATCH_CONFLICT',
             'SENSITIVE_BATCH_NO_EFFECT',
             'SENSITIVE_BATCH_SCOPE_STALE',
             'SENSITIVE_BATCH_JOURNAL_TAMPERED')

    def __init__(self, code='SENSITIVE_BATCH_INPUT_INVALID'):
        self.code = code if code in self.CODES else 'SENSITIVE_BATCH_INPUT_INVALID'


def _canonical(value):
    """One spelling per value, in both languages - the same rules as the trail's."""
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False)


def _sha256(payload):
    return hashlib.sha256(payload).hexdigest()


def _request_of(raw):
    """Normalise a request, refusing anything that would answer a different
    question than the one asked."""
    if type(raw) is not dict or frozenset(raw) != frozenset(REQUEST_KEYS):
        raise BatchError()
    kind, method, axis = raw['kind'], raw['method'], raw['axis']
    values, token = raw['values'], raw['token']
    if type(kind) is not str or kind not in KINDS:
        raise BatchError('SENSITIVE_BATCH_KIND_INVALID')
    if type(method) is not str or method not in METHODS:
        raise BatchError('SENSITIVE_BATCH_KIND_INVALID')
    if type(axis) is not str or axis not in AXES:
        raise BatchError('SENSITIVE_BATCH_AXIS_INVALID')
    if type(values) not in (list, tuple) or not values or len(values) > MAX_VALUES:
        raise BatchError()
    seen = set()
    for value in values:
        if (type(value) is not str or not value or len(value) > MAX_VALUE_LENGTH
                or value in seen):
            # A repeated value is refused rather than de-duplicated: two callers
            # who selected the same set must produce the same batch, and
            # "select this twice" is not a way to say it once.
            raise BatchError()
        seen.add(value)
    values = list(values)
    if kind == MERGE_KIND:
        # A merge of one entity with itself, or a merge asked to accept the
        # engine's suggestion for each side, is not a merge - the first asserts
        # no identity, and the second would leave the two entities with two
        # tokens while calling it one person.
        if axis != 'entity' or len(values) < 2 or method != TOKEN_METHOD:
            raise BatchError('SENSITIVE_BATCH_MERGE_INCOMPLETE')
    if method == TOKEN_METHOD:
        if type(token) is not str or not _TOKEN.match(token):
            raise BatchError('SENSITIVE_BATCH_TOKEN_INVALID')
    elif token is not None:
        raise BatchError('SENSITIVE_BATCH_TOKEN_INVALID')
    return {'kind': kind, 'method': method, 'axis': axis, 'values': values,
            'token': token if method == TOKEN_METHOD else None}


def _selected(rows, request):
    """The occurrences a request names, in the listing's own order.

    An axis that names something this case does not have is refused by name
    rather than answered with an empty set: "nothing matched" and "we never
    looked there" are two different things to put in front of a lawyer.
    """
    axis, values = request['axis'], request['values']
    wanted = set(values)
    if axis == 'row':
        held = {row['rowId'] for row in rows}
    elif axis == 'risk':
        if any(value not in review.RISKS for value in values):
            raise BatchError()
        held = set(review.RISKS)
    else:
        field = {'entity': 'entityId', 'category': 'categoryId', 'document': 'documentId'}[axis]
        held = {row[field] for row in rows}
    if any(value not in held for value in values):
        raise BatchError('SENSITIVE_BATCH_TARGET_UNKNOWN')
    if axis == 'row':
        return [row for row in rows if row['rowId'] in wanted]
    if axis == 'risk':
        return [row for row in rows if row['risk'] in wanted]
    return [row for row in rows if row[field] in wanted]


def _record_digest(record):
    """The digest covers every other field, including the link back."""
    unsigned = {key: record[key] for key in BATCH_RECORD_KEYS if key != 'digest'}
    return _sha256(_canonical(unsigned).encode('utf-8'))


def _batch_record_of(raw, expected_seq, previous, code):
    """One batch record, structurally.  `code` is the caller's notion of wrong."""
    if type(raw) is not dict or frozenset(raw) != frozenset(BATCH_RECORD_KEYS) or raw.get('seq') != expected_seq:
        raise BatchError(code)
    if raw.get('kind') not in KINDS or raw.get('method') not in METHODS or raw.get('axis') not in AXES:
        raise BatchError(code)
    values, token = raw.get('values'), raw.get('token')
    if type(values) is not list or not values or len(values) > MAX_VALUES:
        raise BatchError(code)
    if any(type(value) is not str or not value or len(value) > MAX_VALUE_LENGTH for value in values):
        raise BatchError(code)
    if len(set(values)) != len(values):
        raise BatchError(code)
    # Payload and method correspond in both directions: a batch that accepts the
    # engine's suggestions carries no replacement of its own, and a batch that
    # names one must name one.
    if (raw['method'] == TOKEN_METHOD) != (type(token) is str):
        raise BatchError(code)
    if type(token) is str and not _TOKEN.match(token):
        raise BatchError(code)
    if raw['kind'] == MERGE_KIND and (raw['axis'] != 'entity' or len(values) < 2
                                      or raw['method'] != TOKEN_METHOD):
        raise BatchError(code)
    if type(raw.get('actor')) is not str or not _ACTOR.match(raw['actor']):
        raise BatchError(code)
    if type(raw.get('at')) is not str or not _AT.match(raw['at']):
        raise BatchError(code)
    if type(raw.get('batchId')) is not str or raw['batchId'] != _batch_id(expected_seq):
        raise BatchError(code)
    affected = raw.get('affectedCount')
    if type(affected) is not int or isinstance(affected, bool) or not 1 <= affected <= MAX_BATCHES:
        # A recorded batch always changed something: an act that changed nothing
        # is refused when it is asked for, so a ledger entry claiming zero is a
        # record of something that could not have happened.
        raise BatchError(code)
    if type(raw.get('scopeDigest')) is not str or not _DIGEST.match(raw['scopeDigest']):
        raise BatchError(code)
    first, last = raw.get('decisionSeqFrom'), raw.get('decisionSeqTo')
    if (type(first) is not int or isinstance(first, bool) or type(last) is not int
            or isinstance(last, bool) or first < 1 or last != first + affected - 1):
        raise BatchError(code)
    if type(raw.get('decisionDigest')) is not str or not _DIGEST.match(raw['decisionDigest']):
        raise BatchError(code)
    if raw.get('previousDigest') != previous:
        raise BatchError(code)
    if type(raw.get('digest')) is not str or raw['digest'] != _record_digest(raw):
        raise BatchError(code)
    return raw


def _batch_id(seq):
    """A batch's name is a function of its place in the ledger, so renaming one
    is a rewrite like any other and not an edit of a free-form label."""
    return 'batch-%06d' % seq


def _ledger_of(raw):
    """Structure and chain, with nothing in hand but the ledger itself."""
    if type(raw) is not dict or frozenset(raw) != frozenset(BATCH_JOURNAL_KEYS):
        raise BatchError('SENSITIVE_BATCH_JOURNAL_TAMPERED')
    if (raw.get('batchVersion') != BATCH_VERSION or raw.get('decisionsVersion') not in
            (decisions.LEGACY_DECISIONS_VERSION, decisions.DECISIONS_VERSION)):
        raise BatchError('SENSITIVE_BATCH_JOURNAL_TAMPERED')
    if type(raw.get('resolutionVersion')) is not str or not raw['resolutionVersion']:
        raise BatchError('SENSITIVE_BATCH_JOURNAL_TAMPERED')
    if type(raw.get('saltFingerprint')) is not str or not _DIGEST.match(raw['saltFingerprint']):
        raise BatchError('SENSITIVE_BATCH_JOURNAL_TAMPERED')
    records = raw.get('records')
    if type(records) is not list or len(records) > MAX_BATCHES:
        raise BatchError('SENSITIVE_BATCH_JOURNAL_TAMPERED')
    previous = None
    for index, record in enumerate(records):
        _batch_record_of(record, index + 1, previous, 'SENSITIVE_BATCH_JOURNAL_TAMPERED')
        previous = record['digest']
    return raw


def new_batch_journal(resolution_version, salt):
    """The ledger before the first batch: sealed with the case's salt, empty."""
    if type(resolution_version) is not str or not resolution_version:
        raise BatchError()
    return {'batchVersion': BATCH_VERSION, 'decisionsVersion': decisions.DECISIONS_VERSION,
            'resolutionVersion': resolution_version,
            'saltFingerprint': decisions.salt_fingerprint(salt), 'records': []}


def canonical_entity(merges, entity_id):
    """The entity an id belongs to, following the merges that have been declared.

    A merge is a statement that two ids are one person, so every rule that says
    "one entity, one token" has to ask this question rather than compare ids.
    The walk follows the whole chain rather than one hop, because a merge of a
    merge is still one person - but it refuses a cycle instead of looping, since
    a cyclic merge is not a statement about anyone.
    """
    if entity_id is None:
        return None
    seen = set()
    current = entity_id
    while current in merges:
        if current in seen:
            raise BatchError('SENSITIVE_BATCH_JOURNAL_TAMPERED')
        seen.add(current)
        current = merges[current]
    return current


def _merge_entities(merges, values):
    root = canonical_entity(merges, values[0])
    for value in values[1:]:
        other = canonical_entity(merges, value)
        if other != root:
            merges[other] = root
    return root


def replay_batches(batch_journal, decision_journal):
    """The ledger as a state: the merges it declares, and its own record of what
    it did.

    Two refusals live here.  A batch's `decisionSeqFrom`/`decisionSeqTo` must
    name records the decision trail really holds, and the last of them must
    digest to what the batch recorded - without which a batch could claim to
    have produced decisions that were replaced afterwards, and the ledger would
    be a story rather than a receipt.  The merge map is then *derived* from the
    records, never read from a field a caller could set.
    """
    current = _ledger_of(batch_journal)
    trail = decisions._journal_of(decision_journal)
    if current['saltFingerprint'] != trail['saltFingerprint']:
        raise BatchError('SENSITIVE_BATCH_JOURNAL_TAMPERED')
    records = trail['records']
    merges = {}
    for record in current['records']:
        first, last = record['decisionSeqFrom'], record['decisionSeqTo']
        if last > len(records):
            raise BatchError('SENSITIVE_BATCH_JOURNAL_TAMPERED')
        window = records[first - 1:last]
        if len(window) != record['affectedCount'] or window[-1]['digest'] != record['decisionDigest']:
            raise BatchError('SENSITIVE_BATCH_JOURNAL_TAMPERED')
        if record['kind'] == MERGE_KIND:
            _merge_entities(merges, record['values'])
    by_kind = review.count_by(current['records'], lambda record: record['kind'])
    groups = {}
    for alias in merges:
        groups.setdefault(canonical_entity(merges, alias), []).append(alias)
    return {
        'batchVersion': BATCH_VERSION,
        'decisionsVersion': current['decisionsVersion'],
        'resolutionVersion': current['resolutionVersion'],
        'saltFingerprint': current['saltFingerprint'],
        'records': current['records'],
        'merges': merges,
        'mergedGroups': [{'into': root, 'from': sorted([root] + aliases)}
                         for root, aliases in sorted(groups.items())],
        'stats': {'batchCount': len(current['records']), 'byKind': by_kind,
                  'mergedEntityCount': len(groups),
                  'affectedCount': sum(record['affectedCount'] for record in current['records'])},
    }


def _scope_digest(items):
    """A name for exactly what the preview enumerated.

    Over the affected occurrences only, and over the value at each of them as
    well as what each becomes: a scope that named only the row ids would still
    match after a row was decided and dropped out of the affected set, and the
    confirmation would then apply a shorter act than the one that was read.
    """
    payload = [{'rowId': item['rowId'], 'valueDigest': item['valueDigest'],
                'contextDigest': item['contextDigest'],
                'nextKind': item['nextKind'], 'nextToken': item['nextToken']} for item in items]
    return _sha256(_canonical(payload).encode('utf-8'))


def plan_batch(listing, decision_journal, batch_journal, request, salt):
    """What a batch would change, enumerated, with nothing written anywhere.

    The plan is a function of the case, the trail and the request - it takes no
    actor and no clock - so the preview a lawyer reads and the act they confirm
    are computed by the same code from the same inputs, and the only thing that
    can move between them is the case itself.  That is what makes the scope
    digest worth checking.
    """
    request = _request_of(request)
    rows = decisions._rows_of(listing)
    if decisions.salt_fingerprint(salt) != decisions._journal_of(decision_journal)['saltFingerprint']:
        raise BatchError()
    view = decisions.replay(decision_journal, listing, salt)
    entry_of = {entry['rowId']: entry for entry in view['entries']}
    selected = _selected(rows, request)
    if not selected:
        raise BatchError('SENSITIVE_BATCH_SELECTION_EMPTY')

    previous_merges = replay_batches(batch_journal, decision_journal)['merges']
    merges = dict(previous_merges)
    merge_root = None
    if request['kind'] == MERGE_KIND:
        merge_root = _merge_entities(merges, request['values'])
        selected = [row for row in rows if canonical_entity(merges, row['entityId']) == merge_root]
        if len({row['categoryId'] for row in selected}) > 1:
            raise BatchError('SENSITIVE_BATCH_CONFLICT')

    affected, unchanged, next_of = [], [], {}
    for row in selected:
        entry = entry_of[row['rowId']]
        if request['method'] == CONFIRM_METHOD:
            if row['suggestedToken'] is None:
                # There is nothing to accept here, and treating "confirm" as
                # "keep" is exactly the collapse the per-row vocabulary refuses.
                raise BatchError('SENSITIVE_BATCH_UNPLACED_SELECTED')
            next_kind, next_token = 'confirm', row['suggestedToken']
        else:
            next_kind, next_token = 'edit', request['token']
        next_of[row['rowId']] = next_token
        item = {'rowId': row['rowId'], 'documentId': row['documentId'],
                'categoryId': row['categoryId'], 'entityId': row['entityId'], 'risk': row['risk'],
                'start': row['start'], 'end': row['end'],
                'stateBefore': entry['state'], 'tokenBefore': entry['token'],
                'nextKind': next_kind, 'nextToken': next_token,
                'valueDigest': decisions.value_digest(salt, row['categoryId'], row['text']),
                'contextDigest': decisions.context_digest(rows, row, next_kind,
                                                          next_token if next_kind == 'edit' else None)}
        # A row already carrying the token that is about to be applied is
        # selected but not changed.  Counted apart from the affected ones,
        # because "twenty selected, nineteen changed" and "twenty changed" are
        # different statements to sign.
        owner_changed = merge_root is not None and canonical_entity(previous_merges, row['entityId']) != merge_root
        if entry['token'] == next_token and not owner_changed:
            unchanged.append(dict(item, reason='already-in-force'))
        else:
            affected.append(item)

    # One entity, one token; one token, one entity - stated over the whole case
    # and over the state the batch would leave behind, rather than over the rows
    # it happens to touch.  A batch that renamed one phone to another person's
    # token would publish two people as one, and it is refused here even though
    # it changes only rows the lawyer selected.
    def owner_key(row):
        entity = row['entityId']
        return ('row:' + row['rowId']) if entity is None else ('entity:' + canonical_entity(merges, entity))

    changed_rows = [row for row in selected if next_of[row['rowId']] != entry_of[row['rowId']]['token']]
    changed_owners = {owner_key(row) for row in changed_rows}
    changed_tokens = {next_of[row['rowId']] for row in changed_rows}
    owner, token_of = {}, {}
    for row in rows:
        token = next_of.get(row['rowId'], entry_of[row['rowId']]['token'])
        if token is None:
            continue
        key = owner_key(row)
        existing_owner = owner.setdefault(token, key)
        existing_token = token_of.setdefault(key, token)
        if ((request['kind'] == MERGE_KIND or token in changed_tokens) and existing_owner != key
                or (request['kind'] == MERGE_KIND or key in changed_owners) and existing_token != token):
            raise BatchError('SENSITIVE_BATCH_CONFLICT')

    undecided_after = 0
    for row in rows:
        entry = entry_of[row['rowId']]
        state = entry['state']
        if row['rowId'] in next_of:
            state = 'confirm' if request['method'] == CONFIRM_METHOD else 'edit'
        if state == decisions.UNDECIDED:
            undecided_after += 1
    return {
        'batchVersion': BATCH_VERSION,
        'kind': request['kind'], 'method': request['method'],
        'axis': request['axis'], 'values': request['values'], 'token': request['token'],
        'merges': {alias: root for alias, root in sorted(merges.items())},
        'affected': affected,
        'unchanged': unchanged,
        'scopeDigest': _scope_digest(affected),
        'affectedCount': len(affected),
        'unchangedCount': len(unchanged),
        'selectedCount': len(selected),
        'documents': sorted({item['documentId'] for item in affected}),
        'categories': sorted({item['categoryId'] for item in affected}),
        'entities': sorted({entry_of[row['rowId']]['entityId'] for row in selected
                            if entry_of[row['rowId']]['entityId'] is not None}),
        'spans': sorted({(item['documentId'], item['start'], item['end']) for item in affected}),
        'stateBefore': 'ready' if view['stats']['readyToPublish'] else 'blocked',
        'readyAfter': undecided_after == 0,
        'undecidedBefore': view['stats']['undecidedCount'],
        'undecidedAfter': undecided_after,
    }


def confirm_batch(listing, decision_journal, batch_journal, request, scope_digest, actor, at, salt):
    """Apply a batch, returning both journals rather than changing either.

    The scope digest is required and is checked before anything is written: the
    act that is recorded is the act that was previewed, or no act at all.  The
    decisions themselves are appended through the ordinary vocabulary, one record
    per affected occurrence, so a batch adds no new way for a decision to enter
    the trail - and the ledger entry that follows is what says those records were
    one act.
    """
    current = _ledger_of(batch_journal)
    if decisions.salt_fingerprint(salt) != current['saltFingerprint']:
        raise BatchError()
    if type(actor) is not str or not _ACTOR.match(actor) or type(at) is not str or not _AT.match(at):
        raise BatchError()
    if type(scope_digest) is not str or not _DIGEST.match(scope_digest):
        raise BatchError()
    plan = plan_batch(listing, decision_journal, batch_journal, request, salt)
    if plan['scopeDigest'] != scope_digest:
        raise BatchError('SENSITIVE_BATCH_SCOPE_STALE')
    if plan['affectedCount'] == 0:
        raise BatchError('SENSITIVE_BATCH_NO_EFFECT')

    first = len(decisions._journal_of(decision_journal)['records']) + 1
    changes = [(item['rowId'], item['nextKind'], item['nextToken'] if item['nextKind'] == 'edit' else None, None)
               for item in plan['affected']]
    trail = decisions._append_validated_changes(decision_journal, listing, salt, decisions._rows_of(listing),
                                                 changes, actor, at)
    records = decisions._journal_of(trail)['records']
    last = len(records)
    seq = len(current['records']) + 1
    if seq > MAX_BATCHES:
        raise BatchError()
    record = {'seq': seq, 'batchId': _batch_id(seq), 'kind': plan['kind'], 'method': plan['method'],
              'axis': plan['axis'], 'values': plan['values'], 'actor': actor, 'at': at,
              'affectedCount': plan['affectedCount'], 'scopeDigest': plan['scopeDigest'],
              'token': plan['token'],
              'decisionSeqFrom': first, 'decisionSeqTo': last,
              'decisionDigest': records[-1]['digest'],
              'previousDigest': current['records'][-1]['digest'] if current['records'] else None,
              'digest': None}
    record['digest'] = _record_digest(record)
    _batch_record_of(record, seq, record['previousDigest'], 'SENSITIVE_BATCH_INPUT_INVALID')
    return {
        'decisions': trail,
        'batches': {'batchVersion': BATCH_VERSION, 'decisionsVersion': current['decisionsVersion'],
                    'resolutionVersion': current['resolutionVersion'],
                    'saltFingerprint': current['saltFingerprint'],
                    'records': list(current['records']) + [record]},
        'applied': plan,
    }


def encode(batch_journal):
    """The ledger as bytes, spelled one way in both languages."""
    return (_canonical(_ledger_of(batch_journal)) + '\n').encode('utf-8')


def decode(raw):
    """Read a ledger back and verify it, with nothing in hand but the bytes."""
    if type(raw) not in (bytes, bytearray):
        raise BatchError('SENSITIVE_BATCH_JOURNAL_TAMPERED')
    try:
        parsed = json.loads(bytes(raw).decode('utf-8'))
    except (UnicodeDecodeError, ValueError):
        raise BatchError('SENSITIVE_BATCH_JOURNAL_TAMPERED') from None
    return _ledger_of(parsed)


def contract():
    """The cross-language pin for this layer, for `contracts/review/`."""
    return {'schemaVersion': 1, 'batchVersion': BATCH_VERSION,
            'decisionsVersion': decisions.DECISIONS_VERSION,
            'resolutionVersion': RESOLUTION_VERSION, 'reviewVersion': review.REVIEW_VERSION,
            'kinds': list(KINDS), 'methods': list(METHODS), 'axes': list(AXES),
            'mergeKind': MERGE_KIND, 'replaceKind': REPLACE_KIND,
            'confirmMethod': CONFIRM_METHOD, 'tokenMethod': TOKEN_METHOD,
            'requestKeys': list(REQUEST_KEYS), 'recordKeys': list(BATCH_RECORD_KEYS),
            'journalKeys': list(BATCH_JOURNAL_KEYS),
            'maxBatches': MAX_BATCHES, 'maxValues': MAX_VALUES,
            'maxValueLength': MAX_VALUE_LENGTH, 'maxActor': MAX_ACTOR, 'maxSalt': MAX_SALT,
            'tokenPattern': _TOKEN.pattern, 'atPattern': _AT.pattern,
            'batchIdPattern': '^batch-\\d{6}$',
            'codes': list(BatchError.CODES)}

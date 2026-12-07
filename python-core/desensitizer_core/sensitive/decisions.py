"""The lawyer's decisions, and the trail that makes them auditable
(`sensitive-decisions-v2`, with read-only v1 history).

T06.1 answers what has to be looked at; T06.2 shows where it is and what the
Agent would receive.  Neither decides anything, and this layer is the one that
does.  An occurrence is

* **confirmed** - the engine's suggested token is accepted as it stands;
* **kept** - the original value stays where it is;
* **edited** - the lawyer's own token replaces the engine's suggestion;
* **revoked** - whatever was said about it no longer stands.

Three choices shape everything below.

**A revoke is appended, never deleted.**  If revoking removed the record, the
trail could no longer answer the one question an audit is asked - *who withdrew
this, and when* - and "what is in force" would depend on a field somebody could
edit.  So the journal is append-only, every record carries a digest over its own
contents **and** over the digest of the record before it, and the state of the
case is a **fold** over that history rather than a lookup of its last line.  A
reader holding only the bytes can therefore check that the history was not
rewritten, reordered or truncated, without a case, a salt or a database.

**`keep` is an answer; undecided is not.**  Both leave the original text in
place, which is exactly why they must not share a word.  `keep` is the lawyer
stating that this value stays - a decision, with an actor and a time.  Undecided
is the absence of any decision, and the product rule that unfinished items stay
visible depends on the two never collapsing into each other: a case nobody has
decided would otherwise read as "everything is kept, ready to publish".  The
final draft cannot tell them apart either - only the records can - so the
acceptance checks that the kept count and the undecided count **add up to** the
untouched spans instead of trusting one number.

**The trail must not carry what it audits.**  A record names the occurrence and
the *value digest* of what sits there, computed under a per-case salt that is
deliberately **not** in the journal.  An unsalted hash of a resident identity
number is not a secret but a lookup - the space is small enough to enumerate -
and the audit trail is meant to be readable by people who may not see the value.
The price is that verifying a decision needs the case salt, and that price is
stated rather than hidden.  The same discipline is why no field on a record can
hold a recovered value: the acceptance reads the shape *and* the text of every
record.

Nothing here reads a file, a clock or a log, and nothing here writes one.  The
actor and the timestamp are **injected** by the caller, because a trail whose
entries carry a time this module invented would be reproducible in name only -
and this layer refuses to invent an identity it cannot check.  Keeping the
journal on disk belongs to the host layer; replaying it belongs to this one.
"""
import sys
sys.dont_write_bytecode = True

from .source_binding import bindings_valid, matches
import hashlib
import json
import re

from . import review
from .unicode_text import is_scalar_text
from .resolution import RESOLUTION_VERSION

LEGACY_DECISIONS_VERSION = 'sensitive-decisions-v1'
DECISIONS_VERSION = 'sensitive-decisions-v2'

# Four acts, and the asymmetry between them is the design.  The first three
# settle an occurrence; `revoke` is not a fourth way of settling anything, it is
# the statement that the last thing said here no longer stands - recorded as a
# new entry rather than by removing the old one.
KINDS = ('confirm', 'keep', 'edit', 'revoke')
SETTLING_KINDS = ('confirm', 'keep', 'edit')
KEEP_KIND = 'keep'
REVOKE_KIND = 'revoke'

# What a row looks like when no record speaks for it, or when the only record
# that did was revoked.  A fifth word, and pointedly *not* a kind: undecided is
# what the absence of a decision is, and confusing it with `keep` is the defect
# this vocabulary exists to prevent.
UNDECIDED = 'undecided'
ROW_STATES = SETTLING_KINDS + (UNDECIDED,)

# The whole record, and nothing beyond it: no field here can hold a recovered
# value, an entity, a category or a confidence, so a later edit cannot smuggle
# one in without the reader refusing the record.
LEGACY_RECORD_KEYS = ('seq', 'rowId', 'kind', 'actor', 'at', 'token', 'revokes',
                      'valueDigest', 'previousDigest', 'digest')
RECORD_KEYS = LEGACY_RECORD_KEYS + ('contextDigest',)
LEGACY_JOURNAL_KEYS = ('decisionsVersion', 'resolutionVersion', 'saltFingerprint', 'records')
JOURNAL_KEYS = LEGACY_JOURNAL_KEYS + ('legacyHeaderPresent', 'legacyRecordCount')

MAX_RECORDS = review.MAX_ROWS
MAX_ACTOR = 64
MAX_SALT = 256
MAX_DOCUMENTS = 64

_DIGEST = re.compile(r'^[a-f0-9]{64}$')
# An identity with no control characters: this layer can check that an actor was
# named, never that the name is true - authentication is not its job.
# U+2028 and U+2029 are excluded although they are not C0 controls: JavaScript
# escapes them inside a JSON string while `ensure_ascii=False` here does not, so a
# name carrying one would digest to two different names, one per language.
_ACTOR = re.compile(r'^[^\x00-\x1f\x7f\u2028\u2029]{1,64}$')
# UTC only, and one spelling, so two runs of the same trail cannot disagree about
# the same moment - a local offset would make the trail's order depend on where
# it was read.
_AT = re.compile(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$')
_TOKEN = re.compile(r'^【[^【】\n\u2028\u2029]{1,20}\d{1,6}】$')
_ROW_ID = re.compile(r'^[A-Za-z0-9_.-]{1,64}#[A-Za-z0-9_-]+:\d+$')


class DecisionError(Exception):
    """A decision that cannot be recorded or a trail that cannot be read.

    Every code is a named refusal, and each one names a different thing a caller
    could have got wrong: the difference between "this row is not in this case"
    and "this row's value is not the one the record names" is the difference
    between a typo and an attempt to move a decision onto other words.
    """

    CODES = ('SENSITIVE_DECISION_INPUT_INVALID',
             'SENSITIVE_DECISION_LIMIT_EXCEEDED',
             'SENSITIVE_DECISION_KIND_INVALID',
             'SENSITIVE_DECISION_ROW_UNKNOWN',
             'SENSITIVE_DECISION_ROW_UNPLACED',
             'SENSITIVE_DECISION_VALUE_MISMATCH',
             'SENSITIVE_DECISION_TOKEN_INVALID',
             'SENSITIVE_DECISION_TOKEN_CONFLICT',
             'SENSITIVE_DECISION_REVOKE_STALE',
             'SENSITIVE_DECISION_JOURNAL_TAMPERED')

    def __init__(self, code='SENSITIVE_DECISION_INPUT_INVALID'):
        self.code = code if code in self.CODES else 'SENSITIVE_DECISION_INPUT_INVALID'


def _canonical(value):
    """One spelling per value, in both languages.

    Key order must never decide whether two journals agree, so the digest is
    taken over a sorted encoding with no incidental whitespace - and
    `ensure_ascii=False` because a token is Chinese punctuation, which the
    default spelling would escape into a different byte string than the
    renderer's `JSON.stringify` produces.
    """
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False)


def _sha256(payload):
    return hashlib.sha256(payload).hexdigest()


def _salt_of(salt):
    if type(salt) is not str or not salt or len(salt) > MAX_SALT:
        raise DecisionError()
    return salt


def salt_fingerprint(salt):
    """What the journal may keep about the salt: a fingerprint, never the salt."""
    return _sha256(_salt_of(salt).encode('utf-8'))


def value_digest(salt, category_id, text):
    """A name for a value that lets the audit check a decision without holding it.

    The category is inside the digest as well as the text, because the same
    string can be one thing or another depending on how it was read, and two
    decisions that bind different values must not produce one digest.
    """
    if type(category_id) is not str or not category_id or type(text) is not str or not text:
        raise DecisionError()
    payload = _canonical({'categoryId': category_id, 'text': text}).encode('utf-8')
    return _sha256(_salt_of(salt).encode('utf-8') + b'\x00' + payload)


def _record_digest(record):
    """The digest covers every other field, including the link to the previous
    record.  Editing a record, dropping one, or moving two of them around all
    break the chain at a place a reader can point at."""
    keys = RECORD_KEYS if 'contextDigest' in record else LEGACY_RECORD_KEYS
    unsigned = {key: record[key] for key in keys if key != 'digest'}
    return _sha256(_canonical(unsigned).encode('utf-8'))


def _record_of(raw, expected_seq, previous, code, legacy=False):
    """One record, structurally.  `code` is the caller's notion of wrong: at
    write time a malformed record is a refused input, at read time it is a trail
    that cannot be trusted, and collapsing the two would let the reader blame
    the caller."""
    keys = LEGACY_RECORD_KEYS if legacy else RECORD_KEYS
    if type(raw) is not dict or frozenset(raw) != frozenset(keys) or raw.get('seq') != expected_seq:
        raise DecisionError(code)
    kind, token, revokes = raw.get('kind'), raw.get('token'), raw.get('revokes')
    if kind not in KINDS:
        raise DecisionError(code)
    if type(raw.get('actor')) is not str or not _ACTOR.match(raw['actor']):
        raise DecisionError(code)
    if type(raw.get('at')) is not str or not _AT.match(raw['at']):
        raise DecisionError(code)
    if type(raw.get('rowId')) is not str or not _ROW_ID.match(raw['rowId']):
        raise DecisionError(code)
    # Payload and kind correspond in both directions: an `edit` without a token
    # would be a decision with no content, and a `keep` carrying one would be two
    # decisions in one record.
    if kind == 'edit':
        if type(token) is not str or not _TOKEN.match(token) or revokes is not None:
            raise DecisionError(code)
    elif kind == REVOKE_KIND:
        if token is not None or type(revokes) is not int or revokes < 1 or revokes >= expected_seq:
            raise DecisionError(code)
    elif token is not None or revokes is not None:
        raise DecisionError(code)
    if type(raw.get('valueDigest')) is not str or not _DIGEST.match(raw['valueDigest']):
        raise DecisionError(code)
    if not legacy:
        context = raw['contextDigest']
        if (context is not None if kind == REVOKE_KIND else
                type(context) is not str or not _DIGEST.match(context)):
            raise DecisionError(code)
    if raw.get('previousDigest') != previous:
        raise DecisionError(code)
    if type(raw.get('digest')) is not str or raw['digest'] != _record_digest(raw):
        raise DecisionError(code)
    return raw


def _journal_of(raw):
    """Structure and chain, with nothing in hand but the journal itself.

    Kept apart from the binding checks below on purpose: this is the part any
    reader of the audit trail can run - no case, no salt, no rows - and it is
    what makes "the history has not been rewritten" a claim about the bytes
    rather than about who was allowed to open the directory.  Sequence numbers
    must be 1..n with no gap, so deleting the middle of a trail is a refusal
    rather than a shorter but still valid-looking history.
    """
    if type(raw) is not dict:
        raise DecisionError('SENSITIVE_DECISION_JOURNAL_TAMPERED')
    version = raw.get('decisionsVersion')
    if version not in (LEGACY_DECISIONS_VERSION, DECISIONS_VERSION):
        raise DecisionError('SENSITIVE_DECISION_JOURNAL_TAMPERED')
    if frozenset(raw) != frozenset(LEGACY_JOURNAL_KEYS if version == LEGACY_DECISIONS_VERSION else JOURNAL_KEYS):
        raise DecisionError('SENSITIVE_DECISION_JOURNAL_TAMPERED')
    if type(raw.get('resolutionVersion')) is not str or not raw['resolutionVersion']:
        raise DecisionError('SENSITIVE_DECISION_JOURNAL_TAMPERED')
    if type(raw.get('saltFingerprint')) is not str or not _DIGEST.match(raw['saltFingerprint']):
        raise DecisionError('SENSITIVE_DECISION_JOURNAL_TAMPERED')
    records = raw.get('records')
    if type(records) is not list:
        raise DecisionError('SENSITIVE_DECISION_JOURNAL_TAMPERED')
    if len(records) > MAX_RECORDS:
        raise DecisionError('SENSITIVE_DECISION_LIMIT_EXCEEDED')
    legacy_count = len(records) if version == LEGACY_DECISIONS_VERSION else raw['legacyRecordCount']
    if version == DECISIONS_VERSION:
        if (type(raw['legacyHeaderPresent']) is not bool or type(legacy_count) is not int
                or not 0 <= legacy_count <= len(records)
                or (legacy_count > 0 and not raw['legacyHeaderPresent'])):
            raise DecisionError('SENSITIVE_DECISION_JOURNAL_TAMPERED')
    previous = None
    for index, record in enumerate(records):
        _record_of(record, index + 1, previous, 'SENSITIVE_DECISION_JOURNAL_TAMPERED',
                   legacy=index < legacy_count)
        previous = record['digest']
    return raw


def new_journal(resolution_version, salt):
    """The trail before the first decision: sealed with the case's salt, empty."""
    if type(resolution_version) is not str or not resolution_version:
        raise DecisionError()
    return {'decisionsVersion': DECISIONS_VERSION, 'resolutionVersion': resolution_version,
            'saltFingerprint': salt_fingerprint(salt), 'legacyHeaderPresent': False,
            'legacyRecordCount': 0, 'records': []}


def _bound_value_digest(salt, row, listing):
    if not bindings_valid(listing.get('documents')):
        raise DecisionError()
    return _sha256((value_digest(salt, row['categoryId'], row['text']) + '\n' +
                    _canonical(listing['documents'])).encode('utf-8'))


def _rows_of(listing):
    """The rows of a findings list, checked to the depth this layer binds to.

    Only the fields a decision refers to or repeats are required, and every one
    of them is required here rather than defaulted later: a row missing its
    category would otherwise produce a digest on one side and a refusal on the
    other, and the two languages would disagree about the same case.
    """
    if type(listing) is not dict or listing.get('reviewVersion') != review.REVIEW_VERSION:
        raise DecisionError()
    if not bindings_valid(listing.get('documents')):
        raise DecisionError()
    rows, stats = listing.get('rows'), listing.get('stats')
    if type(rows) is not list:
        raise DecisionError()
    if len(rows) > MAX_RECORDS:
        raise DecisionError('SENSITIVE_DECISION_LIMIT_EXCEEDED')
    if type(stats) is not dict or stats.get('rowCount') != len(rows):
        raise DecisionError()
    seen = set()
    for row in rows:
        if (type(row) is not dict or type(row.get('rowId')) is not str
                or not _ROW_ID.match(row['rowId']) or row['rowId'] in seen
                or type(row.get('documentId')) is not str or not row['documentId']
                or type(row.get('categoryId')) is not str or not row['categoryId']
                or type(row.get('text')) is not str or not row['text']
                or type(row.get('risk')) is not str or row['risk'] not in review.RISKS
                or type(row.get('start')) is not int or type(row.get('end')) is not int
                or not 0 <= row['start'] < row['end']
                or (row.get('suggestedToken') is not None and type(row['suggestedToken']) is not str)
                or (row.get('entityId') is not None and type(row['entityId']) is not str)):
            raise DecisionError()
        # An entity and a token come as a pair, exactly as the list layer
        # requires: a half-filled pair is a row a decision could not be about.
        if (row.get('entityId') is None) != (row.get('suggestedToken') is None):
            raise DecisionError()
        seen.add(row['rowId'])
    return rows


def group_digest(rows, row):
    """Bind membership by contents, independent of the engine's entity id."""
    members = [member for member in rows
               if (member['entityId'] == row['entityId'] if row['entityId'] is not None
                   else member['rowId'] == row['rowId'])]
    payload = [{'rowId': member['rowId'], 'categoryId': member['categoryId'],
                'text': member['text']} for member in sorted(members, key=lambda item: item['rowId'])]
    return _sha256(_canonical(payload).encode('utf-8'))


def _indexed_group_digests(rows):
    groups, cached = {}, {}
    for row in rows:
        if row['entityId'] is not None:
            groups.setdefault(row['entityId'], []).append(row)

    def digest_for(row):
        entity = row['entityId']
        if entity is None:
            return group_digest((row,), row)
        if entity not in cached:
            cached[entity] = group_digest(groups[entity], row)
        return cached[entity]

    return digest_for


def context_digest(rows, row, kind, token=None, *, indexed_digest=None):
    """The group and exact printable replacement approved by one decision."""
    if kind == REVOKE_KIND:
        return None
    replacement = ('original' if kind == KEEP_KIND else
                   row['suggestedToken'] if kind == 'confirm' else token)
    if type(replacement) is not str:
        raise DecisionError('SENSITIVE_DECISION_TOKEN_INVALID')
    return _sha256(_canonical({
        'groupDigest': group_digest(rows, row) if indexed_digest is None else indexed_digest(row),
        'substitutionDigest': _sha256(_canonical(replacement).encode('utf-8')),
    }).encode('utf-8'))


def _effective(records, applicable=None):
    """The record that currently speaks for each row, in one fold.

    Every later act occupies its place in the sequence, even when its context is
    no longer applicable.  A revoke or an inapplicable later decision leaves the
    row undecided, not reverted to an earlier approval.  Reverting would let an
    old statement come back into force without anyone saying so.
    """
    effective = {}
    for record in records:
        if record['kind'] == REVOKE_KIND:
            effective.pop(record['rowId'], None)
        elif applicable is None or record['seq'] in applicable:
            effective[record['rowId']] = record
        else:
            effective.pop(record['rowId'], None)
    return effective


def _applicable(current, rows):
    legacy_count = (len(current['records']) if current['decisionsVersion'] == LEGACY_DECISIONS_VERSION
                    else current['legacyRecordCount'])
    records = current['records'][legacy_count:]
    if not records:
        return set()
    by_id = {row['rowId']: row for row in rows}
    indexed_digest = _indexed_group_digests(rows)
    return {record['seq'] for record in records
            if record['kind'] != REVOKE_KIND and
            record['contextDigest'] == context_digest(rows, by_id[record['rowId']],
                                                       record['kind'], record['token'],
                                                       indexed_digest=indexed_digest)}


def _token_of(record, row):
    """The token **in force** at an occurrence, whatever settled it.

    A confirmed row carries the engine's suggestion and an edited one carries the
    lawyer's.  Reading only the second would be a hole: a confirmation at one
    occurrence and an edit to that same token at another entity would publish two
    people as one, and the edit alone would never be compared with the
    confirmation that was already there.
    """
    if record['kind'] == 'edit':
        return record['token']
    if record['kind'] == 'confirm':
        return row['suggestedToken']
    return None


def _merges_of(raw):
    """The declared merges, as a map from an entity id to the one it became.

    `None` is the ordinary case and means "no merge has been declared".  A merge
    is not a fact this layer can discover - it is a lawyer's statement that two
    ids were one person - so it is an input, and the layer's only job is to
    follow it.

    Every chain is walked here rather than at the point of use, so a map that
    cannot be followed is refused whatever the act happens to be.  A cycle is the
    case that matters: it is not a statement about anyone, and discovering that
    only when some other row happens to send the rule down that path would make
    the refusal depend on the rest of the case.
    """
    if raw is None:
        return None
    if type(raw) is not dict or len(raw) > MAX_RECORDS:
        raise DecisionError()
    for key, value in raw.items():
        if type(key) is not str or not key or type(value) is not str or not value:
            raise DecisionError()
        _canonical_entity(raw, key)
    return raw


def _canonical_entity(merges, entity_id):
    """The entity an id belongs to once the declared merges are followed.

    The whole chain is walked, because a merge of a merge is still one person.
    A cycle is refused rather than followed: a cyclic merge is not a statement
    about anyone, and looping on it would turn a bad input into a hang.
    """
    if merges is None or entity_id is None:
        return entity_id
    seen, current = set(), entity_id
    while current in merges:
        if current in seen:
            raise DecisionError()
        seen.add(current)
        current = merges[current]
    return current


def decide(journal, listing, salt, row_id, kind, actor, at, token=None, revokes=None, merges=None):
    """Record one decision, returning a new journal rather than changing this one.

    Immutability is not decoration: the caller decides when a decision becomes
    durable, and a function that edited the journal in place would make "the
    file on disk still holds the old state" indistinguishable from "the write
    failed".

    `merges` is how a declared merge reaches this layer.  Two entities sharing a
    token is refused below, and that refusal is the whole reason a merge has to
    be an explicit act: it is the statement that makes the shared token a
    description of one person instead of a silent fusion of two.
    """
    current = _journal_of(journal)
    if salt_fingerprint(salt) != current['saltFingerprint']:
        # A different salt would digest the same value into a different name, so
        # every binding in this trail would be re-checked against the wrong
        # thing.  Refusing is the only honest answer.
        raise DecisionError()
    if type(kind) is not str or kind not in KINDS:
        raise DecisionError('SENSITIVE_DECISION_KIND_INVALID')
    if type(actor) is not str or not _ACTOR.match(actor) or type(at) is not str or not _AT.match(at):
        raise DecisionError()
    merges = _merges_of(merges)
    rows = _rows_of(listing)
    row = next((entry for entry in rows if entry['rowId'] == row_id), None)
    if row is None:
        raise DecisionError('SENSITIVE_DECISION_ROW_UNKNOWN')

    if kind == 'edit':
        if type(token) is not str or not _TOKEN.match(token) or revokes is not None:
            raise DecisionError('SENSITIVE_DECISION_TOKEN_INVALID'
                                if type(token) is not str or not _TOKEN.match(token)
                                else 'SENSITIVE_DECISION_KIND_INVALID')
    elif kind == REVOKE_KIND:
        if token is not None or type(revokes) is not int or isinstance(revokes, bool):
            raise DecisionError('SENSITIVE_DECISION_KIND_INVALID')
    elif token is not None or revokes is not None:
        raise DecisionError('SENSITIVE_DECISION_KIND_INVALID')
    if kind == 'confirm' and row['suggestedToken'] is None:
        # Nothing to confirm: the engine never proposed a token for this
        # occurrence, so "confirm" would silently mean "keep".  The lawyer has
        # `keep` for that, and the two must not become interchangeable just
        # because one row was left unplaced.
        raise DecisionError('SENSITIVE_DECISION_ROW_UNPLACED')

    # Validate every historical value binding before deciding what is in force.
    # A v1 record stays visible but cannot approve a v2 result.
    replay(current, listing, salt)
    effective = _effective(current['records'], _applicable(current, rows))
    if kind == REVOKE_KIND:
        standing = effective.get(row_id)
        if standing is None or standing['seq'] != revokes:
            # Revoking something that is not the standing decision is a stale
            # click or a doctored trail; either way the row would change state
            # without the record saying what it changed from.
            raise DecisionError('SENSITIVE_DECISION_REVOKE_STALE')
    elif kind in ('confirm', 'edit'):
        proposed = row['suggestedToken'] if kind == 'confirm' else token
        by_id = {entry['rowId']: entry for entry in rows}
        for other_id, record in effective.items():
            if other_id == row_id:
                continue
            other = by_id[other_id]
            other_token = _token_of(record, other)
            if other_token is None:
                continue
            # One entity may never carry two tokens, and two entities may never
            # share one.  The first would hide that the same person is called two
            # things across files - what cross-file resolution exists to prevent;
            # the second would merge two people on the published side without
            # anyone asking for a merge, and merging is a separate, explicit act
            # which is what `merges` records.  A declared merge therefore makes
            # the first rule apply across the two ids and lifts the second: they
            # *are* one person now, so they are supposed to share a token.
            same_entity = (row['entityId'] is not None and other['entityId'] is not None
                           and _canonical_entity(merges, row['entityId'])
                           == _canonical_entity(merges, other['entityId']))
            if (same_entity and other_token != proposed) or (not same_entity and other_token == proposed):
                raise DecisionError('SENSITIVE_DECISION_TOKEN_CONFLICT')

    return _append_validated_changes(current, listing, salt, rows, [(row_id, kind, token, revokes)], actor, at)


def _append_validated_changes(current, listing, salt, rows, changes, actor, at):
    """Encode the final changes validated by decide or by a complete batch plan."""
    records = list(current['records'])
    if len(records) + len(changes) > MAX_RECORDS:
        raise DecisionError('SENSITIVE_DECISION_LIMIT_EXCEEDED')
    by_id = {row['rowId']: row for row in rows}
    indexed_digest = _indexed_group_digests(rows) if len(changes) > 1 else None
    for row_id, kind, token, revokes in changes:
        row = by_id[row_id]
        seq = len(records) + 1
        record = {'seq': seq, 'rowId': row_id, 'kind': kind, 'actor': actor, 'at': at,
                  'token': token, 'revokes': revokes,
                  'valueDigest': _bound_value_digest(salt, row, listing),
                  'contextDigest': context_digest(rows, row, kind, token, indexed_digest=indexed_digest),
                  'previousDigest': records[-1]['digest'] if records else None, 'digest': None}
        record['digest'] = _record_digest(record)
        _record_of(record, seq, record['previousDigest'], 'SENSITIVE_DECISION_INPUT_INVALID')
        records.append(record)
    legacy_count = (len(current['records']) if current['decisionsVersion'] == LEGACY_DECISIONS_VERSION
                    else current['legacyRecordCount'])
    return {'decisionsVersion': DECISIONS_VERSION, 'resolutionVersion': current['resolutionVersion'],
            'saltFingerprint': current['saltFingerprint'],
            'legacyHeaderPresent': (current['decisionsVersion'] == LEGACY_DECISIONS_VERSION or
                                    current['legacyHeaderPresent']),
            'legacyRecordCount': legacy_count,
            'records': records}


def replay(journal, listing, salt):
    """The trail as a state a reader can act on, with every binding checked.

    Two refusals live here and nowhere else.  Every record must name a row this
    case has, and the digest it carries must be the digest of **that row's own
    value** - without which a decision could be lifted onto a different
    occurrence and still verify, which is exactly the move an audit trail exists
    to make visible.  The state of a row is then derived, never read from a
    field: `undecided` is the absence of a standing record and `keep` is a
    record that says so.
    """
    current = _journal_of(journal)
    _salt_of(salt)
    if salt_fingerprint(salt) != current['saltFingerprint']:
        raise DecisionError()
    rows = _rows_of(listing)
    by_id = {row['rowId']: row for row in rows}
    for record in current['records']:
        row = by_id.get(record['rowId'])
        if row is None:
            raise DecisionError('SENSITIVE_DECISION_ROW_UNKNOWN')
        if _bound_value_digest(salt, row, listing) != record['valueDigest']:
            raise DecisionError('SENSITIVE_DECISION_VALUE_MISMATCH')
    effective = _effective(current['records'], _applicable(current, rows))
    revoked, revisions = {}, {}
    for record in current['records']:
        revisions[record['rowId']] = revisions.get(record['rowId'], 0) + 1
        if record['kind'] == REVOKE_KIND:
            revoked[record['rowId']] = record
    entries = []
    for row in rows:
        standing = effective.get(row['rowId'])
        last_revoked = revoked.get(row['rowId'])
        entries.append({
            'rowId': row['rowId'], 'documentId': row['documentId'], 'categoryId': row['categoryId'],
            'risk': row['risk'], 'entityId': row['entityId'], 'placed': row['suggestedToken'] is not None,
            'state': standing['kind'] if standing is not None else UNDECIDED,
            # The token in force: a confirmed or edited row has one, a kept or
            # undecided row has none - it stays as it is.
            'token': standing['token'] if standing is not None and standing['kind'] == 'edit'
                     else (row['suggestedToken'] if standing is not None and standing['kind'] == 'confirm' else None),
            'seq': standing['seq'] if standing is not None else None,
            'actor': standing['actor'] if standing is not None else None,
            'at': standing['at'] if standing is not None else None,
            'revokedSeq': last_revoked['seq'] if last_revoked is not None else None,
            'revisionCount': revisions.get(row['rowId'], 0),
        })
    by_kind = review.count_by(current['records'], lambda record: record['kind'])
    undecided = [entry for entry in entries if entry['state'] == UNDECIDED]
    kept = [entry for entry in entries if entry['state'] == KEEP_KIND]
    return {
        'decisionsVersion': current['decisionsVersion'],
        'resolutionVersion': current['resolutionVersion'],
        'saltFingerprint': current['saltFingerprint'],
        'records': current['records'],
        'entries': entries,
        'stats': {
            'rowCount': len(rows), 'recordCount': len(current['records']),
            'undecidedCount': len(undecided), 'keptCount': len(kept),
            'settledCount': len(entries) - len(undecided),
            'unplacedCount': sum(1 for entry in entries if not entry['placed']),
            'unplacedSettledCount': sum(1 for entry in entries if not entry['placed'] and entry['state'] != UNDECIDED),
            'revokedRecordCount': by_kind.get(REVOKE_KIND, 0),
            # A row with more than one record has been changed after the fact.
            # Not an error - that is what revising a decision is - but it must be
            # countable, because "this case was reviewed" and "this case was
            # argued with" are different stories.
            'revisedRowCount': sum(1 for entry in entries if entry['revisionCount'] > 1),
            'byKind': by_kind,
            'readyToPublish': not undecided,
        },
    }


def _documents(raw):
    """The files, validated as the engine validates them elsewhere.

    Checked here rather than imported from the previous board's module on
    purpose: this layer must not become a reason for that board's evidence to go
    stale. Original spans and renderer projections use Unicode code points;
    supplementary characters are valid, while unpaired surrogates cannot bind
    to a UTF-8 source and must be refused before projection.
    """
    if type(raw) not in (list, tuple) or not raw or len(raw) > MAX_DOCUMENTS:
        raise DecisionError()
    seen, prepared = set(), []
    for entry in raw:
        if type(entry) is not dict or frozenset(entry) != frozenset(('documentId', 'text')):
            raise DecisionError()
        document_id, text = entry['documentId'], entry['text']
        if (type(document_id) is not str or not document_id or document_id in seen
                or not is_scalar_text(text)):
            raise DecisionError()
        seen.add(document_id)
        prepared.append({'documentId': document_id, 'text': text})
    return prepared


def apply_decisions(documents, listing, journal, salt):
    """The draft the decisions produce, with kept values still in it.

    This is where `keep` and undecided would otherwise become one thing: both
    leave the original text where it is, so the draft alone cannot tell them
    apart.  The result carries the per-row state as well as the text, and the
    acceptance checks that kept rows and undecided rows **add up to** every span
    that was left untouched - one number alone would not prove which of the two
    it counted, and `keptCount + undecidedCount == untouchedCount` is that
    identity stated once.  A case with an undecided row is `blocked`, not
    publishable: the
    lawyer has not finished, and a draft that looked complete would be the same
    lie a filter would tell.
    """
    view = replay(journal, listing, salt)
    rows = _rows_of(listing)
    prepared = _documents(documents)
    texts = {entry['documentId']: entry['text'] for entry in prepared}
    state_of = {entry['rowId']: entry for entry in view['entries']}
    grouped = {}
    for row in rows:
        if row['documentId'] not in texts:
            raise DecisionError('SENSITIVE_DECISION_ROW_UNKNOWN')
        grouped.setdefault(row['documentId'], []).append(row)

    if not matches(prepared, listing.get('documents')):
        raise DecisionError()
    planned, outcomes = {}, []
    for entry in prepared:
        document_id, text = entry['documentId'], entry['text']
        cursor, pieces, substituted, kept_characters = 0, [], 0, 0
        placements = []
        for row in grouped.get(document_id, ()):
            start, end = row['start'], row['end']
            if not 0 <= start < end <= len(text) or start < cursor or text[start:end] != row['text']:
                # The receipt's offsets and the file disagree about this
                # occurrence; redacting either reading would replace words nobody
                # reported, so the whole draft is refused.
                raise DecisionError()
            state = state_of[row['rowId']]['state']
            if state in ('confirm', 'edit'):
                replacement = state_of[row['rowId']]['token']
                if state == 'confirm' and row['suggestedToken'] is None:
                    raise DecisionError('SENSITIVE_DECISION_ROW_UNPLACED')
                substituted += 1
            else:
                # Kept or still undecided: the value stays, and the two reasons
                # are told apart by the row's state, not by the text.
                replacement = row['text']
                kept_characters += len(row['text'])
            pieces.append(text[cursor:start])
            pieces.append(replacement)
            cursor = end
            outcomes.append({'rowId': row['rowId'], 'documentId': document_id, 'state': state,
                             'token': replacement if state in ('confirm', 'edit') else None,
                             'replacement': replacement, 'start': start, 'end': end})
            placements.append({'rowId': row['rowId'], 'start': start, 'end': end,
                               'replacement': replacement})
        pieces.append(text[cursor:])
        planned[document_id] = {'text': ''.join(pieces), 'substitutedCount': substituted,
                                'untouchedCount': len(placements) - substituted}

    out = [{'documentId': entry['documentId'], 'text': planned[entry['documentId']]['text'],
            'length': len(planned[entry['documentId']]['text']),
            'substitutedCount': planned[entry['documentId']]['substitutedCount'],
            'untouchedCount': planned[entry['documentId']]['untouchedCount']} for entry in prepared]
    return {
        'decisionsVersion': DECISIONS_VERSION,
        'resolutionVersion': view['resolutionVersion'],
        'state': 'ready' if view['stats']['readyToPublish'] else 'blocked',
        'rows': outcomes,
        'documents': out,
        'stats': {
            'rowCount': len(rows),
            'substitutedCount': sum(document['substitutedCount'] for document in out),
            # `keptCount` counts one act and `untouchedCount` counts a shape.  A
            # kept row and an undecided row look identical in the draft, which is
            # precisely why the two totals must not share a name: one of them can
            # be subtracted from the row count and the other cannot.
            'keptCount': sum(1 for row in rows if state_of[row['rowId']]['state'] == KEEP_KIND),
            'untouchedCount': sum(document['untouchedCount'] for document in out),
            'undecidedCount': view['stats']['undecidedCount'],
            'keptCharacterCount': sum(len(row['text']) for row in rows
                                      if state_of[row['rowId']]['state'] == KEEP_KIND),
            'undecidedCharacterCount': sum(len(row['text']) for row in rows
                                           if state_of[row['rowId']]['state'] == UNDECIDED),
            'readyToPublish': view['stats']['readyToPublish'],
        },
    }


def encode(journal):
    """The trail as bytes, spelled one way in both languages.

    Canonical, so `encode(decode(encode(j)))` is `encode(j)` byte for byte.  That
    fixpoint is what makes "the state survived the restart" a comparison of two
    byte strings rather than a comparison of two objects that both claim to be
    the same.
    """
    return (_canonical(_journal_of(journal)) + '\n').encode('utf-8')


def decode(raw):
    """Read a trail back and verify it, with nothing in hand but the bytes."""
    if type(raw) not in (bytes, bytearray):
        raise DecisionError('SENSITIVE_DECISION_JOURNAL_TAMPERED')
    try:
        parsed = json.loads(bytes(raw).decode('utf-8'))
    except (UnicodeDecodeError, ValueError):
        raise DecisionError('SENSITIVE_DECISION_JOURNAL_TAMPERED') from None
    return _journal_of(parsed)


def contract():
    """The cross-language pin for this layer, for `contracts/review/`."""
    return {'schemaVersion': 1, 'decisionsVersion': DECISIONS_VERSION,
            'resolutionVersion': RESOLUTION_VERSION, 'reviewVersion': review.REVIEW_VERSION,
            'kinds': list(KINDS), 'settlingKinds': list(SETTLING_KINDS),
            'keepKind': KEEP_KIND, 'revokeKind': REVOKE_KIND, 'undecided': UNDECIDED,
            'rowStates': list(ROW_STATES),
            'recordKeys': list(RECORD_KEYS), 'journalKeys': list(JOURNAL_KEYS),
            'maxRecords': MAX_RECORDS, 'maxActor': MAX_ACTOR, 'maxSalt': MAX_SALT,
            'maxDocuments': MAX_DOCUMENTS,
            'tokenPattern': _TOKEN.pattern, 'atPattern': _AT.pattern,
            'codes': list(DecisionError.CODES)}

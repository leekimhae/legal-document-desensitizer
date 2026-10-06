"""T08.3 - the privacy audit log: identifiers, actions and outcomes, scrubbed.

F09's third sentence is "版本关系清晰可审计", and an audit trail is the part of
that which outlives the session.  What makes this layer different from every other
module in this package is that it *records* - and a record is the one thing that
cannot be taken back once it has been written.  A log line carrying a client's
name is not a bug that a later fix repairs; it is a disclosure that happened.

So this module is built the same way the rest of the package is built, around one
prohibition per rule rather than one feature per rule:

*Only identifiers, actions and outcomes.*  An entry is a fixed set of fields -
the case, who acted, what they did, what came of it, when, and a correlation id -
and each field is typed.  Nothing else can enter: the entry builder refuses an
unknown field by name, and never copies a caller's document into the record.  The
distinction matters because "we intended to log only identifiers" is a sentence,
whereas "an unknown key is a refused build" is a mechanism.  A field whose type
is a string is *not* a free-text field, and the three that look like free text
(`actor`, `objectId`, `correlationId`) are each bounded and screened.

*Scrubbed before it is written, not after.*  The lawful pre-redaction prose of a
real case is exactly the kind of text that ends up in a log by accident, so the
scrub runs on the way in.  Three passes, because they catch different things: the
vault's own `SecretRedactor` removes key material and restored values in every
spelling (`vault.SECRET_LABELS` is the vocabulary), a structural pass removes
what is *recognisably* a protected datum - a resident ID, a bank card, an e-mail,
a telephone, a case number - and a closing pass traps any long opaque token that
survives, because an unrecognised 64-character hex string is either a secret or
something that should not be there.

*The order is the point.*  The scrub runs **before** the record exists in its
stored form, and this module answers whether it did so itself rather than
delegating to the caller: `record` is the only constructor, it has no parameter
for bypassing the screen, and it returns the counts of what it removed so the
caller can see the screen working.  A caller that supplies a phrase the screen
recognises gets that phrase replaced in the stored entry, and that is measured
rather than asserted.

*The entry is the product, not the file.*  `Entry` is what the tests and the
acceptance grade, and `append` is a thin writer over it so that "what would be
written" and "what was written" cannot disagree.  Writing is the layer's only
side effect and it is deliberately narrow: the destination is re-judged by the
vault's own classifier, so the audit log lands in the internal area and never in
the publish area, and one append is one line so an interrupted run leaves whole
lines rather than a truncated one.

What this layer does not do: it is not an intrusion-detection system.  It records
what the product was asked to do and what it answered, and it cannot tell whether
the lawyer at the keyboard was the lawyer who owns the account - identity is the
caller's to establish, and this layer stores the claim it was given, marked as a
claim.  Nor does it attempt to be tamper-evident: an append-only file with a hash
chain is a different problem (and a different layer), and pretending otherwise
with a checksum nobody verifies would be the kind of decoration this project
keeps having to remove.
"""
import hashlib
import json
import os
import re
import sys

from . import categories, vault

sys.dont_write_bytecode = True

AUDIT_VERSION = 'sensitive-audit-v1'
ENTRY_VERSION = 'audit-entry-v1'

# The internal section the log lives in, and the file it is.  Pinned against
# `desktop/electron/workspace/layout.ts` by a test, exactly as the vault's two
# section names and the recovery section are: an audit log is the reason this
# section exists, so a rename has to fail the build rather than land somewhere
# unpremeditated.
AUDIT_SECTION = '04_审计与恢复'
AUDIT_NAME = 'audit-log.jsonl'
APPEND_TEMP_SUFFIX = '.writing'

# What an entry may say.  Three kinds of field, and the separation is the whole of
# the first clause: an identifier names a thing, an action names what was done, and
# an outcome names what came of it.  None of the three is a place for the contents
# of a document, and the field list is closed rather than open - an unknown key is
# refused by name rather than carried along.
FIELD_KINDS = ('identifier', 'action', 'outcome')
ENTRY_FIELDS = (
    ('entryVersion', 'outcome'),
    ('caseId', 'identifier'),
    ('actor', 'identifier'),
    ('action', 'action'),
    ('outcome', 'outcome'),
    ('occurredAt', 'outcome'),
    ('correlationId', 'identifier'),
    ('objectId', 'identifier'),
    ('categoryId', 'identifier'),
    ('recordCount', 'outcome'),
    ('redactedCount', 'outcome'),
    ('redactionLabels', 'outcome'),
)
POLICY_FIELDS = ('mode', 'reduction', 'internalOnly')

# The actions the product can take that are worth an audit line.  Not every
# function call: a trail that records everything is a trail nobody reads, and the
# question an auditor asks is "was the case opened, scanned, redacted, published,
# or unwrapped, and by whom".  Named as a closed set so that a new action is a
# deliberate addition to a list both languages hold.
AUDIT_ACTIONS = (
    'case-opened',
    'documents-imported',
    'text-scanned',
    'entities-resolved',
    'mapping-sealed',
    'review-decided',
    'release-planned',
    'release-published',
    'mapping-verified',
    'mapping-recovered',
)
# The outcomes.  Four, and the two that look equal are not: `refused` means the
# product declined to do the thing, `failed` means it tried and did not manage it.
# A reader deciding whether a case was exposed is asking which of the two a line
# records, so merging them would lose the only distinction that matters.
AUDIT_OUTCOMES = ('succeeded', 'refused', 'failed', 'abstained')

# The three fields that carry caller text, and the bounds that make them bounded
# rather than free.  A cap that truncates silently would turn an over-long name
# into a shorter name that looks complete, so an over-long value is *refused*
# instead - the caller retries with something the schema can hold.
MAX_ACTOR_CHARS = 64
MAX_OBJECT_CHARS = 128
MAX_CORRELATION_CHARS = 64
MAX_REDACTION_LABELS = 8
MAX_RECORD_COUNT = 100_000
# The clock is passed in rather than read, for the same reason the rest of this
# engine is clock-free: evidence that carries a wall-clock reading cannot be
# reproduced, and a test that compares two runs would fail at midnight.  This
# bounds the *shape*; the value is the caller's.
OCCURRED_AT_PATTERN = re.compile(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$')
CORRELATION_PATTERN = re.compile(r'^[A-Za-z0-9._-]{1,%d}$' % MAX_CORRELATION_CHARS)

# A long opaque run of hex or base64.  The recognised categories have their own
# patterns below; this is the closing pass for everything else, because a 40+
# character unbroken token in an audit line has no innocent explanation - it is
# key material, a ciphertext, or an internal id that escaped its field.
OPAQUE_TOKEN_PATTERN = re.compile(r'[A-Za-z0-9+/=_-]{40,}')

# What a protected datum looks like, structurally.  Deliberately *not* the
# scanner's rule set with its checksums: the scanner answers "is this a genuine
# instance of the category", which needs a valid check digit, whereas a log line
# has to be cleaned even when the number in it is a typo - a mistyped resident ID
# is still a resident ID on a page a lawyer will read.  So these are shape
# patterns, they are allowed to be over-eager, and over-eagerness costs only a
# replaced substring in a log.
STRUCTURAL_PATTERNS = (
    ('id-card', re.compile(r'(?<!\d)[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])'
                           r'(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)')),
    ('bank-card', re.compile(r'(?<!\d)\d{16,19}(?!\d)')),
    ('mobile', re.compile(r'(?<!\d)1[3-9]\d{9}(?!\d)')),
    ('telephone', re.compile(r'(?<!\d)0\d{2,3}[-\s]?\d{7,8}(?!\d)')),
    ('e-mail', re.compile(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}')),
    ('case-number', re.compile(r'[（(]\d{4}[）)][^\s，。；、）)]{0,20}?\d+\s*号')),
    ('unified-code', re.compile(r'(?<![0-9A-Z])[0-9A-HJ-NPQRTUWXY]{18}(?![0-9A-Z])')),
)

# The replacement.  A named placeholder rather than an empty string: a reader
# looking at the log has to be able to see that something was there and was
# removed, and a line with the value silently deleted would look like a sentence
# with a hole in it rather than like a redaction that worked.
REDACTION = '[已屏蔽]'

# Codes.  Every one is a refusal to record something, which is why there are so
# few: this layer's failure mode is writing too much, not writing nothing, and a
# vocabulary of permissive codes would be a vocabulary for justifying a leak.
AUDIT_CODES = ('SENSITIVE_AUDIT_INPUT_INVALID',
               'SENSITIVE_AUDIT_FIELD_UNKNOWN',
               'SENSITIVE_AUDIT_ACTION_UNKNOWN',
               'SENSITIVE_AUDIT_OUTCOME_UNKNOWN',
               'SENSITIVE_AUDIT_ACTOR_INVALID',
               'SENSITIVE_AUDIT_OBJECT_ID_INVALID',
               'SENSITIVE_AUDIT_CORRELATION_INVALID',
               'SENSITIVE_AUDIT_TIME_INVALID',
               'SENSITIVE_AUDIT_COUNT_INVALID',
               'SENSITIVE_AUDIT_TARGET_FORBIDDEN',
               'SENSITIVE_AUDIT_WRITE_FAILED')

# The three clauses of the task, as the three things this module does.  Named in
# the contract so that "the layer still does all three" is a statement about a
# list both languages hold rather than about a paragraph in a document.
AUDIT_STEPS = ('identifiers-only', 'scrub-before-write', 'append-internally')

# What "identifiers only" means, written as the reasons a field could not be
# allowed, so that the field table is derivable and a reader can check it.
FIELD_RULES = ('no-document-text', 'no-key-material', 'no-restored-value',
               'no-absolute-path', 'closed-set')


class AuditError(Exception):
    """An audit entry that may not be recorded.  Every code is named."""

    CODES = AUDIT_CODES

    def __init__(self, code='SENSITIVE_AUDIT_INPUT_INVALID'):
        self.code = code if code in self.CODES else 'SENSITIVE_AUDIT_INPUT_INVALID'
        super().__init__(self.code)


def _canonical(document):
    return json.dumps(document, ensure_ascii=False, sort_keys=True,
                      separators=(',', ':')).encode('utf-8')


def digest(document):
    """The entry's own fingerprint, for correlating two lines without a pointer."""
    return hashlib.sha256(_canonical(document)).hexdigest()[:32]


class Redaction:
    """What a scrub removed, and the cleaned text.

    `labels` is a sorted set of *kinds*, never of values - the same rule as
    everywhere else in this package: a report that quoted what it removed would
    be the leak it exists to prevent.  `count` is how many spans were replaced,
    which is what makes "the screen ran" a measurement instead of a claim.
    """

    __slots__ = ('text', 'labels', 'count', 'at')

    def __init__(self, text, labels, count, at):
        self.text = text
        self.labels = labels
        self.count = count
        self.at = at

    @property
    def changed(self):
        return self.count > 0

    def as_receipt(self):
        return {'labels': list(self.labels), 'count': self.count, 'at': list(self.at)}


def scrub(text, redactor=None):
    """Clean one string, reporting what was removed and where.

    `at` records the *offsets* of the replacements in the cleaned string, not in
    the original: the offsets are for a reader who wants to point at the hole in
    the line they are looking at, and an offset into text they cannot see would
    be a number with no referent.

    The three passes run in the order a leak would have to survive them: the
    engine's own secret vocabulary first (it is the longest list of exact forms
    and exactness deserves the first look), then the structural shapes, then the
    catch-all for long opaque runs.  Reversing the last two would be wrong rather
    than merely different - the opaque pass would eat a bank card before the
    structural pass could tell the reader *what* it had been.
    """
    if not isinstance(text, str):
        return Redaction('', [], 0, [])
    labels, spans = [], []

    def collect(pattern, label, source):
        for match in pattern.finditer(source):
            spans.append((match.start(), match.end(), label))

    if redactor is not None:
        for label, start, end in redactor._spans(text):
            spans.append((start, end, label))
    source = text
    collect(OPAQUE_TOKEN_PATTERN, 'opaque-token', source)
    for label, pattern in STRUCTURAL_PATTERNS:
        collect(pattern, label, source)

    if not spans:
        return Redaction(text, [], 0, [])
    # Overlapping hits are merged into one replacement, largest first, so a
    # resident ID inside a bank-card-length run of digits is replaced once and
    # labelled by whichever rule claimed the widest slice.  Two replacements
    # sharing a character would otherwise produce text that never existed.
    merged = []
    for start, end, label in sorted(spans, key=lambda span: (span[0], -span[1])):
        if merged and start < merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], end),
                          merged[-1][2] + '|' + label)
        else:
            merged.append((start, end, label))

    out, cursor, at = [], 0, []
    for start, end, label in merged:
        out.append(text[cursor:start])
        at.append(sum(len(part) for part in out))
        out.append(REDACTION)
        cursor = end
        labels.extend(label.split('|'))
    out.append(text[cursor:])
    return Redaction(''.join(out), sorted(set(labels)), len(merged), at)


def _scrubbable(entry):
    """The fields whose text the screen touches.

    Only the three caller-supplied ones.  Applying the screen to a field this
    module generated (`action`, `outcome`, `occurredAt`) would be theatre: those
    values are drawn from closed sets, so a screen over them could only ever
    find nothing, and a check that cannot fail is not evidence of anything.  The
    two numeric fields are excluded for a different reason - an integer is not
    text, and turning one into a string to scan it would change its type on the
    way into the log.
    """
    return ('actor', 'objectId', 'correlationId')


def _check_text(value, kind):
    """Validate one of the three bounded text fields, by name."""
    limits = {'actor': (MAX_ACTOR_CHARS, 'SENSITIVE_AUDIT_ACTOR_INVALID'),
              'objectId': (MAX_OBJECT_CHARS, 'SENSITIVE_AUDIT_OBJECT_ID_INVALID'),
              'correlationId': (MAX_CORRELATION_CHARS, 'SENSITIVE_AUDIT_CORRELATION_INVALID')}
    cap, code = limits[kind]
    if not isinstance(value, str) or not value.strip() or len(value) > cap:
        raise AuditError(code)
    if kind == 'correlationId' and not CORRELATION_PATTERN.match(value):
        raise AuditError(code)
    if kind != 'correlationId' and any(character in value for character in ('\n', '\r', '\t')):
        raise AuditError(code)
    return value


def entry(case_id, actor, action, outcome, occurred_at, correlation_id,
          object_id=None, category_id=None, record_count=None, policy=None,
          redactor=None):
    """Build one audit entry: identifiers, an action, an outcome, and a screen.

    This is the only constructor, and it has no way to skip the screen - the
    cleanest way to guarantee "scrubbed before write" is for the stored shape to
    be unreachable except through it.

    The result is two things, because a caller and an auditor want different
    halves: `entry` is what would be written, and `redaction` is what the screen
    removed.  Keeping the report out of the entry is what stops the receipt from
    becoming a second copy of the value.
    """
    if not isinstance(case_id, str) or not vault._CASE_ID.match(case_id or ''):
        raise AuditError()
    if action not in AUDIT_ACTIONS:
        raise AuditError('SENSITIVE_AUDIT_ACTION_UNKNOWN')
    if outcome not in AUDIT_OUTCOMES:
        raise AuditError('SENSITIVE_AUDIT_OUTCOME_UNKNOWN')
    if not isinstance(occurred_at, str) or not OCCURRED_AT_PATTERN.match(occurred_at):
        raise AuditError('SENSITIVE_AUDIT_TIME_INVALID')
    if category_id is not None and category_id not in categories.category_ids():
        raise AuditError()
    for name, count in (('recordCount', record_count),):
        if count is None:
            continue
        if not isinstance(count, int) or isinstance(count, bool) \
                or count < 0 or count > MAX_RECORD_COUNT:
            raise AuditError('SENSITIVE_AUDIT_COUNT_INVALID')

    raw = {'actor': _check_text(actor, 'actor'),
           'objectId': _check_text(object_id, 'objectId') if object_id is not None else None,
           'correlationId': _check_text(correlation_id, 'correlationId')}
    cleaned, labels, removed, offsets = {}, [], 0, []
    for name in _scrubbable(raw):
        result = scrub(raw[name], redactor) if raw[name] is not None else Redaction(None, [], 0, [])
        cleaned[name] = result.text
        labels.extend(result.labels)
        removed += result.count
        offsets.extend(result.at)

    document = {'entryVersion': ENTRY_VERSION, 'caseId': case_id, 'actor': cleaned['actor'],
                'action': action, 'outcome': outcome, 'occurredAt': occurred_at,
                'correlationId': cleaned['correlationId'], 'objectId': cleaned['objectId'],
                'categoryId': category_id, 'recordCount': record_count,
                'redactedCount': removed, 'redactionLabels': sorted(set(labels))}
    document['entryDigest'] = digest({key: value for key, value in document.items()
                                      if key != 'entryDigest'})
    receipt = Redaction(None, sorted(set(labels)), removed, sorted(set(offsets)))
    return document, receipt


def assert_known_fields(document):
    """Refuse an entry carrying a field this layer does not know.

    The first clause is "only identifiers, actions and outcomes", and the way that
    is enforced rather than intended is by closing the field list.  A caller that
    attaches `documentText` to an entry gets a named refusal, not an entry with an
    extra key that every downstream reader would have to remember to ignore.
    """
    known = {name for name, _ in ENTRY_FIELDS} | {'entryDigest'}
    unknown = sorted(set(document) - known)
    if unknown:
        raise AuditError('SENSITIVE_AUDIT_FIELD_UNKNOWN')
    return document


def classify_target(path, publish_root=vault.PUBLISH_ROOT_NAME, section=AUDIT_SECTION,
                    file_name=AUDIT_NAME):
    """Judge where the log would land, returning the section it was accepted under.

    Delegation for the same reason `recovery.classify_target` delegates: the
    vault's classifier is the one place that knows why the publish area is refused
    *before* the section is looked for, and a second implementation of that order
    would be a second answer to a question the caller must not be able to get two
    answers to.  The file name is checked here rather than through the vault,
    because the vault knows the recovery file's name and not this one.
    """
    try:
        vault.assert_mapping_target(path, publish_root, section)
    except vault.VaultError as error:
        if error.code == 'SENSITIVE_VAULT_PUBLISH_FORBIDDEN':
            raise AuditError('SENSITIVE_AUDIT_TARGET_FORBIDDEN')
        raise AuditError('SENSITIVE_AUDIT_TARGET_FORBIDDEN')
    base = os.path.basename(str(path).replace('\\', '/'))
    if base != file_name:
        raise AuditError('SENSITIVE_AUDIT_TARGET_FORBIDDEN')
    return section


def append(entries, target, publish_root=vault.PUBLISH_ROOT_NAME, *, directory_identity=None, file_identity=None):
    """Append entries to the audit log as whole lines.

    One entry is one line, and a line is written in a single `write` call after
    the destination has been judged.  The destination is judged *before* anything
    is opened, so a forbidden path is refused without a file handle ever having
    existed - the same ordering the recovery flow keeps, for the same reason:
    refusing after opening produces the same code at a higher price.

    Returns the number of lines written.  It does not return the text: a writer
    that echoed what it wrote would be an audit log with a second copy of itself
    in the caller's log.
    """
    if not isinstance(entries, (list, tuple)) or not entries:
        raise AuditError()
    payloads = []
    for record in entries:
        assert_known_fields(record)
        # Re-screened here even though `entry` already screened.  This is not
        # redundancy for its own sake: `append` is reachable with a document a
        # caller assembled, and the second screen is what makes "scrubbed before
        # write" a property of the write rather than a property of the
        # constructor.  It is idempotent on its own output, which is asserted.
        payloads.append({key: (scrub(value).text if key in _scrubbable({key: None})
                                and isinstance(value, str) else value)
                         for key, value in record.items()})
    classify_target(target, publish_root)
    directory = os.path.dirname(str(target))
    if not directory or not os.path.isdir(directory):
        raise AuditError('SENSITIVE_AUDIT_TARGET_FORBIDDEN')
    lines = ''.join(json.dumps(payload, ensure_ascii=False, sort_keys=True) + '\n'
                    for payload in payloads)
    try:
        # `a` rather than a temp-and-replace: an audit log is append-only by
        # nature, and replacing it would drop every line written before this call.
        # A partial line is impossible because the whole payload goes out in one
        # write, so a process killed mid-write leaves complete lines and at most
        # a truncation the reader can see and the next append does not hide.
        from . import checked_io
        with checked_io.pinned_directory(directory, directory_identity):
            with checked_io.writer(str(target), append=True, expected_identity=file_identity) as handle:
                handle.write(lines.encode('utf-8'))
                handle.flush()
                os.fsync(handle.fileno())
    except OSError:
        raise AuditError('SENSITIVE_AUDIT_WRITE_FAILED') from None
    return len(payloads)


def validate_product_entries(raw, case_id, limit=50):
    """Bounded product projection. Never repairs or echoes malformed log text."""
    if not isinstance(raw, bytes) or len(raw) > 1_048_576 or type(limit) is not int or not 1 <= limit <= 100 \
            or not isinstance(case_id, str) or not vault._CASE_ID.match(case_id):
        raise AuditError()
    if raw and not raw.endswith(b'\n'):
        raise AuditError()
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise AuditError()
            result[key] = value
        return result
    try:
        lines = raw.decode('utf-8').splitlines()
        entries = []
        fields = {name for name, _ in ENTRY_FIELDS} | {'entryDigest'}
        labels = set(vault.SECRET_LABELS) | {name for name, _ in STRUCTURAL_PATTERNS} | {'opaque-token'}
        for line in lines:
            if not line.strip():
                raise AuditError()
            row = json.loads(line, object_pairs_hook=unique)
            if not isinstance(row, dict):
                raise AuditError()
            assert_known_fields(row)
            if set(row) != fields or row['entryVersion'] != ENTRY_VERSION or row['caseId'] != case_id:
                raise AuditError()
            if row['action'] not in AUDIT_ACTIONS:
                raise AuditError('SENSITIVE_AUDIT_ACTION_UNKNOWN')
            if row['outcome'] not in AUDIT_OUTCOMES:
                raise AuditError('SENSITIVE_AUDIT_OUTCOME_UNKNOWN')
            if not isinstance(row['occurredAt'], str) or not OCCURRED_AT_PATTERN.match(row['occurredAt']):
                raise AuditError('SENSITIVE_AUDIT_TIME_INVALID')
            if row['categoryId'] is not None and row['categoryId'] not in categories.category_ids():
                raise AuditError()
            for name in ('recordCount', 'redactedCount'):
                count = row[name]
                if count is None and name == 'recordCount':
                    continue
                if type(count) is not int or not 0 <= count <= MAX_RECORD_COUNT:
                    raise AuditError('SENSITIVE_AUDIT_COUNT_INVALID')
            named = row['redactionLabels']
            if not isinstance(named, list) or len(named) > MAX_REDACTION_LABELS or \
                    any(not isinstance(label, str) or label not in labels for label in named) or \
                    named != sorted(set(named)) or bool(named) != bool(row['redactedCount']):
                raise AuditError()
            for name in _scrubbable(row):
                value = row[name]
                if value is None and name == 'objectId':
                    continue
                # Historical writers may have replaced the whole correlation
                # identifier with the pinned marker. Preserve that screened
                # shape while refusing free prose in identifier fields.
                _check_text(value.replace(REDACTION, 'A') if name == 'correlationId' else value, name)
                if not re.fullmatch(r'(?:[A-Za-z0-9._:-]|\[已屏蔽\])+', value):
                    raise AuditError()
                if scrub(value).changed or re.search(r'[A-Za-z]:[\\/]|\\\\|^/', value):
                    raise AuditError()
            if row['entryDigest'] != digest({key: value for key, value in row.items() if key != 'entryDigest'}):
                raise AuditError()
            entries.append(row)
            if len(entries) > 10_000:
                raise AuditError()
        result = {'entries': entries[-limit:], 'total': len(entries), 'truncated': len(entries) > limit}
        if len(_canonical(result)) > 524_288:
            raise AuditError()
        return result
    except (ValueError, TypeError, KeyError, UnicodeError):
        raise AuditError() from None


def read_entries(path):
    """Every recorded entry, parsed.  A reader for the acceptance, not the product.

    Blank trailing lines are skipped rather than treated as records: an append
    that ends a file with a newline is normal, and counting the empty string after
    it as an entry would make "how many lines are in the log" depend on how the
    file was read.
    """
    with open(path, encoding='utf-8') as handle:
        return [json.loads(line) for line in handle if line.strip()]


def contract():
    """The cross-language pin for this layer, for `contracts/sensitive/`."""
    return {'schemaVersion': 1, 'auditVersion': AUDIT_VERSION,
            'entryVersion': ENTRY_VERSION,
            'auditSection': AUDIT_SECTION, 'auditName': AUDIT_NAME,
            'appendTempSuffix': APPEND_TEMP_SUFFIX,
            'steps': list(AUDIT_STEPS), 'fieldRules': list(FIELD_RULES),
            'fields': [{'name': name, 'kind': kind} for name, kind in ENTRY_FIELDS],
            # The three fields the caller may put text into - the ones the screen
            # touches - travel in the pin rather than being re-derived by a
            # renderer, because "which fields does the screen cover" is the second
            # clause of the task and a reader has to be able to check it without a
            # round trip.  Derived from `_scrubbable` so that the pin cannot list a
            # field the engine does not actually screen.
            'scrubbedFields': list(_scrubbable({})),
            'policyFields': list(POLICY_FIELDS),
            'actions': list(AUDIT_ACTIONS), 'outcomes': list(AUDIT_OUTCOMES),
            'secretLabels': list(vault.SECRET_LABELS),
            'redaction': REDACTION,
            'limits': {'actorChars': MAX_ACTOR_CHARS, 'objectChars': MAX_OBJECT_CHARS,
                       'correlationChars': MAX_CORRELATION_CHARS,
                       'redactionLabels': MAX_REDACTION_LABELS,
                       'recordCount': MAX_RECORD_COUNT},
            'structuralLabels': [label for label, _ in STRUCTURAL_PATTERNS],
            'codes': list(AUDIT_CODES),
            'vaultVersion': vault.VAULT_VERSION, 'vaultCodes': list(vault.VaultError.CODES)}

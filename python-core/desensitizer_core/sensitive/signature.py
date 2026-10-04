"""T08.4 - the lawyer's signature over a published version.

F09's first sentence is "由律师发起、机器执行，律师复核后发布", and T08.3 recorded
the *acts*.  This layer records the **claim**: not "the release was published" but
"*this named reviewer* approved *this release*, under *these rules*, against *this
safety report*, over *these bytes*".  The task states the four things such a record
has to carry - 复核人、规则版本、安全报告、材料哈希 - and they are four different
kinds of thing, which is why the field table here is grouped by kind rather than
listed: a reader has to be able to see that each of the four was answered by
something, and the four are not interchangeable.

What makes this harder than an audit line is that three of the four are *claims
about other documents*, and a claim about a document is worth nothing unless the
layer re-derives it rather than copying it:

*Rules version.*  The caller does not get to say which rules were used.
`RULE_SET_VERSION` and `POLICY_VERSION` are read out of the engine's own catalogue
at record time, so "signed under rules v4" is a fact about the binary that signed
rather than a string the signer supplied.  A caller who could pass the rule version
could sign a v3 release while the engine applied v4.

*Safety report.*  The report is attested, not attached, and it is refused in three
distinguishable states - the same three-way shape T08.2 uses for its warning, with
the third state deliberately different.  `ABSENT` is a report that was never
produced, `DRIFT` is a report whose own digest does not match the one the manifest
binds in `provenance.reportDigest` - the two documents contradict each other, so
this is not a release with a bad report but a release whose paperwork disagrees
with itself - and `BLOCKED` is a report that is mine, self-consistent, and says
*no*: it did not converge, or it refused references.  T08.2's third state was a
self-consistent warning *belonging to someone else*; here the report belongs to
this release and the refusal is its content.  Collapsing the three would lose
exactly the distinction a reader needs: whether to regenerate, to re-plan, or to
go and fix the document.

*Material hashes.*  Every entry's bytes are re-read from the release directory and
hashed again; the recorded root is the one derived from **those** bytes.  The
manifest's own `contentDigest` is not trusted and not copied - it is the thing
being checked, and a signature that recorded the manifest's claim would attest the
manifest rather than the release.  The aggregate is the same quantity
`atomic_release.content_digest` derives, and a product test asserts the two agree
so that this rule cannot drift into being a second answer; the *implementation* is
repeated here rather than imported because this package must not depend on
`publish` - the two boards are independent, and a dependency from the engine onto
the publisher would make every earlier sensitive board's evidence move whenever
T07 changed.

The reviewer is the one field where this layer deliberately diverges from T08.3.
There the screen rewrites and the cleaned value is recorded, because an audit line
*narrates* and a scrubbed narration is still true.  A signature *asserts who*, and
a signature whose reviewer identifier was silently rewritten attests a different
person from the one named - so here the screen is a **gate**: if it finds anything
in the reviewer field the record is refused rather than laundered, and the caller
retries with an identifier the schema can hold.  The reviewer is also an
*identifier*, not a name - `ID` is what an audit trail should carry, and a name
written into a signature is the same disclosure T08.3 exists to prevent.

What this layer does not do: it is not a cryptographic signature.  Nothing here
proves the reviewer is who the identifier says, and nothing here makes the record
unforgeable - the ledger is append-only and single-line-per-write, exactly as the
audit log is, and the same remark applies: a hash chain would be a different board
and pretending otherwise with a checksum nobody verifies is the decoration this
project keeps having to remove.  The layer's job is that a published version
carries a record naming all four things and that the record could not have been
written without the release being on disk and whole.
"""
import hashlib
import json
import os
import re
import stat
import sys

from . import audit, categories, vault

sys.dont_write_bytecode = True

SIGN_VERSION = 'sensitive-signature-v1'
RECORD_VERSION = 'release-signature-v1'

# The internal section the ledger lives in - the same one T08.3 writes the audit
# log to, because both are the durable traces the product keeps about itself, and
# a second section for the second trace would be a second place to look.  Pinned
# against `desktop/electron/workspace/layout.ts` by a test, like the vault's
# sections and T08.3's: a rename has to fail the build.
SIGNATURE_SECTION = '04_审计与恢复'
SIGNATURE_NAME = 'release-signatures.jsonl'
SIGNATURE_TEMP_SUFFIX = '.writing'

# The manifest T07.4 leaves beside a version.  Named here because this layer
# *reads* it and a rename over there has to break here rather than silently turn
# every signature into a refusal.
MANIFEST_NAME = 'manifest.json'
MANIFEST_KEYS = ('schemaVersion', 'releaseVersion', 'releaseId', 'entries', 'counts',
                 'contentDigest', 'provenance')
PROVENANCE_KEYS = ('sourcePlanDigest', 'indexDigest', 'reportDigest')
MATERIAL_KEYS = ('path', 'byteSize', 'digest')

# What a signature may say.  Seven kinds, and the four the task names each get
# their own: `signer` 复核人, `rules` 规则版本, `report` 安全报告, `materials`
# 材料哈希.  `release` names which version is being signed, `identifier` carries the
# correlation handle, and `outcome` is the record's own metadata.  The separation is
# not decoration - it is what lets a check assert that each of the four clauses was
# answered *by something*, which a flat list of names could not.
FIELD_KINDS = ('release', 'signer', 'rules', 'report', 'materials', 'identifier', 'outcome')
RECORD_FIELDS = (
    ('recordVersion', 'outcome'),
    ('releaseId', 'release'),
    ('manifestDigest', 'release'),
    ('reviewer', 'signer'),
    ('ruleSetVersion', 'rules'),
    ('policyVersion', 'rules'),
    ('reportDigest', 'report'),
    ('reportDocumentCount', 'report'),
    ('reportRefusedCount', 'report'),
    ('materialCount', 'materials'),
    ('materialRoot', 'materials'),
    ('signedAt', 'outcome'),
    ('correlationId', 'identifier'),
)

# The four things recorded, in the order the task states them, paired with the kind
# of field that answers for each.  This is the one table that makes "all four were
# recorded" checkable: a field table alone would list thirteen names, and a reader
# asking "where is the safety report answered" would have to know which of the
# thirteen it was.
SIGN_STEPS = ('reviewer-recorded', 'rules-version-recorded',
              'report-attested', 'materials-rehashed')
STEP_KINDS = (('reviewer-recorded', 'signer'),
              ('rules-version-recorded', 'rules'),
              ('report-attested', 'report'),
              ('materials-rehashed', 'materials'))

# What "records" means, written as the reasons a field could not be allowed, so the
# table is derivable rather than asserted.  Same five as T08.3's, because the same
# prohibition is being kept: a signature is a small document that must not become a
# copy of the case.
FIELD_RULES = ('no-document-text', 'no-key-material', 'no-restored-value',
               'no-absolute-path', 'closed-set')

# The two fields the screen touches, and what happens when it finds something.
# This is the divergence from T08.3 made explicit: `rewrite` keeps the audit
# layer's behaviour for the correlation handle (it narrates nothing, it is a
# handle, and a cleaned handle still points at the same run), while `refuse` makes
# the reviewer a gate, because a signature about the wrong person is worse than no
# signature.
SCREEN_POLICY = (('reviewer', 'refuse'), ('correlationId', 'rewrite'))

# The safety report's vocabulary.  Only the keys this layer reads are named
# individually; the whole key set is pinned as well, so a report that grew a key
# this layer would ignore is a refusal rather than a silently narrower reading.
REPORT_KEYS = ('schemaVersion', 'publishVersion', 'releaseId', 'documents', 'findings',
               'byKind', 'byFamily', 'stats', 'reportDigest')
REPORT_STATS_KEYS = ('documentCount', 'converged', 'refusedReferenceCount')

# Bounds.  A reviewer identifier is an identifier, so it is short and shaped; a
# material list is bounded because an unbounded one is a denial-of-service on the
# release directory; and a material larger than the release's own per-file ceiling
# is a file the publisher could not have produced.
MAX_REVIEWER_CHARS = 64
MAX_CORRELATION_CHARS = 64
MAX_MATERIALS = 4096
MAX_MATERIAL_BYTES = 1_048_576
DIGEST_LENGTH = 64

# The clock is passed in, as everywhere else in this engine: evidence carrying a
# wall-clock reading cannot be reproduced.  This bounds the *shape*.
SIGNED_AT_PATTERN = re.compile(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$')
REVIEWER_PATTERN = re.compile(r'^[A-Za-z0-9._-]{1,%d}$' % MAX_REVIEWER_CHARS)
DIGEST_PATTERN = re.compile(r'^[0-9a-f]{%d}$' % DIGEST_LENGTH)
RELEASE_ID_PATTERN = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}'
                                r'-[0-9a-f]{12}$')
# A material is named release-relative, exactly as T07.4 spells it in the manifest.
# The pattern is a *shape* rule and it is deliberately narrow: no leading slash, no
# drive letter, no `.` or `..` component, no empty component.  A path the pattern
# rejects is refused before the filesystem is asked anything, which is why the
# traversal question never has to be answered for a malformed path.
MATERIAL_PATH_PATTERN = re.compile(r'^[A-Za-z0-9][A-Za-z0-9._-]*(?:/[A-Za-z0-9][A-Za-z0-9._-]*)*$')

# Codes.  Every one is a refusal to sign or to record, which is why the vocabulary
# is a list of reasons rather than of outcomes: this layer's failure mode is a
# signature that says more than it can support, and a permissive code would be a
# code for certifying something nobody checked.
SIGN_CODES = ('SENSITIVE_SIGN_INPUT_INVALID',
              'SENSITIVE_SIGN_FIELD_UNKNOWN',
              'SENSITIVE_SIGN_REVIEWER_INVALID',
              'SENSITIVE_SIGN_CORRELATION_INVALID',
              'SENSITIVE_SIGN_TIME_INVALID',
              'SENSITIVE_SIGN_MANIFEST_INVALID',
              'SENSITIVE_SIGN_REPORT_ABSENT',
              'SENSITIVE_SIGN_REPORT_DRIFT',
              'SENSITIVE_SIGN_REPORT_BLOCKED',
              'SENSITIVE_SIGN_MATERIAL_MISSING',
              'SENSITIVE_SIGN_MATERIAL_MISMATCH',
              'SENSITIVE_SIGN_ALREADY_SIGNED',
              'SENSITIVE_SIGN_LEDGER_INVALID',
              'SENSITIVE_SIGN_TARGET_FORBIDDEN',
              'SENSITIVE_SIGN_WRITE_FAILED')


class SignatureError(Exception):
    """A signature that may not be recorded.  Every code is named."""

    CODES = SIGN_CODES

    def __init__(self, code='SENSITIVE_SIGN_INPUT_INVALID'):
        self.code = code if code in self.CODES else 'SENSITIVE_SIGN_INPUT_INVALID'
        super().__init__(self.code)


# ---------------------------------------------------------------------------
# Digests
# ---------------------------------------------------------------------------
def _canonical(document):
    return json.dumps(document, ensure_ascii=False, sort_keys=True,
                      separators=(',', ':')).encode('utf-8')


def _digest(document):
    return hashlib.sha256(_canonical(document)).hexdigest()


def digest(document):
    """A document's own fingerprint, for the record's `recordDigest`."""
    return _digest(document)[:32]


def content_root(entries):
    """A version summarised as paths, sizes and bytes.

    The same quantity `atomic_release.content_digest` derives, deliberately: the
    signature's `materialRoot` and the manifest's `contentDigest` have to be
    comparable, and two different summaries of one tree would make "the release
    the signer saw is the release on disk" unanswerable.  Implemented here rather
    than imported because this package must not depend on `publish` - see the
    module docstring - and a product test asserts the two rules agree, so the
    repetition cannot become a second answer.
    """
    if not isinstance(entries, (list, tuple)):
        raise SignatureError()
    return _digest([{'path': entry['path'], 'byteSize': entry['byteSize'],
                     'digest': entry['digest']} for entry in entries])


def report_digest(report):
    """The safety report's own digest, recomputed over everything but itself.

    The rule the report's producer used: the digest covers the document with the
    digest field removed, so recomputing it is a check rather than a copy.  The
    same reason as everywhere in this project - a stored checksum that is compared
    instead of recomputed attests the storage, not the content.
    """
    if not isinstance(report, dict):
        raise SignatureError('SENSITIVE_SIGN_REPORT_ABSENT')
    body = {key: value for key, value in report.items() if key != 'reportDigest'}
    return _digest(body)


# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
def _parts(path):
    return [part for part in str(path).replace('\\', '/').split('/')
            if part and part not in ('.', '..')]


def _fold(part):
    return part.casefold() if os.name == 'nt' else part


def is_inside(root, candidate):
    """Whether `candidate` is `root` or lives under it, compared by component.

    A string prefix test answers yes for `<parent>/release-extra` when the root is
    `<parent>/release`.  The rule is the one T07.4 and T07.5 both keep, restated
    here for the same reason `content_root` is: no dependency from this package on
    `publish`, and a product test asserts the two agree.
    """
    root_parts = [_fold(part) for part in _parts(os.path.realpath(root))]
    candidate_parts = [_fold(part) for part in _parts(os.path.realpath(candidate))]
    if len(candidate_parts) < len(root_parts):
        return False
    return candidate_parts[:len(root_parts)] == root_parts


def _lands_elsewhere(full):
    """Whether this path is not where its bytes are.

    Asked by where the path lands, never by what kind of link it is - a Windows
    directory junction is reported by neither `os.path.islink` nor a reference
    count, and the only question that survives both is whether the path resolves
    to itself.  T07.3 does not let a link into a release, so this is defence in
    depth: a version that somehow carries one is not a version this layer signs.
    """
    landed = os.path.realpath(full)
    return os.path.normcase(landed) != os.path.normcase(os.path.abspath(full))


def _as_path(value):
    """A path as a string, or None if it is not one.

    `os.PathLike` is accepted as well as `str` on purpose: a caller's natural
    handle on a directory is a `Path`, and refusing it would make the layer's
    strictness land on the caller's choice of type rather than on the release.  The
    distinction still has to exist, because `None` and an integer are not paths and
    have to be refused as such rather than turned into one by `str()`.
    """
    if isinstance(value, str):
        return value
    if isinstance(value, os.PathLike):
        try:
            return os.fspath(value)
        except TypeError:
            return None
    return None


def _read_bytes(path):
    with open(path, 'rb') as handle:
        return handle.read()


# ---------------------------------------------------------------------------
# The screen
# ---------------------------------------------------------------------------
class Screen:
    """What the screen found in the two fields it touches.

    `count` is a count of spans and `labels` a sorted set of *kinds*, never of
    values: a receipt that quoted what it removed would be the disclosure the
    screen exists to prevent.
    """

    __slots__ = ('count', 'labels')

    def __init__(self, count=0, labels=()):
        self.count = count
        self.labels = sorted(set(labels))

    @property
    def clean(self):
        return self.count == 0

    def as_receipt(self):
        return {'count': self.count, 'labels': list(self.labels)}


def _screened(value, field, redactor=None):
    """Run the screen over one field and apply this field's policy.

    `audit.scrub` is reused rather than re-written: there is one opinion in this
    package about what a protected datum looks like, and a second one here would
    be a second list of patterns to keep in step.  What differs per field is the
    *policy*, not the screen.
    """
    policy = dict(SCREEN_POLICY)[field]
    result = audit.scrub(value, redactor) if isinstance(value, str) else None
    if result is None:
        return '', Screen()
    if policy == 'refuse' and result.changed:
        raise SignatureError('SENSITIVE_SIGN_REVIEWER_INVALID')
    return result.text, Screen(result.count, result.labels)


def _scrubbable(record):
    """The fields the screen touches, in the order the policy table declares them."""
    return tuple(field for field, _ in SCREEN_POLICY)


def _scrubbable_fields():
    return _scrubbable({})


# ---------------------------------------------------------------------------
# The four clauses
# ---------------------------------------------------------------------------
def _checked_manifest(manifest):
    """The manifest, or the refusal its shape earns.

    The key set is compared as a set, not checked by presence: a manifest carrying
    an extra key is a manifest this layer does not know how to read, and reading
    the parts it recognises would be reading a document nobody wrote.
    """
    if not isinstance(manifest, dict) or set(manifest) != set(MANIFEST_KEYS):
        raise SignatureError('SENSITIVE_SIGN_MANIFEST_INVALID')
    release_id = manifest['releaseId']
    if not isinstance(release_id, str) or not RELEASE_ID_PATTERN.match(release_id):
        raise SignatureError('SENSITIVE_SIGN_MANIFEST_INVALID')
    entries = manifest['entries']
    if not isinstance(entries, list) or not entries or len(entries) > MAX_MATERIALS:
        raise SignatureError('SENSITIVE_SIGN_MANIFEST_INVALID')
    for entry in entries:
        if not isinstance(entry, dict) or set(entry) != set(MATERIAL_KEYS):
            raise SignatureError('SENSITIVE_SIGN_MANIFEST_INVALID')
        if not isinstance(entry['path'], str) or not isinstance(entry['byteSize'], int) \
                or isinstance(entry['byteSize'], bool) or entry['byteSize'] < 0 \
                or entry['byteSize'] > MAX_MATERIAL_BYTES:
            raise SignatureError('SENSITIVE_SIGN_MANIFEST_INVALID')
        if not isinstance(entry['digest'], str) or not DIGEST_PATTERN.match(entry['digest']):
            raise SignatureError('SENSITIVE_SIGN_MANIFEST_INVALID')
    if not isinstance(manifest['contentDigest'], str) \
            or not DIGEST_PATTERN.match(manifest['contentDigest']):
        raise SignatureError('SENSITIVE_SIGN_MANIFEST_INVALID')
    provenance = manifest['provenance']
    if not isinstance(provenance, dict) or set(provenance) != set(PROVENANCE_KEYS):
        raise SignatureError('SENSITIVE_SIGN_MANIFEST_INVALID')
    return manifest


def classify_reviewer(value, redactor=None):
    """The first clause as a question: is this an identifier this layer will sign for?

    Returns the screened identifier and raises on refusal, rather than returning a
    boolean: a boolean is a value a caller can forget to read, and the whole point
    of this field being a gate is that it cannot be stepped around.  Shape first,
    then the screen - both are needed and neither is redundant, because the pattern
    is what makes this an *identifier* rather than a name (a Chinese name fails it,
    which is the point) while the screen is what catches an identifier-shaped string
    that is really a telephone number (`13800138000` satisfies the pattern and is
    not a handle).

    Exposed rather than kept private so that the TypeScript twin has something
    exact to mirror: whether a candidate reviewer is acceptable is a judgement the
    workbench has to make as the lawyer types, and two implementations that
    disagreed would ship a form that accepted what the engine refuses.
    """
    if not isinstance(value, str) or not REVIEWER_PATTERN.match(value):
        raise SignatureError('SENSITIVE_SIGN_REVIEWER_INVALID')
    cleaned, screen = _screened(value, 'reviewer', redactor)
    if not cleaned:
        raise SignatureError('SENSITIVE_SIGN_REVIEWER_INVALID')
    return cleaned


def _checked_reviewer(reviewer, redactor=None):
    """The reviewer identifier, and the screen receipt for it.

    The receipt is empty *by construction* rather than by accident: this field's
    policy is `refuse`, so a value the screen touches never gets past
    `classify_reviewer`, and a reviewer carrying something would have been refused
    above.  Returning an empty receipt rather than skipping the field keeps the
    receipt's shape the same for both of the fields the screen covers, which is
    what lets the acceptance read one shape instead of two.
    """
    return classify_reviewer(reviewer, redactor), Screen()


def _checked_report(manifest, report):
    """The safety report, in one of its three distinguishable states.

    Returns `(digest, document_count, refused_count)`.  The report is not attached
    to the record and its body never enters it: what the signature carries is the
    report's digest and two counts, so the signature is a claim *about* the report
    rather than a second copy of it.
    """
    if report is None:
        raise SignatureError('SENSITIVE_SIGN_REPORT_ABSENT')
    if not isinstance(report, dict) or set(report) != set(REPORT_KEYS):
        raise SignatureError('SENSITIVE_SIGN_REPORT_DRIFT')
    if not isinstance(report.get('stats'), dict) \
            or not set(REPORT_STATS_KEYS) <= set(report['stats']):
        raise SignatureError('SENSITIVE_SIGN_REPORT_DRIFT')
    # Two things have to line up before the report can be said to be *this*
    # release's: the digest recomputed over its own body has to be the one the
    # manifest binds, and it has to name the release being signed.  Either
    # failing means the paperwork contradicts itself, which is a different fault
    # from a report that is consistent and says no.
    if report['releaseId'] != manifest['releaseId']:
        raise SignatureError('SENSITIVE_SIGN_REPORT_DRIFT')
    recomputed = report_digest(report)
    claimed = report.get('reportDigest')
    bound = manifest['provenance']['reportDigest']
    if not isinstance(claimed, str) or not DIGEST_PATTERN.match(claimed) \
            or claimed != recomputed or not isinstance(bound, str) or bound != recomputed:
        raise SignatureError('SENSITIVE_SIGN_REPORT_DRIFT')
    stats = report['stats']
    converged = stats['converged']
    refused = stats['refusedReferenceCount']
    documents = stats['documentCount']
    if not isinstance(converged, bool) or isinstance(refused, bool) \
            or not isinstance(refused, int) or refused < 0 \
            or isinstance(documents, bool) or not isinstance(documents, int) or documents < 0:
        raise SignatureError('SENSITIVE_SIGN_REPORT_DRIFT')
    if not converged or refused > 0:
        raise SignatureError('SENSITIVE_SIGN_REPORT_BLOCKED')
    return recomputed, documents, refused


def _checked_materials(manifest, release_directory):
    """Every material re-read from disk, or the refusal its bytes earn.

    Returns `(root, count)`.  The root is derived from the bytes just read, never
    from the manifest's `contentDigest`: the manifest is the claim under test, and
    a signature that recorded the claim would attest the manifest rather than the
    release.  The manifest's own `counts.entryCount` is likewise checked rather
    than copied.
    """
    directory = _as_path(release_directory)
    if directory is None or not os.path.isdir(directory):
        raise SignatureError('SENSITIVE_SIGN_MATERIAL_MISSING')
    root = os.path.realpath(directory)
    rehashed = []
    for entry in manifest['entries']:
        relative = entry['path']
        if not MATERIAL_PATH_PATTERN.match(relative):
            # Refused before the filesystem is asked: a malformed path is not a
            # missing file, and answering it with "missing" would send a reader
            # looking for something that was never nameable.
            raise SignatureError('SENSITIVE_SIGN_MATERIAL_MISMATCH')
        full = os.path.join(root, *relative.split('/'))
        if not is_inside(root, full) or _lands_elsewhere(full) or not os.path.isfile(full):
            raise SignatureError('SENSITIVE_SIGN_MATERIAL_MISSING')
        data = _read_bytes(full)
        size = len(data)
        digest = hashlib.sha256(data).hexdigest()
        if size != entry['byteSize'] or digest != entry['digest']:
            raise SignatureError('SENSITIVE_SIGN_MATERIAL_MISMATCH')
        rehashed.append({'path': relative, 'byteSize': size, 'digest': digest})
    root_digest = content_root(rehashed)
    counts = manifest.get('counts')
    if not isinstance(counts, dict) or counts.get('entryCount') != len(rehashed):
        raise SignatureError('SENSITIVE_SIGN_MATERIAL_MISMATCH')
    if root_digest != manifest['contentDigest']:
        raise SignatureError('SENSITIVE_SIGN_MATERIAL_MISMATCH')
    return root_digest, len(rehashed)


def manifest_digest(release_directory):
    """The digest of the manifest *file*, as T07.4's pointer records it.

    Raw bytes rather than canonical JSON: T07.4 hashes the file it wrote
    (`_digest_bytes(_read_bytes(...))`), so this has to be the same quantity or
    the signature's `manifestDigest` would not be comparable with the pointer's.
    """
    return hashlib.sha256(_read_bytes(os.path.join(release_directory, MANIFEST_NAME))).hexdigest()


def _checked_manifest_snapshot(manifest, release_directory):
    """Validate and hash one disk read; never hash a second, unchecked read."""
    def unique_object(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError('duplicate manifest key')
            result[key] = value
        return result

    try:
        raw = _read_bytes(os.path.join(release_directory, MANIFEST_NAME))
        snapshot = _checked_manifest(json.loads(raw.decode('utf-8'),
                                                object_pairs_hook=unique_object))
        if _canonical(snapshot) != _canonical(manifest):
            raise SignatureError('SENSITIVE_SIGN_MANIFEST_INVALID')
    except (OSError, ValueError, TypeError, RecursionError):
        raise SignatureError('SENSITIVE_SIGN_MANIFEST_INVALID') from None
    return snapshot, hashlib.sha256(raw).hexdigest()


# ---------------------------------------------------------------------------
# The record
# ---------------------------------------------------------------------------
RECORD_KEYS = tuple(name for name, _ in RECORD_FIELDS)


def _document(values):
    """Assemble a record from its thirteen values, and fingerprint it.

    Written as an explicit literal rather than by walking `RECORD_FIELDS` on
    purpose.  Building it from the table would make the import-time equality
    between the table and the document tautological - a check that cannot fail -
    whereas a literal is a second, independently written statement of what a
    record carries, and the two then have to be made to agree.  That is the same
    arrangement as T08.3's `entry` versus `ENTRY_FIELDS`, and the same reason: a
    table that agrees with itself is not evidence of anything.
    """
    document = {'recordVersion': RECORD_VERSION,
                'releaseId': values['releaseId'],
                'manifestDigest': values['manifestDigest'],
                'reviewer': values['reviewer'],
                'ruleSetVersion': values['ruleSetVersion'],
                'policyVersion': values['policyVersion'],
                'reportDigest': values['reportDigest'],
                'reportDocumentCount': values['reportDocumentCount'],
                'reportRefusedCount': values['reportRefusedCount'],
                'materialCount': values['materialCount'],
                'materialRoot': values['materialRoot'],
                'signedAt': values['signedAt'],
                'correlationId': values['correlationId']}
    document['recordDigest'] = digest(document)
    return document


def record(manifest, report, release_directory, reviewer, signed_at, correlation_id,
           redactor=None):
    """Build one signature record: four things recorded, in order, with refusals.

    This is the only constructor and it has no way to skip any of the four
    clauses - a caller cannot sign a release whose report is blocked, whose bytes
    have moved, or whose reviewer the screen touched, because there is no parameter
    that would let it.  Returns `(document, receipt)`: what would be written, and
    what the screen did.  Keeping the receipt out of the document is what stops the
    receipt from becoming a second copy of anything.
    """
    manifest = _checked_manifest(manifest)

    # Clause one: 复核人.  The human is gated first, because a signature about the
    # wrong person makes the other three clauses moot.
    if not isinstance(signed_at, str) or not SIGNED_AT_PATTERN.match(signed_at):
        raise SignatureError('SENSITIVE_SIGN_TIME_INVALID')
    if not isinstance(correlation_id, str) or not correlation_id.strip() \
            or len(correlation_id) > MAX_CORRELATION_CHARS \
            or not audit.CORRELATION_PATTERN.match(correlation_id):
        raise SignatureError('SENSITIVE_SIGN_CORRELATION_INVALID')
    cleaned_reviewer, screen = _checked_reviewer(reviewer, redactor)
    cleaned_correlation, second = _screened(correlation_id, 'correlationId', redactor)
    if not cleaned_correlation:
        raise SignatureError('SENSITIVE_SIGN_CORRELATION_INVALID')

    # Clause two: 规则版本.  Read out of the engine, never accepted from the
    # caller - see the module docstring.
    rule_set_version = categories.RULE_SET_VERSION
    policy_version = categories.POLICY_VERSION

    # Clause three: 安全报告.
    report_sha, report_documents, report_refused = _checked_report(manifest, report)

    # Clause four: 材料哈希.
    root, material_count = _checked_materials(manifest, release_directory)
    manifest, manifest_sha = _checked_manifest_snapshot(manifest, release_directory)

    values = {'recordVersion': RECORD_VERSION, 'releaseId': manifest['releaseId'],
              'manifestDigest': manifest_sha,
              'reviewer': cleaned_reviewer, 'ruleSetVersion': rule_set_version,
              'policyVersion': policy_version, 'reportDigest': report_sha,
              'reportDocumentCount': report_documents,
              'reportRefusedCount': report_refused, 'materialCount': material_count,
              'materialRoot': root, 'signedAt': signed_at,
              'correlationId': cleaned_correlation}
    receipt = Screen(screen.count + second.count, screen.labels + second.labels)
    return _document(values), receipt


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('duplicate key')
        result[key] = value
    return result


def record_from_snapshot(manifest_bytes, report, material_readings, reviewer,
                         signed_at, correlation_id, redactor=None):
    """Judge Main's locked native readings without filesystem access.

    The bytes parsed here are also the bytes hashed. Material facts are closed
    scalar readings from Main, never renderer claims or engine paths.
    """
    try:
        if type(manifest_bytes) is not bytes:
            raise ValueError('manifest bytes required')
        manifest = _checked_manifest(json.loads(manifest_bytes.decode('utf-8'),
                                                object_pairs_hook=_unique_object))
    except (ValueError, TypeError, RecursionError):
        raise SignatureError('SENSITIVE_SIGN_MANIFEST_INVALID') from None
    if not isinstance(signed_at, str) or not SIGNED_AT_PATTERN.fullmatch(signed_at):
        raise SignatureError('SENSITIVE_SIGN_TIME_INVALID')
    if not isinstance(correlation_id, str) or not correlation_id.strip() \
            or len(correlation_id) > MAX_CORRELATION_CHARS \
            or not audit.CORRELATION_PATTERN.fullmatch(correlation_id):
        raise SignatureError('SENSITIVE_SIGN_CORRELATION_INVALID')
    cleaned_reviewer, screen = _checked_reviewer(reviewer, redactor)
    cleaned_correlation, second = _screened(correlation_id, 'correlationId', redactor)
    if not cleaned_correlation:
        raise SignatureError('SENSITIVE_SIGN_CORRELATION_INVALID')
    report_sha, report_documents, report_refused = _checked_report(manifest, report)
    if not isinstance(material_readings, list) \
            or len(material_readings) != len(manifest['entries']):
        raise SignatureError('SENSITIVE_SIGN_MATERIAL_MISMATCH')
    readings = {}
    for reading in material_readings:
        if not isinstance(reading, dict) or set(reading) != set(MATERIAL_KEYS) \
                or type(reading['path']) is not str \
                or (reading['path'] != '案件材料索引.md' \
                    and not MATERIAL_PATH_PATTERN.fullmatch(reading['path'])) \
                or type(reading['byteSize']) is not int \
                or not 0 <= reading['byteSize'] <= MAX_MATERIAL_BYTES \
                or type(reading['digest']) is not str \
                or not DIGEST_PATTERN.fullmatch(reading['digest']) \
                or reading['path'] in readings:
            raise SignatureError('SENSITIVE_SIGN_MATERIAL_MISMATCH')
        readings[reading['path']] = dict(reading)
    paths = [entry['path'] for entry in manifest['entries']]
    if len(set(paths)) != len(paths) or set(paths) != set(readings):
        raise SignatureError('SENSITIVE_SIGN_MATERIAL_MISMATCH')
    rehashed = [readings[path] for path in paths]
    if any(entry != reading for entry, reading in zip(manifest['entries'], rehashed)):
        raise SignatureError('SENSITIVE_SIGN_MATERIAL_MISMATCH')
    root = content_root(rehashed)
    counts = manifest.get('counts')
    if not isinstance(counts, dict) or set(counts) != {'entryCount', 'byteCount'} \
            or type(counts['entryCount']) is not int \
            or type(counts['byteCount']) is not int \
            or counts['entryCount'] != len(rehashed) \
            or counts['byteCount'] != sum(row['byteSize'] for row in rehashed) \
            or root != manifest['contentDigest']:
        raise SignatureError('SENSITIVE_SIGN_MATERIAL_MISMATCH')
    values = {'releaseId': manifest['releaseId'],
              'manifestDigest': hashlib.sha256(manifest_bytes).hexdigest(),
              'reviewer': cleaned_reviewer, 'ruleSetVersion': categories.RULE_SET_VERSION,
              'policyVersion': categories.POLICY_VERSION, 'reportDigest': report_sha,
              'reportDocumentCount': report_documents, 'reportRefusedCount': report_refused,
              'materialCount': len(rehashed), 'materialRoot': root,
              'signedAt': signed_at, 'correlationId': cleaned_correlation}
    return _document(values), Screen(screen.count + second.count, screen.labels + second.labels)


def prepare_append(records, ledger_bytes):
    """Prepare validated lines for Main's CAS writer; never open the ledger."""
    if not isinstance(records, (list, tuple)) or not records:
        raise SignatureError()
    payloads = [_checked_record(document) for document in records]
    incoming = [document['releaseId'] for document in payloads]
    if len(set(incoming)) != len(incoming):
        raise SignatureError('SENSITIVE_SIGN_ALREADY_SIGNED')
    existing = []
    if ledger_bytes is not None:
        try:
            if type(ledger_bytes) is not bytes or (ledger_bytes and not ledger_bytes.endswith(b'\n')):
                raise ValueError('incomplete ledger')
            for line in ledger_bytes.decode('utf-8').splitlines():
                existing.append(_checked_record(json.loads(line, object_pairs_hook=_unique_object)))
            ids = [document['releaseId'] for document in existing]
            if len(ids) != len(set(ids)):
                raise ValueError('duplicate release')
        except (ValueError, TypeError, RecursionError, SignatureError):
            raise SignatureError('SENSITIVE_SIGN_LEDGER_INVALID') from None
    if set(incoming) & {document['releaseId'] for document in existing}:
        raise SignatureError('SENSITIVE_SIGN_ALREADY_SIGNED')
    return {'line': ''.join(json.dumps(document, ensure_ascii=False, sort_keys=True) + '\n'
                            for document in payloads), 'count': len(payloads)}


def assert_known_fields(document):
    """Refuse a record carrying a field this layer does not know.

    The same closure T08.3 keeps, for the same reason: a caller that attaches the
    case text to a signature gets a named refusal rather than a record with an
    extra key every downstream reader would have to remember to ignore.
    """
    if not isinstance(document, dict):
        raise SignatureError()
    known = {name for name, _ in RECORD_FIELDS} | {'recordDigest'}
    unknown = set(document) - known
    if unknown:
        raise SignatureError('SENSITIVE_SIGN_FIELD_UNKNOWN')
    return document


def _checked_record(document):
    """Revalidate a caller-owned record and detach the scalar values before I/O."""
    assert_known_fields(document)
    if set(document) != set(RECORD_KEYS) | {'recordDigest'}:
        raise SignatureError()
    snapshot = dict(document)
    counts = {'reportDocumentCount', 'reportRefusedCount', 'materialCount'}
    for field, value in snapshot.items():
        if field in counts:
            if type(value) is not int or value < 0:
                raise SignatureError()
        elif type(value) is not str:
            raise SignatureError()
    if snapshot['recordVersion'] != RECORD_VERSION \
            or snapshot['ruleSetVersion'] != categories.RULE_SET_VERSION \
            or snapshot['policyVersion'] != categories.POLICY_VERSION \
            or not RELEASE_ID_PATTERN.fullmatch(snapshot['releaseId']) \
            or snapshot['reportRefusedCount'] != 0 \
            or not 1 <= snapshot['materialCount'] <= MAX_MATERIALS:
        raise SignatureError()
    for field in ('manifestDigest', 'reportDigest', 'materialRoot'):
        if not DIGEST_PATTERN.fullmatch(snapshot[field]):
            raise SignatureError()
    if not REVIEWER_PATTERN.fullmatch(snapshot['reviewer']):
        raise SignatureError('SENSITIVE_SIGN_REVIEWER_INVALID')
    _checked_reviewer(snapshot['reviewer'])
    if not SIGNED_AT_PATTERN.fullmatch(snapshot['signedAt']):
        raise SignatureError('SENSITIVE_SIGN_TIME_INVALID')
    correlation = snapshot['correlationId']
    # record() may have replaced protected spans. Preserve those markers, but
    # reject new protected text rather than silently rewriting an attestation.
    if not audit.CORRELATION_PATTERN.fullmatch(correlation.replace(audit.REDACTION, 'x')) \
            or audit.scrub(correlation).changed:
        raise SignatureError('SENSITIVE_SIGN_CORRELATION_INVALID')
    values = {key: value for key, value in snapshot.items() if key != 'recordDigest'}
    if snapshot['recordDigest'] != digest(values):
        raise SignatureError()
    return snapshot


def classify_target(path, publish_root=vault.PUBLISH_ROOT_NAME, section=SIGNATURE_SECTION,
                    file_name=SIGNATURE_NAME):
    """Judge where the ledger would land, returning the section it was accepted under.

    Delegation, for the same reason `audit.classify_target` delegates: the vault's
    classifier is the one place that knows why the publish area is refused *before*
    the section is looked for.  This layer maps both of the vault's refusals onto
    its own single code - a caller asking "may I write here" has one question, and
    two answers to it would be two places for the rule to drift.  The file name is
    checked here, because the vault knows the recovery file's name and not this one.
    """
    try:
        vault.assert_mapping_target(path, publish_root, section)
    except vault.VaultError:
        raise SignatureError('SENSITIVE_SIGN_TARGET_FORBIDDEN')
    base = os.path.basename(str(path).replace('\\', '/'))
    if base != file_name:
        raise SignatureError('SENSITIVE_SIGN_TARGET_FORBIDDEN')
    return section


def read_records(path):
    """Every recorded signature, parsed.  A reader for the acceptance, not the product."""
    with open(path, encoding='utf-8') as handle:
        return [json.loads(line) for line in handle if line.strip()]


def _checked_ledger_path(target, publish_root):
    """Reject redirected ancestors and shared files before ledger I/O.

    classify_target is the portable lexical contract; filesystem checks belong
    here so a Windows junction cannot inherit permission from its visible name.
    """
    try:
        path = _as_path(target)
        if path is None:
            raise SignatureError('SENSITIVE_SIGN_TARGET_FORBIDDEN')
        absolute = os.path.abspath(path)
        classify_target(absolute, publish_root)
        if _lands_elsewhere(absolute):
            raise SignatureError('SENSITIVE_SIGN_TARGET_FORBIDDEN')
        current = absolute
        while True:
            try:
                info = os.lstat(current)
            except FileNotFoundError:
                if current != absolute:
                    raise SignatureError('SENSITIVE_SIGN_TARGET_FORBIDDEN') from None
            else:
                if stat.S_ISLNK(info.st_mode) or \
                        getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
                    raise SignatureError('SENSITIVE_SIGN_TARGET_FORBIDDEN')
                if current == absolute and stat.S_ISREG(info.st_mode) and info.st_nlink != 1:
                    raise SignatureError('SENSITIVE_SIGN_TARGET_FORBIDDEN')
            parent = os.path.dirname(current)
            if parent == current:
                break
            current = parent
        return absolute
    except (OSError, ValueError, TypeError):
        raise SignatureError('SENSITIVE_SIGN_TARGET_FORBIDDEN') from None


def seal(records, target, publish_root=vault.PUBLISH_ROOT_NAME):
    """Append signatures as whole lines, one version signed once.

    Two rules make this more than a writer.  The destination is judged *before*
    anything is opened, so a forbidden path is refused without a file handle ever
    having existed.  And the ledger is read first, because "one signature per
    version" is the whole of what a signature means: a second record for a release
    that already has one is not another signature, it is an amendment, and a ledger
    that quietly accepted it would let the newest record silently re-attribute an
    older release.  The refusal names the releases it would have duplicated.

    Returns the number of lines written.  It does not return the text: a writer
    that echoed what it wrote would leave a second copy of the ledger in the
    caller's log.
    """
    if not isinstance(records, (list, tuple)) or not records:
        raise SignatureError()
    payloads = []
    for document in records:
        payloads.append(_checked_record(document))
    incoming = [document['releaseId'] for document in payloads]
    if len(set(incoming)) != len(incoming):
        raise SignatureError('SENSITIVE_SIGN_ALREADY_SIGNED')
    classify_target(target, publish_root)
    target = _checked_ledger_path(target, publish_root)
    directory = os.path.dirname(str(target))
    if not directory or not os.path.isdir(directory):
        raise SignatureError('SENSITIVE_SIGN_TARGET_FORBIDDEN')
    existing = []
    if os.path.exists(target):
        if not os.path.isfile(target):
            # Something that is not a file stands where the ledger goes.  Reading it
            # is not the question - nothing was read - so answering
            # `LEDGER_INVALID` would claim the ledger holds something unreadable.
            # The write below is what diagnoses this, and the refusal is the honest
            # name for it: nothing was appended and nothing was claimed about what
            # the ledger already held.
            raise SignatureError('SENSITIVE_SIGN_WRITE_FAILED')
        try:
            existing = [entry['releaseId'] for entry in read_records(target)]
        except (OSError, ValueError, KeyError, TypeError):
            # A ledger that *exists* and cannot be parsed proves nothing about what
            # it already contains, and an unprovable "not signed yet" is exactly the
            # state the uniqueness rule exists to refuse.
            raise SignatureError('SENSITIVE_SIGN_LEDGER_INVALID') from None
    clash = sorted(set(incoming) & set(existing))
    if clash:
        raise SignatureError('SENSITIVE_SIGN_ALREADY_SIGNED')
    lines = ''.join(json.dumps(payload, ensure_ascii=False, sort_keys=True) + '\n'
                    for payload in payloads)
    _checked_ledger_path(target, publish_root)
    try:
        with open(target, 'a', encoding='utf-8', newline='\n') as handle:
            handle.write(lines)
            handle.flush()
            os.fsync(handle.fileno())
    except OSError:
        raise SignatureError('SENSITIVE_SIGN_WRITE_FAILED') from None
    return len(payloads)


def contract():
    """The cross-language pin for this layer, for `contracts/sensitive/`."""
    return {'schemaVersion': 1, 'signVersion': SIGN_VERSION,
            'recordVersion': RECORD_VERSION,
            'signatureSection': SIGNATURE_SECTION, 'signatureName': SIGNATURE_NAME,
            'signatureTempSuffix': SIGNATURE_TEMP_SUFFIX,
            'manifestName': MANIFEST_NAME,
            'steps': list(SIGN_STEPS),
            # The four clauses paired with the kind of field that answers for each.
            # Travels in the pin because "all four were recorded" is the task, and a
            # reader has to be able to check it without a round trip through the
            # implementation.
            'stepKinds': [{'step': step, 'kind': kind} for step, kind in STEP_KINDS],
            'fieldRules': list(FIELD_RULES),
            'fields': [{'name': name, 'kind': kind} for name, kind in RECORD_FIELDS],
            'fieldKinds': list(FIELD_KINDS),
            'scrubbedFields': list(_scrubbable_fields()),
            'screenPolicy': [{'field': field, 'policy': policy}
                             for field, policy in SCREEN_POLICY],
            # The two shapes travel as their source text, because the gate and the
            # handle are the two things a form has to be able to judge as the lawyer
            # types, and a twin that guessed at the alphabet would accept a reviewer
            # the engine refuses.  `correlationPattern` is the audit layer's own, so
            # it is referenced rather than restated: a handle that failed here but
            # passed there would break the correlation the two records exist for.
            'reviewerPattern': REVIEWER_PATTERN.pattern,
            'correlationPattern': audit.CORRELATION_PATTERN.pattern,
            'manifestKeys': list(MANIFEST_KEYS), 'provenanceKeys': list(PROVENANCE_KEYS),
            'materialKeys': list(MATERIAL_KEYS),
            'reportKeys': list(REPORT_KEYS), 'reportStatsKeys': list(REPORT_STATS_KEYS),
            'limits': {'reviewerChars': MAX_REVIEWER_CHARS,
                       'correlationChars': MAX_CORRELATION_CHARS,
                       'materials': MAX_MATERIALS,
                       'materialBytes': MAX_MATERIAL_BYTES,
                       'digestChars': DIGEST_LENGTH},
            'redaction': audit.REDACTION,
            'ruleSetVersion': categories.RULE_SET_VERSION,
            'policyVersion': categories.POLICY_VERSION,
            'codes': list(SIGN_CODES),
            'auditCodes': list(audit.AUDIT_CODES),
            'vaultVersion': vault.VAULT_VERSION,
            'vaultCodes': list(vault.VaultError.CODES)}

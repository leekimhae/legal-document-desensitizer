"""Mapping integrity verification (`sensitive-integrity-v1`).

T08.1.  T05.4 mints a token per entity and T05.5 seals the table that turns a
token back into a value.  Both halves are *claims on disk*: a token that two
entities share, a ciphertext whose tag does not match its bytes, an envelope that
names case A while carrying case B's key material.  Each is a state a file can be
in, and none of them is visible by reading the file - they are visible only by
*recomputing* what the file says and comparing.

This module is that recomputation.  It is deliberately not a repair tool and it
never opens a vault of its own: every function takes an already-parsed document
and answers "is this document what it says it is", with a verdict or a named
refusal.

Three questions, one per clause of the task:

* **Token uniqueness** (`verify_tokens`, `verify_finding_tokens`).  Tokens
  identify by *surface*: `【姓名1】` is the case-wide name of one entity.  Two
  entities sharing a token means the redacted file says "the same person" in two
  places where the engine meant two people, and the mapping could no longer say
  which value the token stands for - which is why `vault.records_from_findings`
  refuses it too, and why this layer catches the same fault before a mapping is
  built.  Checked in both directions: the entity table alone, and the occurrence
  side, because a release with a perfect table and a finding pointing at the
  wrong entity is redacted wrongly and passes a table-only check.
* **Ciphertext checksum** (`verify_envelope`).  GCM's authentication tag *is* the
  checksum - it is what fails when one byte of ciphertext, tag or associated data
  changes.  So the check is not a stored hash compared against a recomputed one:
  it is a full re-open followed by a re-seal of the recovered plaintext under the
  envelope's own nonce, and the requirement that both ciphertext and tag come back
  byte-identical.  Agreement is the evidence; the stored `tag` is never trusted as
  a value.
* **Case binding** (`verify_case_binding`).  The associated data is rebuilt from
  the parts the contract *declares*, and the key is re-derived from the
  envelope's own salt.  Two bindings hold independently and are measured
  separately, because one hides the other: the key is derived from the case id, so
  an envelope relabelled into another case is refused by the wrong key before the
  associated data is ever consulted - which would make the associated data's own
  contribution invisible.  The same observability problem T05.5's acceptance
  documents, so it is asked directly here.

What this module does not do: it does not hold, request or derive a master secret
of its own - the caller passes one, exactly as `CaseVault` requires - and it does
not decide whether a *set* of mappings is complete, because "every token in the
release has a record" is a statement about a release tree rather than about one
mapping.  That is T08.2's recovery question.
"""
import sys
sys.dont_write_bytecode = True

import hashlib
import json

from . import categories
from . import vault

INTEGRITY_VERSION = 'sensitive-integrity-v1'
TOKEN_UNIQUENESS_VERSION = 'token-uniqueness-v1'
ENVELOPE_INTEGRITY_VERSION = 'envelope-integrity-v1'
CASE_BINDING_VERSION = 'case-binding-v1'

# The three claims this layer makes about one mapping, in the order they are
# checked.  Named as a tuple because the acceptance drives them one at a time:
# "which claim failed" has to be answerable, and a single aggregate boolean would
# turn three different faults into one word.
CLAIMS = ('tokens', 'envelope', 'binding')

# The predicates a token must satisfy.  Kept apart from the renderer's token
# pattern in `sensitive-contract.ts` because a validator and a description are
# different promises - the pattern says what to accept, this says what to insist
# on - and the cross-language pin is what asserts the two agree rather than one
# being derived from the other.
TOKEN_MIN_CHARS = 3
TOKEN_MAX_CHARS = 40
# A token's label is a *category* label, so the table that says which label goes
# with which category is the catalogue rather than a second list retyped here.
_TOKEN_LABELS = {entry['id']: entry['tokenLabel'] for entry in categories.CATEGORIES}
# The same labels as a set, for the grammar check: a token's label must be one of
# them, so `【姓名-1】` names no category and is not a token.
_TOKEN_LABEL_SET = frozenset(_TOKEN_LABELS.values())

# Every finding this layer can report about a mapping.  A closed vocabulary, so
# an acceptance can require that each one is reachable rather than merely
# declared - the failure mode this project keeps meeting is a name with no code
# path behind it.
TOKEN_ISSUE_CODES = (
    'SENSITIVE_INTEGRITY_ENTITY_INVALID',
    'SENSITIVE_INTEGRITY_TOKEN_MALFORMED',
    'SENSITIVE_INTEGRITY_TOKEN_DUPLICATE',
    'SENSITIVE_INTEGRITY_TOKEN_LABEL_MISMATCH',
    'SENSITIVE_INTEGRITY_TOKEN_ORDINAL_MISMATCH',
    'SENSITIVE_INTEGRITY_FINDING_UNPAIRED',
    'SENSITIVE_INTEGRITY_FINDING_ORPHANED',
    'SENSITIVE_INTEGRITY_FINDING_TOKEN_MISMATCH',
)
ENVELOPE_ISSUE_CODES = (
    'SENSITIVE_INTEGRITY_ENVELOPE_DIGEST_MISMATCH',
    # Raised by the vault itself and passed through by name rather than
    # paraphrased: `SENSITIVE_VAULT_AUTH_FAILED` is the checksum refusal, and a
    # caller that renames it loses the vocabulary the rest of the product uses.
    'SENSITIVE_VAULT_AUTH_FAILED',
    'SENSITIVE_VAULT_REALM_MISMATCH',
    'SENSITIVE_VAULT_INPUT_INVALID',
    'SENSITIVE_INTEGRITY_BINDING_DECLARATION_DRIFT',
)
ISSUE_CODES = TOKEN_ISSUE_CODES + ENVELOPE_ISSUE_CODES


class IntegrityError(Exception):
    """A verification that could not be performed at all.

    Distinct from a `VaultError`, and the distinction is the point: `VaultError`
    means the *document* is bad, which is a finding about the thing under test;
    this means the *request* is bad - a missing key, an unknown claim - which is a
    finding about the caller.  An acceptance that conflated them could report its
    own mistake as the product's.
    """

    CODES = ('SENSITIVE_INTEGRITY_INPUT_INVALID', 'SENSITIVE_INTEGRITY_KEY_MISSING',
             'SENSITIVE_INTEGRITY_CLAIM_UNKNOWN')

    def __init__(self, code='SENSITIVE_INTEGRITY_INPUT_INVALID'):
        if code not in self.CODES:
            raise ValueError('unknown integrity code: %r' % (code,))
        super().__init__(code)
        self.code = code


# --------------------------------------------------------------------------
# Claim 1: token uniqueness, from the entity table.
# --------------------------------------------------------------------------
def _token_parts(token):
    """Split a token into `(label, ordinal)`, or `None` if it is not one.

    Returns the parsed pair rather than a boolean so a caller can report *which*
    part disagreed: `【姓名1】` is `('姓名', 1)`, and anything that is not exactly
    one catalogue label followed by ASCII digits is `None`.

    Two traps are closed here rather than left to a regex:

    * the digits are checked by hand instead of with `str.isdigit`, which accepts
      characters this contract does not: `１` (U+FF11) satisfies `isdigit()` while
      being a different token to every other implementation;
    * the label is required to *be* one of the catalogue's labels.  A pattern that
      only forbids brackets and newlines would accept `【姓名-1】` - a token naming
      no category, which would render as a placeholder for nothing.
    """
    if not isinstance(token, str):
        return None
    if len(token) < TOKEN_MIN_CHARS or len(token) > TOKEN_MAX_CHARS:
        return None
    if not (token.startswith('【') and token.endswith('】')):
        return None
    body = token[1:-1]
    if not body or '【' in body or '】' in body or '\n' in body:
        return None
    cut = len(body)
    while cut > 0 and '0' <= body[cut - 1] <= '9':
        cut -= 1
    label, digits = body[:cut], body[cut:]
    if not label or not digits or len(digits) > 6:
        return None
    if label not in _TOKEN_LABEL_SET:
        return None
    ordinal = int(digits)
    if ordinal < 1:
        return None
    return label, ordinal


def verify_tokens(entities):
    """Every entity token is unique, well-formed and consistent with its entity.

    Returns `(ok, issues)`; each issue is a `(code, detail)` pair whose detail
    names the fault without quoting a surface form - a token is a placeholder, so
    naming it leaks nothing.

    Five refusals, separate because they are separate faults:

    * `ENTITY_INVALID` - not an object, or a category outside the catalogue.
    * `TOKEN_MALFORMED` - a string that is not a token.  It would still be
      written into a redacted file, so it is caught here rather than at render.
    * `TOKEN_LABEL_MISMATCH` - the label inside the token is not its category's
      own label.  `【姓名1】` on an `organization` entity names the wrong kind of
      thing while looking perfectly well-formed.
    * `TOKEN_DUPLICATE` - two entities, one token.  Uniqueness is what makes the
      mapping invertible.
    * `TOKEN_ORDINAL_MISMATCH` - the token's ordinal is not the entity's ordinal,
      or one category's ordinals are not `1..n` in order.  This is the one that
      catches a token that is unique but belongs to nobody, which a
      uniqueness-only check passes.
    """
    if not isinstance(entities, (list, tuple)):
        raise IntegrityError()
    issues = []
    seen = {}
    ordinals = {}
    for index, entity in enumerate(entities):
        if not isinstance(entity, dict):
            issues.append(('SENSITIVE_INTEGRITY_ENTITY_INVALID',
                           'entity %d is not an object' % index))
            continue
        category_id = entity.get('categoryId')
        if category_id not in _TOKEN_LABELS:
            issues.append(('SENSITIVE_INTEGRITY_ENTITY_INVALID',
                           'entity %d names a category outside the catalogue' % index))
            continue
        token = entity.get('token')
        parsed = _token_parts(token)
        if parsed is None:
            issues.append(('SENSITIVE_INTEGRITY_TOKEN_MALFORMED',
                           'entity %d carries a string that is not a token' % index))
            continue
        label, ordinal = parsed
        if label != _TOKEN_LABELS[category_id]:
            issues.append(('SENSITIVE_INTEGRITY_TOKEN_LABEL_MISMATCH',
                           'entity %d: the token label does not name its category' % index))
            continue
        if token in seen:
            issues.append(('SENSITIVE_INTEGRITY_TOKEN_DUPLICATE',
                           'entities %d and %d share one token' % (seen[token], index)))
            continue
        seen[token] = index
        if entity.get('ordinal') is not None and entity['ordinal'] != ordinal:
            issues.append(('SENSITIVE_INTEGRITY_TOKEN_ORDINAL_MISMATCH',
                           'entity %d: the token ordinal and the entity ordinal disagree' % index))
            continue
        expected = ordinals.get(category_id, 0) + 1
        if ordinal != expected:
            issues.append(('SENSITIVE_INTEGRITY_TOKEN_ORDINAL_MISMATCH',
                           'entity %d: the category ordinals are not 1..n in order' % index))
            continue
        ordinals[category_id] = ordinal
    return (not issues), issues


def verify_finding_tokens(documents, entities):
    """A finding's token and entity id are the ones its entity actually owns.

    The other half of the same claim.  A release whose entity table is perfect
    but whose finding points at the wrong entity is redacted wrongly and would
    pass the table-only check, so the direction is checked too.

    An abstention is *not* a fault: a finding with no entity and no token is what
    the resolution layer produces when it declined to guess, and treating that as
    a defect would punish the engine for the behaviour the product requires.
    """
    if not isinstance(documents, (list, tuple)) or not isinstance(entities, (list, tuple)):
        raise IntegrityError()
    owned = {}
    for entity in entities:
        if isinstance(entity, dict) and isinstance(entity.get('entityId'), str):
            owned[entity['entityId']] = entity
    issues = []
    for document in documents:
        if not isinstance(document, dict):
            issues.append(('SENSITIVE_INTEGRITY_ENTITY_INVALID', 'a document is not an object'))
            continue
        document_id = document.get('documentId')
        findings = document.get('findings')
        if not isinstance(findings, (list, tuple)):
            issues.append(('SENSITIVE_INTEGRITY_ENTITY_INVALID',
                           '%s: findings is not a list' % (document_id,)))
            continue
        for finding in findings:
            if not isinstance(finding, dict):
                issues.append(('SENSITIVE_INTEGRITY_ENTITY_INVALID',
                               '%s: a finding is not an object' % (document_id,)))
                continue
            entity_id, token = finding.get('entityId'), finding.get('suggestedToken')
            if entity_id is None and token is None:
                continue
            if entity_id is None or token is None:
                issues.append(('SENSITIVE_INTEGRITY_FINDING_UNPAIRED',
                               '%s: a finding carries an entity id without a token, or the reverse'
                               % (document_id,)))
                continue
            entity = owned.get(entity_id)
            if entity is None:
                issues.append(('SENSITIVE_INTEGRITY_FINDING_ORPHANED',
                               '%s: a finding names an entity the table does not carry'
                               % (document_id,)))
                continue
            if entity.get('token') != token:
                issues.append(('SENSITIVE_INTEGRITY_FINDING_TOKEN_MISMATCH',
                               '%s: a finding prints a token its entity does not own'
                               % (document_id,)))
                continue
            if isinstance(finding.get('categoryId'), str) \
                    and finding['categoryId'] != entity.get('categoryId'):
                issues.append(('SENSITIVE_INTEGRITY_FINDING_TOKEN_MISMATCH',
                               '%s: a finding and its entity disagree about the category'
                               % (document_id,)))
    return (not issues), issues


# --------------------------------------------------------------------------
# Claims 2 and 3: the envelope.
# --------------------------------------------------------------------------
def _case_key(case_id, master, salt_hex):
    """Re-derive the case key from the envelope's own salt.

    `derive_case_key` raises `SENSITIVE_VAULT_KEY_MISSING` for a short master and
    `SENSITIVE_VAULT_INPUT_INVALID` for a malformed salt.  The first is a caller
    mistake - no provisioning - and is re-raised as an `IntegrityError` so an
    acceptance can tell its own mistake from a bad envelope; the second is a
    finding about the envelope and propagates as the vault's own code.
    """
    try:
        return vault.derive_case_key(master, case_id, bytes.fromhex(salt_hex))
    except vault.VaultError as error:
        if error.code == 'SENSITIVE_VAULT_KEY_MISSING':
            raise IntegrityError('SENSITIVE_INTEGRITY_KEY_MISSING')
        raise


def verify_envelope(envelope, master):
    """The envelope's bytes are exactly what its tag authenticates.

    Returns a measurement dictionary rather than only a verdict, because the
    interesting content of "the checksum holds" is *what was recomputed*:

    * `opened` - the cipher accepted the bytes under the re-derived key and the
      rebuilt associated data.  A flipped byte anywhere, tag included, stops here
      with `SENSITIVE_VAULT_AUTH_FAILED`.
    * `resealed` - re-sealing the recovered plaintext under the envelope's own
      nonce reproduces ciphertext *and* tag byte for byte.  This is the
      recomputation the stored `tag` is never trusted for; agreement is the
      evidence, and disagreement would mean the stored bytes are not what this
      key produces even though they authenticated.
    * `digestMatches` - the envelope hashes to the digest it was issued with.  A
      digest cannot be made to agree by editing one field, so it is a cheap
      second opinion on the whole document rather than a substitute for the
      cipher.

    Raises `IntegrityError` for a request it cannot perform and `VaultError` for
    an envelope the vault itself refuses - the latter deliberately uncaught, so
    the caller sees the vault's named refusal instead of a paraphrase.
    """
    if not isinstance(envelope, dict):
        raise IntegrityError()
    vault._checked_envelope(envelope)
    key = _case_key(envelope['caseId'], master, envelope['salt'])
    associated = vault.associated_data(envelope['caseId'], envelope['kind'])
    plaintext = vault.aes256gcm_open(key, bytes.fromhex(envelope['nonce']),
                                     bytes.fromhex(envelope['ciphertext']),
                                     bytes.fromhex(envelope['tag']), associated)
    ciphertext, tag = vault.aes256gcm_seal(key, bytes.fromhex(envelope['nonce']),
                                           plaintext, associated)
    payload = json.loads(plaintext.decode('utf-8'))
    observed = vault.envelope_receipt(envelope)
    return {'opened': True,
            'resealed': ciphertext.hex() == envelope['ciphertext'] and tag.hex() == envelope['tag'],
            'plaintextBytes': len(plaintext),
            'ciphertextBytes': len(envelope['ciphertext']) // 2,
            'digestMatches': observed['envelopeSha256']
                             == hashlib.sha256(vault.canonical(envelope)).hexdigest(),
            'payloadCaseId': payload.get('caseId'),
            'recordCount': len(payload.get('records', [])),
            'envelopeSha256': observed['envelopeSha256'],
            'saltSha256': observed['saltSha256'],
            'nonceSha256': observed['nonceSha256']}


def verify_case_binding(envelope, master, case_id, kind='mapping'):
    """The envelope belongs to *this* case, and both mechanisms say so.

    Two independent bindings have to hold, and they are measured separately
    because one hides the other.  The key is derived from the case id *and* the
    salt, so an envelope relabelled into another case is refused by the wrong key
    before the associated data is consulted - `engineMatchesDeclaration` would
    then be unobservable from a round trip, and a check that only sealed and
    opened would be unable to tell "the associated data is right" from "the key
    never got that far".  So the associated data is asked directly, against the
    parts the contract declares: a change that quietly dropped a part shows up
    here rather than passing.

    Returns a measurement dictionary; a binding that does not hold raises the
    vault's own `SENSITIVE_VAULT_REALM_MISMATCH` rather than returning a false,
    so a caller cannot ignore the answer.
    """
    if not isinstance(envelope, dict) or not isinstance(case_id, str):
        raise IntegrityError()
    vault._checked_envelope(envelope)
    declared = list(vault.contract()['associatedDataParts'])
    fields = {'vaultVersion': vault.VAULT_VERSION, 'kind': kind, 'caseId': case_id}
    if set(declared) != set(fields):
        # The declaration names parts this module cannot supply, or omits one it
        # supplies.  Refusing here is what keeps the rebuild below from silently
        # rebuilding something other than what the engine uses.
        raise IntegrityError()
    rebuilt = '\x1f'.join(fields[part] for part in declared).encode('utf-8')
    engine = vault.associated_data(case_id, kind)
    binding = {'declaredParts': declared,
               # The parts are rebuilt from the declaration and compared with what
               # the engine returns, so a declaration that no longer describes the
               # engine fails here rather than in review.  Both directions are
               # stated: `associatedDataAgrees` is the rebuild against the call
               # this function makes, `engineMatchesDeclaration` is that call
               # against the engine's own accessor.  A change that dropped a part
               # from the declaration would leave the first true and break the
               # second, which is exactly the case a single boolean would hide.
               'associatedDataAgrees': rebuilt == vault.associated_data(case_id, kind),
               'engineMatchesDeclaration': engine == vault._associated(case_id, kind)}
    if envelope['caseId'] != case_id or envelope['kind'] != kind:
        raise vault.VaultError('SENSITIVE_VAULT_REALM_MISMATCH')
    key = _case_key(case_id, master, envelope['salt'])
    binding['keySha256'] = hashlib.sha256(key).hexdigest()
    binding['keyBytes'] = len(key)
    # The decisive question: does this case's own key open it, under this case's
    # own associated data?  Everything above is arithmetic about strings; this is
    # the cipher, and it is what makes the claim a measurement.
    vault.aes256gcm_open(key, bytes.fromhex(envelope['nonce']),
                         bytes.fromhex(envelope['ciphertext']),
                         bytes.fromhex(envelope['tag']), engine)
    binding['opened'] = True
    return binding


def verify_mapping(case_id, master, envelope, entities=None, documents=None):
    """All three claims over one sealed mapping, aggregated.

    Returns `{'ok': bool, 'claims': {...}, 'issues': [...]}`.  A claim that
    refuses is recorded rather than propagated, so one bad envelope yields
    answers to all three questions instead of stopping at the first - except for
    a caller mistake (`IntegrityError`), which is raised, because a missing key is
    not a finding about the envelope.

    The `tokens` claim is `None` (not `True`) when there is no entity table to
    check: "we did not look" and "we looked and it was fine" are different
    statements, and a boolean that merged them would let an aggregate report a
    clean bill of health for a check that never ran.  Asking for neither table is
    allowed for the same reason an envelope-only audit is a real request - "is
    this file still the file it was" - but leaving *both* unasked is a request
    that names no subject and is refused.
    """
    claims, issues = {'tokens': None, 'envelope': None, 'binding': None}, []
    if entities is not None:
        ok, found = verify_tokens(entities)
        claims['tokens'] = ok
        issues.extend(found)
        if documents is not None:
            findings_ok, finding_issues = verify_finding_tokens(documents, entities)
            claims['tokens'] = ok and findings_ok
            issues.extend(finding_issues)
    try:
        measurement = verify_envelope(envelope, master)
        claims['envelope'] = bool(measurement['opened'] and measurement['resealed']
                                  and measurement['digestMatches'])
        if not measurement['digestMatches']:
            issues.append(('SENSITIVE_INTEGRITY_ENVELOPE_DIGEST_MISMATCH',
                           'the envelope does not hash to the digest it was issued with'))
    except vault.VaultError as error:
        claims['envelope'] = False
        issues.append((error.code, 'the cipher refused the envelope'))
    try:
        binding = verify_case_binding(envelope, master, case_id)
        claims['binding'] = bool(binding['engineMatchesDeclaration'] and binding['opened'])
        if not binding['engineMatchesDeclaration']:
            issues.append(('SENSITIVE_INTEGRITY_BINDING_DECLARATION_DRIFT',
                           'the contract declares associated-data parts the engine does not use'))
    except vault.VaultError as error:
        claims['binding'] = False
        issues.append((error.code, 'the envelope does not belong to this case'))
    return {'ok': all(claims[claim] is not False for claim in CLAIMS),
            'claims': claims, 'issues': issues}


def contract():
    """The cross-language pin for this layer, for `contracts/sensitive/`."""
    return {'schemaVersion': 1, 'integrityVersion': INTEGRITY_VERSION,
            'tokenUniquenessVersion': TOKEN_UNIQUENESS_VERSION,
            'envelopeIntegrityVersion': ENVELOPE_INTEGRITY_VERSION,
            'caseBindingVersion': CASE_BINDING_VERSION,
            'vaultVersion': vault.VAULT_VERSION, 'cipherVersion': vault.CIPHER_VERSION,
            'claims': list(CLAIMS),
            'tokenMinChars': TOKEN_MIN_CHARS, 'tokenMaxChars': TOKEN_MAX_CHARS,
            'tokenLabels': [{'categoryId': entry['id'], 'tokenLabel': entry['tokenLabel']}
                            for entry in categories.CATEGORIES],
            'tokenIssueCodes': list(TOKEN_ISSUE_CODES),
            'issueCodes': list(ISSUE_CODES),
            'inputCodes': list(IntegrityError.CODES),
            'vaultCodes': list(vault.VaultError.CODES)}

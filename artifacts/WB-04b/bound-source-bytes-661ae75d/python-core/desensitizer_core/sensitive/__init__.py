"""Lawful sensitive-information engine (`sensitive-rules-v4` / `sensitive-folding-v1`
/ `sensitive-resolution-v1` / `sensitive-vault-v1`).

Pure text logic: no file, process, log or clock access, and no third-party
import.  The engine never decides *for* the lawyer which categories to redact;
it only honours an explicit policy and reports what it found.  A category that
has no rule fails closed instead of returning a clean scan for text nobody
looked at.

T05.1 implements the six structured categories (resident ID, telephone, bank
card, e-mail, licence plate, unified social credit code) as independent rule
modules.  T05.2 adds the validation layer those rules were missing:

* check characters - ISO 7064 MOD 11-2, Luhn and GB 32100 MOD 31-2;
* dates - the birth date embedded in a resident ID, over a fixed window so the
  engine stays clock-free and its evidence stays reproducible;
* context - the label in front of a candidate, which may confirm it or reject
  it, but may never override a number that verified itself.

T05.3 completes the catalogue with the six open-set legal entities - person
names, organisations, courts, case numbers, addresses and accounts - and every
one of them is reported through the **same Finding model** as the six structured
categories: same keys, same `evidence` record (two more checked properties,
`lexicon` and `structure`), same variant and `verified` semantics.  Because the
entities have no check character to fail, none of them can be demoted: they are
either recognised with the layers their category requires or dropped.  The two
categories that have no shape to fall back on (`name`, `account`) treat the
label in front as a definitional condition instead of weak evidence, which is why
they have no `-unverified` variant and why the scanner's veto counter never
moves for them.

T05.4 adds cross-file resolution.  The twelve categories do not all mean the same
thing by "the same entity": eleven of them identify by value, so two documents
citing one case number or one credit code cite one thing, while a person's name
does not - names are shared, have no check character and cannot be enumerated.
`resolution.py` therefore unifies by value where the value is the identity, splits
a name where different identifying evidence sits next to its mentions, and
**abstains** where the evidence conflicts, leaving those mentions without a token
and the case `resolved: false` until the lawyer decides.

T05.5 keeps the result.  The mapping from a token back to the value it replaced is
the one artefact that undoes the redaction, so `vault.py` seals it under a key
derived per case from a random salt and the case id (`HKDF-SHA256`), with the
mapping encrypted under AES-256-GCM - implemented in the standard library because
the offline rule forbids a crypto dependency, and cross-checked against OpenSSL
so its correctness does not rest on this repository's own opinion.  The same module
refuses both leak paths: a target inside the Agent publish area, and a log record
carrying key material or a recovered value.

T05.6 adds the red-team fold.  The same identity number reaches this engine as
`13800138000`, `138 0013 8000`, `138\n0013\n8000`, `138OO138OOO` and
`１３８００１３８０００`, and refusing to report four of those is a disclosure
rather than caution - so `folding.py` projects the document into the form the
rules read (layout whitespace inside a number removed, traditional and
OCR-confused characters replaced) and every match is mapped back to the offsets
it came from.  The fold is bounded by two rules that are asserted, not assumed: it
removes at most one separator, so column padding, table cells and blank lines end
a run instead of bridging two values, and it only rewrites characters no category
here treats as meaningful, so a credit code's own letters survive.  Which fold a
finding needed is recorded in its evidence, and a candidate swallowed by a longer
one is reported as nested rather than merely counted.

T08.1 finally asks whether the two halves can be *trusted*.  T05.4 minted a token
per entity and T05.5 sealed the table that turns a token back into a value, and
both are claims on disk: a token two entities share, a ciphertext whose tag does
not match its bytes, an envelope that names one case while carrying another's key
material.  None of those is visible by reading the file - only by recomputing what
the file says and comparing.  `verify.py` is that recomputation: token uniqueness
over the entity table *and* over the occurrences, the GCM tag re-derived by
re-sealing the recovered plaintext rather than trusted as a stored value, and the
case binding asked twice - once of the associated data the contract declares and
once of the cipher - because the wrong key refuses first and would otherwise hide
the associated data's own contribution.  It holds no secret of its own and
performs no I/O: the caller passes the master, exactly as `CaseVault` requires.

T08.2 is the one layer here that *produces plaintext*, and so the only one that
has to be careful about who is allowed to ask.  F09 wants four things - an
explicit warning, a lawyer's confirmation, internal output, and a safe shutdown
on failure - and `recovery.py` is one gate per thing: the warning is composed by
the engine rather than accepted from the caller, the confirmation has to carry
the warning body so that acknowledging a digest is not enough, the destination is
judged *before* the key is derived so a forbidden path is refused without any
plaintext ever having existed, and the write goes through a staging file and one
`os.replace` so an interrupted attempt leaves the destination as it was.  The key
is dropped on every exit, including the failing ones.

T08.4 records the *claim* rather than the act: not "the release was published" but
"*this reviewer* approved *this version*, under *these rules*, against *this safety
report*, over *these bytes*".  The four things are four kinds of thing, so
`signature.py` groups its field table by kind and pairs each of the four clauses
with the kind that answers for it - which is what makes "all four were recorded"
checkable instead of a claim about a paragraph.  Three of the four are claims about
other documents and are re-derived rather than copied: the rule version is read out
of this package's own catalogue, the safety report is refused in three
distinguishable states (absent / contradicting the manifest / self-consistent and
saying no), and the material root is recomputed from the bytes on disk rather than
taken from the manifest it is checking.  The reviewer field is where this layer
diverges from T08.3 on purpose: there the screen rewrites and the cleaned value is
recorded, because an audit line narrates; here a signature asserts *who*, so the
screen is a gate and a reviewer the screen touches is refused rather than
laundered, and the reviewer is an identifier rather than a name.
"""
import sys
sys.dont_write_bytecode = True

from . import folding  # noqa: F401
from . import rules as _rules  # noqa: F401
from .categories import (CATEGORIES, IMPLEMENTED_IDS, CategoryError, POLICY_VERSION,  # noqa: F401
                         RULE_SET_VERSION, catalog, category_ids, resolve_policy)
from .folding import FOLD_KINDS, FOLDING_VERSION, FOLD_STATES  # noqa: F401
from .resolution import (RESOLUTION_VERSION, ResolutionError, contract as resolution_contract,  # noqa: F401
                         normalize, redacted_case, resolve)
from .scan import MAX_FINDINGS, MAX_TEXT_CHARS, ScanError, redacted_text, scan  # noqa: F401
# T08.1.  Imported for its import-time checks and so `desensitizer_core.sensitive
# .verify` is reachable, but its functions are deliberately not re-exported: the
# package surface is the product-facing API, and this layer is verification-facing
# - the acceptance reaches it through the module exactly as it does for
# `associated_data`.  Re-exporting would make the five earlier boards' evidence
# stale for no gain.
from . import verify  # noqa: F401
# T08.2.  Same discipline as `verify` above, for the same reason and one more:
# this layer *writes*, so re-exporting `recover` into the product surface would
# hand the one plaintext-producing call in the package to every caller that had
# only ever asked for a scan.  It is reached through the module, by the
# acceptance and by whatever the workbench grows when recovery gets a screen.
from . import recovery  # noqa: F401
# T08.3.  Same discipline again, and for the strongest version of the reason: this
# is the layer that *writes a durable record*, so re-exporting `entry`/`append`
# into the product surface would let any caller that had only ever asked for a
# scan mint audit lines.  The audit trail is reached through the module.
from . import audit  # noqa: F401
# T08.4.  Same discipline, and one more reason on top: this layer's subject is a
# *release*, so re-exporting `record`/`seal` would hand the ability to sign a
# published version to every caller that had only asked for a scan.  It is reached
# through the module, by the acceptance and by whatever the workbench grows when
# signing gets a screen.  Note what is deliberately *not* imported: this package
# does not depend on `publish`, even though its subject is a release - the two
# boards are independent, and `signature` takes the manifest and the report as
# data rather than reaching for the modules that produce them.
from . import signature  # noqa: F401
from .vault import (CIPHER_VERSION, KDF_VERSION, MAPPING_SECTION, PUBLISH_ROOT_NAME,  # noqa: F401
                    VAULT_VERSION, VaultError, VaultLogFilter, CaseVault, SecretRedactor,
                    assert_mapping_target, contract as vault_contract, envelope_receipt,
                    is_publish_path, log_leaks, records_from_findings)
# `associated_data` is deliberately not re-exported.  The package surface is the
# product-facing API, and this accessor is test-facing - the acceptance reaches it
# through the module, as it does for the cipher and the KDF.  Re-exporting it
# would also make four earlier boards' evidence stale for no gain.
from .rules import CHECKED_KEYS, CONTEXT_STATES, EVIDENCE_KEYS, STATES, UNVERIFIED_SUFFIX  # noqa: F401
# `scan` here is the function, not the module of the same name; callers that
# need the module import `desensitizer_core.sensitive.scan` explicitly.  The
# refusal vocabulary is re-exported so the contract check does not have to.
POLICY_CODES = CategoryError.CODES
SCAN_CODES = ScanError.CODES
RESOLUTION_CODES = ResolutionError.CODES
VAULT_CODES = VaultError.CODES

# The catalogue and the rule registry are two lists that must not drift: a
# category the lawyer can select has to have a rule, and a rule module has to
# answer for a category the catalogue knows.  Checked at import time, so the
# failure is a refused start rather than a scan that quietly omits a category.
if frozenset(IMPLEMENTED_IDS) != frozenset(_rules.RULES):
    raise RuntimeError('SENSITIVE_RULE_REGISTRY_INVALID')

# T08.1.  The verifier insists that a token's label is its category's own label,
# which means it holds a label table.  That table is derived from the catalogue at
# import (see `verify._TOKEN_LABELS`), but "derived" is a claim about one line of
# code, so it is asserted: a future category whose label the verifier would not
# recognise has to fail here rather than let every one of its tokens be reported
# as mislabelled.  The catalogue is the source of truth for the vocabulary; this
# is the second list that must not drift from it.
if verify._TOKEN_LABELS != {entry['id']: entry['tokenLabel'] for entry in CATEGORIES}:
    raise RuntimeError('SENSITIVE_INTEGRITY_LABEL_TABLE_INVALID')

# T08.2.  A warning fact with no rendered line is a fact that was never said, and
# the whole of the first criterion is that the warning is complete.  Checked at
# import rather than in a test, so adding a fact to the vocabulary is a refused
# start until somebody has written the sentence that tells the lawyer about it.
if set(recovery.warning_lines(0, 0)) != set(recovery.WARNING_FACTS):
    raise RuntimeError('SENSITIVE_RECOVERY_WARNING_INCOMPLETE')

# T08.3.  Two invariants the audit layer's first clause rests on, asserted at
# import for the same reason as the two above: they are equalities between lists
# that a later edit could break in a way no test of any single list would notice.
# The field table has to name exactly the fields an entry carries, or "only
# identifiers, actions and outcomes" would be a claim about a list that had
# drifted from the documents actually written; and every field has to declare one
# of the three kinds, or the table would be a list of names with a column that
# means nothing.
if {name for name, _ in audit.ENTRY_FIELDS} != set(audit.entry(
        'case-invariant', 'invariant', audit.AUDIT_ACTIONS[0], audit.AUDIT_OUTCOMES[0],
        '2000-01-01T00:00:00Z', 'invariant')[0]) - {'entryDigest'}:
    raise RuntimeError('SENSITIVE_AUDIT_FIELD_TABLE_INVALID')
if {kind for _, kind in audit.ENTRY_FIELDS} != set(audit.FIELD_KINDS):
    raise RuntimeError('SENSITIVE_AUDIT_FIELD_KIND_INVALID')

# T08.4.  Three equalities the signature layer's first clause rests on, asserted
# here for the same reason as the three above.  The field table has to name exactly
# the fields a record carries, or "records the reviewer, the rules, the report and
# the materials" would be a claim about a list that had drifted from the documents
# actually written; every field has to declare one of the seven kinds; and each of
# the four clauses has to be answered by at least one field of its own kind, which
# is the only check that can catch a clause being dropped while the table still
# looks full.  The third is written against the *kind* and not the field name, so
# renaming an answer does not silently retire a clause.
if set(signature.RECORD_KEYS) | {'recordDigest'} != set(
        signature._document({name: None for name in signature.RECORD_KEYS})):
    raise RuntimeError('SENSITIVE_SIGNATURE_FIELD_TABLE_INVALID')
if {kind for _, kind in signature.RECORD_FIELDS} != set(signature.FIELD_KINDS):
    raise RuntimeError('SENSITIVE_SIGNATURE_FIELD_KIND_INVALID')
# Each of the four clauses has to be answered by at least one field of its own
# kind.  Written against the *kind* and not against a field name, so that renaming
# the field that answers a clause cannot silently retire the clause; and phrased
# as a loop over the pairs rather than as a set comparison, so dropping a pair is
# caught too.
for _step, _kind in signature.STEP_KINDS:
    if not any(kind == _kind for _, kind in signature.RECORD_FIELDS):
        raise RuntimeError('SENSITIVE_SIGNATURE_CLAUSE_UNANSWERED')
if tuple(signature._scrubbable_fields()) != tuple(f for f, _ in signature.SCREEN_POLICY):
    raise RuntimeError('SENSITIVE_SIGNATURE_SCREEN_POLICY_INVALID')


def rule_variants():
    """JSON-safe variant table, for the cross-language pin.

    Each entry records the variant, its fixed confidence permille and whether
    the variant claims verification, so the renderer cannot accept a variant
    the engine never emits or vice versa.
    """
    return {'schemaVersion': 1, 'ruleSetVersion': RULE_SET_VERSION,
            'variants': tuple({'categoryId': category_id,
                               'variant': variant,
                               'confidencePermille': confidence,
                               'verified': not variant.endswith(UNVERIFIED_SUFFIX)}
                              for category_id in IMPLEMENTED_IDS
                              for variant, confidence in _rules.variants(category_id)),
            'evidence': tuple(sorted(EVIDENCE_KEYS)),
            'evidenceStates': tuple(sorted(STATES)),
            'contextStates': tuple(sorted(CONTEXT_STATES)),
            # T05.6.  The renderer never applies a fold, it only names the one a
            # finding needed, so what has to agree across languages is the
            # vocabulary - a receipt carrying a fold the workbench does not know
            # would be an unexplained finding.
            'foldStates': tuple(sorted(FOLD_STATES))}

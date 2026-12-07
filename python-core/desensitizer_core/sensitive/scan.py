"""Bounded scan: honour the lawyer's policy, report findings, resolve overlaps.

Pure text logic.  The scanner never edits the text it is given; replacing the
reported spans is the redactor's job, so "a disabled category keeps the
original text" holds by construction rather than by a promise.

Two bounded behaviours are deliberate:

* position is a code-point offset, not a UTF-16 unit offset.  The same
  document indexed by JavaScript would disagree around astral characters, so
  the unit is pinned here and asserted by a test with an astral character
  rather than left to whichever language reads the receipt.
* exceeding `MAX_FINDINGS` raises instead of returning the first N.  A
  truncated list would look like a complete review while the unlisted spans
  stayed in the clear (product principle 4.2).

Overlap is resolved before reporting: sorted by start, then longest, then the
catalogue priority from `categories.py`, and the first claim on a code point
wins.  One code point therefore belongs to at most one finding, which is what
makes a later redaction pass free of double substitution.

T05.2 adds the context verdict and the `evidence` record, and the precedence
between them is the scanner's decision rather than a rule module's:

* every candidate carries what its own rule checked (`checksum`, `date`,
  `plan`);
* the scanner adds the `context` verdict for the label in front of it;
* a `vetoed` verdict only removes a candidate that could not verify itself.
  Context is weaker evidence than a check character, so a verified number
  preceded by `编号` is still reported with `context` recorded as `none`.
  Without that asymmetry a stray word could suppress a real identity number.

`vetoedByCategory` counts the candidates context removed, for the same reason
`supersededByCategory` exists: a silently dropped candidate is indistinguishable
from one that was never found.

T05.6 puts a **fold** between the document and the rules.  The rules are run
over `folding.project(text)` - a view in which layout whitespace inside a number
is removed and traditional or OCR-confused characters are replaced - and every
match is mapped back to the offsets it came from, so a finding is always
reported against the bytes the lawyer can see.  Three consequences are worth
stating because they are the reason the work sits here rather than in the rule
modules:

* the fold is decided **once per document**, on a projection the rules cannot
  see, which is what keeps twelve categories comparable: every category reads
  the same string it always read;
* the fold touching a finding is recorded in its evidence (`fold`), so
  `13800138000` and `138 0013 8000` are not the same receipt.  The property
  names the fold the span **contains**, not one the finding could not do
  without - a landline rule tolerates its own separator, so disabling the fold
  leaves that find in place.  Necessity is a separate, measured claim: an
  acceptance re-runs the document with one fold disabled and requires that
  fold's findings to go;
* a candidate that lost a claim is classified.  If it lies **inside** the
  finding that claimed it the receipt records it as nested - with the category
  that claimed it - and if it merely overlaps that finding's start it is counted
  as an overlap.  Nested entities (an address inside a court's name) are
  therefore accounted for one by one instead of disappearing into a counter.

The fold can also *unmake* a run rather than hide one, so the categories are
asked a second time over the document **as written** (`_unmade_runs`).  A bank
card written in groups of four that fails Luhn is kept as `grouped-unverified`,
because the four-digit layout is evidence independent of the check character;
the same digits with the spaces folded away are only a plain run whose entire
evidence is Luhn, and a plain run that fails Luhn is dropped.  Without the
second pass the fold would quietly turn "a card number with one digit misread"
into "no card number at all" - the receipt would be shorter for a reason it
does not record.
"""
import sys
sys.dont_write_bytecode = True

from bisect import bisect_left, bisect_right

from . import categories, context, folding, rules, organization_aliases

MAX_TEXT_CHARS = 10_000_000
MAX_FINDINGS = 50_000
MAX_CASE_FINDINGS = 100_000
CONTEXT_CHARS = 24
# The folds that delete a separator, and therefore change the layout of the span
# they are applied to.  `ocr` and `traditional` replace a character in place, so
# whatever a rule read about the layout it still reads.
LAYOUT_FOLDS = ('space', 'newline')


class ScanError(Exception):
    CODES = ('SENSITIVE_TEXT_INVALID', 'SENSITIVE_SCAN_LIMIT_EXCEEDED')

    def __init__(self, code='SENSITIVE_TEXT_INVALID'):
        self.code = code if code in self.CODES else 'SENSITIVE_TEXT_INVALID'
        super().__init__(self.code)


def validate_text(text):
    if type(text) is not str:
        raise ScanError()
    if len(text) > MAX_TEXT_CHARS:
        raise ScanError('SENSITIVE_SCAN_LIMIT_EXCEEDED')


def _window(text, start, end):
    """Surrounding text with control characters flattened, so a receipt stays one line per finding."""
    def flat(value):
        return ''.join(' ' if char < ' ' or char == '\x7f' else char for char in value)
    return flat(text[max(0, start - CONTEXT_CHARS):start]), flat(text[end:end + CONTEXT_CHARS])


def _ordered(hits):
    """Deterministic single-claim ordering over every category's raw hits."""
    return sorted(hits, key=lambda hit: (hit[0], -hit[1], categories.scan_priority(hit[3]), hit[3]))


def _verdict(evidence, source, start, category_id):
    """A candidate's evidence plus the context verdict, or `None` if context removed it.

    Context is weaker evidence than a check character, so a `vetoed` label only
    removes a candidate that could not verify itself and is overruled by one that
    did: a verified number preceded by `编号` is still reported, with its
    `context` recorded as `none`.  Without that asymmetry a stray word could
    suppress a real identity number.
    """
    record = dict(evidence)
    record['context'] = context.verdict(source, start, category_id)
    if record['context'] != 'vetoed' or rules.verified(record):
        if record['context'] == 'vetoed':
            record['context'] = 'none'
        return record
    return None


def _layout_variant(category_id, slice_text, variant, record):
    """Ask the category again over the bytes the lawyer can see.

    The fold exists so a rule can **discover** a number its layout broke up; it
    must not silently delete the layout a rule uses to **classify** one.  A bank
    card written in groups of four is `grouped` (900‰) and the same digits with
    the spaces folded away are only a 19-digit run, `plain` (760‰), so without
    this step every grouped card in every scanned document would arrive demoted -
    a quieter finding, from the same bytes, for a reason nothing in the receipt
    would explain.

    The category's own patterns answer, and their answer is taken only when a
    match covers the slice exactly: a partial match would be about a different
    run of characters, and adopting it would let the visible bytes overrule a
    finding they do not fully account for.
    """
    for start, end, slice_variant, slice_evidence in rules.find(category_id, slice_text):
        if start == 0 and end == len(slice_text) and slice_variant != variant:
            adopted = dict(record)
            adopted.update(slice_evidence)
            return slice_variant, adopted
    return variant, record


def _unmade_runs(projection, category_id, text, answered):
    """Runs the fold created but left no finding on (T05.6).

    The fold exists so a rule can **discover** a run its layout broke up; it can
    also **unmake** the layout a rule needs to *keep* one.  A bank card written
    in groups of four that fails Luhn is kept as `grouped-unverified` - the
    layout is evidence independent of the check character - while the same digits
    with the spaces folded away are only a plain run whose *entire* evidence is
    Luhn, so the folded pass drops it and the number leaves the receipt.
    `_layout_variant` cannot recover it: that function classifies findings that
    survived, and this one never did.

    So the category is asked once more over the document as written.  A run is
    adopted only when all three of these hold, and together they are what keeps
    the second pass from re-reporting what the folded pass deliberately dropped:

    * the run **contains a fold** (`span` names one): a run the fold never
      touched reads identically in both views, so the folded pass has already
      answered for it;
    * the folded pass gave **no** answer over that run, including one it vetoed;
    * the run is yielded in **folded** coordinates, so it goes through the same
      claim ordering, the same route back to the document and the same nested
      accounting as every other finding.
    """
    starts, furthest_ends = [], []
    furthest = 0
    for low, high in sorted(answered):
        furthest = max(furthest, high)
        starts.append(low)
        furthest_ends.append(furthest)

    for start, end, variant, evidence in rules.find(category_id, text):
        # The original bytes of this run as they appear in the projection.  A hit
        # begins and ends on a character the fold kept, so both ends have an
        # image in `origin`; `bisect_left` is the inverse of that mapping.
        folded_start = bisect_left(projection.origin, start)
        folded_end = bisect_left(projection.origin, end)
        if folded_start >= folded_end:
            continue
        _, _, fold_kind = projection.span(folded_start, folded_end)
        if fold_kind == 'none':
            continue
        answer = bisect_right(starts, folded_start) - 1
        if answer >= 0 and furthest_ends[answer] >= folded_end:
            continue
        yield folded_start, folded_end, start, variant, evidence


def _claim(hits):
    """First claim on each code point wins; the rest are classified, never reported.

    An 18-character run of seventeen digits plus `X` satisfies the resident-ID
    shape and the social credit code shape at the same time, so something has
    to decide.  Since T05.2 each module has already rejected the candidates its
    own definitional fields disqualify, which is what settles most of these
    cases before priority is consulted; priority remains the tie-break for a
    run that genuinely satisfies two categories.

    A candidate that loses is classified rather than merely counted (T05.6): a
    candidate **inside** the span that claimed the position is a nested entity -
    an address inside a court's name, a province and city inside an organisation
    - and one that reaches past that span is a partial overlap.  Both are
    returned with the category that claimed them, so a receipt can show what
    covered what instead of an unexplained number.
    """
    claimed, counts, nested, overlaps, truncated = [], {}, [], 0, False
    cursor, owner = 0, None
    for start, end, variant, category_id, evidence in _ordered(hits):
        if start < cursor:
            counts[category_id] = counts.get(category_id, 0) + 1
            if end <= owner[1]:
                if len(nested) < MAX_FINDINGS:
                    nested.append((start, end, category_id, owner[3]))
                else:
                    truncated = True
            else:
                overlaps += 1
            continue
        claimed.append((start, end, variant, category_id, evidence))
        if len(claimed) > MAX_FINDINGS:
            raise ScanError('SENSITIVE_SCAN_LIMIT_EXCEEDED')
        cursor, owner = end, (start, end, variant, category_id)
    return claimed, counts, nested, overlaps, truncated


def scan(text, policy, folds=None, aliases=None):
    """Return the receipt for `text` under the lawyer's `policy`.

    Raises `categories.CategoryError` for a policy that cannot be honoured and
    `ScanError` for input the engine refuses to scan.  `folds` names the shape
    folds to apply and defaults to all of them; it exists so an acceptance can
    re-run the same document with one fold disabled and require that fold's
    findings to disappear, which is how "this fold decided this finding" is
    measured rather than asserted.
    """
    validate_text(text)
    projection = folding.project(text, folds)
    folded = projection.text
    resolved = categories.resolve_policy(policy)
    hits, vetoed = [], {}
    for category_id in resolved['enabled']:
        answered = []
        for start, end, variant, evidence in rules.find(category_id, folded):
            answered.append((start, end))
            # OCR letter-to-digit guesses are candidates, not validated identities,
            # even when the guessed digits happen to satisfy the checksum.
            original_start, original_end, _ = projection.span(start, end)
            if category_id == 'id_card' and variant.startswith('id18') and any(
                    char in folding.OCR_DIGIT_MAP for char in text[original_start:original_end]):
                variant = 'id18-unverified'
                evidence = {**evidence, 'checksum': 'failed'}
            record = _verdict(evidence, folded, start, category_id)
            if record is None:
                vetoed[category_id] = vetoed.get(category_id, 0) + 1
                continue
            hits.append((start, end, variant, category_id, record))
        # The bytes as written get a say where the fold erased a layout a rule
        # needed to keep a candidate (see `_unmade_runs`).  Skipped when the fold
        # joined nothing, so a document the fold left alone pays nothing for it.
        if not projection.has_merged_runs():
            continue
        for start, end, original_start, variant, evidence in _unmade_runs(
                projection, category_id, text, answered):
            record = _verdict(evidence, text, original_start, category_id)
            if record is None:
                vetoed[category_id] = vetoed.get(category_id, 0) + 1
                continue
            hits.append((start, end, variant, category_id, record))
    if 'organization' in resolved['enabled']:
        if aliases is None:
            aliases = organization_aliases.declared_aliases((folded,))
        for start, end in organization_aliases.find_aliases(folded, aliases):
            record = {'checksum': 'not-applicable', 'date': 'not-applicable', 'plan': 'not-applicable',
                      'lexicon': 'valid', 'structure': 'valid', 'context': 'none'}
            hits.append((start, end, 'org-declared-alias', 'organization', record))
    claimed, superseded, nested, overlaps, truncated = _claim(hits)
    ordinals, findings = {}, []
    for start, end, variant, category_id, record in claimed:
        # Back to the document: the span covers the separators the fold removed,
        # and `fold` records which folds those bytes contain.  The fold decides
        # what the rules can *discover*; the variant is asked again over the
        # bytes the lawyer can see, because a fold that deletes a separator also
        # deletes the layout a rule may have used to *classify* the run.
        original_start, original_end, fold_kind = projection.span(start, end)
        if fold_kind in LAYOUT_FOLDS:
            variant, record = _layout_variant(category_id, text[original_start:original_end],
                                              variant, record)
        record['fold'] = fold_kind
        ordinals[category_id] = ordinals.get(category_id, 0) + 1
        before, after = _window(text, original_start, original_end)
        findings.append({
            'categoryId': category_id,
            'ruleId': '%s:%s' % (category_id, variant),
            'variant': variant,
            'start': original_start, 'end': original_end, 'length': original_end - original_start,
            'text': text[original_start:original_end],
            'contextBefore': before, 'contextAfter': after,
            # Per-scan numbering only.  Unifying one person or one company
            # across files is T05.4, so these tokens must not be treated as a
            # case-wide identity yet.
            'suggestedToken': '【%s%d】' % (categories.token_label(category_id), ordinals[category_id]),
            'confidencePermille': dict(rules.variants(category_id))[variant],
            # What the rule checked, whether anything it checked failed, and how
            # the document was written.  `verified` is derived from the checked
            # properties only, never stored by a rule module, so the two can
            # never disagree.  Built from the shared key list so the record
            # cannot lose a property - or gain one - as categories are added.
            'evidence': {key: record[key] for key in rules.EVIDENCE_KEYS},
            'verified': rules.verified(record),
        })
    nesting = []
    for start, end, category_id, claimed_category in nested:
        nested_start, nested_end, _ = projection.span(start, end)
        nesting.append({'categoryId': category_id, 'start': nested_start, 'end': nested_end,
                        'claimedByCategoryId': claimed_category})
    by_category = {}
    for finding in findings:
        by_category[finding['categoryId']] = by_category.get(finding['categoryId'], 0) + 1
    return {
        'ruleSetVersion': resolved['ruleSetVersion'],
        'policyVersion': resolved['policyVersion'],
        'foldingVersion': folding.FOLDING_VERSION,
        'textLength': len(text),
        'enabled': list(resolved['enabled']),
        'disabled': list(resolved['disabled']),
        'findings': findings,
        'stats': {'findingCount': len(findings),
                  'verifiedCount': sum(1 for finding in findings if finding['verified']),
                  'unverifiedCount': sum(1 for finding in findings if not finding['verified']),
                  'supersededCount': sum(superseded.values()),
                  'supersededByCategory': superseded,
                  'vetoedCount': sum(vetoed.values()),
                  'vetoedByCategory': vetoed,
                  'nestedCount': len(nesting),
                  'nestedTruncated': truncated,
                  'overlapCount': overlaps,
                  'nestedCandidates': nesting,
                  'byCategory': by_category},
    }


def redacted_text(text, receipt):
    """Replace every reported span with its suggested token.

    Only used to measure residue: scanning the returned text must yield nothing
    for the enabled categories, which is what proves the spans were complete
    and correctly ordered.  A receipt that did not come from `scan` (a frame
    off the wire, or a hand-edited one) is validated here rather than trusted,
    because an out-of-order span would silently drop or double-substitute text.
    """
    if type(text) is not str or type(receipt) is not dict or type(receipt.get('findings')) is not list:
        raise ScanError()
    cursor, pieces = 0, []
    for finding in receipt['findings']:
        if (type(finding) is not dict or type(finding.get('start')) is not int
                or type(finding.get('end')) is not int or type(finding.get('suggestedToken')) is not str
                or not 0 <= finding['start'] < finding['end'] <= len(text) or finding['start'] < cursor):
            raise ScanError()
        pieces.append(text[cursor:finding['start']])
        pieces.append(finding['suggestedToken'])
        cursor = finding['end']
    pieces.append(text[cursor:])
    return ''.join(pieces)

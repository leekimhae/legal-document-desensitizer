"""The lawyer's findings list (`sensitive-review-v1`).

T05.1-T05.6 answer what is inside the documents, which occurrences are one
entity, and how the mapping is sealed.  None of them answers the question the
review workbench asks first: *what does the lawyer have to look at* - and, just
as importantly, *what may a filter never take away*.

Two rules shape everything below.

**Risk is derived, never stored.**  A finding carries no risk field, and this
layer adds none to the receipt: it computes one from facts the resolution
receipt already asserts, so the list cannot disagree with the engine about why
an item is on it.

* `pending-decision` - the occurrence has no entity because the evidence did not
  settle which person it is, so the case is `resolved: false` and cannot be
  redacted at all until the lawyer decides.  A filter is the wrong place to
  discover that.
* `unverified` - an integrity property failed (a check character that did not
  hold, a demoted bank card).  T05.2 keeps such a candidate *in* the receipt
  rather than dropping it, on the grounds that "written one digit wrong" must
  not become "not reported"; the price of that decision is that a human has to
  read it, which is exactly what this level names.
* `verified` - every property the category checks was checked and held.

**A filter may never hide what still awaits a decision.**  The first two levels
are the ones a person has to act on, so a workbench that let them be filtered
away would present a shorter, calmer list that reads as the opposite of the
truth: "nothing left to review".  The visible list is therefore
`matched-by-the-selector` **union** `awaiting-confirmation`, in list order, and
the union is *recomputed from the rows* rather than asserted - a selector that
lost even one such row is reported as `pendingHiddenCount > 0` instead of being
quietly repaired, so the defect is visible instead of compensated.

The same fail-closed instinct governs the selector itself.  Naming a document or
a category this case does not have is refused by name rather than answered with
an empty list, because "no findings here" and "we never looked there" are two
very different statements to put in front of a lawyer - and an axis that is
present must say what it selects rather than being spelled as an empty list.

Nothing here touches a file, a clock or a log, and no third-party module is
imported.  The list carries finding text because it is the review surface; the
acceptance artefacts carry counts and fingerprints only.
"""
from .source_binding import bindings_valid
import sys
sys.dont_write_bytecode = True

from . import categories
from .resolution import RESOLUTION_VERSION

REVIEW_VERSION = 'sensitive-review-v1'

# Severity order, most serious first, and the order the workbench offers them.
# `PENDING_RISKS` is a slice rather than a second list: the two vocabularies can
# then never drift, so "awaiting confirmation" is by construction the prefix of
# the levels that have to be read.
RISKS = ('pending-decision', 'unverified', 'verified')
PENDING_RISKS = RISKS[:2]
# The three axes the task names: risk, file, entity type.
FILTER_AXES = ('risk', 'document', 'category')
# Selector keys, so a misspelled axis is a refusal rather than a silently
# ignored constraint - an ignored filter is a filter that lies about the list.
SELECTOR_KEYS = ('risks', 'documentIds', 'categoryIds')
MAX_ROWS = 20_000
MAX_SELECTOR_VALUES = 512


class ReviewError(Exception):
    """A findings list that cannot be produced.  Every code is a named refusal."""

    CODES = ('SENSITIVE_REVIEW_INPUT_INVALID',
             'SENSITIVE_REVIEW_FILTER_INVALID',
             'SENSITIVE_REVIEW_FILTER_TARGET_UNKNOWN')

    def __init__(self, code='SENSITIVE_REVIEW_INPUT_INVALID'):
        self.code = code if code in self.CODES else 'SENSITIVE_REVIEW_INPUT_INVALID'


def _risk(has_entity, verified):
    """The one level a row carries.  Waiting for a decision outranks doubt.

    An occurrence with no entity is not merely doubtful, it is *unplaced*: the
    case has no token for it, so the whole case is blocked until a human
    answers.  Reporting it as the weaker "unverified" would understate what is
    holding the case up.
    """
    if not has_entity:
        return 'pending-decision'
    if not verified:
        return 'unverified'
    return 'verified'


def _documents_of(resolution):
    """Validate just enough of the receipt to build a list, or refuse by name."""
    if type(resolution) is not dict or resolution.get('resolutionVersion') != RESOLUTION_VERSION:
        raise ReviewError()
    documents = resolution.get('documents')
    if not bindings_valid(documents):
        raise ReviewError()
    conflicts = resolution.get('conflicts', [])
    if type(conflicts) is not list:
        raise ReviewError()
    total = 0
    for document in documents:
        if type(document) is not dict or type(document.get('documentId')) is not str:
            raise ReviewError()
        findings = document.get('findings')
        if type(findings) is not list:
            raise ReviewError()
        for finding in findings:
            if (type(finding) is not dict or type(finding.get('mentionId')) is not str
                    or type(finding.get('categoryId')) is not str
                    or type(finding.get('verified')) is not bool
                    or type(finding.get('start')) is not int or type(finding.get('end')) is not int
                    or type(finding.get('text')) is not str or not finding['text']
                    # Everything a row copies is required here rather than defaulted
                    # below, so a receipt missing a field is refused by name on both
                    # sides instead of producing two lists that disagree.
                    or type(finding.get('ruleId')) is not str or not finding['ruleId']
                    or type(finding.get('variant')) is not str or not finding['variant']
                    or type(finding.get('confidencePermille')) is not int
                    or type(finding.get('evidence')) is not dict
                    or type(finding.get('contextBefore', '')) is not str
                    or type(finding.get('contextAfter', '')) is not str):
                raise ReviewError()
            # An entity and a token are either both there or both absent; a
            # half-filled pair is a row the workbench could not render honestly.
            if (finding.get('entityId') is None) != (finding.get('suggestedToken') is None):
                raise ReviewError()
        total += len(findings)
    if total > MAX_ROWS:
        raise ReviewError()
    return documents, conflicts


def _rows(resolution):
    """Every occurrence in the case, in list order, with its derived risk.

    Order is the receipt's own order - document order as given, then ascending
    offsets inside each document - so the list is reproducible from the same
    input rather than from a sort that a reader would have to trust.
    """
    documents, conflicts = _documents_of(resolution)
    conflict_of = {}
    for conflict in conflicts:
        if type(conflict) is not dict or type(conflict.get('conflictId')) is not str:
            raise ReviewError()
        for mention_id in conflict.get('mentionIds', ()):
            if type(mention_id) is not str:
                raise ReviewError()
            # A mention belongs to one open group (the receipt asserts the open
            # mentions are unique), so a second assignment would be a receipt
            # this layer must not paper over.
            if mention_id in conflict_of:
                raise ReviewError()
            conflict_of[mention_id] = conflict['conflictId']
    rows = []
    for document in documents:
        document_id = document['documentId']
        for finding in document['findings']:
            entity_id = finding.get('entityId', None)
            mention_id = finding['mentionId']
            rows.append({
                'rowId': '%s#%s' % (document_id, mention_id),
                'documentId': document_id,
                'mentionId': mention_id,
                'categoryId': finding['categoryId'],
                'ruleId': finding['ruleId'],
                'variant': finding['variant'],
                'start': finding['start'], 'end': finding['end'],
                'length': finding['end'] - finding['start'],
                'text': finding['text'],
                'contextBefore': finding.get('contextBefore', ''),
                'contextAfter': finding.get('contextAfter', ''),
                'confidencePermille': finding['confidencePermille'],
                'evidence': finding['evidence'],
                'verified': finding['verified'],
                'entityId': entity_id,
                'suggestedToken': finding.get('suggestedToken'),
                'risk': _risk(entity_id is not None, finding['verified']),
                # Which open questions cover this row.  A row with no conflict
                # carries an empty list rather than a null, so the renderer never
                # has to distinguish "no conflicts" from "not computed".
                'conflictIds': [conflict_of[mention_id]] if mention_id in conflict_of else [],
            })
    return rows


def count_by(rows, pick):
    """Non-zero tallies only, so an absent key means zero rather than unknown."""
    counts = {}
    for row in rows:
        key = pick(row)
        counts[key] = counts.get(key, 0) + 1
    return counts


def findings_list(resolution):
    """Project a resolved case into the workbench's findings list.

    The projection adds nothing to the receipt and hides nothing from it: one
    row per occurrence, so `rowCount` always equals the receipt's
    `stats.mentionCount` and a finding can never be dropped on the way to the
    screen.  That equality is the reason this layer needs no "expected count"
    parameter - the receipt already carries the number to compare against.
    """
    documents, _conflicts = _documents_of(resolution)
    rows = _rows(resolution)
    stats = resolution.get('stats', {})
    if type(stats) is not dict:
        raise ReviewError()
    return {
        'reviewVersion': REVIEW_VERSION,
        'resolutionVersion': RESOLUTION_VERSION,
        'resolved': resolution.get('resolved') is True,
        'rows': rows,
        'documents': [{k: d[k] for k in ('documentId', 'textLength', 'textSha256')} for d in documents],
        'stats': {
            'rowCount': len(rows),
            'documentCount': len(documents),
            'pendingCount': sum(1 for row in rows if row['risk'] in PENDING_RISKS),
            'conflictRowCount': sum(1 for row in rows if row['conflictIds']),
            'riskCounts': count_by(rows, lambda row: row['risk']),
            'byDocument': count_by(rows, lambda row: row['documentId']),
            'byCategory': count_by(rows, lambda row: row['categoryId']),
        },
    }


def _selector(rows, selector):
    """Normalise a selector, refusing anything that would answer a different
    question than the one asked.

    Absent axis means unconstrained; a *present* axis must name at least one
    value.  That asymmetry is deliberate: `{'risks': []}` looks like "no filter"
    but can only be read as "nothing selected", and the two readings produce
    opposite lists.  A present axis is stored in the catalogue's own order rather
    than the caller's, so two callers who selected the same set get the same
    document and the evidence can compare them.
    """
    if selector is None:
        selector = {}
    if type(selector) is not dict:
        raise ReviewError('SENSITIVE_REVIEW_FILTER_INVALID')
    if any(key not in SELECTOR_KEYS for key in selector):
        raise ReviewError('SENSITIVE_REVIEW_FILTER_INVALID')
    documents = {row['documentId'] for row in rows}
    present_categories = {row['categoryId'] for row in rows}
    normalised = {}
    for key in SELECTOR_KEYS:
        if key not in selector:
            continue
        values = selector[key]
        if type(values) is not list or not values or len(values) > MAX_SELECTOR_VALUES:
            raise ReviewError('SENSITIVE_REVIEW_FILTER_INVALID')
        for value in values:
            if type(value) is not str:
                raise ReviewError('SENSITIVE_REVIEW_FILTER_INVALID')
        if len(set(values)) != len(values):
            raise ReviewError('SENSITIVE_REVIEW_FILTER_INVALID')
        if key == 'risks':
            if any(value not in RISKS for value in values):
                raise ReviewError('SENSITIVE_REVIEW_FILTER_INVALID')
            normalised[key] = [risk for risk in RISKS if risk in values]
        elif key == 'documentIds':
            # A document this case does not hold is refused rather than answered
            # with an empty list: the lawyer would read "this file is clean".
            if any(value not in documents for value in values):
                raise ReviewError('SENSITIVE_REVIEW_FILTER_TARGET_UNKNOWN')
            # Stored in the order the case lists its documents, so the normalised
            # selector is a property of the case rather than of the caller.
            normalised[key] = [document for document in _ordered(rows, 'documentId') if document in values]
        else:
            # Likewise a category that was not scanned for: `disabled` categories
            # produce no rows at all, and an empty result would be a claim the
            # scan never made.
            if any(value not in present_categories for value in values):
                raise ReviewError('SENSITIVE_REVIEW_FILTER_TARGET_UNKNOWN')
            normalised[key] = [category_id for category_id in categories.category_ids() if category_id in values]
    return normalised


def _ordered(rows, key):
    """Distinct values of one row field, in first-appearance order."""
    seen = []
    for row in rows:
        if row[key] not in seen:
            seen.append(row[key])
    return seen


def _matches(row, selector):
    if 'risks' in selector and row['risk'] not in selector['risks']:
        return False
    if 'documentIds' in selector and row['documentId'] not in selector['documentIds']:
        return False
    if 'categoryIds' in selector and row['categoryId'] not in selector['categoryIds']:
        return False
    return True


def apply_filter(list_document, selector=None):
    """The visible list for one selector: what matched, plus what must be seen.

    The union is built from the rows, so "must be seen" is a property of the
    row's derived risk and not of a parameter a caller could pass wrongly.  The
    counts on the way out are recomputed from that union - in particular
    `pendingHiddenCount`, which exists to be zero and is only ever read from the
    data, never set.
    """
    if type(list_document) is not dict or list_document.get('reviewVersion') != REVIEW_VERSION:
        raise ReviewError()
    rows = list_document.get('rows')
    if type(rows) is not list:
        raise ReviewError()
    for row in rows:
        if type(row) is not dict or row.get('risk') not in RISKS or type(row.get('rowId')) is not str:
            raise ReviewError()
    normalised = _selector(rows, selector)
    matched = [row for row in rows if _matches(row, normalised)]
    matched_ids = {row['rowId'] for row in matched}
    pending = [row for row in rows if row['risk'] in PENDING_RISKS]
    # One pass over the original list, so the visible list keeps the list's own
    # order instead of being a concatenation of two subsets.
    visible = [row for row in rows if row['rowId'] in matched_ids or row['risk'] in PENDING_RISKS]
    visible_ids = {row['rowId'] for row in visible}
    return {
        'reviewVersion': REVIEW_VERSION,
        'resolutionVersion': list_document.get('resolutionVersion'),
        'selector': normalised,
        'unconstrained': not normalised,
        'rows': visible,
        'stats': {
            'rowCount': len(rows),
            'matchedCount': len(matched),
            'visibleCount': len(visible),
            'hiddenCount': len(rows) - len(visible),
            'pendingCount': len(pending),
            'pendingVisibleCount': sum(1 for row in pending if row['rowId'] in visible_ids),
            'pendingHiddenCount': sum(1 for row in pending if row['rowId'] not in visible_ids),
            'pinnedBySelectorCount': sum(1 for row in pending if row['rowId'] not in matched_ids),
        },
    }


def contract():
    """The cross-language pin for this layer, for `contracts/sensitive/`."""
    return {'schemaVersion': 1, 'reviewVersion': REVIEW_VERSION,
            'resolutionVersion': RESOLUTION_VERSION,
            'risks': list(RISKS), 'pendingRisks': list(PENDING_RISKS),
            'axes': list(FILTER_AXES), 'selectorKeys': list(SELECTOR_KEYS),
            'maxRows': MAX_ROWS, 'maxSelectorValues': MAX_SELECTOR_VALUES,
            'codes': list(ReviewError.CODES)}

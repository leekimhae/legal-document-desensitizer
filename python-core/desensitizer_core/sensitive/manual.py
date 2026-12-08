"""Rules the lawyer writes by hand, over words this engine never noticed
(`sensitive-manual-v1`).

T05.1-T05.6 find what the rules can find, and T06.1-T06.5 let the lawyer review
it.  All of it is *recognition*: the engine decides what an occurrence is, and
the lawyer answers yes, no or something else.  A real file has things no rule
here will ever name - a nickname, a company's short form, a phrase that matters
only because of this case.  This layer is how the lawyer selects those words
themselves, and four choices shape it.

**The paragraphs are the text, read in one pass.**  A selection's coordinates
index the material's own text, and the screen that shows a selection has to show
*where* it is: which paragraph, and where inside that paragraph.  Both of those
are derivable in one running pass - the text split on newlines, so the join puts
it back exactly - and the result is stated as a property of the document rather
than left to the panel to re-derive by searching for the selected words.  A
cross-paragraph selection is therefore not a special case with its own code
path: it is a hit whose segments are more than one, and the segments rejoin to
the value through the newlines that sit between them.  Empty paragraphs are
paragraphs; a selection may not *begin or end* on a newline, because a boundary
that is not on a character has no paragraph to be shown at.

**The scope is three words, and they are three different enumerations.**  "Just
this one" is the range itself.  "Here and after" is every occurrence of the same
words in the same material that begins at or after the selection - which is a
statement about an anchor, so it can only ever reach forward.  "Every material"
is every occurrence in every material of the case.  The lawyer is shown the hits
one by one, with material id and offsets, and the counts for each material beside
the total: an act whose reach is estimated is an act whose reach nobody read.
The counts are the enumeration's own lengths rather than a tally kept beside it.

**A rule is appended, and revoking one withdraws only that one.**  Each rule is a
record; a revoke is a *new* record saying the rule no longer stands, so the trail
can still answer who withdrew it and when.  The draft is then **recomputed from
the original text and the rules still in force** - never edited in place - which
is what makes the rule the lawyer asked for true by construction: revoking an
earlier rule cannot resurrect what a later rule has since redacted, because
nothing was ever un-redacted.  That is also why two rules may not cover the same
words: an overlap would leave the draft depending on which rule a reader spliced
first, and no revocation order could be shown to be right.

**Overlapping a value the engine already found is how a leak happens.**  Select
half of a resident ID and the other half stays legible - the redaction looks
applied and the value is still there in fragments.  So a hit may intersect an
existing occurrence only if it *contains* the whole of it; a partial overlap is
refused by name and the lawyer is asked to select the complete entity, and a hit
that swallows an occurrence whole is reported as subsumed rather than counted as
one more thing covered.  The same rule applies between manual rules and to a
selection that overlaps itself, which is why a self-overlapping phrase is a
refusal and not a choice between two hits.

Nothing here reads a file, a clock or a log.  The actor and the timestamp are
injected by the caller, as in the two layers above, because a trail whose entries
carry a time this module invented would be reproducible in name only.  Nothing
here decides what is published either: this layer produces a draft, and whether
the case may be published is T06.3's question.
"""
import sys
sys.dont_write_bytecode = True

import hashlib
import json
import re

from . import categories
from . import decisions
from . import review
from .unicode_text import is_scalar_text
from ..ocr_quality import MAX_PAGES
from .resolution import RESOLUTION_VERSION

MANUAL_VERSION = 'sensitive-manual-v1'

# Three scopes, and the label each carries on screen.  A scope is not a
# preference: it decides which occurrences are enumerated, and the three
# enumerations differ in ways the lawyer can see.
SCOPES = ('this-occurrence', 'from-here-on', 'every-material', 'every-unmarked')
SCOPE_THIS = 'this-occurrence'
SCOPE_AFTER = 'from-here-on'
SCOPE_ALL = 'every-material'
SCOPE_UNMARKED = 'every-unmarked'
SCOPE_LABELS = {SCOPE_THIS: '仅本处', SCOPE_AFTER: '当前位置及后文', SCOPE_ALL: '全部材料',
                SCOPE_UNMARKED: '全案未识别处'}

# Two kinds of record.  A rule is added; a revoke is a separate record saying an
# added rule no longer stands - so the trail grows, and the audit question "who
# withdrew this, and when" has an answer.
ADD_KIND = 'add'
REVOKE_KIND = 'revoke'
KEEP_KIND = 'keep'
RESTORE_KIND = 'restore'
RECORD_KINDS = (ADD_KIND, REVOKE_KIND, KEEP_KIND, RESTORE_KIND)

# The whole rule request, and nothing beyond it.  The selection's *text* is not
# here: it is whatever those coordinates hold, and the engine reads it from the
# material so a caller cannot describe a selection as words it is not.
REQUEST_KEYS = ('documentId', 'start', 'end', 'categoryId', 'scope', 'token')

SELECTION_KEYS = ('documentId', 'start', 'end', 'text', 'length', 'paragraphCount', 'pages')
TOKEN_KEYS = ('categoryId', 'suggested', 'suggestedFrom', 'effective', 'source')
PARAGRAPH_KEYS = ('index', 'textStart', 'length')
PAGE_KEYS = ('page', 'start', 'end')
SEGMENT_KEYS = ('paragraphIndex', 'start', 'end')
HIT_KEYS = ('documentId', 'start', 'end', 'text', 'pages', 'firstParagraph', 'lastParagraph',
            'segments')
SUBSUMED_KEYS = ('documentId', 'rowId', 'start', 'end')
MATERIAL_KEYS = ('documentId', 'text', 'paragraphs', 'pages', 'hits')
BY_MATERIAL_KEYS = ('documentId', 'hitCount', 'redactedCharacterCount')
PLAN_KEYS = ('manualVersion', 'reviewVersion', 'resolutionVersion', 'scope', 'scopeLabel',
             'selection', 'token', 'materials', 'byMaterial', 'hitCount',
             'affectedMaterialCount', 'crossMaterialHitCount', 'subsumed', 'planDigest', 'stats')
PLAN_STATS_KEYS = ('caseMaterialCount', 'affectedMaterialCount', 'paragraphCount', 'hitCount',
                   'crossMaterial', 'crossMaterialHitCount', 'subsumedRowCount',
                   'selectionLength', 'redactedCharacterCount')

# The draft: what the rules in force produce, as the pieces it is made of.
# `pieces` is not decoration - a draft that is only a string cannot be asked
# whether the words between the hits are still the words it started with.
PIECE_KEYS = ('kind', 'ruleId', 'text')
DRAFT_DOCUMENT_KEYS = ('documentId', 'text', 'length', 'pieces', 'replacedHitCount',
                       'redactedCharacterCount', 'plainCharacterCount', 'tokenCharacterCount')
DRAFT_RULE_KEYS = ('ruleId', 'seq', 'inForce', 'documentId', 'start', 'end', 'categoryId',
                   'scope', 'token', 'hitCount', 'valueDigest', 'revokedBy')
DRAFT_HIT_KEYS = ('ruleId', 'documentId', 'start', 'end', 'text')
DRAFT_KEYS = ('manualVersion', 'reviewVersion', 'resolutionVersion', 'documents', 'rules',
              'hits', 'keptHits', 'byMaterial', 'stats')
DRAFT_STATS_KEYS = ('ruleCount', 'inForceCount', 'revokedCount', 'hitCount', 'replacedHitCount',
                    'replacedRuleCount', 'tokenCount', 'redactedCharacterCount',
                    'plainCharacterCount', 'draftLength', 'sourceLength', 'unplacedRowCount',
                    'affectedMaterialCount')

# The whole record, and nothing beyond it.  No field here can hold the selected
# words: the value is named by a salted digest, exactly as a decision names it.
# The token *is* carried, and deliberately so - it is the published replacement,
# not the secret, and a trail that could not say what a rule produced could not
# be used to reproduce the draft.
RECORD_KEYS = ('seq', 'ruleId', 'kind', 'documentId', 'start', 'end', 'categoryId', 'scope',
               'token', 'actor', 'at', 'valueDigest', 'hitCount', 'hitDigest', 'revokes',
               'previousDigest', 'digest')
JOURNAL_KEYS = ('manualVersion', 'reviewVersion', 'resolutionVersion', 'saltFingerprint', 'records')

MAX_RULES = 2000
MAX_HITS_PER_RULE = 2000
# A selection is a word, a phrase, a sentence - not a document.  The bound keeps
# one rule's enumeration finite and is stated rather than discovered.
MAX_SELECTION_LENGTH = 200
MAX_REVIEW_ROWS = 100_000
MAX_DOCUMENTS = decisions.MAX_DOCUMENTS
MAX_ACTOR = decisions.MAX_ACTOR
MAX_SALT = decisions.MAX_SALT

_DIGEST = re.compile(r'^[a-f0-9]{64}$')
_ACTOR = re.compile(r'^[^\x00-\x1f\x7f\u2028\u2029]{1,64}$')
_AT = re.compile(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$')
# Repeated rather than imported: this layer must not become a reason for the
# decision layer's file to move, and the two spellings are held together by the
# contract pin the acceptance compares key by key.
_TOKEN = re.compile(r'^【[^【】\n\u2028\u2029]{1,20}\d{1,6}】$')
_RULE_ID = re.compile(r'^rule-\d{6}$')


class ManualError(Exception):
    """A rule that cannot be planned or applied, or a trail that cannot be read.

    Every code names a different thing a caller could have got wrong.  The two
    that matter most are adjacent and must not be one: `HIT_NOT_REPLACED` says the
    draft still shows words the hits claim are gone, and `PLAIN_TEXT_CHANGED` says
    the words *around* the hits moved - the first is a redaction that did not
    happen, the second is one that took a licence.
    """

    CODES = ('SENSITIVE_MANUAL_INPUT_INVALID',
             'SENSITIVE_MANUAL_SCOPE_INVALID',
             'SENSITIVE_MANUAL_CATEGORY_INVALID',
             'SENSITIVE_MANUAL_DOCUMENT_UNKNOWN',
             'SENSITIVE_MANUAL_SELECTION_INVALID',
             'SENSITIVE_MANUAL_TOKEN_INVALID',
             'SENSITIVE_MANUAL_TOKEN_TAKEN',
             'SENSITIVE_MANUAL_ENTITY_PARTIAL',
             'SENSITIVE_MANUAL_RULE_OVERLAP',
             'SENSITIVE_MANUAL_HITS_OVERLAP',
             'SENSITIVE_MANUAL_RULE_UNKNOWN',
             'SENSITIVE_MANUAL_RULE_STALE',
             'SENSITIVE_MANUAL_REVOKE_STALE',
             'SENSITIVE_MANUAL_HIT_NOT_REPLACED',
             'SENSITIVE_MANUAL_PLAIN_TEXT_CHANGED',
             'SENSITIVE_MANUAL_JOURNAL_TAMPERED')

    # Two of those guard this layer's own work rather than answering an input.
    # `HIT_NOT_REPLACED` says "these hits redacted words that are still in the
    # draft"; `PLAIN_TEXT_CHANGED` says the same about the words between them.  A
    # well-formed case cannot reach either, so they are declared here rather than
    # faked into reachability with a contrived fixture, and the acceptance has to
    # demonstrate each with a mutation - a splicer that skips a hit, and one that
    # edits the text around it.  `every-input-refusal-is-producible` is stated
    # over the complement of this tuple.
    GUARD_CODES = ('SENSITIVE_MANUAL_HIT_NOT_REPLACED',
                   'SENSITIVE_MANUAL_PLAIN_TEXT_CHANGED')

    def __init__(self, code='SENSITIVE_MANUAL_INPUT_INVALID'):
        self.code = code if code in self.CODES else 'SENSITIVE_MANUAL_INPUT_INVALID'


def _canonical(value):
    """One spelling per value, in both languages - the same rules as the trail's."""
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False)


def _sha256(payload):
    return hashlib.sha256(payload).hexdigest()


def salt_fingerprint(salt):
    """What the journal may keep about the salt: a fingerprint, never the salt."""
    return decisions.salt_fingerprint(salt)


def value_digest(salt, category_id, text):
    """A name for the selected words that lets the trail bind them without holding them."""
    return decisions.value_digest(salt, category_id, text)


# ---------------------------------------------------------------------------
# The paragraphs, and where a selection sits in them
# ---------------------------------------------------------------------------
def paragraphs_of(text):
    """Every paragraph as `(textStart, length)`, in one running pass.

    The text split on newlines, empty paragraphs included, so `'\\n'.join` puts it
    back exactly.  A selection that crossed a blank line therefore has a segment
    on each side of the blank paragraph rather than one segment spanning two lines
    with a hole in it.
    """
    spans, start = [], 0
    for index, char in enumerate(text):
        if char == '\n':
            spans.append((start, index - start))
            start = index + 1
    spans.append((start, len(text) - start))
    return spans


def _segments_of(spans, start, end):
    """The pieces of `[start, end)` that lie inside a paragraph, in order.

    Each piece is a range in the *material's* text, so a reader can slice the
    paragraph's own words out of the document it is looking at rather than
    searching for them - and searching is exactly what would put a repeated
    line's selection on the wrong copy.
    """
    pieces = []
    for index, (text_start, length) in enumerate(spans):
        low, high = max(start, text_start), min(end, text_start + length)
        if low < high:
            pieces.append({'paragraphIndex': index, 'start': low, 'end': high})
    return pieces


def _pages_of(pages, start, end):
    """Which declared pages a range touches - derived, never taken on trust."""
    if pages is None:
        return []
    return [page['page'] for page in pages if page['start'] < end and start < page['end']]


# ---------------------------------------------------------------------------
# Inputs
# ---------------------------------------------------------------------------
def _request_of(raw):
    """Normalise a request, refusing anything that would answer a different
    question than the one asked."""
    if type(raw) is not dict or frozenset(raw) != frozenset(REQUEST_KEYS):
        raise ManualError()
    document_id, start, end = raw['documentId'], raw['start'], raw['end']
    category_id, scope, token = raw['categoryId'], raw['scope'], raw['token']
    if type(document_id) is not str or not document_id or len(document_id) > 64:
        raise ManualError()
    if type(start) is not int or isinstance(start, bool) or type(end) is not int or isinstance(end, bool):
        raise ManualError()
    if type(scope) is not str or scope not in SCOPES:
        raise ManualError('SENSITIVE_MANUAL_SCOPE_INVALID')
    if type(category_id) is not str or category_id not in categories.IMPLEMENTED_IDS:
        # A category with no rule is refused rather than accepted: accepting it
        # would mint a token for a kind of thing this engine never examines.
        raise ManualError('SENSITIVE_MANUAL_CATEGORY_INVALID')
    if token is not None and (type(token) is not str or not _TOKEN.match(token)):
        raise ManualError('SENSITIVE_MANUAL_TOKEN_INVALID')
    return {'documentId': document_id, 'start': start, 'end': end,
            'categoryId': category_id, 'scope': scope, 'token': token}


def _documents(raw):
    """The materials, checked to the depth this layer binds to.

    A material may declare page spans.  When it does they must be a *partition* of
    its text - starting at zero, each beginning where the one before ended, the
    last ending at the end - because a page map with a hole in it would let a hit
    be reported as being on no page at all, and one with an overlap would let a
    hit be reported twice.
    """
    if type(raw) not in (list, tuple) or not raw or len(raw) > MAX_DOCUMENTS:
        raise ManualError()
    seen, prepared = set(), []
    for entry in raw:
        if type(entry) is not dict or frozenset(entry) - {'pages'} != frozenset(('documentId', 'text')):
            raise ManualError()
        document_id, text = entry['documentId'], entry['text']
        if (type(document_id) is not str or not document_id or document_id in seen
                or len(document_id) > 64 or type(text) is not str or not text
                # The renderer converts selections to original code points.
                # Refuse non-scalar strings before hashing or slicing them.
                or not is_scalar_text(text)):
            raise ManualError()
        seen.add(document_id)
        prepared.append({'documentId': document_id, 'text': text,
                         'pages': _page_map(entry.get('pages'), text)})
    return prepared


def _page_map(raw, text):
    if raw is None:
        return None
    if type(raw) not in (list, tuple) or not raw or len(raw) > MAX_PAGES:
        raise ManualError()
    pages, cursor = [], 0
    for index, entry in enumerate(raw):
        if type(entry) is not dict or frozenset(entry) != frozenset(PAGE_KEYS):
            raise ManualError()
        number, start, end = entry['page'], entry['start'], entry['end']
        if (type(number) is not int or isinstance(number, bool) or number != index + 1
                or type(start) is not int or isinstance(start, bool)
                or type(end) is not int or isinstance(end, bool)
                or start != cursor or end <= start or end > len(text)):
            raise ManualError()
        pages.append({'page': number, 'start': start, 'end': end})
        cursor = end
    if cursor != len(text):
        raise ManualError()
    return pages


def _listing(raw):
    """The findings list, checked to the depth this layer binds to.

    Read through the T06.1 projection's own field set rather than re-derived: the
    occurrences the engine already found are the ones a manual selection must not
    split, and the token a value already carries is the one a selection of those
    same words should be offered.
    """
    if type(raw) is not dict or raw.get('reviewVersion') != review.REVIEW_VERSION:
        raise ManualError()
    rows, stats = raw.get('rows'), raw.get('stats')
    if type(rows) is not list or len(rows) > MAX_REVIEW_ROWS:
        raise ManualError()
    if type(stats) is not dict or stats.get('rowCount') != len(rows):
        raise ManualError()
    prepared, seen = [], set()
    for row in rows:
        if (type(row) is not dict or type(row.get('rowId')) is not str
                or type(row.get('documentId')) is not str or not row['documentId']
                or type(row.get('text')) is not str or not row['text']
                or type(row.get('categoryId')) is not str or not row['categoryId']
                or type(row.get('start')) is not int or isinstance(row['start'], bool)
                or type(row.get('end')) is not int or isinstance(row['end'], bool)
                or not 0 <= row['start'] < row['end'] or row['rowId'] in seen):
            raise ManualError()
        # An entity and a token come as a pair, exactly as the list layer
        # requires: a half-filled pair is a row a rule could not be checked against.
        if (row.get('entityId') is None) != (row.get('suggestedToken') is None):
            raise ManualError()
        if row.get('reviewToken') is not None and (not isinstance(row['reviewToken'], str)
                                                   or not _TOKEN.fullmatch(row['reviewToken'])):
            raise ManualError()
        seen.add(row['rowId'])
        prepared.append({'rowId': row['rowId'], 'documentId': row['documentId'],
                         'categoryId': row['categoryId'], 'start': row['start'],
                         'end': row['end'], 'text': row['text'],
                         'entityId': row.get('entityId'),
                         'suggestedToken': row.get('suggestedToken'), 'reviewToken': row.get('reviewToken')})
    return prepared


# ---------------------------------------------------------------------------
# The enumeration: three scopes, three sets of occurrences
# ---------------------------------------------------------------------------
def _occurrences(text, needle):
    """Every start at which `needle` occurs, left to right, one pass.

    Advancing by one rather than by the needle's length is the honest reading of
    "every occurrence": skipping to the end of a match would hide a second match
    beginning inside the first, and that second match is exactly the case the
    overlap refusal below exists to name.
    """
    found, at = [], text.find(needle)
    while at != -1:
        found.append(at)
        at = text.find(needle, at + 1)
    return found


_HAN = r'[\u3400-\u4dbf\u4e00-\u9fff\U00020000-\U0002fa1f]'
_WRAPPED_NAME = re.compile(_HAN + '(?:(?:\r?\n)?' + _HAN + '){1,3}')


def _unmarked_hits(documents, request, needle, rows, prior_hits):
    # Only a short name explicitly selected by the lawyer can span a layout break.
    # Whitespace, blank lines, and all other categories keep their literal meaning.
    pattern = None
    if request['categoryId'] == 'name' and _WRAPPED_NAME.fullmatch(needle):
        name = re.sub(r'\r?\n', '', needle)
        pattern = re.compile('(?=(' + r'(?:\r?\n)?'.join(name) + '))')
    hits = []
    for doc in documents:
        text, doc_id = doc['text'], doc['documentId']
        ranges = (m.span(1) for m in pattern.finditer(text)) if pattern else (
            (i, i + len(needle)) for i in _occurrences(text, needle))
        existing = sorted((span for span in (*rows, *prior_hits) if span['documentId'] == doc_id),
                          key=lambda span: span['start'])
        index, covered_until = 0, 0
        for start, end in ranges:
            while index < len(existing) and existing[index]['start'] <= start:
                covered_until = max(covered_until, existing[index]['end'])
                index += 1
            if end <= covered_until:
                continue
            if start < covered_until or (index < len(existing) and existing[index]['start'] < end):
                raise ManualError('SENSITIVE_MANUAL_ENTITY_PARTIAL')
            hits.append({'ruleId': None, 'documentId': doc_id, 'start': start,
                         'end': end, 'text': text[start:end]})
            if len(hits) > MAX_HITS_PER_RULE:
                raise ManualError()
    if not any(hit['documentId'] == request['documentId'] and hit['start'] == request['start']
               and hit['end'] == request['end'] for hit in hits):
        if any(_overlaps(request, hit) for hit in prior_hits):
            raise ManualError('SENSITIVE_MANUAL_RULE_OVERLAP')
        raise ManualError('SENSITIVE_MANUAL_SELECTION_INVALID')
    return hits


def _enumerate(documents, request, rows, prior_hits=()):
    """The occurrences a request names, in document order then by offset.

    `from-here-on` is a statement about an anchor, so it can only reach forward:
    the occurrences it names begin at or after the selection.  Naming earlier ones
    as well would make the scope a synonym for "every material", and the lawyer
    would be shown a reach they did not ask for.
    """
    anchor = next(document for document in documents if document['documentId'] == request['documentId'])
    needle = anchor['text'][request['start']:request['end']]
    if request['scope'] == SCOPE_UNMARKED:
        hits = _unmarked_hits(documents, request, needle, rows, prior_hits)
    elif request['scope'] == SCOPE_THIS:
        targets = [(anchor, request['start'])]
    elif request['scope'] == SCOPE_AFTER:
        targets = [(anchor, at) for at in _occurrences(anchor['text'], needle)
                   if at >= request['start']]
    else:
        targets = [(document, at) for document in documents
                   for at in _occurrences(document['text'], needle)]
    if request['scope'] != SCOPE_UNMARKED:
        hits = [{'ruleId': None, 'documentId': document['documentId'], 'start': at,
                 'end': at + len(needle), 'text': needle} for document, at in targets]
    hits.sort(key=lambda hit: (hit['documentId'], hit['start'], hit['end']))
    # Two hits of one rule that overlap cannot both be applied: the draft would
    # depend on which was spliced first, and a rule with two readings is not a
    # rule.  A needle that can occur inside itself reaches this - "aa" in "aaa" -
    # and refusing is the only answer that does not invent an order.
    for first, second in zip(hits, hits[1:]):
        if _overlaps(first, second):
            raise ManualError('SENSITIVE_MANUAL_HITS_OVERLAP')
    return hits


def _hit_digest(hits):
    """A name for the set of occurrences a rule reached.

    Over the material and the two offsets of every hit, and nothing else: the
    words are the material's, so binding them here would put the value in the
    trail through the back door.
    """
    payload = [{'documentId': hit['documentId'], 'start': hit['start'], 'end': hit['end']}
               for hit in hits]
    return _sha256(_canonical(payload).encode('utf-8'))


def _overlaps(left, right):
    return (left['documentId'] == right['documentId']
            and left['start'] < right['end'] and right['start'] < left['end'])


# ---------------------------------------------------------------------------
# The journal
# ---------------------------------------------------------------------------
def _record_digest(record):
    """The digest covers every other field, including the link to the previous record."""
    unsigned = {key: record[key] for key in RECORD_KEYS if key != 'digest'}
    return _sha256(_canonical(unsigned).encode('utf-8'))


def _rule_id(seq):
    """A rule's name is a function of its place in the trail, so renaming one is a
    rewrite like any other rather than an edit of a free-form label."""
    return 'rule-%06d' % seq


def _record_of(raw, expected_seq, previous, code):
    """One record, structurally.  `code` is the caller's notion of wrong: at write
    time a malformed record is a refused input, at read time it is a trail that
    cannot be trusted, and collapsing the two would let the reader blame the
    caller."""
    if type(raw) is not dict or frozenset(raw) != frozenset(RECORD_KEYS):
        raise ManualError(code)
    if raw.get('seq') != expected_seq:
        raise ManualError(code)
    kind = raw.get('kind')
    if kind not in RECORD_KINDS:
        raise ManualError(code)
    # A rule's name is a function of the sequence number that created it, so an
    # add record's own `ruleId` is fixed by its place - while a revoke carries the
    # name of the rule it withdraws, and the two spellings of that rule (its id and
    # its sequence number) have to agree or the record names nothing.
    if (type(raw.get('ruleId')) is not str or not _RULE_ID.match(raw['ruleId'])
            or (kind == ADD_KIND and raw['ruleId'] != _rule_id(expected_seq))
            or (kind != ADD_KIND and raw['ruleId'] != _rule_id(raw.get('revokes')
                                                                 if type(raw.get('revokes')) is int
                                                                 and not isinstance(raw.get('revokes'), bool)
                                                                 else 0))):
        raise ManualError(code)
    if type(raw.get('actor')) is not str or not _ACTOR.match(raw['actor']):
        raise ManualError(code)
    if type(raw.get('at')) is not str or not _AT.match(raw['at']):
        raise ManualError(code)
    if type(raw.get('valueDigest')) is not str or not _DIGEST.match(raw['valueDigest']):
        raise ManualError(code)
    token, revokes = raw.get('token'), raw.get('revokes')
    if kind == ADD_KIND:
        # Payload and kind correspond in both directions: an `add` naming no
        # selection is a rule with no content, and one carrying a `revokes` is two
        # records in one.
        if (type(raw.get('documentId')) is not str or not raw['documentId']
                or type(raw.get('start')) is not int or isinstance(raw['start'], bool)
                or type(raw.get('end')) is not int or isinstance(raw['end'], bool)
                or not 0 <= raw['start'] < raw['end']
                or type(raw.get('categoryId')) is not str
                or raw['categoryId'] not in categories.IMPLEMENTED_IDS
                or type(raw.get('scope')) is not str or raw['scope'] not in SCOPES
                or type(token) is not str or not _TOKEN.match(token)
                or revokes is not None
                or type(raw.get('hitCount')) is not int or isinstance(raw['hitCount'], bool)
                or not 1 <= raw['hitCount'] <= MAX_HITS_PER_RULE
                or type(raw.get('hitDigest')) is not str or not _DIGEST.match(raw['hitDigest'])):
            raise ManualError(code)
    elif (raw.get('documentId') is not None or raw.get('start') is not None
            or raw.get('end') is not None or raw.get('categoryId') is not None
            or raw.get('scope') is not None or token is not None
            or raw.get('hitCount') is not None or raw.get('hitDigest') is not None
            or type(revokes) is not int or isinstance(revokes, bool)
            or revokes < 1 or revokes >= expected_seq):
        # A revoke withdraws a rule and reaches back no further than itself.
        raise ManualError(code)
    if raw.get('previousDigest') != previous:
        raise ManualError(code)
    if type(raw.get('digest')) is not str or raw['digest'] != _record_digest(raw):
        raise ManualError(code)
    return raw


def _journal_of(raw):
    """Structure and chain, with nothing in hand but the journal itself.

    Kept apart from the case bindings below on purpose: this is the part any
    reader of the trail can run - no documents, no salt, no rows - and it is what
    makes "the history has not been rewritten" a claim about the bytes rather than
    about who was allowed to open the directory.  Sequence numbers must be 1..n
    with no gap, so deleting the middle of a trail is a refusal rather than a
    shorter but still valid-looking history.
    """
    if type(raw) is not dict or frozenset(raw) != frozenset(JOURNAL_KEYS):
        raise ManualError('SENSITIVE_MANUAL_JOURNAL_TAMPERED')
    if raw.get('manualVersion') != MANUAL_VERSION:
        raise ManualError('SENSITIVE_MANUAL_JOURNAL_TAMPERED')
    if raw.get('reviewVersion') != review.REVIEW_VERSION:
        raise ManualError('SENSITIVE_MANUAL_JOURNAL_TAMPERED')
    if type(raw.get('resolutionVersion')) is not str or not raw['resolutionVersion']:
        raise ManualError('SENSITIVE_MANUAL_JOURNAL_TAMPERED')
    if type(raw.get('saltFingerprint')) is not str or not _DIGEST.match(raw['saltFingerprint']):
        raise ManualError('SENSITIVE_MANUAL_JOURNAL_TAMPERED')
    records = raw.get('records')
    if type(records) is not list or len(records) > MAX_RULES:
        raise ManualError('SENSITIVE_MANUAL_JOURNAL_TAMPERED')
    previous = None
    for index, record in enumerate(records):
        _record_of(record, index + 1, previous, 'SENSITIVE_MANUAL_JOURNAL_TAMPERED')
        previous = record['digest']
    return raw


def _journal_with(current, record):
    return {'manualVersion': MANUAL_VERSION, 'reviewVersion': current['reviewVersion'],
            'resolutionVersion': current['resolutionVersion'],
            'saltFingerprint': current['saltFingerprint'],
            'records': list(current['records']) + [record]}


def new_journal(review_version, salt):
    """The trail before the first rule: sealed with the case's salt, empty."""
    if type(review_version) is not str or not review_version:
        raise ManualError()
    return {'manualVersion': MANUAL_VERSION, 'reviewVersion': review_version,
            'resolutionVersion': RESOLUTION_VERSION,
            'saltFingerprint': salt_fingerprint(salt), 'records': []}


def _fold(records, code):
    """Which rules are in force, in one pass.

    A revoke *withdraws the standing record* rather than rewriting it, and it may
    only withdraw the record that is standing: a trail that revoked something
    already withdrawn would be a history whose state depends on which revoke a
    reader happened to apply.  Nothing older comes back into force, because every
    rule is its own record - so a revocation cannot resurrect an earlier reading
    of the same words, which is why `add` is not an edit.
    """
    standing, last_change = {}, {}
    for record in records:
        rule_id = record['ruleId']
        if record['kind'] == ADD_KIND:
            standing[rule_id] = record
            continue
        added = standing.get(rule_id)
        previous = last_change.get(rule_id)
        kept = previous is not None and previous['kind'] == KEEP_KIND
        kind = record['kind']
        if (added is None or added['seq'] != record['revokes']
                or added['valueDigest'] != record['valueDigest']
                or (kind == KEEP_KIND and kept) or (kind == RESTORE_KIND and not kept)):
            raise ManualError(code)
        if kind == REVOKE_KIND:
            del standing[rule_id]
        last_change[rule_id] = record
    return standing, last_change


def replay(journal, documents, listing, salt):
    """The trail as a state a reader can act on, with every rule re-derived.

    Three refusals live here and nowhere else.  Every added rule must name a
    material this case has; the words at its coordinates must digest to the value
    digest it recorded - without which a rule could be lifted onto other words and
    still verify, which is exactly the move an audit trail exists to make visible;
    and the occurrences it reaches must still be the ones it was previewed
    against, because a rule whose reach has moved is a rule nobody read.

    The draft is a function of the rules in force, never of the order they were
    revoked in: revoking one rule leaves every other exactly as it was.
    """
    current = _journal_of(journal)
    prepared = _documents(documents)
    rows = _listing(listing)
    decisions._salt_of(salt)
    if salt_fingerprint(salt) != current['saltFingerprint']:
        raise ManualError()
    texts = {document['documentId']: document['text'] for document in prepared}
    standing, last_change = _fold(current['records'], 'SENSITIVE_MANUAL_JOURNAL_TAMPERED')

    rules, hits, kept_hits = [], [], []
    # Each supplement enumerates against the decisions in force at the time of
    # its addition. Revoking an earlier rule must never enlarge a later rule.
    prior_rules = {}
    for record in current['records']:
        if record['kind'] != ADD_KIND:
            if record['kind'] == REVOKE_KIND:
                prior_rules.pop(record['ruleId'])
            continue
        rule_id, document_id = record['ruleId'], record['documentId']
        change = last_change.get(rule_id)
        kept = change is not None and change['kind'] == KEEP_KIND
        live = rule_id in standing and not kept
        text = texts.get(document_id)
        if text is None:
            raise ManualError('SENSITIVE_MANUAL_RULE_UNKNOWN')
        request = {'documentId': document_id, 'start': record['start'], 'end': record['end'],
                   'categoryId': record['categoryId'], 'scope': record['scope'],
                   'token': record['token']}
        if _selection_defect(text, request):
            raise ManualError('SENSITIVE_MANUAL_RULE_STALE')
        if value_digest(salt, record['categoryId'],
                        text[record['start']:record['end']]) != record['valueDigest']:
            raise ManualError('SENSITIVE_MANUAL_RULE_STALE')
        prior_hits = [hit for ranges in prior_rules.values() for hit in ranges] if request['scope'] == SCOPE_UNMARKED else ()
        found = _enumerate(prepared, request, rows, prior_hits)
        # A rule always reaches at least its own selection, so an enumeration that
        # came back empty is a rule whose words are no longer there.
        if not found or len(found) != record['hitCount']:
            raise ManualError('SENSITIVE_MANUAL_RULE_STALE')
        if _hit_digest(found) != record['hitDigest']:
            # Older writers serialized the same hits in import order. Both
            # orders bind every coordinate, including the complete hit count.
            document_order = {doc['documentId']: i for i, doc in enumerate(prepared)}
            old_order = sorted(found, key=lambda h: (document_order[h['documentId']], h['start']))
            if _hit_digest(old_order) != record['hitDigest']:
                raise ManualError('SENSITIVE_MANUAL_RULE_STALE')
        for hit in found:
            hit['ruleId'] = rule_id
        prior_rules[rule_id] = found
        if live:
            hits.extend(found)
        elif kept:
            kept_hits.extend(found)
        rules.append({'ruleId': rule_id, 'seq': record['seq'], 'inForce': live,
                      'documentId': document_id, 'start': record['start'],
                      'end': record['end'], 'categoryId': record['categoryId'],
                      'scope': record['scope'], 'token': record['token'],
                      'hitCount': len(found), 'valueDigest': record['valueDigest'],
                      'revokedBy': None if live else change['seq']})
    # Two rules may not cover the same words, whether the same range or a partial
    # overlap.  The draft would otherwise depend on which rule a reader spliced
    # first, and no revocation order could be shown to be right.
    hits.sort(key=lambda hit: (hit['documentId'], hit['start'], hit['end'], hit['ruleId']))
    reserved = sorted(hits + kept_hits, key=lambda hit: (hit['documentId'], hit['start']))
    for first, second in zip(reserved, reserved[1:]):
        if _overlaps(first, second):
            raise ManualError('SENSITIVE_MANUAL_HITS_OVERLAP' if first['ruleId'] == second['ruleId']
                              else 'SENSITIVE_MANUAL_RULE_OVERLAP')

    by_material = {}
    for hit in hits:
        entry = by_material.setdefault(hit['documentId'],
                                       {'documentId': hit['documentId'], 'hitCount': 0,
                                        'redactedCharacterCount': 0})
        entry['hitCount'] += 1
        entry['redactedCharacterCount'] += hit['end'] - hit['start']
    return {
        'manualVersion': MANUAL_VERSION,
        'reviewVersion': current['reviewVersion'],
        'resolutionVersion': current['resolutionVersion'],
        'saltFingerprint': current['saltFingerprint'],
        'records': current['records'],
        'rules': rules,
        # The in-force hits are kept here rather than re-derived by the caller:
        # whichever function asks "which words do the rules cover" has to get the
        # same answer, and two enumerations would be two answers.
        'hits': [{'ruleId': hit['ruleId'], 'documentId': hit['documentId'], 'start': hit['start'],
                  'end': hit['end'], 'text': hit['text']} for hit in hits],
        'keptHits': kept_hits,
        'byMaterial': [by_material[key] for key in sorted(by_material)],
        'stats': {
            'ruleCount': len(rules), 'inForceCount': sum(rule['inForce'] for rule in rules),
            'revokedCount': sum(not rule['inForce'] for rule in rules), 'hitCount': len(hits),
            'affectedMaterialCount': len(by_material),
            'redactedCharacterCount': sum(hit['end'] - hit['start'] for hit in hits),
        },
    }


# ---------------------------------------------------------------------------
# The token
# ---------------------------------------------------------------------------
def _same_value(row, category_id, text):
    if row['categoryId'] != category_id:
        return False
    if category_id == 'name' and _WRAPPED_NAME.fullmatch(row['text']) and _WRAPPED_NAME.fullmatch(text):
        return re.sub(r'\r?\n', '', row['text']) == re.sub(r'\r?\n', '', text)
    return row['text'] == text


def _suggest(rows, rules, category_id, text):
    """What this selection should be called, and where that name came from.

    Two answers, and the first is the interesting one: if these exact words already
    carry a token in this case, the selection is offered *that* token - because the
    same words redacted twice under two names is the disclosure the resolution
    layer spent T05.4 preventing.  Otherwise a token is minted from the category's
    own label and the lowest ordinal nobody has taken.
    """
    for field in ('reviewToken', 'suggestedToken'):
        for row in rows:
            if row[field] is not None and _same_value(row, category_id, text):
                return row[field], 'existing'
    for rule in rules:
        if 'text' in rule and _same_value(rule, category_id, text):
            return rule['token'], 'existing'
    taken = {token for row in rows for token in (row['suggestedToken'], row['reviewToken']) if token}
    taken.update(rule['token'] for rule in rules)
    label = categories.token_label(category_id)
    ordinal = 1
    while '【%s%d】' % (label, ordinal) in taken:
        ordinal += 1
    return '【%s%d】' % (label, ordinal), 'minted'


def _check_token(rows, rules, salt, category_id, text, token):
    """A taken token is only refused when it stands for something else.

    The same words under the same token is the consistency case; different words
    under it is a merge nobody asked for, and this layer does not merge - T06.4
    does, as an explicit act.  The category is part of the value's identity,
    exactly as it is in the decision layer's digest: the same string read as two
    kinds of thing is two values, and one token cannot name both.
    """
    for row in rows:
        if token in (row['suggestedToken'], row['reviewToken']) and not _same_value(row, category_id, text):
            raise ManualError('SENSITIVE_MANUAL_TOKEN_TAKEN')
    wanted = value_digest(salt, category_id, text)
    for rule in rules:
        if rule['token'] == token and rule['valueDigest'] != wanted and (
                'text' not in rule or not _same_value(rule, category_id, text)):
            raise ManualError('SENSITIVE_MANUAL_TOKEN_TAKEN')


# ---------------------------------------------------------------------------
# The selection's own coordinates
# ---------------------------------------------------------------------------
def _selection_defect(text, request):
    """Whether a range cannot be the selection it claims to be.

    Two conditions, and the second is not style.  The range must be non-empty and
    inside the material - and it may not *begin or end* on a newline, because a
    hit's first segment is required to begin where the hit begins, so a boundary
    sitting on a separator has no paragraph to belong to and "where is this
    selection" would be a question with a hole in the answer.  Selecting a line
    break on its own is not selecting words.
    """
    start, end = request['start'], request['end']
    return (start < 0 or start >= end or end > len(text)
            or end - start > MAX_SELECTION_LENGTH
            or text[start] == '\n' or text[end - 1] == '\n')


def _selection(documents, request):
    """The selection's own coordinates, read from the material rather than believed."""
    found = next((document for document in documents
                  if document['documentId'] == request['documentId']), None)
    if found is None:
        raise ManualError('SENSITIVE_MANUAL_DOCUMENT_UNKNOWN')
    if _selection_defect(found['text'], request):
        raise ManualError('SENSITIVE_MANUAL_SELECTION_INVALID')
    spans = paragraphs_of(found['text'])
    segments = _segments_of(spans, request['start'], request['end'])
    return {'documentId': found['documentId'], 'start': request['start'],
            'end': request['end'], 'text': found['text'][request['start']:request['end']],
            'length': request['end'] - request['start'],
            'paragraphCount': len(segments), 'segments': segments,
            'pages': _pages_of(found['pages'], request['start'], request['end'])}


# ---------------------------------------------------------------------------
# The plan
# ---------------------------------------------------------------------------
def plan_manual(documents, listing, journal, request, salt):
    """What a rule would reach, enumerated, with nothing written anywhere.

    The plan takes no actor and no clock, so the preview a lawyer reads and the
    rule they add are computed by the same code from the same inputs, and the only
    thing that can move between them is the case itself.  That is what makes the
    recorded hit digest worth checking.
    """
    request = _request_of(request)
    prepared = _documents(documents)
    rows = _listing(listing)
    selection = _selection(prepared, request)
    view = replay(journal, prepared, listing, salt)
    kept = {hit['ruleId'] for hit in view['keptHits']}
    live = [rule for rule in view['rules'] if rule['inForce'] or rule['ruleId'] in kept]
    reserved_hits = view['hits'] + view['keptHits']
    if request['scope'] == SCOPE_UNMARKED:
        texts = {document['documentId']: document['text'] for document in prepared}
        live = [{**rule, 'text': texts[rule['documentId']][rule['start']:rule['end']]} for rule in live]
    hits = _enumerate(prepared, request, rows, reserved_hits)
    # The leak this layer is written to refuse: a hit covering *part* of an
    # occurrence the engine already found leaves the rest of it legible, and a
    # fragment of a resident ID or a name is still the value.  A hit that contains
    # an occurrence whole is allowed and reported as subsumed, because the answer
    # to "you only took half of it" is "take all of it".
    subsumed, seen_rows = [], set()
    for hit in hits:
        for row in rows:
            if row['documentId'] != hit['documentId']:
                continue
            if row['end'] <= hit['start'] or hit['end'] <= row['start']:
                continue
            if row['start'] < hit['start'] or row['end'] > hit['end']:
                raise ManualError('SENSITIVE_MANUAL_ENTITY_PARTIAL')
            if row['rowId'] not in seen_rows:
                seen_rows.add(row['rowId'])
                subsumed.append({'documentId': row['documentId'], 'rowId': row['rowId'],
                                 'start': row['start'], 'end': row['end']})
    # And the same rule between rules: two manual rules covering one range would
    # make the draft depend on which was spliced first.  The hits already in force
    # are the ones the replay just re-derived, so this compares enumerations
    # rather than re-deriving them a third time.
    for hit in hits:
        for other in reserved_hits:
            if _overlaps(hit, other):
                raise ManualError('SENSITIVE_MANUAL_RULE_OVERLAP')

    suggested, suggested_from = _suggest(rows, live, request['categoryId'], selection['text'])
    token = request['token'] if request['token'] is not None else suggested
    _check_token(rows, live, salt, request['categoryId'], selection['text'], token)

    by_document = {}
    for hit in hits:
        by_document.setdefault(hit['documentId'], []).append(hit)
    materials, by_material = [], []
    for document in prepared:
        found = by_document.get(document['documentId'])
        if not found:
            continue
        spans = paragraphs_of(document['text'])
        rendered = []
        for hit in found:
            segments = _segments_of(spans, hit['start'], hit['end'])
            rendered.append({'documentId': hit['documentId'], 'start': hit['start'],
                             'end': hit['end'], 'text': hit['text'],
                             'pages': _pages_of(document['pages'], hit['start'], hit['end']),
                             'firstParagraph': segments[0]['paragraphIndex'],
                             'lastParagraph': segments[-1]['paragraphIndex'],
                             'segments': segments})
        materials.append({'documentId': document['documentId'], 'text': document['text'],
                          'paragraphs': [{'index': index, 'textStart': start, 'length': length}
                                         for index, (start, length) in enumerate(spans)],
                          'pages': document['pages'], 'hits': rendered})
        by_material.append({'documentId': document['documentId'], 'hitCount': len(rendered),
                            'redactedCharacterCount': sum(hit['end'] - hit['start']
                                                          for hit in rendered)})
    payload = {'manualVersion': MANUAL_VERSION, 'scope': request['scope'],
               'documentId': selection['documentId'], 'start': selection['start'],
               'end': selection['end'], 'categoryId': request['categoryId'], 'token': token,
               'hits': [{'documentId': hit['documentId'], 'start': hit['start'],
                         'end': hit['end']} for hit in hits]}
    redacted = sum(hit['end'] - hit['start'] for hit in hits)
    return {
        'manualVersion': MANUAL_VERSION,
        'reviewVersion': view['reviewVersion'],
        'resolutionVersion': view['resolutionVersion'],
        'scope': request['scope'], 'scopeLabel': SCOPE_LABELS[request['scope']],
        'selection': {'documentId': selection['documentId'], 'start': selection['start'],
                      'end': selection['end'], 'text': selection['text'],
                      'length': selection['length'],
                      'paragraphCount': selection['paragraphCount'],
                      'pages': selection['pages']},
        'token': {'categoryId': request['categoryId'], 'suggested': suggested,
                  'suggestedFrom': suggested_from, 'effective': token,
                  'source': 'lawyer' if request['token'] is not None else suggested_from},
        'materials': materials,
        'byMaterial': by_material,
        'hitCount': len(hits),
        'affectedMaterialCount': len(materials),
        'crossMaterialHitCount': len(hits),
        'subsumed': subsumed,
        'planDigest': _sha256(_canonical(payload).encode('utf-8')),
        'stats': {
            'caseMaterialCount': len(prepared),
            'affectedMaterialCount': len(materials),
            'paragraphCount': sum(len(material['paragraphs']) for material in materials),
            'hitCount': len(hits),
            'crossMaterial': len(materials) > 1,
            'crossMaterialHitCount': len(hits),
            'subsumedRowCount': len(subsumed),
            'selectionLength': selection['length'],
            'redactedCharacterCount': redacted,
        },
    }


# ---------------------------------------------------------------------------
# Adding and withdrawing rules
# ---------------------------------------------------------------------------
def add_rule(journal, documents, listing, request, actor, at, salt):
    """Record one rule, returning a new journal and the plan it was made from.

    Immutability is not decoration: the caller decides when a rule becomes
    durable, and a function that edited the journal in place would make "the file
    on disk still holds the old state" indistinguishable from "the write failed".
    """
    current = _journal_of(journal)
    if salt_fingerprint(salt) != current['saltFingerprint']:
        raise ManualError()
    if type(actor) is not str or not _ACTOR.match(actor) or type(at) is not str or not _AT.match(at):
        raise ManualError()
    plan = plan_manual(documents, listing, journal, request, salt)
    seq = len(current['records']) + 1
    if seq > MAX_RULES:
        raise ManualError()
    hits = [{'documentId': hit['documentId'], 'start': hit['start'], 'end': hit['end']}
            for material in plan['materials'] for hit in material['hits']]
    record = {'seq': seq, 'ruleId': _rule_id(seq), 'kind': ADD_KIND,
              'documentId': plan['selection']['documentId'], 'start': plan['selection']['start'],
              'end': plan['selection']['end'], 'categoryId': plan['token']['categoryId'],
              'scope': plan['scope'], 'token': plan['token']['effective'],
              'actor': actor, 'at': at,
              'valueDigest': value_digest(salt, plan['token']['categoryId'],
                                          plan['selection']['text']),
              'hitCount': plan['hitCount'],
              'hitDigest': _hit_digest(sorted(hits, key=lambda h: (h['documentId'], h['start']))),
              'revokes': None,
              'previousDigest': current['records'][-1]['digest'] if current['records'] else None,
              'digest': None}
    record['digest'] = _record_digest(record)
    _record_of(record, seq, record['previousDigest'], 'SENSITIVE_MANUAL_INPUT_INVALID')
    return {'journal': _journal_with(current, record), 'plan': plan}


def revoke_rule(journal, documents, listing, rule_id, actor, at, salt, mode=REVOKE_KIND):
    """Withdraw one rule, as a new record - never by removing the old one.

    The record names the rule and the digest of the words that rule stood for, so
    a reader can tell a withdrawal from a withdrawal of something else; the rule
    leaves the draft and every other rule is untouched.
    """
    current = _journal_of(journal)
    if salt_fingerprint(salt) != current['saltFingerprint']:
        raise ManualError()
    if type(actor) is not str or not _ACTOR.match(actor) or type(at) is not str or not _AT.match(at):
        raise ManualError()
    if type(rule_id) is not str or not _RULE_ID.match(rule_id) or mode not in (KEEP_KIND, RESTORE_KIND, REVOKE_KIND):
        raise ManualError()
    # The case bindings are checked here too: withdrawing a rule from a case whose
    # text has moved would record a withdrawal of something nobody read.
    replay(journal, documents, listing, salt)
    standing = next((record for record in current['records'] if record['ruleId'] == rule_id), None)
    if standing is None:
        raise ManualError('SENSITIVE_MANUAL_RULE_UNKNOWN')
    active, last_change = _fold(current['records'], 'SENSITIVE_MANUAL_JOURNAL_TAMPERED')
    kept = last_change.get(rule_id, {}).get('kind') == KEEP_KIND
    if rule_id not in active or (mode == KEEP_KIND and kept) or (mode == RESTORE_KIND and not kept):
        # Withdrawing something already withdrawn is a stale click or a doctored
        # trail; either way the draft would change without the record saying what
        # it changed from.
        raise ManualError('SENSITIVE_MANUAL_REVOKE_STALE')
    seq = len(current['records']) + 1
    if seq > MAX_RULES:
        raise ManualError()
    record = {'seq': seq, 'ruleId': rule_id, 'kind': mode,
              'documentId': None, 'start': None, 'end': None, 'categoryId': None,
              'scope': None, 'token': None, 'actor': actor, 'at': at,
              'valueDigest': standing['valueDigest'], 'hitCount': None, 'hitDigest': None,
              'revokes': standing['seq'],
              'previousDigest': current['records'][-1]['digest'] if current['records'] else None,
              'digest': None}
    record['digest'] = _record_digest(record)
    _record_of(record, seq, record['previousDigest'], 'SENSITIVE_MANUAL_INPUT_INVALID')
    return _journal_with(current, record)


# ---------------------------------------------------------------------------
# The draft
# ---------------------------------------------------------------------------
def _plain_of(text, hits):
    """The text with the hits cut out - what the draft's plain pieces must be."""
    cursor, parts = 0, []
    for hit in hits:
        parts.append(text[cursor:hit['start']])
        cursor = hit['end']
    parts.append(text[cursor:])
    return ''.join(parts)


def compose(documents, listing, journal, salt):
    """The draft the rules in force produce, and the pieces it is made of.

    Built from the **original** text and the rules still in force, never by editing
    a previous draft.  That is what makes the rule the lawyer asked for true by
    construction: revoking an earlier rule cannot resurrect what a later one has
    since covered, because nothing was ever un-covered - the earlier rule simply
    is not among the ones that produced this text.

    The guards are this layer's own work measured, not promised.  A hit whose token
    is not in the draft is the manual-rule form of the headline failure (the list
    says these words are gone and the draft still shows them), and a changed
    stretch between two hits is the manual-rule form of taking a licence with what
    was not selected.  Neither can be reached by a well-formed case, so the
    acceptance proves each load-bearing with a mutation.
    """
    view = replay(journal, documents, listing, salt)
    prepared = _documents(documents)
    rows = _listing(listing)
    live = {rule['ruleId']: rule for rule in view['rules'] if rule['inForce']}
    hits = sorted(view['hits'], key=lambda hit: (hit['documentId'], hit['start']))

    documents_out, by_material = [], []
    for document in prepared:
        text = document['text']
        mine = [hit for hit in hits if hit['documentId'] == document['documentId']]
        pieces, cursor, replaced = [], 0, 0
        for hit in mine:
            pieces.append({'kind': 'plain', 'ruleId': None, 'text': text[cursor:hit['start']]})
            pieces.append({'kind': 'token', 'ruleId': hit['ruleId'],
                           'text': live[hit['ruleId']]['token']})
            cursor = hit['end']
            replaced += 1
        pieces.append({'kind': 'plain', 'ruleId': None, 'text': text[cursor:]})
        draft = ''.join(piece['text'] for piece in pieces)
        plain = ''.join(piece['text'] for piece in pieces if piece['kind'] == 'plain')
        # The two guards, measured on the pieces rather than asserted here.
        if plain != _plain_of(text, mine):
            raise ManualError('SENSITIVE_MANUAL_PLAIN_TEXT_CHANGED')
        if [piece['text'] for piece in pieces if piece['kind'] == 'token'] != \
                [live[hit['ruleId']]['token'] for hit in mine]:
            raise ManualError('SENSITIVE_MANUAL_HIT_NOT_REPLACED')
        redacted = sum(hit['end'] - hit['start'] for hit in mine)
        documents_out.append({'documentId': document['documentId'], 'text': draft,
                              'length': len(draft), 'pieces': pieces,
                              'replacedHitCount': replaced,
                              'redactedCharacterCount': redacted,
                              'plainCharacterCount': len(plain),
                              'tokenCharacterCount': sum(len(live[hit['ruleId']]['token'])
                                                         for hit in mine)})
        by_material.append({'documentId': document['documentId'], 'hitCount': len(mine),
                            'redactedCharacterCount': redacted})
    return {
        'manualVersion': MANUAL_VERSION,
        'reviewVersion': view['reviewVersion'],
        'resolutionVersion': view['resolutionVersion'],
        'documents': documents_out,
        'rules': view['rules'],
        'hits': view['hits'],
        **({'keptHits': view['keptHits']} if view['keptHits'] else {}),
        'byMaterial': by_material,
        'stats': {
            'ruleCount': view['stats']['ruleCount'],
            'inForceCount': view['stats']['inForceCount'],
            'revokedCount': view['stats']['revokedCount'],
            'hitCount': view['stats']['hitCount'],
            'replacedHitCount': sum(document['replacedHitCount'] for document in documents_out),
            'replacedRuleCount': len(live),
            'tokenCount': sum(1 for document in documents_out for piece in document['pieces']
                              if piece['kind'] == 'token'),
            'redactedCharacterCount': view['stats']['redactedCharacterCount'],
            'plainCharacterCount': sum(document['plainCharacterCount'] for document in documents_out),
            'draftLength': sum(document['length'] for document in documents_out),
            'sourceLength': sum(len(document['text']) for document in prepared),
            # Not a publishability verdict - that is the decision layer's
            # question.  It is the fact that the draft still carries values the
            # engine could not place, and a reader must not read "the manual rules
            # were applied" as "this case is finished".
            'unplacedRowCount': sum(1 for row in rows if row['entityId'] is None),
            'affectedMaterialCount': len(by_material),
        },
    }


def encode(journal):
    """The trail as bytes, spelled one way in both languages.

    Canonical, so `encode(decode(encode(j)))` is `encode(j)` byte for byte.  That
    fixpoint is what makes "the rules survived the step change" a comparison of two
    byte strings rather than of two objects that both claim to be the same.
    """
    return (_canonical(_journal_of(journal)) + '\n').encode('utf-8')


def decode(raw):
    """Read a trail back and verify it, with nothing in hand but the bytes."""
    if type(raw) not in (bytes, bytearray):
        raise ManualError('SENSITIVE_MANUAL_JOURNAL_TAMPERED')
    try:
        parsed = json.loads(bytes(raw).decode('utf-8'))
    except (UnicodeDecodeError, ValueError):
        raise ManualError('SENSITIVE_MANUAL_JOURNAL_TAMPERED') from None
    return _journal_of(parsed)


def contract():
    """The cross-language pin for this layer, for `contracts/review/`."""
    return {'schemaVersion': 1, 'manualVersion': MANUAL_VERSION,
            'reviewVersion': review.REVIEW_VERSION,
            'resolutionVersion': RESOLUTION_VERSION,
            'scopes': list(SCOPES), 'scopeLabels': [SCOPE_LABELS[scope] for scope in SCOPES],
            'thisScope': SCOPE_THIS, 'afterScope': SCOPE_AFTER, 'allScope': SCOPE_ALL,
            'recordKinds': list(RECORD_KINDS), 'addKind': ADD_KIND, 'revokeKind': REVOKE_KIND,
            'requestKeys': list(REQUEST_KEYS), 'planKeys': list(PLAN_KEYS),
            'selectionKeys': list(SELECTION_KEYS), 'tokenKeys': list(TOKEN_KEYS),
            'materialKeys': list(MATERIAL_KEYS), 'paragraphKeys': list(PARAGRAPH_KEYS),
            'pageKeys': list(PAGE_KEYS), 'segmentKeys': list(SEGMENT_KEYS),
            'hitKeys': list(HIT_KEYS), 'subsumedKeys': list(SUBSUMED_KEYS),
            'byMaterialKeys': list(BY_MATERIAL_KEYS), 'planStatsKeys': list(PLAN_STATS_KEYS),
            'recordKeys': list(RECORD_KEYS), 'journalKeys': list(JOURNAL_KEYS),
            'draftKeys': list(DRAFT_KEYS), 'pieceKeys': list(PIECE_KEYS),
            'draftDocumentKeys': list(DRAFT_DOCUMENT_KEYS), 'draftRuleKeys': list(DRAFT_RULE_KEYS),
            'draftHitKeys': list(DRAFT_HIT_KEYS), 'draftStatsKeys': list(DRAFT_STATS_KEYS),
            'maxRules': MAX_RULES, 'maxHitsPerRule': MAX_HITS_PER_RULE,
            'maxSelectionLength': MAX_SELECTION_LENGTH, 'maxDocuments': MAX_DOCUMENTS,
            'maxActor': MAX_ACTOR, 'maxSalt': MAX_SALT,
            'tokenPattern': _TOKEN.pattern, 'atPattern': _AT.pattern,
            'ruleIdPattern': '^rule-\\d{6}$',
            'guardCodes': list(ManualError.GUARD_CODES),
            'codes': list(ManualError.CODES)}

"""The lawyer's side-by-side preview (`sensitive-preview-v1`).

T06.1 answers *what do I have to look at*.  This layer answers the two questions
the screen raises the moment a lawyer sits down in front of it: *where is that
occurrence in the file*, and *what, of all I am looking at, would the Agent
actually be given*.

One document, two coordinates
-----------------------------
The middle and right panes show the **same** document: on the left of the
boundary the file as it arrived, on the right the draft the engine would
publish.  They are not two documents that happen to look similar - they are one
document with substitutions, so every occurrence has an offset in each.  This
layer computes both offsets in a single running pass rather than searching for
the token in the draft.  `str.find` would answer with the *first* occurrence of
a repeated value, and a pane that locates the wrong copy of a name is worse than
one that locates nothing: the lawyer sees the highlight, believes it, and
approves the wrong place.  The substitution also shortens the text (a
18-character identity number becomes a 4-character token), so the draft offset is
not the source offset and cannot be derived after the fact.

The two coordinates are not stored on one record.  They are two separately typed
lists - `source.occurrences` and `agent.spans` - that the contract requires to be
*index-aligned*, same length and same row ids in the same order.  That is
deliberate: "synchronised" is then an invariant that can be measured and
falsified, instead of a comment describing how the two were built.

The boundary is a property of the content, not a colour
-------------------------------------------------------
The internal side may carry raw values, categories and levels; the Agent side may
not, and the difference is enforced by what the two records are *allowed to
contain* rather than by how they are painted.  `agent` is either `null` or a
record of exactly `text`, `length` and `spans`, and a span is a row id and two
offsets.  There is no field on that side able to hold a value that was supposed
to leave the machine, so no future edit can smuggle one in without the schema
refusing it.

That is also why an unfinished case does not get a draft with a hole in it.  If
one occurrence has no entity, the engine has no token for it, and the draft it
would produce still carries that value; a pane labelled "Agent" showing it would
be the exact confusion this task exists to remove.  So the Agent pane **refuses
by name** and names the occurrences that block it, while the internal side keeps
rendering - the lawyer loses the answer, not the document.  `pending-decision`
is the same fact T06.1 derived; here it decides whether the Agent side exists at
all.

Two layouts, one boundary
-------------------------
`full` offers the findings list beside the two texts, which is the three-column
screen the product describes; `focused` drops the findings list so the document
gets the width.  The reduced layout drops the *list*, never the comparison: the
source pane and the Agent pane exist in both, because a two-column preview that
quietly stopped showing what the Agent would receive would be a worse screen
than the three-column one, not a narrower version of it.

Nothing here reads a file, a clock or a log, and nothing here decides anything:
confirming, keeping, editing or revoking an occurrence is T06.3.
"""
from .source_binding import matches
import sys
sys.dont_write_bytecode = True

from . import categories
from . import review
# `_DOCUMENT_ID` is the engine's own rule for what a document id may look like.
# Borrowed rather than restated: a preview that accepted an id the resolution
# layer would refuse could describe a case the engine has never seen.
from .resolution import (_DOCUMENT_ID, MAX_DOCUMENTS, RESOLUTION_VERSION,  # noqa: F401
                         ResolutionError, redacted_case)

PREVIEW_VERSION = 'sensitive-preview-v1'

# The two sides of the boundary.  `internal` is everything the lawyer may see
# and the Agent may not; `agent` is the published side.
AUDIENCES = ('internal', 'agent')

PANE_FINDINGS = 'findings'
PANE_SOURCE = 'source'
PANE_REDACTED = 'redacted'
PANE_IDS = (PANE_FINDINGS, PANE_SOURCE, PANE_REDACTED)

# Which side each pane sits on.  A module constant rather than a per-request
# field: a caller that could label the pane which leaves the machine would be
# able to relabel the boundary itself.
PANE_AUDIENCES = ((PANE_FINDINGS, 'internal'), (PANE_SOURCE, 'internal'), (PANE_REDACTED, 'agent'))
_AUDIENCE_OF = dict(PANE_AUDIENCES)

# The pane that leaves the machine, and the pair that exists in *every* layout.
AGENT_PANE = PANE_REDACTED
READING_PANES = (PANE_SOURCE, PANE_REDACTED)

# `full` matches the product's three-column screen (list, source, draft);
# `focused` gives the document the width by dropping the list.  Neither drops a
# reading pane, which is what the acceptance checks rather than assumes.
LAYOUTS = (('full', (PANE_FINDINGS, PANE_SOURCE, PANE_REDACTED)),
           ('focused', (PANE_SOURCE, PANE_REDACTED)))
_LAYOUT_PANES = dict(LAYOUTS)
DEFAULT_LAYOUT = 'full'

PANE_TITLES = {PANE_FINDINGS: '发现清单（内部）',
               PANE_SOURCE: '原文（内部）',
               PANE_REDACTED: '脱敏稿（Agent）'}

MAX_OCCURRENCES = review.MAX_ROWS


class PreviewError(Exception):
    """A preview that cannot be produced.  Every code is a named refusal."""

    CODES = ('SENSITIVE_PREVIEW_INPUT_INVALID',
             'SENSITIVE_PREVIEW_LAYOUT_INVALID',
             'SENSITIVE_PREVIEW_DOCUMENT_UNKNOWN',
             'SENSITIVE_PREVIEW_AGENT_UNPUBLISHABLE')

    def __init__(self, code='SENSITIVE_PREVIEW_INPUT_INVALID'):
        self.code = code if code in self.CODES else 'SENSITIVE_PREVIEW_INPUT_INVALID'


def _documents(raw):
    """Validated documents, copied so the caller's objects are never retained.

    The same shape the resolution layer takes, and validated the same way, so the
    preview cannot be shown a file set the engine would have refused.
    """
    if type(raw) not in (list, tuple) or not raw:
        raise PreviewError()
    if len(raw) > MAX_DOCUMENTS:
        raise PreviewError()
    seen, prepared = set(), []
    for entry in raw:
        if type(entry) is not dict or frozenset(entry) != frozenset(('documentId', 'text')):
            raise PreviewError()
        document_id, text = entry['documentId'], entry['text']
        if (type(document_id) is not str or not _DOCUMENT_ID.match(document_id)
                or type(text) is not str or document_id in seen):
            raise PreviewError()
        # The offsets this layer publishes are code points, because that is what
        # the engine's spans mean.  The renderer slices the text with them, and
        # JavaScript counts UTF-16 code units, so the two agree only while every
        # character is inside the basic plane.  A text that leaves it is refused
        # by name on *both* sides rather than sliced into a draft whose
        # highlights sit at the wrong offsets in one of the two languages.
        if len(text.encode('utf-16-le')) != 2 * len(text):
            raise PreviewError()
        seen.add(document_id)
        prepared.append({'documentId': document_id, 'text': text})
    return prepared


def _listing(receipt):
    """The findings list, or a refusal under this layer's own name."""
    if type(receipt) is not dict:
        raise PreviewError()
    try:
        return review.findings_list(receipt)
    except review.ReviewError:
        raise PreviewError() from None


def _occurrences(text, rows):
    """One record per finding, carrying the raw value and its source span.

    A row whose offsets do not actually hold its own text is refused rather than
    rendered: the two come from different artefacts (the receipt and the file),
    and a preview that highlighted whatever happened to sit at those offsets
    would point the lawyer at words nobody reported.
    """
    occurrences, cursor = [], 0
    for row in rows:
        start, end = row['start'], row['end']
        if not 0 <= start < end <= len(text) or start < cursor:
            raise PreviewError()
        if text[start:end] != row['text']:
            raise PreviewError()
        occurrences.append({'rowId': row['rowId'], 'mentionId': row['mentionId'],
                            'categoryId': row['categoryId'], 'risk': row['risk'],
                            'text': row['text'], 'token': row['suggestedToken'],
                            'start': start, 'end': end})
        cursor = end
    return occurrences


def _spans(occurrences, agent_text):
    """Locate every occurrence in the Agent text, in one running pass.

    The draft is the same document with substitutions, so an occurrence sits in
    it at its source offset minus everything the substitutions before it
    removed.  Computed, never searched: `find` would silently return the second
    copy of a repeated value, which is exactly the drift that would make the two
    panes disagree about which occurrence is selected.  Each step is checked
    against the draft it is supposed to describe, so a draft that is not the
    redaction of this source is refused here rather than mis-highlighted.
    """
    spans, source_cursor, agent_cursor = [], 0, 0
    for occurrence in occurrences:
        token = occurrence['token']
        if type(token) is not str or not token:
            raise PreviewError()
        agent_start = agent_cursor + (occurrence['start'] - source_cursor)
        agent_end = agent_start + len(token)
        if agent_text[agent_start:agent_end] != token:
            raise PreviewError()
        spans.append({'rowId': occurrence['rowId'], 'start': agent_start, 'end': agent_end})
        source_cursor, agent_cursor = occurrence['end'], agent_end
    return spans


def _panes(layout, publishable, blocking):
    """The panes of one layout, with the Agent one refusing when it must."""
    panes = []
    for pane_id in _LAYOUT_PANES[layout]:
        audience = _AUDIENCE_OF[pane_id]
        refused = audience == 'agent' and not publishable
        panes.append({'paneId': pane_id, 'audience': audience, 'title': PANE_TITLES[pane_id],
                      'state': 'refused' if refused else 'rendered',
                      'refusalCode': 'SENSITIVE_PREVIEW_AGENT_UNPUBLISHABLE' if refused else None,
                      'blockingRowIds': list(blocking) if refused else []})
    return panes


def build_preview(documents, receipt, layout=DEFAULT_LAYOUT):
    """The lawyer's two coordinated texts, or a named refusal.

    `publishable` is derived from the rows - every occurrence has an entity -
    rather than read from the receipt's `resolved` flag, and then required to
    agree with it.  The two are the same fact stated twice by different layers,
    so a disagreement means one of them is wrong about the case, and rendering
    either reading would be a guess.
    """
    if type(layout) is not str or layout not in _LAYOUT_PANES:
        raise PreviewError('SENSITIVE_PREVIEW_LAYOUT_INVALID')
    prepared = _documents(documents)
    listing = _listing(receipt)
    texts = {entry['documentId']: entry['text'] for entry in prepared}
    rows_by_document, blocking = {}, []
    for row in listing['rows']:
        # A row naming a file the caller did not hand in means the receipt and
        # the file set describe different cases; showing the files we have would
        # silently drop occurrences, and that is not a preview of this case.
        if row['documentId'] not in texts:
            raise PreviewError('SENSITIVE_PREVIEW_DOCUMENT_UNKNOWN')
        rows_by_document.setdefault(row['documentId'], []).append(row)
        if row['entityId'] is None:
            blocking.append(row['rowId'])
    if not matches(prepared, listing.get('documents')):
        raise PreviewError()
    publishable = not blocking
    if publishable != (receipt.get('resolved') is True):
        raise PreviewError()

    agent_texts = {}
    if publishable:
        try:
            agent_texts = {entry['documentId']: entry['text']
                           for entry in redacted_case(prepared, receipt)}
        except ResolutionError:
            # The engine's own redaction refused, so there is no draft to show
            # even though the rows say every occurrence is placed.  Two layers
            # disagree about this case; neither reading is safe to render.
            raise PreviewError() from None

    out_documents = []
    for entry in prepared:
        document_id, text = entry['documentId'], entry['text']
        occurrences = _occurrences(text, rows_by_document.get(document_id, ()))
        agent = None
        if publishable:
            agent_text = agent_texts.get(document_id)
            if type(agent_text) is not str:
                raise PreviewError()
            agent = {'text': agent_text, 'length': len(agent_text),
                     'spans': _spans(occurrences, agent_text)}
        out_documents.append({'documentId': document_id,
                              'source': {'text': text, 'length': len(text), 'occurrences': occurrences},
                              'agent': agent})

    panes = _panes(layout, publishable, blocking)
    client_documents = [document for document in out_documents if document['source']['occurrences']]
    # Zero when the case cannot be published: there is no draft, so nothing was
    # substituted in it.  Counting the occurrences that *would* have been
    # replaced would report work the engine has not done and the Agent will not
    # receive, which is the same mistake as showing a draft with a hole in it.
    substitutions = sum(len(occurrence['text']) for document in out_documents
                        for occurrence in document['source']['occurrences']) if publishable else 0
    return {
        'previewVersion': PREVIEW_VERSION,
        'resolutionVersion': RESOLUTION_VERSION,
        'reviewVersion': review.REVIEW_VERSION,
        'layout': layout,
        'columns': len(panes),
        'publishable': publishable,
        'panes': panes,
        'documents': out_documents,
        'stats': {
            'documentCount': len(out_documents),
            # The pane and the list must be looking at the same case, so the
            # occurrence count is stated and compared with the list's own
            # row count by the acceptance rather than trusted here.
            'documentWithOccurrencesCount': len(client_documents),
            'occurrenceCount': sum(len(document['source']['occurrences']) for document in out_documents),
            'placedCount': sum(1 for row in listing['rows'] if row['entityId'] is not None),
            'blockingCount': len(blocking),
            'agentDocumentCount': sum(1 for document in out_documents if document['agent'] is not None),
            'substitutedCharacterCount': substitutions,
        },
    }


def contract():
    """The cross-language pin for this layer, for `contracts/review/`."""
    return {'schemaVersion': 1, 'previewVersion': PREVIEW_VERSION,
            'reviewVersion': review.REVIEW_VERSION, 'resolutionVersion': RESOLUTION_VERSION,
            'audiences': list(AUDIENCES),
            'paneIds': list(PANE_IDS),
            'paneAudiences': [{'paneId': pane_id, 'audience': audience} for pane_id, audience in PANE_AUDIENCES],
            'layouts': [{'layout': name, 'paneIds': list(panes)} for name, panes in LAYOUTS],
            'defaultLayout': DEFAULT_LAYOUT, 'agentPaneId': AGENT_PANE,
            'readingPaneIds': list(READING_PANES),
            'maxDocuments': MAX_DOCUMENTS, 'maxOccurrences': MAX_OCCURRENCES,
            'codes': list(PreviewError.CODES),
            'categoryIds': list(categories.IMPLEMENTED_IDS)}

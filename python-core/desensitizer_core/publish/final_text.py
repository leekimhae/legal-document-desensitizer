"""Derive WB-04a's reviewed text from one sealed OCR coordinate space.

The result is input to ``safe_markdown.sanitize``, not publication-ready bytes.
Resolution decisions and manual rules both address the *original* OCR text, so
neither independently produced draft may be edited by the other.  Overlap has no
approved precedence; it is refused before any output is returned.
"""
import hashlib
import re

from .safe_markdown import MAX_DOCUMENTS, MAX_TEXT_CHARACTERS, PublishError
from ..sensitive import decisions, manual, review

_DOCUMENT_ID = re.compile(r'^[A-Za-z0-9_.-]{1,64}$')


def _refuse(code='SENSITIVE_PUBLISH_INPUT_INVALID'):
    raise PublishError(code)


def _documents_of(materials, bindings):
    if type(materials) is not list or not 0 < len(materials) <= MAX_DOCUMENTS \
            or len(materials) != len(bindings):
        _refuse()
    documents = []
    seen = set()
    for material, bound in zip(materials, bindings):
        if type(material) is not dict or type(bound) is not dict:
            _refuse()
        document_id, text = material.get('documentId'), material.get('text')
        if (type(document_id) is not str or not _DOCUMENT_ID.fullmatch(document_id)
                or document_id in seen or type(text) is not str
                or len(text) > MAX_TEXT_CHARACTERS
                or document_id != bound.get('documentId')
                or len(text) != bound.get('textLength')):
            _refuse('SENSITIVE_RELEASE_PLAN_STALE')
        try:
            encoded = text.encode('utf-8')
        except UnicodeError:
            _refuse('SENSITIVE_RELEASE_PLAN_STALE')
        if hashlib.sha256(encoded).hexdigest() != bound.get('textSha256'):
            _refuse('SENSITIVE_RELEASE_PLAN_STALE')
        seen.add(document_id)
        documents.append((document_id, text))
    return documents


def _decisions_of(listing, decision):
    rows = listing['rows']
    if (type(decision) is not dict
            or decision.get('resolutionVersion') != listing['resolutionVersion']
            or type(decision.get('entries')) is not list
            or len(decision['entries']) != len(rows)
            or type(decision.get('stats')) is not dict
            or decision['stats'].get('readyToPublish') is not True):
        _refuse()
    by_row = {}
    for entry in decision['entries']:
        if type(entry) is not dict or type(entry.get('rowId')) is not str \
                or entry['rowId'] in by_row:
            _refuse()
        by_row[entry['rowId']] = entry
    if set(by_row) != {row['rowId'] for row in rows}:
        _refuse('SENSITIVE_RELEASE_PLAN_STALE')
    events = {}
    for row in rows:
        entry = by_row[row['rowId']]
        state, token = entry.get('state'), entry.get('token')
        if entry.get('documentId') != row['documentId'] or state not in decisions.SETTLING_KINDS:
            _refuse()
        if state == 'keep':
            if token is not None:
                _refuse()
            replacement = row['text']
        else:
            if type(token) is not str or not decisions._TOKEN.fullmatch(token):
                _refuse()
            if state == 'confirm' and token != row.get('suggestedToken'):
                _refuse('SENSITIVE_RELEASE_PLAN_STALE')
            replacement = token
        events.setdefault(row['documentId'], []).append(
            (row['start'], row['end'], row['text'], replacement, 'decision'))
    return events


def _manual_of(listing, draft, documents):
    if (type(draft) is not dict
            or draft.get('manualVersion') != manual.MANUAL_VERSION
            or draft.get('reviewVersion') != listing['reviewVersion']
            or draft.get('resolutionVersion') != listing['resolutionVersion']
            or type(draft.get('rules')) is not list
            or type(draft.get('hits')) is not list
            or type(draft.get('documents')) is not list
            or len(draft['documents']) != len(documents)):
        _refuse()
    rules = {}
    known_documents = {document_id for document_id, _ in documents}
    for rule in draft['rules']:
        if (type(rule) is not dict or set(rule) != set(manual.DRAFT_RULE_KEYS)
                or type(rule.get('ruleId')) is not str
                or rule['ruleId'] in rules or type(rule.get('inForce')) is not bool
                or rule['inForce'] != (rule.get('revokedBy') is None)
                or type(rule.get('token')) is not str
                or not decisions._TOKEN.fullmatch(rule['token'])):
            _refuse()
        rules[rule['ruleId']] = rule
    events = {}
    counts = {rule_id: 0 for rule_id in rules}
    kept_hits = draft.get('keptHits', [])
    if type(kept_hits) is not list:
        _refuse()
    for hit, replace in ([(hit, True) for hit in draft['hits']] +
                         [(hit, False) for hit in kept_hits]):
        if type(hit) is not dict or set(hit) != set(manual.DRAFT_HIT_KEYS):
            _refuse()
        rule = rules.get(hit['ruleId'])
        if rule is None or rule['inForce'] != replace:
            _refuse()
        if type(hit.get('documentId')) is not str \
                or hit['documentId'] not in known_documents \
                or type(hit.get('start')) is not int \
                or type(hit.get('end')) is not int \
                or type(hit.get('text')) is not str:
            _refuse()
        counts[hit['ruleId']] += 1
        events.setdefault(hit['documentId'], []).append(
            (hit['start'], hit['end'], hit['text'], rule['token'] if replace else hit['text'], 'manual'))
    if any(counts[rule_id] != rule['hitCount'] for rule_id, rule in rules.items()
           if rule['inForce'] or counts[rule_id]):
        _refuse('SENSITIVE_RELEASE_PLAN_STALE')
    # The manual draft is independently computed from the same original text.
    # Refuse if its text disagrees with the active hit list handed to this step.
    by_document = {}
    for item in draft['documents']:
        if (type(item) is not dict or set(item) != set(manual.DRAFT_DOCUMENT_KEYS)
                or type(item.get('documentId')) is not str
                or type(item.get('text')) is not str
                or item['documentId'] in by_document):
            _refuse()
        by_document[item['documentId']] = item['text']
    if set(by_document) != {document_id for document_id, _ in documents}:
        _refuse('SENSITIVE_RELEASE_PLAN_STALE')
    for document_id, source in documents:
        derived = _project(source, events.get(document_id, ()))
        if derived != by_document[document_id]:
            _refuse('SENSITIVE_RELEASE_PLAN_STALE')
    return events


def _project(source, spans):
    cursor = 0
    pieces = []
    for start, end, expected, replacement, _kind in sorted(spans):
        if (type(start) is not int or type(end) is not int
                or not 0 <= start < end <= len(source)
                or type(expected) is not str or source[start:end] != expected):
            _refuse('SENSITIVE_RELEASE_PLAN_STALE')
        if start < cursor:
            _refuse('SENSITIVE_PUBLISH_REMOVALS_OVERLAP')
        pieces.extend((source[cursor:start], replacement))
        cursor = end
    pieces.append(source[cursor:])
    result = ''.join(pieces)
    if len(result) > MAX_TEXT_CHARACTERS:
        _refuse('SENSITIVE_PUBLISH_TEXT_TOO_LONG')
    return result


def derive_final_text(materials, receipt, decision, manual_draft):
    """Return ``[{documentId, markdown}]`` from the current reviewed OCR facts.

    No file is read or written. A separate step assigns release-relative UUID
    paths and runs the fixed-point Markdown sanitizer before output is published.
    Exceptions carry only a closed code and fixed text, never source snippets.
    """
    try:
        listing = review.findings_list(receipt)
    except Exception:
        _refuse()
    if receipt.get('resolved') is not True or receipt.get('conflicts'):
        _refuse()
    documents = _documents_of(materials, listing['documents'])
    decisions_by_document = _decisions_of(listing, decision)
    manual_by_document = _manual_of(listing, manual_draft, documents)
    output = []
    for document_id, source in documents:
        spans = decisions_by_document.get(document_id, []) + manual_by_document.get(document_id, [])
        output.append({'documentId': document_id, 'markdown': _project(source, spans)})
    return output

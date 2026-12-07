"""Cross-file entity resolution (`sensitive-resolution-v1`).

T05.1-T05.3 answer "what is in this document".  This module answers the question
that only exists once there is more than one document: *the same thing, or not?*
It is a layer on top of `scan` and consumes the scanner's findings rather than
re-deriving them, so the receipt contract of the earlier tasks is untouched.

What "the same entity" means is category-dependent, and that is the whole design:

* eleven of the twelve categories identify **by value**.  A resident ID, a credit
  code, a bank card, a plate, a phone number, an e-mail address, an organisation
  name, a court, a case number, an address and an account are each an *identity*:
  the same characters after normalisation denote the same thing, and different
  characters denote different things.  Two documents citing
  `(2023)粤0305民初12345号` cite the same case.  Grouping them is not a judgement
  call, so it is not offered as one.
* one category does **not**: a person's name.  Names are shared by many people and
  a name has no check character and no closed value set, so `张三` in one document
  and `张三` in another are *probably* one person and *possibly* two, and nothing
  in the two strings settles it.  Only a name can produce a genuine conflict, and
  only a name may be regrouped after the fact.

The layer does three things, in this order:

1. **unify** - every mention of one entity, in every document, gets one token, and
   the numbers are case-wide, so a document no longer invents an identity that
   disagrees with the next document's.
2. **split** - a name is separated from another name of the same spelling when the
   two are attached to *different resident ID numbers*, which is the only
   one-to-one identifier this catalogue has for a natural person.
3. **escalate** - a name occurrence that no identifier speaks for, in a case where
   two or more already-separated candidates are equally compatible with it, cannot
   be placed.  Guessing either way asserts something about the record that is not
   known, so the engine abstains: those mentions get **no token**, the case is
   reported `resolved: false`, and `redacted_case` refuses to produce output until
   the lawyer has decided (`partition`).

The escalation is the point rather than a shortcoming.  Merging two different people
is a false statement; splitting one person in two is a different false statement; and
a token that is silently wrong is worse than a case that says it needs a decision.

Four decisions are worth reading before changing anything here, because each one is
the smallest rule that keeps a false statement out of the output:

**Only a resident ID anchors a name.**  A person has exactly one resident ID and
many phone numbers, cards, addresses, e-mail addresses and accounts.  Anchoring on
any of those would give one person two identities the moment a document mentions
both his ID card and his account - the opposite of what this task is for.  A
one-to-one identifier is the only thing that can say "same person" or "different
person", so that is the only thing consulted.  `credit_code` is equally
one-to-one, but it identifies an organisation, and organisations are already keyed
by their registered name.

**Two name spellings are compatible when they agree past the surname.**  This is
not a spelling heuristic: it is the direct consequence of the T05.3 name rule,
which may take one character past the end of a real name rather than cut one
(`证人张三出庭作证` yields `张三出`).  The same person therefore legitimately
appears as a shorter and a longer variant, and refusing to relate them would
report one person as two - exactly the failure the split rule exists to prevent.
The "past the surname" half matters more than the "agree" half: `张三` and `张四`
share only a surname, and `欧阳锋` and `欧阳明` share only a compound surname, so
neither pair is ever related by this rule.  A name carrying its own resident ID
does not need the rule at all - the identifier relates the spellings directly.

**The anchor search stops at a sentence terminator.**  A comma is deliberately not
a boundary, because a legal sentence lists one person's identifiers separated by
commas (`被告人张三，男，1985 年生，身份证号…`); a full stop, semicolon or line
break is where the next person's data begins.

**The nearest identifier belongs to one name only.**  `被告人张三、李四，身份证号…`
cannot hand one ID card to both names; the closer name claims it and the other is
treated as having no identifier at all, which is the honest reading of a sentence
that does not say whose number it is.

Two boundaries are deliberate:

* resolution is **case-wide and order-sensitive**.  Documents are processed in the
  order given and entity numbers are assigned on first appearance, so the caller
  supplies the order and the result is reproducible instead of depending on a
  directory listing.
* nothing here touches a file, a clock or a log, and no third-party module is
  imported.  The token *strings* are the sequential, reviewable form; replacing
  them with keyed pseudonyms is T05.5.
"""
from .source_binding import binding, matches
import sys
sys.dont_write_bytecode = True

import hashlib
import re
from array import array
from bisect import bisect_left, bisect_right

from . import categories
from .rules._lexicon import COMPOUND_SURNAMES, NAME_MIN_CHARS
from .scan import MAX_CASE_FINDINGS, MAX_FINDINGS, ScanError, scan as _scan_text, validate_text

RESOLUTION_VERSION = 'sensitive-resolution-v1'
NORMALIZATION_VERSION = 'resolution-normalization-v1'

# The categories whose identity *is* the value.  Equal after normalisation means
# the same thing, and no decision may say otherwise.
IDENTITY_CATEGORIES = ('id_card', 'credit_code', 'bank_card', 'plate', 'phone', 'email',
                       'organization', 'court', 'case_number', 'address', 'account')
# The one that is not, and therefore the only one a decision may touch.
AMBIGUOUS_CATEGORIES = ('name',)
# What can anchor a name to a person.  One entry, on purpose: see the module
# docstring - a one-to-one identifier is the only thing that can settle identity,
# and a resident ID is the only one of those that belongs to a natural person.
ANCHOR_CATEGORIES = ('id_card',)
# How far an identifier may sit from a name and still be read as attached to it.
# Measured in code points and bounded to one sentence (see `SEGMENT_BREAKS`).
ANCHOR_MAX_GAP = 40
# A sentence terminator.  Commas are deliberately absent: a legal sentence lists
# one person's identifiers separated by commas (`被告人张三，男，1985 年生，身份
# 证号…`), so only a real terminator may end the search window.
SEGMENT_BREAKS = '。！？；\n\r'
BASES = ('identity', 'surface', 'anchor', 'decision')
OUTCOMES = ('identity', 'single', 'split', 'conflict')
CONFLICT_KINDS = ('ambiguous-name',)
DECISION_KINDS = ('partition',)
MAX_DOCUMENTS = 64
MAX_MENTIONS = MAX_CASE_FINDINGS
MAX_CONFLICT_REFERENCES = 4 * MAX_MENTIONS

LINKED_CATEGORIES = IDENTITY_CATEGORIES + AMBIGUOUS_CATEGORIES
# A category the catalogue can select must have a resolution rule, and this module
# must not carry a rule for a category the catalogue does not know.  Checked at
# import time, so a new category is a refused start rather than a category that is
# silently resolved by value when a person's name would need evidence.
if frozenset(LINKED_CATEGORIES) != frozenset(categories.IMPLEMENTED_IDS):
    raise RuntimeError('SENSITIVE_RESOLUTION_CATEGORY_MISMATCH')

_DOCUMENT_ID = re.compile(r'^[A-Za-z0-9_.\-]{1,64}$')
# Dash and bracket variants that legal documents mix freely.  Full-width ASCII
# (U+FF01-U+FF5E) is folded arithmetically instead of being listed here.
_PUNCTUATION = {'\u2010': '-', '\u2011': '-', '\u2012': '-', '\u2013': '-', '\u2014': '-',
                '\u2015': '-', '\u2212': '-', '\u3010': '[', '\u3011': ']',
                '\u3014': '[', '\u3015': ']'}


class ResolutionError(Exception):
    """A resolution that cannot be produced.  Every code is a named refusal."""

    CODES = ('SENSITIVE_RESOLUTION_INPUT_INVALID',
             'SENSITIVE_RESOLUTION_LIMIT_EXCEEDED',
             'SENSITIVE_RESOLUTION_DECISION_INVALID',
             'SENSITIVE_RESOLUTION_DECISION_UNKNOWN',
             'SENSITIVE_RESOLUTION_DECISION_CONFLICT',
             'SENSITIVE_RESOLUTION_INCOMPLETE')

    def __init__(self, code='SENSITIVE_RESOLUTION_INPUT_INVALID'):
        self.code = code if code in self.CODES else 'SENSITIVE_RESOLUTION_INPUT_INVALID'
        super().__init__(self.code)


def normalize(text):
    """The comparison form of a surface string (`resolution-normalization-v1`).

    Whitespace is **dropped** rather than collapsed, so `6222 0202 0000 1234 562`
    and `6222020200001234562` are one card; full-width ASCII is folded to
    half-width and the dash and bracket variants are folded to one character each,
    so a case number typed `（2023）粤0305民初12345号` and the same number typed
    `(2023)粤0305民初12345号` are one case.  Latin letters are upper-cased, which
    is what makes a resident ID's trailing `x` and `X` one identity.

    It deliberately does **not** do what would need knowledge the engine does not
    have: no traditional/simplified folding, no OCR-confusion repair, no address
    abbreviation.  Those belong to T05.6, and folding them here would merge
    entities on a guess.
    """
    pieces = []
    for char in text:
        if char.isspace():
            continue
        code = ord(char)
        if 0xFF01 <= code <= 0xFF5E:
            char = chr(code - 0xFEE0)
        else:
            char = _PUNCTUATION.get(char, char)
        pieces.append(char)
    return ''.join(pieces).upper()


def _documents(raw):
    """Validated documents, copied so the caller's objects are never retained."""
    if type(raw) not in (list, tuple) or not raw:
        raise ResolutionError()
    if len(raw) > MAX_DOCUMENTS:
        raise ResolutionError('SENSITIVE_RESOLUTION_LIMIT_EXCEEDED')
    seen, prepared = set(), []
    for entry in raw:
        if type(entry) is not dict or frozenset(entry) != frozenset(('documentId', 'text')):
            raise ResolutionError()
        document_id, text = entry['documentId'], entry['text']
        if type(document_id) is not str or not _DOCUMENT_ID.match(document_id) or type(text) is not str:
            raise ResolutionError()
        # A mention id is `documentId:start`, so duplicate document ids would make
        # two different findings share one identity.
        if document_id in seen:
            raise ResolutionError()
        seen.add(document_id)
        prepared.append({'documentId': document_id, 'text': text})
    return tuple(prepared)


def _sentence_breaks(text):
    return array('I', (index for index, char in enumerate(text) if char in SEGMENT_BREAKS))


def _legacy_receipts(documents, policy, scan_receipt):
    """Continue only genuine v4 evidence; never run new rules under an old label.

    Main supplies this from the locked committed scan, not renderer input. Bind
    every source and finding again here; all other generations use fresh scan.
    """
    try:
        if type(scan_receipt) is not dict or scan_receipt['ruleSetVersion'] != 'sensitive-rules-v4' \
                or scan_receipt['policyVersion'] != categories.POLICY_VERSION \
                or tuple(scan_receipt['enabled']) != categories.resolve_policy(policy)['enabled'] \
                or len(scan_receipt['documents']) != len(documents):
            raise ValueError()
        for document, receipt in zip(documents, scan_receipt['documents']):
            text = document['text']
            if receipt['documentId'] != document['documentId'] \
                    or receipt['textSha256'] != hashlib.sha256(text.encode('utf-8')).hexdigest() \
                    or receipt['textLength'] != len(text):
                raise ValueError()
            for finding in receipt['findings']:
                if type(finding['start']) is not int or type(finding['end']) is not int \
                        or not 0 <= finding['start'] < finding['end'] <= len(text) \
                        or text[finding['start']:finding['end']] != finding['text'] \
                        or finding['categoryId'] not in scan_receipt['enabled'] \
                        or finding['variant'] == 'org-declared-alias':
                    raise ValueError()
        return scan_receipt['documents']
    except (KeyError, TypeError, ValueError):
        raise ResolutionError('SENSITIVE_RESOLUTION_INPUT_INVALID') from None


def _collect(documents, policy, scan_receipt=None):
    """Scan new cases, or flatten already-validated legacy evidence unchanged."""
    from . import folding, organization_aliases
    historical = _legacy_receipts(documents, policy, scan_receipt) if scan_receipt is not None else None
    enabled = categories.resolve_policy(policy)['enabled']
    aliases = (organization_aliases.declared_aliases(folding.project(doc['text']).text for doc in documents)
               if historical is None and 'organization' in enabled else {})
    use_anchors = 'name' in enabled and any(category in enabled for category in ANCHOR_CATEGORIES)
    receipts, mentions, anchors = [], [], []
    for document_index, document in enumerate(documents):
        receipt = historical[document_index] if historical is not None else _scan_text(document['text'], policy, aliases=aliases)
        findings = receipt['findings']
        if len(findings) > MAX_FINDINGS or len(mentions) + len(findings) > MAX_MENTIONS:
            raise ResolutionError('SENSITIVE_RESOLUTION_LIMIT_EXCEEDED')
        receipts.append(receipt)
        breaks = _sentence_breaks(document['text']) if use_anchors else ()
        for finding in findings:
            mention = {'index': len(mentions), 'documentIndex': document_index,
                       'documentId': document['documentId'],
                       'mentionId': '%s:%d' % (document['documentId'], finding['start']),
                       'categoryId': finding['categoryId'], 'start': finding['start'],
                       'end': finding['end'], 'text': finding['text'],
                       'verified': finding['verified'],
                       'sentence': bisect_left(breaks, finding['start']),
                       'normalized': normalize(aliases.get(folding.project(finding['text']).text, finding['text'])
                                                if finding['categoryId'] == 'organization' else finding['text'])}
            mentions.append(mention)
            # Only a *verified* identifier may anchor a person.  An `-unverified`
            # number is by definition one that failed its own arithmetic, so
            # building an identity on it would be building on sand.
            if use_anchors and finding['categoryId'] in ANCHOR_CATEGORIES and finding['verified']:
                anchors.append({'index': len(anchors), 'documentIndex': document_index,
                                'start': finding['start'], 'end': finding['end'],
                                'sentence': mention['sentence'],
                                'value': '%s:%s' % (finding['categoryId'], mention['normalized'])})
    return receipts, mentions, anchors


def _gap(mention, anchor):
    if anchor['start'] >= mention['end']:
        return anchor['start'] - mention['end']
    if mention['start'] >= anchor['end']:
        return mention['start'] - anchor['end']
    return 0


def _signatures(mentions, anchors):
    """`{mention index: anchor value}` - the identifier each name can claim.

    Single occupancy is deliberate: an identifier belongs to the *nearest* name, so
    `被告人张三、李四，身份证号…` cannot hand the same ID card to both names.  The
    tie-break is (gap, mention order, anchor order), which makes the assignment
    depend on nothing but the documents' own text.
    """
    by_sentence = {}
    for anchor in anchors:
        key = (anchor['documentIndex'], anchor['sentence'])
        by_sentence.setdefault(key, []).append(anchor)
    for key, candidates in by_sentence.items():
        candidates.sort(key=lambda anchor: anchor['start'])
        starts, furthest_ends = [], []
        furthest = 0
        for anchor in candidates:
            starts.append(anchor['start'])
            furthest = max(furthest, anchor['end'])
            furthest_ends.append(furthest)
        by_sentence[key] = (candidates, starts, furthest_ends)

    pairs = []
    for mention in mentions:
        if mention['categoryId'] not in AMBIGUOUS_CATEGORIES:
            continue
        key = (mention['documentIndex'], mention['sentence'])
        if key not in by_sentence:
            continue
        candidates, starts, furthest_ends = by_sentence[key]
        first = bisect_left(furthest_ends, mention['start'] - ANCHOR_MAX_GAP)
        last = bisect_right(starts, mention['end'] + ANCHOR_MAX_GAP)
        for index in range(first, last):
            anchor = candidates[index]
            gap = _gap(mention, anchor)
            if gap <= ANCHOR_MAX_GAP:
                pairs.append((gap, mention['index'], anchor['index']))
    pairs.sort()
    claimed_mentions, claimed_anchors, signature = set(), set(), {}
    for _, mention_index, anchor_index in pairs:
        if mention_index in claimed_mentions or anchor_index in claimed_anchors:
            continue
        claimed_mentions.add(mention_index)
        claimed_anchors.add(anchor_index)
        signature[mention_index] = anchors[anchor_index]['value']
    return signature


def _name_prefix(surface):
    """Names can share a cluster only if their prefix agrees past the surname."""
    surname_length = 2 if surface[:2] in COMPOUND_SURNAMES else 1
    width = max(NAME_MIN_CHARS, surname_length + 1)
    return surface[:width] if len(surface) >= width else None


def _name_clusters(mentions, indices, signature):
    """Automatic clusters for one ambiguous category, plus what was abstained on.

    Anchored mentions cluster by identifier.  An occurrence no identifier speaks
    for is compatible with every cluster whose spelling it could be a variant of:
    with exactly one candidate it joins it, with none it becomes a cluster of its
    own, and with two or more the engine abstains rather than pick.
    """
    clusters, by_signature, indices_by_prefix = [], {}, {}
    for index in indices:
        value = signature.get(index)
        if value is None:
            continue
        cluster_index = by_signature.get(value)
        if cluster_index is None:
            cluster_index = len(clusters)
            by_signature[value] = cluster_index
            clusters.append({'indices': [], 'basis': 'anchor'})
        clusters[cluster_index]['indices'].append(index)
        prefix = _name_prefix(mentions[index]['normalized'])
        if prefix is not None:
            indices_by_prefix.setdefault(prefix, set()).add(cluster_index)
    by_prefix = {prefix: [clusters[index] for index in sorted(cluster_indices)]
                 for prefix, cluster_indices in indices_by_prefix.items()}
    buckets, order = {}, []
    for index in indices:
        if signature.get(index) is not None:
            continue
        key = mentions[index]['normalized']
        bucket = buckets.get(key)
        if bucket is None:
            bucket = {'normalized': key, 'indices': []}
            buckets[key] = bucket
            order.append(bucket)
        bucket['indices'].append(index)
    for bucket in order:
        prefix = _name_prefix(bucket['normalized'])
        candidates = by_prefix.get(prefix, [])
        bucket['candidates'] = candidates
        if not candidates:
            # Nothing else in the case uses this spelling, so the spelling is all
            # the evidence there is and it makes one entity.
            cluster = {'indices': list(bucket['indices']), 'basis': 'surface'}
            clusters.append(cluster)
            if prefix is not None:
                by_prefix[prefix] = [cluster]
            bucket['outcome'] = 'own'
        elif len(candidates) == 1:
            candidates[0]['indices'].extend(bucket['indices'])
            bucket['outcome'] = 'attached'
        else:
            bucket['outcome'] = 'conflict'
    return clusters, [bucket for bucket in order if bucket['outcome'] == 'conflict']


def _clusters(mentions, groups, signature):
    """Automatic clustering for the whole case, per category."""
    clusters, abstained = {}, []
    for group in groups:
        if group['categoryId'] in IDENTITY_CATEGORIES:
            clusters.setdefault(group['categoryId'], []).append(
                {'indices': list(group['mentionIndices']), 'basis': 'identity', 'signature': None})
    for category_id in AMBIGUOUS_CATEGORIES:
        indices = sorted(index for group in groups if group['categoryId'] == category_id
                         for index in group['mentionIndices'])
        if not indices:
            continue
        made, conflicted = _name_clusters(mentions, indices, signature)
        clusters.setdefault(category_id, []).extend(made)
        abstained.extend(conflicted)
    return clusters, abstained


def _groups(mentions, signature):
    """Surface groups in first-appearance order, keyed by category and spelling."""
    order, by_key, counters = [], {}, {}
    for mention in mentions:
        key = (mention['categoryId'], mention['normalized'])
        group = by_key.get(key)
        if group is None:
            ordinal = counters.get(mention['categoryId'], 0) + 1
            counters[mention['categoryId']] = ordinal
            group = {'key': key, 'categoryId': mention['categoryId'], 'ordinal': ordinal,
                     'groupId': '%s#%d' % (mention['categoryId'], ordinal),
                     'mentionIndices': []}
            by_key[key] = group
            order.append(group)
        group['mentionIndices'].append(mention['index'])
    return order


def _decisions(raw, mentions):
    """Validated lawyer decisions, keyed by category.

    The vocabulary is one operation, `partition`: the lawyer says which mentions
    belong to one entity.  It is enough for every state this layer can be in - a
    name the engine merged can be split by listing the parts, names the engine
    split can be merged by listing them together, and an abstention is completed by
    placing the mentions it left open - and it is the smallest vocabulary that
    leaves no room for a half-stated answer.

    One decision per category, and partial: mentions the decision does not list keep
    the engine's placement.  A decision is therefore a *complete restatement* of
    the lawyer's intent for that category rather than a patch that would have to be
    replayed in order, which is what makes it safe to re-run from scratch.

    Every refusal is deliberate rather than defensive: an unknown mention id, a
    mention of a second category, a duplicate, a second decision for the same
    category and a decision about an identity category are all cases where
    honouring the request would mean guessing what the lawyer meant.
    """
    if type(raw) not in (list, tuple):
        raise ResolutionError('SENSITIVE_RESOLUTION_DECISION_INVALID')
    if not raw:
        return {}
    by_mention = {}
    for mention in mentions:
        by_mention[mention['mentionId']] = mention
    chosen = {}
    for entry in raw:
        if type(entry) is not dict or frozenset(entry) != frozenset(('kind', 'clusters')):
            raise ResolutionError('SENSITIVE_RESOLUTION_DECISION_INVALID')
        if entry['kind'] not in DECISION_KINDS:
            raise ResolutionError('SENSITIVE_RESOLUTION_DECISION_INVALID')
        clusters = entry['clusters']
        if type(clusters) not in (list, tuple) or not clusters:
            raise ResolutionError('SENSITIVE_RESOLUTION_DECISION_INVALID')
        category_id, listed, placed = None, set(), []
        for cluster in clusters:
            if type(cluster) not in (list, tuple) or not cluster:
                raise ResolutionError('SENSITIVE_RESOLUTION_DECISION_INVALID')
            resolved = []
            for mention_id in cluster:
                if type(mention_id) is not str or mention_id not in by_mention:
                    raise ResolutionError('SENSITIVE_RESOLUTION_DECISION_UNKNOWN')
                mention = by_mention[mention_id]
                if category_id is None:
                    category_id = mention['categoryId']
                elif mention['categoryId'] != category_id:
                    raise ResolutionError('SENSITIVE_RESOLUTION_DECISION_INVALID')
                if mention_id in listed:
                    raise ResolutionError('SENSITIVE_RESOLUTION_DECISION_INVALID')
                listed.add(mention_id)
                resolved.append(mention['index'])
            placed.append(resolved)
        # An identity category is separated by its value, so a decision about one
        # would contradict the only thing the category is built on.
        if category_id not in AMBIGUOUS_CATEGORIES:
            raise ResolutionError('SENSITIVE_RESOLUTION_DECISION_INVALID')
        if category_id in chosen:
            raise ResolutionError('SENSITIVE_RESOLUTION_DECISION_CONFLICT')
        chosen[category_id] = placed
    return chosen


def _place(assignment, cluster, basis):
    entry = {'mentionIndices': tuple(cluster), 'basis': basis}
    for index in cluster:
        assignment[index] = entry
    return entry


def _assemble(mentions, clusters, abstained, overrides):
    """Turn clusters plus decisions into one cluster per mention (or `None`)."""
    assignment = [None] * len(mentions)
    for category_id, category_clusters in clusters.items():
        decision = overrides.get(category_id)
        if decision is None:
            for cluster in category_clusters:
                _place(assignment, cluster['indices'], cluster['basis'])
            continue
        listed = set()
        for cluster in decision:
            _place(assignment, cluster, 'decision')
            listed.update(cluster)
        # Mentions the decision did not list keep the engine's own placement, so a
        # partial choice refines the automatic result instead of erasing it.
        for cluster in category_clusters:
            keep = [index for index in cluster['indices'] if index not in listed]
            if keep:
                _place(assignment, keep, cluster['basis'])
    conflicts, references = [], 0
    for bucket in abstained:
        # An abstention is only lifted for the mentions the lawyer actually placed.
        # Anything left over is still undecided and is reported as such rather than
        # collected into an entity by default.
        residual = [index for index in bucket['indices'] if assignment[index] is None]
        if residual:
            references += sum(len(cluster['indices']) for cluster in bucket['candidates'])
            if references > MAX_CONFLICT_REFERENCES:
                raise ResolutionError('SENSITIVE_RESOLUTION_LIMIT_EXCEEDED')
            conflicts.append(_conflict(bucket, mentions, residual, len(conflicts) + 1))
    return assignment, conflicts


def _conflict(bucket, mentions, residual, ordinal):
    """An abstention, with enough structure for the lawyer to answer it in one pass.

    `candidateGroups` is what the identifier evidence already separates, and the
    conflicting mentions are the ones that fit more than one of them.  Neither is an
    entity: they are the proposal a decision has to confirm or replace.  The reason
    text names no surface string, so an evidence artifact may quote it.
    """
    return {'conflictId': 'c%d' % ordinal, 'kind': 'ambiguous-name', 'categoryId': 'name',
            'mentionIds': [mentions[index]['mentionId'] for index in residual],
            'candidateGroups': [[mentions[index]['mentionId'] for index in cluster['indices']]
                                for cluster in bucket['candidates']],
            'reason': '同一写法的 %d 处发现与 %d 组身份标识都相容，无法判定它们是否同一人；'
                      '其余 %d 组已由身份标识分开。引擎不在「并为一个」与「拆为数个」之间替'
                      '律师猜：这些发现不分配代称，案件记为未完成，直到律师给出分组决定。'
                      % (len(bucket['indices']), len(bucket['candidates']),
                         len(bucket['candidates']))}


def resolve(documents, policy, decisions=(), scan_receipt=None):
    """Return the case-wide resolution receipt for `documents` under `policy`.

    Raises `categories.CategoryError` for a policy that cannot be honoured,
    `scan.ScanError` for a document the scanner refuses, and `ResolutionError` for
    a malformed case or decisions this layer refuses.  The first two are the
    scanner's own vocabularies, deliberately re-used: the policy and each document
    are judged by exactly the rule that would judge them in a plain scan, so an
    interface can report a policy or document mistake identically no matter which
    entry point the lawyer reached it through.
    """
    resolved_policy = categories.resolve_policy(policy)
    prepared = _documents(documents)
    try:
        for document in prepared:
            validate_text(document['text'])
        receipts, mentions, anchors = _collect(prepared, policy, scan_receipt)
    except ScanError as error:
        if error.code == 'SENSITIVE_SCAN_LIMIT_EXCEEDED':
            raise ResolutionError('SENSITIVE_RESOLUTION_LIMIT_EXCEEDED') from None
        raise
    if scan_receipt is not None:
        resolved_policy = dict(resolved_policy, ruleSetVersion=scan_receipt['ruleSetVersion'])
    signature = _signatures(mentions, anchors)
    groups = _groups(mentions, signature)
    clusters, abstained = _clusters(mentions, groups, signature)
    overrides = _decisions(decisions, mentions)
    assignment, conflicts = _assemble(mentions, clusters, abstained, overrides)

    entities, by_cluster, ordinals, entity_of_mention = [], {}, {}, {}
    for mention in mentions:
        cluster = assignment[mention['index']]
        if cluster is None:
            continue
        entity = by_cluster.get(id(cluster))
        if entity is None:
            category_id = mention['categoryId']
            ordinal = ordinals.get(category_id, 0) + 1
            ordinals[category_id] = ordinal
            entity = {'entityId': '%s-%d' % (category_id, ordinal), 'categoryId': category_id,
                      'ordinal': ordinal,
                      'token': '【%s%d】' % (categories.token_label(category_id), ordinal),
                      'basis': cluster['basis'], 'surfaceForms': [], 'mentionIds': [],
                      'documentIds': []}
            by_cluster[id(cluster)] = entity
            entities.append(entity)
        entity_of_mention[mention['index']] = entity
        entity['mentionIds'].append(mention['mentionId'])
        entity['surfaceForms'].append(mention['text'])
        if mention['documentId'] not in entity['documentIds']:
            entity['documentIds'].append(mention['documentId'])

    for entity in entities:
        entity['surfaceForms'] = list(dict.fromkeys(entity['surfaceForms']))

    documents_out, position = [], 0
    for receipt, document in zip(receipts, prepared):
        findings = []
        for finding in receipt['findings']:
            mention = mentions[position]
            position += 1
            entity = entity_of_mention.get(mention['index'])
            findings.append({**finding,
                             'mentionId': mention['mentionId'],
                             'entityId': entity['entityId'] if entity else None,
                             # Either a case-wide token or nothing.  The scanner's
                             # per-document token is deliberately *not* a fallback:
                             # it numbers by position inside one document, so two
                             # documents would print the same token for two people.
                             'suggestedToken': entity['token'] if entity else None})
        documents_out.append({**binding(document),
                              'textLength': receipt['textLength'], 'findings': findings})

    groups_out = []
    for group in groups:
        entity_ids, unresolved = [], []
        for index in group['mentionIndices']:
            entity = entity_of_mention.get(index)
            if entity is None:
                unresolved.append(mentions[index]['mentionId'])
            else:
                entity_ids.append(entity['entityId'])
        entity_ids = list(dict.fromkeys(entity_ids))
        if unresolved:
            outcome = 'conflict'
        elif group['categoryId'] in IDENTITY_CATEGORIES:
            outcome = 'identity'
        elif len(entity_ids) > 1:
            outcome = 'split'
        else:
            outcome = 'single'
        groups_out.append({'groupId': group['groupId'], 'categoryId': group['categoryId'],
                           'outcome': outcome,
                           'mentionIds': [mentions[index]['mentionId'] for index in group['mentionIndices']],
                           'entityIds': entity_ids, 'unresolvedMentionIds': unresolved})

    by_category, mentions_by_category, basis_counts = {}, {}, {}
    for entity in entities:
        by_category[entity['categoryId']] = by_category.get(entity['categoryId'], 0) + 1
        basis_counts[entity['basis']] = basis_counts.get(entity['basis'], 0) + 1
    for mention in mentions:
        mentions_by_category[mention['categoryId']] = mentions_by_category.get(mention['categoryId'], 0) + 1
    unresolved_count = sum(1 for mention in mentions if entity_of_mention.get(mention['index']) is None)
    # Echo the decisions that were honoured, in category order, so the receipt
    # records what the lawyer asserted and not only what came of it.
    decisions_out = []
    for category_id in sorted(overrides, key=lambda name: categories.INDICES[name]):
        decisions_out.append({'kind': 'partition', 'categoryId': category_id,
                              'mentionIds': [mentions[index]['mentionId']
                                             for cluster in overrides[category_id]
                                             for index in cluster]})
    return {
        'resolutionVersion': RESOLUTION_VERSION,
        'normalizationVersion': NORMALIZATION_VERSION,
        'ruleSetVersion': resolved_policy['ruleSetVersion'],
        'policyVersion': resolved_policy['policyVersion'],
        'enabled': list(resolved_policy['enabled']),
        'documents': documents_out,
        'groups': groups_out,
        'entities': entities,
        'conflicts': conflicts,
        'decisions': decisions_out,
        'resolved': not conflicts,
        'stats': {
            'documentCount': len(documents_out),
            'mentionCount': len(mentions),
            'entityCount': len(entities),
            'conflictCount': len(conflicts),
            'unresolvedMentionCount': unresolved_count,
            # The headline number for "same entity, one token across files".
            'unifiedEntityCount': sum(1 for entity in entities if len(entity['documentIds']) > 1),
            'decisionCount': len(overrides),
            'byCategory': by_category,
            'mentionsByCategory': mentions_by_category,
            'basisCounts': basis_counts,
        },
    }


def redacted_case(documents, resolution):
    """Apply a resolution's case-wide tokens, or refuse.

    Refuses when the case is not resolved.  A conflict has no token for the mentions
    it covers, and falling back to the scanner's per-document numbering would print
    one token for two people - publishing a case-wide identity nobody decided.  The
    refusal is the fail-closed boundary of this layer.
    """
    if type(resolution) is not dict or resolution.get('resolutionVersion') != RESOLUTION_VERSION:
        raise ResolutionError()
    if resolution.get('resolved') is not True:
        raise ResolutionError('SENSITIVE_RESOLUTION_INCOMPLETE')
    prepared = _documents(documents)
    texts = {document['documentId']: document['text'] for document in prepared}
    reported = resolution.get('documents')
    if not matches(prepared, reported):
        raise ResolutionError()
    output = []
    for entry in reported:
        if type(entry) is not dict or entry.get('documentId') not in texts:
            raise ResolutionError()
        text = texts[entry['documentId']]
        cursor, pieces = 0, []
        for finding in entry.get('findings', ()):
            token = finding.get('suggestedToken') if type(finding) is dict else None
            if (type(token) is not str or type(finding.get('start')) is not int
                    or type(finding.get('end')) is not int
                    or not 0 <= finding['start'] < finding['end'] <= len(text)
                    or finding['start'] < cursor
                    or text[finding['start']:finding['end']] != finding.get('text')):
                raise ResolutionError()
            pieces.append(text[cursor:finding['start']])
            pieces.append(token)
            cursor = finding['end']
        pieces.append(text[cursor:])
        output.append({'documentId': entry['documentId'], 'text': ''.join(pieces)})
    return tuple(output)


def contract():
    """The cross-language pin for this layer, for `contracts/sensitive/`."""
    return {'schemaVersion': 1, 'resolutionVersion': RESOLUTION_VERSION,
            'normalizationVersion': NORMALIZATION_VERSION,
            'ruleSetVersion': categories.RULE_SET_VERSION,
            'identityCategoryIds': list(IDENTITY_CATEGORIES),
            'ambiguousCategoryIds': list(AMBIGUOUS_CATEGORIES),
            'anchorCategoryIds': list(ANCHOR_CATEGORIES),
            'bases': sorted(BASES), 'outcomes': sorted(OUTCOMES),
            'conflictKinds': sorted(CONFLICT_KINDS),
            'decisionKinds': sorted(DECISION_KINDS),
            'anchorMaxGap': ANCHOR_MAX_GAP, 'segmentBreaks': list(SEGMENT_BREAKS),
            'codes': list(ResolutionError.CODES)}

"""Acceptance harness for the sensitive engine (T05.1 categories + T05.2 validation
+ T05.3 legal entities + T05.4 cross-file resolution + T05.5 mapping vault + T05.6
red-team corpus and shape folding).

Not production code: it loads the synthetic corpora, runs the engine over them and
reports measurements.  It deliberately emits `checks` only and never a `status` -
the acceptance runner aggregates the checks, so a harness cannot declare itself
passed.

Nine commands, all writing one JSON document to stdout:

``corpus``     the full measurement report over the synthetic corpus;
``cases``      the cross-file resolution report over the case corpus (T05.4);
``redteam``    the T05.6 red-team corpus: every declared expectation compared to
               the engine as an exact set, plus the same document re-scanned with
               one shape fold disabled and again as its strict control.  No
               comparison infers its expectation from another comparison's
               result, and a missing `expect` is a failure rather than an empty
               one;
``catalog``    the category catalogue and the refusal vocabulary, for the
               cross-language pin;
``variants``   the rule variant table, for the cross-language pin;
``resolution`` the resolution contract, for the cross-language pin;
``verify``     the T08.1 integrity layer: its cross-language pin, plus the
               verified/broken mapping battery the acceptance grades.  Read from
               stdin, because every case is a document this harness has to
               construct rather than a corpus entry - the point of the layer is
               what it says about documents that are wrong;
``recovery``   the T08.2 dedicated recovery flow: its cross-language pin, one run
               of the whole flow against a scratch workspace, and the battery of
               cases the acceptance grades.  Read from stdin for the same reason
               ``verify`` is - every case is a state this harness has to
               construct, and the interesting ones are states a caller should not
               be able to reach.  Each case returns its declaration and its
               observation side by side and *uncompared*; the two seam counters
               it carries (`reopenCalls`, `unsealCalls`) are wrapped around the
               engine rather than read off a flag the engine sets;
``vault``      the T05.5 vault: raw crypto vectors for the OpenSSL cross-check,
               the target-path guard (for the agreement table with TypeScript),
               sealing and opening one case, and - the one command here that
               writes files on purpose - a real workspace run whose log file and
               publish tree are then scanned for secrets by the acceptance;
``resolve``    one ad-hoc case read from stdin, returning the receipt, the
               redacted documents and both refusal codes, so an acceptance can
               drive the engine's real entry point over vectors a corpus file
               does not contain;
``scan``       one ad-hoc scan of the text read from stdin, same purpose.

Three expectation styles beyond the T05.1 labels:

* ``mustMatch`` - a candidate that must be reported with a named variant and
  evidence.  Used to pin the *demotion* behaviour (a checksum that fails leaves
  an `-unverified` candidate on the list rather than deleting it), the
  *confirmation* behaviour (a category label is recorded on the finding) and the
  entity variants T05.3 adds.
* ``vetoed`` - a candidate that must not be reported, together with the label
  that suppresses it.  The check strips that label and requires the candidate
  to appear as unverified, so the acceptance proves the context rule is what
  decided the outcome instead of assuming it.
* ``neverMatch`` - bait, including the forms that must *not* be reported because
  the writer already anonymised them (`张某某`) or because they are common nouns
  that merely start with a surname character (`行为`, `南方`).

T05.3 adds two whole-report checks that the corpus alone cannot express: the
unified Finding model (every category reports the same record shape with the
same evidence keys) and the coverage check (every selectable category is
exercised somewhere), because "all twelve categories exist" is not the same
claim as "all twelve were measured".

T05.5's ``vault`` command is the only place this file writes to disk, and it does
so because the task's second half cannot be measured any other way: "the key does
not leak into the log or the publish directory" is a statement about bytes that
reached a disk, so the acceptance has to read those bytes rather than trust the
filter that was supposed to stop them.  The command returns the synthetic secrets
it used so the caller can search for them; an artefact must never keep them.
"""
import argparse
import hashlib
import inspect
import json
import logging
import re
import shutil
from pathlib import Path
import sys

REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
sys.path.insert(0, str(REPO / 'tools' / 'sensitive'))
import signature_writer as signature_io
from desensitizer_core import sensitive  # noqa: E402
from desensitizer_core.sensitive import audit, container, recovery, resolution, signature, vault, verify  # noqa: E402

ALL = list(sensitive.IMPLEMENTED_IDS)
CORPUS = REPO / 'python-core/tests/fixtures/sensitive-corpus-v3.json'
CASE_CORPUS = REPO / 'python-core/tests/fixtures/sensitive-case-corpus-v1.json'
REDTEAM = REPO / 'python-core/tests/fixtures/sensitive-redteam-corpus-v1.json'
FINDING_KEYS = frozenset(('categoryId', 'ruleId', 'variant', 'start', 'end', 'length', 'text',
                          'contextBefore', 'contextAfter', 'suggestedToken', 'confidencePermille',
                          'evidence', 'verified'))
# Added by the resolution layer on top of the scanner's finding shape.
RESOLVED_FINDING_KEYS = FINDING_KEYS | frozenset(('mentionId', 'entityId'))
ENTITY_KEYS = frozenset(('entityId', 'categoryId', 'ordinal', 'token', 'basis',
                         'surfaceForms', 'mentionIds', 'documentIds'))
CONFLICT_KEYS = frozenset(('conflictId', 'kind', 'categoryId', 'mentionIds',
                           'candidateGroups', 'reason'))


def _policy(enabled):
    return {'policyVersion': sensitive.POLICY_VERSION, 'enabled': list(enabled)}


def _permille(part, whole):
    return 1000 if not whole else int(round(1000 * part / whole))


def _pairs(entries):
    return {(entry['categoryId'], entry['text']) for entry in entries}


def _by_key(receipt):
    return {(finding['categoryId'], finding['text']): finding for finding in receipt['findings']}


def _veto_probe(text, entry):
    """Re-scan with the suppressing label neutralised, so the drop is attributable."""
    probe = text.replace(entry['label'], entry['stripTo'], 1)
    receipt = sensitive.scan(probe, _policy(ALL))
    return _by_key(receipt).get((entry['categoryId'], entry['text'])), probe != text


def measure(document):
    """One document: recall, precision, policy, residue, demotion and veto."""
    text = document['text']
    receipt = sensitive.scan(text, _policy(ALL))
    labels, known = _pairs(document['labels']), _pairs(document['knownFalsePositive'])
    found = _pairs(receipt['findings'])
    by_key = _by_key(receipt)
    variant_of = {finding['text']: finding['variant'] for finding in receipt['findings']}
    never_matched = {finding['text'] for finding in receipt['findings']} & set(document['neverMatch'])
    redacted = sensitive.redacted_text(text, receipt)
    residue = sensitive.scan(redacted, _policy(ALL))

    must = document['mustMatch']
    must_missing = sorted(entry['text'] for entry in must
                          if (entry['categoryId'], entry['text']) not in by_key)
    must_wrong = sorted(entry['text'] for entry in must
                        if (entry['categoryId'], entry['text']) in by_key
                        and (by_key[(entry['categoryId'], entry['text'])]['variant'] != entry['variant']
                             or by_key[(entry['categoryId'], entry['text'])]['verified'] != entry['verified']
                             or by_key[(entry['categoryId'], entry['text'])]['evidence']['context'] != entry['context']))

    vetoed = document['vetoed']
    unsuppressed = sorted(entry['text'] for entry in vetoed
                          if (entry['categoryId'], entry['text']) in by_key)
    probe_failures, probe_matched = [], []
    for entry in vetoed:
        target, changed = _veto_probe(text, entry)
        # `changed` false means the recorded label is not in the text at all, so
        # the probe proved nothing and must not be read as a pass.
        if target is None or target['verified'] or not changed:
            probe_failures.append(entry['text'])
        else:
            probe_matched.append(entry['text'])

    registered = [(entry, by_key.get((entry['categoryId'], entry['text'])))
                  for entry in document['knownFalsePositive']]
    fp_missing = sorted(entry['text'] for entry, finding in registered if finding is None)
    fp_shape_only = sorted(entry['text'] for entry, finding in registered
                           if finding is not None and not finding['verified'])

    checksum_labels = [entry for entry in document['labels'] if entry.get('checksum') == 'valid']
    checksum_failures = sorted(entry['text'] for entry in checksum_labels
                               if by_key.get((entry['categoryId'], entry['text']), {}).get('evidence', {}).get('checksum')
                               != 'valid')

    return {
        'id': document['id'], 'kind': document['kind'], 'textLength': len(text),
        'labelCount': len(labels), 'findingCount': len(receipt['findings']),
        'mustMatchCount': len(must), 'mustMatchMissing': must_missing, 'mustMatchWrong': must_wrong,
        'vetoedCount': len(vetoed), 'vetoedReported': unsuppressed,
        'vetoProbeFailures': probe_failures, 'vetoProbeMatched': probe_matched,
        'knownFalsePositiveCount': len(registered), 'knownFalsePositiveMissing': fp_missing,
        'shapeOnlyFalsePositive': fp_shape_only,
        'checksumFailures': checksum_failures,
        'supersededCount': receipt['stats']['supersededCount'],
        'unmatchedLabels': sorted('%s:%s' % pair for pair in labels - found),
        'unexpectedFindings': sorted('%s:%s' % pair
                                     for pair in found - labels - known - _pairs(must)),
        # A label must be unambiguous: recall cannot be judged against a string
        # that appears twice in the same document.
        'ambiguousLabels': sorted(entry['text'] for entry in document['labels'] if text.count(entry['text']) != 1),
        'wrongVariant': sorted(entry['text'] for entry in document['labels']
                               if variant_of.get(entry['text']) not in (None, entry['variant'])),
        'neverMatched': sorted(never_matched),
        'residueFindingCount': residue['stats']['findingCount'],
        'leakedSpans': sorted(finding['text'] for finding in receipt['findings'] if finding['text'] in redacted),
        'enabled': receipt['enabled'], 'disabled': receipt['disabled'],
        'emailOnly': sorted(finding['text'] for finding in
                            sensitive.scan(text, _policy(['email']))['findings']),
        'byCategory': receipt['stats']['byCategory'],
        'vetoedByCategory': receipt['stats']['vetoedByCategory'],
        'verifiedCount': receipt['stats']['verifiedCount'],
        'unverifiedCount': receipt['stats']['unverifiedCount'],
        # The Finding model is one shape for all twelve categories, so the key
        # sets are collected per document and compared in `report`.
        'findingKeySets': sorted({','.join(sorted(finding)) for finding in receipt['findings']}),
        'evidenceKeySets': sorted({','.join(sorted(finding['evidence'])) for finding in receipt['findings']}),
        # A finding that records `not-applicable` for every checked property
        # would be an assertion that nothing was checked - which for a *reported*
        # finding is a claim the rules must not be able to make.
        'uncheckedFindings': sorted('%s:%s' % (finding['categoryId'], finding['text'])
                                    for finding in receipt['findings']
                                    if all(finding['evidence'][key] == 'not-applicable'
                                           for key in sensitive.CHECKED_KEYS)),
        # The engine's own receipt, so the offline contract can validate the
        # engine's real output rather than a hand-written sample.
        'receipt': receipt,
    }


def report():
    corpus = json.loads(CORPUS.read_text('utf-8'))
    documents = [measure(document) for document in corpus['documents']]
    sources = corpus['documents']
    labels = sum(document['labelCount'] for document in documents)
    matched = labels - sum(len(document['unmatchedLabels']) for document in documents)
    must = sum(document['mustMatchCount'] for document in documents)
    must_matched = must - sum(len(document['mustMatchMissing']) + len(document['mustMatchWrong'])
                              for document in documents)
    findings = sum(document['findingCount'] for document in documents)
    unexpected = sum(len(document['unexpectedFindings']) for document in documents)
    registered = sum(document['knownFalsePositiveCount'] for document in documents)
    shape_only = sum(len(document['shapeOnlyFalsePositive']) for document in documents)
    vetoed = sum(document['vetoedCount'] for document in documents)
    by_category = {}
    for source, document in zip(sources, documents):
        unmatched = set(document['unmatchedLabels'])
        for entry in source['labels'] + source['knownFalsePositive'] + source['mustMatch']:
            by_category.setdefault(entry['categoryId'],
                                   {'labels': 0, 'matched': 0, 'findings': 0, 'mustMatch': 0, 'mustMatchMatched': 0})
        for entry in source['labels']:
            bucket = by_category[entry['categoryId']]
            bucket['labels'] += 1
            bucket['matched'] += '%s:%s' % (entry['categoryId'], entry['text']) not in unmatched
        for entry in source['mustMatch']:
            bucket = by_category[entry['categoryId']]
            bucket['mustMatch'] += 1
            matched_must = entry['text'] not in document['mustMatchMissing'] + document['mustMatchWrong']
            bucket['mustMatchMatched'] += matched_must
        for category_id, count in document['byCategory'].items():
            by_category[category_id]['findings'] += count
    email_only = {document['id']: document['emailOnly'] for document in documents}
    expected_email = {source['id']: sorted(entry['text'] for entry in source['labels']
                                           if entry['categoryId'] == 'email') for source in sources}
    finding_keys = sorted({keys for document in documents for keys in document['findingKeySets']})
    evidence_keys = sorted({keys for document in documents for keys in document['evidenceKeySets']})
    covered = sorted({category_id for document in documents for category_id in document['byCategory']})
    expected_finding_keys = ','.join(sorted(FINDING_KEYS))
    expected_evidence_keys = ','.join(sorted(sensitive.EVIDENCE_KEYS))
    checks = [
        {'id': 'corpus-shape', 'ok': len(documents) >= 4 and labels >= 12,
         'detail': '%d 份材料、%d 个标注命中、%d 个必须命中候选' % (len(documents), labels, must)},
        {'id': 'labels-are-unambiguous', 'ok': not any(document['ambiguousLabels'] for document in documents),
         'detail': '标注在各自材料中唯一出现，否则召回率不可判定'},
        {'id': 'key-fields-zero-known-miss', 'ok': matched == labels,
         'detail': '关键结构化字段命中 %d/%d' % (matched, labels)},
        {'id': 'no-unexpected-findings', 'ok': unexpected == 0,
         'detail': '全部命中都属于标注、必须命中候选或已登记误报（未登记 %d 条）' % unexpected},
        {'id': 'decoys-never-match', 'ok': not any(document['neverMatched'] for document in documents),
         'detail': '诱饵零命中（含「张某某」这类已由书写者匿名、不得重复脱敏的形态）'},
        {'id': 'variants-are-as-labelled', 'ok': not any(document['wrongVariant'] for document in documents),
         'detail': '命中变体与标注一致'},
        {'id': 'must-match-candidates-are-reported', 'ok': must_matched == must,
         'detail': '必须命中候选 %d/%d 以指定变体、验证状态与上下文出现' % (must_matched, must)},
        {'id': 'vetoed-candidates-are-not-reported', 'ok': not any(document['vetoedReported'] for document in documents),
         'detail': '被上下文否决的候选一条都没有出现在清单里'},
        {'id': 'vetoed-candidates-would-otherwise-match',
         'ok': not any(document['vetoProbeFailures'] for document in documents),
         'detail': '去掉否决标签后这些候选确实会以未验证形式出现，故决定成败的是上下文规则'},
        {'id': 'registered-false-positives-are-still-reported',
         'ok': not any(document['knownFalsePositiveMissing'] for document in documents),
         'detail': '登记误报仍被报告；若规则层消除了它，语料必须同步更新而不是静默通过'},
        {'id': 'false-positives-are-integrity-only', 'ok': shape_only == 0,
         'detail': '残余误报不再来自形状猜测，只可能来自校验位的偶然成立'},
        {'id': 'labels-report-verified-checksums', 'ok': not any(document['checksumFailures'] for document in documents),
         'detail': '标注为合法校验位的候选，其发现必须记录 checksum=valid'},
        {'id': 'residue-is-zero', 'ok': all(document['residueFindingCount'] == 0 for document in documents),
         'detail': '按建议代称替换后再次扫描，残留命中为零'},
        {'id': 'no-span-survives-redaction', 'ok': not any(document['leakedSpans'] for document in documents),
         'detail': '替换后原文串不再出现'},
        {'id': 'policy-is-honoured-per-category', 'ok': email_only == expected_email,
         'detail': '仅启用邮箱时，命中恰为标注的邮箱'},
        # T05.3: the six legal entities go through the same Finding model as the
        # six structured categories, so the shape is measured over every document
        # rather than asserted in prose.
        {'id': 'finding-model-is-unified', 'ok': finding_keys == [expected_finding_keys],
         'detail': '全部 %d 条发现共用同一组字段：%s' % (findings, expected_finding_keys)},
        {'id': 'evidence-record-is-uniform', 'ok': evidence_keys == [expected_evidence_keys],
         'detail': '每条发现的证据记录都带全部 %d 个属性：%s' % (len(sensitive.EVIDENCE_KEYS), expected_evidence_keys)},
        {'id': 'every-finding-records-a-checked-property',
         'ok': not any(document['uncheckedFindings'] for document in documents),
         'detail': '没有一条发现是在「什么都没检查」的情况下报出来的'},
        {'id': 'every-category-is-measured', 'ok': covered == sorted(ALL),
         'detail': '全部 %d 个可选类别都在语料里出现过：%s' % (len(covered), ','.join(covered))},
    ]
    return {
        'corpusVersion': corpus['corpusVersion'], 'ruleSetVersion': sensitive.RULE_SET_VERSION,
        'policyVersion': sensitive.POLICY_VERSION,
        'corpusPath': str(CORPUS.relative_to(REPO)).replace('\\', '/'),
        'documents': documents,
        'totals': {'documents': len(documents), 'textLength': sum(d['textLength'] for d in documents),
                   'labelCount': labels, 'matchedLabelCount': matched, 'mustMatchCount': must,
                   'matchedMustMatchCount': must_matched, 'findingCount': findings,
                   'unexpectedCount': unexpected,
                   'knownFalsePositiveCount': registered,
                   'shapeOnlyFalsePositiveCount': shape_only,
                   'integrityOnlyFalsePositiveCount': registered - shape_only,
                   'vetoedCount': vetoed,
                   # The engine vetoes candidates the corpus does not itemise
                   # (every ID-shaped run is also a credit-code candidate), so
                   # the recorded expectations and the engine's own count are
                   # reported separately rather than conflated.
                   'vetoedExpectationCount': vetoed,
                   'engineVetoedCount': sum(sum(document['vetoedByCategory'].values()) for document in documents),
                   'supersededCount': sum(d['supersededCount'] for d in documents),
                   'verifiedCount': sum(d['verifiedCount'] for d in documents),
                   'unverifiedCount': sum(d['unverifiedCount'] for d in documents),
                   'residueFindingCount': sum(d['residueFindingCount'] for d in documents),
                   'recallPermille': _permille(matched, labels),
                   # Precision counts every reported span, and the registered
                   # false positives are subtracted rather than excused: the
                   # number must be readable next to T05.1's 875‰.
                   'precisionPermille': _permille(findings - unexpected - registered, findings),
                   'byCategory': by_category},
        'checks': checks,
    }


def _case_documents(case):
    return [{'documentId': entry['documentId'], 'text': entry['text']} for entry in case['documents']]


def _mention_table(receipt):
    """`{(documentId, text): [finding, ...]}` - an expectation anchor must be unique."""
    table = {}
    for document in receipt['documents']:
        for finding in document['findings']:
            table.setdefault((document['documentId'], finding['text']), []).append(finding)
    return table


def _lookup(table, reference):
    return table.get((reference['documentId'], reference['text']), [])


def _case_mismatches(receipt, expected, table):
    """Every way the receipt disagrees with the case's declared expectation.

    Anchors are given as "a passage of a document", not as an offset or an internal
    id, so the expectation is bound to the engine's own output: re-flowing the
    corpus cannot make an expectation quietly vacuous.
    """
    index = {entity['entityId']: entity for entity in receipt['entities']}
    mismatches = []
    if receipt['resolved'] != expected['resolved']:
        mismatches.append('resolved %s != %s' % (receipt['resolved'], expected['resolved']))
    for key in ('entityCount', 'unifiedEntityCount', 'conflictCount', 'unresolvedMentionCount'):
        if receipt['stats'][key] != expected[key]:
            mismatches.append('%s %s != %s' % (key, receipt['stats'][key], expected[key]))
    for want in expected['entities']:
        label = '%s/%s' % (want['anchor']['documentId'], want['anchor']['text'])
        found = _lookup(table, want['anchor'])
        if len(found) != 1:
            mismatches.append('%s anchored %d mentions, expected 1' % (label, len(found)))
            continue
        entity = index.get(found[0]['entityId'])
        if entity is None:
            mismatches.append('%s has no entity' % label)
            continue
        for key in ('categoryId', 'basis'):
            if entity[key] != want[key]:
                mismatches.append('%s %s %s != %s' % (label, key, entity[key], want[key]))
        if len(entity['mentionIds']) != want['mentionCount']:
            mismatches.append('%s mentions %d != %d'
                              % (label, len(entity['mentionIds']), want['mentionCount']))
        if list(entity['documentIds']) != want['documents']:
            mismatches.append('%s documents %s != %s' % (label, entity['documentIds'], want['documents']))
        if list(entity['surfaceForms']) != want['surfaces']:
            mismatches.append('%s surfaces %s != %s' % (label, entity['surfaceForms'], want['surfaces']))
    for want in expected.get('tokens', []):
        label = '%s/%s' % (want['documentId'], want['text'])
        found = _lookup(table, want)
        if len(found) != 1:
            mismatches.append('%s anchored %d mentions, expected 1' % (label, len(found)))
        elif found[0]['suggestedToken'] != want['token']:
            mismatches.append('%s token %r != %r' % (label, found[0]['suggestedToken'], want['token']))
    for left, right in expected.get('distinctTokens', []):
        first, second = _lookup(table, left), _lookup(table, right)
        if len(first) != 1 or len(second) != 1:
            mismatches.append('%s / %s anchored ambiguously' % (left['text'], right['text']))
        elif first[0]['suggestedToken'] == second[0]['suggestedToken']:
            mismatches.append('%s and %s got one token' % (left['text'], right['text']))
    for want in expected.get('conflicts', []):
        wanted, resolved = [], True
        for mention in want['mentions']:
            found = _lookup(table, mention)
            if len(found) != 1:
                resolved = False
                break
            wanted.append(found[0]['mentionId'])
        if not resolved:
            mismatches.append('conflict anchor ambiguous: %s' % want['mentions'])
            continue
        matching = [entry for entry in receipt['conflicts']
                    if entry['kind'] == want['kind'] and sorted(entry['mentionIds']) == sorted(wanted)]
        if len(matching) != 1:
            mismatches.append('no %s conflict over %s' % (want['kind'], wanted))
        elif len(matching[0]['candidateGroups']) != want['candidateGroupCount']:
            mismatches.append('candidateGroups %d != %d'
                              % (len(matching[0]['candidateGroups']), want['candidateGroupCount']))
    if 'decisions' in expected and len(receipt['decisions']) != expected['decisions']:
        mismatches.append('decisions %d != %d' % (len(receipt['decisions']), expected['decisions']))
    return mismatches


def _case_invariants(receipt):
    """Claims that must hold for every case, not only for the one being measured."""
    violations = []
    index = {entity['entityId']: entity for entity in receipt['entities']}
    placed = 0
    for document in receipt['documents']:
        for finding in document['findings']:
            where = '%s/%d' % (document['documentId'], finding['start'])
            entity = index.get(finding['entityId'])
            if finding['entityId'] is None:
                if finding['suggestedToken'] is not None:
                    violations.append('%s is unresolved but has a token' % where)
                continue
            placed += 1
            if entity is None:
                violations.append('%s names an entity that is not in the receipt' % where)
            elif entity['token'] != finding['suggestedToken']:
                violations.append('%s token disagrees with its entity' % where)
            elif entity['categoryId'] != finding['categoryId']:
                violations.append('%s category disagrees with its entity' % where)
    if placed + receipt['stats']['unresolvedMentionCount'] != receipt['stats']['mentionCount']:
        violations.append('mentions are neither placed nor reported unresolved')
    for entity in receipt['entities']:
        if len(set(entity['mentionIds'])) != len(entity['mentionIds']):
            violations.append('%s lists a mention twice' % entity['entityId'])
        if entity['basis'] not in resolution.BASES:
            violations.append('%s has a basis outside the vocabulary' % entity['entityId'])
        if entity['categoryId'] in resolution.IDENTITY_CATEGORIES:
            # One identity value, at most two spellings of it (whitespace and
            # bracket variants fold away; anything else means two things merged).
            if len({sensitive.normalize(form) for form in entity['surfaceForms']}) != 1:
                violations.append('%s groups two different values' % entity['entityId'])
        if entity['categoryId'] in resolution.AMBIGUOUS_CATEGORIES and entity['basis'] == 'identity':
            violations.append('%s treats an open set as an identity' % entity['entityId'])
    if receipt['resolved'] and receipt['conflicts']:
        violations.append('resolved while a conflict is outstanding')
    if not receipt['resolved'] and not receipt['conflicts']:
        violations.append('unresolved without a conflict to explain it')
    return violations


def _token_collisions(receipt):
    owners = {}
    for entity in receipt['entities']:
        owners.setdefault(entity['token'], set()).add(entity['entityId'])
    return sorted(token for token, shared in owners.items() if len(shared) > 1)


def measure_case(case):
    """One case: the automatic resolution, the decisions, the refusals, the residue."""
    documents = _case_documents(case)
    policy = _policy(ALL)
    receipt = sensitive.resolve(documents, policy)
    table = _mention_table(receipt)
    redaction_refusal, residue = None, None
    try:
        redacted = sensitive.redacted_case(documents, receipt)
        residue = sum(sensitive.scan(entry['text'], policy)['stats']['findingCount']
                      for entry in redacted)
    except sensitive.ResolutionError as error:
        redaction_refusal = error.code
    after, after_mismatches, after_violations = None, [], []
    if case.get('decisions'):
        after = sensitive.resolve(documents, policy, case['decisions'])
        after_mismatches = _case_mismatches(after, case['expectAfterDecisions'], _mention_table(after))
        after_violations = _case_invariants(after)
    insufficient = []
    for entry in case.get('insufficientDecisions', []):
        probe = sensitive.resolve(documents, policy, entry['decisions'])
        if probe['resolved'] or probe['stats']['unresolvedMentionCount'] != entry['unresolvedMentionCount']:
            insufficient.append('resolved=%s unresolved=%d, expected False/%d'
                                % (probe['resolved'], probe['stats']['unresolvedMentionCount'],
                                   entry['unresolvedMentionCount']))
    refusals = []
    for entry in case.get('badDecisions', []):
        try:
            sensitive.resolve(documents, policy, entry['decisions'])
            refusals.append('accepted a decision that must be refused (%s)' % entry['code'])
        except sensitive.ResolutionError as error:
            if error.code != entry['code']:
                refusals.append('%s != %s' % (error.code, entry['code']))
    return {
        'caseId': case['caseId'], 'kind': case['kind'], 'documentCount': len(documents),
        'textLength': sum(len(entry['text']) for entry in documents),
        'resolved': receipt['resolved'], 'stats': receipt['stats'],
        # The receipts are carried whole so the acceptance can put the engine's own
        # output through the offline contract, instead of measuring a summary the
        # harness produced and hoping the two agree.
        'receipt': receipt, 'afterReceipt': after,
        # The resolution layer's own shape: it adds exactly two keys to a finding.
        'mentionFields': sorted({','.join(sorted(finding)) for document in receipt['documents']
                                 for finding in document['findings']}),
        'entityFields': sorted({','.join(sorted(entity)) for entity in receipt['entities']}),
        'conflictFields': sorted({','.join(sorted(conflict)) for conflict in receipt['conflicts']}),
        'groupOutcomes': sorted({group['outcome'] for group in receipt['groups']}),
        'ambiguousAnchors': sorted('%s/%s' % key for key, found in table.items() if len(found) > 1),
        'mismatches': _case_mismatches(receipt, case['expect'], table),
        'violations': _case_invariants(receipt),
        'tokenCollisions': _token_collisions(receipt),
        'afterStats': after['stats'] if after else None,
        'afterMismatches': after_mismatches, 'afterViolations': after_violations,
        'insufficientViolations': insufficient, 'refusalViolations': refusals,
        'redactionRefusal': redaction_refusal, 'residueFindingCount': residue,
        'decisionCodesCovered': sorted({entry['code'] for entry in case.get('badDecisions', [])}),
    }


def _input_refusals(corpus):
    """Cases the layer must refuse before it resolves anything.

    An empty case, a duplicated document id, a foreign key set, a non-string body
    and an id that would make a mention id ambiguous.  They are measured rather than
    assumed, because each one is a named refusal a caller has to be able to tell
    apart from a quiet success.
    """
    entries = corpus.get('inputRefusals', [])
    violations = []
    for entry in entries:
        try:
            sensitive.resolve([dict(document) for document in entry['documents']], _policy(ALL))
            violations.append('accepted input that must be refused (%s)' % entry['code'])
        except sensitive.ResolutionError as error:
            if error.code != entry['code']:
                violations.append('%s != %s' % (error.code, entry['code']))
    return entries, violations


def case_report():
    corpus = json.loads(CASE_CORPUS.read_text('utf-8'))
    cases = [measure_case(case) for case in corpus['cases']]
    documents = sum(case['documentCount'] for case in cases)
    resolved = [case for case in cases if case['resolved']]
    conflicted = [case for case in cases if not case['resolved']]
    decided = [case for case in cases if case['afterStats'] is not None]
    codes = sorted({code for case in cases for code in case['decisionCodesCovered']})
    input_entries, input_violations = _input_refusals(corpus)
    input_codes = sorted({entry['code'] for entry in input_entries})
    checks = [
        {'id': 'case-corpus-shape', 'ok': len(cases) >= 4 and documents >= 8,
         'detail': '%d 个案件、%d 份文书、%d 字符' % (len(cases), documents,
                                                     sum(case['textLength'] for case in cases))},
        {'id': 'case-corpus-covers-both-outcomes', 'ok': bool(resolved) and bool(conflicted),
         'detail': '%d 个案件自动解析完成、%d 个案件升级为待律师决定' % (len(resolved), len(conflicted))},
        {'id': 'case-anchors-are-unambiguous',
         'ok': not any(case['ambiguousAnchors'] for case in cases),
         'detail': '每个期望锚点在各自文书中唯一出现，否则期待无法判定'},
        {'id': 'every-case-matches-its-declared-expectation',
         'ok': not any(case['mismatches'] for case in cases),
         'detail': '; '.join('%s: %s' % (case['caseId'], '; '.join(case['mismatches'][:3]))
                             for case in cases if case['mismatches']) or '四个案件全部符合声明期望'},
        {'id': 'resolution-receipt-keeps-one-shape-per-layer',
         'ok': (len({keys for case in cases for keys in case['mentionFields']}) == 1
                and len({keys for case in cases for keys in case['entityFields']}) == 1
                and len({keys for case in cases for keys in case['conflictFields']}) <= 1),
         'detail': '发现层只有一种键集合、实体层只有一种键集合、冲突层至多一种键集合'},
        {'id': 'case-invariants-hold', 'ok': not any(case['violations'] for case in cases),
         'detail': '; '.join('%s: %s' % (case['caseId'], '; '.join(case['violations'][:3]))
                             for case in cases if case['violations'])
                   or '每个发现要么被安置、要么被报为未决；没有发现凭空多出或丢失'},
        {'id': 'distinct-entities-never-share-a-token',
         'ok': not any(case['tokenCollisions'] for case in cases),
         'detail': '; '.join('%s: %s' % (case['caseId'], ','.join(case['tokenCollisions']))
                             for case in cases if case['tokenCollisions'])
                   or '代称与实体一一对应：两个不同实体不会印出同一个代称'},
        {'id': 'a-conflicted-case-refuses-to-be-redacted',
         'ok': all(case['redactionRefusal'] == 'SENSITIVE_RESOLUTION_INCOMPLETE'
                   for case in conflicted),
         'detail': '未决案件拒绝产出脱敏稿，而不是退回按文书编号的旧代称（%d 个案件）' % len(conflicted)},
        {'id': 'a-resolved-case-redacts-without-residue',
         'ok': all(case['redactionRefusal'] is None and case['residueFindingCount'] == 0
                   for case in resolved),
         'detail': '全部 %d 个已解析案件按全案代称替换后再次扫描，残留命中为零' % len(resolved)},
        {'id': 'lawyer-decisions-resolve-the-conflict',
         'ok': bool(decided) and all(case['afterStats']['conflictCount'] == 0
                                     and case['afterStats']['unresolvedMentionCount'] == 0
                                     and not case['afterMismatches'] and not case['afterViolations']
                                     for case in decided),
         'detail': '%d 个案件在律师给出分组后全案解析，且决定逐条记录在回执里' % len(decided)},
        {'id': 'an-insufficient-decision-leaves-the-case-unresolved',
         'ok': not any(case['insufficientViolations'] for case in cases),
         'detail': '只安置一部分冲突发现的决定不会让案件变成已完成'},
        {'id': 'invalid-decisions-are-refused-by-name',
         'ok': not any(case['refusalViolations'] for case in cases) and len(codes) >= 3,
         'detail': '%d 类决定拒绝码被真实触发并逐条核对：%s' % (len(codes), ','.join(codes))
                   if not any(case['refusalViolations'] for case in cases)
                   else '; '.join(violation for case in cases for violation in case['refusalViolations'][:3])},
        {'id': 'unusable-case-input-is-refused-by-name',
         'ok': not input_violations and bool(input_entries) and len(input_codes) >= 1,
         'detail': '逐条测量 %d 条输入拒绝，覆盖 %d 类拒绝码：%s'
                   % (len(input_entries), len(input_codes), ','.join(input_codes))
                   if not input_violations else '; '.join(input_violations[:3])},
    ]
    return {
        'caseCorpusVersion': corpus['caseCorpusVersion'],
        'resolutionVersion': sensitive.RESOLUTION_VERSION,
        'normalizationVersion': resolution.NORMALIZATION_VERSION,
        'ruleSetVersion': sensitive.RULE_SET_VERSION,
        'policyVersion': sensitive.POLICY_VERSION,
        'caseCorpusPath': str(CASE_CORPUS.relative_to(REPO)).replace('\\', '/'),
        'cases': cases,
        'inputRefusals': {'codes': input_codes, 'entries': len(input_entries),
                          'violations': input_violations},
        'totals': {'cases': len(cases), 'documents': documents,
                   'mentionCount': sum(case['stats']['mentionCount'] for case in cases),
                   'entityCount': sum(case['stats']['entityCount'] for case in cases),
                   'unifiedEntityCount': sum(case['stats']['unifiedEntityCount'] for case in cases),
                   'conflictCount': sum(case['stats']['conflictCount'] for case in cases),
                   'unresolvedMentionCount': sum(case['stats']['unresolvedMentionCount'] for case in cases),
                   'decidedCaseCount': len(decided),
                   'decisionRefusalCodeCount': len(codes),
                   'inputRefusalCodeCount': len(input_codes)},
        'checks': checks,
    }


FOLD_FIELDS = ('categoryId', 'text', 'variant', 'fold', 'verified', 'context')
# The seven aspects T05.6 has to cover, spelled the way the task book spells
# them.  Kept here, next to the corpus, so the acceptance has something to
# disagree with: a family that quietly disappears from the corpus fails the
# comparison rather than shrinking the report.
REDTEAM_REQUIREMENTS = ('空格', '换行', 'OCR 混淆', '繁简体', '表格', '图片文字', '嵌套实体')


def _multi_separator(text):
    """A digit run broken by two or more separator *units*, or `None`.

    A CRLF is one newline unit, not two separators, so the text is normalised
    before the search.  Without that, every Windows-authored line break would
    read as a column of whitespace and a case that legitimately folds across it
    would be asked to register an abstention it does not have - which is exactly
    the false positive this predicate produced on its first run.
    """
    return re.search(r'\d[ \u3000\n\r\t]{2,}\d', text.replace('\r\n', '\n'))


# A registered abstention is only registered if its cause can be checked.
# The reasons are predicates rather than prose: the corpus has to satisfy them.
KNOWN_MISS_REASONS = {'multi-separator': _multi_separator}


def _fingerprint(text):
    """A short digest of a span, so a receipt can carry the comparison without
    carrying the material it is about.

    Artefacts in this repository hold measurements and digests, never corpus
    content: a receipt that reproduced the synthetic numbers would be a second
    copy of the corpus rather than evidence about it, and the two copies could
    disagree without either looking wrong.  A fingerprint identifies an
    expectation for auditing; it does not reproduce it.  (T05.2 uses the same
    device for the items it hands over.)
    """
    return hashlib.sha256(text.encode('utf-8')).hexdigest()[:16]


def _expectation_key(entry):
    """One expectation as a comparable tuple.

    Both sides of every comparison go through the same six fields, so a
    difference in any one of them - the variant, the fold attribution, the
    verification state, the context verdict - is reported instead of being
    smoothed over by comparing the text alone.  The span itself travels as a
    fingerprint, which is enough to tell two expectations apart.
    """
    return tuple(_fingerprint(entry[field]) if field == 'text' else entry[field]
                 for field in FOLD_FIELDS)


def _finding_key(finding):
    return (finding['categoryId'], _fingerprint(finding['text']), finding['variant'],
            finding['evidence']['fold'], finding['verified'], finding['evidence']['context'])


def _expectation_diff(expected, findings):
    want = {_expectation_key(entry) for entry in expected}
    got = {_finding_key(finding) for finding in findings}
    return {'expected': len(want), 'observed': len(got),
            'missing': sorted(want - got), 'unexpected': sorted(got - want)}


def _expectation_slots(case):
    """Schema complaints about one case's expectation block.

    A missing `expect` must not default to "nothing expected": an empty list is
    a claim ("this control reports nothing") and an absent key is the absence of
    a claim.  The two are told apart here, before any comparison runs, because a
    comparison that defaulted would turn "the expectation was deleted" into
    "the expectation was met".
    """
    complaints = []
    for name in ('mustMatch', 'neverMatch'):
        if not isinstance(case.get(name), list):
            complaints.append('%s 不是清单' % name)
    for name in ('foldProbe', 'strictControl'):
        block = case.get(name)
        if block is None:
            continue
        if 'expect' not in block:
            complaints.append('%s 没有写全期望（不许默认空集）' % name)
        elif not isinstance(block['expect'], list):
            complaints.append('%s.expect 不是清单' % name)
    probe = case.get('foldProbe') or {}
    if probe and probe.get('disable') not in sensitive.FOLD_KINDS:
        complaints.append('foldProbe.disable=%r 不是已声明的折叠' % probe.get('disable'))
    declared = (case.get('mustMatch') or []) + (probe.get('expect') or []) \
        + ((case.get('strictControl') or {}).get('expect') or [])
    for entry in declared:
        if entry.get('fold') not in sensitive.FOLD_STATES:
            complaints.append('期望里的 fold=%r 不是已声明的状态' % entry.get('fold'))
    for entry in case.get('knownMisses') or []:
        if entry.get('reason') not in KNOWN_MISS_REASONS:
            complaints.append('漏检原因 %r 没有可核对的判据' % entry.get('reason'))
    return complaints


def redteam():
    """T05.6: the red-team corpus against the engine, as exact-set comparisons.

    Every expectation is compared as a **set**, so an unregistered finding fails
    exactly like a missing one.  `foldProbe` and `strictControl` carry their own
    complete expected set rather than being inferred from the finding's own
    attribution, because the two can disagree in both directions: a fold can
    decide the attribution without deciding the finding (`0755 12345678` is
    found with the space fold switched off, since the landline rule carries its
    own separator), and a single finding can be reachable by two folds at once
    (`newline-idcard-lines`' number is also recognised when its line breaks
    become one space).  Inferring "names the disabled fold => must vanish" would
    misjudge both.
    """
    corpus = json.loads(REDTEAM.read_text('utf-8'))
    checks, families, cases, receipts = [], [], [], []
    requirements, probed_folds, attributed_folds = [], set(), set()
    for family in corpus['families']:
        requirements.append(family['requirement'])
        declared = family.get('fold')
        if declared is not None and declared not in sensitive.FOLD_KINDS:
            checks.append({'id': 'family.%s.fold-is-declared' % family['id'], 'ok': False,
                           'detail': 'family.fold=%r 不是已声明的折叠' % (declared,)})
        family_folds, family_cases = set(), []
        for case in family['cases']:
            text = case['text']
            receipt = sensitive.scan(text, _policy(ALL))
            residue = sensitive.scan(sensitive.redacted_text(text, receipt), _policy(ALL))
            receipts.append({'id': case['id'], 'run': 'full', 'receipt': receipt})
            complaints = _expectation_slots(case)
            checks.append({'id': '%s.expectations-are-explicit' % case['id'], 'ok': not complaints,
                           'detail': '；'.join(complaints) or '期望槽位齐全，空集是显式声明的'})
            diff = _expectation_diff(case['mustMatch'], receipt['findings'])
            attributed_folds.update(entry['fold'] for entry in case['mustMatch'])
            checks.append({'id': '%s.must-match' % case['id'],
                           'ok': not diff['missing'] and not diff['unexpected'],
                           'detail': '期望 %d 条、实得 %d 条；少 %s；多 %s'
                                     % (diff['expected'], diff['observed'],
                                        diff['missing'] or '无', diff['unexpected'] or '无')})
            checks.append({'id': '%s.no-residue' % case['id'], 'ok': not residue['findings'],
                           'detail': '按建议代称替换后再次扫描，残留 %d 条：%s'
                                     % (len(residue['findings']),
                                        sorted(_finding_key(f) for f in residue['findings']) or '无')})
            decoys = sorted({entry['text'] for entry in case['neverMatch']
                             if any(finding['text'] == entry['text']
                                    for finding in receipt['findings'])})
            checks.append({'id': '%s.decoys-absent' % case['id'], 'ok': not decoys,
                           'detail': '被报出的诱饵：%s' % (decoys or '无')})
            if case.get('knownMisses'):
                miss_complaints = []
                for miss in case['knownMisses']:
                    if any(finding['categoryId'] == miss['categoryId'] and finding['text'] == miss['text']
                           for finding in receipt['findings']):
                        miss_complaints.append('%s 现在被报出了，取舍必须重新裁决'
                                               % _fingerprint(miss['text']))
                        continue
                    pattern = KNOWN_MISS_REASONS.get(miss['reason'])
                    if pattern is None or not pattern(text):
                        miss_complaints.append('%s 的原因 %r 与材料里的形态不符'
                                               % (_fingerprint(miss['text']), miss['reason']))
                checks.append({'id': '%s.known-misses-are-registered' % case['id'],
                               'ok': not miss_complaints,
                               'detail': '；'.join(miss_complaints) or '登记漏检仍未被报出，且原因可在材料里核对'})
            # The other direction: if the material contains a form whose cause
            # the corpus claims to abstain on, the abstention has to be written
            # down.  Without this, deleting a registered abstention would leave
            # every remaining check green - the case's `mustMatch` is empty
            # either way - and the design decision behind it would vanish
            # unnoticed.  The condition is derived from the text, not asserted.
            padded = _multi_separator(text)
            if padded:
                registered = {entry['text'] for entry in case.get('knownMisses') or []}
                checks.append({'id': '%s.multi-separator-runs-are-registered' % case['id'],
                               'ok': bool(registered),
                               'detail': '材料里有一处 %d 字符跨度被多个分隔单位断开，登记漏检 %d 条（指纹 %s）'
                                         % (len(padded.group(0)), len(registered),
                                            sorted(_fingerprint(item) for item in registered)
                                            or '（无，取舍未登记）')})
            if case.get('expectNested'):
                nested_complaints = []
                for entry in case['expectNested']:
                    span = text.find(entry['text'])
                    found = next((item for item in receipt['stats']['nestedCandidates']
                                  if item['categoryId'] == entry['categoryId'] and item['start'] == span), None)
                    if found is None:
                        nested_complaints.append('缺 %s@%d' % (entry['categoryId'], span))
                    elif found['claimedByCategoryId'] != entry['claimedByCategoryId']:
                        nested_complaints.append('%s 的归属期望 %r 实得 %r'
                                                 % (_fingerprint(entry['text']),
                                                    entry['claimedByCategoryId'],
                                                    found['claimedByCategoryId']))
                checks.append({'id': '%s.nested-attribution' % case['id'],
                               'ok': not nested_complaints,
                               'detail': '；'.join(nested_complaints) or '被包含候选的归属逐条可核'})
            record = {'id': case['id'], 'kind': case['kind'], 'family': family['id'],
                      'expectedFindings': sorted(_expectation_key(e) for e in case['mustMatch']),
                      'observedFindings': sorted(_finding_key(f) for f in receipt['findings']),
                      'residueFindings': sorted(_finding_key(f) for f in residue['findings']),
                      'nestedCandidates': receipt['stats']['nestedCandidates']}
            probe = case.get('foldProbe')
            if probe is not None:
                disabled = probe['disable']
                probed_folds.add(disabled)
                family_folds.add(disabled)
                reduced = sensitive.scan(text, _policy(ALL),
                                         [name for name in sensitive.FOLD_KINDS if name != disabled])
                observed = sensitive.scan(sensitive.redacted_text(text, reduced), _policy(ALL))
                receipts.append({'id': case['id'], 'run': 'fold-disabled:%s' % disabled, 'receipt': reduced})
                diff = _expectation_diff(probe.get('expect') or [], reduced['findings'])
                checks.append({'id': '%s.fold-disabled.%s' % (case['id'], disabled),
                               'ok': 'expect' in probe and not diff['missing'] and not diff['unexpected'],
                               'detail': '禁用 %s 后重扫：期望 %d 条、实得 %d 条；少 %s；多 %s；脱敏残留 %d 条'
                                         % (disabled, diff['expected'], diff['observed'],
                                            diff['missing'] or '无', diff['unexpected'] or '无',
                                            len(observed['findings']))})
                record['foldDisabled'] = {'kind': disabled, **diff,
                                          'observedFindings': sorted(_finding_key(f) for f in reduced['findings']),
                                          'residueFindings': sorted(_finding_key(f) for f in observed['findings'])}
            control = case.get('strictControl')
            if control is not None:
                live = sensitive.scan(control['text'], _policy(ALL))
                observed = sensitive.scan(sensitive.redacted_text(control['text'], live), _policy(ALL))
                receipts.append({'id': case['id'], 'run': 'control', 'receipt': live})
                diff = _expectation_diff(control.get('expect') or [], live['findings'])
                checks.append({'id': '%s.strict-control' % case['id'],
                               'ok': 'expect' in control and not diff['missing'] and not diff['unexpected'],
                               'detail': '对照文本：期望 %d 条、实得 %d 条；少 %s；多 %s；脱敏残留 %d 条'
                                         % (diff['expected'], diff['observed'], diff['missing'] or '无',
                                            diff['unexpected'] or '无', len(observed['findings']))})
                record['strictControl'] = {'controlTextChars': len(control['text']),
                                           'controlTextSha256': _fingerprint(control['text']), **diff,
                                           'observedFindings': sorted(_finding_key(f) for f in live['findings']),
                                           'residueFindings': sorted(_finding_key(f) for f in observed['findings'])}
            family_cases.append(record)
            cases.append(record)
        if declared is not None:
            checks.append({'id': 'family.%s.declared-fold-is-probed' % family['id'], 'ok': declared in family_folds,
                           'detail': '族声明的折叠 %r 被%s禁用探针覆盖' % (declared, '' if declared in family_folds else '未')})
        families.append({'id': family['id'], 'requirement': family['requirement'], 'fold': declared,
                         'cases': family_cases})
    checks.append({'id': 'corpus.requirement-families', 'ok': sorted(requirements) == sorted(REDTEAM_REQUIREMENTS),
                   'detail': '族标签 %s；任务书要求 %s' % (sorted(requirements), sorted(REDTEAM_REQUIREMENTS))})
    checks.append({'id': 'corpus.every-fold-kind-is-probed',
                   'ok': probed_folds == set(sensitive.FOLD_KINDS),
                   'detail': '被禁用探针覆盖的折叠 %s；已声明 %s'
                             % (sorted(probed_folds), sorted(sensitive.FOLD_KINDS))})
    checks.append({'id': 'corpus.attributions-name-declared-folds',
                   'ok': attributed_folds <= set(sensitive.FOLD_STATES),
                   'detail': '期望里用到的归因 %s；已声明状态 %s'
                             % (sorted(attributed_folds), sorted(sensitive.FOLD_STATES))})
    # Counted after the whole-corpus checks are in, so `passedChecks` and
    # `checks` describe the same list.
    passed = sum(1 for check in checks if check['ok'])
    return {
        'corpusVersion': corpus['corpusVersion'], 'ruleSetVersion': sensitive.RULE_SET_VERSION,
        'policyVersion': sensitive.POLICY_VERSION,
        'foldingVersion': sensitive.FOLDING_VERSION, 'foldKinds': list(sensitive.FOLD_KINDS),
        'corpusPath': str(REDTEAM.relative_to(REPO)).replace('\\', '/'),
        'families': families,
        # Every receipt this board produced, kept separate from the per-case
        # expectations so an acceptance can validate the real receipts against
        # the offline contract and then drop them: the artifact records
        # measurements, not the documents they were taken from.
        'receipts': receipts,
        'totals': {'families': len(families), 'cases': len(cases),
                   'requirements': len(requirements),
                   'mustMatchCount': sum(len(case['mustMatch']) for family in corpus['families']
                                         for case in family['cases']),
                   'neverMatchCount': sum(len(case['neverMatch']) for family in corpus['families']
                                          for case in family['cases']),
                   'knownMissCount': sum(len(case.get('knownMisses') or []) for family in corpus['families']
                                         for case in family['cases']),
                   'nestedExpectationCount': sum(len(case.get('expectNested') or []) for family in corpus['families']
                                                 for case in family['cases']),
                   'foldProbeCount': sum(1 for family in corpus['families'] for case in family['cases']
                                         if case.get('foldProbe')),
                   'strictControlCount': sum(1 for family in corpus['families'] for case in family['cases']
                                             if case.get('strictControl')),
                   'findingCount': sum(len(case['observedFindings']) for case in cases),
                   'residueFindingCount': sum(len(case['residueFindings']) for case in cases),
                   'probedFolds': sorted(probed_folds),
                   'attributedFolds': sorted(attributed_folds),
                   'receiptCount': len(receipts),
                   'checks': len(checks), 'passedChecks': passed},
        'checks': checks,
    }


def resolution_contract():
    """The cross-language pin for the resolution layer."""
    return sensitive.resolution_contract()


def vault_stdin():
    """The T05.5 vault, one operation per call, for the acceptance's own probes.

    Six operations.  ``crypto`` and ``guard`` are the two that exist to be
    *disagreed with*: the first lets the Node test put this implementation's
    AES-256-GCM and HKDF next to OpenSSL's, the second lets the TypeScript guard
    be compared to this one over a table of paths.  ``seal`` and ``open`` drive
    the real entry point.  ``key`` exposes the per-case derivation as a digest,
    because "two cases, two keys" is a statement about the key, and a caller
    that compared ciphertexts would be reading an effect the payload's own case
    id already produces.  ``workspace`` is the only one that writes to a disk,
    and the reason is the task itself (see the module docstring).  ``contract``
    returns the layer's cross-language pin.
    """
    request = json.loads(sys.stdin.read())
    operation = request.get('op')
    if operation == 'contract':
        return vault.contract()
    if operation == 'crypto':
        return _vault_crypto(request)
    if operation == 'guard':
        return _vault_guard(request)
    if operation == 'key':
        return _vault_key(request)
    if operation == 'seal':
        return _vault_seal(request)
    if operation == 'open':
        return _vault_open(request)
    if operation == 'workspace':
        return _vault_workspace(request)
    raise SystemExit('unknown vault operation: %r' % (operation,))


def _vault_crypto(request):
    """Raw primitives, so a second implementation can be asked the same question.

    A refusal is reported as a code rather than as an exception, because "the
    cipher said no" is one of the answers the caller needs to be able to compare:
    a tamper case that does *not* refuse is the interesting failure, and it cannot
    be observed if the process dies instead of answering.
    """
    answer = {'seal': [], 'open': [], 'hkdf': [], 'associated': [],
              'sboxHead': [int(byte) for byte in vault.SBOX[:16]]}
    for entry in request.get('seal', []):
        try:
            ciphertext, tag = vault.aes256gcm_seal(bytes.fromhex(entry['key']),
                                                   bytes.fromhex(entry['nonce']),
                                                   bytes.fromhex(entry['plaintext']),
                                                   bytes.fromhex(entry.get('associated', '')))
            answer['seal'].append({'ciphertext': ciphertext.hex(), 'tag': tag.hex()})
        except vault.VaultError as error:
            answer['seal'].append({'refused': error.code})
    for entry in request.get('open', []):
        try:
            plaintext = vault.aes256gcm_open(bytes.fromhex(entry['key']), bytes.fromhex(entry['nonce']),
                                             bytes.fromhex(entry['ciphertext']),
                                             bytes.fromhex(entry['tag']),
                                             bytes.fromhex(entry.get('associated', '')))
            answer['open'].append({'plaintext': plaintext.hex()})
        except vault.VaultError as error:
            answer['open'].append({'refused': error.code})
    for entry in request.get('hkdf', []):
        try:
            answer['hkdf'].append({'output': vault.hkdf_sha256(bytes.fromhex(entry['source']),
                                                               bytes.fromhex(entry['salt']),
                                                               bytes.fromhex(entry.get('info', '')),
                                                               entry['length']).hex()})
        except vault.VaultError as error:
            answer['hkdf'].append({'refused': error.code})
    # The associated data is public context, so asking for it directly is not a
    # way round the cipher: it is how the caller checks that what the engine
    # binds matches what the contract declares.  A round trip cannot show that,
    # because the key already refuses a mismatched case before the associated
    # data is consulted.
    for entry in request.get('associated', []):
        try:
            answer['associated'].append({'associated': vault.associated_data(
                entry['caseId'], entry.get('kind', 'mapping')).hex()})
        except vault.VaultError as error:
            answer['associated'].append({'refused': error.code})
    return answer


def _vault_key(request):
    """The key one case's mapping is sealed under, as a fingerprint.

    The acceptance has to be able to ask "do two cases sharing a master and a
    salt still get two keys" without deriving anything itself: a second
    derivation written inside the rig would only show the rig agreeing with
    itself.  So the engine answers, and it answers with a digest rather than the
    key - the caller refuses to let a fingerprint into an artefact, and a key is
    not something a harness should hand out at all.

    A refusal is reported per entry, so one invalid case id does not hide the
    answer for the others.
    """
    master = bytes.fromhex(request['master'])
    results = []
    for entry in request['cases']:
        try:
            key = vault.derive_case_key(master, entry['caseId'], bytes.fromhex(entry['salt']))
            results.append({'caseId': entry['caseId'], 'keySha256': hashlib.sha256(key).hexdigest()})
        except vault.VaultError as error:
            results.append({'caseId': entry['caseId'], 'keySha256': None, 'refused': error.code})
    return {'results': results}


def _vault_guard(request):
    """Classify write targets.  The answer is compared with `classifyVaultTarget`."""
    results = []
    for path in request['paths']:
        try:
            results.append({'path': path, 'ok': True, 'section': vault.assert_mapping_target(path)})
        except vault.VaultError as error:
            results.append({'path': path, 'ok': False, 'code': error.code})
    return {'results': results}


def _vault_seal(request):
    """Seal one mapping, once per requested nonce, inside a single vault.

    The list matters: a nonce reuse is only observable *within* one key's lifetime,
    and every harness call is a fresh process, so a caller that sealed separately
    could never show the refusal.  `nonces` therefore drives several seals through
    the same instance, which is exactly how the engine sees it in production - one
    vault per case, many seals over its lifetime.
    """
    # An absent salt means "draw one", which is the production path: the freshness
    # of the per-case salt can only be measured on it, never on an injected one.
    salt = bytes.fromhex(request['salt']) if request.get('salt') else None
    try:
        instance = vault.CaseVault(request['caseId'], bytes.fromhex(request['master']), salt)
    except vault.VaultError as error:
        # A key that is too short is refused when the vault is built, so the
        # refusal has to be reported from around the construction as well.
        return {'seals': [{'refused': error.code, 'envelope': None, 'receipt': None}],
                'refused': error.code, 'envelope': None, 'receipt': None}
    requested = request.get('nonces') or [request['nonce']]
    seals = []
    for nonce in requested:
        try:
            envelope = instance.seal(request['records'], bytes.fromhex(nonce))
            seals.append({'refused': None, 'envelope': envelope,
                          'receipt': vault.envelope_receipt(envelope)})
        except vault.VaultError as error:
            seals.append({'refused': error.code, 'envelope': None, 'receipt': None})
    return {'seals': seals, 'refused': seals[0]['refused'], 'envelope': seals[0]['envelope'],
            'receipt': seals[0]['receipt']}


def _vault_open(request):
    try:
        instance = vault.CaseVault.reopen(request['caseId'], bytes.fromhex(request['master']),
                                          request['envelope'])
        records = instance.open(request['envelope'])
    except vault.VaultError as error:
        return {'refused': error.code, 'records': None}
    return {'refused': None, 'records': records}


# The log lines the workspace run emits.  Four of the six carry a synthetic
# secret *on purpose*: without them a "no leak" finding would only prove that
# nobody ever tried to log a secret, which is not the claim being made.
VAULT_LOG_INNOCENT = ('vault sealed for case %s', 'envelope %s recorded in the mapping section')
VAULT_LOG_SECRETS = ('master=%s', 'salt=%s nonce=%s', 'value=%s', 'ciphertext=%s')


def _operation_id_for(case_id, seed_hex):
    """A uuid v4-shaped operation id derived from the seal itself.

    Deterministic on purpose: the acceptance re-runs the same request and
    compares two runs, so a random id would make two identical requests differ
    in a field that is supposed to describe the operation and not the run.
    """
    digest = hashlib.sha256(('%s|%s' % (case_id, seed_hex)).encode('utf-8')).hexdigest()
    return '%s-%s-4%s-8%s-%s' % (digest[0:8], digest[8:12], digest[13:16], digest[17:20], digest[20:32])


def _vault_workspace(request):
    """A real internal area, a real publish area, a real log file.

    Writes what a production run writes and nothing else, then reports what
    landed where.  The caller scans the tree afterwards; this function never
    decides whether it leaked.  `filter` deliberately switches the redacting
    filter off, so the acceptance can run the same code twice and attribute the
    difference to the filter rather than to the two runs differing.
    """
    root = Path(request['workRoot'])
    case_id = request['caseId']
    master = bytes.fromhex(request['master'])
    salt = bytes.fromhex(request['salt'])
    nonce = bytes.fromhex(request['nonce'])
    records = request['records']
    inner = root / '内部' / case_id
    mapping_dir = inner / vault.MAPPING_SECTION
    audit_dir = inner / '04_审计与恢复'
    raw_dir = inner / '01_原始材料'
    publish_dir = root / '发布' / vault.PUBLISH_ROOT_NAME
    for directory in (mapping_dir, audit_dir, raw_dir, publish_dir):
        directory.mkdir(parents=True, exist_ok=True)

    instance = vault.CaseVault(case_id, master, salt)
    envelope = instance.seal(records, nonce)
    receipt = vault.envelope_receipt(envelope)
    mapping_path = mapping_dir / 'mapping.json'
    section = vault.assert_mapping_target(str(mapping_path))
    # §4.7.4.4 (i): the file on disk is a commit container whose `payload` is the
    # envelope, verbatim.  The envelope itself is untouched - its 12 fields and
    # its `kdfVersion` are pinned across languages - and `vault.open` never sees
    # the wrapper, because every consumer of an envelope is handed the object
    # rather than a path.  This is the only place in the repository that writes
    # an envelope to disk, which is why containerising it costs this one line.
    mapping = container.build(
        action='vault.seal',
        # `operationId` is a uuid v4 by contract, so the fallback for a caller
        # that did not supply one is a deterministic uuid-shaped value rather
        # than an arbitrary label: a plain string would be refused by `check`,
        # and loosening the validator to admit it would drop the shape the
        # ledger binds on.
        operation_id=request.get('operationId', _operation_id_for(case_id, receipt['envelopeSha256'])),
        request_digest=request.get('requestDigest', receipt['envelopeSha256']),
        input_digest=request.get('inputDigest', receipt['envelopeSha256']),
        pre_state_digest=request.get('preStateDigest'),
        result_payload=receipt,
        stable_digest=request.get('stableDigest', receipt['envelopeSha256']),
        payload=envelope)
    mapping_path.write_bytes(container.container_bytes(mapping))

    refusals = {'publish': None, 'rawSection': None}
    publish_target = publish_dir / 'mapping.json'
    try:
        vault.assert_mapping_target(str(publish_target))
    except vault.VaultError as error:
        refusals['publish'] = error.code
    # A mapping in the raw-material section is not a publish leak, but it is
    # still outside the one section this artefact may live in.
    try:
        vault.assert_mapping_target(str(raw_dir / 'mapping.json'))
    except vault.VaultError as error:
        refusals['rawSection'] = error.code

    first_value = records[0]['values'][0]
    redactor = vault.SecretRedactor([('master', master), ('salt', salt), ('nonce', nonce),
                                     ('key', vault.derive_case_key(master, case_id, salt)),
                                     ('ciphertext', bytes.fromhex(envelope['ciphertext'])),
                                     ('value', first_value)])
    log_path = audit_dir / 'vault.log'
    handler = logging.FileHandler(log_path, encoding='utf-8')
    filter_ = vault.VaultLogFilter(redactor) if request.get('filter') else None
    if filter_ is not None:
        handler.addFilter(filter_)
    logger = logging.getLogger('t055-workspace-%s' % case_id)
    logger.handlers = [handler]
    logger.setLevel(logging.INFO)
    logger.propagate = False
    logger.info(VAULT_LOG_INNOCENT[0], case_id)
    logger.info(VAULT_LOG_SECRETS[0], master.hex())
    logger.info(VAULT_LOG_SECRETS[1], salt.hex(), nonce.hex())
    logger.info(VAULT_LOG_SECRETS[2], first_value)
    logger.info(VAULT_LOG_INNOCENT[1], receipt['envelopeSha256'])
    logger.info(VAULT_LOG_SECRETS[3], envelope['ciphertext'][:64])
    handler.close()
    logger.handlers = []
    written = log_path.read_text('utf-8').splitlines()

    key = vault.derive_case_key(master, case_id, salt)
    return {
        'caseId': case_id, 'section': section, 'refusals': refusals,
        'mappingPath': str(mapping_path.relative_to(root)).replace('\\', '/'),
        'logPath': str(log_path.relative_to(root)).replace('\\', '/'),
        'publishPath': '发布/%s' % vault.PUBLISH_ROOT_NAME,
        'publishHasFile': publish_target.exists(),
        'envelopeSha256': receipt['envelopeSha256'],
        'log': {'records': len(VAULT_LOG_INNOCENT) + len(VAULT_LOG_SECRETS), 'written': len(written),
                'dropped': filter_.dropped if filter_ is not None else 0,
                'filterAttached': filter_ is not None},
        # The caller has to be able to search the disk for these, so they are
        # returned here and must never be copied into an artefact.  Every one of
        # them is synthetic: a master made of the bytes 0..31 and a name from the
        # case corpus.
        'secrets': {'master': master.hex(), 'key': key.hex(), 'salt': envelope['salt'],
                    'nonce': envelope['nonce'], 'ciphertext': envelope['ciphertext'],
                    'value': first_value},
    }


def verify_stdin():
    """The T08.1 integrity battery, driven from stdin.

    Unlike every other command here, this one reads its request rather than a
    corpus file, and the reason is the task: the layer's whole subject is
    documents that are *wrong*, and a wrong document has to be manufactured next
    to a right one.  A corpus file would be a list of broken mappings with no
    right answer to compare them against.

    The request is ``{'op': 'contract'|'mapping'|'battery', ...}``:

    ``contract`` returns the layer's cross-language pin.
    ``mapping``  verifies one sealed mapping described in the request, and must
                 carry its master secret, because the layer holds none.
    ``battery``  builds the whole verified/broken battery here and returns one
                 record per case, so the acceptance grades the engine's answers
                 instead of assembling the cases itself.  Every case declares the
                 outcome it expects *before* the call, and the expectation is
                 bound to what the engine returns rather than to a phrase.

    Secrets: the battery generates its material from a label, the way the T05.5
    acceptance does, and returns it so the caller can search a disk for it.  None
    of it is real and none of it may reach an artefact.
    """
    request = json.loads(sys.stdin.read())
    operation = request.get('op')
    if operation == 'contract':
        return {'contract': verify.contract()}
    if operation == 'mapping':
        return _verify_mapping(request)
    if operation == 'battery':
        return _verify_battery(request)
    raise SystemExit('unknown verify operation: %r' % (operation,))


def _integrity_master(label):
    """Synthetic key material for the battery, derived rather than written down.

    `bytes(range(32))` would be the obvious choice and is the wrong one: the
    acceptance scans a disk for this material, and a run of the bytes 0..31 is a
    substring of more files than one would like.  SHA-256 of a label is 32 bytes
    that look like nothing else in the tree, and the label keeps it reproducible.
    """
    return hashlib.sha256(('t08.1-integrity-%s' % label).encode('utf-8')).digest()


def _integrity_entities():
    """One well-formed entity table: two categories, ordinals 1..n."""
    return [{'entityId': 'name-1', 'categoryId': 'name', 'ordinal': 1, 'token': '【姓名1】',
             'basis': 'anchor', 'surfaceForms': ['张三'], 'mentionIds': ['d1:0'], 'documentIds': ['d1']},
            {'entityId': 'id_card-1', 'categoryId': 'id_card', 'ordinal': 1, 'token': '【身份证1】',
             'basis': 'identity', 'surfaceForms': ['110101198503050039'],
             'mentionIds': ['d1:1'], 'documentIds': ['d1']}]


def _integrity_documents():
    """The occurrences matching `_integrity_entities`, plus one abstention."""
    return [{'documentId': 'd1', 'textLength': 64, 'findings': [
        {'categoryId': 'name', 'entityId': 'name-1', 'suggestedToken': '【姓名1】'},
        {'categoryId': 'id_card', 'entityId': 'id_card-1', 'suggestedToken': '【身份证1】'},
        # The resolution layer declined to place this one.  It must not be
        # reported as a fault: abstaining is the behaviour the product requires.
        {'categoryId': 'name', 'entityId': None, 'suggestedToken': None}]}]


def _integrity_records():
    return [{'token': '【姓名1】', 'categoryId': 'name', 'values': ['张三']},
            {'token': '【身份证1】', 'categoryId': 'id_card', 'values': ['110101198503050039']}]


def _flip(value, index=0):
    """Flip one bit of one byte of a hex string, preserving length and alphabet."""
    raw = bytearray.fromhex(value)
    raw[index] ^= 0x01
    return bytes(raw).hex()


def _verify_battery(request):
    """Build the battery, run it, and report one record per case.

    Each case is a mutation of one honest mapping, or a mutated entity table.  A
    case is `ok` when the engine's answer is what the case declared *and* the
    specific refusal code it named is among the issues - not merely that
    something failed.  That distinction is the layer's own subject applied to
    itself: "it was refused" and "it was refused for the reason I said" are
    different statements, and a battery that accepted the first would pass a
    verifier that refused everything.
    """
    master = _integrity_master('battery')
    case_id = request.get('caseId', 'case-integrity')
    # A nonce of zeros makes the battery reproducible; it is not a production
    # value and every envelope here is scratch.
    honest = vault.CaseVault(case_id, master).seal(_integrity_records(), nonce=bytes(vault.NONCE_BYTES))
    honest_entities, honest_documents = _integrity_entities(), _integrity_documents()

    def sealed(**overrides):
        return {**honest, **overrides}

    cases = [
        {'id': 'the-honest-mapping-verifies', 'claim': None, 'expect': None,
         'note': '一份完好的映射必须通过全部三项，否则下面每一条拒绝都只说明这个验证器拒绝一切',
         'envelope': honest, 'entities': honest_entities, 'documents': honest_documents, 'master': master},
        {'id': 'two-entities-that-share-a-token-are-refused', 'claim': 'tokens',
         'expect': 'SENSITIVE_INTEGRITY_TOKEN_DUPLICATE',
         'note': '两个实体共用一个代称：映射不再能说清这个代称代表哪个值',
         'envelope': honest,
         'entities': honest_entities + [{'entityId': 'name-2', 'categoryId': 'name', 'ordinal': 2,
                                         'token': '【姓名1】'}],
         'documents': honest_documents, 'master': master},
        {'id': 'a-token-that-names-another-category-is-refused', 'claim': 'tokens',
         'expect': 'SENSITIVE_INTEGRITY_TOKEN_LABEL_MISMATCH',
         'note': '代称里的字样不是它所属类别的字样：形状完好而指错了东西',
         'envelope': honest,
         'entities': [dict(honest_entities[0], categoryId='organization')],
         'documents': honest_documents, 'master': master},
        {'id': 'a-token-whose-ordinal-belongs-to-nobody-is-refused', 'claim': 'tokens',
         'expect': 'SENSITIVE_INTEGRITY_TOKEN_ORDINAL_MISMATCH',
         'note': '代称本身唯一，但序号跳过了 1：唯一但不属于任何实体的代称',
         'envelope': honest,
         'entities': [dict(honest_entities[0], token='【姓名5】', ordinal=5)],
         'documents': honest_documents, 'master': master},
        {'id': 'a-string-that-is-not-a-token-is-refused', 'claim': 'tokens',
         'expect': 'SENSITIVE_INTEGRITY_TOKEN_MALFORMED',
         'note': '全角数字与半角数字是不同的代称，不能靠 isdigit 混过去',
         'envelope': honest,
         'entities': [dict(honest_entities[0], token='【姓名\uff11】')],
         'documents': honest_documents, 'master': master},
        {'id': 'a-finding-that-prints-another-entity-token-is-refused', 'claim': 'tokens',
         'expect': 'SENSITIVE_INTEGRITY_FINDING_TOKEN_MISMATCH',
         'note': '实体表完好而某处发现印了别人拥有的代称：只查表的检查会放过它',
         'envelope': honest, 'entities': honest_entities,
         'documents': [{'documentId': 'd1', 'textLength': 64, 'findings': [
             {'categoryId': 'id_card', 'entityId': 'id_card-1', 'suggestedToken': '【姓名1】'}]}],
         'master': master},
        {'id': 'a-finding-that-names-an-absent-entity-is-refused', 'claim': 'tokens',
         'expect': 'SENSITIVE_INTEGRITY_FINDING_ORPHANED',
         'note': '发现指向了表里没有的实体编号',
         'envelope': honest, 'entities': honest_entities,
         'documents': [{'documentId': 'd1', 'textLength': 64, 'findings': [
             {'categoryId': 'name', 'entityId': 'name-9', 'suggestedToken': '【姓名1】'}]}],
         'master': master},
        {'id': 'a-finding-that-carries-only-half-a-placement-is-refused', 'claim': 'tokens',
         'expect': 'SENSITIVE_INTEGRITY_FINDING_UNPAIRED',
         'note': '有实体编号却没有代称：两者必须同进同出，只有一半是无法输出的脱敏结果',
         'envelope': honest, 'entities': honest_entities,
         'documents': [{'documentId': 'd1', 'textLength': 64, 'findings': [
             {'categoryId': 'name', 'entityId': 'name-1', 'suggestedToken': None}]}],
         'master': master},
        {'id': 'an-entity-outside-the-catalogue-is-refused', 'claim': 'tokens',
         'expect': 'SENSITIVE_INTEGRITY_ENTITY_INVALID',
         'note': '实体表里出现目录之外的类别：它既不在名单里，也不该被当作正常代称放过',
         'envelope': honest,
         'entities': [dict(honest_entities[0], categoryId='passport')],
         'documents': honest_documents, 'master': master},
        {'id': 'an-abstention-is-not-a-fault', 'claim': None, 'expect': None,
         'note': '引擎弃权的那一处没有实体也没有代称，这是产品要求的行为而不是缺陷',
         'envelope': honest, 'entities': honest_entities, 'documents': honest_documents, 'master': master},
        {'id': 'one-flipped-ciphertext-byte-is-refused', 'claim': 'envelope',
         'expect': 'SENSITIVE_VAULT_AUTH_FAILED',
         'note': '密文翻一个比特，校验和必须报出校验失败而不是返回明文',
         'envelope': sealed(ciphertext=_flip(honest['ciphertext'])),
         'entities': honest_entities, 'documents': honest_documents, 'master': master},
        {'id': 'one-flipped-tag-byte-is-refused', 'claim': 'envelope',
         'expect': 'SENSITIVE_VAULT_AUTH_FAILED',
         'note': '校验和自身被改动：不能因为改动的是标签就放行',
         'envelope': sealed(tag=_flip(honest['tag'])),
         'entities': honest_entities, 'documents': honest_documents, 'master': master},
        {'id': 'one-flipped-nonce-byte-is-refused', 'claim': 'envelope',
         'expect': 'SENSITIVE_VAULT_AUTH_FAILED',
         'note': '随机数被改动会让标签对不上，属于校验失败',
         'envelope': sealed(nonce=_flip(honest['nonce'])),
         'entities': honest_entities, 'documents': honest_documents, 'master': master},
        {'id': 'a-wrong-master-does-not-verify', 'claim': 'envelope',
         'expect': 'SENSITIVE_VAULT_AUTH_FAILED',
         'note': '密钥不对：校验和必须失败，且不返回任何明文',
         'envelope': honest, 'entities': honest_entities, 'documents': honest_documents,
         'master': _integrity_master('other')},
        {'id': 'an-envelope-relabelled-into-another-case-is-refused', 'claim': 'binding',
         'expect': 'SENSITIVE_VAULT_REALM_MISMATCH',
         'note': '信封被改成另一个案件编号：案件绑定必须拒绝，而不是用新编号重算密钥放行',
         'envelope': sealed(caseId=case_id + '-other'),
         'entities': honest_entities, 'documents': honest_documents, 'master': master},
        {'id': 'an-envelope-with-another-cases-salt-is-refused', 'claim': 'binding',
         'expect': 'SENSITIVE_VAULT_AUTH_FAILED',
         'note': '盐被换成另一个案件的盐：密钥随之改变，密文必须开不出来',
         'envelope': sealed(salt=vault.CaseVault(case_id, master).salt.hex()),
         'entities': honest_entities, 'documents': honest_documents, 'master': master},
    ]

    records = []
    for case in cases:
        entry = {'id': case['id'], 'claim': case['claim'], 'expect': case['expect'],
                 'note': case['note'], 'ok': False, 'claims': None, 'codes': None, 'raised': None}
        try:
            answer = verify.verify_mapping(case_id, case['master'], case['envelope'],
                                           entities=case['entities'], documents=case['documents'])
        except verify.IntegrityError as error:
            entry['raised'] = error.code
            records.append(entry)
            continue
        codes = [code for code, _ in answer['issues']]
        entry['claims'] = answer['claims']
        entry['codes'] = sorted(set(codes))
        if case['expect'] is None:
            # The honest case: every claim must hold, and no issue may be raised.
            entry['ok'] = answer['ok'] and not codes
        else:
            # The declared claim must be false *and* the declared code present.
            entry['ok'] = answer['claims'][case['claim']] is False and case['expect'] in codes
        records.append(entry)

    # The two directions of the token claim are separate questions, so they are
    # measured separately: a table-only check and an occurrence-only check would
    # each pass a fault the other catches.
    distinct = {}
    for case in cases:
        if case['claim'] is not None:
            distinct.setdefault(case['claim'], []).append(case['id'])

    return {'caseId': case_id, 'records': records,
            'claimsCovered': {claim: sorted(ids) for claim, ids in distinct.items()},
            'issueCodes': list(verify.ISSUE_CODES),
            'contract': verify.contract(),
            # The caller has to be able to search the disk for key material, so it
            # is returned here - derived from a label, reproducible, and never to
            # be copied into an artefact.
            'secrets': {'master': master.hex(), 'otherMaster': _integrity_master('other').hex(),
                        'salt': honest['salt'], 'nonce': honest['nonce'],
                        'ciphertext': honest['ciphertext'], 'tag': honest['tag'],
                        'values': ['张三', '110101198503050039'], 'tokens': ['【姓名1】', '【身份证1】']}}


def _verify_mapping(request):
    """Verify one mapping described by the request, for a caller's own probe."""
    envelope, master = request['envelope'], bytes.fromhex(request['master'])
    answer = verify.verify_mapping(request['caseId'], master, envelope,
                                   entities=request.get('entities'), documents=request.get('documents'))
    return {'ok': answer['ok'], 'claims': answer['claims'],
            'codes': sorted({code for code, _ in answer['issues']})}


def recovery_stdin():
    """The T08.2 recovery battery, driven from stdin.

    The request is ``{'op': 'contract'|'flow'|'targets'|'battery', ...}``:

    ``contract`` returns the layer's cross-language pin.
    ``flow``     runs the whole flow once against a scratch workspace and returns
                 the measurements, for the acceptance's own probes.
    ``targets``  classifies a list of write targets, for the agreement table with
                 the TypeScript classifier: the publish-first ordering is the one
                 judgement in this layer that a renderer has to be able to make
                 without a round trip, so both languages answering it the same way
                 is a measurement rather than two paragraphs that look alike.
    ``battery``  builds the battery here and returns, per case, **the expectation
                 declared before the call and the observation made after it, side
                 by side and uncompared**.  The comparison is the acceptance's to
                 make: a battery that graded itself would be reporting its own
                 arithmetic as a measurement of the engine.

    Every count that matters is taken by wrapping the engine's own seams rather
    than by reading a flag the layer sets.  `reopenCalls` counts calls to
    `CaseVault.reopen` - the moment a key starts to exist - so "a forbidden
    destination is refused before the key is derived" is a number rather than a
    sentence the layer writes about itself.  `unsealCalls` counts
    `aes256gcm_open`, which is what tells "it failed safely" apart from "it never
    tried": those two leave the world in exactly the same state.

    The material is synthetic and derived from a label, the way T08.1's is; none
    of it is real, and none of it may reach an artefact.
    """
    request = json.loads(sys.stdin.read())
    operation = request.get('op')
    if operation == 'contract':
        return {'contract': recovery.contract()}
    if operation == 'battery':
        return _recovery_battery(request)
    if operation == 'flow':
        return _recovery_flow(request)
    if operation == 'targets':
        return _recovery_targets(request)
    raise SystemExit('unknown recovery operation: %r' % (operation,))


def _recovery_targets(request):
    """Classify a list of write targets, for the agreement table with TypeScript.

    Returns a verdict per path rather than raising, because the question here is
    what the classifier *says* about a path - including the paths it refuses - and
    an exception per row would make the table an exercise in catching.
    """
    rows = []
    for path in request.get('paths', []):
        try:
            rows.append({'path': path, 'ok': True, 'section': recovery.classify_target(path)})
        except recovery.RecoveryError as error:
            rows.append({'path': path, 'ok': False, 'code': error.code})
    return {'rows': rows}


def _recovery_master(label):
    return hashlib.sha256(('t08.2-recovery-%s' % label).encode('utf-8')).digest()


def _recovery_records():
    return [{'token': '【姓名1】', 'categoryId': 'name', 'values': ['张三']},
            {'token': '【身份证1】', 'categoryId': 'id_card', 'values': ['110101198503050039']}]


class _Seam:
    """A counter wrapped around one engine seam, restored on exit.

    Deliberately a context manager rather than a permanent patch: every case gets
    a fresh count, and a case that raises leaves the module as it found it.  A
    counter that survives a case would make the next case's zero meaningless.
    """

    def __init__(self):
        self.reopen_calls = 0
        self.unseal_calls = 0

    def __enter__(self):
        original_reopen, original_unseal = vault.CaseVault.reopen, vault.aes256gcm_open

        def counting_reopen(cls, *args, **kwargs):
            self.reopen_calls += 1
            return original_reopen.__func__(cls, *args, **kwargs)

        def counting_unseal(*args, **kwargs):
            self.unseal_calls += 1
            return original_unseal(*args, **kwargs)

        vault.CaseVault.reopen = classmethod(counting_reopen)
        vault.aes256gcm_open = counting_unseal
        self._restore = (original_reopen, original_unseal)
        return self

    def __exit__(self, *exception):
        vault.CaseVault.reopen, vault.aes256gcm_open = self._restore
        return False


class _Interrupt(BaseException):
    """A crash raised from a checkpoint.

    A `BaseException` on purpose: the flow must let someone else's signal travel
    unchanged, and an `Exception` subclass would be indistinguishable from a bug
    in this harness - the one thing the case is not about.
    """


def _fresh_tree(path):
    """Empty a scratch directory, so a rerun is not measuring the last run.

    The battery reads directory listings to decide whether a failed write left
    anything behind, and a leftover file from a previous run is indistinguishable
    from a residue this run created - the same stale-fixture trap that shows up as
    a false red everywhere else in this project.  Failing loudly beats measuring a
    tree someone else left.
    """
    target = Path(path)
    if target.exists():
        shutil.rmtree(target)
    target.mkdir(parents=True, exist_ok=True)
    return target


def _recovery_battery(request):
    """Run every declared case and return the declarations beside the readings."""
    case_id = request.get('caseId', 'case-recovery')
    master = _recovery_master(request.get('label', 'battery'))
    envelope = vault.CaseVault(case_id, master).seal(_recovery_records(),
                                                     nonce=bytes(vault.NONCE_BYTES))
    other = vault.CaseVault('case-other', master).seal(_recovery_records(),
                                                       nonce=bytes(vault.NONCE_BYTES))
    scratch = _fresh_tree(request.get('scratch') or REPO / '.runtime/tmp-recovery-battery')
    records = []

    def workspace(name):
        """A fresh case root holding only the internal section recovery writes to."""
        root = scratch / name
        section = root / recovery.RECOVERY_SECTION
        section.mkdir(parents=True, exist_ok=True)
        return root, section, section / recovery.RECOVERED_NAME

    def confirmed(session=None, actor='刘律师', body=None, digest=None):
        """Bring a session to the confirmed state, returning it and its grant."""
        session = session if session is not None else recovery.open_session(case_id, envelope)
        challenge = session.challenge
        acknowledgement = {'warningSha256': digest if digest is not None else challenge['warningSha256'],
                           'warning': body if body is not None else challenge['warning']}
        return session, session.confirm(acknowledgement, actor)

    def run(name, declared, body, session=None, watch=()):
        """Execute one case under the seams and collect the reading.

        `declared` is written out before anything runs; `watch` names the extra
        quantities this case binds, so that every expectation is visible next to
        the measurement it is about.
        """
        root, section, target = workspace(name)
        seams = _Seam()
        observation = {'refused': None, 'cause': None, 'witnessed': None}
        with seams:
            try:
                observation['witnessed'] = body(root, section, target)
            except recovery.RecoveryError as error:
                observation['refused'] = error.code
                observation['cause'] = error.cause
            except _Interrupt:
                observation['witnessed'] = {'interrupted': True}
        observation['reopenCalls'] = seams.reopen_calls
        observation['unsealCalls'] = seams.unseal_calls
        observation['fileWritten'] = target.exists()
        observation['residue'] = sorted(item.name for item in section.iterdir())
        if session is not None:
            observation['closed'] = session.closed
            observation['keyLoaded'] = session.key_loaded
            observation['spent'] = session.spent
        case = {'caseId': name, 'declared': declared, 'observed': observation}
        if watch:
            case['watch'] = list(watch)
        records.append(case)
        return observation

    # -- the honest case, and the control that makes the battery discriminating
    control = {}
    honest_session, honest_grant = confirmed()
    run('honest', {'refused': None, 'reopenCalls': 1, 'unsealCalls': 1, 'fileWritten': True},
        lambda root, section, target: honest_session.recover(honest_grant, target, master, commit_context=_recovery_commit_context()),
        session=honest_session)
    # The plaintext that landed is the plaintext the envelope held: recomputed
    # here from the records rather than from the receipt, so a receipt that
    # described a write nobody made would not survive.
    expected_payload = {'caseId': case_id, 'recoveryVersion': recovery.RECOVERY_VERSION,
                        'records': _recovery_records()}
    expected_result = {'caseId': case_id, 'recoveryVersion': recovery.RECOVERY_VERSION,
                       'recordCount': len(_recovery_records()),
                       'valueCount': sum(len(row['values']) for row in _recovery_records()),
                       'categories': sorted({row['categoryId'] for row in _recovery_records()}),
                       'warningSha256': honest_session.warning_sha256, 'actor': '刘律师',
                       'target': recovery.RECOVERY_SECTION + '/' + recovery.RECOVERED_NAME}
    expected_container = dict(schemaVersion=1, action='recovery.run', **_recovery_commit_context(),
                              payload=expected_payload, resultPayload=expected_result,
                              stableDigest=recovery._digest(expected_result))
    expected_container['containerSha256'] = recovery._digest(expected_container)
    control['plaintextSha256'] = hashlib.sha256(recovery._canonical(expected_container) + b'\n').hexdigest()

    # -- the warning is composed, complete, and a function of the case
    first, second = recovery.open_session(case_id, envelope), recovery.open_session(case_id, envelope)
    control['warningStable'] = first.warning_sha256 == second.warning_sha256
    control['warningFacts'] = first.challenge['facts']
    control['warningLines'] = first.challenge['warning']['lines']
    control['challengeKeys'] = sorted(first.challenge)

    # -- confirmation: four ways to fail, each by its own name
    session = recovery.open_session(case_id, envelope)
    run('confirmation-required', {'refused': 'SENSITIVE_RECOVERY_CONFIRMATION_REQUIRED'},
        lambda *_: session.confirm(None, '刘律师'))
    session = recovery.open_session(case_id, envelope)
    run('warning-absent', {'refused': 'SENSITIVE_RECOVERY_WARNING_ABSENT'},
        lambda *_: session.confirm({'warningSha256': session.warning_sha256}, '刘律师'))
    session = recovery.open_session(case_id, envelope)
    edited = json.loads(json.dumps(session.challenge['warning']))
    edited['lines']['is-recorded'] = '（未告知将被记入审计）'
    run('warning-drift', {'refused': 'SENSITIVE_RECOVERY_WARNING_DRIFT'},
        lambda *_: session.confirm({'warningSha256': session.warning_sha256,
                                    'warning': edited}, '刘律师'))
    session = recovery.open_session(case_id, envelope)
    foreign = recovery.open_session('case-other', other).challenge['warning']
    run('acknowledgement-mismatch', {'refused': 'SENSITIVE_RECOVERY_ACKNOWLEDGEMENT_MISMATCH'},
        lambda *_: session.confirm({'warningSha256': recovery._digest(foreign),
                                    'warning': foreign}, '刘律师'))
    session = recovery.open_session(case_id, envelope)
    confirmed(session)
    run('confirmation-replay', {'refused': 'SENSITIVE_RECOVERY_CONFIRMATION_REPLAY'},
        lambda *_: confirmed(session)[1])

    # -- internal output: refusals that must happen before a key exists
    session, grant = confirmed()
    publish = scratch / 'publish-root' / vault.PUBLISH_ROOT_NAME / recovery.RECOVERY_SECTION
    publish.mkdir(parents=True, exist_ok=True)
    publish_target = publish / recovery.RECOVERED_NAME
    run('publish-forbidden',
        {'refused': 'SENSITIVE_RECOVERY_PUBLISH_FORBIDDEN', 'reopenCalls': 0, 'unsealCalls': 0,
         'fileWritten': False},
        lambda *_: session.recover(grant, publish_target, master, commit_context=_recovery_commit_context()), session=session,
        watch=('reopenCalls', 'unsealCalls'))
    control['publishTargetFile'] = publish_target.exists()
    session, grant = confirmed()
    wrong_section = scratch / 'wrong-section' / '02_解析中间产物'
    wrong_section.mkdir(parents=True, exist_ok=True)
    run('target-forbidden',
        {'refused': 'SENSITIVE_RECOVERY_TARGET_FORBIDDEN', 'reopenCalls': 0, 'unsealCalls': 0,
         'fileWritten': False},
        lambda *_: session.recover(grant, wrong_section / recovery.RECOVERED_NAME, master, commit_context=_recovery_commit_context()),
        session=session, watch=('reopenCalls', 'unsealCalls'))
    session, grant = confirmed()
    _, section, target = workspace('wrong-name')
    run('target-name-forbidden',
        {'refused': 'SENSITIVE_RECOVERY_TARGET_FORBIDDEN', 'reopenCalls': 0, 'fileWritten': False},
        lambda *_: session.recover(grant, section / 'recovered.json', master, commit_context=_recovery_commit_context()), session=session)

    # -- failed safety: the decryption fails, and the world is left as it was
    session, grant = confirmed()
    run('decrypt-failed',
        {'refused': 'SENSITIVE_RECOVERY_DECRYPT_FAILED', 'cause': 'SENSITIVE_VAULT_AUTH_FAILED',
         'reopenCalls': 1, 'unsealCalls': 1, 'fileWritten': False, 'residue': [],
         'closed': True, 'keyLoaded': False},
        lambda root, section, target: session.recover(
            grant, target, _recovery_master('wrong'), commit_context=_recovery_commit_context()), session=session, watch=('unsealCalls',))
    # Same session, same grant, correct master: the flow is over.  This is the
    # case that distinguishes "closed" from "reusable", which look identical
    # from outside a session that has only ever been asked once.
    run('grant-spent', {'refused': 'SENSITIVE_RECOVERY_GRANT_SPENT', 'fileWritten': False},
        lambda root, section, target: session.recover(grant, target, master, commit_context=_recovery_commit_context()), session=session)

    # -- authorisation tokens: not portable, not retargetable
    session = recovery.open_session(case_id, envelope)
    run('grant-unknown', {'refused': 'SENSITIVE_RECOVERY_GRANT_UNKNOWN', 'reopenCalls': 0},
        lambda *_: session.recover({'grantId': 'f' * 32, 'caseId': case_id,
                                    'warningSha256': session.warning_sha256}, target, master, commit_context=_recovery_commit_context()))
    session, grant = confirmed()
    run('realm-mismatch', {'refused': 'SENSITIVE_RECOVERY_REALM_MISMATCH', 'reopenCalls': 0},
        lambda *_: session.recover(dict(grant, caseId='case-elsewhere'), target, master, commit_context=_recovery_commit_context()))
    session, grant = confirmed()
    run('grant-retargeted', {'refused': 'SENSITIVE_RECOVERY_ACKNOWLEDGEMENT_MISMATCH',
                             'reopenCalls': 0},
        lambda *_: session.recover(dict(grant, warningSha256='f' * 64), target, master, commit_context=_recovery_commit_context()))
    # A grant issued by one session is not accepted by another, even for the same
    # case and the same warning: the token identifies an authorisation, not a
    # question, which is why it carries a nonce rather than being derived.
    owner, alien_grant = confirmed()
    bearer = recovery.open_session(case_id, envelope)
    confirmed(bearer)
    run('grant-not-portable', {'refused': 'SENSITIVE_RECOVERY_GRANT_UNKNOWN', 'reopenCalls': 0},
        lambda *_: bearer.recover(alien_grant, target, master, commit_context=_recovery_commit_context()))

    # -- closure on its own, with and without a spent grant
    session, grant = confirmed()
    session.close()
    run('session-closed', {'refused': 'SENSITIVE_RECOVERY_SESSION_CLOSED', 'reopenCalls': 0},
        lambda *_: session.recover(grant, target, master, commit_context=_recovery_commit_context()), session=session)
    session = recovery.open_session(case_id, envelope)
    session.close()
    run('close-before-confirm', {'refused': 'SENSITIVE_RECOVERY_SESSION_CLOSED'},
        lambda *_: session.confirm({'warningSha256': session.warning_sha256,
                                    'warning': session.challenge['warning']}, '刘律师'))

    # -- arguments, and the two ways a write can fail
    session, grant = confirmed()
    run('short-master', {'refused': 'SENSITIVE_RECOVERY_INPUT_INVALID', 'reopenCalls': 0},
        lambda *_: session.recover(grant, target, b'short', commit_context=_recovery_commit_context()))
    session, grant = confirmed()
    run('callback-invalid', {'refused': 'SENSITIVE_RECOVERY_INPUT_INVALID', 'reopenCalls': 0},
        lambda *_: session.recover(grant, target, master, checkpoint='not-callable', commit_context=_recovery_commit_context()))
    session, grant = confirmed()
    _, section, target = workspace('write-obstacle')
    (section / ('.%s%s' % (recovery.RECOVERED_NAME, recovery.STAGING_SUFFIX))).mkdir()
    run('write-failed',
        {'refused': 'SENSITIVE_RECOVERY_WRITE_FAILED', 'fileWritten': False, 'closed': True,
         'keyLoaded': False},
        lambda *_: session.recover(grant, target, master, commit_context=_recovery_commit_context()), session=session)
    # The headline case for the fourth criterion: the plaintext has already
    # reached the disk and the process dies before it is published.  The reading
    # that matters is `residue` - an empty directory - because the destination
    # never existed either way and would have proved nothing.
    def interrupt(*_):
        raise _Interrupt('killed between staging and publish')
    session, grant = confirmed()
    run('interrupted-before-publish',
        {'witnessed': {'interrupted': True}, 'fileWritten': False, 'residue': [],
         'closed': True, 'keyLoaded': False, 'unsealCalls': 1},
        lambda root, section, target: session.recover(grant, target, master, checkpoint=interrupt, commit_context=_recovery_commit_context()),
        session=session, watch=('residue',))

    # -- the honest case again, last, so a battery that only ever ran one case
    #    successfully cannot be mistaken for a battery that ran all of them
    session, grant = confirmed()
    _, _, target = workspace('honest-again')
    run('honest-again', {'refused': None, 'fileWritten': True, 'closed': True},
        lambda *_: session.recover(grant, target, master, commit_context=_recovery_commit_context()), session=session)

    return {'caseId': case_id, 'records': records, 'control': control,
            'secrets': {'master': master.hex()},
            'contract': recovery.contract(),
            'codes': list(recovery.RecoveryError.CODES)}


def _recovery_commit_context():
    return {'operationId': '12345678-1234-4234-8234-123456789abc',
            'requestDigest': '1' * 64, 'inputDigest': '2' * 64, 'preStateDigest': None}


def _recovery_flow(request):
    """Run the flow once against a scratch workspace and report what it wrote.

    Returns the receipt, the warning as an object, the file's digest recomputed
    from the bytes on disk, and the directory listing - the four things a caller
    cannot obtain from the layer's own account of itself.
    """
    case_id = request.get('caseId', 'case-recovery-flow')
    master = _recovery_master(request.get('label', 'flow'))
    envelope = vault.CaseVault(case_id, master).seal(_recovery_records(),
                                                     nonce=bytes(vault.NONCE_BYTES))
    root = _fresh_tree(request.get('scratch') or REPO / '.runtime/tmp-recovery-flow')
    section = root / recovery.RECOVERY_SECTION
    section.mkdir(parents=True, exist_ok=True)
    target = section / recovery.RECOVERED_NAME
    session = recovery.open_session(case_id, envelope)
    challenge = session.challenge
    grant = session.confirm({'warningSha256': challenge['warningSha256'],
                             'warning': challenge['warning']}, request.get('actor', '刘律师'))
    receipt = session.recover(grant, target, master, commit_context=_recovery_commit_context())
    on_disk = target.read_bytes() if target.exists() else b''
    return {'caseId': case_id, 'warning': challenge['warning'],
            'warningSha256': challenge['warningSha256'], 'receipt': receipt,
            'onDiskSha256': hashlib.sha256(on_disk).hexdigest(),
            'onDiskBytes': len(on_disk), 'directory': sorted(item.name for item in section.iterdir()),
            'closed': session.closed, 'keyLoaded': session.key_loaded,
            'unsealed': json.loads(on_disk.decode('utf-8')) if on_disk else None,
            'secrets': {'master': master.hex()}}


def audit_stdin():
    """The T08.3 audit battery, driven from stdin.

    The request is ``{'op': 'contract'|'battery'|'redaction'|'append', ...}``:

    ``contract``   returns the layer's cross-language pin.
    ``battery``    builds the battery here and returns, per case, **the
                   expectation declared before the call and the observation made
                   after it, side by side and uncompared**.  The comparison is
                   the acceptance's to make - a battery that graded itself would
                   be reporting its own arithmetic as a measurement of the
                   engine.
    ``redaction``  scrubs a list of strings, for the agreement table with the
                   TypeScript twin: which kinds a piece of text is recognised as
                   carrying is the one judgement in this layer a renderer has to
                   be able to make without a round trip, so both languages
                   answering it the same way is a measurement rather than two
                   paragraphs that look alike.
    ``append``     writes entries to a scratch log and reads them back, so the
                   acceptance can grade what reached the disk rather than what
                   the layer says it wrote.

    The material is synthetic and the secrets are derived from a label, the way
    T08.1's and T08.2's are; none of it is real, and none of it may reach an
    artefact.  What this layer *records* is the point, so every case is graded on
    the entry it produced as well as on the refusal it returned.
    """
    request = json.loads(sys.stdin.read())
    operation = request.get('op')
    if operation == 'contract':
        return {'contract': audit.contract()}
    if operation == 'battery':
        return _audit_battery(request)
    if operation == 'redaction':
        return _audit_redaction(request)
    if operation == 'append':
        return _audit_append(request)
    if operation == 'targets':
        rows = []
        for path in request.get('paths', []):
            try:
                section = audit.classify_target(path)
                rows.append({'path': path, 'ok': True, 'section': section})
            except audit.AuditError as error:
                rows.append({'path': path, 'ok': False, 'code': error.code})
        return {'rows': rows}
    raise SystemExit('unknown audit operation: %r' % (operation,))


def _audit_master(label):
    return hashlib.sha256(('t08.3-audit-%s' % label).encode('utf-8')).digest()


def _audit_redactor(label='battery'):
    """A redactor holding every secret label, all of them derived from one label.

    All six labels hold the *same* bytes, which is the strictest form for this
    layer: the screen has to recognise the value under whichever name it arrives
    under, and a case that leaked one spelling but caught another would show up
    as a partial hit rather than as a clean pass.
    """
    master = _audit_master(label)
    return vault.SecretRedactor([(name, master) for name in vault.SECRET_LABELS]), master


def _audit_redaction(request):
    """Scrub a list of strings and report kinds, never the values."""
    redactor, _ = _audit_redactor(request.get('label', 'redaction'))
    rows = []
    for text in request.get('texts', []):
        result = audit.scrub(text, redactor)
        rows.append({'text': result.text, 'labels': result.labels, 'count': result.count})
    return {'rows': rows, 'labels': sorted(audit.contract()['structuralLabels'])
            + ['opaque-token'] + list(vault.SECRET_LABELS)}


def _audit_append(request):
    """Write entries to a scratch log and read them back.

    Returns both halves deliberately: the entries the layer says it wrote, and
    the bytes the file actually holds.  A reader that trusted the first would be
    accepting the writer's account of itself.
    """
    case_id = request.get('caseId', 'case-audit-append')
    redactor, _ = _audit_redactor(request.get('label', 'append'))
    scratch = _fresh_tree(request.get('scratch') or REPO / '.runtime/tmp-audit-append')
    section = scratch / audit.AUDIT_SECTION
    section.mkdir(parents=True, exist_ok=True)
    target = section / audit.AUDIT_NAME
    prepared = [audit.entry(case_id, actor, action, outcome, '2026-01-01T00:00:00Z',
                            'corr-%03d' % index, object_id=object_id, redactor=redactor)[0]
                for index, (actor, action, outcome, object_id) in enumerate(
                    request.get('rows', []), start=1)]
    written = audit.append(prepared, target)
    on_disk = audit.read_entries(target) if target.exists() else []
    raw = target.read_text(encoding='utf-8') if target.exists() else ''
    return {'caseId': case_id, 'written': written, 'entries': on_disk,
            'lineCount': len([line for line in raw.split('\n') if line]),
            'rawSha256': hashlib.sha256(raw.encode('utf-8')).hexdigest(),
            'secrets': {'master': _audit_master(request.get('label', 'append')).hex()},
            'contract': audit.contract(), 'codes': list(audit.AUDIT_CODES)}


def _audit_battery(request):
    """Run every declared case and return the declarations beside the readings.

    The reading of interest differs per case, and that is the point: for a
    refusal it is the code, for a screen it is the *entry that would be stored*
    (because "the screen ran" and "the screen ran on the field whose value
    matters" are different claims), and for a forbidden destination it is what
    the directory holds afterwards.
    """
    case_id = request.get('caseId', 'case-audit')
    redactor, master = _audit_redactor(request.get('label', 'battery'))
    scratch = _fresh_tree(request.get('scratch') or REPO / '.runtime/tmp-audit-battery')
    records = []
    control = {}

    def workspace(name):
        """A fresh case root holding only the internal section the log lives in."""
        root = scratch / name
        section = root / audit.AUDIT_SECTION
        section.mkdir(parents=True, exist_ok=True)
        return root, section, section / audit.AUDIT_NAME

    def build(actor='刘律师', action='text-scanned', outcome='succeeded',
              object_id=None, case=None, occurred='2026-01-01T00:00:00Z',
              correlation='corr-1', category=None, count=None, red=None):
        return audit.entry(case or case_id, actor, action, outcome, occurred, correlation,
                           object_id=object_id, category_id=category, record_count=count,
                           redactor=redactor if red is None else red)

    def run(name, declared, body, watch=(), tree=None):
        """Execute one case and collect the reading.

        ``tree`` names a directory whose contents are read after the call, for
        the same reason T08.2's cases read the section: "it was refused" and "it
        was refused and left nothing behind" are different claims, and the only
        place the difference lives is on the disk.  Reading it here rather than
        inside the case keeps the case body about the engine.

        A declaration's key names the reading it is about: ``'refused'`` or
        ``'residue'`` is read from the observation, and ``'entry.actor'`` from
        the entry the layer returned.  The keys are resolved here so that the
        acceptance receives, for every declared key, a value that exists - a
        dotted key left unresolved would make ``undefined === undefined`` look
        like agreement, which is the empty-`Buffer` trap in a new place.
        """
        def resolve(observation, key):
            head, _, tail = key.partition('.')
            if head not in observation:
                raise SystemExit('declared key %r names no reading (%s)'
                                 % (key, name))
            value = observation[head]
            while tail:
                head, _, tail = tail.partition('.')
                if not isinstance(value, dict) or head not in value:
                    return None
                value = value[head]
            return value

        observation = {'refused': None, 'entry': None, 'receipt': None}
        if tree is not None:
            observation['residue'] = []
            observation['fileWritten'] = False
        try:
            produced = body()
            document, receipt = (produced if isinstance(produced, tuple)
                                 else (produced, None))
            observation['entry'] = document
            # A case body is allowed to return a bare document (the field-list
            # cases do, because what they exercise is the refusal and not the
            # receipt).  Guarding here rather than calling unconditionally keeps a
            # mutated engine reporting a *reading* instead of crashing the whole
            # battery - a crash is not a measurement, and a failure set produced
            # by the harness dying says nothing about which check caught what.
            observation['receipt'] = None if receipt is None else receipt.as_receipt()
        except audit.AuditError as error:
            observation['refused'] = error.code
        except AssertionError as error:
            observation['refused'] = 'ACCEPTED: %s' % (error,)
        if tree is not None:
            observation['residue'] = sorted(item.name for item in tree.iterdir())
            observation['fileWritten'] = (tree / audit.AUDIT_NAME).is_file()
        # Every declared key is echoed back as a resolved reading, so the
        # comparison on the other side is key-for-key against a value that was
        # actually taken rather than against a key that happened to be absent.
        observation['declared'] = {key: resolve(observation, key) for key in declared}
        case = {'caseId': name, 'declared': declared, 'observed': observation}
        if watch:
            case['watch'] = list(watch)
        records.append(case)
        return observation

    # -- the honest case, and the control that makes the battery discriminating
    honest = run('honest', {'refused': None, 'entry.redactionLabels': [],
                            'entry.redactedCount': 0,
                            'entry.entryVersion': audit.ENTRY_VERSION},
                 lambda: build(object_id='材料A', category='id_card', count=3))
    control['honestDigest'] = (honest['entry'] or {}).get('entryDigest')

    # -- the screen, on the three fields that carry caller text
    run('actor-scrubbed', {'refused': None, 'entry.actor': '律师[已屏蔽]',
                           'entry.redactedCount': 1,
                           'receipt.labels': ['mobile']},
        lambda: build(actor='律师13800138000'))
    run('object-scrubbed', {'refused': None,
                            'entry.objectId': '材料[已屏蔽]',
                            'receipt.labels': ['bank-card', 'id-card', 'unified-code']},
        lambda: build(object_id='材料110101198503050039'))
    # A resident ID is eighteen digits, so it is also a bank-card-length run and
    # also a unified-code-shaped token.  All three labels are correct and all
    # three are reported: naming only one would be this layer quietly discarding
    # the other two rules' agreement, and the point of reporting kinds rather
    # than values is that a reader can see the overlap instead of guessing at it.
    run('key-material-scrubbed', {'refused': None,
                                  'receipt.labels': ['master', 'opaque-token']},
        lambda: build(object_id='密文 %s 完' % master.hex()))
    # A field the layer generates itself is out of the screen's way on purpose:
    # screening a value drawn from a closed set could only ever find nothing, and
    # a check that cannot fail is not evidence.  This case is the pairing that
    # makes the claim above measurable - the same text in a scrubbed field moves
    # the counter, in a generated one it cannot.
    run('generated-field-is-untouched', {'refused': None, 'entry.redactedCount': 0,
                                         'entry.action': 'text-scanned'},
        lambda: build(object_id='材料B'))

    # -- identifiers only: the closed field list, and the bounds on the text
    run('unknown-field-refused', {'refused': 'SENSITIVE_AUDIT_FIELD_UNKNOWN'},
        lambda: (audit.assert_known_fields({**build()[0], 'documentText': '整篇原文'}), None))
    for name, declared, kwargs in (
            ('actor-empty', {'refused': 'SENSITIVE_AUDIT_ACTOR_INVALID'}, {'actor': '   '}),
            ('actor-too-long',
             {'refused': 'SENSITIVE_AUDIT_ACTOR_INVALID'},
             {'actor': 'x' * (audit.MAX_ACTOR_CHARS + 1)}),
            ('actor-newline',
             {'refused': 'SENSITIVE_AUDIT_ACTOR_INVALID'}, {'actor': '刘律师\n伪造行'}),
            ('object-too-long',
             {'refused': 'SENSITIVE_AUDIT_OBJECT_ID_INVALID'},
             {'object_id': 'x' * (audit.MAX_OBJECT_CHARS + 1)}),
            ('correlation-bad-char',
             {'refused': 'SENSITIVE_AUDIT_CORRELATION_INVALID'},
             {'correlation': 'corr 1/2'}),
            ('action-unknown', {'refused': 'SENSITIVE_AUDIT_ACTION_UNKNOWN'},
             {'action': 'read-everything'}),
            ('outcome-unknown', {'refused': 'SENSITIVE_AUDIT_OUTCOME_UNKNOWN'},
             {'outcome': 'maybe'}),
            ('time-malformed', {'refused': 'SENSITIVE_AUDIT_TIME_INVALID'},
             {'occurred': '2026-01-01 00:00'}),
            ('count-negative', {'refused': 'SENSITIVE_AUDIT_COUNT_INVALID'}, {'count': -1}),
            ('category-unknown', {'refused': 'SENSITIVE_AUDIT_INPUT_INVALID'},
             {'category': 'not-a-category'}),
            ('case-id-invalid', {'refused': 'SENSITIVE_AUDIT_INPUT_INVALID'},
             {'case': 'Case With Spaces'})):
        run(name, declared, lambda kwargs=kwargs: build(**kwargs))

    # -- append: internally, and never over the publish area
    #
    # These three go through `audit.append` rather than through the classifier
    # directly.  The question is what the *writer* does with a bad destination,
    # and a case that called `classify_target` itself would measure a function
    # this layer might not use on the path that matters.
    for name, declared, kwargs in (
            ('publish-forbidden', {'refused': 'SENSITIVE_AUDIT_TARGET_FORBIDDEN',
                                   'residue': [], 'fileWritten': False}, {'publish': True}),
            ('wrong-name-forbidden', {'refused': 'SENSITIVE_AUDIT_TARGET_FORBIDDEN',
                                      'residue': [], 'fileWritten': False},
             {'name': 'audit.json'}),
            ('wrong-section-forbidden', {'refused': 'SENSITIVE_AUDIT_TARGET_FORBIDDEN',
                                         'residue': [], 'fileWritten': False},
             {'section': '02_解析中间产物'})):
        run(name, declared,
            lambda kwargs=kwargs: _audit_refuse(root=scratch, redactor=redactor, **kwargs),
            watch=('residue', 'fileWritten'), tree=_audit_target(scratch, **kwargs).parent)

    # -- a write that cannot complete is named, and leaves no half line
    #
    # The destination is a *directory* named as the log file, so the open fails
    # for a reason the layer cannot be blamed for but must still name.  Nothing
    # is left behind because the failure happens at the open, before the payload
    # exists - which is the fact the case records, and the reason the code is
    # reachable at all rather than only in theory.  The residue watched here is
    # the section, not the target: the directory standing in for the log is part
    # of the fixture, so it is expected to still be there.  What must not appear
    # is a half-written line beside it, which is why the check reads names.
    run('write-failed', {'refused': 'SENSITIVE_AUDIT_WRITE_FAILED',
                         'residue': [audit.AUDIT_NAME], 'fileWritten': False},
        lambda: _audit_write_failure(scratch, redactor),
        watch=('residue', 'fileWritten'),
        tree=_audit_target(scratch, section=audit.AUDIT_SECTION).parent)

    # -- the honest write, measured against the bytes that reached the disk
    _, section, target = workspace('append-honest')
    rows = [build(object_id='材料A', category='id_card', count=2)[0],
            build(action='release-published', outcome='succeeded', object_id='v3')[0]]
    audit.append(rows, target)
    control['appended'] = len(audit.read_entries(target))
    control['appendedLines'] = len([line for line in
                                    target.read_text(encoding='utf-8').split('\n') if line])
    control['appendedEntries'] = audit.read_entries(target)
    control['directory'] = sorted(item.name for item in section.iterdir())
    # A second append must add lines, not replace them: an audit log that
    # overwrote itself would look identical right up until the second write.
    audit.append([build(action='mapping-verified', outcome='succeeded')[0]], target)
    control['afterSecondAppend'] = len(audit.read_entries(target))

    control['actions'] = list(audit.AUDIT_ACTIONS)
    control['outcomes'] = list(audit.AUDIT_OUTCOMES)
    control['fields'] = [name for name, _ in audit.ENTRY_FIELDS]
    control['scrubbedFields'] = list(audit._scrubbable({}))
    control['structuralLabels'] = [label for label, _ in audit.STRUCTURAL_PATTERNS]
    control['redaction'] = audit.REDACTION
    control['entriesAreData'] = all(isinstance(entry, dict) for entry in control['appendedEntries'])

    return {'caseId': case_id, 'records': records, 'control': control,
            'secrets': {'master': master.hex()},
            'contract': audit.contract(), 'codes': list(audit.AUDIT_CODES)}


def _audit_target(root, name=audit.AUDIT_NAME, section=audit.AUDIT_SECTION, publish=False):
    """A destination to try.  `publish` puts the *correct* section inside the
    publish area on purpose.

    The dangerous path is not the one that is wrong in an obvious way - a log in
    the publish area under some other section name would be refused by the
    section rule anyway, and a case built that way measures the section rule while
    claiming to measure the publish rule.  What has to be reachable is the path
    that is right about everything except whose folder it is in: the section is
    the audit section and the file name is the audit file name, and the only
    thing wrong is that the whole thing sits under `02_Agent脱敏材料`.  That is
    the write which would put a durable record of the case into the material
    prepared for someone outside the firm, so that is the vector.
    """
    base = root / ('publish-root' if publish else 'case')
    directory = (base / vault.PUBLISH_ROOT_NAME / section) if publish else (base / section)
    directory.mkdir(parents=True, exist_ok=True)
    return directory / name


def _audit_refuse(root, redactor, **kwargs):
    """One append at one destination: returns the refusal, or raises if accepted.

    Raising on acceptance is deliberate.  Every caller declares a refusal, so a
    destination this layer *accepts* has to fail loudly rather than return a
    value the caller would have to remember to check - an accepted publish-area
    write is the exact defect these three cases exist to catch.
    """
    target = _audit_target(root, **kwargs)
    entry = audit.entry('case-audit', '刘律师', 'text-scanned', 'succeeded',
                        '2026-01-01T00:00:00Z', 'corr-1', redactor=redactor)[0]
    try:
        audit.append([entry], target)
    except audit.AuditError as error:
        raise
    raise AssertionError('an audit append was accepted at %s' % (kwargs,))


def _audit_write_failure(root, redactor):
    """An append whose destination cannot be opened: a directory in the log's place.

    Building this state by hand is the only way to reach `WRITE_FAILED`, and a
    code that no case can reach is this project's recurring "defined but never
    reached" fault - so the alternative to constructing a bad destination is a
    vocabulary entry nobody has ever seen fire.

    The refusal is left to travel: `run` is what observes an `AuditError`, so
    catching it here would turn the case's reading into a return value and the
    declaration would no longer be compared against the layer's own behaviour.
    """
    target = _audit_target(root, section=audit.AUDIT_SECTION)
    target.mkdir(parents=True, exist_ok=True)
    entry = audit.entry('case-audit', '刘律师', 'text-scanned', 'succeeded',
                        '2026-01-01T00:00:00Z', 'corr-1', redactor=redactor)[0]
    audit.append([entry], target)


# ---------------------------------------------------------------------------
# T08.4 - the lawyer's signature over a published version
# ---------------------------------------------------------------------------
SIGN_RELEASE_ID = '94c448ee-a165-42e9-a449-268ace3c0520'
SIGN_OTHER_RELEASE_ID = '6f2b1d70-8c14-4a5f-9a3e-7c1d2b4e8f60'
SIGN_DOCUMENT_ID = '11111111-1111-4111-8111-111111111111'


def _sign_canonical(document):
    return json.dumps(document, ensure_ascii=False, sort_keys=True,
                      separators=(',', ':')).encode('utf-8')


def _sign_files(root, files=None):
    """Write a synthetic version directory and return the manifest entries for it."""
    files = list(files) if files is not None else [
        ('documents/%s.md' % SIGN_DOCUMENT_ID, '# 摘要\n已脱敏\n'),
        ('AGENT.md', '# 说明\n'),
        ('index.json', '{"schemaVersion":1}\n'),
    ]
    root.mkdir(parents=True, exist_ok=True)
    entries = []
    for relative, text in files:
        full = root / relative
        full.parent.mkdir(parents=True, exist_ok=True)
        data = text.encode('utf-8')
        full.write_bytes(data)
        entries.append({'path': relative, 'byteSize': len(data),
                        'digest': hashlib.sha256(data).hexdigest()})
    entries.sort(key=lambda entry: entry['path'].encode('utf-8'))
    return entries


def _sign_report(release_id, converged=True, refused=0, documents=1, extra=None):
    """A safety report of the shape T07.1 produces, its own digest recomputed.

    Recomputed rather than pasted, so that the cases which mutate the report are
    mutating a *self-consistent* document.  A report whose digest was stale would
    be caught by the drift rule and would never reach the blocked rule - which is
    exactly the mistake that makes a three-state refusal look like a two-state one.
    """
    report = {'schemaVersion': 1, 'publishVersion': 'safe-markdown-v1',
              'releaseId': release_id, 'documents': [], 'findings': [], 'byKind': [],
              'byFamily': [], 'stats': {'sourceCharacterCount': 12, 'safeCharacterCount': 10,
                                        'removedCharacterCount': 2, 'findingCount': 0,
                                        'kindCount': 0, 'familyCount': 0, 'rounds': 1,
                                        'converged': converged, 'keptReferenceCount': 0,
                                        'refusedReferenceCount': refused,
                                        'referenceCount': refused,
                                        'documentCount': documents}}
    if extra:
        report.update(extra)
    report['reportDigest'] = hashlib.sha256(_sign_canonical(
        {key: value for key, value in report.items() if key != 'reportDigest'})).hexdigest()
    return report


def _sign_manifest(root, entries, report_digest, release_id=SIGN_RELEASE_ID, counts=None,
                   extra=None):
    """Write the manifest T07.4 would leave beside a version, and return it.

    Written to disk as well as returned because `signature.record` reads the
    manifest *file* for the digest it records: the pointer's `manifestDigest` is
    the digest of the bytes on disk, so a fixture that only existed in memory
    would make the recorded digest unverifiable.
    """
    manifest = {'schemaVersion': 1, 'releaseVersion': 'atomic-release-v1',
                'releaseId': release_id, 'entries': entries,
                'counts': counts if counts is not None
                else {'entryCount': len(entries),
                      'byteCount': sum(entry['byteSize'] for entry in entries)},
                'contentDigest': signature.content_root(entries),
                'provenance': {'sourcePlanDigest': None, 'indexDigest': None,
                               'reportDigest': report_digest}}
    if extra:
        manifest.update(extra)
    (root / signature.MANIFEST_NAME).write_bytes(_sign_canonical(manifest) + b'\n')
    return manifest


def _signature_target(root, name=signature.SIGNATURE_NAME, section=signature.SIGNATURE_SECTION,
                      publish=False):
    """A destination to try.  `publish` puts the *correct* section inside the publish
    area on purpose.

    The same vector T08.3's cases use, for the same reason: the dangerous path is
    not the one that is obviously wrong - a ledger under some other section would
    be refused by the section rule anyway - but the one that is right about
    everything except whose folder it is in.  A signature names the reviewer, the
    rules and the materials of a case, so leaving one inside the folder prepared
    for someone outside the firm is the disclosure this rule exists to prevent.
    """
    base = root / ('publish-root' if publish else 'case')
    directory = (base / vault.PUBLISH_ROOT_NAME / section) if publish else (base / section)
    directory.mkdir(parents=True, exist_ok=True)
    return directory / name


def signature_stdin():
    """The T08.4 signature battery, driven from stdin.

    The request is ``{'op': 'contract'|'battery'|'targets', ...}``:

    ``contract``  returns the layer's cross-language pin.
    ``battery``   builds the battery here and returns, per case, **the expectation
                  declared before the call and the observation made after it, side
                  by side and uncompared**.  The comparison is the acceptance's to
                  make - a battery that graded itself would be reporting its own
                  arithmetic as a measurement of the engine.
    ``targets``   judges a list of paths, for the agreement table with the
                  TypeScript twin: where a durable record may land is the one
                  judgement in this layer a renderer has to be able to make
                  without a round trip, so both languages answering it the same
                  way is a measurement rather than two paragraphs that look alike.

    Every fixture is synthetic and built here rather than checked in, because the
    interesting cases are states a caller should not be able to reach: a manifest
    that binds a *blocked* report, a material whose bytes moved after the manifest
    was written, a release that already has a signature.  None of it is real, and
    none of it may reach an artefact.
    """
    request = json.loads(sys.stdin.read())
    operation = request.get('op')
    if operation == 'contract':
        return {'contract': signature.contract()}
    if operation == 'battery':
        return _signature_battery(request)
    if operation == 'reviewers':
        rows = []
        for value in request.get('values', []):
            try:
                cleaned = signature.classify_reviewer(value)
                rows.append({'ok': True, 'reviewer': cleaned,
                             'screenCount': audit.scrub(value).count})
            except signature.SignatureError as error:
                rows.append({'ok': False, 'code': error.code,
                             'screenCount': audit.scrub(value).count})
        return {'rows': rows, 'pattern': signature.REVIEWER_PATTERN.pattern,
                'correlationPattern': audit.CORRELATION_PATTERN.pattern}
    if operation == 'targets':
        rows = []
        for path in request.get('paths', []):
            try:
                section = signature.classify_target(path)
                rows.append({'path': path, 'ok': True, 'section': section})
            except signature.SignatureError as error:
                rows.append({'path': path, 'ok': False, 'code': error.code})
        return {'rows': rows}
    raise SystemExit('unknown signature operation: %r' % (operation,))


def _signature_battery(request):
    """Run every declared case and return the declarations beside the readings.

    The reading of interest differs per case, and that is the point: for a refusal
    it is the code, for a record it is *the record that would be written* (because
    "the four things were recorded" and "the reviewer's identifier reached the
    record unmangled" are different claims), and for a forbidden destination it is
    what the directory holds afterwards.
    """
    scratch = _fresh_tree(request.get('scratch') or REPO / '.runtime/tmp-signature-battery')
    records, control = [], {}

    def fixture(name, files=None, converged=True, refused=0, documents=1, counts=None,
                manifest_extra=None, report_extra=None, release_id=SIGN_RELEASE_ID):
        """A synthetic signed-version fixture: its directory, its manifest, its report."""
        directory = scratch / name / 'release'
        entries = _sign_files(directory, files)
        report = _sign_report(release_id, converged, refused, documents, report_extra)
        manifest = _sign_manifest(directory, entries, report['reportDigest'],
                                 release_id=release_id, counts=counts, extra=manifest_extra)
        return directory, manifest, report

    def run(name, declared, body, watch=(), tree=None):
        """Execute one case and collect the reading.

        A declaration's key names the reading it is about: ``'refused'`` or
        ``'residue'`` is read from the observation, and ``'record.reviewer'`` from
        the record the layer returned.  The keys are resolved here so that the
        acceptance receives, for every declared key, a value that exists - a dotted
        key left unresolved would make ``undefined === undefined`` look like
        agreement, which is the empty-`Buffer` trap in a new place.
        """
        def resolve(observation, key):
            head, _, tail = key.partition('.')
            if head not in observation:
                raise SystemExit('declared key %r names no reading (%s)' % (key, name))
            value = observation[head]
            while tail:
                head, _, tail = tail.partition('.')
                if not isinstance(value, dict) or head not in value:
                    return None
                value = value[head]
            return value

        observation = {'refused': None, 'record': None, 'receipt': None}
        if tree is not None:
            observation['residue'] = []
            observation['fileWritten'] = False
        try:
            produced = body()
            document, receipt = (produced if isinstance(produced, tuple)
                                 else (produced, None))
            observation['record'] = document
            # A case body may return a bare document.  Guarding here rather than
            # calling unconditionally keeps a mutated engine reporting a *reading*
            # instead of crashing the whole battery - a crash is not a measurement,
            # and a failure set produced by the harness dying says nothing about
            # which check caught what.
            observation['receipt'] = None if receipt is None else receipt.as_receipt()
        except signature.SignatureError as error:
            observation['refused'] = error.code
        except AssertionError as error:
            observation['refused'] = 'ACCEPTED: %s' % (error,)
        if tree is not None:
            observation['residue'] = sorted(item.name for item in tree.iterdir())
            observation['fileWritten'] = (tree / signature.SIGNATURE_NAME).is_file()
        observation['declared'] = {key: resolve(observation, key) for key in declared}
        case = {'caseId': name, 'declared': declared, 'observed': observation}
        if watch:
            case['watch'] = list(watch)
        records.append(case)
        return observation

    # -- the honest case, and the four clauses answered in it
    honest_directory, honest_manifest, honest_report = fixture('honest')
    honest = run('honest',
                 {'refused': None, 'record.reviewer': 'lawyer-001',
                  'record.ruleSetVersion': 'sensitive-rules-v4',
                  'record.policyVersion': 'sensitive-policy-v2',
                  'record.releaseId': SIGN_RELEASE_ID,
                  'record.reportRefusedCount': 0, 'record.reportDocumentCount': 1,
                  'record.materialCount': 3, 'receipt.count': 0},
                 lambda: signature.record(honest_manifest, honest_report, honest_directory,
                                          'lawyer-001', '2026-09-16T12:00:00Z', 'run-7'))
    control['honestRecordDigest'] = (honest['record'] or {}).get('recordDigest')
    # The material root the record carries has to be the manifest's own content
    # digest.  Declared as a *reading* rather than asserted inside the engine, so
    # that "these two summaries of one tree agree" is measured on the honest case
    # instead of inferred from the engine not raising.
    control['materialRootMatchesManifest'] = (
        (honest['record'] or {}).get('materialRoot') == honest_manifest['contentDigest'])
    control['manifestDigestMatchesFile'] = (
        (honest['record'] or {}).get('manifestDigest')
        == hashlib.sha256(
            (honest_directory / signature.MANIFEST_NAME).read_bytes()).hexdigest())
    # The two quantities the record's own digests are compared *against*, so that
    # the acceptance can say "the record's root equals the manifest's, and both
    # were derived from the bytes" without one of the two halves being a literal
    # written in the acceptance itself.
    control['materialDigestFromManifest'] = honest_manifest['contentDigest']
    control['materialEntryCount'] = len(honest_manifest['entries'])
    control['reportDigestFromManifest'] = honest_manifest['provenance']['reportDigest']
    control['limits'] = signature.contract()['limits']

    # -- clause one: the reviewer is an identifier, screened and gated
    for name, declared, reviewer in (
            ('reviewer-name-refused', {'refused': 'SENSITIVE_SIGN_REVIEWER_INVALID'}, '张三'),
            ('reviewer-phone-refused', {'refused': 'SENSITIVE_SIGN_REVIEWER_INVALID'},
             '13800138000'),
            ('reviewer-space-refused', {'refused': 'SENSITIVE_SIGN_REVIEWER_INVALID'},
             'lawyer 001'),
            ('reviewer-empty-refused', {'refused': 'SENSITIVE_SIGN_REVIEWER_INVALID'}, '   '),
            ('reviewer-too-long-refused', {'refused': 'SENSITIVE_SIGN_REVIEWER_INVALID'},
             'x' * (signature.MAX_REVIEWER_CHARS + 1))):
        run(name, declared,
            lambda reviewer=reviewer: signature.record(
                honest_manifest, honest_report, honest_directory, reviewer,
                '2026-09-16T12:00:00Z', 'run-7'))
    # The pairing that makes "the reviewer is a gate" measurable rather than a
    # word: the *same* screen, on the *same* input, launders the correlation handle
    # and refuses the reviewer.  Without this case a layer that refused everything
    # the screen touched would look identical to one with two policies.
    run('correlation-rewritten-not-refused',
        {'refused': None, 'record.correlationId': signature.audit.REDACTION},
        lambda: signature.record(honest_manifest, honest_report, honest_directory,
                                 'lawyer-001', '2026-09-16T12:00:00Z', '13800138000'))
    run('reviewer-identifier-not-rewritten',
        {'refused': None, 'record.reviewer': 'lawyer-001'},
        lambda: signature.record(honest_manifest, honest_report, honest_directory,
                                 'lawyer-001', '2026-09-16T12:00:00Z', 'run-7'))
    for name, declared, kwargs in (
            ('correlation-bad-char', {'refused': 'SENSITIVE_SIGN_CORRELATION_INVALID'},
             {'correlation': 'run 1/2'}),
            ('correlation-empty', {'refused': 'SENSITIVE_SIGN_CORRELATION_INVALID'},
             {'correlation': '  '}),
            ('time-malformed', {'refused': 'SENSITIVE_SIGN_TIME_INVALID'},
             {'signed': '2026-09-16 12:00'})):
        run(name, declared,
            lambda kwargs=kwargs: signature.record(
                honest_manifest, honest_report, honest_directory, 'lawyer-001',
                kwargs.get('signed', '2026-09-16T12:00:00Z'),
                kwargs.get('correlation', 'run-7')))
    run('unknown-field-refused', {'refused': 'SENSITIVE_SIGN_FIELD_UNKNOWN'},
        lambda: (signature.assert_known_fields(
            {**(honest['record'] or {}), 'documentText': '整篇原文'}), None))

    # -- clause two: the rule version is the engine's, not the caller's
    #
    # There is no parameter for it, and the case that measures that is the honest
    # one above plus this reading: the version in the record is the catalogue's.
    control['engineRuleSetVersion'] = sensitive.RULE_SET_VERSION
    control['enginePolicyVersion'] = sensitive.POLICY_VERSION
    # "There is no way to tell the engine which rules you signed under" is a claim
    # about the constructor's *signature*, so the parameter list travels as the
    # reading rather than the claim being asserted in prose.  A parameter named for
    # a version, a rule set or a policy is exactly what this clause forbids, and the
    # acceptance is what looks for one.
    control['recordParameters'] = list(inspect.signature(signature.record).parameters)

    # -- clause three: the safety report, in three distinguishable states
    run('report-absent', {'refused': 'SENSITIVE_SIGN_REPORT_ABSENT'},
        lambda: signature.record(honest_manifest, None, honest_directory, 'lawyer-001',
                                 '2026-09-16T12:00:00Z', 'run-7'))
    drifted = dict(honest_report)
    drifted['reportDigest'] = '0' * 64
    run('report-digest-tampered', {'refused': 'SENSITIVE_SIGN_REPORT_DRIFT'},
        lambda: signature.record(honest_manifest, drifted, honest_directory,
                                 'lawyer-001', '2026-09-16T12:00:00Z', 'run-7'))
    wrong_release = _sign_report('11111111-2222-4333-8444-555555555555')
    run('report-wrong-release', {'refused': 'SENSITIVE_SIGN_REPORT_DRIFT'},
        lambda: signature.record(honest_manifest, wrong_release, honest_directory,
                                 'lawyer-001', '2026-09-16T12:00:00Z', 'run-7'))
    run('report-extra-key', {'refused': 'SENSITIVE_SIGN_REPORT_DRIFT'},
        lambda: signature.record(honest_manifest,
                                 _sign_report(SIGN_RELEASE_ID, extra={'verdict': 'ok'}),
                                 honest_directory, 'lawyer-001',
                                 '2026-09-16T12:00:00Z', 'run-7'))
    # The body edited with the digest left alone.  This is the case that separates
    # "the digest is recomputed" from "the digest is compared": both stored values
    # still agree with each other, and only a recomputation notices the difference.
    # A case that tampered with the *claimed* digest instead would be caught by the
    # manifest binding as well, so it could not tell the two implementations apart.
    edited_body = _sign_report(SIGN_RELEASE_ID)
    edited_body['findings'] = ['一个在摘要之后加进去的发现']
    run('report-body-edited', {'refused': 'SENSITIVE_SIGN_REPORT_DRIFT'},
        lambda: signature.record(honest_manifest, edited_body, honest_directory,
                                 'lawyer-001', '2026-09-16T12:00:00Z', 'run-7'))
    # The two blocked cases whose manifest *binds* the blocked report.  That state
    # is reachable in reality only if a release was published despite a report
    # saying no - the publisher and the report generator disagreeing - and it is
    # precisely what the clause exists to catch.  A blocked report whose digest the
    # manifest does not bind is a *drift*, not a block, which is why these two
    # fixtures rebuild the manifest rather than only the report.
    blocked_refs = fixture('blocked-refused', refused=3)
    run('report-blocked-refused-references',
        {'refused': 'SENSITIVE_SIGN_REPORT_BLOCKED'},
        lambda: signature.record(blocked_refs[1], blocked_refs[2], blocked_refs[0],
                                 'lawyer-001', '2026-09-16T12:00:00Z', 'run-7'))
    blocked_conv = fixture('blocked-unconverged', converged=False)
    run('report-blocked-unconverged', {'refused': 'SENSITIVE_SIGN_REPORT_BLOCKED'},
        lambda: signature.record(blocked_conv[1], blocked_conv[2], blocked_conv[0],
                                 'lawyer-001', '2026-09-16T12:00:00Z', 'run-7'))

    # -- clause four: the material hashes are recomputed, not copied
    moved = fixture('moved-bytes')
    (moved[0] / 'AGENT.md').write_bytes((moved[0] / 'AGENT.md').read_bytes() + b'X')
    run('material-bytes-moved', {'refused': 'SENSITIVE_SIGN_MATERIAL_MISMATCH'},
        lambda: signature.record(moved[1], moved[2], moved[0], 'lawyer-001',
                                 '2026-09-16T12:00:00Z', 'run-7'))
    absent = fixture('absent-material')
    (absent[0] / 'index.json').unlink()
    run('material-missing', {'refused': 'SENSITIVE_SIGN_MATERIAL_MISSING'},
        lambda: signature.record(absent[1], absent[2], absent[0], 'lawyer-001',
                                 '2026-09-16T12:00:00Z', 'run-7'))
    miscount = fixture('miscounted', counts={'entryCount': 4, 'byteCount': 1})
    run('material-count-disagrees', {'refused': 'SENSITIVE_SIGN_MATERIAL_MISMATCH'},
        lambda: signature.record(miscount[1], miscount[2], miscount[0], 'lawyer-001',
                                 '2026-09-16T12:00:00Z', 'run-7'))
    # Every material present and each one's own bytes matching, while the manifest's
    # *summary* of the tree is wrong.  Without this case the layer could copy
    # `contentDigest` into the record and no reading would notice, because on an
    # honest release the copied value and the recomputed one are the same string -
    # which is exactly the difference between attesting the bytes and attesting the
    # paperwork.
    wrong_root = fixture('wrong-root', manifest_extra={'contentDigest': '0' * 64})
    run('material-root-disagrees', {'refused': 'SENSITIVE_SIGN_MATERIAL_MISMATCH'},
        lambda: signature.record(wrong_root[1], wrong_root[2], wrong_root[0], 'lawyer-001',
                                 '2026-09-16T12:00:00Z', 'run-7'))
    # A path that climbs out of the version directory.  Refused by the *shape* rule
    # before the filesystem is asked anything, which is why the declaration is a
    # mismatch rather than a missing file: answering "missing" would send a reader
    # looking for something that was never nameable.
    escape = scratch / 'escape' / 'release'
    escape.mkdir(parents=True, exist_ok=True)
    outside_bytes = '# 外部\n'.encode('utf-8')
    (scratch / 'escape' / 'outside.md').write_bytes(outside_bytes)
    escape_entries = [{'path': '../outside.md', 'byteSize': len(outside_bytes),
                       'digest': hashlib.sha256(outside_bytes).hexdigest()}]
    escape_manifest = _sign_manifest(escape, escape_entries, honest_report['reportDigest'])
    run('material-path-escapes', {'refused': 'SENSITIVE_SIGN_MATERIAL_MISMATCH'},
        lambda: signature.record(escape_manifest, honest_report, escape, 'lawyer-001',
                                 '2026-09-16T12:00:00Z', 'run-7'))

    # -- the manifest itself: a shape this layer does not know is refused
    run('manifest-extra-key', {'refused': 'SENSITIVE_SIGN_MANIFEST_INVALID'},
        lambda: signature.record(
            {**honest_manifest, 'surprise': 1}, honest_report, honest_directory,
            'lawyer-001', '2026-09-16T12:00:00Z', 'run-7'))
    run('manifest-bad-release-id', {'refused': 'SENSITIVE_SIGN_MANIFEST_INVALID'},
        lambda: signature.record({**honest_manifest, 'releaseId': 'not-a-uuid'},
                                 honest_report, honest_directory, 'lawyer-001',
                                 '2026-09-16T12:00:00Z', 'run-7'))

    # -- one version is signed once
    #
    # Goes through `seal` rather than through a comparison, because the question is
    # what the *writer* does with a version that already has a line - a case that
    # checked the ledger itself would measure a rule this layer might not apply on
    # the path that matters.
    _, section, ledger = _signature_workspace(scratch, 'already-signed')
    first, _ = signature.record(honest_manifest, honest_report, honest_directory,
                                'lawyer-001', '2026-09-16T12:00:00Z', 'run-7')
    signature_io.seal([first], ledger)
    control['sealed'] = len(signature_io.read_records(ledger))
    control['directory'] = sorted(item.name for item in section.iterdir())
    run('already-signed-refused', {'refused': 'SENSITIVE_SIGN_ALREADY_SIGNED',
                                   'residue': [signature.SIGNATURE_NAME],
                                   'fileWritten': True},
        lambda: _signature_reseal(honest_manifest, honest_report, honest_directory,
                                  ledger),
        watch=('residue', 'fileWritten'), tree=section)
    control['afterRefusedSecondSeal'] = len(signature_io.read_records(ledger))

    # -- the ledger accumulates: two signatures, two lines
    #
    # Read off the disk rather than from a counter the layer returns, because "it
    # appended" and "it rewrote" leave the same return value and different files.
    # Two *different* releases are needed: the uniqueness rule makes two signatures
    # for one release impossible, so a second write for another release is the only
    # way to ask the question at all.
    _, _, running_ledger = _signature_workspace(scratch, 'ledger-accumulates')
    other_directory, other_manifest, other_report = fixture(
        'other-release', release_id=SIGN_OTHER_RELEASE_ID)
    first_document, _ = signature.record(honest_manifest, honest_report, honest_directory,
                                         'lawyer-001', '2026-09-16T12:00:00Z', 'run-7')
    other_document, _ = signature.record(other_manifest, other_report, other_directory,
                                         'lawyer-002', '2026-09-16T13:00:00Z', 'run-8')
    signature_io.seal([first_document], running_ledger)
    signature_io.seal([other_document], running_ledger)
    accumulated = signature_io.read_records(running_ledger)
    control['accumulated'] = len(accumulated)
    control['accumulatedReleases'] = sorted(entry['releaseId'] for entry in accumulated)

    # A ledger that exists and cannot be parsed.  Distinct from the `write-failed`
    # case below, where a *directory* stands in the ledger's place and nothing was
    # read at all: here a file was read and could not be understood, which is the
    # state in which "this version is not signed yet" is unknowable rather than
    # merely unwritable.  Both codes are reachable, and the pair is what keeps them
    # from being two names for one condition.
    _, _, broken_ledger = _signature_workspace(scratch, 'ledger-invalid')
    broken_ledger.write_text('not json at all\n', encoding='utf-8')
    run('ledger-invalid-refused', {'refused': 'SENSITIVE_SIGN_LEDGER_INVALID',
                                   'residue': [signature.SIGNATURE_NAME],
                                   'fileWritten': True},
        lambda: _signature_reseal(honest_manifest, honest_report, honest_directory,
                                  broken_ledger),
        watch=('residue', 'fileWritten'), tree=broken_ledger.parent)

    _, _, truncated_ledger = _signature_workspace(scratch, 'ledger-truncated')
    truncated_ledger.write_bytes(b'{"unfinished":true')
    run('ledger-truncated-refused', {'refused': 'SENSITIVE_SIGN_LEDGER_TRUNCATED',
                                   'residue': [signature.SIGNATURE_NAME], 'fileWritten': True},
        lambda: _signature_reseal(honest_manifest, honest_report, honest_directory, truncated_ledger),
        watch=('residue', 'fileWritten'), tree=truncated_ledger.parent)

    # -- the ledger lands internally, and never over the publish area
    #
    # The empty batch is here rather than with the record cases because it is the
    # *writer* being asked, and it is the only way to reach the vocabulary's
    # default code - a code no case can reach is this project's recurring "defined
    # but never reached" fault, so the alternative to constructing the state is a
    # refusal nobody has ever seen fire.
    run('empty-batch-refused', {'refused': 'SENSITIVE_SIGN_INPUT_INVALID'},
        lambda: signature_io.seal(
            [], _signature_target(scratch, section=signature.SIGNATURE_SECTION)))
    for name, declared, kwargs in (
            ('publish-forbidden', {'refused': 'SENSITIVE_SIGN_TARGET_FORBIDDEN',
                                   'residue': [], 'fileWritten': False}, {'publish': True}),
            ('wrong-name-forbidden', {'refused': 'SENSITIVE_SIGN_TARGET_FORBIDDEN',
                                      'residue': [], 'fileWritten': False},
             {'name': 'signatures.json'}),
            ('wrong-section-forbidden', {'refused': 'SENSITIVE_SIGN_TARGET_FORBIDDEN',
                                         'residue': [], 'fileWritten': False},
             {'section': '02_解析中间产物'})):
        run(name, declared,
            lambda kwargs=kwargs: _signature_refuse(scratch, honest_manifest,
                                                    honest_report, honest_directory, **kwargs),
            watch=('residue', 'fileWritten'),
            tree=_signature_target(scratch, **kwargs).parent)

    # -- a write that cannot complete is named, and leaves no half line
    run('write-failed', {'refused': 'SENSITIVE_SIGN_WRITE_FAILED',
                         'residue': [signature.SIGNATURE_NAME], 'fileWritten': False},
        lambda: _signature_write_failure(scratch, honest_manifest, honest_report,
                                         honest_directory),
        watch=('residue', 'fileWritten'),
        tree=_signature_target(scratch, section=signature.SIGNATURE_SECTION).parent)

    control['fields'] = [name for name, _ in signature.RECORD_FIELDS]
    control['fieldKinds'] = list(signature.FIELD_KINDS)
    control['steps'] = list(signature.SIGN_STEPS)
    control['stepKinds'] = [{'step': step, 'kind': kind}
                            for step, kind in signature.STEP_KINDS]
    control['scrubbedFields'] = list(signature._scrubbable_fields())
    control['redaction'] = audit.REDACTION
    control['releaseId'] = SIGN_RELEASE_ID
    control['codes'] = list(signature.SIGN_CODES)

    return {'records': records, 'control': control, 'contract': signature.contract(),
            'codes': list(signature.SIGN_CODES)}


def _signature_workspace(root, name):
    """A fresh case root holding only the internal section the ledger lives in."""
    base = root / name
    section = base / signature.SIGNATURE_SECTION
    section.mkdir(parents=True, exist_ok=True)
    return base, section, section / signature.SIGNATURE_NAME


def _signature_refuse(root, manifest, report, directory, **kwargs):
    """One seal at one destination: returns the refusal, or raises if accepted.

    Raising on acceptance is deliberate.  Every caller declares a refusal, so a
    destination this layer *accepts* has to fail loudly rather than return a value
    the caller would have to remember to check - an accepted publish-area write is
    the exact defect these three cases exist to catch.
    """
    target = _signature_target(root, **kwargs)
    record, _ = signature.record(manifest, report, directory, 'lawyer-001',
                                 '2026-09-16T12:00:00Z', 'run-7')
    try:
        signature_io.seal([record], target)
    except signature.SignatureError:
        raise
    raise AssertionError('a signature seal was accepted at %s' % (kwargs,))


def _signature_reseal(manifest, report, directory, ledger):
    """A second signature for a version that already has one.

    Built through the layer's own constructor against the same release, so what the
    case measures is the *writer's* uniqueness rule rather than a hand-made
    duplicate line.  A caller assembling the line by hand would be measuring the
    JSON it wrote, not the rule that refuses it.
    """
    record, _ = signature.record(manifest, report, directory, 'lawyer-002',
                                 '2026-09-16T13:00:00Z', 'run-8')
    signature_io.seal([record], ledger)


def _signature_write_failure(root, manifest, report, directory):
    """A seal whose destination cannot be opened: a directory in the ledger's place.

    Building this state by hand is the only way to reach `WRITE_FAILED`, and a code
    that no case can reach is this project's recurring "defined but never reached"
    fault - so the alternative to constructing a bad destination is a vocabulary
    entry nobody has ever seen fire.

    The refusal is left to travel: `run` is what observes a `SignatureError`, so
    catching it here would turn the case's reading into a return value and the
    declaration would no longer be compared against the layer's own behaviour.
    """
    target = _signature_target(root, section=signature.SIGNATURE_SECTION)
    target.mkdir(parents=True, exist_ok=True)
    record, _ = signature.record(manifest, report, directory, 'lawyer-001',
                                 '2026-09-16T12:00:00Z', 'run-7')
    signature_io.seal([record], target)


def refusal_codes():
    """The engine's named refusals, so the offline contract can pin the vocabulary."""
    return {'policyCodes': list(sensitive.POLICY_CODES), 'scanCodes': list(sensitive.SCAN_CODES),
            'resolutionCodes': list(sensitive.RESOLUTION_CODES),
            'vaultCodes': list(sensitive.VAULT_CODES),
            'integrityCodes': list(verify.IntegrityError.CODES),
            'recoveryCodes': list(recovery.RecoveryError.CODES),
            'auditCodes': list(audit.AUDIT_CODES),
            'signatureCodes': list(signature.SIGN_CODES)}


def scan_stdin():
    """Scan text read from stdin with every implemented category enabled.

    Used by the T05.2 acceptance to drive the engine over a handful of vectors
    the corpus does not contain, so the check-character and context behaviour is
    measured on the engine's real entry point rather than on a rule module in
    isolation.
    """
    return sensitive.scan(sys.stdin.read(), _policy(ALL))


def resolve_stdin():
    """Resolve a case read from stdin, for the T05.4 acceptance's own probes.

    The request is ``{'documents': [...], 'decisions': [...]}`` and the answer
    carries the three things a caller can observe: the receipt, the refusal code
    when a decision is rejected, and - when the case is resolved - the redacted
    documents.  The shape is the same whichever branch was taken, so a probe never
    has to guess which keys a failure left behind.
    """
    request = json.loads(sys.stdin.read())
    documents = request['documents']
    policy = _policy(request.get('enabled', ALL))
    try:
        receipt = sensitive.resolve(documents, policy, request.get('decisions', []))
    except sensitive.ResolutionError as error:
        return {'refused': error.code, 'redactionRefusal': None, 'receipt': None, 'redacted': None}
    redacted, refusal = None, None
    try:
        redacted = [entry['text'] for entry in sensitive.redacted_case(documents, receipt)]
    except sensitive.ResolutionError as error:
        refusal = error.code
    return {'refused': None, 'redactionRefusal': refusal, 'receipt': receipt, 'redacted': redacted}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('command', choices=('catalog', 'cases', 'corpus', 'redteam', 'resolution',
                                            'resolve', 'scan', 'variants', 'vault', 'verify',
                                            'recovery', 'audit', 'signature'))
    arguments = parser.parse_args()
    if arguments.command == 'catalog':
        document = {'catalog': sensitive.catalog(), **refusal_codes()}
    elif arguments.command == 'variants':
        document = sensitive.rule_variants()
    elif arguments.command == 'resolution':
        document = resolution_contract()
    elif arguments.command == 'cases':
        document = case_report()
    elif arguments.command == 'redteam':
        document = redteam()
    elif arguments.command == 'resolve':
        document = resolve_stdin()
    elif arguments.command == 'scan':
        document = scan_stdin()
    elif arguments.command == 'vault':
        document = vault_stdin()
    elif arguments.command == 'verify':
        document = verify_stdin()
    elif arguments.command == 'recovery':
        document = recovery_stdin()
    elif arguments.command == 'audit':
        document = audit_stdin()
    elif arguments.command == 'signature':
        document = signature_stdin()
    else:
        document = report()
    sys.stdout.write(json.dumps(document, ensure_ascii=False, sort_keys=True))
    return 0


if __name__ == '__main__':
    sys.exit(main())

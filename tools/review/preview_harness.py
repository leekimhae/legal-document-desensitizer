"""Acceptance harness for the side-by-side preview (T06.2, `sensitive-preview-v1`).

Not production code, and deliberately not a tenth command of
``tools/review/review_harness.py``: that file is bound by the source hashes of
the T06.1 evidence, and re-pointing it would invalidate that evidence for no
gain.  Each board brings its own generator, exactly as the earlier contracts did.

Three commands, one JSON document on stdout:

``contract``  the layer's printed vocabulary, for the cross-language pin;
``preview``   a list of requests read from stdin - documents, a layout, and an
              optional *damage* applied to the case before the preview is built.
              Returns the resolved receipt, the documents handed to the preview
              and either the preview or the refusal code, so a caller can compare
              this implementation against the TypeScript mirror on identical
              input, refusals included;
``sweep``     the invariant checks.  This is the command the acceptance grades.

The sweep is written around one worry.  The headline of this task - *the two
panes locate the same occurrence, and the Agent side carries nothing the Agent
may not see* - is the kind of claim that is easy to satisfy by accident: an
Agent pane that showed the unredacted document would leak, but an Agent pane
that showed nothing at all would pass a naive "no raw value here" test, and a
preview whose two panes were the same text twice would pass a naive "the spans
agree" test.  So every check below has a control beside it that fails when the
check becomes vacuous:

* the Agent text is required to rescan **clean**, and the source text is
  required to still rescan **dirty** - otherwise "clean" would be a property of
  a case with nothing to redact;
* the redaction is required to really **shorten** the text, so "the draft equals
  the source" cannot pass as "the draft is redacted";
* the case that renders the Agent pane is required to exist, so the refusal
  checks are not the only thing measured;
* both layouts are required to be genuinely different, so "both layouts keep the
  comparison" is not satisfied by one layout spelled twice;
* the Agent record is required to be *bare* while the internal record is
  required to be *wider*: a record that carried the values in a field the text
  check never reads would leak without the leak check noticing.

The redaction itself is recomputed here from ``resolution.redacted_case`` rather
than from this layer's own running pass, and the residue is measured with the
engine's scanner.  A checker that asked the preview whether its own draft was
correct would receive the answer the preview wanted to give.

No check here writes a `status`; the acceptance runner aggregates them.
"""
import argparse
import itertools
import json
from pathlib import Path
import sys

REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core import sensitive  # noqa: E402
from desensitizer_core.sensitive import preview, review  # noqa: E402

ALL = list(sensitive.IMPLEMENTED_IDS)
CASE_CORPUS = REPO / 'python-core/tests/fixtures/sensitive-case-corpus-v1.json'

# The same probes T06.1 sweeps, reused because the preview is derived from the
# same list: `cleared-name` is a case the engine can finish, which is the only
# shape that gives the Agent pane something true to show, and `unplaced-name` is
# a case it cannot finish, which is the only shape that makes the Agent pane
# refuse.  Measuring one of the two would leave half of this task unmeasured.
PROBES = {
    'demoted-card': [{'documentId': 'v1', 'text': '涉案卡号为 6222 0202 0000 0000，开户行为某支行。'}],
    'unplaced-name': [{'documentId': 'w1', 'text': '被告人张三，身份证号 110101198503050039。'},
                      {'documentId': 'w2', 'text': '被害人张三，身份证号为 110101199003070011。'},
                      {'documentId': 'w3', 'text': '另有证人张三到庭陈述。'}],
    'cleared-name': [{'documentId': 'x1', 'text': '原告李四，身份证号 110101198503050039，到庭。'}],
}

# The damages an acceptance can apply to a case before the preview sees it.
# Each one exists to make one named refusal reachable; a refusal vocabulary no
# input can trigger is a promise with nothing behind it.
DAMAGES = ('none', 'drop-a-document', 'tamper-an-offset', 'claim-the-case-is-resolved',
           'relabel-the-receipt', 'use-a-character-outside-the-basic-plane', 'use-a-lone-surrogate')


def _policy(enabled):
    return {'policyVersion': sensitive.POLICY_VERSION, 'enabled': list(enabled)}


def _cases():
    """The shared case corpus plus the probes, all as `(id, documents)`."""
    corpus = json.loads(CASE_CORPUS.read_text(encoding='utf-8'))
    cases = [(entry['caseId'], entry['documents']) for entry in corpus['cases']]
    return cases + sorted(PROBES.items())


# ---------------------------------------------------------------------------
# The independent oracle.  Written from the specification rather than from the
# implementation: a case is publishable exactly when every occurrence has an
# entity, the draft is the engine's own redaction, and the residue is whatever
# the engine's scanner still reports in that draft.
# ---------------------------------------------------------------------------
def _oracle_agent_texts(documents, receipt):
    if not receipt.get('resolved'):
        return {}
    return {entry['documentId']: entry['text'] for entry in sensitive.redacted_case(documents, receipt)}


def _oracle_blocking(rows):
    return [row['rowId'] for row in rows if row['entityId'] is None]


def _oracle_gaps(text, spans):
    """The parts of a text that no span covers, in order."""
    gaps, cursor = [], 0
    for start, end in spans:
        gaps.append(text[cursor:start])
        cursor = end
    gaps.append(text[cursor:])
    return gaps


def _oracle_residual(text, policy):
    return sensitive.scan(text, policy)['findings']


def _damage(kind, documents, receipt):
    """Apply one named damage, returning `(preview documents, receipt)`."""
    if kind == 'none':
        return documents, receipt
    if kind == 'drop-a-document':
        # The receipt still describes every file; the caller hands in one fewer.
        # The missing file's occurrences would silently vanish from the panes.
        return documents[:-1], receipt
    if kind == 'tamper-an-offset':
        damaged = json.loads(json.dumps(receipt))
        finding = damaged['documents'][0]['findings'][0]
        finding['start'] = finding['start'] + 1
        finding['end'] = finding['end'] + 1
        return documents, damaged
    if kind == 'claim-the-case-is-resolved':
        damaged = json.loads(json.dumps(receipt))
        damaged['resolved'] = not damaged['resolved']
        return documents, damaged
    if kind == 'use-a-lone-surrogate':
        malformed = [dict(entry) for entry in documents]
        malformed[-1] = dict(malformed[-1], text=malformed[-1]['text'] + '\ud800')
        return malformed, receipt
    if kind == 'use-a-character-outside-the-basic-plane':
        # Appended, not inserted, so the receipt's offsets still describe the
        # text. Re-scan so the material binding is current: this is now a
        # supported scalar source, rather than a stale-material refusal.
        outside = [dict(entry) for entry in documents]
        outside[-1] = dict(outside[-1], text=outside[-1]['text'] + '\U0001f600')
        current = sensitive.resolve(outside, {'policyVersion': receipt['policyVersion'],
                                               'enabled': receipt['enabled']})
        return outside, current
    damaged = json.loads(json.dumps(receipt))
    damaged['resolutionVersion'] = 'sensitive-resolution-v0'
    return documents, damaged


def _preview_of(documents, receipt, layout, damage):
    given, damaged = _damage(damage, documents, receipt)
    try:
        built = preview.build_preview(given, damaged, layout)
    except preview.PreviewError as error:
        return {'documents': given, 'receipt': damaged, 'preview': None, 'error': error.code}
    return {'documents': given, 'receipt': damaged, 'preview': built, 'error': None}


def sweep():
    """Every invariant, measured over every case and both layouts."""
    checks = []
    record = lambda check_id, ok, detail: checks.append(  # noqa: E731
        {'id': check_id, 'ok': bool(ok), 'detail': detail})

    policy = _policy(ALL)
    built = []          # (case_id, layout, documents, receipt, listing, preview)
    failures = []
    for case_id, documents in _cases():
        try:
            receipt = sensitive.resolve(documents, policy)
        except sensitive.ResolutionError as error:
            failures.append('%s: 解析被拒 %s' % (case_id, error.code))
            continue
        listing = review.findings_list(receipt)
        for layout, _panes in preview.LAYOUTS:
            try:
                produced = preview.build_preview(documents, receipt, layout)
            except preview.PreviewError as error:
                failures.append('%s/%s: 预览被拒 %s' % (case_id, layout, error.code))
                continue
            built.append((case_id, layout, documents, receipt, listing, produced))

    # ------------------------------------------------------------------
    # (1) The preview is a projection of the list: one occurrence per row, so
    # nothing can be dropped on the way to the screen - and the two lists the
    # lawyer reads are keyed on the same occurrences, in the same order, which
    # is what "synchronised" means once it is written down.
    # ------------------------------------------------------------------
    row_mismatch, key_mismatch = [], []
    for case_id, layout, _documents, _receipt, listing, produced in built:
        label = '%s/%s' % (case_id, layout)
        total = sum(len(document['source']['occurrences']) for document in produced['documents'])
        if total != listing['stats']['rowCount'] or produced['stats']['occurrenceCount'] != total:
            row_mismatch.append(label)
        for document in produced['documents']:
            rows = [row for row in listing['rows'] if row['documentId'] == document['documentId']]
            occurrences = document['source']['occurrences']
            expected = [row['rowId'] for row in rows]
            if [occurrence['rowId'] for occurrence in occurrences] != expected:
                row_mismatch.append('%s/%s' % (label, document['documentId']))
            agent = document['agent']
            if agent is None:
                if not produced['publishable']:
                    continue
                key_mismatch.append('%s/%s: finished case without an Agent side' % (label, document['documentId']))
                continue
            if [span['rowId'] for span in agent['spans']] != expected:
                key_mismatch.append('%s/%s' % (label, document['documentId']))
    record('sweep-every-occurrence-appears-in-both-panes', not failures and not row_mismatch,
           '%d 份预览逐份等于清单的行（共 %d 处发现）' % (len(built), sum(
               entry[5]['stats']['occurrenceCount'] for entry in built)) if not failures and not row_mismatch
           else str((failures[:1] + row_mismatch[:2])))
    record('sweep-the-two-panes-key-the-same-occurrences', not key_mismatch,
           '原文与脱稿两侧逐份按同一顺序绑定同一批 rowId' if not key_mismatch else str(key_mismatch[:3]))

    # ------------------------------------------------------------------
    # (2) Each coordinate really holds its own text: the source span holds the
    # raw value, the Agent span holds the token.  Checked against the text, not
    # against the offsets the implementation used to build them.
    # ------------------------------------------------------------------
    source_slice, agent_slice, bounds = [], [], []
    for case_id, layout, _documents, _receipt, _listing, produced in built:
        label = '%s/%s' % (case_id, layout)
        for document in produced['documents']:
            text = document['source']['text']
            cursor = 0
            for occurrence in document['source']['occurrences']:
                start, end, raw = occurrence['start'], occurrence['end'], occurrence['text']
                if not 0 <= start < end <= len(text) or start < cursor:
                    bounds.append('%s/%s#%s' % (label, document['documentId'], occurrence['rowId']))
                cursor = end
                if text[start:end] != raw:
                    source_slice.append('%s/%s#%s' % (label, document['documentId'], occurrence['rowId']))
            agent = document['agent']
            if agent is None:
                continue
            agent_text = agent['text']
            spans, previous = agent['spans'], 0
            for span, occurrence in zip(spans, document['source']['occurrences']):
                start, end, token = span['start'], span['end'], occurrence['token']
                if not 0 <= start < end <= len(agent_text) or start < previous:
                    bounds.append('%s/%s#%s(agent)' % (label, document['documentId'], span['rowId']))
                previous = end
                if agent_text[start:end] != token:
                    agent_slice.append('%s/%s#%s' % (label, document['documentId'], span['rowId']))
    record('sweep-the-source-span-holds-the-raw-value', not source_slice,
           '原文侧每一处跨度的文本等于该发现的原文值' if not source_slice else str(source_slice[:3]))
    record('sweep-the-agent-span-holds-the-token', not agent_slice,
           'Agent 侧每一处跨度的文本等于该发现的建议代称' if not agent_slice else str(agent_slice[:3]))
    record('sweep-every-span-is-ordered-and-inside-its-own-text', not bounds,
           '两侧跨度逐份升序、互不重叠且落在各自身文本内' if not bounds else str(bounds[:3]))

    # ------------------------------------------------------------------
    # (3) The untouched text is identical on both sides.  This is what makes the
    # panes two views of *one* document rather than two documents that happen to
    # look alike: everything the redaction did not touch must be the same bytes.
    # ------------------------------------------------------------------
    gap_mismatch = []
    for case_id, layout, _documents, _receipt, _listing, produced in built:
        for document in produced['documents']:
            agent = document['agent']
            if agent is None:
                continue
            source_gaps = _oracle_gaps(document['source']['text'],
                                       [(occurrence['start'], occurrence['end'])
                                        for occurrence in document['source']['occurrences']])
            agent_gaps = _oracle_gaps(agent['text'],
                                      [(span['start'], span['end']) for span in agent['spans']])
            if source_gaps != agent_gaps:
                gap_mismatch.append('%s/%s/%s' % (case_id, layout, document['documentId']))
    record('sweep-the-untouched-text-is-identical', not gap_mismatch,
           '两侧未被替换的文字逐段逐字节相同' if not gap_mismatch else str(gap_mismatch[:3]))

    # ------------------------------------------------------------------
    # (4) The Agent side is the engine's own redaction, recomputed here, and it
    # rescans clean.  The residue is the independent measurement: the engine's
    # scanner run over the draft the Agent would receive.
    # ------------------------------------------------------------------
    oracle_mismatch, residue, source_clean = [], [], []
    for case_id, layout, documents, receipt, _listing, produced in built:
        if not produced['publishable']:
            continue
        expected = _oracle_agent_texts(documents, receipt)
        for document in produced['documents']:
            agent = document['agent']
            if agent is None or expected.get(document['documentId']) != agent['text']:
                oracle_mismatch.append('%s/%s/%s' % (case_id, layout, document['documentId']))
                continue
            if _oracle_residual(agent['text'], policy):
                residue.append('%s/%s/%s' % (case_id, layout, document['documentId']))
            # The control: the same scanner must still find the values in the
            # document as it arrived.  A case with nothing to redact would make
            # the residue measurement above true for free.
            if not _oracle_residual(document['source']['text'], policy):
                source_clean.append('%s/%s/%s' % (case_id, layout, document['documentId']))
    record('sweep-the-agent-text-is-the-engine-redaction', not oracle_mismatch,
           'Agent 侧文本逐份等于引擎自身的 redacted_case 输出' if not oracle_mismatch
           else str(oracle_mismatch[:3]))
    record('sweep-the-agent-text-rescans-clean', not residue,
           '对 Agent 侧文本重跑引擎扫描，逐份残留为零' if not residue else str(residue[:3]))
    record('sweep-the-source-text-still-rescans-dirty', not source_clean,
           '同一扫描器在原文侧仍报出发现（否则「零残留」是空话）' if not source_clean else str(source_clean[:3]))

    # ------------------------------------------------------------------
    # (5) No raw value survives on the Agent side, measured directly as well as
    # by the scanner.  The scanner answers "no *finding* survives"; this answers
    # "not even the exact string the receipt reported is there".
    # ------------------------------------------------------------------
    leaked = []
    for case_id, layout, _documents, _receipt, _listing, produced in built:
        for document in produced['documents']:
            agent = document['agent']
            if agent is None:
                continue
            for occurrence in document['source']['occurrences']:
                if occurrence['text'] in agent['text']:
                    leaked.append('%s/%s/%s#%s' % (case_id, layout, document['documentId'], occurrence['rowId']))
    record('sweep-no-raw-value-survives-on-the-agent-side', not leaked,
           'Agent 侧文本不含任何一条发现的原文值' if not leaked else str(leaked[:3]))

    # ------------------------------------------------------------------
    # (5b) ... and the boundary is not a colour.  The check above reads the
    # Agent *text*; this one reads the Agent *shape*, because a record that put
    # `{'values': [...]}` beside a correctly redacted text would pass that check
    # in full and still hand the Agent everything this task exists to withhold.
    # The control sits inside the same check: the internal record is
    # deliberately wider than the Agent one, so "the Agent record is bare" is
    # measured against a record that is not.
    # ------------------------------------------------------------------
    agent_shape, internal_breadth = [], 0
    for case_id, layout, _documents, _receipt, _listing, produced in built:
        for document in produced['documents']:
            label = '%s/%s/%s' % (case_id, layout, document['documentId'])
            agent = document['agent']
            if agent is not None:
                if set(agent) != {'text', 'length', 'spans'}:
                    agent_shape.append('%s: %s' % (label, sorted(agent)))
                for span in agent['spans']:
                    if set(span) != {'rowId', 'start', 'end'}:
                        agent_shape.append('%s#%s: %s' % (label, span.get('rowId'), sorted(span)))
            for occurrence in document['source']['occurrences']:
                internal_breadth += len(set(occurrence) - {'rowId', 'start', 'end'})
    record('sweep-the-agent-record-carries-nothing-else', not agent_shape and internal_breadth > 0,
           'Agent 侧逐份恰为 text/length/spans、每个跨度恰为 rowId/start/end；同一批发现留在内部侧的额外字段共 %d 个'
           % internal_breadth if not agent_shape and internal_breadth > 0
           else '%s%s' % (str(agent_shape[:3]),
                          '' if internal_breadth > 0 else '（内部侧没有更宽的记录，本检查是空话）'))

    # ------------------------------------------------------------------
    # (6) The internal side does carry them - otherwise (5) would be measuring a
    # preview that shows nothing anywhere.
    # ------------------------------------------------------------------
    internal_missing = []
    for case_id, layout, _documents, _receipt, _listing, produced in built:
        for document in produced['documents']:
            text = document['source']['text']
            for occurrence in document['source']['occurrences']:
                if occurrence['text'] not in text:
                    internal_missing.append('%s/%s/%s#%s' % (case_id, layout, document['documentId'],
                                                             occurrence['rowId']))
    record('sweep-the-internal-side-carries-the-values', not internal_missing,
           '原文侧逐份含其全部发现的原文值' if not internal_missing else str(internal_missing[:3]))

    # ------------------------------------------------------------------
    # (7) The boundary: exactly one Agent pane, last, and the two layouts differ
    # while both keeping the comparison.
    # ------------------------------------------------------------------
    audience_bad, layout_bad = [], []
    for case_id, layout, _documents, _receipt, _listing, produced in built:
        panes = produced['panes']
        agents = [pane for pane in panes if pane['audience'] == 'agent']
        if (len(agents) != 1 or panes[-1] is not agents[0] or produced['columns'] != len(panes)
                or any(pane['audience'] not in preview.AUDIENCES for pane in panes)):
            audience_bad.append('%s/%s' % (case_id, layout))
        present = [pane['paneId'] for pane in panes]
        if [pane for pane in preview.READING_PANES if pane not in present]:
            layout_bad.append('%s/%s' % (case_id, layout))
    record('sweep-exactly-one-agent-pane-and-it-is-last', not audience_bad,
           '每份预览恰有一个 Agent 栏且位于最右，各栏都声明了受众' if not audience_bad
           else str(audience_bad[:3]))
    record('sweep-every-layout-keeps-both-reading-panes', not layout_bad,
           '两种版式都同时保留原文与脱稿两栏' if not layout_bad else str(layout_bad[:3]))
    counts = sorted({entry[5]['columns'] for entry in built})
    record('sweep-the-two-layouts-really-differ', counts == [2, 3],
           '版式确实分为双栏与三栏（实测列数 %s）' % counts if counts == [2, 3] else '实测列数 %s' % counts)

    # ------------------------------------------------------------------
    # (8) The Agent pane refuses exactly when the case is unfinished, names the
    # occurrences that block it, and takes nothing else away.
    # ------------------------------------------------------------------
    refusal_bad, unfinished = [], []
    for case_id, layout, _documents, receipt, listing, produced in built:
        panes = {pane['paneId']: pane for pane in produced['panes']}
        # `.get` rather than an index: a preview that dropped a pane is a failure
        # this check must *report*, and an exception here would turn it into a
        # crashed harness instead - which the mutation bench would then read as
        # "caught by nothing", hiding the very defect it is looking for.
        agent, source_pane = panes.get(preview.AGENT_PANE), panes.get(preview.PANE_SOURCE)
        blocking = _oracle_blocking(listing['rows'])
        if blocking:
            unfinished.append(case_id)
        if agent is None:
            refusal_bad.append('%s/%s: no Agent pane at all' % (case_id, layout))
            continue
        if blocking:
            if (produced['publishable'] or agent['state'] != 'refused'
                    or agent['refusalCode'] != 'SENSITIVE_PREVIEW_AGENT_UNPUBLISHABLE'
                    or sorted(agent['blockingRowIds']) != sorted(blocking)
                    or source_pane is None or source_pane['state'] != 'rendered'):
                refusal_bad.append('%s/%s' % (case_id, layout))
            if any(document['agent'] is not None for document in produced['documents']):
                refusal_bad.append('%s/%s: refused pane with an Agent text' % (case_id, layout))
        elif agent['state'] != 'rendered' or agent['refusalCode'] is not None or agent['blockingRowIds']:
            refusal_bad.append('%s/%s: finished case with a refused pane' % (case_id, layout))
        if produced['publishable'] != (receipt.get('resolved') is True):
            refusal_bad.append('%s/%s: publishable disagrees with resolved' % (case_id, layout))
    record('sweep-an-unfinished-case-refuses-the-agent-pane', not refusal_bad,
           '未完成案件的 Agent 栏逐份具名拒绝并列出阻塞行，原文栏照常渲染' if not refusal_bad
           else str(refusal_bad[:3]))
    record('sweep-an-unfinished-case-is-really-measured', bool(unfinished),
           '样本中确有未完成案件（%s）' % '、'.join(sorted(set(unfinished))) if unfinished else '样本中没有任何未完成案件')
    rendered = [entry for entry in built if entry[5]['publishable']]
    record('sweep-a-finished-case-really-renders-the-agent-pane', bool(rendered),
           '%d 份预览来自可完成案件，Agent 栏确有内容可显示' % len(rendered) if rendered
           else '没有任何可完成案件，脱稿侧从未被渲染过')

    # ------------------------------------------------------------------
    # (9) The redaction really removes something, in both senses: characters
    # disappear, and at least one document's draft is shorter than its source.
    # Without this, "the draft is the redaction of the source" could be satisfied
    # by two identical strings.
    # ------------------------------------------------------------------
    shortened, substitutions = [], 0
    for case_id, layout, _documents, _receipt, _listing, produced in built:
        for document in produced['documents']:
            agent = document['agent']
            if agent is None:
                continue
            for occurrence in document['source']['occurrences']:
                substitutions += len(occurrence['text'])
            if agent['length'] < document['source']['length']:
                shortened.append('%s/%s/%s' % (case_id, layout, document['documentId']))
    record('sweep-the-redaction-really-removes-text', bool(shortened) and substitutions > 0,
           '%d 份脱稿短于其原文，共替换 %d 个字符' % (len(shortened), substitutions) if shortened
           else '没有任何脱稿短于原文')

    # ------------------------------------------------------------------
    # (10) Every refusal the vocabulary names must be producible from a real
    # input, or it is a promise with nothing behind it.  The three-document probe
    # is used for all of them so that dropping one document really leaves a case
    # behind rather than an empty list, which would be refused for a different
    # reason than the one under test.
    # ------------------------------------------------------------------
    refusals = {}
    probe_documents = PROBES['unplaced-name']
    probe_receipt = sensitive.resolve(probe_documents, policy)
    for damage in DAMAGES:
        refusals[damage] = _preview_of(probe_documents, probe_receipt,
                                       preview.DEFAULT_LAYOUT, damage)['error']
    try:
        preview.build_preview(probe_documents, probe_receipt, 'sideways')
    except preview.PreviewError as error:
        refusals['unknown-layout'] = error.code
    else:
        refusals['unknown-layout'] = None
    built_here = _preview_of(probe_documents, probe_receipt, preview.DEFAULT_LAYOUT, 'none')
    refusals['unfinished-case'] = {pane['paneId']: pane
                                   for pane in built_here['preview']['panes']}[preview.AGENT_PANE]['refusalCode']
    expected = {'none': None,
                'drop-a-document': 'SENSITIVE_PREVIEW_DOCUMENT_UNKNOWN',
                'tamper-an-offset': 'SENSITIVE_PREVIEW_INPUT_INVALID',
                'claim-the-case-is-resolved': 'SENSITIVE_PREVIEW_INPUT_INVALID',
                'relabel-the-receipt': 'SENSITIVE_PREVIEW_INPUT_INVALID',
                'use-a-character-outside-the-basic-plane': None,
                'use-a-lone-surrogate': 'SENSITIVE_PREVIEW_INPUT_INVALID',
                'unknown-layout': 'SENSITIVE_PREVIEW_LAYOUT_INVALID',
                'unfinished-case': 'SENSITIVE_PREVIEW_AGENT_UNPUBLISHABLE'}
    mismatched = {label: refusals[label] for label in expected if refusals[label] != expected[label]}
    record('sweep-every-refusal-is-producible', not mismatched,
           '四类拒绝码由 %d 组输入逐条触发：%s' % (len(expected), '、'.join(
               '%s→%s' % (label, refusals[label]) for label in expected)) if not mismatched
           else str(mismatched))

    return {'checks': checks,
            'measurements': {
                'cases': len({entry[0] for entry in built}),
                'layouts': len(preview.LAYOUTS),
                'previews': len(built),
                'publishablePreviews': len(rendered),
                'refusedAgentPanes': len(built) - len(rendered),
                'occurrences': sum(entry[5]['stats']['occurrenceCount'] for entry in built),
                'blockingOccurrences': sum(entry[5]['stats']['blockingCount'] for entry in built),
                'substitutedCharacters': substitutions,
                'unfinishedCases': sorted(set(unfinished)),
                'layoutColumns': counts,
                'refusals': refusals}}


def preview_request():
    """A list of preview requests read from stdin, for the cross-language check.

    The request is ``{'requests': [{'id', 'documents'|'case', 'layout', 'damage'}]}``
    and every answer carries the same keys whichever branch it took, so a caller
    never has to guess which shape a failure left behind.
    """
    request = json.loads(sys.stdin.read())
    wanted = request.get('requests', [])
    if type(wanted) is not list or not wanted:
        return {'results': [], 'error': 'NO_REQUESTS'}
    policy = _policy(request.get('enabled', ALL))
    results = []
    for entry in wanted:
        if type(entry) is not dict or type(entry.get('id')) is not str:
            return {'results': [], 'error': 'MALFORMED_REQUEST'}
        documents = entry.get('documents')
        if not documents and entry.get('case') in PROBES:
            documents = PROBES[entry['case']]
        if not documents:
            results.append({'id': entry['id'], 'documents': None, 'receipt': None,
                            'preview': None, 'refused': None, 'error': 'UNKNOWN_CASE'})
            continue
        try:
            receipt = sensitive.resolve(documents, policy, entry.get('decisions', []))
        except sensitive.ResolutionError as error:
            results.append({'id': entry['id'], 'documents': documents, 'receipt': None,
                            'preview': None, 'refused': error.code, 'error': None})
            continue
        outcome = _preview_of(documents, receipt, entry.get('layout', preview.DEFAULT_LAYOUT),
                              entry.get('damage', 'none'))
        results.append({'id': entry['id'], 'documents': outcome['documents'],
                        'receipt': outcome['receipt'], 'preview': outcome['preview'],
                        'refused': None, 'error': outcome['error']})
    return {'results': results}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('command', choices=('contract', 'sweep', 'preview'))
    arguments = parser.parse_args()
    if arguments.command == 'contract':
        document = preview.contract()
    elif arguments.command == 'sweep':
        document = sweep()
    else:
        document = preview_request()
    sys.stdout.write(json.dumps(document, ensure_ascii=True, sort_keys=True))
    return 0


if __name__ == '__main__':
    sys.exit(main())

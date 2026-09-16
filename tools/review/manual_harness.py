"""Acceptance harness for the hand-written word rules (T06.6, `sensitive-manual-v1`).

Not production code, and deliberately not a command of
``tools/review/region_harness.py``: that file is bound by the source hashes of the
T06.5 evidence, and re-pointing it would invalidate that evidence for no gain.  Each
board brings its own generator, exactly as the earlier contracts did.

Three commands, one JSON document on stdout:

``contract``  the layer's printed vocabulary, for the cross-language pin;
``plans``     a list of scripts read from stdin - a case name or explicit
              materials, then a sequence of `plan` / `add` / `revoke` / `draft` /
              `encode` / `decode` steps.  Every step's answer is returned whichever
              branch it took, so a caller can hold this implementation against the
              TypeScript contract on identical input;
``sweep``     the invariant checks.  This is the command the acceptance grades.

The sweep is written around one worry.  "The rule did what the lawyer asked and
nothing else" is the kind of claim that is easy to satisfy by accident.  A layer
that enumerated every occurrence for all three scopes would pass "the scope reached
the words"; a layer that redacted the whole material would pass "the selected words
are gone"; a layer that recomputed the draft from scratch but never re-derived the
enumeration would pass "the draft is the source minus the hits".  So every check
below is paired with something that fails when it becomes vacuous:

* the enumeration is re-derived here from the fixture's own text and the three
  scope definitions, so "the scope reached exactly these occurrences" is an
  independent computation rather than the plan's word for itself;
* the paragraphs and the segments are recomputed here by this file's own running
  pass, and required to *rejoin* to the hit through the newlines between them - so a
  selection shown in the wrong paragraph fails a check rather than looking
  plausible;
* the three scopes are measured on one selection, so "they are three different
  enumerations" is a statement about three numbers that differ (1, 2, 5) rather
  than about three names;
* the revoke is paired with its opposite: taking the two-rule draft and splicing the
  original words back at the rule's own source offsets is shown to produce a
  *different* text from the honest revocation, which is what makes "the draft is
  recomputed from the source" an observation rather than a promise;
* the corpus must contain a value the engine already found, a phrase that occurs
  inside itself, an empty paragraph and a material with no page map - otherwise
  four of the refusals above would be statements about an empty set;
* the two guard codes are declared as guards: no well-formed case may raise one, and
  the acceptance proves each load-bearing with a mutation.

No check here writes a `status`; the acceptance runner aggregates them.
"""
import argparse
import json
import os
import sys
import traceback
from pathlib import Path

REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core import sensitive  # noqa: E402
from desensitizer_core.sensitive import manual, review  # noqa: E402

ALL = list(sensitive.IMPLEMENTED_IDS)
FIXTURE = REPO / 'tests/product/fixtures/manual-materials.json'
# One salt for the whole harness.  It never leaves this file: the plans and the
# drafts that travel do not carry it, and the value digests the trail records are
# checked for shape rather than for a value a caller would have to share.
SALT = 't066-harness-salt'
ACTOR = 'lawyer-harness'
AT = '2026-09-12T09:00:00Z'

POLICY = {'policyVersion': sensitive.POLICY_VERSION, 'enabled': ALL}
THIS, AFTER, EVERY = manual.SCOPE_THIS, manual.SCOPE_AFTER, manual.SCOPE_ALL
PHONE = '13800138000'
IDENT = '110101198503050039'
NAME = '原告李四'
ZHANG = '张三'


# ---------------------------------------------------------------------------
# The corpus
# ---------------------------------------------------------------------------
def _fixture():
    return json.loads(FIXTURE.read_text(encoding='utf-8'))


def _corpus_cases():
    return [(entry['caseId'], entry['materials']) for entry in _fixture()['cases']]


def _fixture_case(case_id):
    for entry in _fixture()['cases']:
        if entry['caseId'] == case_id:
            return entry['materials']
    return None


def _listing(materials):
    """The findings list, derived by the T06.1 projection rather than assembled here."""
    documents = [{'documentId': material['documentId'], 'text': material['text']}
                 for material in materials]
    return review.findings_list(sensitive.resolve(documents, POLICY))


def _rows(materials):
    return _listing(materials)['rows']


def _text(materials, document_id):
    return next(material['text'] for material in materials
                if material['documentId'] == document_id)


def _journal():
    return manual.new_journal(review.REVIEW_VERSION, SALT)


def _request(document_id, start, end, category_id='phone', scope=THIS, token=None):
    return {'documentId': document_id, 'start': start, 'end': end,
            'categoryId': category_id, 'scope': scope, 'token': token}


def _hit_at(text, needle, occurrence=0):
    """This file's own locator: the n-th occurrence of `needle`, found by stepping one."""
    at, seen = -1, -1
    while seen < occurrence:
        at = text.find(needle, at + 1)
        if at == -1:
            raise AssertionError('%r does not occur %d times' % (needle, occurrence + 1))
        seen += 1
    return at, at + len(needle)


def _guards_stay_guards(error):
    """Guards are not refusals, so the helpers below let them through.

    A guard is this layer's own draft splicing measured: a well-formed script must
    never reach one.  A helper that swallowed it into a return code would turn "no
    well-formed case raises a guard" into a value nobody asserts on, and would leave
    the sweep to die later somewhere else - in the measuring that then reads a `None`
    draft - which is how a mutation that fires the right guard ends up reported
    against the wrong check.  Re-raised here, it is named where it happened.
    """
    if error.code in manual.ManualError.GUARD_CODES:
        raise error


def _refusal(call, code_of):
    """The code a call refuses with, or `None` when it accepts."""
    try:
        call()
    except code_of as error:
        _guards_stay_guards(error)
        return error.code
    return None


# ---------------------------------------------------------------------------
# This file's own reading of the specification.  Nothing below asks the engine
# anything: the paragraphs, the segments, the pages, the plain text and the three
# enumerations are all recomputed from the fixture's text.
# ---------------------------------------------------------------------------
def _paragraphs(text):
    """The text split on its newlines, empty paragraphs included, in one pass."""
    spans, start = [], 0
    for index, char in enumerate(text):
        if char == '\n':
            spans.append((start, index - start))
            start = index + 1
    spans.append((start, len(text) - start))
    return spans


def _segments(spans, start, end):
    pieces = []
    for index, (text_start, length) in enumerate(spans):
        low, high = max(start, text_start), min(end, text_start + length)
        if low < high:
            pieces.append({'paragraphIndex': index, 'start': low, 'end': high})
    return pieces


def _pages_of(page_map, start, end):
    if page_map is None:
        return []
    return [page['page'] for page in page_map if page['start'] < end and start < page['end']]


def _occurrences(text, needle):
    """Every start at which `needle` occurs, stepping one character at a time."""
    found, at = [], text.find(needle)
    while at != -1:
        found.append(at)
        at = text.find(needle, at + 1)
    return found


def _oracle_hits(materials, request):
    """The occurrences a request names, from the three scope definitions alone."""
    anchor = next(material for material in materials
                  if material['documentId'] == request['documentId'])
    needle = anchor['text'][request['start']:request['end']]
    if request['scope'] == THIS:
        targets = [(anchor, request['start'])]
    elif request['scope'] == AFTER:
        targets = [(anchor, at) for at in _occurrences(anchor['text'], needle)
                   if at >= request['start']]
    else:
        targets = [(material, at) for material in materials
                   for at in _occurrences(material['text'], needle)]
    return sorted([{'documentId': document['documentId'], 'start': at, 'end': at + len(needle)}
                   for document, at in targets],
                  key=lambda hit: (hit['documentId'], hit['start'], hit['end']))


def _plain(text, hits):
    """The text with the hits cut out - what the draft's plain pieces must be."""
    cursor, parts = 0, []
    for hit in sorted(hits, key=lambda entry: entry['start']):
        parts.append(text[cursor:hit['start']])
        cursor = hit['end']
    parts.append(text[cursor:])
    return ''.join(parts)


def _plan_of(materials, request, journal=None):
    return manual.plan_manual(materials, _listing(materials), journal or _journal(), request, SALT)


def _plan_or_refusal(materials, request, journal=None):
    try:
        return _plan_of(materials, request, journal), None
    except manual.ManualError as error:
        _guards_stay_guards(error)
        return None, error.code


def _add(materials, journal, request):
    try:
        return manual.add_rule(journal, materials, _listing(materials), request, ACTOR, AT, SALT), None
    except manual.ManualError as error:
        _guards_stay_guards(error)
        return None, error.code


def _add_or_refusal(materials, journal, request):
    outcome, code = _add(materials, journal, request)
    return (outcome['journal'] if outcome else None), code


def _revoke_or_refusal(materials, journal, rule_id):
    try:
        return manual.revoke_rule(journal, materials, _listing(materials), rule_id, ACTOR, AT, SALT), None
    except manual.ManualError as error:
        _guards_stay_guards(error)
        return None, error.code


def _draft_or_refusal(materials, journal):
    try:
        return manual.compose(materials, _listing(materials), journal, SALT), None
    except manual.ManualError as error:
        _guards_stay_guards(error)
        return None, error.code


def _draft_text(draft, document_id):
    return next(document['text'] for document in draft['documents']
                if document['documentId'] == document_id)


# The four scripts the sweep measures.  Each is a small case with a reason to exist:
# the every-material rule reaches all three materials; the same selection asked for
# once reaches one; the two-rule pair is what shows that a revocation withdraws one
# rule and nothing else; and the name rule comes before the phone rule in the text,
# which is what makes the in-place-undo demonstration bite.
def _every_material_rule(materials):
    text = _text(materials, 'm1')
    return _request('m1', *_hit_at(text, PHONE), scope=EVERY)


def _name_rule():
    return _request('m1', 0, len(NAME), 'name')


def _two_rules(materials):
    """`(journal, first, second)` with the phone rule then the name rule."""
    first = manual.add_rule(_journal(), materials, _listing(materials),
                            _every_material_rule(materials), ACTOR, AT, SALT)
    second = manual.add_rule(first['journal'], materials, _listing(materials),
                             _name_rule(), ACTOR, AT, SALT)
    return second['journal'], first['plan'], second['plan']


# ---------------------------------------------------------------------------
# The sweep
# ---------------------------------------------------------------------------
def _corpus_scripts():
    """One canonical request per corpus case, built before anything is measured.

    Kept outside the sweep so that a sweep which dies still says which guard fired:
    the scripts the guard measurement runs are the corpus's own, and they do not
    depend on any check having succeeded.
    """
    scripts, requests_used = [], {}
    for case_id, materials in _corpus_cases():
        text = materials[0]['text']
        # One canonical request per case, so a case with nothing in it is still
        # planned rather than skipped.
        request = _request(materials[0]['documentId'], 0, min(4, len(text)), 'name')
        if case_id == 'm1':
            request = _every_material_rule(materials)
        requests_used[case_id] = request
        scripts.append((materials, request))
    return scripts, requests_used


def sweep():
    """Every invariant, measured over every case.

    The corpus's scripts are built first and the measuring runs inside a guard,
    because a probe that dies without saying which check it died in leaves a reader
    with an empty answer - and an empty answer is shaped exactly like "nothing was
    wrong".  When a mutation deliberately breaks the engine the sweep is expected to
    go red; it is not expected to vanish.  So the check list is created here and
    handed to the measuring, which returns only its measurements: whatever the
    measuring recorded before it died survives, one named check is appended for the
    death itself, and `_guards_raised` is run again on the way out so a reader still
    learns which guard code fired.

    A guard firing on a well-formed script is not an anonymous death: it is exactly
    what check (21) asserts cannot happen, so that check - not a generic "the sweep
    ran to the end" - is the one failed, with the guard's own name in the detail.
    """
    corpus_scripts, requests_used = _corpus_scripts()
    checks = []
    try:
        return {'checks': checks, 'measurements': _measure(corpus_scripts, requests_used, checks)}
    except manual.ManualError as error:
        if error.code in manual.ManualError.GUARD_CODES:
            checks.append({'id': 'no-well-formed-case-raises-a-guard', 'ok': False,
                           'detail': '一条良构脚本触发了守卫码 %s：%s（守卫只该在草稿拼接出错时响）'
                                     % (error.code, error)})
        else:
            checks.append({'id': 'the-sweep-ran-to-the-end', 'ok': False,
                           'detail': '扫描台被拒绝码 %s 终止于测量途中：%s'
                                     % (error.code, _where(error))})
        return {'checks': checks, 'measurements': {'guardsRaised': _guards_raised(corpus_scripts),
                                                   'crashedWith': '%s: %s'
                                                                  % (type(error).__name__, error)}}
    except Exception as error:  # noqa: BLE001 - a probe that dies silently is not a probe
        checks.append({'id': 'the-sweep-ran-to-the-end', 'ok': False,
                       'detail': '扫描台被自身异常终止：%s: %s（%s）'
                                 % (type(error).__name__, error, _where(error))})
        return {'checks': checks, 'measurements': {'guardsRaised': _guards_raised(corpus_scripts),
                                                   'crashedWith': '%s: %s'
                                                                  % (type(error).__name__, error)}}


def _where(error):
    """The last frame of the traceback, so a death names its own line."""
    frames = traceback.extract_tb(error.__traceback__)
    if not frames:
        return '位置未知'
    last = frames[-1]
    return '%s:%d in %s' % (os.path.basename(last.filename), last.lineno, last.name)


def _measure(corpus_scripts, requests_used, checks):
    def record(check_id, ok, detail):
        checks.append({'id': check_id, 'ok': bool(ok), 'detail': detail})

    built, failures, outcomes = [], [], {}
    for case_id, materials in _corpus_cases():
        rows = _rows(materials)
        plan, code = _plan_or_refusal(materials, requests_used[case_id])
        outcomes[case_id] = code
        if plan is None:
            failures.append('%s: 被拒 %s' % (case_id, code))
            continue
        built.append((case_id, materials, rows, plan))
    record('every-corpus-case-produced-a-plan', not failures,
           '%d 个语料案件全部产出计划' % len(built) if not failures
           else '未产出：%s' % failures)

    m1 = _fixture_case('m1')
    m1_rows = _rows(m1)
    m1_text = _text(m1, 'm1')

    # (1) The paragraphs *are* the text, read in one pass, and the page map is a
    # partition of it.  Both recomputed here: an engine checking its own join proves
    # nothing, and a page map with a hole in it would report a hit on no page while
    # every number beside it still looked reasonable.
    bad_paragraphs, bad_pages, tiles = [], [], 0
    for case_id, materials, _rows_, plan in built:
        for material in plan['materials']:
            spans = _paragraphs(material['text'])
            listed = [(paragraph['textStart'], paragraph['length']) for paragraph in material['paragraphs']]
            if listed != spans or [paragraph['index'] for paragraph in material['paragraphs']] \
                    != list(range(len(spans))):
                bad_paragraphs.append('%s/%s' % (case_id, material['documentId']))
            joined = '\n'.join(material['text'][start:start + length] for start, length in spans)
            if joined != material['text']:
                bad_paragraphs.append('%s/%s 拼不回原文' % (case_id, material['documentId']))
            tiles += 1
            if material['pages'] is not None:
                cursor = 0
                for page in material['pages']:
                    if page['start'] != cursor or page['end'] <= page['start'] \
                            or page['end'] > len(material['text']):
                        bad_pages.append('%s/%s#%d' % (case_id, material['documentId'], page['page']))
                    cursor = page['end']
                if cursor != len(material['text']):
                    bad_pages.append('%s/%s 未被页码铺满' % (case_id, material['documentId']))
    record('the-paragraphs-tile-the-text-and-the-page-map-tiles-it-too',
           not bad_paragraphs and not bad_pages,
           '%d 份材料的段落由本文件重新一遍划分、逐段拼回原文，页码是一张划分（%d 份声明了页码）'
           % (tiles, sum(1 for _c, _m, _r, p in built
                         for material in p['materials'] if material['pages'] is not None))
           if not (bad_paragraphs or bad_pages) else str((bad_paragraphs + bad_pages)[:3]))

    # (2) A hit's segments are the pieces of it that lie inside a paragraph, and they
    # rejoin to the hit through the newlines between them.  Re-derived here, so "the
    # selection is in this paragraph" is a computation rather than a field the engine
    # filled in - a screen that marked the wrong run of text would fail this.
    segment_bad, rejoined, segments_total = [], 0, 0
    for case_id, _materials, _rows_, plan in built:
        for material in plan['materials']:
            spans = _paragraphs(material['text'])
            for hit in material['hits']:
                expected = _segments(spans, hit['start'], hit['end'])
                listed = [{'paragraphIndex': segment['paragraphIndex'], 'start': segment['start'],
                           'end': segment['end']} for segment in hit['segments']]
                if listed != expected:
                    segment_bad.append('%s/%s@%d' % (case_id, hit['documentId'], hit['start']))
                    continue
                segments_total += len(expected)
                if expected[0]['start'] != hit['start'] or expected[-1]['end'] != hit['end']:
                    segment_bad.append('%s 分段没有铺满命中' % case_id)
                # The words of the hit are its segments read in order, with the
                # newlines that sat between them put back.
                words, cursor = [], hit['start']
                for segment in expected:
                    if segment['start'] != cursor:
                        words.append('\n' * (segment['start'] - cursor))
                    words.append(material['text'][segment['start']:segment['end']])
                    cursor = segment['end']
                if ''.join(words) != hit['text']:
                    segment_bad.append('%s 分段拼不回命中' % case_id)
                else:
                    rejoined += 1
                if [expected[0]['paragraphIndex'], expected[-1]['paragraphIndex']] \
                        != [hit['firstParagraph'], hit['lastParagraph']]:
                    segment_bad.append('%s 首末段落与分段不符' % case_id)
    record('a-hits-segments-rejoin-to-the-hit', not segment_bad,
           '本文件重新划分段落并算出每个命中落在哪些段里：%d 个命中、%d 个分段，逐段拼回命中本身'
           % (rejoined, segments_total) if not segment_bad else str(segment_bad[:3]))

    # (3) A cross-paragraph selection is not a special case: it is a hit whose
    # segments are more than one, and the segments rejoin through the newline between
    # them.  The control is the same material's first paragraph asked for on its own.
    crossing = _fixture_case('crossing')
    crossing_text = _text(crossing, 'c1')
    crossing_spans = _paragraphs(crossing_text)
    across_plan, across_code = _plan_or_refusal(
        crossing, _request('c1', crossing_spans[0][0] + 2, crossing_spans[1][0] + 2, 'name'))
    inside_plan, inside_code = _plan_or_refusal(
        crossing, _request('c1', crossing_spans[1][0] + 2, crossing_spans[1][0] + 6, 'name'))
    across_hit = across_plan['materials'][0]['hits'][0] if across_plan else None
    inside_hit = inside_plan['materials'][0]['hits'][0] if inside_plan else None
    record('a-cross-paragraph-selection-is-one-hit-with-two-segments',
           across_code is None and inside_code is None and across_hit is not None
           and inside_hit is not None
           and len(across_hit['segments']) == 2 and len(inside_hit['segments']) == 1
           and [segment['paragraphIndex'] for segment in across_hit['segments']] == [0, 1]
           and '\n' in across_hit['text']
           and len(across_hit['text']) == across_hit['end'] - across_hit['start']
           and across_hit['firstParagraph'] == 0 and across_hit['lastParagraph'] == 1,
           '跨段选区是一个命中、两个分段（第 0 段与第 1 段之间隔着换行，分段经它拼回选区，全文 %d 字）；'
           '对照：同一材料第一段内的选区只有一个分段'
           % len(across_hit['text']) if across_hit and inside_hit else str(across_code or inside_code))

    # (4) A selection may not begin or end on a newline, and the same selection moved
    # by one character is accepted - so the refusal is about the boundary rather than
    # about the text.
    newline = crossing_spans[1][0] - 1
    on_newline, _code = _plan_or_refusal(crossing, _request('c1', newline, newline + 4, 'name'))
    inside_line, inside_code2 = _plan_or_refusal(crossing, _request('c1', newline + 1, newline + 5, 'name'))
    ended_on, _code2 = _plan_or_refusal(crossing, _request('c1', newline - 3, newline + 1, 'name'))
    record('a-selection-may-not-begin-or-end-on-a-newline',
           _code == 'SENSITIVE_MANUAL_SELECTION_INVALID'
           and _code2 == 'SENSITIVE_MANUAL_SELECTION_INVALID'
           and inside_line is not None,
           '起于第 %d 个字符（换行）被拒 %s；止于换行被拒 %s；对照：从换行后一个字符开始，同一句话被接受'
           % (newline, _code, _code2))

    # (5) The empty paragraph is a paragraph, and it contributes no segment: it has no
    # characters to be part of a selection, so a selection that crosses it has two
    # segments on either side of the blank line rather than three.
    m1_spans = _paragraphs(m1_text)
    spanning = _request('m1', m1_spans[0][0] + m1_spans[0][1] - 1, m1_spans[3][0] + 4, 'name')
    spanning_plan, spanning_code = _plan_or_refusal(m1, spanning)
    spanning_hit = spanning_plan['materials'][0]['hits'][0] if spanning_plan else None
    record('the-empty-paragraph-is-a-paragraph-and-contributes-no-segment',
           spanning_code is None and spanning_hit is not None and len(m1_spans) == 4
           and m1_spans[2][1] == 0
           and [segment['paragraphIndex'] for segment in spanning_hit['segments']] == [0, 1, 3]
           and '\n\n' in spanning_hit['text'],
           'm1 有 4 段（第 3 段为空、长 0）；跨过空段的选区有 3 个分段（第 0、1、3 段），'
           '空段没有分段，选区里的两个换行原样保留')

    # (6) The three scopes are three enumerations, measured on one selection, and the
    # enumeration is re-derived here from the scope definitions.
    phone_hit = _hit_at(m1_text, PHONE)
    later_phone = _hit_at(m1_text, PHONE, 1)
    scopes, forward = {}, []
    scope_bad = []
    for scope in (THIS, AFTER, EVERY):
        request = _request('m1', *(later_phone if scope == AFTER else phone_hit), scope=scope)
        plan, code = _plan_or_refusal(m1, request)
        if plan is None:
            scope_bad.append('%s 被拒 %s' % (scope, code))
            continue
        listed = sorted([{'documentId': hit['documentId'], 'start': hit['start'], 'end': hit['end']}
                         for material in plan['materials'] for hit in material['hits']],
                        key=lambda hit: (hit['documentId'], hit['start'], hit['end']))
        if listed != _oracle_hits(m1, request):
            scope_bad.append('%s 的命中集与规格不符' % scope)
        scopes[scope] = len(listed)
        if scope == AFTER:
            forward = sorted(hit['start'] for hit in listed)
    record('the-three-scopes-are-three-enumerations',
           not scope_bad and scopes.get(THIS) == 1 and scopes.get(AFTER) == 2 and scopes.get(EVERY) == 5
           and forward and all(at >= later_phone[0] for at in forward),
           '同一个选区（m1 的第二处电话，起点 %d）：仅本处 %s 处、当前位置及后文 %s 处（起点 %s，全部不早于选区起点）、'
           '全部材料 %s 处；三者的命中集都由本文件按范围定义独立重推'
           % (later_phone[0], scopes.get(THIS), scopes.get(AFTER), forward, scopes.get(EVERY))
           if not scope_bad else str(scope_bad[:3]))

    # (7) The counts are the enumeration's own lengths and the pages are the map's
    # own reading: an act whose reach is estimated is an act whose reach nobody read.
    plan_all, _code = _plan_or_refusal(m1, _every_material_rule(m1))
    listed_hits = [hit for material in plan_all['materials'] for hit in material['hits']]
    counted = sum(entry['hitCount'] for entry in plan_all['byMaterial'])
    page_bad = []
    for material in plan_all['materials']:
        for hit in material['hits']:
            if hit['pages'] != _pages_of(material['pages'], hit['start'], hit['end']):
                page_bad.append('%s@%d' % (hit['documentId'], hit['start']))
    record('the-counts-and-the-pages-are-the-enumerations-own-lengths',
           plan_all['hitCount'] == len(listed_hits) == counted == plan_all['crossMaterialHitCount']
           and plan_all['affectedMaterialCount'] == len(plan_all['materials']) == 3
           and plan_all['stats']['crossMaterial'] is True
           and [entry['documentId'] for entry in plan_all['byMaterial']] == ['m1', 'm2', 'm3']
           and [entry['hitCount'] for entry in plan_all['byMaterial']] == [3, 1, 1]
           and not page_bad,
           '全部材料：%d 个命中＝3 份材料逐份计数之和＝逐份命中数 3/1/1；每个命中的页码由本文件'
           '从页码表重推（m1 的两处在第 1 页、一处在第 2 页；未声明页码的材料落在「没有页码」）'
           % len(listed_hits) if not page_bad else str(page_bad[:3]))

    # (8) The tokens.  Words the engine already named are offered that name; words it
    # never named are minted from the category's own label and the lowest free
    # ordinal; a name standing for something else is refused, and the same words
    # under the same name are the consistency case rather than an error.
    phone_rows = [row for row in m1_rows if row['text'] == PHONE]
    existing = sorted({row['suggestedToken'] for row in phone_rows if row['suggestedToken']})
    phone_plan = _plan_or_refusal(m1, _request('m1', *phone_hit, scope=EVERY))[0]
    name_plan = _plan_or_refusal(m1, _name_rule())[0]
    taken = {row['suggestedToken'] for row in m1_rows if row['suggestedToken']}
    ordinal, free = 1, None
    while free is None:
        free = '【姓名%d】' % ordinal if '【姓名%d】' % ordinal not in taken else None
        ordinal += 1
    zhang_token = next((row['suggestedToken'] for row in m1_rows
                        if row['text'] == ZHANG and row['suggestedToken']), None)
    stolen, stolen_code = _plan_or_refusal(
        m1, _request('m1', *phone_hit, 'name', token=zhang_token))
    consistent, consistent_code = _plan_or_refusal(
        m1, _request('m1', *phone_hit, token=existing[0] if existing else None))
    record('the-token-is-the-existing-name-or-minted-from-the-categorys-label',
           len(existing) == 1 and phone_plan is not None and name_plan is not None
           and phone_plan['token']['suggested'] == existing[0]
           and phone_plan['token']['suggestedFrom'] == 'existing'
           and name_plan['token']['suggestedFrom'] == 'minted'
           and name_plan['token']['suggested'] == free
           and name_plan['token']['suggested'] not in taken
           and stolen_code == 'SENSITIVE_MANUAL_TOKEN_TAKEN'
           and consistent_code is None and zhang_token is not None,
           '电话在案已有 %s（沿用，来源 existing，%d 处命中）；引擎从未命名的那个姓名（%d–%d）'
           '由类别标签铸出 %s（来源 minted，本文件按「最低未占用序号」独立算出同一个，'
           '未与在案 %d 个代称冲突）；改用 %s 命名别的值被拒 %s；同一串字用同一代称被接受（%s）'
           % (existing[0] if existing else '—', phone_plan['hitCount'] if phone_plan else 0,
              *_hit_at(m1_text, NAME),
              name_plan['token']['suggested'] if name_plan else '—', len(taken),
              zhang_token, stolen_code, consistent_code or '产出'))

    # (9) Half of a value the engine already found is the leak this layer refuses;
    # the whole of it is allowed and reported as subsumed, because the answer to
    # "you only took half" is "take all of it".
    id_row = next(row for row in m1_rows if row['categoryId'] == 'id_card')
    half = (id_row['start'] + id_row['end']) // 2
    partial_a, partial_code_a = _plan_or_refusal(
        m1, _request('m1', id_row['start'], half, 'id_card'))
    partial_b, partial_code_b = _plan_or_refusal(
        m1, _request('m1', half, id_row['end'], 'id_card'))
    subsumed, subsumed_code = _plan_or_refusal(
        m1, _request('m1', id_row['start'], id_row['end'], 'id_card'))
    record('half-of-a-value-is-refused-and-the-whole-of-it-is-subsumed',
           id_row['text'] == IDENT
           and partial_code_a == partial_code_b == 'SENSITIVE_MANUAL_ENTITY_PARTIAL'
           and subsumed_code is None
           and subsumed is not None
           and [entry['rowId'] for entry in subsumed['subsumed']] == [id_row['rowId']]
           and subsumed['stats']['subsumedRowCount'] == 1
           and subsumed['hitCount'] == 1,
           '只盖住身份证号的前半（%d–%d）与后半都被具名拒绝 %s；整段盖住则被接受，并把这行记为已包含'
           '（subsumed 1 行，不是「多遮了一处」）'
           % (id_row['start'], half, partial_code_a))

    # (10) A phrase that occurs inside itself is a refusal rather than a choice
    # between two hits, and the control is the same words asked for once.
    overlap = _fixture_case('overlap')
    overlap_text = _text(overlap, 'o1')
    self_overlap, self_code = _plan_or_refusal(
        overlap, _request('o1', *_hit_at(overlap_text, 'aa'), 'name', scope=EVERY))
    once = _plan_or_refusal(overlap, _request('o1', *_hit_at(overlap_text, 'aa'), 'name'))[0]
    record('a-phrase-that-occurs-inside-itself-is-refused-rather-than-ordered',
           self_code == 'SENSITIVE_MANUAL_HITS_OVERLAP' and once is not None
           and once['hitCount'] == 1 and len(_occurrences(overlap_text, 'aa')) == 2,
           '选区长度 %d 的两处命中互相重叠（该短语出现在它自己里面：在 %s 各出现一次），'
           '按全部材料枚举被具名拒绝 %s（先拼接哪一处不可发明）；'
           '对照：同一个选区只取本处则是一个命中'
           % (_hit_at(overlap_text, 'aa')[1] - _hit_at(overlap_text, 'aa')[0],
              _occurrences(overlap_text, 'aa'), self_code))

    # (11) Two rules may not cover the same words, and withdrawing the first releases
    # them: the draft is a function of the rules still in force.
    first_rule = manual.add_rule(_journal(), m1, _listing(m1),
                                 _every_material_rule(m1), ACTOR, AT, SALT)
    covered = _hit_at(m1_text, '备用电话 ' + PHONE)
    overlap_outcome, overlap_code = _add(m1, first_rule['journal'],
                                         _request('m1', covered[0], covered[1]))
    freed = manual.revoke_rule(first_rule['journal'], m1, _listing(m1),
                               'rule-000001', ACTOR, AT, SALT)
    after_free, after_code = _plan_or_refusal(m1, _request('m1', covered[0], covered[1]), freed)
    record('two-rules-may-not-cover-the-same-words-and-a-revoke-releases-them',
           covered[1] == _hit_at(m1_text, PHONE, 1)[1]
           and overlap_code == 'SENSITIVE_MANUAL_RULE_OVERLAP'
           and after_code is None and after_free is not None and after_free['hitCount'] == 1,
           '第二处电话已被第一条规则盖住（选区 %d–%d 与命中 %d–%d 重叠），再加一条被具名拒绝 %s；'
           '撤销第一条后再加同一个选区被接受（%d 个命中）'
           % (covered[0], covered[1], *_hit_at(m1_text, PHONE, 1), overlap_code,
              after_free['hitCount'] if after_free else 0))

    # (12) A revoke is a new record and the rule it withdraws is still there - the
    # trail grows, it is not rewritten.
    journal, _first_plan, second_plan = _two_rules(m1)
    revoked = manual.revoke_rule(journal, m1, _listing(m1), 'rule-000001', ACTOR, AT, SALT)
    twice, twice_code = _revoke_or_refusal(m1, revoked, 'rule-000001')
    record('a-revoke-is-a-new-record-and-withdrawing-twice-is-refused',
           len(journal['records']) == 2 and len(revoked['records']) == 3
           and revoked['records'][:2] == journal['records']
           and revoked['records'][2]['kind'] == 'revoke'
           and revoked['records'][2]['ruleId'] == 'rule-000001'
           and revoked['records'][2]['revokes'] == 1
           and twice_code == 'SENSITIVE_MANUAL_REVOKE_STALE',
           '2 条记录添加后撤销成为第 3 条记录（kind=revoke，revokes=1），前两条逐字节不变；'
           '对同一条规则撤销两次被拒 %s' % twice_code)

    # (13) The headline, in its manual-rule form: revoking an earlier rule cannot
    # resurrect what a later rule has since covered.  And its opposite, measured on
    # the produced text rather than on the rule list.
    with_both, code_both = _draft_or_refusal(m1, journal)
    revoked_phone, code_revoked = _draft_or_refusal(m1, revoked)
    revoked_name = manual.revoke_rule(journal, m1, _listing(m1), 'rule-000002', ACTOR, AT, SALT)
    without_name, _code = _draft_or_refusal(m1, revoked_name)
    record('revoking-one-rule-does-not-restore-what-another-has-since-covered',
           code_both is None and code_revoked is None and without_name is not None
           and PHONE not in _draft_text(with_both, 'm1') and NAME not in _draft_text(with_both, 'm1')
           and PHONE in _draft_text(revoked_phone, 'm1')
           and NAME not in _draft_text(revoked_phone, 'm1')
           and NAME in _draft_text(without_name, 'm1')
           and PHONE not in _draft_text(without_name, 'm1'),
           '两条规则都在时 m1 里的电话与那个姓名都不见；撤销电话规则后电话回来了、而名字仍然不见'
           '（撤销没有把另一条规则已经遮掉的字放回来）；反过来撤销名字规则则恰好互补')

    # (14) The draft is the source minus the hits, plus one token per hit - and the
    # offsets index the *source*, which is what makes splicing the original back at
    # the rule's own offsets a different text from the honest revocation.
    plain_bad, tokens_bad, pieces_total = [], [], 0
    for material in with_both['documents']:
        source = _text(m1, material['documentId'])
        mines = [hit for hit in with_both['hits'] if hit['documentId'] == material['documentId']]
        pieces = material['pieces']
        pieces_total += len(pieces)
        if ''.join(piece['text'] for piece in pieces) != material['text']:
            plain_bad.append('%s 的分段拼不出草稿' % material['documentId'])
        plain = ''.join(piece['text'] for piece in pieces if piece['kind'] == 'plain')
        if plain != _plain(source, mines):
            plain_bad.append('%s 的非命中部分不是原文减去命中' % material['documentId'])
        tokens = [piece['ruleId'] for piece in pieces if piece['kind'] == 'token']
        if tokens != [hit['ruleId'] for hit in sorted(mines, key=lambda hit: hit['start'])]:
            tokens_bad.append(material['documentId'])
    naive = _draft_text(with_both, 'm1')
    selection = second_plan['selection']
    spliced = naive[:selection['start']] + m1_text[selection['start']:selection['end']] \
        + naive[selection['end']:]
    record('the-draft-is-the-source-minus-the-hits-and-one-token-per-hit',
           not plain_bad and not tokens_bad
           and with_both['stats']['replacedHitCount'] == len(with_both['hits'])
           and with_both['stats']['tokenCount'] == len(with_both['hits'])
           and with_both['stats']['draftLength']
           == with_both['stats']['plainCharacterCount'] + sum(
               len(rule['token']) * rule['hitCount'] for rule in with_both['rules'] if rule['inForce']),
           '%d 个材料的分段逐段拼回草稿、非命中部分是原文减去命中（由本文件独立重算）；'
           '%d 个命中＝%d 个代称分段；草稿长度＝非命中字数＋每个命中一个代称' 
           % (len(with_both['documents']), len(with_both['hits']), with_both['stats']['tokenCount'])
           if not (plain_bad or tokens_bad) else str((plain_bad + tokens_bad)[:3]))
    # The demonstration: the rule's offsets index the material, not the draft.
    record('a-draft-cannot-be-undone-by-splicing-the-original-back-in-place',
           spliced != _draft_text(without_name, 'm1') and pieces_total > 0,
           '把姓名那条规则按它记录的源坐标 %d–%d 直接拼回两规则草稿，得到的文本与「如实撤销后重算」的草稿不同：'
           '规则记录的是**材料**的坐标，草稿里同一处已经不在那个位置，所以撤销只能是重算而不是回填'
           % (selection['start'], selection['end']))

    # (15) The rules survive a step change: the trail is bytes, and reading it back
    # gives a state that plans and composes identically.
    typed = manual.encode(journal)
    reread = manual.decode(typed)
    # A selection the two rules above do not already cover, so the plan made against
    # the re-read state is an ordinary plan rather than an overlap refusal.
    round_trip_request = _request('m1', id_row['start'], id_row['end'], 'id_card')
    same_plan = _plan_or_refusal(m1, round_trip_request, reread)[0]
    reread_draft, reread_code = _draft_or_refusal(m1, reread)
    fresh_plan = _plan_or_refusal(m1, round_trip_request, journal)[0]
    record('the-trail-survives-a-step-change-and-encodes-to-one-spelling',
           manual.encode(reread) == typed
           and manual.encode(manual.decode(manual.encode(reread))) == typed
           and reread_code is None and reread_draft == with_both
           and same_plan is not None and fresh_plan is not None
           and same_plan['planDigest'] == fresh_plan['planDigest'],
           '日记编码为 %d 字节规范文本（重读后再编码逐字节相同，再读一遍仍是同一串字节）；用重读的状态作出的'
           '草稿与原来逐键相同，用重读的状态作的计划摘要 %s 也与原来一致——规则状态是会话持有的，切换步骤'
           '只是把同一串字节再读一遍'
           % (len(typed), (same_plan or {}).get('planDigest', '—')[:16]))

    # (16) The trail holds no selected words, and the token it does hold is the
    # published replacement rather than the secret.
    spelled = typed.decode('utf-8')
    record('the-trail-holds-no-selected-words',
           PHONE not in spelled and '李四' not in spelled and IDENT not in spelled
           and with_both['rules'][1]['token'] in spelled,
           '日记（%d 字节）里不出现电话号、身份证号与姓名，只出现代称 %s 与值的摘要——'
           '记录装不下所选文字，所以记录抄不走它'
           % (len(typed), with_both['rules'][1]['token']))

    # (17) A rule whose words have moved, a rule naming a material this case does not
    # have, and a trail with a gap are all refusals by name.
    moved = json.loads(json.dumps(m1))
    moved[0]['text'] = '原告王五' + moved[0]['text'][len(NAME):]
    stale_code = _refusal(lambda: manual.replay(journal, moved, _listing(moved), SALT),
                          manual.ManualError)
    small = [material for material in m1 if material['documentId'] == 'm1']
    unknown_code = _refusal(
        lambda: manual.replay(manual.add_rule(_journal(), m1, _listing(m1),
                                              _request('m2', *_hit_at(_text(m1, 'm2'), PHONE)),
                                              ACTOR, AT, SALT)['journal'],
                              small, _listing(small), SALT), manual.ManualError)
    gap = json.loads(json.dumps(journal))
    gap['records'] = gap['records'][1:]
    gap_code = _refusal(lambda: manual.decode((json.dumps(gap, sort_keys=True,
                                                          separators=(',', ':'),
                                                          ensure_ascii=False) + '\n').encode('utf-8')),
                        manual.ManualError)
    record('a-moved-rule-a-missing-material-and-a-gap-in-the-trail-are-refused-by-name',
           stale_code == 'SENSITIVE_MANUAL_RULE_STALE'
           and unknown_code == 'SENSITIVE_MANUAL_RULE_UNKNOWN'
           and gap_code == 'SENSITIVE_MANUAL_JOURNAL_TAMPERED',
           '所选文字被换成同长的别的字后规则被拒 %s（规则记录了值的摘要，所以它不能被挪到别的字上）；'
           '规则点名的材料不在案被拒 %s；日记删掉中间一条记录被拒 %s'
           % (stale_code, unknown_code, gap_code))

    # (18) A draft reports how much of the case is still undecided rather than
    # implying the case is finished.
    unplaced = len([row for row in m1_rows if row['entityId'] is None])
    record('the-draft-reports-what-it-is-not',
           with_both['stats']['unplacedRowCount'] == unplaced
           and with_both['stats']['inForceCount'] == 2
           and with_both['stats']['replacedRuleCount'] == 2
           and with_both['stats']['hitCount'] == 6
           and with_both['stats']['affectedMaterialCount'] == 3
           and 'publishable' not in with_both and 'published' not in with_both,
           '草稿带上了「引擎还没能落位的 %d 行」，并且不带任何可发布性的结论（判定是决定层的问题）；'
           '在效规则 2 条、命中 6 处、涉及 3 份材料' % unplaced)

    # (19) The same input gets the same answer twice - a refusal that is not
    # reproducible is a coin toss, and so is an acceptance.
    again = {case_id: _plan_or_refusal(materials, requests_used[case_id])[1]
             for case_id, materials in _corpus_cases()}
    record('the-same-input-is-answered-the-same-way-twice',
           again == outcomes and len(again) == len(_corpus_cases())
           and not any(outcomes.values()),
           '语料中 %d 个案件各按同一请求再计划一次，答案与第一次逐案相同（全部被接受：%s）'
           % (len(again), '、'.join('%s→%s' % (key, value or '产出')
                                   for key, value in sorted(outcomes.items()))))

    # (20) Every code the vocabulary names has an input behind it - except the two
    # that are guards, which are declared rather than faked into reachability.
    produced = {
        'empty-case': _refusal(lambda: manual.plan_manual([], _listing(m1), _journal(),
                                                          _request('m1', 0, 4, 'name'), SALT),
                               manual.ManualError),
        'bad-scope': _plan_or_refusal(m1, _request('m1', 0, 4, 'name', scope='everywhere'))[1],
        'bad-category': _plan_or_refusal(m1, _request('m1', 0, 4, 'nope'))[1],
        'unknown-document': _plan_or_refusal(m1, _request('nope', 0, 4, 'name'))[1],
        'bad-selection': _plan_or_refusal(m1, _request('m1', 4, 4, 'name'))[1],
        'bad-token': _plan_or_refusal(m1, _request('m1', 0, 4, 'name', token='nope'))[1],
        'token-taken': stolen_code,
        'entity-partial': partial_code_a,
        'rule-overlap': overlap_code,
        'hits-overlap': self_code,
        'rule-unknown': unknown_code,
        'rule-stale': stale_code,
        'revoke-stale': twice_code,
        'journal-tampered': gap_code,
    }
    raised = {code for code in produced.values() if code}
    guards = set(manual.ManualError.GUARD_CODES)
    vocabulary = set(manual.ManualError.CODES) - guards
    record('every-input-refusal-is-producible',
           raised == vocabulary and vocabulary <= set(manual.ManualError.CODES)
           and guards <= set(manual.ManualError.CODES),
           '%d 类可被输入触发的拒绝码逐条真的产生过（另有 %d 类守卫码声明在案、不由输入触发）：%s'
           % (len(vocabulary), len(guards),
              '、'.join('%s→%s' % (key, value) for key, value in sorted(produced.items()))))

    # (21) No well-formed case reaches a guard, and the guards are the two the
    # acceptance will prove load-bearing with a mutation.
    record('no-well-formed-case-raises-a-guard',
           not (raised & guards) and len(guards) == 2 and not _guards_raised(corpus_scripts),
           '语料与上述 %d 个请求没有一个触发守卫码（守卫只在草稿拼接出错时该响，不该对着正常输入响）；'
           '两个守卫码由验收台的变异各证一次' % len(produced))

    # (22) The contract is the module's own declaration rather than a copy beside it.
    contract = manual.contract()
    record('the-contract-is-derivable-from-the-module',
           contract['manualVersion'] == manual.MANUAL_VERSION
           and contract['scopes'] == list(manual.SCOPES)
           and contract['scopeLabels'] == [manual.SCOPE_LABELS[scope] for scope in manual.SCOPES]
           and contract['codes'] == list(manual.ManualError.CODES)
           and contract['guardCodes'] == list(manual.ManualError.GUARD_CODES)
           and contract['maxSelectionLength'] == manual.MAX_SELECTION_LENGTH
           and contract['recordKinds'] == list(manual.RECORD_KINDS),
           '契约由模块自身导出：%d 类拒绝码（其中 %d 类守卫）、%d 种范围、%d 种记录、选区上限 %d 字、'
           '%d 个键元组'
           % (len(contract['codes']), len(contract['guardCodes']), len(contract['scopes']),
              len(contract['recordKinds']), contract['maxSelectionLength'],
              sum(1 for key in contract if key.endswith('Keys'))))

    # (23) Non-vacuity: every shape some check above depends on really occurred.
    pages_both = [page for _c, _m, _r, plan in built for material in plan['materials']
                  for page in (material['pages'] or [])]
    multi, empty = [], []
    for _case_id, _materials, _rows_, plan in built:
        for material in plan['materials']:
            spans = _paragraphs(material['text'])
            if any(length == 0 for _start, length in spans):
                empty.append(material['documentId'])
            if len(_pages_of(material['pages'], 0, len(material['text']))) > 1:
                multi.append(material['documentId'])
    # The cross-paragraph shapes are the ones measured in checks (3) and (5), not the
    # corpus's canonical requests: those are what "a selection that crosses a
    # paragraph" would be a statement about if they were zero.
    crossed = len(across_hit['segments']) if across_hit else 0
    spanned = len(spanning_hit['segments']) if spanning_hit else 0
    nonvacuous = (len(built) >= 3 and crossed == 2 and spanned == 3
                  and empty and multi and scopes.get(EVERY) == 5 and scopes.get(THIS) == 1
                  and scopes.get(AFTER) == 2 and plans_with_subsumed(built) >= 1
                  and len(pages_both) >= 2)
    record('the-measurement-is-not-vacuous', nonvacuous,
           '%d 个案件：一个跨两段的命中（%d 段）、一个跨空段的命中（%d 段）、%d 份材料含空段落（%s）、'
           '%d 份材料声明了多页、%d 个案件里有既有实体被整段盖住；三种范围的命中数 %s'
           % (len(built), crossed, spanned, len(empty), '、'.join(sorted(set(empty))),
              len(set(multi)), plans_with_subsumed(built),
              [scopes.get(THIS), scopes.get(AFTER), scopes.get(EVERY)]))

    return {
        'cases': len(built), 'corpusCases': len(_corpus_cases()),
        'materials': sum(len(plan['materials']) for _c, _m, _r, plan in built),
        'paragraphs': sum(len(material['paragraphs']) for _c, _m, _r, plan in built
                          for material in plan['materials']),
        'emptyParagraphMaterials': sorted(set(empty)),
        'segments': segments_total, 'rejoinedHits': rejoined,
        'twoSegmentHit': crossed, 'threeSegmentHit': spanned,
        'scopeCounts': {scope: scopes.get(scope) for scope in (THIS, AFTER, EVERY)},
        'hitCount': plan_all['hitCount'],
        'byMaterial': [entry['hitCount'] for entry in plan_all['byMaterial']],
        'crossMaterialCases': 1,
        'subsumedRows': sum(plan['stats']['subsumedRowCount'] for _c, _m, _r, plan in built),
        'declaredTokens': len(taken), 'pagesDeclared': len(pages_both),
        'unplacedRows': unplaced, 'draftHits': with_both['stats']['hitCount'],
        'draftTokens': with_both['stats']['tokenCount'],
        'draftLength': with_both['stats']['draftLength'],
        'sourceLength': with_both['stats']['sourceLength'],
        'ruleRecords': len(revoked['records']), 'inForceRules': with_both['stats']['inForceCount'],
        'encodedBytes': len(typed),
        'refusals': produced, 'failures': failures,
        'guardsRaised': _guards_raised(corpus_scripts)}


def plans_with_subsumed(built):
    return len([1 for _c, _m, _r, plan in built if plan['subsumed']])


def _guards_raised(scripts):
    """Which guard codes a well-formed script reached - ideally none.

    The guards exist to catch this layer's own draft splicing going wrong, so a
    legitimate script that reached one would mean the guard fires on correct work -
    which is the failure mode of a guard written too eagerly.  Measured by running
    each case's own canonical request once more and looking at the code of any
    refusal.  The names are returned rather than a boolean because the acceptance has
    to *observe* a guard firing when it mutates the draft: "the sweep went red" is
    not the same statement as "the guard this mutation targets is what fired".
    """
    raised = set()
    for materials, request in scripts:
        try:
            outcome, _code = _add(materials, _journal(), request)
            if outcome is None:
                continue
            journal = outcome['journal']
            manual.compose(materials, _listing(materials), journal, SALT)
            withdrawn = manual.revoke_rule(journal, materials, _listing(materials),
                                           'rule-000001', ACTOR, AT, SALT)
            manual.compose(materials, _listing(materials), withdrawn, SALT)
        except manual.ManualError as error:
            if error.code in manual.ManualError.GUARD_CODES:
                raised.add(error.code)
    return sorted(raised)


# ---------------------------------------------------------------------------
# The scripts, read from stdin
# ---------------------------------------------------------------------------
def _run_steps(materials, steps):
    """Run one script, returning every step's answer whichever branch it took.

    Every answer carries the same keys, so a caller never has to guess which shape a
    failure left behind, and the journal travels as canonical bytes so the two
    languages compare the same string rather than two objects that both claim to be
    the same state.
    """
    journal, results = _journal(), []
    for step in steps:
        op = step.get('op')
        if op == 'plan':
            plan, code = _plan_or_refusal(materials, step['request'], journal)
            results.append({'op': op, 'plan': plan, 'error': code})
        elif op == 'add':
            outcome, code = _add(materials, journal, step['request'])
            if outcome is not None:
                journal = outcome['journal']
            results.append({'op': op,
                            'ruleId': ('rule-%06d' % len(journal['records'])) if outcome else None,
                            'plan': outcome['plan'] if outcome else None, 'error': code})
        elif op == 'revoke':
            withdrawn, code = _revoke_or_refusal(materials, journal, step['ruleId'])
            if withdrawn is not None:
                journal = withdrawn
            results.append({'op': op, 'error': code})
        elif op == 'draft':
            draft, code = _draft_or_refusal(materials, journal)
            results.append({'op': op, 'draft': draft, 'error': code})
        elif op == 'encode':
            results.append({'op': op, 'journal': manual.encode(journal).decode('utf-8'), 'error': None})
        else:
            results.append({'op': op or 'unknown', 'error': 'SENSITIVE_MANUAL_INPUT_INVALID'})
            break
    return results


def plans_request():
    request = json.loads(sys.stdin.read())
    wanted = request.get('requests', [])
    if type(wanted) is not list or not wanted:
        return {'results': [], 'error': 'NO_REQUESTS'}
    results = []
    for entry in wanted:
        if type(entry) is not dict or type(entry.get('id')) is not str:
            return {'results': [], 'error': 'MALFORMED_REQUEST'}
        materials = entry.get('materials') or _fixture_case(entry.get('case'))
        if materials is None:
            results.append({'id': entry['id'], 'materials': None, 'results': [],
                            'rows': None, 'error': 'UNKNOWN_CASE'})
            continue
        results.append({'id': entry['id'], 'materials': materials,
                        'rows': _rows(materials), 'results': _run_steps(materials, entry.get('steps', [])),
                        'error': None})
    return {'results': results}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('command', choices=('contract', 'sweep', 'plans'))
    arguments = parser.parse_args()
    if arguments.command == 'contract':
        document = manual.contract()
    elif arguments.command == 'sweep':
        document = sweep()
    else:
        document = plans_request()
    sys.stdout.write(json.dumps(document, ensure_ascii=False, sort_keys=True))
    return 0


if __name__ == '__main__':
    sys.exit(main())

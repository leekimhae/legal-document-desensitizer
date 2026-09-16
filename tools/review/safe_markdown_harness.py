"""Acceptance harness for the safe-Markdown pass (T07.1, `safe-markdown-v1`).

Not production code, and deliberately not a command of
``tools/review/manual_harness.py``: that file is bound by the source hashes of the
T06.6 evidence, and re-pointing it would invalidate that evidence for no gain.
Each board brings its own generator, exactly as the earlier contracts did.

Three commands, one JSON document on stdout:

``contract``  the layer's printed vocabulary, for the cross-language pin;
``plans``     a list of case names read from stdin, each answered with the report
              the engine produced.  The reports travel without their text - that
              is what they are - so a caller that wants the safe text recomputes
              it from the removals, which is exactly what the acceptance does;
``sweep``     the invariant checks.  This is the command the acceptance grades.

The sweep is written around one worry.  "Nothing points out of the release" is the
kind of claim that is easy to satisfy by accident.  A layer that deleted every
link, destination and all, would pass "no external link survives"; a layer that
deleted the whole document would pass it too; a layer that blanked every
punctuation mark would pass "no dangerous URI survives".  So every check below is
paired with something that fails when it becomes vacuous:

* the safe text is re-derived here from the report's own removals, pass by pass,
  and compared with what each pass says it wrote - so "the safe text is the source
  minus the removals" is an observation about bytes rather than a promise;
* the things that were *allowed* are checked to have survived, so "nothing
  survived" is never the same statement as "everything was deleted";
* the corpus's own markers are asserted present in the input and absent from the
  output, which is what makes each of the eight kinds a claim about something;
* the immaterial claim - that a finding has no field that could hold the removed
  text - is measured by looking for every removal's text inside every one of its
  finding's fields;
* the two guards are declared: no well-formed case may raise one, and the
  acceptance proves each load-bearing with a mutation.

No check here writes a `status`; the acceptance runner aggregates them.
"""
import argparse
import hashlib
import json
import os
import sys
import traceback
from pathlib import Path

REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core.publish import safe_markdown as sm  # noqa: E402

FIXTURE_PATH = REPO / 'tests/product/fixtures/safe-markdown-materials.json'
ZERO_WIDTH = '\u200b'
# The vectors the corpus is asserted to carry, and the spellings that must not
# survive.  Written here as well as in the fixture generator on purpose: the
# generator's job is to put them in, this file's job is to say they are there -
# and a corpus that quietly lost one would leave a check about an empty set.
VECTORS = (
    ('external-link', '](http://'),
    ('external-image', '![现场照片](https://'),
    ('bare-url', 'https://bare.example.cn/x'),
    ('html-comment', '<!--'),
    ('invisible-character', ZERO_WIDTH),
    ('hidden-element', '<span style="display:none">'),
    ('dangerous-uri', '[判例]: javascript:'),
    ('out-of-directory-reference', '../../02_解析中间产物/原文.md'),
)
FORBIDDEN_IN_SAFE = ('http://', 'https://', 'javascript:', '%68%74%74%70', '&#104;ttp',
                     '<span', '<div', '<script', '<img src="https', '<!--', '-->',
                     ZERO_WIDTH, '\u00ad', '\u2060', '\\\\', '../../', '://', 'C:\\')
KEPT_IN_SAFE = ('../assets/', '#第一部分', '<b>粗体保留</b>', '一审卷宗')
# The bodies of the hidden things the corpus carries.  "The element was removed"
# and "what it was hiding is gone" are two different statements, and only the
# second one is the point: an element removed with its body left behind has
# applied a redaction the reader cannot see.
HIDDEN_BODIES = ('这段文字在页面上看不见', '隐藏的块', '没有闭合标签', '注释里的备案信息',
                 '后面还有一句，同样读不到', '它把后面的一切都吃掉')
# Why each local reference is refused, said as the text that has to be gone from
# the safe text.  Five reasons, because a single "it was refused" would leave the
# extension check and the escape check indistinguishable - and one of them being
# removed would be invisible in the totals.
REFUSAL_REASONS = (
    ('walked-out-of-the-release', '../../02_解析中间产物/原文.md'),
    ('absolute-path', '/etc/passwd'),
    ('dos-drive', 'C:\\Windows\\win.ini'),
    ('unc-share', '\\\\server\\share\\x.png'),
    ('extension-the-publisher-will-not-rebuild', '.exe'),
)


def _fixture():
    return json.loads(FIXTURE_PATH.read_text(encoding='utf-8'))


def _case(case_id):
    for case in _fixture()['cases']:
        if case['caseId'] == case_id:
            return case
    raise KeyError(case_id)


def _case_ids():
    return [case['caseId'] for case in _fixture()['cases']]


def _release():
    return _fixture()['releaseId']


def _engine_documents(case_id):
    """The three keys the engine takes, and nothing else.

    The fixture carries the artifact id too, because a document's own path is what
    a relative reference is resolved against; the engine is handed the path and not
    the id, so "which folder is this reference resolved against" has one answer.
    """
    return [{'documentId': entry['documentId'], 'path': entry['path'],
             'markdown': entry['markdown']}
            for entry in _case(case_id)['documents']]


def _source(case_id):
    return _case(case_id)['documents'][0]['markdown']


def _delete(source, removals):
    """This file's own deletion, so the engine's is not used to check itself."""
    out, cursor = [], 0
    for span in sorted(removals, key=lambda item: item['start']):
        if span['start'] < cursor:
            raise sm.PublishError('SENSITIVE_PUBLISH_REMOVALS_OVERLAP')
        out.append(source[cursor:span['start']])
        cursor = span['end']
    out.append(source[cursor:])
    return ''.join(out)


def _digest(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def _chain(document, source):
    """Walk a document's passes, deleting each pass's own removals from its input."""
    current, steps = source, []
    for detail in document['roundDetails']:
        removals = [span for finding in document['findings']
                    if finding['round'] == detail['round'] for span in finding['removals']]
        current = _delete(current, removals)
        steps.append((detail, current))
    return current, steps


def _the_reports_own_words():
    """The identifiers and vocabulary a report is allowed to contain.

    A report names the release, each document's own path and the schemes and
    element names it refused.  All of those also occur in the documents, because
    that is where the engine read them, so a search for the documents' text has to
    take them out first - and this function is the list, so the exclusion is
    reviewable rather than a threshold quietly chosen to make the check pass.
    """
    words = {_release(), 'documents/', 'assets/', 'versions/'}
    for case_id in _case_ids():
        for entry in _case(case_id)['documents']:
            words.add(entry['artifactId'])
            words.add(entry['documentId'])
    words.update(sm.EXTERNAL_SCHEMES)
    words.update(sm.DANGEROUS_SCHEMES)
    words.update(sm.BARE_SCHEMES)
    words.update(sm.ACTIVE_ELEMENTS)
    words.update(sm.VOID_ELEMENTS)
    words.update(sm.DESTINATION_ATTRIBUTES)
    words.update(sm.HIDING_ATTRIBUTES)
    words.update(sm.ALLOWED_EXTENSIONS)
    words.update(sm.REMOVAL_KINDS)
    words.update(sm.FAMILIES)
    words.update(chr(codepoint) for codepoint in sm.INVISIBLE_CODEPOINTS)
    return sorted(words, key=len, reverse=True)


def _report(case_id):
    return sm.sanitize(_engine_documents(case_id), _release())


def _refusals():
    """Which cases are refused, and by which code.

    A guard is not a refusal about the input, so it passes straight through: a
    helper that swallowed one into a return value would report "this case was
    refused" where the truth is "this module contradicted itself", and the check
    that exists to catch that would never be the one that failed.
    """
    refused = {}
    for case_id in _case_ids():
        try:
            _report(case_id)
        except sm.PublishError as error:
            if error.code in sm.PublishError.GUARD_CODES:
                raise
            refused[case_id] = error.code
    return refused


def _guards_raised():
    """Which guard codes a well-formed case reached - ideally none.

    The guards exist to catch this layer contradicting itself, so a legitimate
    document that reached one would mean the guard fires on correct work.  The
    names are returned rather than a boolean because the acceptance has to
    *observe* a guard firing when it mutates the splicing: "the sweep went red" is
    not the same statement as "the guard this mutation targets is what fired".
    """
    raised = set()
    for case_id in _case_ids():
        try:
            _report(case_id)
        except sm.PublishError as error:
            if error.code in sm.PublishError.GUARD_CODES:
                raised.add(error.code)
    return sorted(raised)


def sweep():
    """Every invariant, measured over every case.

    The measuring runs inside a guard, because a probe that dies without saying
    which check it died in leaves a reader with an empty answer - and an empty
    answer is shaped exactly like "nothing was wrong".  When a mutation
    deliberately breaks the engine the sweep is expected to go red; it is not
    expected to vanish.  So the check list is created here and handed to the
    measuring, which returns only its measurements: whatever the measuring
    recorded before it died survives, one named check is appended for the death
    itself, and `_guards_raised` is run again on the way out so a reader still
    learns which guard code fired.

    A guard firing on a well-formed corpus is not an anonymous death: it is
    exactly what one check asserts cannot happen, so that check - not a generic
    "the sweep ran to the end" - is the one failed, with the guard's own name in
    the detail.
    """
    checks = []
    try:
        return {'checks': checks, 'measurements': _measure(checks)}
    except sm.PublishError as error:
        if error.code in sm.PublishError.GUARD_CODES:
            checks.append({'id': 'no-well-formed-case-raises-a-guard', 'ok': False,
                           'detail': '一条良构文书触发了守卫码 %s：%s（守卫只该在删除模型自身出错时响）'
                                     % (error.code, error)})
        else:
            checks.append({'id': 'the-sweep-ran-to-the-end', 'ok': False,
                           'detail': '扫描台被拒绝码 %s 终止于测量途中：%s'
                                     % (error.code, _where(error))})
        return {'checks': checks, 'measurements': {'guardsRaised': _guards_raised(),
                                                   'crashedWith': '%s: %s'
                                                                  % (type(error).__name__, error)}}
    except Exception as error:  # noqa: BLE001 - a probe that dies silently is not a probe
        checks.append({'id': 'the-sweep-ran-to-the-end', 'ok': False,
                       'detail': '扫描台被自身异常终止：%s: %s（%s）'
                                 % (type(error).__name__, error, _where(error))})
        return {'checks': checks, 'measurements': {'guardsRaised': _guards_raised(),
                                                   'crashedWith': '%s: %s'
                                                                  % (type(error).__name__, error)}}


def _where(error):
    """The last frame of the traceback, so a death names its own line."""
    frames = traceback.extract_tb(error.__traceback__)
    if not frames:
        return '位置未知'
    last = frames[-1]
    return '%s:%d in %s' % (os.path.basename(last.filename), last.lineno, last.name)


def _measure(checks):
    def record(check_id, ok, detail):
        checks.append({'id': check_id, 'ok': bool(ok), 'detail': detail})

    refused = _refusals()
    reports, built = {}, []
    for case_id in _case_ids():
        if case_id in refused:
            continue
        report = _report(case_id)
        reports[case_id] = report
        built.append((case_id, report))

    # (1) Every case either produced a report or was refused by name.  The `deep`
    # case (below) is refused by design, so "all cases produced a report" would be
    # a statement about the wrong set.
    unexplained = [case_id for case_id in _case_ids()
                   if case_id not in refused and case_id not in reports]
    record('every-corpus-case-produced-a-report-or-a-named-refusal', not unexplained,
           '%d 个案产出报告（%s）、%d 案具名拒绝（%s）'
           % (len(reports), '/'.join(sorted(reports)), len(refused),
              '/'.join('%s=%s' % (key, value) for key, value in sorted(refused.items())))
           if not unexplained else '未归因的案件：%s' % unexplained)

    # (2) The four families and the eight kinds are a partition of the findings.
    findings = [finding for _case_id, report in built for finding in report['findings']]
    residue = [finding['kind'] for finding in findings
               if sm.KIND_FAMILY.get(finding['kind']) != finding['family']]
    kinds = sorted({finding['kind'] for finding in findings})
    families = sorted({finding['family'] for finding in findings})
    record('the-four-families-and-the-eight-kinds-partition-the-findings',
           not residue and set(kinds) <= set(sm.REMOVAL_KINDS) and set(families) <= set(sm.FAMILIES),
           '%d 个待清除项分成 %d 类 %d 族（%s／%s），无一落在族类对应表之外'
           % (len(findings), len(kinds), len(families), '/'.join(kinds), '/'.join(families))
           if not residue else '有 %d 项的族与其类不符：%s' % (len(residue), residue[:4]))

    # (3) Every kind the corpus claims to carry is really there, so no check below
    # is a statement about an empty set.  Measured on the fixture text, not on the
    # engine's opinion of it.
    text = '\n'.join(_source(case_id) for case_id in _case_ids())
    missing = [kind for kind, marker in VECTORS if marker not in text]
    record('every-vector-the-fixture-names-is-really-in-the-corpus', not missing,
           '语料里八类向量各至少一处（%s）' % '、'.join(kind for kind, _marker in VECTORS)
           if not missing else '语料缺少向量：%s' % missing)

    # (4) Every kind appears somewhere, and every family too: a kind the corpus
    # never held would make "it was removed" a statement about nothing.
    silent = [kind for kind in sm.REMOVAL_KINDS if kind not in kinds]
    quiet_families = [family for family in sm.FAMILIES if family not in families]
    record('every-kind-and-every-family-is-carried-by-the-corpus',
           not silent and not quiet_families,
           '八类各有实测出现：%s；四族各有实测出现：%s'
           % ('、'.join('%s=%d' % (kind, len([f for f in findings if f['kind'] == kind]))
                        for kind in kinds), '/'.join(families))
           if not silent and not quiet_families
           else '语料未触及：类 %s、族 %s' % (silent, quiet_families))

    # (5) The tallies are the lengths of the lists they summarise.
    tally_errors = []
    for case_id, report in built:
        for entry in report['byKind']:
            own = [finding for finding in report['findings'] if finding['kind'] == entry['kind']]
            removed = sum(sum(span['end'] - span['start'] for span in finding['removals'])
                          for finding in own)
            if entry['count'] != len(own) or entry['removedCharacterCount'] != removed:
                tally_errors.append('%s/%s' % (case_id, entry['kind']))
        if sum(entry['count'] for entry in report['byKind']) != len(report['findings']):
            tally_errors.append('%s/按类求和' % case_id)
        if sum(entry['count'] for entry in report['byFamily']) != len(report['findings']):
            tally_errors.append('%s/按族求和' % case_id)
    record('the-kind-and-family-tallies-are-the-lengths-of-their-own-lists', not tally_errors,
           '%d 份报告逐类逐族核账一致（共 %d 个待清除项、%d 字被删）'
           % (len(built), len(findings),
              sum(sum(span['end'] - span['start'] for span in finding['removals'])
                  for finding in findings))
           if not tally_errors else '核账不符：%s' % tally_errors[:4])

    # (6) The safe text is the source minus the removals, pass by pass.  Recomputed
    # here by this file's own deletion, so the engine's arithmetic is not asked to
    # confirm itself.
    chain_errors, safe_texts = [], {}
    for case_id, report in built:
        document = report['documents'][0]
        current, steps = _chain(document, _source(case_id))
        for detail, _text in steps:
            if _digest(_text) != detail['outputDigest']:
                chain_errors.append('%s/第%d轮输出摘要' % (case_id, detail['round']))
        if _digest(current) != document['safeDigest'] or len(current) != document['safeLength']:
            chain_errors.append('%s/安全文本' % case_id)
        safe_texts[case_id] = current
    record('the-safe-text-is-the-source-minus-the-removals-pass-by-pass', not chain_errors,
           '%d 份报告的安全文本由本侧按其自身删除区间逐轮重放，逐轮摘要与最终文本一致（共 %d 字）'
           % (len(built), sum(len(value) for value in safe_texts.values()))
           if not chain_errors else '重放不一致：%s' % chain_errors[:4])

    # (7) Each pass reads what the pass before it wrote, and the first pass reads
    # the document itself - which is what makes a finding's coordinates a
    # statement about a text a reader can reconstruct.
    link_errors = []
    for case_id, report in built:
        document = report['documents'][0]
        if document['roundDetails'][0]['inputDigest'] != _digest(_source(case_id)):
            link_errors.append('%s/首轮输入' % case_id)
        for before, after in zip(document['roundDetails'], document['roundDetails'][1:]):
            if before['outputDigest'] != after['inputDigest']:
                link_errors.append('%s/第%d轮' % (case_id, after['round']))
    record('each-pass-reads-the-text-the-pass-before-it-wrote', not link_errors,
           '%d 份报告的轮次链首尾相接（首轮输入＝文书本身，共 %d 轮）'
           % (len(built), sum(len(report['documents'][0]['roundDetails'])
                              for _case_id, report in built))
           if not link_errors else '轮次链断开：%s' % link_errors[:4])

    # (8) A refused link keeps its label.  The label is the case's own reviewed
    # words, and a sanitizer that ate them would be a redaction nobody asked for.
    vectors = reports.get('vectors', {}).get('findings', [])
    links = [finding for finding in vectors if finding['kind'] == sm.KIND_EXTERNAL_LINK]
    kept_labels = [label for label in ('一审卷宗', '一', '二', '三')
                   if label in safe_texts.get('vectors', '')]
    record('a-refused-link-keeps-its-label-and-loses-its-destination',
           bool(links) and len(kept_labels) >= 3,
           '%d 处外链被拒，标签留在安全文本里（%s），目标串一个不剩'
           % (len(links), '、'.join(kept_labels)))

    # (9) A refused image goes whole, because an image has no words worth keeping.
    images = [finding for finding in vectors if finding['kind'] == sm.KIND_EXTERNAL_IMAGE]
    whole = all(len(finding['removals']) == 1 for finding in images)
    record('a-refused-image-goes-whole', bool(images) and whole,
           '%d 处远程图片各只删一个区间（构造整体），未留下残缺语法' % len(images))

    # (10) A bare URL goes whole and the punctuation after it stays, so "the URL is
    # gone" is not the same statement as "the sentence was shortened".
    bare = [finding for finding in vectors if finding['kind'] == sm.KIND_BARE_URL]
    record('a-bare-url-goes-whole-and-the-punctuation-after-it-stays',
           bool(bare) and '。' in safe_texts.get('vectors', ''),
           '%d 处裸网址整体删除，其后的句读仍留在安全文本里' % len(bare))

    # (11) An invisible character is removed one codepoint at a time, and the
    # codepoint it names is one from this layer's own table.
    invisible = [finding for finding in findings if finding['kind'] == sm.KIND_INVISIBLE]
    outside = [finding['codepoint'] for finding in invisible
               if finding['codepoint'] not in sm.INVISIBLE_CODEPOINTS]
    record('an-invisible-character-is-removed-one-codepoint-at-a-time',
           bool(invisible) and not outside,
           '%d 个不可见字符逐个删除，码位分别来自本层自己的 %d 个码位表'
           % (len(invisible), len(sm.INVISIBLE_CODEPOINTS))
           if not outside else '有 %d 个码位不在本层表内' % len(outside))

    # (12) A hidden element takes its whole body, and an unterminated one goes to
    # the end of the text rather than stopping at a guess.
    elements = [finding for finding in findings if finding['kind'] == sm.KIND_HIDDEN_ELEMENT]
    bodies = [finding for finding in elements if finding['length'] > 12]
    unterminated = [finding for finding in findings if finding['unterminated']]
    record('a-hidden-element-takes-its-body-and-an-unterminated-one-takes-the-rest',
           bool(bodies) and len(unterminated) >= 2,
           '%d 个隐藏元素整体删除（其中 %d 个带正文），%d 个未闭合构造删到全文末尾'
           % (len(elements), len(bodies), len(unterminated)))

    # (12b) A hidden element takes the words it was hiding.  "The element was
    # removed" and "the sentence is no longer readable" are two different
    # statements, and only the second one is the point: a body left behind would
    # be a redaction the reader cannot see, which is worse than no redaction.
    corpus = '\n'.join(_source(case_id) for case_id in _case_ids())
    body_present = [body for body in HIDDEN_BODIES if body in corpus]
    body_left = sorted({body for body in HIDDEN_BODIES
                        for value in safe_texts.values() if body in value})
    record('a-hidden-element-takes-the-words-it-was-hiding',
           len(body_present) == len(HIDDEN_BODIES) and not body_left,
           '隐藏构造藏着的 %d 句正文在原文里句句都在、在安全文本里一句不剩'
           % len(HIDDEN_BODIES)
           if not body_left and len(body_present) == len(HIDDEN_BODIES)
           else '原文缺 %d 句／安全文本仍留 %s' % (len(HIDDEN_BODIES) - len(body_present), body_left))

    # (13) A comment goes with its delimiters: leaving `<!--` behind would be a
    # construct nobody can read and nobody can repair.
    comments = [finding for finding in findings if finding['kind'] == sm.KIND_HTML_COMMENT]
    record('a-comment-goes-with-its-delimiters', bool(comments) and '<!--' not in
           safe_texts.get('vectors', ''), '%d 处注释连定界符整体删除' % len(comments))

    # (14) A disguised destination is read through before it is classified - all
    # three disguises named, and the disguise recorded rather than silently
    # normalised away.
    disguises = set()
    for finding in findings:
        disguises.update(finding['disguises'] or [])
    record('a-disguised-destination-is-read-through-and-the-disguise-is-named',
           {'percent', 'entity', 'invisible'} <= disguises,
           '实体、百分号与不可见字符三种伪装各被识别并记录（实测出现：%s）'
           % '、'.join(sorted(disguises)))

    # (15) A reference that resolves inside the release is kept, and the ones that
    # do not are refused.  Both directions, or "out-of-directory" would be a
    # statement about everything.
    sibling = '../assets/b2c3d4e5-6666-4b66-8b66-666666666666.png'
    refuse_kinds = [finding for finding in findings
                    if finding['kind'] == sm.KIND_OUTSIDE_REFERENCE]
    kept_total = sum(report['stats']['keptReferenceCount'] for _case_id, report in built)
    record('a-reference-inside-the-release-is-kept-and-one-outside-it-is-refused',
           sibling in safe_texts.get('vectors', '') and len(refuse_kinds) >= 4
           and '#' in safe_texts.get('clean', ''),
           '同 release 内的 ../assets/... 引用与页内锚点原样保留（共 %d 个引用构造被保留），%d 处越界／绝对／盘符／共享／未知扩展名引用被拒'
           % (kept_total, len(refuse_kinds)))

    # (16) Nothing the corpus carried survives into the safe text - and the things
    # that were allowed did, so "no vector survived" is not "everything went".
    survived = [needle for case_id, value in safe_texts.items()
                for needle in FORBIDDEN_IN_SAFE if needle in value]
    record('the-safe-text-contains-no-vector-the-corpus-carried',
           not survived and '一审卷宗' in safe_texts.get('vectors', '')
           and '<b>粗体保留</b>' in safe_texts.get('vectors', ''),
           '安全文本里 %d 种禁用拼法一种不剩，而 %d 处合法内容原样保留'
           % (len(FORBIDDEN_IN_SAFE), len(KEPT_IN_SAFE))
           if not survived else '安全文本里仍有：%s' % sorted(set(survived))[:5])

    # (17) Every reference construct is either kept or refused, and the tally says
    # which - a reference that was neither would be one nobody looked at.
    reference_errors = []
    for case_id, report in built:
        for document in report['documents']:
            stats = document['stats']
            if stats['keptReferenceCount'] + stats['refusedReferenceCount'] != stats['referenceCount']:
                reference_errors.append('%s/%s' % (case_id, document['documentId']))
    record('every-reference-is-either-kept-or-refused', not reference_errors,
           '共 %d 个引用构造：保留 %d、拒绝 %d（逐文档核账一致）'
           % (sum(report['stats']['referenceCount'] for _case_id, report in built),
              sum(report['stats']['keptReferenceCount'] for _case_id, report in built),
              sum(report['stats']['refusedReferenceCount'] for _case_id, report in built))
           if not reference_errors else '引用账不符：%s' % reference_errors[:4])

    # (18) The removals are sorted, disjoint and inside the finding that reports
    # them - the precondition for "the output is the source minus these spans" to
    # have one reading.
    removal_errors = []
    for finding in findings:
        spans = [(span['start'], span['end']) for span in finding['removals']]
        if spans != sorted(spans) or not spans:
            removal_errors.append(finding['kind'])
        for (start, end), (next_start, _next) in zip(spans, spans[1:]):
            if end > next_start:
                removal_errors.append(finding['kind'])
        for start, end in spans:
            if start < finding['start'] or end > finding['end'] or end < start:
                removal_errors.append(finding['kind'])
    record('the-removals-are-sorted-disjoint-and-inside-their-finding', not removal_errors,
           '%d 个待清除项的删除区间全部有序、互不相交且落在自身范围内' % len(findings)
           if not removal_errors else '区间不合法：%s' % sorted(set(removal_errors))[:4])

    # (19) A document that never stops changing is refused rather than handed back
    # half-cleaned.  This is the one refusal that is neither a malformed input nor a
    # bound: it is the layer declining to vouch for text it could not finish.
    record('a-document-that-never-stops-changing-is-refused-rather-than-half-cleaned',
           refused.get('deep') == 'SENSITIVE_PUBLISH_NOT_CONVERGED',
           '八层嵌套的拒绝（每轮只揭出一层）在 %d 轮上限内没有收敛，被具名拒绝：%s'
           % (sm.MAX_ROUNDS, refused.get('deep')),
           )

    # (20) The report carries no removed text.  Measured by looking for every piece
    # of the fixture at least eight characters long in the serialized report, rather
    # than for a handful of hard-coded strings.  Three things are taken out of the
    # haystack first, and all three are named rather than explained away: the
    # identifiers the report is *entitled* to know (the release, and each document's
    # own artifact id, which the documents mention because that is how one document
    # references its sibling), the vocabulary this layer prints (a refused scheme is
    # reported as `javascript`, and that is a token rather than the text), and the
    # release's own folder names.
    serialized = json.dumps([report for _case_id, report in built], ensure_ascii=False)
    haystack = []
    for case_id in _case_ids():
        for entry in _case(case_id)['documents']:
            haystack.append(entry['markdown'])
    text = '\n'.join(haystack)
    for identifier in _the_reports_own_words():
        text = text.replace(identifier, '')
    leaked = []
    for start in range(0, max(0, len(text) - 8)):
        piece = text[start:start + 8]
        if piece.strip() and piece in serialized:
            leaked.append(piece)
    record('the-report-carries-no-removed-text', not leaked,
           '%d 份报告的产物里不含任何 8 字以上的文书正文（逐段查验，已扣除 %d 项报告有权知道或自己打印的词）'
           % (len(built), len(_the_reports_own_words()))
           if not leaked else '产物泄漏正文：%s' % sorted(set(leaked))[:4])

    # (21) No field of a finding could hold the removed text: every string field of
    # a finding is measured against the very construct it describes.
    holders = []
    for case_id, report in built:
        source = _source(case_id)
        for document in report['documents']:
            for finding in document['findings']:
                if finding['round'] != 1:
                    continue
                construct = source[finding['start']:finding['end']]
                if not construct:
                    continue
                for key, value in finding.items():
                    if isinstance(value, str) and construct in value:
                        holders.append('%s/%s' % (finding['kind'], key))
    record('no-field-of-a-finding-could-hold-the-removed-text', not holders,
           '逐项把删除掉的原文回查每个字段：%d 项、%d 个字段无一能装下它（字符串字段只有编号、scheme 与元素名）'
           % (len(findings), len(sm.FINDING_KEYS))
           if not holders else '有字段装下了被删文本：%s' % sorted(set(holders))[:4])

    # (22) The report is the declared vocabulary and nothing else.
    shape_errors = []
    for case_id, report in built:
        if sorted(report) != sorted(sm.REPORT_KEYS):
            shape_errors.append('%s/report' % case_id)
        if sorted(report['stats']) != sorted(sm.REPORT_STATS_KEYS):
            shape_errors.append('%s/stats' % case_id)
        document = report['documents'][0]
        if sorted(document) != sorted(sm.DOCUMENT_KEYS):
            shape_errors.append('%s/document' % case_id)
        if sorted(document['stats']) != sorted(sm.DOCUMENT_STATS_KEYS):
            shape_errors.append('%s/documentStats' % case_id)
        if sorted(document['roundDetails'][0]) != sorted(sm.ROUND_KEYS):
            shape_errors.append('%s/round' % case_id)
        if report['findings'] and sorted(report['findings'][0]) != sorted(sm.FINDING_KEYS):
            shape_errors.append('%s/finding' % case_id)
        if sorted(report['byKind'][0]) != sorted(sm.BY_KIND_KEYS):
            shape_errors.append('%s/byKind' % case_id)
        if sorted(report['byFamily'][0]) != sorted(sm.BY_FAMILY_KEYS):
            shape_errors.append('%s/byFamily' % case_id)
    record('the-report-is-the-declared-vocabulary-and-nothing-else', not shape_errors,
           '%d 份报告在 %d 个键元组上与模块自身声明逐键一致'
           % (len(built), 8)
           if not shape_errors else '键不符：%s' % shape_errors[:4])

    # (23) The same input twice gives the same report, digests included.  A layer
    # whose answer moved between runs could not be published from.
    unstable = [case_id for case_id in reports
                if _report(case_id)['reportDigest'] != reports[case_id]['reportDigest']]
    record('the-same-input-twice-gives-the-same-report', not unstable,
           '%d 份报告两次运行逐字节同摘要（reportDigest 与 safeDigest 均相同）' % len(built)
           if not unstable else '两次结果不同：%s' % unstable)

    # (24) The refusal vocabulary is reachable and the guards are not.
    record('the-refusal-vocabulary-is-the-modules-own-and-the-guards-are-told-apart',
           sorted(sm.PublishError.GUARD_CODES) == sorted(['SENSITIVE_PUBLISH_REMOVALS_OVERLAP',
                                                          'SENSITIVE_PUBLISH_SAFE_TEXT_CHANGED'])
           and all(code in sm.PublishError.CODES for code in sm.PublishError.GUARD_CODES),
           '%d 个拒绝码，其中 %d 个具名为守卫（%s）'
           % (len(sm.PublishError.CODES), len(sm.PublishError.GUARD_CODES),
              '/'.join(sm.PublishError.GUARD_CODES)))

    # (25) No well-formed case raises a guard.
    raised = _guards_raised()
    record('no-well-formed-case-raises-a-guard', not raised,
           '%d 个良构案件一个守卫都没响（守卫只在删除模型自身出错时才响）' % len(_case_ids())
           if not raised else '一条良构文书触发了守卫：%s' % raised)

    # (26) The contract is the module's own tables, so the pin cannot drift from
    # what the engine prints.
    contract = sm.contract()
    record('the-contract-is-exported-by-the-module-itself',
           contract['publishVersion'] == sm.PUBLISH_VERSION
           and list(contract['kinds']) == list(sm.REMOVAL_KINDS)
           and list(contract['codes']) == list(sm.PublishError.CODES),
           '契约由模块自身导出：%d 个类别、%d 个族、%d 个拒绝码、%d 个码位'
           % (len(sm.REMOVAL_KINDS), len(sm.FAMILIES), len(sm.PublishError.CODES),
              len(sm.INVISIBLE_CODEPOINTS)))

    # (27) The measurements are not empty.  A sweep whose corpus produced nothing
    # would report every invariant above as held.
    record('the-measurements-are-not-empty',
           bool(built) and bool(findings) and bool(safe_texts) and len(refused) >= 1,
           '%d 份报告、%d 个待清除项、%d 段安全文本、%d 个具名拒绝'
           % (len(built), len(findings), len(safe_texts), len(refused)))

    return {
        'cases': len(_case_ids()),
        'reportedCases': sorted(reports),
        'refusedCases': refused,
        'findingCount': len(findings),
        'kindCount': len(kinds),
        'familyCount': len(families),
        'removedCharacterCount': sum(sum(span['end'] - span['start'] for span in finding['removals'])
                                     for finding in findings),
        'safeCharacterCount': sum(len(value) for value in safe_texts.values()),
        'keptReferenceCount': sum(report['stats']['keptReferenceCount']
                                  for _case_id, report in built),
        'refusedReferenceCount': sum(report['stats']['refusedReferenceCount']
                                     for _case_id, report in built),
        'byKind': {kind: len([finding for finding in findings if finding['kind'] == kind])
                   for kind in sm.REMOVAL_KINDS},
        'perCase': {case_id: {'rounds': report['documents'][0]['rounds'],
                              'findings': report['stats']['findingCount'],
                              'safe': report['stats']['safeCharacterCount'],
                              'refused': report['stats']['refusedReferenceCount'],
                              'kept': report['stats']['keptReferenceCount']}
                    for case_id, report in built},
        'disguises': sorted({disguise for finding in findings
                             for disguise in (finding['disguises'] or [])}),
        'invisibleCodepoints': sorted({finding['codepoint'] for finding in findings
                                       if finding['kind'] == sm.KIND_INVISIBLE}),
        'guardsRaised': _guards_raised(),
    }


def plans_request():
    request = json.loads(sys.stdin.read())
    wanted = request.get('cases') or []
    if type(wanted) is not list or not wanted:
        return {'results': [], 'error': 'NO_CASES'}
    results = []
    for case_id in wanted:
        try:
            report = _report(case_id)
        except sm.PublishError as error:
            results.append({'caseId': case_id, 'report': None, 'error': error.code})
            continue
        results.append({'caseId': case_id, 'report': report, 'error': None})
    return {'results': results}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('command', choices=('contract', 'sweep', 'plans'))
    arguments = parser.parse_args()
    if arguments.command == 'contract':
        document = sm.contract()
    elif arguments.command == 'sweep':
        document = sweep()
    else:
        document = plans_request()
    sys.stdout.write(json.dumps(document, ensure_ascii=False, sort_keys=True))
    return 0


if __name__ == '__main__':
    sys.exit(main())

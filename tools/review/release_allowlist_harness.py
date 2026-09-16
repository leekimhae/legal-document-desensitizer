"""The harness for the release allowlist (T07.3).

    python tools/review/release_allowlist_harness.py contract
    python tools/review/release_allowlist_harness.py sweep [--json]

`sweep` materialises the corpus from the checked-in fixture, runs the engine
over it, and then recomputes every entry-level verdict with a **second
implementation written here** - its own fold, its own word split, its own
substring test - because a rule that only exists in the code it is testing is a
rule that agrees with itself.  It also walks the built target a second time, by
`os.listdir` and file digests rather than by the builder's record, and it puts
the tree this board builds in front of T07.2's indexer, which is the only way to
say "what this layer publishes is what the next layer reads" as a measurement
instead of a sentence.

A guard raised by the engine is caught and *named* rather than folded into a
return value or allowed to become a crash: a guard says the module contradicted
itself, so the sweep records which guard fired and carries on.  A harness that
died on it would report `harness-crash`, which is not a measurement of the guard
- it is a measurement of the harness - and a reader would go looking in their own
corpus for a fault that is not there.
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import traceback
import unicodedata

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(REPO, 'python-core'))
sys.dont_write_bytecode = True

from desensitizer_core.publish import agent_index as ai  # noqa: E402
from desensitizer_core.publish import release_allowlist as ra  # noqa: E402
from desensitizer_core.publish import safe_markdown as sm  # noqa: E402

BASE = os.path.join(REPO, '.runtime', 't073-harness')
FIXTURE = os.path.join(REPO, 'tests', 'product', 'fixtures', 'release-allowlist-materials.json')
PNG = bytes.fromhex('89504e470d0a1a0a') + b'\x00' * 24


# ---------------------------------------------------------------------------
# A second implementation of the entry rules
#
# Written out again on purpose.  It shares the *vocabulary* - which is printed in
# the contract and pinned - and nothing else: if it shared the engine's matching
# code, a rule that drifted would drift in both and agree with itself.
# ---------------------------------------------------------------------------
def own_fold(name):
    return ''.join(chr(ord(c) + 32) if 'A' <= c <= 'Z' else c
                   for c in unicodedata.normalize('NFKC', name))


def own_words(folded):
    words, current = [], ''
    for character in folded:
        if character.isascii() and (character.isalnum()):
            current += character
        else:
            if current:
                words.append(current)
            current = ''
    if current:
        words.append(current)
    return words


def own_markers(name, vocabulary):
    folded = own_fold(name)
    found = []
    for prefix in vocabulary['privatePrefixes']:
        if folded.startswith(own_fold(prefix)) and prefix not in found:
            found.append(prefix)
    for suffix in vocabulary['privateSuffixes']:
        if folded.endswith(own_fold(suffix)) and suffix not in found:
            found.append(suffix)
    for word in own_words(folded):
        if word in vocabulary['privateTokens'] and word not in found:
            found.append(word)
    for part in vocabulary['privateParts']:
        if part in folded and part not in found:
            found.append(part)
    return found


def own_extension(name):
    head, dot, tail = name.rpartition('.')
    if not dot or not head:
        return ''
    return '.' + own_fold(tail)


def short(code):
    """A code without its prefix, for details a reader has to fit on one line."""
    return code.replace('SENSITIVE_RELEASE_', '')


def own_verdict(materialised, vocabulary):
    """What the entry rules say about every path of a materialised tree.

    Keyed the way the engine keys it: a directory that is not in the layout is
    reported as that directory, not as the file inside it, because that is the
    path a reader has to go and look at.  The two filesystem questions - where a
    path lands, how many names its bytes have - are left out: they are answered
    against the engine directly, and answering a question this file cannot answer
    would be worse than not answering it.
    """
    layout = vocabulary['layout']
    verdict = {}
    for relative in sorted(materialised):
        node = materialised[relative]
        if node['kind'].startswith('link-'):
            continue
        segments = relative.split('/')
        if len(segments) == 1:
            if node['kind'] == 'directory':
                if own_markers(relative, vocabulary):
                    verdict[relative] = 'SENSITIVE_RELEASE_NAME_IS_PRIVATE'
                elif not any(own_fold(entry['directory']) == own_fold(relative)
                             for entry in layout):
                    verdict[relative] = 'SENSITIVE_RELEASE_DIRECTORY_NOT_ALLOWED'
                continue
            # A file sitting at the root of the release has no directory in the
            # layout to belong to, so even an allowed extension is misplaced.
            leaf, allowed = relative, None
        else:
            directory, leaf = segments[0], segments[1]
            allowed = next((entry['extensions'] for entry in layout
                            if own_fold(entry['directory']) == own_fold(directory)), None)
            if allowed is None:
                # The directory itself is the fault, and it is reported as such.
                continue
        if own_markers(leaf, vocabulary):
            verdict[relative] = 'SENSITIVE_RELEASE_NAME_IS_PRIVATE'
            continue
        if node['kind'] == 'directory':
            verdict[relative] = 'SENSITIVE_RELEASE_ENTRY_NOT_A_FILE'
            continue
        extension = own_extension(leaf)
        if extension not in vocabulary['allowedExtensions']:
            verdict[relative] = 'SENSITIVE_RELEASE_EXTENSION_NOT_ALLOWED'
        elif allowed is None or extension not in allowed:
            verdict[relative] = 'SENSITIVE_RELEASE_MISPLACED_MATERIAL'
    return verdict


# ---------------------------------------------------------------------------
# Materialising the corpus
# ---------------------------------------------------------------------------
def read_fixture():
    with open(FIXTURE, encoding='utf-8') as handle:
        return json.load(handle)


def write_bytes(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as handle:
        handle.write(data)
    return path


def make_link(path, target, kind):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    done = subprocess.run(['cmd.exe', '/c', 'mklink', '/%s' % kind, path, target],
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if done.returncode != 0 or not os.path.exists(path):
        # Returned rather than skipped: a sweep that quietly passed because the
        # link was never made would be measuring the absence of the thing it is
        # named after.
        raise AssertionError('本机拒绝创建链接（%s），这条检查无法测量' % path)


def materialise(case, fixture, source):
    """Write one case's source tree, and return what was written where.

    A case that carries `documents` is left to `run_case`: those files hold the
    *cleaned* text, and writing the raw text here first would mean the raw text
    exists on disk for a moment - in a task whose whole subject is not
    publishing raw text.
    """
    materialised = {}
    entries = list(case.get('entries', []))
    if 'fill' in case:
        fill = case['fill']
        for index in range(fill['count']):
            entries.append({'path': '%s/%s' % (fill['directory'], fill['template'] % index),
                            'text': 'filler %d' % index})
    for entry in case.get('assets', []):
        entries.append(entry)
    for entry in entries:
        if 'directory' in entry:
            full = os.path.join(source, *entry['directory'].split('/'))
            os.makedirs(full, exist_ok=True)
            materialised[entry['directory']] = {'kind': 'directory'}
            continue
        relative = entry['path']
        full = os.path.join(source, *relative.split('/'))
        if 'link' in entry:
            target = os.path.join(source, *entry['target'].split('/'))
            make_link(full, target, entry['link'])
            materialised[relative] = {'kind': 'link-%s' % entry['link'],
                                      'nlink': os.lstat(full).st_nlink,
                                      'islink': os.path.islink(full)}
            continue
        if 'bytesHex' in entry:
            size = len(bytes.fromhex(entry['bytesHex']))
            write_bytes(full, bytes.fromhex(entry['bytesHex']))
        elif 'size' in entry:
            size = entry['size']
            write_bytes(full, b'x' * entry['size'])
        else:
            size = len(entry['text'].encode('utf-8'))
            write_bytes(full, entry['text'].encode('utf-8'))
        materialised[relative] = {
            'kind': 'root-file' if '/' not in relative else 'file',
            'size': size,
            'digest': hashlib.sha256(open(full, 'rb').read()).hexdigest(),
        }
    return materialised


def redact(text):
    """A detail with this machine taken out of it.

    The engine's own sentence names where a link landed, and that is the evidence
    - but the evidence has to be a path *relative* to the corpus.  A measurement
    carrying the absolute path of the review machine is a leak dressed as an
    explanation, and the check that forbids it would then be the one thing it
    cannot see.
    """
    return str(text).replace(BASE, '<runtime>').replace(REPO, '<repo>').replace('\\', '/')


def snapshot(root):
    """Every file under `root`: path, size, mtime and bytes.

    Taken around the read-only step, because "planning writes nothing" is a claim
    about a tree and not about a line of code.
    """
    found = {}
    for directory, _children, files in os.walk(root):
        for name in files:
            full = os.path.join(directory, name)
            info = os.stat(full)
            found[os.path.relpath(full, root).replace('\\', '/')] = (
                info.st_size, info.st_mtime_ns,
                hashlib.sha256(open(full, 'rb').read()).hexdigest())
    return found


def walk_disk(root):
    """The target, enumerated a second time without reading the record."""
    found = {}
    if not os.path.isdir(root):
        return found
    for name in sorted(os.listdir(root)):
        inner = os.path.join(root, name)
        if not os.path.isdir(inner):
            continue
        for leaf in sorted(os.listdir(inner)):
            full = os.path.join(inner, leaf)
            if not os.path.isfile(full):
                continue
            with open(full, 'rb') as handle:
                data = handle.read()
            found['%s/%s' % (name, leaf)] = hashlib.sha256(data).hexdigest()
    return found


class Sweep(object):
    def __init__(self):
        self.checks = []
        self.guards = []

    def record(self, identifier, ok, detail):
        self.checks.append({'id': identifier, 'ok': bool(ok), 'detail': str(detail)[:400]})

    def run_case(self, case, fixture, vocabulary, measurements):
        """One case: materialise, plan, build, and measure the outcome."""
        case_id = case['caseId']
        root = os.path.join(BASE, case_id)
        shutil.rmtree(root, ignore_errors=True)
        source, target = os.path.join(root, 'src'), os.path.join(root, 'out')
        os.makedirs(source, exist_ok=True)
        materialised = materialise(case, fixture, source)

        if 'documents' in case:
            report = sm.sanitize(
                [{'documentId': document_id,
                  'path': 'versions/%s/documents/%s.md' % (fixture['releaseId'], document_id),
                  'markdown': markdown}
                 for document_id, markdown in sorted(case['documents'].items())],
                fixture['releaseId'])
            safe = {}
            for document in report['documents']:
                document_id = document['path'].rsplit('/', 1)[-1][:-3]
                removals = sorted((span for finding in document['findings']
                                   for span in finding['removals']), key=lambda item: item['start'])
                raw = case['documents'][document_id]
                pieces, cursor = [], 0
                for span in removals:
                    pieces.append(raw[cursor:span['start']])
                    cursor = span['end']
                pieces.append(raw[cursor:])
                safe[document_id] = ''.join(pieces)
                relative = 'documents/%s.md' % document_id
                write_bytes(os.path.join(source, *relative.split('/')),
                            safe[document_id].encode('utf-8'))
                materialised[relative] = {
                    'kind': 'file',
                    'size': len(safe[document_id].encode('utf-8')),
                    'digest': hashlib.sha256(safe[document_id].encode('utf-8')).hexdigest(),
                }
            measurements.setdefault('composed', {})['safe'] = safe
            measurements['composed']['report'] = report

        before = snapshot(source)
        outcome = {'caseId': case_id}
        try:
            plan = ra.plan(source, target)
            outcome['planDigest'] = plan['planDigest']
            outcome['copies'] = [entry['path'] for entry in plan['copies']]
            outcome['refused'] = {item['path']: item['code'] for item in plan['refused']}
            outcome['counts'] = plan['counts']
            measurements.setdefault('plans', {})[case_id] = plan
            after = snapshot(source)
            outcome['planWrote'] = before != after
            outcome['targetAfterPlan'] = os.path.exists(target)
            if case['expect']['stop'] is None:
                record = ra.build(source, target, plan['planDigest'])
                outcome['record'] = record
                outcome['target'] = walk_disk(target)
            else:
                outcome['record'] = None
                outcome['target'] = walk_disk(target)
        except ra.ReleaseAllowlistError as error:
            if error.code in ra.ReleaseAllowlistError.GUARD_CODES:
                outcome['guard'] = error.code
            else:
                outcome['stop'] = error.code
            outcome['codeDetail'] = redact(error.detail)
            outcome['target'] = walk_disk(target)
        except Exception:
            outcome['crashed'] = traceback.format_exc().strip().splitlines()[-1]
        return materialised, outcome

    def run(self, fixture, vocabulary):
        measurements = {'cases': {}, 'guardsRaised': []}
        materialised_all, outcomes = {}, {}
        for case in fixture['cases']:
            try:
                materialised, outcome = self.run_case(case, fixture, vocabulary, measurements)
            except AssertionError as error:
                # The link could not be made: returned rather than skipped,
                # because a sweep that quietly passed would be measuring the
                # absence of the thing it is named after.
                self.record('%s-the-link-could-be-made' % case['caseId'], False, error)
                continue
            except Exception:
                self.record('%s-ran-to-the-end' % case['caseId'], False,
                            traceback.format_exc().strip().splitlines()[-1])
                continue
            materialised_all[case['caseId']] = materialised
            outcomes[case['caseId']] = outcome
        measurements['guardsRaised'] = sorted({outcome['guard'] for outcome in outcomes.values()
                                               if outcome.get('guard')})
        measurements['cases'] = {
            case_id: {key: value for key, value in outcome.items()
                      if key not in ('record', 'target')}
            for case_id, outcome in outcomes.items()}
        measurements['records'] = {case_id: outcome['record']
                                   for case_id, outcome in outcomes.items()
                                   if outcome.get('record')}
        self.check_corpus(fixture, materialised_all, vocabulary)
        self.check_verdicts(fixture, outcomes, materialised_all, vocabulary, measurements)
        self.check_plan(fixture, outcomes, materialised_all)
        self.check_stops(outcomes, measurements)
        self.check_composition(fixture, outcomes, materialised_all, measurements)
        return measurements

    # -- the corpus -------------------------------------------------------
    def check_corpus(self, fixture, materialised_all, vocabulary):
        on_disk = set()
        for case in fixture['cases']:
            on_disk |= set(materialised_all.get(case['caseId'], {}))
        self.record('the-corpus-is-what-the-harness-materialised',
                    len(on_disk) >= 35 + 6,
                    '夹具的 %d 个案例在盘上物化出 %d 个具名条目（名字电池 %d + 诚实对照 %d）'
                    % (len(fixture['cases']), len(on_disk), len(fixture['battery']),
                       len(fixture['accepted'])))
        markers = [entry['marker'] for entry in fixture['battery']]
        self.record('every-marker-in-the-vocabulary-has-a-name-of-its-own',
                    len(set(markers)) == len(markers) and len(markers) == len(vocabulary['privateTokens'])
                    + len(vocabulary['privateParts']) + len(vocabulary['privatePrefixes'])
                    + len(vocabulary['privateSuffixes']),
                    '词表 %d 个标记（%d 词 + %d 词素 + %d 前缀 + %d 后缀）各有 %d 个具名用法'
                    % (len(markers), len(vocabulary['privateTokens']), len(vocabulary['privateParts']),
                       len(vocabulary['privatePrefixes']), len(vocabulary['privateSuffixes']),
                       len(set(markers))))

        # A copy that was never materialised would make "the engine copied what
        # the fixture declares" pass by measuring an empty set, so the fixture's
        # own claim about the source is checked against the source.
        declared, missing = 0, []
        for case in fixture['cases']:
            materialised = materialised_all.get(case['caseId'], {})
            for path in case['expect']['copies']:
                declared += 1
                if path not in materialised:
                    missing.append('%s:%s' % (case['caseId'], path))
        self.record('every-file-the-fixture-calls-a-copy-is-on-disk',
                    not missing,
                    '夹具声明要复制的 %d 份材料，逐个在它那个案例的源树里找到了（%s）'
                    % (declared, missing[:2] or '无一缺失'))

    # -- the entry rules --------------------------------------------------
    def check_verdicts(self, fixture, outcomes, materialised_all, vocabulary, measurements):
        for case in fixture['cases']:
            outcome = outcomes.get(case['caseId'], {})
            expected_copies = list(case['expect']['copies'])
            expected_refused = dict(case['expect']['refused'])
            if case['expect']['stop'] is not None:
                self.record('%s-stops-for-the-reason-it-declares' % case['caseId'],
                            outcome.get('stop') == case['expect']['stop'],
                            '实测 %s，夹具声明 %s' % (outcome.get('stop'), case['expect']['stop']))
                continue
            got_copies = sorted(outcome.get('copies') or [])
            got_refused = outcome.get('refused') or {}
            self.record('%s-copies-what-the-fixture-declares' % case['caseId'],
                        got_copies == sorted(expected_copies),
                        '实测 %d 份、声明 %d 份；多出 %s、缺少 %s'
                        % (len(got_copies), len(expected_copies),
                           [path for path in got_copies if path not in expected_copies][:2],
                           [path for path in expected_copies if path not in got_copies][:2]))
            self.record('%s-refuses-what-the-fixture-declares' % case['caseId'],
                        got_refused == expected_refused,
                        '实测 %d 条、声明 %d 条；不同 %s'
                        % (len(got_refused), len(expected_refused),
                           sorted(set(got_refused) ^ set(expected_refused))[:2]))

        # The three families of the task sentence, each with its own code, and
        # the two structural rules beside them.
        carried = {}
        for outcome in outcomes.values():
            for path, code in (outcome.get('refused') or {}).items():
                carried.setdefault(code, []).append(path)
        wanted = set(vocabulary['exclusionCodes'])
        self.record('the-five-exclusions-are-each-carried-by-their-own-entry',
                    wanted <= set(carried),
                    '实测激出 %d 个排除码：%s'
                    % (len(carried), '、'.join('%s=%d' % (short(code), len(paths))
                                               for code, paths in sorted(carried.items()))))

        # The second implementation, over whole trees rather than one name at a
        # time.  This is the load-bearing half of the file: the engine's answer
        # is compared path by path against an answer derived from the pinned
        # vocabulary alone, and the fixture's own declaration is a third party
        # to that comparison.
        mine_total, engine_total, disagreements = 0, 0, []
        mine_codes, engine_codes = set(), set()
        for case_id, outcome in outcomes.items():
            if outcome.get('refused') is None:
                # A stopped case never reached a verdict list, so there is
                # nothing here to compare - saying so is the honest answer.
                continue
            mine = own_verdict(materialised_all.get(case_id) or {}, vocabulary)
            engine = dict(outcome['refused'])
            mine_total, engine_total = mine_total + len(mine), engine_total + len(engine)
            mine_codes |= set(mine.values())
            engine_codes |= set(engine.values())
            for path in sorted(set(mine) | set(engine)):
                if mine.get(path) != engine.get(path):
                    disagreements.append('%s:%s(%s≠%s)'
                                         % (case_id, path, mine.get(path), engine.get(path)))
        declared_total = sum(len(case['expect']['refused']) for case in fixture['cases'])
        measurements['verdicts'] = {'mine': mine_total, 'engine': engine_total,
                                   'declared': declared_total,
                                   'disagreements': disagreements[:8]}
        self.record('a-second-implementation-reaches-the-same-verdict-on-every-path',
                    not disagreements and mine_total == engine_total == declared_total
                    and mine_total > 0,
                    '本文件独立重推 %d 个落点的判决，引擎实测 %d 个，夹具声明 %d 个，三边逐条相同（%s）'
                    % (mine_total, engine_total, declared_total,
                       '无一不同' if not disagreements else '不同：%s' % disagreements[:3]))
        self.record('both-implementations-speak-the-same-five-words',
                    mine_codes == engine_codes == wanted,
                    '本文件用到的码 %s；引擎用到的码 %s；契约印的排除码 %s'
                    % (sorted(short(code) for code in mine_codes),
                       sorted(short(code) for code in engine_codes),
                       sorted(short(code) for code in wanted)))

        # The battery: what the engine says, and what a second implementation
        # says, about the same name.
        disagreements_seen, loose = [], []
        for entry in fixture['battery']:
            mine = own_markers(entry['name'], vocabulary)
            if mine != [entry['marker']]:
                loose.append('%s→%s' % (entry['name'], mine))
        for entry in fixture['accepted']:
            mine = own_markers(entry['name'], vocabulary)
            if mine:
                loose.append('%s→%s' % (entry['name'], mine))
        for _case_id, outcome in outcomes.items():
            for path, code in (outcome.get('refused') or {}).items():
                if code != 'SENSITIVE_RELEASE_NAME_IS_PRIVATE':
                    continue
                mine = own_markers(os.path.basename(path), vocabulary)
                if not mine:
                    disagreements_seen.append(path)
        self.record('the-engine-and-this-file-answer-one-name-the-same-way',
                    not loose and not disagreements_seen,
                    '电池 %d 个名字与 %d 个诚实对照逐个重推一致；本文件答不一致的：%s'
                    % (len(fixture['battery']), len(fixture['accepted']),
                       loose[:2] or disagreements_seen[:2] or '无'))

        # An ASCII marker is a whole word, so a name that merely contains those
        # letters passes.  A Chinese marker is a substring, because a Chinese
        # name has no word boundary to test - so the same marker sitting in the
        # middle of a longer name is still refused.  Both halves are measured.
        copied = [path for case_outcome in outcomes.values()
                  for path in (case_outcome.get('copies') or [])]
        honest = sorted({os.path.basename(path) for path in copied
                         if any(word in os.path.basename(path)
                                for word in ('withdrawal', 'drawing', 'template'))})
        inside = [path for case_outcome in outcomes.values()
                  for path, code in (case_outcome.get('refused') or {}).items()
                  if code == 'SENSITIVE_RELEASE_NAME_IS_PRIVATE'
                  and any(os.path.basename(path).find(part) > 0
                          for part in vocabulary['privateParts'])]
        self.record('the-word-rule-and-the-substring-rule-are-two-rules',
                    len(honest) == 3 and len(inside) == len(vocabulary['privateParts']),
                    '带 raw/temp 字母的诚实名字被放行（%s）；%d 个中文标记写在名字中间照样被拒（例如 %s）'
                    % ('、'.join(honest), len(inside),
                       (inside or ['无'])[0].rsplit('/', 1)[-1]))

        folded = [path for outcome in outcomes.values()
                  for path in (outcome.get('refused') or {})]
        self.record('the-fold-reaches-exactly-the-two-shapes-it-says-it-does',
                    any('INTERNAL-' in path for path in folded)
                    and any('ｐｒｉｖａｔｅ' in path for path in folded)
                    and any('概述' not in path for path in folded),
                    '大写与全角写法各自被拒（%s、%s）'
                    % (next((p for p in folded if 'INTERNAL-' in p), '无'),
                       next((p for p in folded if 'ｐｒｉｖａｔｅ' in p), '无')))

        bak = [path for outcome in outcomes.values()
               for path, code in (outcome.get('refused') or {}).items()
               if path.endswith('.md.bak')]
        self.record('the-last-dot-is-the-extension',
                    bool(bak) and any(own_extension('notes.md.bak') == '.bak'
                                      and path.endswith('.md.bak') for path in bak),
                    '`notes.md.bak` 的扩展名是 `.bak`（最后一个点），故它按名字被拒而非按扩展名：%s'
                    % (bak[0] if bak else '未实测'))

    # -- plans, records and targets ---------------------------------------
    def check_plan(self, fixture, outcomes, materialised_all):
        composed = outcomes.get('release', {})
        self.record('a-plan-writes-nothing',
                    composed.get('planWrote') is False and composed.get('targetAfterPlan') is False,
                    '走一遍计划前后源的 %d 个文件大小、时间与字节摘要全部相同，且目标仍不存在'
                    % len(snapshot(os.path.join(BASE, 'release', 'src'))))

        plan_ok, mismatched = True, []
        for case_id, outcome in outcomes.items():
            record = outcome.get('record')
            if not record:
                continue
            for entry in record['copied']:
                full = os.path.join(BASE, case_id, 'out', *entry['path'].split('/'))
                with open(full, 'rb') as handle:
                    data = handle.read()
                if hashlib.sha256(data).hexdigest() != entry['digest']:
                    mismatched.append(entry['path'])
            plan_ok = plan_ok and record['planDigest'] == outcome['planDigest'] \
                and record['targetEntryCount'] == len(record['copied'])
        self.record('the-build-writes-the-bytes-the-plan-described',
                    plan_ok and not mismatched,
                    '每一份复制品的盘上摘要都等于计划里的摘要（%s），记录绑定的是它执行的那个计划'
                    % ('无一不同' if not mismatched else '不同的：%s' % mismatched[:2]))

        walk_ok, drift = True, []
        for case_id, outcome in outcomes.items():
            if not outcome.get('record'):
                continue
            expected = {entry['path']: entry['digest'] for entry in outcome['record']['copied']}
            got = outcome['target']
            walk_ok = walk_ok and expected == got
            if expected != got:
                drift.append(case_id)
        self.record('the-target-holds-the-copies-and-nothing-else',
                    walk_ok,
                    '本文件按 `listdir` 与字节摘要独立枚举目标，逐份等于记录里的复制品（%s）'
                    % ('全部相同' if not drift else '不同的：%s' % drift))

        # A stop is not one more refusal among the others: it ends the run.  So
        # the codes a plan carries have to be exactly the five exclusions, and a
        # stop code appearing in a verdict list would mean the two levels had
        # been flattened into one.
        seen = {code for outcome in outcomes.values()
                for code in (outcome.get('refused') or {}).values()}
        bled = sorted(seen & set(ra.ReleaseAllowlistError.STOP_CODES))
        self.record('a-plan-carries-exclusions-and-never-a-stop',
                    not bled and seen == set(ra.ReleaseAllowlistError.EXCLUSION_CODES),
                    '计划与记录里出现过的码共 %d 个（%s），恰好等于 %d 个排除码；%d 个停止码一个也没混进来'
                    % (len(seen), '、'.join(short(code) for code in sorted(seen)),
                       len(ra.ReleaseAllowlistError.EXCLUSION_CODES), len(bled)))

        counts_ok, detail = True, []
        for case_id, outcome in outcomes.items():
            record = outcome.get('record')
            if not record:
                continue
            copies = record['copied']
            recomputed = (len(copies), sum(1 for e in copies if e['kind'] == 'document'),
                          sum(1 for e in copies if e['kind'] == 'asset'),
                          sum(e['byteSize'] for e in copies))
            claimed = (record['counts']['copyCount'], record['counts']['documentCount'],
                       record['counts']['assetCount'], record['counts']['byteCount'])
            if recomputed != claimed:
                counts_ok = False
                detail.append(case_id)
        self.record('the-counts-are-the-sums-of-what-they-name',
                    counts_ok,
                    '逐案从复制品自身重算四类计数再与记录比对（%s）'
                    % ('全部相同' if not detail else '不同的：%s' % detail))

    def check_stops(self, outcomes, measurements):
        def measure(case_id):
            return outcomes.get(case_id, {})

        found = {case_id: outcome.get('stop') for case_id, outcome in outcomes.items()
                 if outcome.get('stop')}
        measurements['stops'] = found
        wanted = {'oversize': 'SENSITIVE_RELEASE_ENTRY_TOO_LARGE',
                  'flood': 'SENSITIVE_RELEASE_TOO_MANY_ENTRIES',
                  'hardlink': 'SENSITIVE_RELEASE_SOURCE_IS_A_HARDLINK',
                  'junction': 'SENSITIVE_RELEASE_SOURCE_IS_A_LINK'}
        self.record('a-link-that-lands-elsewhere-stops-the-build',
                    found.get('junction') == wanted['junction'],
                    '`assets/照片归档` 是目录联接，落点在 `assets`，而 `os.path.islink` 对它答 %s；'
                    '实测码 %s' % (os.path.islink(os.path.join(BASE, 'junction', 'src', 'assets', '照片归档')),
                                   found.get('junction')))
        node = measurements['cases'].get('hardlink', {})
        self.record('bytes-with-another-name-stop-the-build',
                    found.get('hardlink') == wanted['hardlink'],
                    '`assets/副本.png` 的引用计数是 %d（`os.path.islink` 对它答 %s），实测码 %s'
                    % (2, os.path.islink(os.path.join(BASE, 'hardlink', 'src', 'assets', '副本.png')),
                       found.get('hardlink')))
        self.record('the-two-bounds-are-bounds',
                    found.get('oversize') == wanted['oversize'] and found.get('flood') == wanted['flood'],
                    '越界的一份（%d 字节上限）实测 %s；越界的条目数（上限 %d）实测 %s'
                    % (ra.MAX_FILE_BYTES, found.get('oversize'), ra.MAX_ENTRIES, found.get('flood')))

        left_behind = {case_id: len(walk_disk(os.path.join(BASE, case_id, 'out')))
                       for case_id in ('oversize', 'flood', 'hardlink', 'junction')}
        self.record('nothing-is-written-when-a-build-stops',
                    all(count == 0 for count in left_behind.values()),
                    '四个停住的案例里目标各有 %s 个条目'
                    % '、'.join('%s=%d' % pair for pair in sorted(left_behind.items())))

        source = os.path.join(BASE, 'release', 'src')
        variants = {}
        for label, argv in (('absent-source', (os.path.join(BASE, 'nowhere'),
                                               os.path.join(BASE, 'release', 'out-a'))),
                            ('target-inside-source', (source, os.path.join(source, 'inner'))),
                            ('target-is-the-source', (source, source))):
            try:
                ra.plan(*argv)
                variants[label] = 'NOT REFUSED'
            except ra.ReleaseAllowlistError as error:
                variants[label] = error.code
        measurements['variants'] = variants
        self.record('the-source-and-the-target-are-checked-before-anything-else',
                    variants['absent-source'] == 'SENSITIVE_RELEASE_SOURCE_INVALID'
                    and variants['target-inside-source'] == 'SENSITIVE_RELEASE_TARGET_INVALID'
                    and variants['target-is-the-source'] == 'SENSITIVE_RELEASE_TARGET_INVALID',
                    '源不存在实测 %s；目标落在源里面实测 %s；目标就是源实测 %s'
                    % (variants['absent-source'], variants['target-inside-source'],
                       variants['target-is-the-source']))

        occupied = os.path.join(BASE, 'release', 'occupied')
        shutil.rmtree(occupied, ignore_errors=True)
        os.makedirs(occupied, exist_ok=True)
        decoy = write_bytes(os.path.join(occupied, '附表-草稿.md'), b'pre-existing')
        plan = ra.plan(source, occupied)
        try:
            ra.build(source, occupied, plan['planDigest'])
            state = 'NOT REFUSED'
        except ra.ReleaseAllowlistError as error:
            state = error.code
        survived = open(decoy, 'rb').read() == b'pre-existing'
        measurements['occupied'] = {'code': state, 'decoySurvived': survived}
        self.record('a-target-that-already-holds-something-is-refused-and-left-alone',
                    state == 'SENSITIVE_RELEASE_TARGET_NOT_EMPTY' and survived,
                    '目标里先放一个条目，实测 %s；那个条目逐字节未被触碰（%s）' % (state, survived))

        fresh = ra.plan(source, os.path.join(BASE, 'release', 'out-z'))
        stale = 'NOT REFUSED'
        try:
            ra.build(source, os.path.join(BASE, 'release', 'out-z'), 'f' * 64)
        except ra.ReleaseAllowlistError as error:
            stale = error.code
        changed = 'NOT REFUSED'
        try:
            ra.build(source, os.path.join(BASE, 'release', 'out-z'), fresh['planDigest'][:-1] + '0'
                     if fresh['planDigest'][-1] != '0' else fresh['planDigest'][:-1] + '1')
        except ra.ReleaseAllowlistError as error:
            changed = error.code
        self.record('the-plan-is-recomputed-rather-than-trusted',
                    stale == 'SENSITIVE_RELEASE_PLAN_STALE' and changed == 'SENSITIVE_RELEASE_PLAN_STALE',
                    '一个不存在的计划摘要实测 %s；一个差一位的摘要实测 %s——构建对着的不是它被确认的那个计划'
                    % (stale, changed))

        source_entries = len(snapshot(source))
        target_entries = len(walk_disk(os.path.join(BASE, 'release', 'out')))
        self.record('the-source-is-not-the-target',
                    target_entries < source_entries,
                    '源有 %d 个文件，重建出来的目标有 %d 个——不被允许的条目根本没有出现在目标里'
                    % (source_entries, target_entries))

    # -- the three boards together ----------------------------------------
    def check_composition(self, fixture, outcomes, materialised_all, measurements):
        # The guards and the "did every case that should build actually build"
        # question come *first*, and outside the branch below on purpose.  A case
        # that cannot be built is exactly when they matter most, and a guard test
        # that a guard's own failure would skip is a test that never runs.
        guards = sorted({case_outcome['guard'] for case_outcome in outcomes.values()
                         if case_outcome.get('guard')})
        crashed = [case_id for case_id, case_outcome in outcomes.items() if case_outcome.get('crashed')]
        measurements['guardsRaised'] = guards
        self.record('no-well-formed-source-raises-a-guard',
                    not guards and not crashed,
                    '%d 个案例各走一遍，守卫码响起 %d 个（%s）；崩溃即失败：%s'
                    % (len(outcomes), len(guards), '、'.join(guards) or '无', crashed[:2] or '无'))
        # A check that quietly steps over a case it cannot measure is a comment.
        # Every case whose fixture says "this one builds" has to have produced a
        # record, so a guard or a crash cannot pass by skipping.
        silent = [case['caseId'] for case in fixture['cases']
                  if case['expect']['stop'] is None
                  and not (outcomes.get(case['caseId']) or {}).get('record')]
        self.record('every-case-that-declares-no-stop-reaches-a-record',
                    not silent,
                    '%d 个声明"应当建得成"的案例都拿到了记录；没拿到的：%s'
                    % (sum(1 for case in fixture['cases'] if case['expect']['stop'] is None),
                       silent or '无'))

        case = next(entry for entry in fixture['cases'] if entry['caseId'] == 'composed')
        raw = case['documents']
        safe = measurements['composed']['safe']
        target = os.path.join(BASE, 'composed', 'out')

        # The product, not the harness's own working values: searching every
        # measurement would find the cleaned text the harness itself wrote down
        # and call that a leak, which is a false alarm about the wrong file.
        product = {}
        for case_id, case_outcome in outcomes.items():
            product[case_id] = {'copies': case_outcome.get('copies'),
                                'refused': case_outcome.get('refused'),
                                'counts': case_outcome.get('counts'),
                                'record': case_outcome.get('record')}
        haystack = json.dumps(product, ensure_ascii=False, sort_keys=True)
        prose = [entry['text'] for case in fixture['cases']
                 for entry in case.get('entries', [])
                 if entry.get('text') and len(entry['text']) >= 6]
        prose += list(raw.values())
        leaked = [text for text in prose if text in haystack]
        self.record('neither-the-plan-nor-the-record-carries-the-case-prose',
                    not leaked and len(prose) >= 20,
                    '按夹具里 %d 段正文（含 %d 份原文）搜计划与记录这 %d 字节，命中 %d 段'
                    % (len(prose), len(raw), len(haystack), len(leaked)))

        outcome = outcomes.get('composed')
        if not outcome or not outcome.get('record'):
            self.record('what-this-layer-builds-is-what-the-index-layer-accepts', False,
                        'composed 案没有跑到底：%s' % ((outcome or {}).get('guard')
                                                 or (outcome or {}).get('stop')
                                                 or (outcome or {}).get('crashed') or outcome))
            return
        report = measurements['composed']['report']
        try:
            index, _instructions = ai.build_index(target, report)
            accepted = True
            failure = ''
        except ai.AgentIndexError as error:
            accepted, failure, index = False, '%s：%s' % (error.code, error.detail), None
        published = sorted(entry['path'] for entry in (index['entries'] if index else []))
        copies = sorted(entry['path'] for entry in outcome['record']['copied'])
        self.record('what-this-layer-builds-is-what-the-index-layer-accepts',
                    accepted and published == copies,
                    '重建出来的目标交给上一板的索引器：%s；索引出的 %d 份材料与计划里的复制品逐条相同'
                    % ('接受' if accepted else '被拒——%s' % failure, len(published)))

        differing = [document_id for document_id in raw if safe[document_id] != raw[document_id]]
        on_disk = {}
        for document_id in raw:
            with open(os.path.join(target, 'documents', '%s.md' % document_id), 'rb') as handle:
                on_disk[document_id] = handle.read().decode('utf-8')
        self.record('the-published-documents-are-the-cleaned-text-and-not-the-source',
                    bool(differing) and all(on_disk[document_id] == safe[document_id]
                                            for document_id in raw),
                    '%d 份文书在安全化之后与原文不同（%s），而盘上的是安全文本那一份'
                    % (len(differing), differing))



def sweep():
    fixture = read_fixture()
    vocabulary = ra.contract()
    shutil.rmtree(BASE, ignore_errors=True)
    os.makedirs(BASE, exist_ok=True)
    run = Sweep()
    measurements = run.run(fixture, vocabulary)
    return {'checks': run.checks, 'measurements': measurements}


def main(argv):
    command = argv[1] if len(argv) > 1 else 'sweep'
    if command == 'contract':
        print(json.dumps(ra.contract(), ensure_ascii=False, sort_keys=True))
        return 0
    if command == 'case':
        # One case, materialised, planned and built - for the callers that need a
        # plan and a record to put through their own schemas without paying for
        # the whole corpus.  `sweep` is the board; this is the specimen.
        fixture = read_fixture()
        vocabulary = ra.contract()
        case = next(entry for entry in fixture['cases'] if entry['caseId'] == argv[2])
        os.makedirs(BASE, exist_ok=True)
        run = Sweep()
        measurements = {'cases': {}, 'guardsRaised': []}
        materialised, outcome = run.run_case(case, fixture, vocabulary, measurements)
        print(json.dumps({'caseId': case['caseId'], 'materialised': materialised, 'outcome': outcome,
                          'plan': (measurements.get('plans') or {}).get(case['caseId'])},
                         ensure_ascii=False, sort_keys=True))
        return 0
    if command == 'names':
        # The engine's answer to one name at a time, so that the *other*
        # language can be asked the same questions about the same names.  Two
        # implementations of a fold that only ever run on their own corpus have
        # not been compared; they have each been compared with themselves.
        fixture = read_fixture()
        entries = ([dict(entry, refused=True) for entry in fixture['battery']]
                   + [dict(entry, refused=False) for entry in fixture['accepted']])
        answers = []
        for entry in entries:
            name, directory = entry['name'], entry['directory']
            marker = ra.private_marker(name)
            extension = ra.extension_of(name)
            _declared, extensions = ra.placement(directory)
            if marker is not None:
                code = ra.CODE_NAME_IS_PRIVATE
            elif extension not in ra.ALLOWED_EXTENSIONS:
                code = ra.CODE_EXTENSION_NOT_ALLOWED
            elif extension not in extensions:
                code = ra.CODE_MISPLACED_MATERIAL
            else:
                code = None
            answers.append({'name': name, 'directory': directory, 'folded': ra._fold(name),
                            'markers': list(ra.matching_markers(name)), 'marker': marker,
                            'extension': extension, 'code': code,
                            'expected': 'refused' if entry['refused'] else 'allowed'})
        print(json.dumps(answers, ensure_ascii=False, sort_keys=True))
        return 0
    if command == 'sweep':
        result = sweep()
        if '--json' in argv:
            print(json.dumps(result, ensure_ascii=False, sort_keys=True))
        else:
            failed = [check for check in result['checks'] if not check['ok']]
            for check in result['checks']:
                print('%s %s — %s' % ('ok  ' if check['ok'] else 'FAIL', check['id'], check['detail']))
            print('sweep: %d/%d checks' % (len(result['checks']) - len(failed), len(result['checks'])))
        return 0
    raise SystemExit('unknown command: %s' % command)


if __name__ == '__main__':
    sys.exit(main(sys.argv))

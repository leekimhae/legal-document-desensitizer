"""Acceptance harness for the release index and its boundary (T07.2).

Not production code, and deliberately not a command of
``tools/review/safe_markdown_harness.py``: that file is bound by the source
hashes of the T07.1 evidence, and re-pointing it would invalidate that evidence
for no gain.  Each board brings its own generator, exactly as the earlier
contracts did.

Commands, one JSON document on stdout:

``contract``     the layer's printed vocabulary, for the cross-language pin;
``materialize``  build one fixture case onto a real disk and report what was put
                 there, measured by this file's own walk rather than by the
                 engine's;
``index``        build the index (and the note) over a materialised case, or say
                 which code refused it.  Nothing is written unless asked;
``sweep``        the invariant checks.  This is the command the acceptance grades.

The sweep is written around four worries.

* **A tree is not a list.**  "The reader sees what is there" is easy to satisfy
  by accident: an index copied from the plan agrees with the plan, and an index
  that lists everything it was told about agrees with the list.  So the release
  is enumerated here a second time - by `os.listdir`, by `os.path.commonpath`
  and by file identity rather than by the engine's own comparison - and the two
  enumerations have to partition the directory the same way.
* **A link is not a crime; landing outside is.**  On Windows a junction is not
  reported by the usual link test and `os.walk` walks into it, so the escaping
  one is present in the corpus as a real junction onto a real sibling directory
  whose name is the release's name plus a suffix - the case a string prefix test
  gets wrong.  What is measured is not that links are refused but that the
  *contents* of the outside directory never reach the index or the note, by name
  or by digest, while a link that lands inside is merely recorded.
* **A release may hold the wrong text.**  The documents in the main case are
  produced by running the previous board's engine over the fixture's sources, so
  the reconciliation is a statement about real bytes; the cases that deviate from
  it are asserted to deviate *in the way they claim*, or they would be measuring
  two equal things.
* **A note cannot be checked by reading it.**  Every claim in the note a reader
  gets lives in a fact line, the prose carries no digit at all, and the note is
  verified against the index it came from - so "the note describes the release"
  is an observation rather than a promise.

No check here writes a `status`; the acceptance runner aggregates them.
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import traceback
import unicodedata
from pathlib import Path

REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core.publish import agent_index as ai  # noqa: E402
from desensitizer_core.publish import safe_markdown as sm  # noqa: E402

FIXTURE_PATH = REPO / 'tests/product/fixtures/agent-index-materials.json'
SCRATCH = REPO / '.runtime' / 't072-release'
CASE_MAIN = 'release'
CASE_PARENT_ROOT = 'release'
# The requests the boundary is measured with.  Written here rather than in the
# fixture because they are this file's own battery: the fixture is the tree, and
# what may be asked of a tree is the question this harness exists to ask.
REQUESTS = (
    'documents/{one}.md',
    'assets/{photo}.png',
    'ASSETS/{photo}.PNG',
    'assets/{cased}',
    'assets/{casedlower}',
    'assets/../documents/{one}.md',
    'documents/./{one}.md',
    'assets//{photo}.png',
    'assets/{photo}.png ',
    '../{rid}-extra/{outside}',
    'link-out/{outside}',
    'link-in/{photo}.png',
    'loop/documents/{one}.md',
    'hard.md',
    '{shadow}',
    '{indexName}',
    '{reportName}',
    'assets/not-listed.png',
    '',
    'C:/windows/win.ini',
    'c:relative.md',
    '\\\\server\\share\\x.png',
    '/etc/passwd',
    'documents/',
    '../../../etc/passwd',
)
# What each deviation case is for, and the code it must be refused with.  A table
# rather than seven separate checks because the seventh thing being measured is
# that the twelve codes are *reachable*: a code nobody can provoke is a comment.
DEVIATIONS = (
    ('uncleaned', 'SENSITIVE_AGENT_RELEASE_NOT_CLEANED'),
    ('crlf', 'SENSITIVE_AGENT_DIGEST_MISMATCH'),
    ('missing', 'SENSITIVE_AGENT_DOCUMENT_MISSING'),
    ('extra', 'SENSITIVE_AGENT_DOCUMENT_UNREPORTED'),
    ('flood', 'SENSITIVE_AGENT_TOO_MANY_ENTRIES'),
    ('oversize', 'SENSITIVE_AGENT_ENTRY_TOO_LARGE'),
)
REPORT_LIES = ('drop-key', 'digest', 'version')
# The bodies of the corpus.  Every run of six characters or more has to stay out
# of the index and out of the note: those two documents are for a reader who may
# open the materials, and a copy of the text in a catalogue is a copy of the case
# in the one file that is always read first.
SHORTEST_BODY = 6


def _fixture():
    return json.loads(FIXTURE_PATH.read_text(encoding='utf-8'))


def _case(case_id):
    for case in _fixture()['cases']:
        if case['caseId'] == case_id:
            return case
    raise KeyError(case_id)


def _rel(path):
    """A path as this file's details spell it: relative to the repository.

    Absolute paths are what the artifact's own "leaks no path" check is written
    to catch, and a check's detail is part of the artifact - so the harness does
    its arithmetic on absolute paths and its talking in relative ones.
    """
    try:
        return os.path.relpath(str(path), str(REPO)).replace('\\', '/')
    except ValueError:
        return str(path)


def _link(path, target, kind='J'):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    result = subprocess.run(['cmd.exe', '/c', 'mklink', '/%s' % kind, path, target],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if result.returncode != 0 or not os.path.exists(path):
        raise RuntimeError('本机拒绝创建链接 %s，这条用例无法测量' % _rel(path))


def _apply_removals(source, document):
    removals = [span for finding in document['findings'] for span in finding['removals']]
    pieces, cursor = [], 0
    for span in sorted(removals, key=lambda item: item['start']):
        pieces.append(source[cursor:span['start']])
        cursor = span['end']
    pieces.append(source[cursor:])
    return ''.join(pieces)


def materialize(case_id, keep_report=True):
    """Build one case's tree and return `(root, report)`.

    The documents are written as the bytes the previous board's report describes,
    recovered from that report's own removals - so the release under test really
    is a release and the reconciliation is about bytes rather than intentions.
    """
    case = _case(case_id)
    fixture = _fixture()
    base = SCRATCH / case_id
    shutil.rmtree(base, ignore_errors=True)
    root = base / 'versions' / fixture['releaseId']
    (root / 'documents').mkdir(parents=True)
    (root / 'assets').mkdir(parents=True)

    documents = case['documents']
    report = sm.sanitize([{'documentId': document['documentId'],
                           'path': 'versions/%s/documents/%s.md'
                                   % (fixture['releaseId'], document['artifactId']),
                           'markdown': document['markdown']} for document in documents],
                         fixture['releaseId'])
    by_id = {document['documentId']: document for document in documents}
    written = {}
    for entry in report['documents']:
        source = by_id[entry['documentId']]['markdown']
        safe = _apply_removals(source, entry)
        mode = case.get('documentBytes', 'safe')
        if mode == 'absent':
            continue
        if mode == 'source':
            data = source.encode('utf-8')
        elif mode == 'crlf':
            data = safe.replace('\n', '\r\n').encode('utf-8')
        else:
            data = safe.encode('utf-8')
        name = entry['path'].rsplit('/', 1)[-1]
        (root / 'documents' / name).write_bytes(data)
        written['documents/%s' % name] = data

    for asset in case.get('assets', []):
        data = bytes.fromhex(asset['bytesHex'])
        (root / asset['path']).write_bytes(data)
        written[asset['path']] = data
    for extra in case.get('extraDocuments', []):
        data = extra['markdown'].encode('utf-8')
        (root / 'documents' / ('%s.md' % extra['artifactId'])).write_bytes(data)
        written['documents/%s.md' % extra['artifactId']] = data
    for hard in case.get('hardLinks', []):
        _link(str(root / hard['path']), str(root / hard['target']), kind='H')
    for shadow in case.get('shadowNames', []):
        for path in shadow['paths']:
            (root / path).write_bytes(('影子 %s\n' % path).encode('utf-8'))
    for item in case.get('outside', []):
        (base / 'versions' / ('%s%s' % (fixture['releaseId'], fixture['siblingSuffix']))).mkdir(
            parents=True, exist_ok=True)
        (base / 'versions' / ('%s%s' % (fixture['releaseId'], fixture['siblingSuffix'])) / item['path']
         ).write_bytes(bytes.fromhex(item['bytesHex']))
    for link in case.get('links', []):
        target = {'sibling': base / 'versions' / ('%s%s' % (fixture['releaseId'],
                                                             fixture['siblingSuffix'])),
                  'assets': root / 'assets', 'root': root}[link['target']]
        _link(str(root / link['path']), str(target))
    if 'flood' in case:
        # Root level as well as `assets/`, so the bound is crossed wherever the
        # walk happens to be when it counts - the count is of the release, not of
        # one directory in it.
        needed = case['flood']['count'] - len(written)
        for number in range(needed):
            (root / 'assets' / (case['flood']['pattern'].rsplit('/', 1)[-1] % number)).write_bytes(b'x')
    if 'oversize' in case:
        (root / case['oversize']['path']).write_bytes(b'\x00' * case['oversize']['byteCount'])
    if keep_report:
        (base / 'report.json').write_bytes(
            (json.dumps(report, ensure_ascii=False, sort_keys=True, indent=2) + '\n').encode('utf-8'))
    return root, report


def _report_for(case_id):
    path = SCRATCH / case_id / 'report.json'
    if not path.exists():
        materialize(case_id)
    return json.loads(path.read_text(encoding='utf-8'))


def _lie(report, name):
    """A report that is not the one this layer recognises - three ways."""
    broken = json.loads(json.dumps(report))
    if name == 'drop-key':
        broken.pop('byKind', None)
    elif name == 'digest':
        broken['reportDigest'] = '0' * 64
    elif name == 'version':
        prefix = 'versions/%s/' % broken['releaseId']
        for document in broken['documents']:
            document['path'] = document['path'].replace(
                prefix, 'versions/00000000-0000-4000-8000-000000000000/')
        broken['reportDigest'] = ai.report_digest(broken)
    else:
        raise KeyError(name)
    return broken


def build(case_id, root_variant='release', lie=None):
    """The index for one case, or the code that refused it - never an exception."""
    root, report = materialize(case_id)
    if lie is not None:
        report = _lie(report, lie)
    if root_variant == 'parent':
        root = root.parent.parent
    if root_variant == 'absent':
        root = SCRATCH / case_id / 'no-such-release'
    try:
        documents = ai.write_version_documents(str(root), report)
    except ai.AgentIndexError as error:
        if error.code in ai.AgentIndexError.GUARD_CODES:
            # A guard says this module contradicts itself.  Swallowing it into a
            # return value would make the caller read a missing key and die of a
            # KeyError - a crash, which is not a measurement, and an attribution
            # of the fault to the probe instead of to the module.  It is re-raised
            # so the sweep can name it.
            raise
        return {'caseId': case_id, 'rootVariant': root_variant, 'refused': error.code,
                'message': str(error), 'guard': False}
    return {'caseId': case_id, 'rootVariant': root_variant, 'root': _rel(root),
            'index': documents['payload'], 'instructions': documents['instructions'],
            'written': documents}


# ---------------------------------------------------------------------------
# A second enumeration of the same release
# ---------------------------------------------------------------------------
def _common_inside(root, candidate):
    """Inside-ness by `os.path.commonpath`, which is not what the engine uses."""
    try:
        return os.path.commonpath([root, candidate]) == root
    except ValueError:
        return False


def _walk_disk(root):
    """Every file in the release, and every directory that was not walked.

    Two independent decisions live here.  Where a directory *lands* is answered
    with `commonpath` rather than with a component-by-component comparison, and
    whether a directory has already been walked is answered by file identity
    (`st_dev`, `st_ino`) rather than by a resolved path - so a junction that lands
    outside and a junction that lands on the release itself are both handled by a
    rule this file wrote without reading the engine's.

    The directories that were pruned are returned as well as the files, because a
    release can be wrong by *omission*: an index that silently leaves a directory
    out of both its materials and its exclusions looks exactly like an index of a
    smaller release.
    """
    root = os.path.abspath(root)
    seen = {(os.stat(root).st_dev, os.stat(root).st_ino)}
    found, pruned, stack = [], [], [root]
    while stack:
        directory = stack.pop()
        for name in sorted(os.listdir(directory)):
            full = os.path.join(directory, name)
            landed = os.path.realpath(full)
            relative = os.path.relpath(full, root).replace('\\', '/')
            if not _common_inside(root, landed):
                pruned.append(relative)
                continue
            if os.path.isdir(full):
                identity = (os.stat(full).st_dev, os.stat(full).st_ino)
                if identity in seen:
                    pruned.append(relative)
                    continue
                seen.add(identity)
                stack.append(full)
                continue
            found.append(relative)
    return {'files': sorted(found), 'prunedDirectories': sorted(pruned)}


def _walks_repeated(root):
    """The directories this file would refuse to walk twice, by identity."""
    root = os.path.abspath(root)
    seen, repeated = {(os.stat(root).st_dev, os.stat(root).st_ino)}, []
    for name in sorted(os.listdir(root)):
        full = os.path.join(root, name)
        if not os.path.isdir(full):
            continue
        identity = (os.stat(full).st_dev, os.stat(full).st_ino)
        if identity in seen:
            repeated.append(name)
            continue
        seen.add(identity)
    return repeated


# ---------------------------------------------------------------------------
# The sweep
# ---------------------------------------------------------------------------
def _where(error):
    frames = traceback.extract_tb(error.__traceback__)
    if not frames:
        return '位置未知'
    last = frames[-1]
    return '%s:%d in %s' % (os.path.basename(last.filename), last.lineno, last.name)


def _provoke(case_id, root_variant='release', lie=None):
    return build(case_id, root_variant, lie)


def sweep():
    """Every invariant, measured over every case."""
    checks = []
    try:
        return {'checks': checks, 'measurements': _measure(checks)}
    except ai.AgentIndexError as error:
        guard = error.code in ai.AgentIndexError.GUARD_CODES
        checks.append({'id': 'no-well-formed-release-raises-a-guard' if guard
                             else 'the-sweep-ran-to-the-end', 'ok': False,
                       'detail': ('一个良构的 release 触发了守卫码 %s：%s（守卫只该在本层自相矛盾时响）'
                                  % (error.code, error)) if guard
                                 else '扫描台被拒绝码 %s 终止于测量途中：%s'
                                      % (error.code, _where(error))})
        return {'checks': checks, 'measurements': {'crashedWith': '%s: %s'
                                                                 % (type(error).__name__, error),
                                                   # Named as data, and not only
                                                   # inside a sentence: the
                                                   # acceptance has to be able to
                                                   # say *which* guard fired
                                                   # without reading Chinese.
                                                   'guardsRaised': [error.code] if guard else []}}
    except Exception as error:  # noqa: BLE001 - a probe that dies silently is not a probe
        checks.append({'id': 'the-sweep-ran-to-the-end', 'ok': False,
                       'detail': '扫描台被自身异常终止：%s: %s（%s）'
                                 % (type(error).__name__, error, _where(error))})
        return {'checks': checks, 'measurements': {'crashedWith': '%s: %s'
                                                                 % (type(error).__name__, error)}}


def _measure(checks):
    def record(check_id, ok, detail):
        checks.append({'id': check_id, 'ok': bool(ok), 'detail': detail})

    fixture = _fixture()
    identifiers = {
        'one': fixture['documentIds']['one'], 'two': fixture['documentIds']['two'],
        'photo': fixture['assetIds']['photo'],
        'rid': fixture['releaseId'], 'outside': fixture['outsideMaterial'],
        'shadow': _case('release')['shadowNames'][0]['paths'][0],
        'cased': fixture['assetIds']['cased'],
        'casedlower': fixture['assetIds']['cased'].lower(),
        'indexName': ai.BOUNDARY_FILES[0][0],
        'reportName': ai.SAFETY_REPORT_NAME,
    }
    requests = [request.format(**identifiers) for request in REQUESTS]
    built = _provoke(CASE_MAIN)
    index = built['index']
    note = built['instructions']
    root = SCRATCH / CASE_MAIN / 'versions' / fixture['releaseId']
    report = _report_for(CASE_MAIN)

    # -- the release, enumerated twice ---------------------------------------
    case = _case(CASE_MAIN)
    walked = _walk_disk(str(root))
    on_disk = walked['files']
    boundary = [document['path'] for document in index['boundaryDocuments']]
    listed = [entry['path'] for entry in index['entries']]
    excluded = [item['path'] for item in index['excluded']]
    # An exclusion may name a directory - a junction is a directory, and it is
    # exactly what is being excluded - so the partition counts the exclusions that
    # are files and asks, separately, that every exclusion names something that is
    # really there.  An exclusion for a path that does not exist would be the
    # index telling a reader about a fault that is not in their release.
    excluded_files = [path for path in excluded if os.path.isfile(os.path.join(root, path))]
    excluded_directories = [path for path in excluded if os.path.isdir(os.path.join(root, path))]
    partition = sorted(listed + excluded_files
                       + [path for path in boundary if path in on_disk])
    record('the-index-and-this-files-own-walk-partition-the-release',
           partition == on_disk
           and sorted(excluded_directories) == walked['prunedDirectories']
           and all(os.path.exists(os.path.join(root, path)) for path in excluded),
           '%d 份材料 + %d 条排除中的 %d 个文件 + %d 份边界文件 = %d 个盘上文件，'
           '且 %d 个没有被走进的目录恰好是清单排除掉的那 %d 个'
           '（本文件按 listdir、commonpath 与文件标识独立枚举）'
           % (len(listed), len(excluded), len(excluded_files),
              len([path for path in boundary if path in on_disk]), len(on_disk),
              len(walked['prunedDirectories']), len(excluded_directories))
           if partition == on_disk else
           '两侧不一致：只在盘上 %s；只在清单 %s'
           % (sorted(set(on_disk) - set(partition))[:3], sorted(set(partition) - set(on_disk))[:3]))

    # The order the entries are written in is a printed rule ("the bytes of the
    # path"), so it is measured here by sorting the same names a second time with
    # the language's own encoder - and the corpus is asked to make that rule
    # falsifiable.  A rule about two orders that no two names in the release
    # distinguish is a sentence, not a measurement: UTF-8 bytes and code points
    # agree with each other and both disagree with UTF-16 code units, and the
    # disagreement can only appear between a name above the BMP and one inside it.
    def utf8(name):
        return name.encode('utf-8')

    def utf16(name):
        return name.encode('utf-16-be')

    order_names = sorted(set(listed + excluded_files + [path for path in boundary if path in on_disk]))
    discriminating = [(left, right) for left in order_names for right in order_names
                      if (utf8(left) < utf8(right)) != (utf16(left) < utf16(right))]
    record('the-order-of-the-entries-is-the-bytes-of-the-path',
           listed == sorted(listed, key=utf8)
           and excluded == sorted(excluded, key=utf8),
           '%d 条材料与 %d 条排除都按路径的 UTF-8 字节排列（本文件用自己的编码器重排后逐条相同）'
           % (len(listed), len(excluded))
           if listed == sorted(listed, key=utf8) else
           '顺序不符：本文件按字节排得 %s，清单写的是 %s'
           % (sorted(listed, key=utf8)[:3], listed[:3]))
    record('the-corpus-names-two-things-the-two-orders-disagree-about',
           len(discriminating) >= 1,
           '语料里有 %d 对名字在"按 UTF-8 字节"与"按 UTF-16 单元"两种顺序下先后相反（例如 %s），'
           '所以上一条规则在这份语料上测得出真假'
           % (len(discriminating),
              '、'.join(sorted(discriminating[0])) if discriminating else '（无）'))

    # The counts are a restatement of the lists beside them, so they are
    # recomputed from those lists here rather than read out of the document that
    # claims them.  A count that agreed with itself would agree with itself
    # whether or not it was true.
    digests = {}
    for entry in index['entries']:
        digests.setdefault(entry['digest'], []).append(entry['path'])
    independent_groups = [{'digest': digest, 'paths': sorted(paths, key=utf8)}
                          for digest, paths in sorted(digests.items()) if len(paths) > 1]
    recomputed = {
        'entryCount': len(listed),
        'documentCount': sum(1 for entry in index['entries'] if entry['kind'] == 'document'),
        'tableCount': sum(1 for entry in index['entries'] if entry['kind'] == 'table'),
        'assetCount': sum(1 for entry in index['entries'] if entry['kind'] == 'asset'),
        'excludedCount': len(excluded),
        'byteCount': sum(entry['byteSize'] for entry in index['entries']),
        'distinctDigestCount': len(digests),
        'aliasGroupCount': len(independent_groups),
        'longestPathLength': max([len(path) for path in listed] or [0]),
    }
    record('the-counts-are-the-sums-of-what-they-name',
           index['counts'] == recomputed and index['aliasGroups'] == independent_groups,
           '九项计数与同摘要组都由本文件从 %d 份材料与 %d 条排除重算一遍，逐项相同'
           % (len(listed), len(excluded))
           if index['counts'] == recomputed else
           '对不上：清单写 %s，重算得 %s'
           % ({key: index['counts'][key] for key in recomputed
               if index['counts'][key] != recomputed[key]}, recomputed))
    record('the-release-is-the-one-the-report-describes',
           [entry['digest'] for entry in index['entries'] if entry['kind'] == 'document']
           == [document['safeDigest'] for document in report['documents']]
           and index['sourceReportDigest'] == report['reportDigest'],
           '%d 份文书的盘上字节摘要与报告的 safeDigest 逐份相同，清单绑定 reportDigest %s'
           % (len(report['documents']), index['sourceReportDigest'][:16]))

    # -- the junctions --------------------------------------------------------
    sibling = SCRATCH / CASE_MAIN / 'versions' / ('%s%s' % (fixture['releaseId'],
                                                            fixture['siblingSuffix']))
    outside_bytes = (sibling / fixture['outsideMaterial']).read_bytes()
    serialised = json.dumps(index, ensure_ascii=False)
    record('the-contents-of-the-directory-outside-never-reach-the-index',
           fixture['outsideMaterial'] not in serialised
           and hashlib.sha256(outside_bytes).hexdigest()
           not in {entry['digest'] for entry in index['entries']},
           '兄弟目录里那份材料的名字与字节摘要都不在清单里（它的名字 %d 字、%d 字节）'
           % (len(fixture['outsideMaterial']), len(outside_bytes)))
    record('the-escape-is-refused-by-where-it-lands-and-not-by-being-a-link',
           [item for item in index['excluded'] if item['path'] == 'link-out']
           == [{'path': 'link-out', 'code': ai.EXCLUDED_LINK_ESCAPES}]
           and [item for item in index['excluded'] if item['path'] == 'link-in']
           == [{'path': 'link-in', 'code': ai.EXCLUDED_ALREADY_WALKED}]
           and not (os.path.islink(str(root / 'link-out'))),
           '`link-out` 落在 `%s%s` 故记 %s；`link-in` 落在本目录内的已走目录故记 %s；'
           '而 `os.path.islink` 对前者返回 %s，所以这条判据只能问落点'
           % (fixture['releaseId'][:8], fixture['siblingSuffix'], ai.EXCLUDED_LINK_ESCAPES,
              ai.EXCLUDED_ALREADY_WALKED, os.path.islink(str(root / 'link-out'))))
    repeated = _walks_repeated(str(root))
    record('the-directory-that-has-already-been-walked-is-the-one-this-file-would-skip',
           sorted(repeated) == sorted(['link-in', 'loop'])
           and sorted(item['path'] for item in index['excluded']
                      if item['code'] == ai.EXCLUDED_ALREADY_WALKED) == ['link-in', 'loop'],
           '按文件标识独立判定会重复走的是 %s，清单记下的也是 %s（`loop` 指向本目录自身）'
           % ('/'.join(sorted(repeated)),
              '/'.join(sorted(item['path'] for item in index['excluded']
                              if item['code'] == ai.EXCLUDED_ALREADY_WALKED))))
    # Written so that a corpus with the wrong number of groups *fails* rather than
    # raising: an index that lists no alias group at all is the fault this check
    # exists to catch, and a probe that dies on it would report a crash instead.
    groups = index['aliasGroups']
    shared = sorted(['assets/%s.png' % fixture['assetIds']['photo'], 'hard.md'], key=ai._sort_key)
    record('one-body-of-bytes-under-two-names-is-one-alias-group',
           len(groups) == 1 and groups[0]['paths'] == shared
           and index['counts']['distinctDigestCount'] == index['counts']['entryCount'] - 1,
           '一份硬链接使 %d 份材料只有 %d 个摘要，同摘要组列出 %s'
           % (index['counts']['entryCount'], index['counts']['distinctDigestCount'],
              '、'.join(groups[0]['paths']))
           if len(groups) == 1 else
           '同摘要组有 %d 组（应为 1 组：%s）：%s'
           % (len(groups), '、'.join(shared),
              '；'.join('/'.join(group['paths']) for group in groups[:3]) or '（一组也没有）'))
    record('two-spellings-of-one-name-are-both-excluded',
           sorted(item['path'] for item in index['excluded']
                  if item['code'] == ai.EXCLUDED_NAME_COLLISION)
           == sorted(case['shadowNames'][0]['paths'])
           and all(unicodedata.normalize('NFC', path)
                   == unicodedata.normalize('NFC', case['shadowNames'][0]['paths'][0])
                   for path in case['shadowNames'][0]['paths']),
           '两份同形名 %s 都进了排除，它们在屏幕上无法分辨、在文件系统里是两个文件'
           % '、'.join(case['shadowNames'][0]['paths']))

    # -- the boundary ---------------------------------------------------------
    answers = []
    for request in requests:
        try:
            answers.append({'request': request,
                            'shape': {'ok': True, 'segments': ai._request_path(request)},
                            'outcome': 'ok',
                            'path': ai.resolve_request(str(root), index, request)})
        except ai.AgentIndexError as error:
            shape = {'ok': True, 'segments': ai._request_path(request)} \
                if error.code != ai.CODE_REQUEST_INVALID and error.code != ai.CODE_PATH_OUTSIDE_RELEASE \
                else _shape(request)
            answers.append({'request': request, 'shape': shape, 'outcome': error.code})
    by_request = {answer['request']: answer for answer in answers}

    def outcome_of(request):
        return by_request[request]['outcome']

    canonical = 'documents/%s.md' % identifiers['one']
    cased_path = 'assets/%s' % identifiers['cased']
    cased_request = 'assets/%s' % identifiers['casedlower']
    record('a-material-resolves-to-the-spelling-the-index-uses',
           by_request[canonical]['path'] == canonical
           and by_request['assets/%s.png' % identifiers['photo']]['path']
           == 'assets/%s.png' % identifiers['photo']
           and by_request['ASSETS/%s.PNG' % identifiers['photo']]['path']
           == 'assets/%s.png' % identifiers['photo']
           and by_request[cased_request]['path'] == cased_path,
           '同一份材料的大小写两种请求都答 `assets/%s.png`，答案取清单的写法而不是请求的写法；'
           '带大写字母的那个名字同样如此（`%s` 答成 `%s`）'
           % (identifiers['photo'][:8], cased_request, cased_path))
    record('the-corpus-names-one-thing-in-a-case-that-can-be-asked-about',
           any(path != path.lower() for path in listed),
           '清单里 %d 份材料中有 %d 份的名字带大写字母（例如 `%s`），'
           '所以"大小写不敏感"与"答案取清单的写法"这两条在这份语料上测得出真假'
           % (len(listed), len([path for path in listed if path != path.lower()]), cased_path))
    record('a-step-that-stays-inside-is-allowed-and-one-that-leaves-is-not',
           by_request['assets/../documents/%s.md' % identifiers['one']]['path'] == canonical
           and outcome_of('../%s-extra/%s' % (identifiers['rid'], identifiers['outside']))
           == ai.CODE_PATH_OUTSIDE_RELEASE,
           '`assets/../documents/<id>.md` 仍解析到 `%s`（`..` 不是罪）；'
           '`../%s%s/<材料>` 落在根外，出具 %s'
           % (canonical, identifiers['rid'][:8], fixture['siblingSuffix'], ai.CODE_PATH_OUTSIDE_RELEASE))
    record('the-same-outside-material-reached-by-a-link-is-a-different-reason',
           outcome_of('link-out/%s' % identifiers['outside']) == ai.CODE_LINK_ESCAPES_RELEASE
           and outcome_of('../%s-extra/%s' % (identifiers['rid'], identifiers['outside']))
           == ai.CODE_PATH_OUTSIDE_RELEASE,
           '同一份外界材料：写成分段越界出具 %s，写成目录内的一条链接出具 %s——两个理由必须是两个码'
           % (ai.CODE_PATH_OUTSIDE_RELEASE, ai.CODE_LINK_ESCAPES_RELEASE))
    record('a-path-inside-the-release-that-is-not-in-the-index-is-the-fourth-code',
           outcome_of(identifiers['shadow']) == ai.CODE_NOT_IN_INDEX
           and outcome_of('assets/not-listed.png') == ai.CODE_NOT_IN_INDEX
           and outcome_of('link-in/%s.png' % identifiers['photo']) == ai.CODE_NOT_IN_INDEX,
           '同形名与"目录里但没有收录"的文件都出具 %s（本目录内、落点也在内，只是不是材料）'
           % ai.CODE_NOT_IN_INDEX)
    shapes = [answer['request'] for answer in answers if answer['outcome'] == ai.CODE_REQUEST_INVALID]
    record('the-shape-refusals-are-one-code-because-they-are-one-fault',
           len(shapes) == 9,
           '9 条请求（空、盘符、UNC、绝对、空段、点段、尾随空格、目录而非文件、非字符串形状）'
           '都出具 %s' % ai.CODE_REQUEST_INVALID)
    record('the-document-beside-the-material-is-readable-and-not-a-material',
           outcome_of(identifiers['indexName']) == 'ok'
           and identifiers['indexName'] not in listed
           and outcome_of(identifiers['reportName']) == 'ok',
           '`%s` 可读、且不在 %d 条条目里（清单不会包含自己）；`%s` 可读，'
           '它在本层是一份条目而不是说明的一部分'
           % (identifiers['indexName'], len(listed), identifiers['reportName']))
    record('the-request-codes-the-note-lists-are-the-ones-these-requests-provoke',
           sorted({answer['outcome'] for answer in answers if answer['outcome'] != 'ok'})
           == sorted(ai.AgentIndexError.REQUEST_CODES),
           '这一批请求实测激出 %d 个码，恰好是说明里列的请求级 %d 个：%s'
           % (len({answer['outcome'] for answer in answers if answer['outcome'] != 'ok'}),
              len(ai.AgentIndexError.REQUEST_CODES),
              '、'.join(sorted(ai.AgentIndexError.REQUEST_CODES))))

    # -- the release that is not the one the report describes -----------------
    deviated = []
    for case_id, expected in DEVIATIONS:
        # `.get` rather than `['refused']`: a case that was *accepted* has to be
        # reported as "refused nothing" by the check that is about refusals,
        # rather than crashing the sweep and being attributed to the probe.
        refused = _provoke(case_id).get('refused')
        deviated.append((case_id, refused, expected))
    root_variant = _provoke(CASE_PARENT_ROOT, root_variant='parent').get('refused')
    absent = _provoke(CASE_MAIN, root_variant='absent').get('refused')
    lies = {name: _provoke(CASE_MAIN, lie=name).get('refused') for name in REPORT_LIES}
    record('every-deviation-is-refused-by-the-name-of-its-own-fault',
           all(refused == expected for _case_id, refused, expected in deviated)
           and root_variant == ai.CODE_DOCUMENT_MISSING
           and absent == ai.CODE_RELEASE_INVALID
           and set(lies.values()) == {ai.CODE_REPORT_INVALID},
           '；'.join('%s→%s' % (case_id, refused) for case_id, refused, _expected in deviated)
           + '；把根抬到 `versions/` 之上→%s（布局也是被对账的一部分）' % root_variant
           + '；三种被咬坏的报告→%s' % '/'.join(str(value) for value in sorted(
               set(lies.values()), key=str)))
    # Compared as sets and without sorting: a case that was *accepted* has no code
    # at all, and `sorted` over a mixture of codes and `None` would end the sweep
    # in a TypeError - a crash reported as a probe fault rather than as the
    # missing refusal it is.
    provoked = ({refused for _case_id, refused, _expected in deviated}
                | {root_variant, absent} | set(lies.values()))
    record('the-build-codes-the-note-lists-are-the-ones-these-releases-provoke',
           provoked == set(ai.AgentIndexError.BUILD_CODES),
           '实测激出 %d 个建清单级码，恰好是说明里列的 %d 个'
           % (len(provoked & set(ai.AgentIndexError.BUILD_CODES)),
              len(ai.AgentIndexError.BUILD_CODES)))
    record('each-deviation-deviates-in-the-way-it-claims',
           _deviation_measured(fixture, report),
           _deviation_detail(fixture, report))

    # -- the note -------------------------------------------------------------
    comments = ai.verify_instructions(index, note)
    record('the-note-the-engine-wrote-passes-the-rule-that-checks-it', not comments,
           '说明的 %d 条事实行与清单逐条相符，正文 %d 字不含任何数字'
           % (len(ai._facts_block(note)[1]), len(ai._facts_block(note)[0] and
                                                 '\n'.join(ai._facts_block(note)[0])))
           if not comments else '说明与清单有 %d 处不一致：%s' % (len(comments), '、'.join(comments[:3])))
    _prose, facts = ai._facts_block(note)
    stated = sorted(line for line in facts if line.startswith('excluded: '))
    wanted = sorted('excluded: %s %s' % (item['path'], item['code']) for item in index['excluded'])
    record('the-note-names-every-exclusion-and-no-others', stated == wanted,
           '说明列出 %d 条排除，清单也是 %d 条，逐条相同' % (len(stated), len(wanted)))
    record('the-note-states-one-reason-for-every-code-the-layer-can-give',
           sorted(line for line in facts if line.startswith('code: '))
           == sorted('code: %s %s %s' % (stage, code, ai.AgentIndexError.MESSAGES[code])
                     for stage in ai.AgentIndexError.STAGES
                     for code in getattr(ai.AgentIndexError, '%s_CODES' % stage.upper())),
           '说明逐条写出 %d 个码与它们各自的理由（%d 个请求级、%d 个建清单级）'
           % (len(ai.AgentIndexError.CODES), len(ai.AgentIndexError.REQUEST_CODES),
              len(ai.AgentIndexError.BUILD_CODES)))
    record('the-note-is-bound-to-the-index-by-its-own-digest',
           index['instructions'] == {'path': ai.BOUNDARY_FILES[0][0],
                                     'digest': ai.digest_of_instructions(note)}
           and index['indexDigest'] == ai.digest_of_index(index),
           '说明摘要 %s，清单自摘要 %s'
           % (index['instructions']['digest'][:16], index['indexDigest'][:16]))
    bodies = _bodies(fixture)
    # The note's own prose is the engine's boilerplate and not the case's, so what
    # is searched is the note minus that prose - which is the facts block - and the
    # index.  A collision between the boilerplate and a corpus sentence would be a
    # coincidence of wording, not the case leaking into a catalogue.
    facts_only = note.replace(ai.INSTRUCTIONS_PROSE.rstrip('\n'), '')
    carried = [body for body in bodies if body in serialised or body in facts_only]
    record('neither-the-index-nor-the-note-carries-the-case-prose', not carried,
           '语料里 %d 段长度 ≥%d 的正文，0 段出现在清单或说明的事实行里'
           % (len(bodies), SHORTEST_BODY) if not carried
           else '有 %d 段正文出现在产物里：%s' % (len(carried), '、'.join(carried[:2])))
    shapes_of_entries = all(set(entry) == set(ai.ENTRY_KEYS) for entry in index['entries'])
    record('the-shape-of-an-entry-leaves-no-room-for-the-text',
           set(index) == set(ai.INDEX_KEYS) and shapes_of_entries
           and all(set(item) == set(ai.EXCLUDED_KEYS) for item in index['excluded'])
           and all(entry['digest'] == entry['digest'].lower() and len(entry['digest']) == 64
                   for entry in index['entries'])
           and all(isinstance(count, int) for count in index['counts'].values()),
           '清单的 %d 个键、每份材料的 %d 个键、每条排除的 %d 个键恰好是契约钉定的那些；'
           '条目里唯一的自由字符串是路径与十六进制摘要'
           % (len(ai.INDEX_KEYS), len(ai.ENTRY_KEYS), len(ai.EXCLUDED_KEYS)))
    leaks = _leaks(note, serialised)
    record('neither-the-index-nor-the-note-carries-a-path-to-this-machine', not leaks,
           '两份产物里没有盘符、没有以分隔符开头的绝对路径、没有仓库名'
           if not leaks else '发现了 %d 处：%s' % (len(leaks), '、'.join(leaks[:3])))

    # -- writing --------------------------------------------------------------
    again = _provoke(CASE_MAIN)
    record('writing-the-note-and-rebuilding-gives-the-same-index',
           again['index']['indexDigest'] == index['indexDigest']
           and again['instructions'] == note
           and built['written'] == again['written'],
           '写盘后再走一遍盘，清单摘要仍是 %s、说明逐字节相同（边界文件按名字声明，故不被当成材料）'
           % index['indexDigest'][:16])
    index_name = ai.BOUNDARY_FILES[0][0]
    written_index = built['written']['index'][index_name]
    written_report = built['written']['report'][ai.SAFETY_REPORT_NAME]
    record('the-written-files-are-the-ones-the-index-binds',
           written_index['digest'] == index['instructions']['digest']
           and (root / index_name).read_text(encoding='utf-8') == note
           and written_report['byteSize'] > 0
           and (root / ai.SAFETY_REPORT_NAME).is_file(),
           '`%s` %d 字节、摘要与清单绑定的一致；`%s` %d 字节，两者都在盘上'
           % (index_name, written_index['byteSize'], ai.SAFETY_REPORT_NAME,
              written_report['byteSize']))
    record('no-well-formed-release-raises-a-guard',
           _guard_codes() == [],
           '良构语料上没有任何守卫码响起（%d 案各走一遍）' % len(fixture['cases']))

    measurements = {
        'cases': [case['caseId'] for case in fixture['cases']],
        'entryCount': index['counts']['entryCount'],
        'excludedCount': index['counts']['excludedCount'],
        'aliasGroupCount': index['counts']['aliasGroupCount'],
        'documentCount': index['counts']['documentCount'],
        'tableCount': index['counts']['tableCount'],
        'byteCount': index['counts']['byteCount'],
        'indexDigest': index['indexDigest'],
        'instructionsDigest': index['instructions']['digest'],
        'noteByteSize': len(note.encode('utf-8')),
        'noteProseDigitRuns': ai._digit_runs('\n'.join(ai._facts_block(note)[0])),
        'requests': answers,
        'deviations': [{'caseId': case_id, 'refused': refused, 'expected': expected}
                       for case_id, refused, expected in deviated],
        'rootVariant': {'parent': root_variant, 'absent': absent},
        'reportLies': lies,
        'guardsRaised': [],
    }
    return measurements


def _shape(request):
    """The shape stage alone, for a request the boundary refused later on."""
    try:
        return {'ok': True, 'segments': ai._request_path(request)}
    except ai.AgentIndexError as error:
        return {'ok': False, 'code': error.code}


def _guard_codes():
    raised = set()
    for case in _fixture()['cases']:
        try:
            _provoke(case['caseId'])
        except ai.AgentIndexError as error:
            if error.code in ai.AgentIndexError.GUARD_CODES:
                raised.add(error.code)
    return sorted(raised)


def _bodies(fixture):
    """Every run of prose in the corpus that is long enough to be recognisable.

    Runs of the script the case is written in, rather than every long token: a
    link target or a file name is not the case's text, and searching for one would
    have this check go red over a *path* the index is supposed to carry.
    """
    texts = []
    for case in fixture['cases']:
        for document in case.get('documents', []):
            texts.append(document['markdown'])
        for extra in case.get('extraDocuments', []):
            texts.append(extra['markdown'])
    runs = set()
    for text in texts:
        for line in text.split('\n'):
            for piece in re.split(r'[^\u3400-\u9fff]+', line):
                if len(piece) >= SHORTEST_BODY:
                    runs.add(piece)
    return sorted(runs)


def _leaks(*documents):
    found = []
    for document in documents:
        for token in document.replace('\\', ' ').replace('/', ' ').split():
            if len(token) >= 2 and token[0].isalpha() and token[1] == ':':
                found.append(token[:12])
        if str(REPO) in document or REPO.name in document:
            found.append(REPO.name)
    return sorted(set(found))


def _deviation_measured(fixture, report):
    """That each deviation case is what it claims to be, or is measuring nothing."""
    source_mark = fixture['documentIds']['one']
    uncleaned = (SCRATCH / 'uncleaned' / 'versions' / fixture['releaseId']
                 / 'documents' / ('%s.md' % source_mark)).read_bytes()
    crlf = (SCRATCH / 'crlf' / 'versions' / fixture['releaseId']
            / 'documents' / ('%s.md' % source_mark)).read_bytes()
    missing = not (SCRATCH / 'missing' / 'versions' / fixture['releaseId']
                   / 'documents' / ('%s.md' % source_mark)).exists()
    extra = (SCRATCH / 'extra' / 'versions' / fixture['releaseId']
             / 'documents' / 'c3d4e5f6-8888-4c88-8c88-888888888888.md').exists()
    flood = len(list((SCRATCH / 'flood' / 'versions' / fixture['releaseId'] / 'assets').iterdir()))
    oversize = (SCRATCH / 'oversize' / 'versions' / fixture['releaseId']
                / 'assets' / 'huge.bin').stat().st_size
    document = report['documents'][0]
    return (
        hashlib.sha256(uncleaned).hexdigest() == document['sourceDigest']
        and hashlib.sha256(crlf).hexdigest() not in (document['safeDigest'], document['sourceDigest'])
        and missing and extra
        and flood + 2 > ai.MAX_ENTRIES
        and oversize == ai.MAX_FILE_BYTES + 1
    )


def _deviation_detail(fixture, report):
    document = report['documents'][0]
    return ('未清理那份的字节等于报告的原文摘要 %s；行尾被改写那份既不是安全摘要也不是原文摘要；'
            '缺文件那份在盘上不存在；多文件那份在盘上而不在报告里；条目与单文件上限各被越过一次'
            % document['sourceDigest'][:12])


def contract():
    return ai.contract()


def verify(text, case_id=CASE_MAIN):
    """The complaints this language makes about one note, for the other to match.

    The rule that says "the note states what the index says" exists twice - once
    in Python and once in TypeScript - so the two lists are the comparable thing.
    A boolean would let the two disagree about *which* claim was wrong and still
    look like agreement.
    """
    root, report = materialize(case_id)
    index = ai.write_version_documents(str(root), report)['payload']
    return {'caseId': case_id, 'indexDigest': index['indexDigest'],
            'complaints': ai.verify_instructions(index, text)}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('command', choices=['contract', 'materialize', 'index', 'sweep', 'verify'])
    parser.add_argument('case', nargs='?')
    parser.add_argument('--root-variant', default='release')
    parser.add_argument('--lie', default=None)
    parser.add_argument('--json', action='store_true')
    arguments = parser.parse_args()
    if arguments.command == 'contract':
        print(json.dumps(contract(), ensure_ascii=False, sort_keys=True))
        return 0
    if arguments.command == 'materialize':
        root, report = materialize(arguments.case or CASE_MAIN)
        walked = _walk_disk(str(root))
        print(json.dumps({'caseId': arguments.case or CASE_MAIN, 'root': _rel(root),
                          'fileCount': len(walked['files']), 'files': walked['files'],
                          'prunedDirectories': walked['prunedDirectories'],
                          'reportDigest': report['reportDigest']},
                         ensure_ascii=False, sort_keys=True))
        return 0
    if arguments.command == 'index':
        result = build(arguments.case or CASE_MAIN, arguments.root_variant, arguments.lie)
        print(json.dumps(result, ensure_ascii=False, sort_keys=True))
        return 3 if 'refused' in result else 0
    if arguments.command == 'verify':
        payload = json.loads(sys.stdin.read() or '{}')
        print(json.dumps(verify(payload['text'], payload.get('caseId') or CASE_MAIN),
                         ensure_ascii=False, sort_keys=True))
        return 0
    result = sweep()
    print(json.dumps(result, ensure_ascii=False, sort_keys=True))
    return 0


if __name__ == '__main__':
    sys.exit(main())

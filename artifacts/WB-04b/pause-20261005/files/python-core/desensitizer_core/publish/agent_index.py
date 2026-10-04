"""The release's own index, and the boundary a reader is held to (`agent-index-v1`).

T07.1 decided what may cross the line.  This module says what is on the other
side of it and where the line is:

* **the index** is produced by *walking* the release directory.  A list copied
  from the plan that built the release would keep agreeing with the plan after
  the disk stopped agreeing with either of them, and "the reader sees what the
  plan said" is not the same statement as "the reader sees what is there";
* **the instructions** are produced from that index, so the boundary a reader is
  told about and the boundary that is enforced cannot drift apart.  Every number
  in them lives in a fact line and the prose carries no digits at all: a
  sentence cannot be verified, so this layer keeps its claims where they can be.
  `verify_instructions` is the rule that says so, and it is written twice - once
  here and once in the renderer's language - because a rule with one
  implementation is a habit.

Three statements this layer is built on, each of which was tempting to get wrong:

* **a link is not a crime; landing outside is.**  On Windows a directory
  junction is not reported by the usual "is this a link" test, and `os.walk`
  walks straight into it, so an escaping one is enumerated as if its files were
  the release's own.  This layer therefore never asks *what kind of thing* a
  path is.  It asks **where it lands** - and it asks by comparing path
  *components*, because `C:\\rel-evil` starts with `C:\\rel` as a string and is
  not inside it;
* **a name that reads the same is not the same name.**  Two spellings of one
  Unicode name coexist on NTFS and render identically, so a reader cannot tell
  the lines apart even though the filesystem can.  Both are excluded, because
  there is no way to say which of them is the real one;
* **the disk may hold the wrong text.**  A file whose digest is the report's
  *source* digest is the unredacted original shipped by mistake - the one
  failure this whole board exists to prevent - and it must be refused by name
  rather than published with a correct-looking index.

Nothing here decides whether a case may be published and nothing here builds a
release: it describes one that exists.  This is the first layer of the board
that touches the disk, and the disk it touches is the directory it has to keep
the reader inside.
"""
import hashlib
import json
import os
import unicodedata

from . import release_allowlist as ra
from . import safe_markdown as sm

INDEX_VERSION = 'agent-index-v1'

# One name per code, spelled once.  Every table below is built from these, and
# every raise site uses one of these names, so a code cannot exist in the
# vocabulary without being raisable and cannot be raised without being listed.
CODE_DIGEST_MISMATCH = 'SENSITIVE_AGENT_DIGEST_MISMATCH'
CODE_DIRECTORY_ALREADY_WALKED = 'SENSITIVE_AGENT_DIRECTORY_ALREADY_WALKED'
CODE_DOCUMENT_MISSING = 'SENSITIVE_AGENT_DOCUMENT_MISSING'
CODE_DOCUMENT_UNREPORTED = 'SENSITIVE_AGENT_DOCUMENT_UNREPORTED'
CODE_ENTRY_TOO_LARGE = 'SENSITIVE_AGENT_ENTRY_TOO_LARGE'
CODE_INSTRUCTION_DRIFT = 'SENSITIVE_AGENT_INSTRUCTION_DRIFT'
CODE_LINK_ESCAPES_RELEASE = 'SENSITIVE_AGENT_LINK_ESCAPES_RELEASE'
CODE_NAME_COLLISION = 'SENSITIVE_AGENT_NAME_COLLISION'
CODE_NOT_IN_INDEX = 'SENSITIVE_AGENT_NOT_IN_INDEX'
CODE_PATH_OUTSIDE_RELEASE = 'SENSITIVE_AGENT_PATH_OUTSIDE_RELEASE'
CODE_RELEASE_INVALID = 'SENSITIVE_AGENT_RELEASE_INVALID'
CODE_RELEASE_NOT_CLEANED = 'SENSITIVE_AGENT_RELEASE_NOT_CLEANED'
CODE_REPORT_INVALID = 'SENSITIVE_AGENT_REPORT_INVALID'
CODE_REQUEST_INVALID = 'SENSITIVE_AGENT_REQUEST_INVALID'
CODE_TOO_MANY_ENTRIES = 'SENSITIVE_AGENT_TOO_MANY_ENTRIES'
CODE_WALK_UNSTABLE = 'SENSITIVE_AGENT_WALK_UNSTABLE'


ENTRY_KIND_DOCUMENT = 'document'
ENTRY_KIND_TABLE = 'table'
ENTRY_KIND_ASSET = 'asset'
ENTRY_KINDS = (ENTRY_KIND_DOCUMENT, ENTRY_KIND_TABLE, ENTRY_KIND_ASSET)
DOCUMENTS_PREFIX = 'documents/'
DOCUMENT_SUFFIX = '.md'

# The one non-material document this layer writes, under the name the product
# specification gives it.  It is a *document* and not a data file: a reader is
# meant to read it, so its claims are prose and fact lines rather than JSON, and
# the machine-readable listing a program wants is the version's own
# `manifest.json` - written by T07.4 from the same tree, so the two cannot be
# two different accounts of it.
ROLE_INDEX = 'index'
BOUNDARY_ROLES = (ROLE_INDEX,)
BOUNDARY_FILES = (('案件材料索引.md', ROLE_INDEX),)
BOUNDARY_PATHS = frozenset(path for path, _role in BOUNDARY_FILES)

# The second document a version carries beside its material, and the reason it is
# named here rather than in the note: the note *describes* it, so the walk has to
# know it is not material.  Spelled once, and the T07.2 board checks that this
# name and the index name are the release layout's own pair rather than a second
# list that happens to agree today.
SAFETY_REPORT_NAME = 'safety-report.json'

# Which laid-out directory holds which kind, stated once.  Anything else - a file
# at the version root that is not the boundary document, which is how the
# version's own `safety-report.json` is described - is an asset.  The answer is
# total on purpose: an entry with no kind is an entry a reader cannot act on and
# a count that does not add up.
KIND_OF_PREFIX = ((DOCUMENTS_PREFIX, ENTRY_KIND_DOCUMENT),
                  ('tables/', ENTRY_KIND_TABLE),
                  ('assets/', ENTRY_KIND_ASSET))

EXCLUDED_LINK_ESCAPES = CODE_LINK_ESCAPES_RELEASE
EXCLUDED_ALREADY_WALKED = CODE_DIRECTORY_ALREADY_WALKED
EXCLUDED_NAME_COLLISION = CODE_NAME_COLLISION
EXCLUDED_CODES = (EXCLUDED_LINK_ESCAPES, EXCLUDED_ALREADY_WALKED, EXCLUDED_NAME_COLLISION)

ENTRY_KEYS = ('path', 'kind', 'byteSize', 'digest')
EXCLUDED_KEYS = ('path', 'code')
BOUNDARY_KEYS = ('path', 'role')
ALIAS_KEYS = ('digest', 'paths')
INSTRUCTIONS_KEYS = ('path', 'digest')
COUNT_KEYS = ('entryCount', 'documentCount', 'tableCount', 'assetCount', 'excludedCount',
              'byteCount', 'distinctDigestCount', 'aliasGroupCount', 'longestPathLength')
INDEX_KEYS = ('schemaVersion', 'indexVersion', 'releaseId', 'entries', 'excluded',
              'boundaryDocuments', 'aliasGroups', 'counts', 'sourceReportDigest',
              'instructions', 'indexDigest')

# The facts a reader may check.  `value` keys appear once as `<key>: <value>`;
# `list` keys appear once per item as `<key>: <name> <rest>`.  A key in neither
# table is not a fact, so the instructions cannot smuggle in a claim that
# `verify_instructions` would not be looking at.
FACT_VALUE_KEYS = ('releaseId', 'entryCount', 'documentCount', 'tableCount', 'assetCount',
                   'excludedCount', 'byteCount', 'distinctDigestCount', 'aliasGroupCount',
                   'longestPathLength', 'sourceReportDigest')
# `entry` is the readable index itself: one line per material, in the order the
# index lists them.  It is a fact rather than prose because every field of it can
# be recomputed from the disk, and a listing that a reader can check is the whole
# difference between an index and a table of contents somebody typed.
FACT_LIST_KEYS = ('entry', 'excluded', 'boundary', 'code')
FACT_KEYS = FACT_VALUE_KEYS + FACT_LIST_KEYS
FACTS_OPEN = '--- facts ---'
FACTS_CLOSE = '--- end facts ---'

MAX_ENTRIES = 512
MAX_FILE_BYTES = 1_048_576
DIGEST_LENGTH = 64

class AgentIndexError(Exception):
    """A refusal about the caller's input, or one of this layer's own guards.

    The two are told apart by name.  A refusal says what the caller asked for;
    a guard says this module contradicted itself and cannot be reached by asking
    it anything.  A reader must never mistake one for the other, and a guard
    reported as an ordinary refusal would send a reader looking at their own
    release for a fault that is in here.
    """
    GUARD_CODES = (CODE_WALK_UNSTABLE,
                   CODE_INSTRUCTION_DRIFT)
    REQUEST_CODES = (CODE_REQUEST_INVALID,
                     CODE_PATH_OUTSIDE_RELEASE,
                     CODE_LINK_ESCAPES_RELEASE,
                     CODE_NOT_IN_INDEX)
    BUILD_CODES = (CODE_RELEASE_INVALID,
                   CODE_REPORT_INVALID,
                   CODE_ENTRY_TOO_LARGE,
                   CODE_TOO_MANY_ENTRIES,
                   CODE_DOCUMENT_MISSING,
                   CODE_DOCUMENT_UNREPORTED,
                   CODE_RELEASE_NOT_CLEANED,
                   CODE_DIGEST_MISMATCH)
    # Every code this layer can give, guards included: the guards are part of the
    # printed vocabulary so that a reader can tell one from an ordinary refusal
    # and so that a guard cannot be deleted unnoticed.  `REFUSAL_CODES` is the
    # narrower list of the codes a *release* can be refused with, and `STAGES` is
    # not the guards either - the note lists one reason per refusal, because a
    # guard is never something a caller did.
    REFUSAL_CODES = REQUEST_CODES + BUILD_CODES
    CODES = REFUSAL_CODES + GUARD_CODES
    STAGES = ('request', 'build')
    MESSAGES = {
        CODE_REQUEST_INVALID: '请求不是一条本目录内的相对路径',
        CODE_PATH_OUTSIDE_RELEASE: '按分段解析后落在本目录之外',
        CODE_LINK_ESCAPES_RELEASE: '路径写在本目录里，落点在本目录外',
        CODE_NOT_IN_INDEX: '在本目录内，但不在材料清单里',
        CODE_RELEASE_INVALID: '根目录不存在或不是目录',
        CODE_REPORT_INVALID: '报告不是本层认识的那一份',
        CODE_ENTRY_TOO_LARGE: '单份文件超过字节上限',
        CODE_TOO_MANY_ENTRIES: '条目数超过上限',
        CODE_DOCUMENT_MISSING: '报告里有这份文书，盘上没有',
        CODE_DOCUMENT_UNREPORTED: '盘上有这份文书，报告里没有',
        # The reason this board exists, said as its own code: a release whose
        # document is byte-for-byte the text the reviewer worked on.
        CODE_RELEASE_NOT_CLEANED: '盘上这份文书的字节是原文，不是安全文本',
        CODE_DIGEST_MISMATCH: '盘上这份文书的字节既不是安全文本也不是原文',
        CODE_WALK_UNSTABLE: '走盘给出的条目落不进本层自己的清单',
        CODE_INSTRUCTION_DRIFT: '说明里的事实与清单自身算出的不一致',
    }

    def __init__(self, code, detail=''):
        super().__init__(detail or self.MESSAGES.get(code, code))
        self.code = code
        self.detail = detail

    def __str__(self):
        return '%s（%s）' % (self.MESSAGES.get(self.code, self.code), self.code) \
            if not self.detail else '%s：%s' % (self.code, self.detail)


# ---------------------------------------------------------------------------
# Where a path lands
# ---------------------------------------------------------------------------
def _case_fold(name):
    """Compare names the way this filesystem does.

    Windows compares them without case; a case-sensitive filesystem would be
    wrong to fold them, so the rule is stated once, here, and printed in the
    contract rather than left to whichever call site remembers.
    """
    return name.casefold() if os.name == 'nt' else name


def _parts(path):
    normalised = os.path.normpath(path).replace('\\', '/')
    return [part for part in normalised.split('/') if part not in ('', '.')]


def is_inside(root, candidate):
    """Whether `candidate` is `root` or lives under it, compared by component.

    A string prefix test would answer yes for `C:\\release-extra\\x.md` when the
    root is `C:\\release`, and the sibling directory that exposes this is a real
    one - it is what the junction in this board's fixture points at.
    """
    root_parts = [_case_fold(part) for part in _parts(root)]
    candidate_parts = [_case_fold(part) for part in _parts(candidate)]
    if len(candidate_parts) < len(root_parts):
        return False
    return candidate_parts[:len(root_parts)] == root_parts


def _relative(root, full):
    return os.path.relpath(full, root).replace('\\', '/')


def _fold_key(path):
    return '/'.join(_case_fold(part) for part in path.split('/'))


def _sort_key(path):
    """The order entries are written in: the bytes of the path, not the language.

    Python sorts strings by code point and JavaScript sorts them by UTF-16 code
    unit, so the two would disagree about any name above the BMP - and an order
    that two implementations read differently is not an order.  Stating it as
    UTF-8 bytes makes it one rule both can keep.
    """
    return path.encode('utf-8')


def _kind_of(path):
    """Which kind a release-relative path is, by the directory it sits in.

    One level inside a laid-out directory is a material of that directory's kind;
    everything else is an asset, which is where the version's own
    `safety-report.json` lands.  Read off the prefix rather than off the
    extension: the extension is already the layout's question, and asking it a
    second time is how the two answers begin to differ.
    """
    for prefix, kind in KIND_OF_PREFIX:
        if path.startswith(prefix) and path[len(prefix):] not in ('',) \
                and '/' not in path[len(prefix):]:
            return kind
    return ENTRY_KIND_ASSET


def _digest_bytes(data):
    return hashlib.sha256(data).hexdigest()


def _digest_text(text):
    return _digest_bytes(text.encode('utf-8'))


def _canonical(document):
    return json.dumps(document, ensure_ascii=False, sort_keys=True, separators=(',', ':'))


def digest_of_index(payload):
    """The index bound to itself, over its own canonical bytes."""
    return _digest_text(_canonical({key: value for key, value in payload.items()
                                    if key != 'indexDigest'}))


def digest_of_instructions(text):
    return _digest_text(text)


def report_digest(report):
    """The digest a T07.1 report carries, recomputed here.

    Written a second time rather than imported, and that is the point: every
    release this layer reconciles re-derives the digest the report states about
    itself, so a rule that ever drifted between the two implementations would
    refuse every report instead of quietly reconciling against a digest nobody
    rechecked.
    """
    return _digest_text(_canonical({key: value for key, value in report.items()
                                    if key != 'reportDigest'}))


# ---------------------------------------------------------------------------
# One request, four ways to be wrong
# ---------------------------------------------------------------------------
def _request_path(request):
    """The segments a request names, or a refusal.

    Both separators are accepted, because a filesystem request legitimately
    spells either - unlike a Markdown reference, which is a different layer's
    problem.  What is not accepted is having two spellings for one path:
    `a//b` and `a/b/` name the same file and would be two entries downstream.
    """
    if type(request) is not str:
        raise AgentIndexError(CODE_REQUEST_INVALID, '请求不是字符串')
    if request == '':
        raise AgentIndexError(CODE_REQUEST_INVALID, '请求为空')
    if '\x00' in request:
        raise AgentIndexError(CODE_REQUEST_INVALID, '请求含空字符')
    normalised = request.replace('\\', '/')
    if normalised.startswith('/'):
        raise AgentIndexError(CODE_REQUEST_INVALID, '请求以分隔符开头')
    if len(normalised) > 1 and normalised[1] == ':':
        raise AgentIndexError(CODE_REQUEST_INVALID, '请求带盘符')
    segments = []
    for segment in normalised.split('/'):
        if segment in ('', '.'):
            raise AgentIndexError(CODE_REQUEST_INVALID, '请求含空段')
        if segment == '..':
            if not segments:
                raise AgentIndexError(CODE_PATH_OUTSIDE_RELEASE,
                                      '`..` 越过了根目录')
            segments.pop()
            continue
        if segment != segment.strip() or segment in ('.', '..'):
            raise AgentIndexError(CODE_REQUEST_INVALID, '请求含可疑段')
        segments.append(segment)
    if not segments:
        raise AgentIndexError(CODE_REQUEST_INVALID, '请求不指向任何文件')
    return segments


def resolve_request(root, index, request):
    """The canonical path `request` names, or a refusal that says why.

    The stages are ordered, and the order is the point: the *shape* of the
    request, then the segments it spells, then **where it lands**, and only then
    whether it is a material.  Asking the last question first would answer "not
    in the index" for a request that was trying to leave the directory, and a
    reader told the wrong reason learns the wrong thing about the boundary.
    """
    segments = _request_path(request)
    inside_spelling = '/'.join(segments)
    real_root = os.path.realpath(root)
    landed = os.path.realpath(os.path.join(root, *segments))
    if not is_inside(real_root, landed):
        raise AgentIndexError(CODE_LINK_ESCAPES_RELEASE,
                              '`%s` 的落点不在本目录内' % inside_spelling)
    return _canonical_index_path(index, inside_spelling)


def _canonical_index_path(index, inside_spelling):
    allowed = {}
    for entry in index['entries']:
        allowed[_fold_key(entry['path'])] = entry['path']
    for document in index['boundaryDocuments']:
        allowed[_fold_key(document['path'])] = document['path']
    canonical = allowed.get(_fold_key(inside_spelling))
    if canonical is None:
        raise AgentIndexError(CODE_NOT_IN_INDEX,
                              '`%s` 不在 %d 条材料与 %d 份边界文件里'
                              % (inside_spelling, len(index['entries']),
                                 len(index['boundaryDocuments'])))
    # The answer is the spelling the index uses, not the one the request used: a
    # filesystem that ignores case has two spellings for one file, and handing
    # the caller's spelling back would let one file become two names downstream.
    return canonical


# ---------------------------------------------------------------------------
# Walking the release
# ---------------------------------------------------------------------------
def _check_entry_budget(entries, excluded):
    """Reserve the boundary note that publication adds after indexing.

    The walk skips that note because it describes the index, but the atomic
    candidate counts it as a file. Its slot is therefore part of this budget.
    """
    if len(entries) + len(excluded) + len(BOUNDARY_FILES) > MAX_ENTRIES:
        raise AgentIndexError(CODE_TOO_MANY_ENTRIES,
                              '条目、排除与边界合计已超过上限 %d' % MAX_ENTRIES)


def _walk(root):
    """Every file under `root`, split into materials, exclusions and boundary.

    `os.walk` is told not to follow links and follows junctions anyway, so the
    decision cannot be delegated to it: each directory is checked by where it
    lands *before* it is descended into, and a directory already walked is not
    walked again - which is also what stops a junction pointing at the root from
    being an infinite tree.
    """
    real_root = os.path.realpath(root)
    visited = {_fold_key(real_root)}
    entries, excluded = [], []
    for directory, children, files in os.walk(root):
        keep = []
        for name in sorted(children, key=_sort_key):
            full = os.path.join(directory, name)
            relative = _relative(root, full)
            landed = os.path.realpath(full)
            if not is_inside(real_root, landed):
                excluded.append({'path': relative, 'code': EXCLUDED_LINK_ESCAPES})
                continue
            if _fold_key(landed) in visited:
                excluded.append({'path': relative, 'code': EXCLUDED_ALREADY_WALKED})
                continue
            visited.add(_fold_key(landed))
            keep.append(name)
        children[:] = keep
        for name in sorted(files, key=_sort_key):
            full = os.path.join(directory, name)
            relative = _relative(root, full)
            if relative in BOUNDARY_PATHS:
                continue
            if not is_inside(real_root, os.path.realpath(full)):
                excluded.append({'path': relative, 'code': EXCLUDED_LINK_ESCAPES})
                continue
            size = os.path.getsize(full)
            if size > MAX_FILE_BYTES:
                raise AgentIndexError(CODE_ENTRY_TOO_LARGE,
                                      '`%s` 有 %d 字节，上限 %d'
                                      % (relative, size, MAX_FILE_BYTES))
            with open(full, 'rb') as handle:
                data = handle.read(MAX_FILE_BYTES + 1)
            if len(data) > MAX_FILE_BYTES:
                raise AgentIndexError(CODE_ENTRY_TOO_LARGE,
                                      '`%s` 读到的字节超过上限 %d' % (relative, MAX_FILE_BYTES))
            entries.append({'path': relative, 'kind': None, 'byteSize': len(data),
                            'digest': _digest_bytes(data)})
        # Checked as the walk goes rather than after it: reading a hundred
        # thousand files in order to then announce that there are too many would
        # be work nobody asked for, and the bound is about what this layer is
        # willing to index at all.
        _check_entry_budget(entries, excluded)
    return _finalize_entries(entries, excluded)


def _finalize_entries(entries, excluded):
    """Apply the same collision, kind and ordering rules to either source."""
    # Two names that a reader cannot tell apart.  Both are excluded rather than
    # one being picked: nothing here can say which spelling is the real one, and
    # an index line a reader cannot act on is worse than a line saying so.
    groups = {}
    for entry in entries:
        head, _, tail = entry['path'].rpartition('/')
        groups.setdefault((head, unicodedata.normalize('NFC', tail)), []).append(entry['path'])
    collided = set()
    for (_head, _tail), paths in groups.items():
        if len(paths) > 1:
            collided.update(paths)
    kept = []
    for entry in entries:
        if entry['path'] in collided:
            excluded.append({'path': entry['path'], 'code': EXCLUDED_NAME_COLLISION})
            continue
        entry['kind'] = _kind_of(entry['path'])
        kept.append(entry)
    kept.sort(key=lambda entry: _sort_key(entry['path']))
    excluded.sort(key=lambda item: (_sort_key(item['path']), item['code']))
    return kept, excluded


def _counts(entries, excluded):
    digests = {}
    for entry in entries:
        digests.setdefault(entry['digest'], []).append(entry['path'])
    aliases = [{'digest': digest, 'paths': sorted(paths, key=_sort_key)}
               for digest, paths in sorted(digests.items()) if len(paths) > 1]
    counts = {
        'entryCount': len(entries),
        'excludedCount': len(excluded),
        'byteCount': sum(entry['byteSize'] for entry in entries),
        'distinctDigestCount': len(digests),
        'aliasGroupCount': len(aliases),
        'longestPathLength': max([len(entry['path']) for entry in entries] or [0]),
    }
    counts.update(('%sCount' % kind,
                   sum(1 for entry in entries if entry['kind'] == kind))
                  for kind in ENTRY_KINDS)
    return {key: counts[key] for key in COUNT_KEYS}, aliases


def _check_report(report):
    if type(report) is not dict or set(report) != set(sm.REPORT_KEYS):
        raise AgentIndexError(CODE_REPORT_INVALID, '报告的键与本层认识的不符')
    if type(report['releaseId']) is not str:
        raise AgentIndexError(CODE_REPORT_INVALID, '报告没有版本号')
    if type(report['documents']) is not list:
        raise AgentIndexError(CODE_REPORT_INVALID, '报告没有文书表')
    if type(report['reportDigest']) is not str or len(report['reportDigest']) != DIGEST_LENGTH:
        raise AgentIndexError(CODE_REPORT_INVALID, '报告没有自己的摘要')
    if report['reportDigest'] != report_digest(report):
        # The report is the half of this board's evidence that arrives from
        # outside; one that does not describe itself cannot be reconciled with.
        raise AgentIndexError(CODE_REPORT_INVALID, '报告与它自己的摘要不符')
    for document in report['documents']:
        if type(document) is not dict or set(document) != set(sm.DOCUMENT_KEYS):
            raise AgentIndexError(CODE_REPORT_INVALID, '报告里的文书形状不符')
        for key in ('path', 'sourceDigest', 'safeDigest'):
            if type(document[key]) is not str:
                raise AgentIndexError(CODE_REPORT_INVALID, '报告里的文书缺字段')


def _reconcile(entries, report):
    """The walked materials against the report, or a refusal that says which way.

    Five statements, kept apart on purpose.  "The report is about another
    version" is one; "a document it describes is not here" is another; "here is
    a document it does not describe" a third; and then the two that decide
    whether the bytes on the disk are the reviewed ones or the words the
    reviewer worked on.  A single "it did not reconcile" would leave the worst
    of the five indistinguishable from a typo in a file name.
    """
    release_id = report['releaseId']
    prefix = 'versions/%s/' % release_id
    expected = {}
    for document in report['documents']:
        path = document['path']
        if not path.startswith(prefix):
            raise AgentIndexError(CODE_REPORT_INVALID,
                                  '报告里 `%s` 不属于本版本' % path)
        relative = path[len(prefix):]
        if not relative.startswith(DOCUMENTS_PREFIX) or relative in expected:
            raise AgentIndexError(CODE_REPORT_INVALID,
                                  '报告里 `%s` 不是本版本的文书' % path)
        expected[relative] = document
    on_disk = {entry['path']: entry for entry in entries
               if entry['kind'] == ENTRY_KIND_DOCUMENT}
    missing = sorted(set(expected) - set(on_disk), key=_sort_key)
    if missing:
        raise AgentIndexError(CODE_DOCUMENT_MISSING,
                              '报告里的 %d 份文书不在盘上：%s'
                              % (len(missing), '、'.join(missing[:3])))
    unreported = sorted(set(on_disk) - set(expected), key=_sort_key)
    if unreported:
        raise AgentIndexError(CODE_DOCUMENT_UNREPORTED,
                              '盘上这 %d 份文书不在报告里：%s'
                              % (len(unreported), '、'.join(unreported[:3])))
    for relative in sorted(expected, key=_sort_key):
        document = expected[relative]
        found = on_disk[relative]['digest']
        if found == document['safeDigest']:
            continue
        if found == document['sourceDigest']:
            raise AgentIndexError(CODE_RELEASE_NOT_CLEANED,
                                  '`%s` 的字节是原文（与报告的原文摘要相同）' % relative)
        raise AgentIndexError(CODE_DIGEST_MISMATCH,
                              '`%s` 的字节既不是安全摘要也不是原文摘要' % relative)


def build_index(root, report):
    """The index of one release, and the note that goes with it.

    The report the release was built from is required rather than optional.  An
    index of a directory nobody reconciled is a list of files that *look* like a
    release, and "it looks like one" is the failure this board is about.
    """
    if type(root) is not str or root == '':
        raise AgentIndexError(CODE_RELEASE_INVALID, '根目录不是一条路径')
    if not os.path.isdir(root):
        raise AgentIndexError(CODE_RELEASE_INVALID, '`%s` 不是目录' % root)
    _check_report(report)
    entries, excluded = _walk(root)
    return _index_from_entries(entries, excluded, report, root)


def plan_index(files, report):
    """Read-only prospective index over a verified safe source file list.

    ``files`` contains ordinary source material metadata, not the report. The
    exact report bytes this module would write are included before indexing.
    This plan is not publication authorization: disk ``build_index`` must walk
    the constructed candidate again and match its digest before publication.
    """
    _check_report(report)
    try:
        source_plan = ra.plan_entries(files)
    except ra.ReleaseAllowlistError as error:
        code = (CODE_ENTRY_TOO_LARGE if error.code == ra.CODE_ENTRY_TOO_LARGE else
                CODE_TOO_MANY_ENTRIES if error.code == ra.CODE_TOO_MANY_ENTRIES else
                CODE_RELEASE_INVALID)
        raise AgentIndexError(code) from error
    if source_plan['refused']:
        raise AgentIndexError(CODE_RELEASE_INVALID, '安全来源含允许列表排除项')
    report_bytes = _encode_document(report)
    if len(report_bytes) > MAX_FILE_BYTES:
        raise AgentIndexError(CODE_ENTRY_TOO_LARGE)
    entries = [{'path': item['path'], 'kind': None, 'byteSize': item['byteSize'],
                'digest': item['digest']} for item in source_plan['copies']]
    entries.append({'path': SAFETY_REPORT_NAME, 'kind': None,
                    'byteSize': len(report_bytes), 'digest': _digest_bytes(report_bytes)})
    _check_entry_budget(entries, [])
    entries, excluded = _finalize_entries(entries, [])
    return _index_from_entries(entries, excluded, report, None)


def _index_from_entries(entries, excluded, report, root):
    """One reconciliation and digest path for disk and read-only planning."""
    _reconcile(entries, report)
    counts, aliases = _counts(entries, excluded)
    payload = {
        'schemaVersion': 1,
        'indexVersion': INDEX_VERSION,
        'releaseId': report['releaseId'],
        'entries': entries,
        'excluded': excluded,
        'boundaryDocuments': [{'path': path, 'role': role} for path, role in BOUNDARY_FILES],
        'aliasGroups': aliases,
        'counts': counts,
        'sourceReportDigest': report['reportDigest'],
    }
    # The walker and the resolver are two answers to "may this be read", and this
    # is where they are made to be one answer.  A guard rather than a refusal: no
    # release can provoke it, because it says the two halves of this module
    # disagree - which is why it is proved with a mutation instead of an input.
    for entry in entries:
        try:
            resolved = (resolve_request(root, payload, entry['path']) if root is not None
                        else _canonical_index_path(payload, '/'.join(_request_path(entry['path']))))
        except AgentIndexError as error:
            raise AgentIndexError(CODE_WALK_UNSTABLE,
                                  '`%s` 被自己的解析器拒绝为 %s' % (entry['path'], error.code))
        if resolved != entry['path']:
            raise AgentIndexError(CODE_WALK_UNSTABLE,
                                  '`%s` 解析成了 `%s`' % (entry['path'], resolved))
    instructions = render_instructions(payload)
    payload['instructions'] = {'path': BOUNDARY_FILES[0][0],
                               'digest': digest_of_instructions(instructions)}
    payload['indexDigest'] = digest_of_index(payload)
    return payload, instructions


def _encode_document(document):
    """The one way this project writes a JSON document: sorted keys, indent two,
    LF, and a single trailing newline.

    Stated here because the digest a reader checks is over these bytes rather than
    over the document: a second spelling of the same value would hash to a second
    digest, and nothing downstream could say which of the two was the release.
    """
    return (json.dumps(document, ensure_ascii=False, indent=2, sort_keys=True)
            + '\n').encode('utf-8')


def write_report(root, report):
    """Write the version's safety report, and say where - its size and digest.

    The first of the two documents a version carries beside its material: the
    report says what was taken out, the index says what is left.  It is written
    *before* the index is built, because the index describes the directory the
    report is already in - a report added afterwards would be a file the index
    does not list and therefore a name a reader cannot ask for.

    Either document without the other is a redaction nobody can check, and the
    pair cannot be published half-written: the release layer refuses to prepare a
    candidate that is missing one of them.
    """
    if type(root) is not str or not os.path.isdir(root):
        raise AgentIndexError(CODE_RELEASE_INVALID, '`%s` 不是目录' % root)
    if type(report) is not dict or report_digest(report) != report.get('reportDigest'):
        raise AgentIndexError(CODE_REPORT_INVALID, '报告与它自己的摘要不符')
    data = _encode_document(report)
    with open(os.path.join(root, SAFETY_REPORT_NAME), 'wb') as handle:
        handle.write(data)
    return {SAFETY_REPORT_NAME: {'byteSize': len(data), 'digest': _digest_bytes(data)}}


def write_release(root, index, instructions):
    """Write the version's index, and say where - its size and digest.

    The second of the pair `write_report` begins, and the only file this layer
    writes.  LF and no byte-order mark, because the digest the index carries is
    over this text and a rewritten newline is a different file.

    The index *payload* is deliberately not written.  A reader checking the note
    recomputes those facts from the disk rather than being handed a second copy to
    trust, and the machine-readable listing a program wants is the version's
    `manifest.json`, which T07.4 writes from its own walk of this directory.
    """
    if type(root) is not str or not os.path.isdir(root):
        raise AgentIndexError(CODE_RELEASE_INVALID, '`%s` 不是目录' % root)
    name = BOUNDARY_FILES[0][0]
    data = instructions.encode('utf-8')
    digest = _digest_bytes(data)
    if digest != index['instructions']['digest']:
        # The note and the index it was rendered from are one document in two
        # places.  A guard rather than a refusal: no release produces it, and the
        # failure it describes - a reader handed a note about a directory other
        # than the one they are standing in - is what the facts block exists to
        # make impossible.
        raise AgentIndexError(CODE_INSTRUCTION_DRIFT, '要写的说明与索引记的不是同一份')
    with open(os.path.join(root, name), 'wb') as handle:
        handle.write(data)
    return {name: {'byteSize': len(data), 'digest': digest}}


def write_version_documents(root, report):
    """Write both documents a version carries beside its material, in order.

    The order is the whole point and it is the reason this exists as one call: the
    report is written *first*, because the index describes the directory the report
    is already standing in.  A caller that wrote the index and then the report
    would produce a version whose own index does not list one of its files - a name
    a reader cannot ask for - and nothing downstream would say so.

    Returns `{'report': ..., 'index': ..., 'payload': ..., 'instructions': ...}`:
    the two write results keyed by their own names, and the index payload and note
    for a caller that wants to bind or inspect them.
    """
    written_report = write_report(root, report)
    payload, instructions = build_index(root, report)
    written_index = write_release(root, payload, instructions)
    return {'report': written_report, 'index': written_index,
            'payload': payload, 'instructions': instructions}


# ---------------------------------------------------------------------------
# The instructions, and the rule that they say what the index says
# ---------------------------------------------------------------------------
def _fact_lines(index):
    """Every claim the note makes, in the order a reader meets it."""
    counts = index['counts']
    lines = ['releaseId: %s' % index['releaseId']]
    lines.extend('%s: %s' % (key, counts[key]) for key in COUNT_KEYS)
    lines.append('sourceReportDigest: %s' % index['sourceReportDigest'])
    # The index proper.  One line per entry, in the order the index lists them -
    # which is the order of the bytes of their paths, so the listing is a
    # document a reader can diff rather than a set that happens to be printed.
    lines.extend('entry: %s %s %s %s' % (entry['path'], entry['kind'], entry['byteSize'],
                                         entry['digest'])
                 for entry in index['entries'])
    lines.extend('excluded: %s %s' % (item['path'], item['code']) for item in index['excluded'])
    lines.extend('boundary: %s %s' % (document['path'], document['role'])
                 for document in index['boundaryDocuments'])
    for stage in AgentIndexError.STAGES:
        lines.extend('code: %s %s %s' % (stage, code, AgentIndexError.MESSAGES[code])
                     for code in getattr(AgentIndexError, '%s_CODES' % stage.upper()))
    return lines


INSTRUCTIONS_PROSE = """# 案件材料索引

这是一份已复核材料的只读副本。你可以在这里阅读、检索和引用；你读不到这里没有的东西。

## 这份目录里有什么

材料按类别分放在三个目录里，各自只装一类东西：

- `documents/` 里的文书是主体，也是唯一可以当作材料引用的一类；
- `tables/` 里的数据表与文书同源，供你读取结构化内容；
- `assets/` 里的图片是文书引用到的附件。

另外两份文档不是材料，而是关于这批材料的说明：本文件，以及 `safety-report.json`。前者说明
哪些材料可读、边界在哪里；后者说明为了让它们可读，原文里被去掉的是什么。

## 边界

路径一律相对于本目录：不以斜杠或盘符开头，不接受空段，也不接受解析之后落到本目录外的结果。
`..` 是允许的——只要解析之后仍在本目录之内。**链接不是罪，落点在外面才是罪**：本目录里可能有
通往别处的入口，它不会出现在下面的事实行里，也不可读。

清单只列文件，不列目录；目录由条目路径自己说出来。同名而写法不同的两份文件（在屏幕上一样、
在文件系统里不一样）**两份都不收录**，因为本层说不出哪一份才是正本。

## 怎么用下面的事实行

两份标记之间是这份索引里唯一可核对的部分，也是材料清单本身：每个条目一行，记的是它的
相对路径、类别、字节数和一个覆盖它字节的摘要。正文不含任何数字，凡数字都在那里——正文里的
每一句话都可以不成立，事实行里的每一条都可以被重算，所以本层把话说在那儿。

摘要按盘上的字节原样计算。文书的字节必须与脱敏报告给出的安全文本逐字节相同，否则本层拒绝
生成这份索引——这也是它值得你相信的原因。
"""


def render_instructions(index):
    """The note a reader gets, with every claim it makes in a checkable line."""
    facts = '\n'.join(_fact_lines(index))
    text = '%s\n%s\n%s\n%s\n' % (INSTRUCTIONS_PROSE.rstrip('\n'), FACTS_OPEN, facts, FACTS_CLOSE)
    complaints = verify_instructions(index, text)
    if complaints:
        # This text was produced from this index a moment ago.  A complaint here
        # means the renderer and the verifier disagree about what the index says,
        # and handing a reader a note whose facts are wrong is exactly the kind of
        # silent wrongness the facts block was built to prevent.
        raise AgentIndexError(CODE_INSTRUCTION_DRIFT,
                              '说明与清单有 %d 处不一致：%s'
                              % (len(complaints), '、'.join(complaints[:4])))
    return text


def _facts_block(text):
    lines = text.split('\n')
    try:
        start = lines.index(FACTS_OPEN)
        end = lines.index(FACTS_CLOSE)
    except ValueError:
        return None, None
    if end < start:
        return None, None
    return lines[:start] + lines[end + 1:], lines[start + 1:end]


def verify_instructions(index, text):
    """Every way the note can disagree with the index, as named complaints.

    Complaints rather than a boolean, because "it did not match" is not a
    measurement: a reader - or the acceptance - has to be able to say *which*
    claim was wrong before it can be fixed, and the two languages have to make
    the same list so the rule can be compared rather than believed.
    """
    if type(text) is not str:
        return ['text:not-a-string']
    prose, facts = _facts_block(text)
    if facts is None:
        return ['marker:missing']
    complaints = []
    # The lines the note must carry are stated *here* rather than asked of the
    # renderer, and that is the whole reason this rule can catch anything: a
    # single source for both halves would agree with itself on the day it was
    # wrong, and the note a reader was handed would disagree with the index in
    # the same way its own verifier did.
    counts = index['counts']
    wanted = {'releaseId: %s' % index['releaseId']}
    wanted.update('%s: %s' % (key, counts[key]) for key in COUNT_KEYS)
    wanted.add('sourceReportDigest: %s' % index['sourceReportDigest'])
    wanted.update('entry: %s %s %s %s' % (entry['path'], entry['kind'], entry['byteSize'],
                                          entry['digest'])
                  for entry in index['entries'])
    wanted.update('excluded: %s %s' % (item['path'], item['code']) for item in index['excluded'])
    wanted.update('boundary: %s %s' % (document['path'], document['role'])
                  for document in index['boundaryDocuments'])
    for stage in AgentIndexError.STAGES:
        wanted.update('code: %s %s %s' % (stage, code, AgentIndexError.MESSAGES[code])
                      for code in getattr(AgentIndexError, '%s_CODES' % stage.upper()))
    seen, wrong_keys = set(), set()
    for line in facts:
        if line == '':
            continue
        key = line.split(':', 1)[0]
        if key not in FACT_KEYS:
            complaints.append('facts:unknown-key:%s' % key)
            continue
        if line in seen:
            complaints.append('facts:repeated:%s' % line)
            continue
        seen.add(line)
        if line in wanted:
            continue
        # A wrong claim is named by its key and nothing else.  Naming it also
        # among the missing would report one fault twice, and putting the wrong
        # value into the complaint would make the complaint depend on the text
        # it is complaining about.  Value keys have exactly one line, so for
        # those the wrong line *is* the missing fact and only one is reported.
        wrong_keys.add(key)
        complaints.append('facts:wrong:%s' % key)
    for line in sorted(wanted - seen, key=_sort_key):
        if line.split(':', 1)[0] in wrong_keys and line.split(':', 1)[0] in FACT_VALUE_KEYS:
            continue
        complaints.append('facts:missing:%s' % line)
    for run in _digit_runs('\n'.join(prose)):
        complaints.append('prose:digit:%s' % run)
    return sorted(set(complaints), key=_sort_key)


def _digit_runs(text):
    """Every run of digits outside the facts block.

    Any decimal digit, not only the ASCII ones: the point of the rule is that a
    number in a sentence is a number nobody recomputed, and a full-width `１`
    is just as unverifiable as a `1`.
    """
    runs, current = [], ''
    for character in text:
        if character.isdigit():
            current += character
        elif current:
            runs.append(current)
            current = ''
    if current:
        runs.append(current)
    return runs


def contract():
    """The vocabulary of this layer, for the cross-language pin."""
    return {
        'schemaVersion': 1,
        'indexVersion': INDEX_VERSION,
        'entryKinds': list(ENTRY_KINDS),
        'excludedCodes': list(EXCLUDED_CODES),
        'boundaryFiles': [{'path': path, 'role': role} for path, role in BOUNDARY_FILES],
        'boundaryRoles': list(BOUNDARY_ROLES),
        'entryKeys': list(ENTRY_KEYS),
        'excludedKeys': list(EXCLUDED_KEYS),
        'boundaryKeys': list(BOUNDARY_KEYS),
        'aliasKeys': list(ALIAS_KEYS),
        'instructionsKeys': list(INSTRUCTIONS_KEYS),
        'countKeys': list(COUNT_KEYS),
        'indexKeys': list(INDEX_KEYS),
        'factValueKeys': list(FACT_VALUE_KEYS),
        'factListKeys': list(FACT_LIST_KEYS),
        'factsOpen': FACTS_OPEN,
        'factsClose': FACTS_CLOSE,
        'requestCodes': list(AgentIndexError.REQUEST_CODES),
        'buildCodes': list(AgentIndexError.BUILD_CODES),
        'guardCodes': list(AgentIndexError.GUARD_CODES),
        'codes': list(AgentIndexError.CODES),
        'messages': {code: AgentIndexError.MESSAGES[code] for code in AgentIndexError.CODES},
        'documentsPrefix': DOCUMENTS_PREFIX,
        'documentSuffix': DOCUMENT_SUFFIX,
        # Two rules a language could get wrong quietly, so they are printed
        # rather than left in whichever library happened to be used.
        'pathOrder': 'utf8-bytes',
        'pathCase': 'insensitive' if os.name == 'nt' else 'sensitive',
        'digestRule': 'sha256-over-bytes-as-they-are-on-disk',
        'maxEntries': MAX_ENTRIES,
        'maxFileBytes': MAX_FILE_BYTES,
    }

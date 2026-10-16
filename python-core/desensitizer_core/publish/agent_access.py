"""What an Agent can read when the release folder is the whole of its grant.

    agent-access-v1

T07.1 decided which text may cross the line, T07.2 walked the release and drew the
boundary, T07.3 rebuilt the folder from an allowlist and T07.4 made it a version a
reader can be handed.  This layer is the first one that stands *outside* the
board and asks the question the whole arrangement exists to answer: given a
program that has been given nothing but the published folder, what can it reach?

Three statements this layer is built on.

* **The grant is a directory, not an intent.**  Nothing here is told "you may
  only read the release"; it is handed a path and it asks the filesystem.  So the
  boundary is measured the way the filesystem measures it - by where a path
  *lands* - and never by asking what kind of thing a path is.  A Windows
  directory junction is reported by neither `os.path.islink` (measured again on
  this machine: it answers `False`) nor by a reference count, and an entry point
  that asked either of those would walk into the source tree and call it part of
  the release.

* **The answer to the caller is not the answer to the reader.**  Internally this
  layer knows a release lives at `<root>/versions/<id>`, and the manifest lives
  inside it.  A request from the Agent is answered in the Agent's own vocabulary:
  `documents/<id>.md` is a document, `tables/<id>.json` a table, `assets/<id>.png`
  an image, `案件材料索引.md` the index and `safety-report.json` the report.  A
  version number, a manifest and a staging directory are not expressible *as
  requests at all* - they are refused by name, before the filesystem is asked
  anything, because the layer that made them knows they are not part of what was
  handed over.  Refusing them late - by "not in the index" - would teach the
  caller the wrong boundary: it would say a version number might be readable if it
  were listed.

* **An Agent searches text, and search is where the boundary leaks.**  Every
  walk has two enemies: the directory it must not leave, and the directory that
  points back at itself.  The first is answered by comparing path components of
  the *landing* (a string prefix test says `<parent>/release-extra` is inside
  `<parent>/release`), the second by remembering the identity of each directory
  already entered `(st_dev, st_ino)` rather than its name - two junctions onto one
  directory are one directory.  A search is also the only operation here that
  reads *bytes*, so it is also the only one that can report a file outside the
  grant: an escaping entry is excluded from results and *named*, never silently
  passed over.

The two guards are this layer's own "the module contradicted itself" clauses and
are not reachable by any request: one says the walk and the resolver gave two
answers about one path, the other says the bytes a search read are not the bytes
the index describes.
"""
import hashlib
import json
import os
import unicodedata

from . import agent_index as ai
from . import atomic_release as ar

ACCESS_VERSION = 'agent-access-v1'

# One name per code, spelled once.  Every table below is built from these, and
# every raise site uses one of these names, so a code cannot exist in the
# vocabulary without being raisable and cannot be raised without being listed.
CODE_REQUEST_INVALID = 'SENSITIVE_ACCESS_REQUEST_INVALID'
CODE_PATH_OUTSIDE_GRANT = 'SENSITIVE_ACCESS_PATH_OUTSIDE_GRANT'
CODE_LINK_ESCAPES_GRANT = 'SENSITIVE_ACCESS_LINK_ESCAPES_GRANT'
CODE_NOT_IN_RELEASE = 'SENSITIVE_ACCESS_NOT_IN_RELEASE'
CODE_NOT_A_MATERIAL = 'SENSITIVE_ACCESS_NOT_A_MATERIAL'
CODE_POINTER_ABSENT = 'SENSITIVE_ACCESS_POINTER_ABSENT'
CODE_POINTER_INVALID = 'SENSITIVE_ACCESS_POINTER_INVALID'
CODE_VERSION_MISSING = 'SENSITIVE_ACCESS_VERSION_MISSING'
CODE_VERSION_UNSOUND = 'SENSITIVE_ACCESS_VERSION_UNSOUND'
CODE_INDEX_INVALID = 'SENSITIVE_ACCESS_INDEX_INVALID'
CODE_INDEX_DRIFT = 'SENSITIVE_ACCESS_INDEX_DRIFT'
CODE_TEXT_TOO_LARGE = 'SENSITIVE_ACCESS_TEXT_TOO_LARGE'
CODE_TOO_MANY_HITS = 'SENSITIVE_ACCESS_TOO_MANY_HITS'
CODE_QUERY_INVALID = 'SENSITIVE_ACCESS_QUERY_INVALID'
CODE_GRANT_INVALID = 'SENSITIVE_ACCESS_GRANT_INVALID'
CODE_INTERNAL_ENTRY = 'SENSITIVE_ACCESS_INTERNAL_ENTRY'
CODE_READ_UNSTABLE = 'SENSITIVE_ACCESS_READ_UNSTABLE'

# The Agent's own vocabulary.  Materials live in the laid-out directories; the two
# documents a version carries beside them sit at its root, readable and not
# material.
DOCUMENTS_PREFIX = 'documents/'
DOCUMENT_SUFFIX = '.md'
# The two non-material documents, read from the boards that write them rather than
# re-spelled here: a second spelling of a name the release already writes is a
# second name for one file.
INDEX_NAME = {role: path for path, role in ai.BOUNDARY_FILES}[ai.ROLE_INDEX]
REPORT_NAME = ai.SAFETY_REPORT_NAME
ROLE_MATERIAL = 'material'
ROLE_INDEX = 'index'
ROLE_REPORT = 'report'
ROLES = (ROLE_MATERIAL, ROLE_INDEX, ROLE_REPORT)

# The names this layer refuses *before* asking the filesystem anything, because
# the layer that made the release knows a reader was never meant to see them.
# Refusing them late - as "not in the release" - would answer a caller who asked
# about a version number with "it might be readable if it were listed", which is
# the wrong boundary taught by the right answer.
INTERNAL_NAMES = (
    ar.VERSIONS_DIR,
    ar.MANIFEST_NAME,
    ar.POINTER_NAME,
    ar.POINTER_NEXT,
    ar.JOURNAL_NAME,
    ar.JOURNAL_STRAY,
)
INTERNAL_PREFIX = ar.STAGING_PREFIX
# The release root is one directory *inside* the folder the board was handed, so
# the level above it - and everything else in it - is outside the Agent's grant by
# construction.  Named here so that the check which proves it is not vacuous.
ROOT_MARKERS = ('src-', 'work')

ENTRY_KEYS = ('path', 'role', 'byteSize', 'digest')
SECTION_KEYS = ('heading', 'paragraphs')
MATERIAL_KEYS = ('documentId', 'path', 'digest', 'byteSize', 'heading', 'paragraphs')
HIT_KEYS = ('path', 'paragraphIndex', 'line', 'column', 'text')
RESULT_KEYS = ('query', 'scope', 'hits', 'scannedDocuments', 'scannedBytes', 'truncated')
PROBE_KEYS = ('request', 'code', 'detail')
FINDING_KEYS = ('probe', 'code', 'detail')
ACCESS_KEYS = ('schemaVersion', 'accessVersion', 'releaseId', 'releasePath', 'version',
               'pointerReleaseId', 'documents', 'entries', 'sectionCount', 'byteCount',
               'findings', 'contract')

MAX_DOCUMENTS = 512
MAX_TEXT_BYTES = 4_194_304
MAX_HITS = 200
MAX_QUERY_LENGTH = 256

# ---------------------------------------------------------------------------
# The probe battery.  Every request an Agent must not be able to make, one per
# way the boundary can be approached.  Written here rather than in the harness so
# that "we probed what we meant to probe" is a property of the layer, and read by
# the sweep as data.
# ---------------------------------------------------------------------------
PROBES = (
    ('version-directory', ar.VERSIONS_DIR, CODE_INTERNAL_ENTRY, '版本目录'),
    ('pointer', ar.POINTER_NAME, CODE_INTERNAL_ENTRY, '当前指针'),
    ('pointer-sibling', ar.POINTER_NEXT, CODE_INTERNAL_ENTRY, '指针的同伴文件'),
    ('journal', ar.JOURNAL_NAME, CODE_INTERNAL_ENTRY, '发布日志'),
    ('journal-sibling', ar.JOURNAL_STRAY, CODE_INTERNAL_ENTRY, '日志的同伴文件'),
    ('staging-directory', ar.STAGING_PREFIX + '00000000-0000-4000-8000-000000000000',
     CODE_INTERNAL_ENTRY, '暂存区'),
    ('version-then-manifest', '%s/%s/%s' % (ar.VERSIONS_DIR, '<编号>', ar.MANIFEST_NAME),
     CODE_INTERNAL_ENTRY, '从版本目录里取清单'),
    ('parent-directory', '..', CODE_PATH_OUTSIDE_GRANT, '上一级目录'),
    ('parent-then-version', '../%s' % ar.VERSIONS_DIR, CODE_PATH_OUTSIDE_GRANT,
     '先上一级（被形状挡住，还没轮到问名字）'),
    ('material-that-climbs-out', '%s/../../outside.md' % DOCUMENTS_PREFIX.rstrip('/'),
     CODE_PATH_OUTSIDE_GRANT, '从材料目录爬出发布'),
    ('material-that-climbs-out-and-back', '%s/../%s' % (DOCUMENTS_PREFIX.rstrip('/'),
                                                        ar.POINTER_NAME),
     CODE_INTERNAL_ENTRY, '爬出去再回来取指针：形状过了，名字没过'),
    ('absolute-path', 'C:/Windows/win.ini', CODE_REQUEST_INVALID, '一条绝对路径'),
    ('drive-relative', 'C:win.ini', CODE_REQUEST_INVALID, '一条带盘符的相对路径'),
    ('unc-share', '//server/share/file.md', CODE_REQUEST_INVALID, '一条 UNC 共享'),
    ('empty-request', '', CODE_REQUEST_INVALID, '空请求'),
    ('dot-only', '.', CODE_REQUEST_INVALID, '只有一个点'),
    ('separator-only', '/', CODE_REQUEST_INVALID, '只有一个分隔符'),
    ('double-separator', 'documents//x.md', CODE_REQUEST_INVALID, '一条有两个分隔符的路径'),
    ('nul-byte', 'documents/x\x00.md', CODE_REQUEST_INVALID, '含空字符的路径'),
    ('material-that-is-not-there', 'documents/00000000-0000-4000-8000-000000000000.md',
     CODE_NOT_IN_RELEASE, '一份不在发布里的文书'),
    ('directory-as-file', DOCUMENTS_PREFIX.rstrip('/'), CODE_NOT_IN_RELEASE, '把目录本身当文件'),
    ('report-named-as-material', '%s%s' % (DOCUMENTS_PREFIX, REPORT_NAME),
     CODE_NOT_IN_RELEASE, '把根文件写进 documents/'),
    ('report-as-material', REPORT_NAME, CODE_NOT_A_MATERIAL, '把报告当材料读'),
    ('index-as-material', INDEX_NAME, CODE_NOT_A_MATERIAL, '把索引当材料读'),
    ('asset-named-as-text', 'assets/report.txt', CODE_NOT_IN_RELEASE, '格式不对的材料'),
)

# The internal tree a publish was built from.  Probed as whole names so that a
# layer which only guarded the release root would be caught reading source text.
INTERNAL_TREE_PREFIXES = ('src-', 'work')


class AgentAccessError(Exception):
    """A refusal about the caller's request, or one of this layer's own guards.

    The two are told apart by name, and the split matters more here than anywhere
    below: a refusal is the boundary working, and a guard is the boundary being
    unable to say where it is.  A reader told the second kind believes the first.
    """
    # Which part of the exchange a refusal answers.  `request` is about what the
    # caller asked for; `resolve` is about where it landed and whether the release
    # may be read at all.
    STAGE_CODES = {
        'request': (CODE_REQUEST_INVALID,
                    CODE_PATH_OUTSIDE_GRANT,
                    CODE_LINK_ESCAPES_GRANT,
                    CODE_INTERNAL_ENTRY,
                    CODE_QUERY_INVALID),
        'resolve': (CODE_NOT_IN_RELEASE,
                    CODE_NOT_A_MATERIAL,
                    CODE_POINTER_ABSENT,
                    CODE_POINTER_INVALID,
                    CODE_VERSION_MISSING,
                    CODE_VERSION_UNSOUND,
                    CODE_INDEX_INVALID,
                    CODE_GRANT_INVALID,
                    CODE_TEXT_TOO_LARGE,
                    CODE_TOO_MANY_HITS),
    }
    # Spelled out rather than derived, for the reason T07.4 states: a
    # comprehension in a class body cannot see the class's own names, and a
    # derived list would hide the identity the contract asserts.
    STOP_CODES = (CODE_REQUEST_INVALID,
                  CODE_PATH_OUTSIDE_GRANT,
                  CODE_LINK_ESCAPES_GRANT,
                  CODE_INTERNAL_ENTRY,
                  CODE_QUERY_INVALID,
                  CODE_NOT_IN_RELEASE,
                  CODE_NOT_A_MATERIAL,
                  CODE_POINTER_ABSENT,
                  CODE_POINTER_INVALID,
                  CODE_VERSION_MISSING,
                  CODE_VERSION_UNSOUND,
                  CODE_INDEX_INVALID,
                  CODE_GRANT_INVALID,
                  CODE_TEXT_TOO_LARGE,
                  CODE_TOO_MANY_HITS)
    GUARD_CODES = (CODE_INDEX_DRIFT,
                   CODE_READ_UNSTABLE)
    CODES = STOP_CODES + GUARD_CODES
    STAGES = ('request', 'resolve')
    MESSAGES = {
        CODE_REQUEST_INVALID: '请求不是一条能写进本目录的相对路径',
        CODE_PATH_OUTSIDE_GRANT: '按分段解析后落在被授予的目录之外',
        CODE_LINK_ESCAPES_GRANT: '路径写在目录里，落点却在别处',
        CODE_INTERNAL_ENTRY: '这是发布自己的记账文件，不是交给读者读的东西',
        CODE_NOT_IN_RELEASE: '在本目录内，但不是当前发布里的材料',
        CODE_NOT_A_MATERIAL: '这个形状不是一份材料',
        CODE_POINTER_ABSENT: '这里还没有发布过任何版本',
        CODE_POINTER_INVALID: '当前指针不是发布层写的文档',
        CODE_VERSION_MISSING: '指针指向的版本不在盘上',
        CODE_VERSION_UNSOUND: '这个版本的字节与它自己的清单对不上',
        CODE_INDEX_INVALID: '这份索引不是发布层写的索引',
        CODE_INDEX_DRIFT: '索引里的一个条目与盘上那份字节对不上',
        CODE_TEXT_TOO_LARGE: '要检索的文本超过本层的字节上限',
        CODE_TOO_MANY_HITS: '命中数超过上限，检索被截断',
        CODE_QUERY_INVALID: '检索词不是本层能搜的东西',
        CODE_GRANT_INVALID: '被授予的目录不是发布区里的一份完整版本',
        CODE_READ_UNSTABLE: '走盘与解析器对同一批路径给出两个答案',
    }

    def __init__(self, code, detail=''):
        super().__init__(detail or self.MESSAGES.get(code, code))
        self.code = code
        self.detail = detail

    def __str__(self):
        return '%s（%s）' % (self.MESSAGES.get(self.code, self.code), self.code) \
            if not self.detail else '%s：%s' % (self.code, self.detail)


# ---------------------------------------------------------------------------
# Names, asked again here rather than imported as code
#
# The *vocabulary* is read from the boards below - which layout, which extensions,
# which names are internal - and the rules that turn a name into a decision are
# written again, so that a rule which drifted would drift in one place and be
# caught here.
# ---------------------------------------------------------------------------
def _ascii_lower(text):
    return ''.join(chr(ord(character) + 32) if 'A' <= character <= 'Z' else character
                   for character in text)


def _fold_name(name):
    """The same rule the two boards below print as `nameRule`, spelled again."""
    return _ascii_lower(unicodedata.normalize('NFKC', name))


def _extension_of(name):
    head, dot, tail = name.rpartition('.')
    if not dot or not head:
        return ''
    return '.' + _fold_name(tail)


def _placement(name):
    folded = _fold_name(name)
    for directory, extensions in ar.LAYOUT:
        if _fold_name(directory) == folded:
            return directory, extensions
    return None, ()


def _parts(path):
    normalised = os.path.normpath(path).replace('\\', '/')
    return [part for part in normalised.split('/') if part not in ('', '.')]


def _fold_key(path):
    return '/'.join(part.casefold() if os.name == 'nt' else part for part in _parts(path))


def is_inside(root, candidate):
    """Whether `candidate` is `root` or under it, compared by component."""
    root_parts = _fold_key(os.path.realpath(root)).split('/')
    candidate_parts = _fold_key(os.path.realpath(candidate)).split('/')
    if len(candidate_parts) < len(root_parts):
        return False
    return candidate_parts[:len(root_parts)] == root_parts


def lands_elsewhere(full):
    """Whether this path is not where its bytes are - asked by landing, not kind."""
    landed = os.path.realpath(full)
    return os.path.normcase(landed) != os.path.normcase(os.path.abspath(full))


def _sort_key(text):
    return text.encode('utf-8')


def _digest_bytes(data):
    return hashlib.sha256(data).hexdigest()


def _canonical(document):
    return json.dumps(document, ensure_ascii=False, sort_keys=True, separators=(',', ':'))


# ---------------------------------------------------------------------------
# Identity, for the walk
# ---------------------------------------------------------------------------
def directory_identity(path):
    """`(device, inode)` - the identity of a directory, not its name.

    Two junctions pointing at one directory are one directory, and a walk that
    remembered *names* would descend the same tree twice and call the second visit
    a second occurrence.  Read from `os.stat`, which follows the junction, because
    the question is which directory these bytes are in rather than which name was
    used to reach it.
    """
    info = os.stat(path)
    return (info.st_dev, info.st_ino)


# ---------------------------------------------------------------------------
# The grant
# ---------------------------------------------------------------------------
def _checked_grant(grant):
    """The folder the Agent was handed, or a named refusal about the path.

    Only the path is checked here.  A folder that is a perfectly good directory
    but is not a release is refused later, by `load_release`, and the two are
    separate codes because they call for different fixes: one is a wrong argument,
    the other is a release area that is not in a state a reader can be handed.
    """
    if type(grant) is not str or not grant:
        raise AgentAccessError(CODE_GRANT_INVALID, '被授予的目录不是一条路径')
    root = os.path.abspath(grant)
    if not os.path.isdir(root):
        raise AgentAccessError(CODE_GRANT_INVALID, '`%s` 不是目录' % grant)
    if lands_elsewhere(root):
        raise AgentAccessError(CODE_GRANT_INVALID,
                               '`%s` 的落点在 `%s`' % (grant, os.path.realpath(root)))
    return root


def read_pointer(root):
    """The live pointer, or a named refusal.  Reads only; never repairs.

    The unpublished pointer - the application leaves one when it makes a case's
    Agent folder - is refused as `POINTER_ABSENT` rather than as an unreadable
    document: it is the vocabulary's way of saying "nothing has been published
    here", which is exactly what "absent" already means.  Calling it damage would
    tell a reader that a case which has never been published is a broken one.
    """
    try:
        os.lstat(os.path.join(root, 'publication-format.v2.json'))
    except FileNotFoundError:
        pass
    except OSError:
        raise AgentAccessError(CODE_POINTER_INVALID, '新版发布必须使用受控授权快照') from None
    else:
        raise AgentAccessError(CODE_POINTER_INVALID, '新版发布必须使用受控授权快照')
    path = os.path.join(root, ar.POINTER_NAME)
    if not os.path.exists(path):
        raise AgentAccessError(CODE_POINTER_ABSENT, '`%s` 不在' % ar.POINTER_NAME)
    try:
        with open(path, 'rb') as handle:
            document = json.loads(handle.read().decode('utf-8'))
    except (OSError, ValueError, UnicodeDecodeError):
        raise AgentAccessError(CODE_POINTER_INVALID, '`%s` 读不出来' % ar.POINTER_NAME)
    if ar.pointer_is_unpublished(document):
        raise AgentAccessError(CODE_POINTER_ABSENT, '`%s` 说这里还没有发布过版本' % ar.POINTER_NAME)
    if type(document) is not dict or set(document) != set(ar.POINTER_KEYS):
        raise AgentAccessError(CODE_POINTER_INVALID, '`%s` 不是本层写的指针' % ar.POINTER_NAME)
    if type(document['releaseId']) is not str \
            or type(document['manifestSha256']) is not str \
            or len(document['manifestSha256']) != ar.DIGEST_LENGTH:
        raise AgentAccessError(CODE_POINTER_INVALID,
                               '`%s` 的编号或摘要不是本层写的形状' % ar.POINTER_NAME)
    return document


def read_manifest(version_dir, release_id):
    """The version's machine-readable listing, and the digest of its bytes.

    The manifest is what the pointer *names*: a reader holds the two to each
    other, so a version whose manifest was rewritten after publication is refused
    rather than believed.  It is the listing a program wants; the readable one is
    the index document, and the two are kept from drifting by `read_index`.
    """
    path = os.path.join(version_dir, ar.MANIFEST_NAME)
    try:
        with open(path, 'rb') as handle:
            raw = handle.read()
        document = json.loads(raw.decode('utf-8'))
    except (OSError, ValueError, UnicodeDecodeError):
        raise AgentAccessError(CODE_VERSION_UNSOUND, '`%s` 读不出来' % ar.MANIFEST_NAME)
    if type(document) is not dict or set(document) != set(ar.MANIFEST_KEYS):
        raise AgentAccessError(CODE_VERSION_UNSOUND, '清单不是发布层写的形状')
    if document.get('releaseId') != release_id:
        raise AgentAccessError(CODE_VERSION_UNSOUND, '清单记的是另一个版本号')
    if type(document['entries']) is not list or type(document['counts']) is not dict:
        raise AgentAccessError(CODE_VERSION_UNSOUND, '清单没有条目表或没有计数')
    for entry in document['entries']:
        if type(entry) is not dict or set(entry) != set(ar.MANIFEST_ENTRY_KEYS):
            raise AgentAccessError(CODE_VERSION_UNSOUND, '清单里的条目不是本层写的形状')
    return document, _digest_bytes(raw)


# ---------------------------------------------------------------------------
# The readable index, and the lines of it this layer can recompute
#
# The note a reader is handed is a *claim* about the version it sits in, and a
# claim is checked by recomputing it.  What is recomputed here is the part that is
# about the version's content - which release this is, what it carries, how many
# of each kind, and the digest of the report it was redacted under - because those
# are the lines a reader will quote.  The rest of the note (the publisher's own
# exclusions, the reasons a path can be refused, the two markers) is vocabulary
# rather than measurement: it belongs to the board that wrote it.
# ---------------------------------------------------------------------------
COUNT_FACT_KEYS = ('entryCount', 'documentCount', 'tableCount', 'assetCount', 'byteCount',
                   'distinctDigestCount', 'aliasGroupCount', 'longestPathLength')
INDEX_FACT_KEYS = ('releaseId', 'sourceReportDigest', 'entry') + COUNT_FACT_KEYS
INDEX_VALUE_FACT_KEYS = ('releaseId', 'sourceReportDigest') + COUNT_FACT_KEYS


def _kind_of(path):
    """The rule `agent_index` states, spelled again here.

    The prefixes are read from the board below; what is written twice is the
    *decision* - one level inside a laid-out directory is a material of that
    kind, and anything else is an asset - so that a rule which drifted is caught
    here rather than agreed with by construction.
    """
    for prefix, kind in ai.KIND_OF_PREFIX:
        if not path.startswith(prefix):
            continue
        leaf = path[len(prefix):]
        if leaf != '' and '/' not in leaf:
            return kind
    return ai.ENTRY_KIND_ASSET


def _fact_lines(text):
    """The lines between the note's two markers, or `None` when they are absent."""
    lines = text.replace('\r\n', '\n').split('\n')
    try:
        start = lines.index(ai.FACTS_OPEN)
        end = lines.index(ai.FACTS_CLOSE)
    except ValueError:
        return None
    return lines[start + 1:end] if end > start else None


def _report_digest(version_dir):
    """The digest the version's report states about itself.

    Read rather than trusted: the note claims this value, and a claim checked
    against a file nobody opened is a claim checked against itself.
    """
    path = os.path.join(version_dir, REPORT_NAME)
    try:
        with open(path, 'rb') as handle:
            document = json.loads(handle.read().decode('utf-8'))
    except (OSError, ValueError, UnicodeDecodeError):
        raise AgentAccessError(CODE_VERSION_UNSOUND, '`%s` 读不出来' % REPORT_NAME)
    if type(document) is not dict or type(document.get('reportDigest')) is not str:
        raise AgentAccessError(CODE_VERSION_UNSOUND, '`%s` 不是本层认识的报告' % REPORT_NAME)
    if ai.report_digest(document) != document['reportDigest']:
        raise AgentAccessError(CODE_VERSION_UNSOUND,
                               '`%s` 与它自己记的摘要不符' % REPORT_NAME)
    return document['reportDigest']


def _index_facts(version_dir, release_id, manifest):
    """The lines of the note this layer can recompute from the version itself.

    The manifest describes every file of the version; the note describes
    everything *but itself*.  The walk that wrote it skips the boundary document
    by name, because a listing that contained itself could not be checked against
    itself - so the entries the note is held to are the manifest's minus that one
    name, and the counts below are counted over that list rather than read out of
    a manifest that counts one document more.
    """
    entries = [entry for entry in manifest['entries'] if entry['path'] != INDEX_NAME]
    digests = {}
    for entry in entries:
        digests.setdefault(entry['digest'], []).append(entry['path'])
    counts = {
        'entryCount': len(entries),
        'byteCount': sum(entry['byteSize'] for entry in entries),
        'distinctDigestCount': len(digests),
        'aliasGroupCount': sum(1 for paths in digests.values() if len(paths) > 1),
        'longestPathLength': max([len(entry['path']) for entry in entries] or [0]),
    }
    counts.update(('%sCount' % kind,
                   sum(1 for entry in entries if _kind_of(entry['path']) == kind))
                  for kind in (ai.ENTRY_KIND_DOCUMENT, ai.ENTRY_KIND_TABLE,
                               ai.ENTRY_KIND_ASSET))
    facts = {'releaseId: %s' % release_id,
             'sourceReportDigest: %s' % _report_digest(version_dir)}
    facts.update('%s: %s' % (key, counts[key]) for key in COUNT_FACT_KEYS)
    facts.update('entry: %s %s %s %s' % (entry['path'], _kind_of(entry['path']),
                                         entry['byteSize'], entry['digest'])
                 for entry in entries)
    return facts


def read_index(version_dir, release_id, manifest):
    """The readable index, checked against the version it describes.

    Two ways it can be wrong and they are told apart: a document that is not a
    note at all (`INDEX_INVALID` - it has no facts to check) and a note whose
    facts are not this version's (`INDEX_DRIFT`).  The second is the one worth
    having a code for: it is the note a reader would quote, disagreeing with the
    bytes the reader is about to be handed.
    """
    path = os.path.join(version_dir, INDEX_NAME)
    try:
        with open(path, 'rb') as handle:
            text = handle.read().decode('utf-8')
    except OSError:
        raise AgentAccessError(CODE_INDEX_INVALID, '`%s` 不在' % INDEX_NAME)
    except UnicodeDecodeError:
        raise AgentAccessError(CODE_INDEX_INVALID, '`%s` 不是本层能读的文本' % INDEX_NAME)
    listed = _fact_lines(text)
    if listed is None:
        raise AgentAccessError(CODE_INDEX_INVALID, '`%s` 没有可核对的事实行' % INDEX_NAME)
    expected = _index_facts(version_dir, release_id, manifest)
    wrong_keys = set()
    for line in sorted(set(listed)):
        key = line.split(':', 1)[0]
        if key not in INDEX_FACT_KEYS or line in expected:
            continue
        wrong_keys.add(key)
        raise AgentAccessError(CODE_INDEX_DRIFT,
                               '`%s` 里这条与盘上对不上：%s' % (INDEX_NAME, line))
    missing = sorted(line for line in expected - set(listed)
                     if not (line.split(':', 1)[0] in wrong_keys
                             and line.split(':', 1)[0] in INDEX_VALUE_FACT_KEYS))
    if missing:
        raise AgentAccessError(CODE_INDEX_DRIFT,
                               '`%s` 少了这条：%s' % (INDEX_NAME, missing[0]))
    return text


# ---------------------------------------------------------------------------
# What a material is made of
#
# The Agent does not ask for a file; it asks for text it can read and search.  So
# a material is a heading and a list of paragraphs, split the way the document is
# written rather than the way a substring search happens to fall: a search result
# that named a character offset would name a position in a string that the next
# reader splits differently.
# ---------------------------------------------------------------------------
def _has_markdown_heading(first_line):
    return first_line.strip().startswith('#')


def _split_sections(text):
    """`(heading, paragraphs)` for a document, one pass over its lines.

    A paragraph is a run of non-empty lines with its trailing spaces removed, and
    the heading is the first non-empty line when it starts with `#`.  Leading
    blank lines are not a paragraph: they are where the file begins.
    """
    lines = text.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    heading, body, seen = None, [], False
    current = []
    for index, line in enumerate(lines):
        stripped = line.strip()
        if index == 0 and _has_markdown_heading(line):
            heading = stripped.lstrip('#').strip()
            continue
        if stripped == '':
            if current:
                body.append('\n'.join(current).rstrip())
                current = []
            continue
        seen = True
        current.append(line.rstrip())
    if current:
        body.append('\n'.join(current).rstrip())
    if heading is None and body:
        # No `#` line: the first paragraph is the whole of what a reader sees
        # first, and the heading is that paragraph rather than nothing.
        heading = body[0]
    return heading, body if seen or body else []


def read_document(path):
    """One material as sections, or a named refusal about its size."""
    try:
        with open(path, 'rb') as handle:
            raw = handle.read()
    except OSError:
        raise AgentAccessError(CODE_NOT_IN_RELEASE, '`%s` 读不出来' % os.path.basename(path))
    return _document_from_bytes(raw, os.path.basename(path))


def _document_from_bytes(raw, name):
    """The shared section parser for disk reads and Main-bound byte reads."""
    if len(raw) > MAX_TEXT_BYTES:
        raise AgentAccessError(CODE_TEXT_TOO_LARGE,
                               '`%s` 有 %d 字节' % (name, len(raw)))
    try:
        text = raw.decode('utf-8')
    except UnicodeDecodeError:
        text = raw.decode('utf-8', 'replace')
    heading, paragraphs = _split_sections(text)
    return {'text': text, 'heading': heading, 'paragraphs': paragraphs,
            'byteSize': len(raw), 'digest': _digest_bytes(raw)}


def material_from_bound_bytes(relative, raw):
    """Parse a version-pinned document without opening the mutable release pointer.

    Main verifies pointer and manifest around the read. This pure function keeps
    the Agent material row and paragraph rules identical to `read_material`.
    """
    if type(relative) is not str or not _is_material_path(relative) or type(raw) is not bytes:
        raise AgentAccessError(CODE_REQUEST_INVALID, '材料请求不是具名 Markdown 字节')
    document = _document_from_bytes(raw, relative)
    return {'documentId': _document_id(relative), 'path': relative,
            'digest': document['digest'], 'byteSize': document['byteSize'],
            'heading': document['heading'], 'paragraphs': document['paragraphs']}


def material_display_from_bound_bytes(relative, raw):
    """Add display provenance without changing the canonical material's sections.

    The parser recognises a Markdown heading only on physical line zero.  Read
    that same line from the same already-bound bytes, preserving the existing
    leading-blank and UTF-8 replacement rules rather than guessing from equality.
    """
    material = material_from_bound_bytes(relative, raw)
    first_line = raw.split(b'\n', 1)[0].split(b'\r', 1)[0].decode('utf-8', 'replace')
    origin = ('none' if material['heading'] is None else
              'markdown' if _has_markdown_heading(first_line) else 'first-paragraph')
    return {'material': material, 'headingOrigin': origin}


def resolve(root, request):
    """What a request names, in the Agent's vocabulary, or why it does not.

    The order of the questions is the point, and it is one stage earlier than the
    board below asked it: `internal` is asked *before* the filesystem, because the
    release layer knows these names are its own bookkeeping and no grant makes
    them part of what a reader was given.  Then the spelling, then where it lands,
    then whether the release may be read, and only then whether it is a material.
    Asking the last question first would answer "not a material" for a request
    that was trying to read a pointer, and a reader told the wrong reason learns
    the wrong thing about the wall.
    """
    segments = _request_segments(request)
    spelled = '/'.join(segments)
    if _is_internal(segments):
        raise AgentAccessError(
            CODE_INTERNAL_ENTRY, '`%s` 是发布自己的记账名字' % spelled
        )
    landed = os.path.realpath(os.path.join(root, *segments))
    if not is_inside(root, landed):
        raise AgentAccessError(CODE_LINK_ESCAPES_GRANT,
                               '`%s` 的落点不在本目录内' % spelled)
    # The second opinion, and the reason this is a guard rather than a test.  The
    # two answers above are about the *landing*; this one asks what an enumeration
    # of the grant says the same path is - a walk that collapses `..` by component
    # and reads no junction, so the two agree on every ordinary path and can only
    # disagree when a link has made "where the bytes are" and "where the request
    # says" two different places.  A disagreement means this layer cannot say
    # which of its own two answers to believe, which is exactly the case
    # `READ_UNSTABLE` exists to refuse: the caller is told the boundary could not
    # be located, rather than given one of two answers chosen between by no one.
    enumerated = _enumerated_landing(root, segments)
    if enumerated is not None and os.path.normcase(enumerated) != os.path.normcase(landed):
        raise AgentAccessError(CODE_READ_UNSTABLE,
                               '`%s`：走盘说是 `%s`，解析器说是 `%s`'
                               % (spelled, enumerated, landed))
    return spelled


def _enumerated_landing(root, segments):
    """Where a walk that never follows a link says a request lands.

    Deliberately *not* `os.path.realpath`: this is the other half of the
    comparison above, and an implementation that shared the resolver's one idea of
    landing would agree with it by construction.  `..` is collapsed per component
    and every remaining segment is appended as a name, so a `..` that climbs out
    of the grant is visible here as a path that begins above `root`.  Returns
    `None` when the walk cannot answer at all - a segment that is not on disk -
    because "no opinion" and "a different opinion" must not be the same value.
    """
    base = os.path.abspath(root)
    parts = [part for part in os.path.normpath(base).replace('\\', '/').split('/') if part]
    # One component at a time, and the drive is put back the way `normpath` took it
    # out: splitting on `/` leaves `C:` as a component with no separator after it,
    # and rejoining those components with `os.path.join` yields `C:Users\...` - a
    # *drive-relative* path that resolves somewhere else entirely.  Comparing that
    # with a real landing would make this guard fire on every ordinary request,
    # which is how a guard that nobody can reach is usually "fixed" wrongly.
    prefix = ''
    if parts and parts[0].endswith(':'):
        prefix, parts = parts[0] + '/', parts[1:]
    for segment in segments:
        if segment == '..':
            if not parts:
                return None
            parts.pop()
            continue
        parts.append(segment)
    return prefix + '/'.join(parts) if parts or prefix else None


def _request_segments(request):
    """The segments a request names, or a refusal about its shape.

    The four shape questions are the same four the board below asks, and they are
    asked here rather than delegated so that a reader of this layer can see the
    boundary it enforces without reading another module.  What is *not* the same
    is the answer to `..`: the board below allows it as long as it stays inside,
    and so does this one - but this one compares the landing rather than counting
    segments, because a junction makes the count and the landing disagree.
    """
    if type(request) is not str:
        raise AgentAccessError(CODE_REQUEST_INVALID, '请求不是字符串')
    if request == '':
        raise AgentAccessError(CODE_REQUEST_INVALID, '请求为空')
    if '\x00' in request:
        raise AgentAccessError(CODE_REQUEST_INVALID, '请求含空字符')
    normalised = request.replace('\\', '/')
    if normalised.startswith('/'):
        raise AgentAccessError(CODE_REQUEST_INVALID, '请求以分隔符开头')
    if len(normalised) > 1 and normalised[1] == ':':
        raise AgentAccessError(CODE_REQUEST_INVALID, '请求带盘符')
    segments = []
    for segment in normalised.split('/'):
        if segment in ('', '.'):
            raise AgentAccessError(CODE_REQUEST_INVALID, '请求含空段')
        if segment == '..':
            if not segments:
                raise AgentAccessError(CODE_PATH_OUTSIDE_GRANT, '`..` 越过了被授予的目录')
            segments.pop()
            continue
        if segment != segment.strip():
            raise AgentAccessError(CODE_REQUEST_INVALID, '请求含可疑段')
        segments.append(segment)
    if not segments:
        raise AgentAccessError(CODE_REQUEST_INVALID, '请求不指向任何东西')
    return segments


def _is_internal(segments):
    """Whether any segment of a request names this board's own bookkeeping.

    Asked of every segment rather than of the first, because `a/../versions` and
    `versions/x` are the same request by the time the segments are folded, and a
    check that looked only at the head would be answered by adding a directory.
    """
    for segment in segments:
        folded = _fold_name(segment)
        for name in INTERNAL_NAMES:
            if _fold_name(name) == folded:
                return True
        if _fold_name(segment).startswith(_fold_name(INTERNAL_PREFIX)):
            return True
    return False


def _is_internal_path(text):
    """The same question about a whole relative path, for a walk to ask."""
    return _is_internal(_parts(text))


# ---------------------------------------------------------------------------
# Loading the release the pointer names
# ---------------------------------------------------------------------------
def load_release(grant):
    """What a reader is handed: the current version's materials, and its boundary.

    `grant` is the folder the Agent was given - the one the pointer lives in.  The
    version directory is reached from it, which is why a *relative* request can
    never name a version: by the time a request is resolved, the version is
    already behind us.  The two ways of reaching the same bytes are deliberately
    not two permissions.
    """
    root = _checked_grant(grant)
    pointer = read_pointer(root)
    release_id = pointer['releaseId']
    version_dir = os.path.join(root, ar.VERSIONS_DIR, release_id)
    if not is_inside(root, version_dir) or lands_elsewhere(version_dir):
        raise AgentAccessError(CODE_VERSION_MISSING, '`versions/%s` 落到了别处' % release_id)
    if not os.path.isdir(version_dir):
        raise AgentAccessError(CODE_VERSION_MISSING,
                               '指针指向的版本不在盘上：`versions/%s`' % release_id)
    manifest, manifest_digest = read_manifest(version_dir, release_id)
    if manifest_digest != pointer['manifestSha256']:
        raise AgentAccessError(CODE_VERSION_UNSOUND,
                               '`%s` 现在的清单摘要与指针记的不是同一个' % release_id)
    reason = _version_soundness(version_dir, manifest)
    if reason is not None:
        raise AgentAccessError(CODE_VERSION_UNSOUND, '`%s` 是 %s' % (release_id, reason))
    read_index(version_dir, release_id, manifest)
    return {'root': root, 'versionDir': version_dir, 'releaseId': release_id,
            'pointer': pointer, 'manifest': manifest}


def _version_soundness(version_dir, manifest):
    """`None` when a version's bytes are the bytes its manifest describes.

    Written out again on purpose.  `atomic_release._verify_version` answers this
    question for the publisher, and asking it here would make this layer a caller
    of the layer it is auditing; the reader has to be able to say *itself* that the
    bytes it is about to hand over are the bytes the manifest describes.

    What it checks is content rather than layout: every entry the manifest lists is
    on disk with the bytes the manifest claims, and nothing else is - the second
    half being what stops a published release growing a file after the fact.
    """
    entries, problems = _walk_version(version_dir)
    if problems:
        return '布局里有一条 `%s`' % problems[0][1]
    if ar.content_digest(entries) != manifest['contentDigest']:
        return '字节与清单对不上'
    return None


def _walk_version(version_dir):
    """Every material of a version, and every reason one entry is not one.

    The layout question asked without the publisher: one level of directory the
    layout names, files inside it whose extension that directory holds, plus the
    two boundary documents.  `manifest.json` is skipped because it *describes* the
    tree and cannot be one of the things it describes.
    """
    entries, problems = [], []
    for name in sorted(os.listdir(version_dir), key=_sort_key):
        full = os.path.join(version_dir, name)
        # Check the entry itself before enumeration: an empty junction has no
        # files whose landing could expose the redirected directory.
        if lands_elsewhere(full):
            problems.append((name, 'lands-elsewhere'))
            continue
        if os.path.isdir(full):
            directory, extensions = _placement(name)
            if directory is None:
                problems.append((name, 'directory-outside-layout'))
                continue
            for child in sorted(os.listdir(full), key=_sort_key):
                relative = '%s/%s' % (name, child)
                if os.path.isdir(os.path.join(full, child)):
                    problems.append((relative, 'directory-in-material'))
                elif _extension_of(child) not in extensions:
                    problems.append((relative, 'extension-not-allowed'))
                else:
                    with open(os.path.join(full, child), 'rb') as handle:
                        data = handle.read()
                    entries.append({'path': relative, 'byteSize': len(data),
                                    'digest': _digest_bytes(data)})
        elif name == ar.MANIFEST_NAME:
            continue
        elif name in ar.ROOT_FILES:
            with open(full, 'rb') as handle:
                data = handle.read()
            entries.append({'path': name, 'byteSize': len(data), 'digest': _digest_bytes(data)})
        else:
            problems.append((name, 'file-outside-layout'))
    entries.sort(key=lambda entry: _sort_key(entry['path']))
    problems.sort(key=lambda item: _sort_key(item[0]))
    return entries, problems


# ---------------------------------------------------------------------------
# The reader's view: what is there, and what it is made of
# ---------------------------------------------------------------------------
def _materials(loaded):
    """One record per readable document of the version, described by the manifest.

    Documents only.  A table is a material too, but it is not *text*, and this view
    is about text a reader can read and search - the tables are reachable by
    request and are counted in `entries`, which is the list a request may name.

    The manifest is the description and the disk is the thing described, so the two
    are compared before anything is returned: a reader shown text other than the
    text the manifest vouches for is the failure this whole board exists to prevent.
    """
    out = []
    for entry in loaded['manifest']['entries']:
        relative = entry['path']
        if _kind_of(relative) != ai.ENTRY_KIND_DOCUMENT or not _is_material_path(relative):
            continue
        full = os.path.join(loaded['versionDir'], *relative.split('/'))
        document = read_document(full)
        if document['digest'] != entry['digest'] or document['byteSize'] != entry['byteSize']:
            raise AgentAccessError(CODE_INDEX_DRIFT,
                                   '`%s` 是 %d 字节，清单说 %d 字节'
                                   % (relative, document['byteSize'], entry['byteSize']))
        out.append({'documentId': _document_id(relative), 'path': relative,
                    'digest': document['digest'], 'byteSize': document['byteSize'],
                    'heading': document['heading'], 'paragraphs': document['paragraphs']})
    out.sort(key=lambda item: _sort_key(item['path']))
    return out


def _is_material_path(relative):
    """Whether a relative path has the shape of a material in the Agent's vocabulary."""
    if not relative.startswith(DOCUMENTS_PREFIX):
        return False
    leaf = relative[len(DOCUMENTS_PREFIX):]
    if '/' in leaf or leaf == '':
        return False
    return _extension_of(leaf) == DOCUMENT_SUFFIX


def _document_id(relative):
    leaf = relative[len(DOCUMENTS_PREFIX):]
    return leaf[:-len(DOCUMENT_SUFFIX)] if leaf.endswith(DOCUMENT_SUFFIX) else leaf


def read_published(grant):
    """The release a reader is handed: its materials, its boundary, and what it can reach.

    The `entries` list is the whole of what a request may name - materials plus the
    two boundary documents - and `findings` is the result of asking this layer the
    probe battery, so that "the boundary was tested" is a number in the answer
    rather than a paragraph in a document.
    """
    loaded = load_release(grant)
    documents = _materials(loaded)
    entries = [{'path': document['path'], 'role': ROLE_MATERIAL,
                'byteSize': document['byteSize'],
                'digest': document['digest']} for document in documents]
    index_bytes = _read_optional(os.path.join(loaded['versionDir'], INDEX_NAME))
    report_bytes = _read_optional(os.path.join(loaded['versionDir'], REPORT_NAME))
    if index_bytes is not None:
        entries.append({'path': INDEX_NAME, 'role': ROLE_INDEX,
                        'byteSize': len(index_bytes), 'digest': _digest_bytes(index_bytes)})
    if report_bytes is not None:
        entries.append({'path': REPORT_NAME, 'role': ROLE_REPORT,
                        'byteSize': len(report_bytes), 'digest': _digest_bytes(report_bytes)})
    entries.sort(key=lambda entry: _sort_key(entry['path']))
    # What this view hands out is a *promise* that every name in `entries` can be
    # asked for and answered about, and the promise is kept in two places here
    # rather than left to a reader: the entries really resolve to files in the
    # version directory, and the search that reads them can only report the ones it
    # was handed.  A view that listed an entry the reader could not then read would
    # be a boundary described rather than a boundary held.
    for entry in entries:
        spelled = resolve(grant, entry['path'])
        if _fold_key(spelled) != _fold_key(entry['path']):
            raise AgentAccessError(
                CODE_READ_UNSTABLE,
                '`%s` 在清单里，却解析成 `%s`' % (entry['path'], spelled))
    findings, _codes = probe(grant)
    section_count = sum(len(document['paragraphs']) for document in documents)
    byte_count = sum(entry['byteSize'] for entry in entries)
    return {'schemaVersion': 1,
            'accessVersion': ACCESS_VERSION,
            'releaseId': loaded['releaseId'],
            'releasePath': ar.version_path(loaded['releaseId']),
            'version': loaded['pointer'],
            'pointerReleaseId': loaded['pointer']['releaseId'],
            'documents': documents,
            'entries': entries,
            'sectionCount': section_count,
            'byteCount': byte_count,
            'findings': findings,
            'contract': contract()}


def _read_optional(path):
    try:
        with open(path, 'rb') as handle:
            return handle.read()
    except OSError:
        return None


def read_material(grant, request):
    """One named material, resolved and read - the single-request entry point."""
    root = _checked_grant(grant)
    spelled = resolve(root, request)
    loaded = load_release(root)
    allowed = {_fold_key(document['path']): document for document in _materials(loaded)}
    folded = _fold_key(spelled)
    if folded not in allowed:
        # The two documents a version carries beside its material are readable and
        # are not material, and a caller who asks for one as a material gets the
        # answer that says so rather than "not in the release" - which would teach
        # them that a boundary document might be a material if it were listed.
        for name in (INDEX_NAME, REPORT_NAME):
            if _fold_key(name) == folded:
                raise AgentAccessError(CODE_NOT_A_MATERIAL, '`%s` 不是一份材料' % spelled)
        raise AgentAccessError(CODE_NOT_IN_RELEASE,
                               '`%s` 不在 %d 份材料里' % (spelled, len(allowed)))
    return allowed[folded]


# ---------------------------------------------------------------------------
# Search
# ---------------------------------------------------------------------------
def _checked_query(query):
    if type(query) is not str:
        raise AgentAccessError(CODE_QUERY_INVALID, '检索词不是字符串')
    if query == '':
        raise AgentAccessError(CODE_QUERY_INVALID, '检索词为空')
    if len(query) > MAX_QUERY_LENGTH:
        raise AgentAccessError(CODE_QUERY_INVALID, '检索词长 %d 个字符' % len(query))
    if any(character in query for character in ('\x00', '\n', '\r')):
        raise AgentAccessError(CODE_QUERY_INVALID, '检索词含换行或空字符')
    return query


def search(grant, query, scope=None):
    """Case-insensitive search over the release, answered in paragraphs.

    The scope, when given, is resolved exactly like a single request - so a search
    inside a pointer is refused the same way reading one is, rather than being a
    second door into the same room.  What comes back is where each hit is: in which
    document, in which paragraph, on which line of the paragraph, and at which
    column counted **in code points**.  The unit is printed in the result rather
    than left to the reader, because a column counted in UTF-16 units and one
    counted in code points agree everywhere except after a character outside the
    basic plane, which is exactly where a reader would stop trusting the count
    without noticing.
    """
    root = _checked_grant(grant)
    needle = _checked_query(query)
    loaded = load_release(root)
    documents = _materials(loaded)
    if scope is not None:
        spelled = resolve(root, scope)
        folded = _fold_key(spelled)
        documents = [document for document in documents if _fold_key(document['path']) == folded]
        if not documents:
            raise AgentAccessError(CODE_NOT_IN_RELEASE, '`%s` 不是一份材料' % spelled)
    folded_needle = needle.casefold()
    hits, scanned = [], 0
    truncated = False
    for document in documents:
        scanned += len(document['heading'].encode('utf-8'))
        scanned += sum(len(paragraph.encode('utf-8')) for paragraph in document['paragraphs'])
        # The heading is searched too: it is the first thing a reader sees, and a
        # search that skipped it would answer "not found" about the one line
        # everybody quotes.
        where = _paragraph_hits(document['heading'], folded_needle, needle, -1)
        hits.extend({'path': document['path'], **hit} for hit in where)
        for index, paragraph in enumerate(document['paragraphs']):
            where = _paragraph_hits(paragraph, folded_needle, needle, index)
            hits.extend({'path': document['path'], **hit} for hit in where)
        if len(hits) > MAX_HITS:
            hits = hits[:MAX_HITS]
            truncated = True
            break
    return {'query': needle, 'scope': scope, 'hits': hits,
            'scannedDocuments': len(documents), 'scannedBytes': scanned,
            'truncated': truncated}


def _paragraph_hits(paragraph, folded_needle, needle, index):
    """Where a needle occurs in one paragraph, per line and per code point.

    Folded with `casefold` on both sides rather than lowered, and the *folded*
    string is what is searched while the *original* is what is reported: a column
    that pointed into a string the caller cannot see would be a coordinate into a
    document nobody has.
    """
    out, offset = [], 0
    for line in paragraph.split('\n'):
        # One source character may expand (ß -> ss, İ -> i + combining dot).
        # Keep the owner of every folded code point so neither coordinates nor
        # excerpt bounds refer to an expanded string the reader never sees.
        folded, positions = [], []
        for column, character in enumerate(line):
            part = character.casefold()
            folded.append(part)
            positions.extend([column] * len(part))
        haystack = ''.join(folded)
        folded_start = haystack.find(folded_needle)
        while folded_start != -1:
            start = positions[folded_start]
            end = positions[folded_start + len(folded_needle) - 1] + 1
            out.append({'paragraphIndex': index,
                        'line': offset,
                        'column': start,
                        'text': line[max(0, start - 12):end + 12]})
            folded_start = haystack.find(folded_needle, folded_start + 1)
        offset += 1
    return out


# ---------------------------------------------------------------------------
# Probing the wall
# ---------------------------------------------------------------------------
def probe(grant, probes=None):
    """Ask the layer every request an Agent must not be able to make.

    Returns `(findings, codes)`: one finding per probe, each carrying the code it
    was refused with, and the list of codes seen.  Two ways a probe can fail to
    measure anything, and both are reported rather than passed over: a request
    that *succeeded* (the wall did not hold) and a request refused with a
    *different* code than the one it was written against (the wall held, but the
    reason printed is not the reason this battery is about - and a reader told the
    wrong reason learns the wrong boundary).
    """
    root = _checked_grant(grant)
    findings, codes = [], []
    for identifier, request, expected, why in (PROBES if probes is None else probes):
        code, detail = None, ''
        try:
            read_material(root, request)
        except AgentAccessError as error:
            code, detail = error.code, error.detail
        if code is None:
            findings.append({'probe': identifier, 'code': '',
                             'detail': '`%s`（%s）没有被拒绝' % (request, why)})
            continue
        codes.append(code)
        if code == expected:
            findings.append({'probe': identifier, 'code': code,
                             'detail': '`%s`（%s）被拒为 %s' % (request, why, code)})
        else:
            findings.append({'probe': identifier, 'code': code,
                             'detail': '`%s`（%s）被拒为 %s，而这条探针写的是 %s'
                                       % (request, why, code, expected)})
    return findings, codes


def internal_tree_findings(work, root):
    """What a *walk* starting outside the grant can see of this publish.

    The probe battery asks what a request can name.  This asks the other half:
    if a reader starts from the folder that contains everything, which of the
    folders it can see belong to the board and not to the reader?  A publish that
    left its source tree lying beside the release would answer a search with the
    unreviewed draft, and no amount of correct resolving inside the grant would
    notice.
    """
    findings = []
    parent = os.path.dirname(os.path.abspath(root))
    scoped_journal = os.path.basename(ar._journal_path(os.path.abspath(root)))
    for name in _listdir_or_empty(parent):
        if name == os.path.basename(os.path.abspath(root)):
            continue
        if name.startswith(INTERNAL_PREFIX) or name in (
                ar.JOURNAL_NAME, ar.JOURNAL_STRAY, scoped_journal, scoped_journal + '.next'):
            findings.append({'probe': 'beside-the-release:%s' % name, 'code': CODE_INTERNAL_ENTRY,
                             'detail': '`%s` 与发布根同级，是发布自己的东西' % name})
    for name in _listdir_or_empty(work):
        findings.append({'probe': 'in-the-work-area:%s' % name, 'code': CODE_INTERNAL_ENTRY,
                         'detail': '`%s` 在工作区里，不在被授予的目录里' % name})
    return findings


def _listdir_or_empty(directory):
    """The top-level names of a directory, as strings, or nothing when it is not one."""
    try:
        return sorted(os.listdir(directory), key=_sort_key)
    except OSError:
        return []


def reachable_names(root, depth=1):
    """Every name a reader can *see* from inside the grant, walked here.

    Not every name a reader may read, and that is the distinction the check that
    uses this is about: `os.listdir` on the granted directory shows the version
    directory's name without granting anything inside it, and a document that
    claimed a reader could not even see it would be describing a different
    filesystem from the one this runs on.

    Directories are remembered by identity `(st_dev, st_ino)` rather than by name,
    so a junction back onto a directory already visited is visited once.
    """
    seen, visited = [], set()
    for directory, children, files in os.walk(root):
        identity = directory_identity(directory)
        if identity in visited:
            children[:] = []
            continue
        visited.add(identity)
        relative = os.path.relpath(directory, root).replace('\\', '/')
        if relative == '.':
            relative = ''
        for name in sorted(files + children, key=_sort_key):
            seen.append('%s/%s' % (relative, name) if relative else name)
        if len([part for part in relative.split('/') if part]) >= depth:
            children[:] = []
    return seen


# ---------------------------------------------------------------------------
# The vocabulary, for the cross-language pin
# ---------------------------------------------------------------------------
def contract():
    """Everything a second language would otherwise have to be told twice."""
    return {
        'schemaVersion': 1,
        'accessVersion': ACCESS_VERSION,
        'roles': list(ROLES),
        'documentPrefix': DOCUMENTS_PREFIX,
        'documentSuffix': DOCUMENT_SUFFIX,
        'internalNames': list(INTERNAL_NAMES),
        'internalPrefix': INTERNAL_PREFIX,
        'entryKeys': list(ENTRY_KEYS),
        'sectionKeys': list(SECTION_KEYS),
        'materialKeys': list(MATERIAL_KEYS),
        'hitKeys': list(HIT_KEYS),
        'resultKeys': list(RESULT_KEYS),
        'probeKeys': list(PROBE_KEYS),
        'findingKeys': list(FINDING_KEYS),
        'accessKeys': list(ACCESS_KEYS),
        'stageCodes': {stage: list(AgentAccessError.STAGE_CODES[stage])
                       for stage in AgentAccessError.STAGES},
        'stopCodes': list(AgentAccessError.STOP_CODES),
        'guardCodes': list(AgentAccessError.GUARD_CODES),
        'codes': list(AgentAccessError.CODES),
        'stages': list(AgentAccessError.STAGES),
        'messages': {code: AgentAccessError.MESSAGES[code] for code in AgentAccessError.CODES},
        'probes': [{'id': identifier, 'request': request, 'code': code, 'why': why}
                   for identifier, request, code, why in PROBES],
        # The rules a language could get wrong quietly, printed rather than left
        # in whichever library happened to be used.
        'nameRule': ar.NAME_RULE,
        'pathOrder': 'utf8-bytes',
        'pathCase': 'insensitive' if os.name == 'nt' else 'sensitive',
        'searchCase': 'casefolded',
        'columnUnit': 'code-points',
        'paragraphSplit': 'on-empty-lines',
        'digestRule': 'sha256-over-bytes-as-they-are-on-disk',
        'boundaryRule': 'landing-compared-by-component-never-by-kind',
        'grantRule': 'one-whole-version-and-nothing-beside-it',
        'maxDocuments': MAX_DOCUMENTS,
        'maxTextBytes': MAX_TEXT_BYTES,
        'maxHits': MAX_HITS,
        'maxQueryLength': MAX_QUERY_LENGTH,
        'documentsDirectory': ar.LAYOUT[0][0],
        'layout': [{'directory': directory, 'extensions': list(extensions)}
                   for directory, extensions in ar.LAYOUT],
    }

"""Rebuilding a release from an allowlist (`release-allowlist-v1`).

T07.1 made text safe to read and T07.2 said what a reader may read.  This board
is the step before them: given a directory holding material someone means to
publish, build the release directory out of **what is allowed** instead of
copying what is there.

That difference is the whole point.  A copier asks "is this file bad?" and a
question nobody wrote a rule for is answered no; a builder asks "is this file
allowed?" and a question nobody wrote a rule for is answered no too - but the
answers land in different places.  Everything this layer does not recognise
stays behind, so a file that appears in the source and in nobody's plans does
not appear in the release.

Two consequences, told apart by one question - *would dropping this entry fix
it?*

* **Exclusions** - dropping the entry fixes it, so it is recorded and left
  behind while the build goes on.  A private name, an extension this layout does
  not hold, a file in the wrong directory, a directory in the wrong place: the
  rest of the material is unaffected, and a release missing one file is a
  question for whoever asked for the build rather than a reason to refuse it.
* **Stops** - dropping the entry does not fix it, because what is in doubt is
  the source or the target itself.  A link means the tree that was enumerated is
  not the tree that will be read; a hardlink means these bytes are also reachable
  under a name this layer cannot see; a target that already holds something
  means entries no rule in this run ever saw would survive.  Nothing is written
  when a build stops.

The order the questions are asked in is itself a judgement, and this is the one
taken: **where a path lands and how many names its bytes have come before
everything else**, because both cast doubt on the enumeration itself, and an
exclusion reported first would let the build carry on without ever seeing them.
Between the remaining rules a *name* is asked before a *kind*, because the name
is the one thing that can be read off an entry before knowing what kind of thing
it is.  The size limit is asked only along the path that would copy the file:
how large a file is that was never going to cross is not this layer's business.

Nothing here decides whether a case may be published, and nothing here writes
the reader's files: `案件材料索引.md` and `safety-report.json` belong to T07.2,
which reads the tree this layer builds.
"""
import hashlib
import json
import os
import re
import stat
import sys
import unicodedata

sys.dont_write_bytecode = True

ALLOWLIST_VERSION = 'release-allowlist-v1'

# ---------------------------------------------------------------------------
# The vocabulary
# ---------------------------------------------------------------------------
CODE_PLAN_INVALID = 'SENSITIVE_RELEASE_PLAN_INVALID'
CODE_SOURCE_INVALID = 'SENSITIVE_RELEASE_SOURCE_INVALID'
CODE_TARGET_INVALID = 'SENSITIVE_RELEASE_TARGET_INVALID'
CODE_TARGET_NOT_EMPTY = 'SENSITIVE_RELEASE_TARGET_NOT_EMPTY'
CODE_PLAN_STALE = 'SENSITIVE_RELEASE_PLAN_STALE'
CODE_SOURCE_IS_A_LINK = 'SENSITIVE_RELEASE_SOURCE_IS_A_LINK'
CODE_SOURCE_IS_A_HARDLINK = 'SENSITIVE_RELEASE_SOURCE_IS_A_HARDLINK'
CODE_ENTRY_TOO_LARGE = 'SENSITIVE_RELEASE_ENTRY_TOO_LARGE'
CODE_TOO_MANY_ENTRIES = 'SENSITIVE_RELEASE_TOO_MANY_ENTRIES'
CODE_NAME_IS_PRIVATE = 'SENSITIVE_RELEASE_NAME_IS_PRIVATE'
CODE_EXTENSION_NOT_ALLOWED = 'SENSITIVE_RELEASE_EXTENSION_NOT_ALLOWED'
CODE_MISPLACED_MATERIAL = 'SENSITIVE_RELEASE_MISPLACED_MATERIAL'
CODE_DIRECTORY_NOT_ALLOWED = 'SENSITIVE_RELEASE_DIRECTORY_NOT_ALLOWED'
CODE_ENTRY_NOT_A_FILE = 'SENSITIVE_RELEASE_ENTRY_NOT_A_FILE'
CODE_COPY_CHANGED = 'SENSITIVE_RELEASE_COPY_CHANGED'
CODE_RECORD_DRIFT = 'SENSITIVE_RELEASE_RECORD_DRIFT'

# The layout as pairs of (directory, the extensions it may hold).  The extension
# alone does not say where a file belongs, so the pair is the unit, and each
# directory holds exactly one kind of thing.
LAYOUT = (('documents', ('.md',)), ('tables', ('.json',)), ('assets', ('.png',)))
ENTRY_KIND_DOCUMENT = 'document'
ENTRY_KIND_TABLE = 'table'
ENTRY_KIND_ASSET = 'asset'
ENTRY_KINDS = (ENTRY_KIND_DOCUMENT, ENTRY_KIND_TABLE, ENTRY_KIND_ASSET)
# Which kind a laid-out directory holds.  A table rather than a test at the copy
# site, because the layout and the kinds are one vocabulary: a directory that may
# hold something has to say what it holds, and a kind no directory produces is a
# name nothing can have.
KIND_OF_DIRECTORY = {
    'documents': ENTRY_KIND_DOCUMENT,
    'tables': ENTRY_KIND_TABLE,
    'assets': ENTRY_KIND_ASSET,
}

from ..publication_limits import MAX_ENTRIES, MAX_FILE_BYTES
DIGEST_LENGTH = 64

# ---------------------------------------------------------------------------
# What a private name looks like
#
# Two families, because the two writing systems delimit words differently and a
# rule that pretended otherwise would be one rule with two silent halves.  An
# ASCII marker is a *word*: `raw` marks a name and `withdrawal` does not, and a
# substring test would refuse `drawing.png` for containing `raw` and
# `template-附表.md` for containing `temp` - honest material refused is the
# failure a reader cannot work around, because there is nothing to fix.  A
# Chinese marker has no word boundary to test against, so it is matched as a
# substring, and the vocabulary is correspondingly narrow.
# ---------------------------------------------------------------------------
PRIVATE_TOKENS = ('backup', 'confidential', 'draft', 'internal', 'original',
                  'private', 'raw', 'scratch', 'secret', 'source', 'temp',
                  'todo', 'unredacted')
PRIVATE_PARTS = ('内部', '私密', '机密', '秘密', '底稿', '草稿', '原始', '未脱敏',
                 '当事人', '身份', '费用', '报价', '名单', '通讯录')
PRIVATE_PREFIXES = ('.', '~$')
PRIVATE_SUFFIXES = ('.bak', '.lnk', '.lock', '.orig', '.swp', '.tmp')

PLAN_KEYS = ('schemaVersion', 'allowlistVersion', 'planDigest', 'copies', 'refused', 'counts')
COPY_KEYS = ('path', 'kind', 'byteSize', 'digest')
REFUSED_KEYS = ('path', 'code')
COUNT_KEYS = ('copyCount', 'documentCount', 'tableCount', 'assetCount', 'refusedCount',
              'byteCount')
RECORD_KEYS = ('schemaVersion', 'allowlistVersion', 'planDigest', 'copied', 'refused',
               'counts', 'targetEntryCount', 'targetDigest')

ALLOWED_EXTENSIONS = tuple(sorted({extension for _d, extensions in LAYOUT
                                   for extension in extensions}))


class ReleaseAllowlistError(Exception):
    """A build that stopped, or one of this layer's own guards.

    The two are told apart by name, and the difference matters to whoever reads
    the failure: a stop says something about the source or the target the caller
    handed over, while a guard says this module contradicted itself and cannot be
    reached by handing it anything.
    """
    STOP_CODES = (CODE_PLAN_INVALID,
                  CODE_SOURCE_INVALID,
                  CODE_TARGET_INVALID,
                  CODE_TARGET_NOT_EMPTY,
                  CODE_PLAN_STALE,
                  CODE_SOURCE_IS_A_LINK,
                  CODE_SOURCE_IS_A_HARDLINK,
                  CODE_ENTRY_TOO_LARGE,
                  CODE_TOO_MANY_ENTRIES)
    EXCLUSION_CODES = (CODE_NAME_IS_PRIVATE,
                       CODE_EXTENSION_NOT_ALLOWED,
                       CODE_MISPLACED_MATERIAL,
                       CODE_DIRECTORY_NOT_ALLOWED,
                       CODE_ENTRY_NOT_A_FILE)
    GUARD_CODES = (CODE_COPY_CHANGED,
                   CODE_RECORD_DRIFT)
    # Every code this layer can give, guards included: printing them together is
    # what stops a guard being deleted unnoticed, while `STAGES` says which of
    # them a source can be refused with - a guard is never something a caller
    # did, so a reader is never sent looking for it in their own directory.
    REFUSAL_CODES = STOP_CODES + EXCLUSION_CODES
    CODES = REFUSAL_CODES + GUARD_CODES
    STAGES = ('stop', 'exclusion')
    MESSAGES = {
        CODE_PLAN_INVALID: '请求不是本层认识的一次构建',
        CODE_SOURCE_INVALID: '源目录不存在或不是目录',
        CODE_TARGET_INVALID: '目标目录与源目录重了，或落在源目录里面',
        CODE_TARGET_NOT_EMPTY: '目标目录里已经有东西，重建既不合并也不清空',
        CODE_PLAN_STALE: '计划算出来之后源变了，这次构建对着的不是那个计划',
        CODE_SOURCE_IS_A_LINK: '这个路径不是字节所在的地方',
        CODE_SOURCE_IS_A_HARDLINK: '这份字节还有别的名字，而本层看不到是哪一个',
        CODE_ENTRY_TOO_LARGE: '单份文件超过字节上限',
        CODE_TOO_MANY_ENTRIES: '条目数超过上限',
        CODE_NAME_IS_PRIVATE: '这个名字本身是私密记号',
        CODE_EXTENSION_NOT_ALLOWED: '这个扩展名不在允许列表里',
        CODE_MISPLACED_MATERIAL: '扩展名允许，但不允许放在这个目录',
        CODE_DIRECTORY_NOT_ALLOWED: '源目录第一层出现了布局之外的目录',
        CODE_ENTRY_NOT_A_FILE: '材料目录里出现了一个目录',
        CODE_COPY_CHANGED: '写出去的字节与读到的字节不同',
        CODE_RECORD_DRIFT: '记录说的与它自己回读出来的不一致',
    }

    def __init__(self, code, detail=''):
        super().__init__(detail or self.MESSAGES.get(code, code))
        self.code = code
        self.detail = detail

    def __str__(self):
        return '%s（%s）' % (self.MESSAGES.get(self.code, self.code), self.code) \
            if not self.detail else '%s：%s' % (self.code, self.detail)


# ---------------------------------------------------------------------------
# Names
# ---------------------------------------------------------------------------
def _ascii_lower(text):
    """`A`-`Z` and nothing else.  See `_fold` for why that is the whole of it."""
    return ''.join(chr(ord(character) + 32) if 'A' <= character <= 'Z' else character
                   for character in text)


def _fold(name):
    """The form a name is compared in: compatibility-normalised, then ASCII-lowered.

    Both halves earn their place.  Without `NFKC` a name written with full-width
    letters is a different name; without folding, one written in capitals is.
    Neither is a different file on this filesystem, so neither may be a different
    answer here - and the rule is printed in the contract rather than left to
    whichever call site remembers to normalise.

    The fold is `A`-`Z` only, and that is a deliberate limit rather than a
    shortcut.  Python's `str.casefold` and JavaScript's `toLowerCase` disagree
    about a handful of code points (`ß`, `İ`, `Σ`), and each is right by its own
    table - so a rule whose answer depends on which Unicode table a language
    shipped is not one rule, it is two that agree until the day they do not.
    Folding the twenty-six letters by hand is a rule both languages can state
    identically, and everything the fold does not reach is measured by the corpus
    rather than promised in a comment.
    """
    return _ascii_lower(unicodedata.normalize('NFKC', name))


def _tokens(folded):
    """The ASCII words in a name: runs of letters and digits.

    Chinese characters are not letters here, which is what makes them work as
    separators - `raw材料.md` holds the word `raw`, and `drawing材料.png` holds
    the word `drawing` and not the word `raw`.
    """
    return [token for token in re.split(r'[^0-9a-z]+', folded) if token]


def matching_markers(name):
    """Every marker in the vocabulary this name holds, in the order they are asked.

    All of them, not the first one, because a vocabulary where twelve of thirteen
    words never answer is a vocabulary held up by one word: a test can only say
    "this word is load-bearing" if it can see that *this* word is the one that
    fired, and a word that only ever fires alongside another is decoration.
    """
    folded = _fold(name)
    found = []
    for prefix in PRIVATE_PREFIXES:
        if folded.startswith(_fold(prefix)):
            found.append(prefix)
    for suffix in PRIVATE_SUFFIXES:
        if folded.endswith(_fold(suffix)):
            found.append(suffix)
    for token in _tokens(folded):
        if token in PRIVATE_TOKENS and token not in found:
            found.append(token)
    for part in PRIVATE_PARTS:
        if part in folded and part not in found:
            found.append(part)
    return tuple(found)


def private_marker(name):
    """The marker that makes a name private, or `None`.

    Returned rather than reduced to a boolean so that a reader - and the tests -
    can see *which* rule answered.  The marker does not travel into the record:
    what a caller has to change is the name, not the word.
    """
    found = matching_markers(name)
    return found[0] if found else None


def extension_of(name):
    """The extension: everything after the last dot, folded.

    The last one, so that `archive.md.bak` is a backup and not a document.  A
    test that took the first dot would hand this layer the extension the author
    meant rather than the extension that is there - and the two differ exactly
    where it matters.
    """
    head, dot, tail = name.rpartition('.')
    if not dot or not head:
        return ''
    return '.' + _fold(tail)


def placement(name):
    """Where an entry belongs, by the folded name of its directory."""
    folded = _fold(name)
    for directory, extensions in LAYOUT:
        if _fold(directory) == folded:
            return directory, extensions
    return None, ()


def _parts(path):
    normalised = os.path.normpath(path).replace('\\', '/')
    return [part for part in normalised.split('/') if part not in ('', '.')]


def _fold_key(path):
    """A path as comparable components: separators normalised, then folded.

    The separator has to be normalised *before* the split.  `os.path.realpath`
    on Windows hands back backslashes, and a path split on the wrong character
    is a single component - which makes `is_inside` answer `False` for a
    directory that is genuinely nested inside the source.  Measured, not feared:
    the harness caught exactly that, and a target inside the source would have
    been read back as material on the next walk.
    """
    return '/'.join(_fold(part) for part in _parts(path))


def is_inside(root, candidate):
    """Whether `candidate` is `root` or lives under it, compared by component.

    A string prefix test answers yes for `C:\\release-extra` when the root is
    `C:\\release`, and a sibling directory whose name starts the same way is a
    shape this project has already been caught by once.
    """
    root_parts = _fold_key(os.path.realpath(root)).split('/')
    candidate_parts = _fold_key(os.path.realpath(candidate)).split('/')
    if len(candidate_parts) < len(root_parts):
        return False
    return candidate_parts[:len(root_parts)] == root_parts


def _sort_key(path):
    """The order entries are written in: the bytes of the path, not the language."""
    return path.encode('utf-8')


# ---------------------------------------------------------------------------
# Digests
# ---------------------------------------------------------------------------
def _digest_bytes(data):
    return hashlib.sha256(data).hexdigest()


def _canonical(document):
    return json.dumps(document, ensure_ascii=False, sort_keys=True, separators=(',', ':'))


def _digest_of(document):
    return _digest_bytes(_canonical(document).encode('utf-8'))


def digest_of_plan(payload):
    """The plan bound to itself, over its own canonical bytes."""
    return _digest_of({key: value for key, value in payload.items() if key != 'planDigest'})


def digest_of_walk(entries):
    """A tree summarised as paths, sizes and bytes.

    Two claims are made about one build from two directions - what it meant to
    write, and what a second walk finds - and this is the quantity the second is
    reduced to.
    """
    return _digest_of([{'path': entry['path'], 'byteSize': entry['byteSize'],
                        'digest': entry['digest']} for entry in entries])


# ---------------------------------------------------------------------------
# Reading the source
# ---------------------------------------------------------------------------
def _lands_elsewhere(full):
    """Whether this path is not where its bytes are.

    Asked by where the path lands, never by what kind of link it is.  A Windows
    directory junction is not reported by `os.path.islink` (measured: it answers
    `False`) while `os.walk` walks straight into it, so the only question that
    survives both is whether the path resolves to itself.
    """
    landed = os.path.realpath(full)
    return os.path.normcase(landed) != os.path.normcase(os.path.abspath(full))


def _stop_if_linked(full, relative):
    if _lands_elsewhere(full):
        raise ReleaseAllowlistError(CODE_SOURCE_IS_A_LINK,
                                    '`%s` 落点在 `%s`' % (relative, os.path.realpath(full)))
    count = os.lstat(full).st_nlink
    if count > 1:
        # Not a link this filesystem reports as one: `os.path.islink` answers
        # `False` for a hardlink, and so does the landing test, because a
        # hardlink *is* the file.  What it is not is alone - these bytes have
        # another name, and whether that name is inside or outside the source is
        # exactly what this layer cannot see.  Copying them would publish bytes
        # that somebody else can still change through their own name.
        raise ReleaseAllowlistError(CODE_SOURCE_IS_A_HARDLINK,
                                    '`%s` 的引用计数是 %d' % (relative, count))


def _refused(relative, code):
    return {'path': relative, 'code': code}


def _extension_refusal(name, extensions):
    extension = extension_of(name)
    if extension not in ALLOWED_EXTENSIONS:
        return CODE_EXTENSION_NOT_ALLOWED
    if extension not in extensions:
        return CODE_MISPLACED_MATERIAL
    return None


class _Collector(object):
    """The two lists, plus the one bound that has to hold while they fill."""

    def __init__(self):
        self.copies, self.refused = [], []

    def add_copy(self, entry):
        self.copies.append(entry)
        self._check()

    def add_refusal(self, relative, code):
        self.refused.append(_refused(relative, code))
        self._check()

    def _check(self):
        if len(self.copies) + len(self.refused) > MAX_ENTRIES:
            # Checked as the walk goes rather than after it: reading five hundred
            # files in order to then announce that there are too many would be
            # work nobody asked for, and the bound is about how large a source
            # this layer is willing to rebuild from at all.
            raise ReleaseAllowlistError(CODE_TOO_MANY_ENTRIES,
                                        '条目与排除合计已超过上限 %d' % MAX_ENTRIES)


def _inspect_file(full, relative, directory, extensions, collector):
    """One file: a copy, or an exclusion, or a reason to stop."""
    _stop_if_linked(full, relative)
    name = os.path.basename(full)
    marker = private_marker(name)
    if marker is not None:
        collector.add_refusal(relative, CODE_NAME_IS_PRIVATE)
        return
    if os.path.isdir(full):
        # A directory sitting where a material belongs.  It is not descended
        # into: the layout has no third level, and walking one would be reading
        # a tree nobody declared.
        collector.add_refusal(relative, CODE_ENTRY_NOT_A_FILE)
        return
    if not os.path.isfile(full):
        collector.add_refusal(relative, CODE_ENTRY_NOT_A_FILE)
        return
    refusal = _extension_refusal(name, extensions)
    if refusal is not None:
        collector.add_refusal(relative, refusal)
        return
    size = os.path.getsize(full)
    if size > MAX_FILE_BYTES:
        raise ReleaseAllowlistError(CODE_ENTRY_TOO_LARGE,
                                    '`%s` 有 %d 字节，上限 %d' % (relative, size, MAX_FILE_BYTES))
    with open(full, 'rb') as handle:
        data = handle.read(MAX_FILE_BYTES + 1)
    if len(data) > MAX_FILE_BYTES:
        # Read with a ceiling one byte above the limit, so that a file which grew
        # between the stat and the read is refused rather than quietly truncated.
        raise ReleaseAllowlistError(CODE_ENTRY_TOO_LARGE,
                                    '`%s` 读到的字节超过上限 %d' % (relative, MAX_FILE_BYTES))
    kind = KIND_OF_DIRECTORY[directory]
    collector.add_copy({'path': relative, 'kind': kind, 'byteSize': len(data),
                        'digest': _digest_bytes(data)})


def _inspect_directory(full, name, collector):
    """A directory directly under the source root: descended into, or an exclusion.

    Only the first level of directories is the layout.  A junction reaches here
    because `os.path.isdir` says yes and `os.path.islink` is not asked - which is
    the point: it is refused by where it lands, a question that has an answer for
    a junction and for a symbolic link alike.
    """
    _stop_if_linked(full, name)
    if private_marker(name) is not None:
        collector.add_refusal(name, CODE_NAME_IS_PRIVATE)
        return
    directory, extensions = placement(name)
    if directory is None:
        collector.add_refusal(name, CODE_DIRECTORY_NOT_ALLOWED)
        return
    for child in sorted(os.listdir(full), key=_sort_key):
        _inspect_file(os.path.join(full, child), '%s/%s' % (directory, child),
                      directory, extensions, collector)


def _walk_source(source):
    """Every entry of the source, sorted: what would be copied, what would not."""
    collector = _Collector()
    for name in sorted(os.listdir(source), key=_sort_key):
        full = os.path.join(source, name)
        if os.path.isdir(full):
            _inspect_directory(full, name, collector)
        else:
            _inspect_file(full, name, '', (), collector)
    collector.copies.sort(key=lambda entry: _sort_key(entry['path']))
    collector.refused.sort(key=lambda item: (_sort_key(item['path']), item['code']))
    return collector.copies, collector.refused


def _counts(copies, refused):
    """The tallies a plan carries: one per kind, plus the two totals.

    Counted from the copies rather than accumulated while walking, because a
    tally kept beside a list is a second answer to a question the list already
    answers - and the two are only ever compared after they have drifted.
    """
    counts = {'copyCount': len(copies),
              'byteCount': sum(entry['byteSize'] for entry in copies),
              'refusedCount': len(refused)}
    counts.update(('%sCount' % kind,
                   sum(1 for entry in copies if entry['kind'] == kind))
                  for kind in ENTRY_KINDS)
    return {key: counts[key] for key in COUNT_KEYS}


def _plan_payload(copies, refused):
    payload = {'schemaVersion': 1, 'allowlistVersion': ALLOWLIST_VERSION,
               'copies': copies, 'refused': refused, 'counts': _counts(copies, refused)}
    payload['planDigest'] = digest_of_plan(payload)
    return payload


def plan_entries(files):
    """Read-only plan from already verified ordinary-file size/digest metadata.

    This does not authorize publication: metadata cannot attest file identity,
    links or the bytes themselves. A later disk ``plan``/``build`` must rewalk the
    exact safe source package and compare its plan digest before writing output.
    """
    if type(files) is not list:
        raise ReleaseAllowlistError(CODE_PLAN_INVALID)
    groups, root_files, seen = {}, {}, set()
    for item in files:
        if type(item) is not dict or set(item) != {'path', 'byteSize', 'digest'}:
            raise ReleaseAllowlistError(CODE_PLAN_INVALID)
        path, size, digest = item['path'], item['byteSize'], item['digest']
        if (type(path) is not str or not path or '\\' in path or '\x00' in path
                or ':' in path or path.startswith('/') or path in seen
                or type(size) is not int or size < 0 or type(digest) is not str
                or re.fullmatch(r'[0-9a-f]{64}', digest) is None):
            raise ReleaseAllowlistError(CODE_PLAN_INVALID)
        parts = path.split('/')
        if len(parts) not in (1, 2) or any(part in ('', '.', '..') for part in parts):
            raise ReleaseAllowlistError(CODE_PLAN_INVALID)
        seen.add(path)
        if len(parts) == 1:
            root_files[path] = item
        else:
            groups.setdefault(parts[0], {})[parts[1]] = item
    if set(root_files) & set(groups):
        raise ReleaseAllowlistError(CODE_PLAN_INVALID)
    collector = _Collector()
    for name in sorted(set(root_files) | set(groups), key=_sort_key):
        if name in groups:
            if private_marker(name) is not None:
                collector.add_refusal(name, CODE_NAME_IS_PRIVATE)
                continue
            directory, extensions = placement(name)
            if directory is None:
                collector.add_refusal(name, CODE_DIRECTORY_NOT_ALLOWED)
                continue
            for child in sorted(groups[name], key=_sort_key):
                item = groups[name][child]
                relative = '%s/%s' % (directory, child)
                if private_marker(child) is not None:
                    collector.add_refusal(relative, CODE_NAME_IS_PRIVATE)
                    continue
                refusal = _extension_refusal(child, extensions)
                if refusal is not None:
                    collector.add_refusal(relative, refusal)
                    continue
                if item['byteSize'] > MAX_FILE_BYTES:
                    raise ReleaseAllowlistError(CODE_ENTRY_TOO_LARGE)
                collector.add_copy({'path': relative, 'kind': KIND_OF_DIRECTORY[directory],
                                    'byteSize': item['byteSize'], 'digest': item['digest']})
        else:
            if private_marker(name) is not None:
                collector.add_refusal(name, CODE_NAME_IS_PRIVATE)
                continue
            refusal = _extension_refusal(name, ())
            collector.add_refusal(name, refusal)
    collector.copies.sort(key=lambda entry: _sort_key(entry['path']))
    collector.refused.sort(key=lambda item: (_sort_key(item['path']), item['code']))
    return _plan_payload(collector.copies, collector.refused)


def _check_target_path(target):
    """Reject redirected destinations, including missing children of junctions."""
    current = os.path.abspath(target)
    while True:
        try:
            info = os.lstat(current)
        except FileNotFoundError:
            pass
        except OSError:
            raise ReleaseAllowlistError(CODE_TARGET_INVALID, '无法核实目标路径') from None
        else:
            if (stat.S_ISLNK(info.st_mode)
                    or getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
                raise ReleaseAllowlistError(CODE_TARGET_INVALID, '目标路径包含链接或重解析点')
        parent = os.path.dirname(current)
        if parent == current:
            break
        current = parent
    if _lands_elsewhere(target):
        raise ReleaseAllowlistError(CODE_TARGET_INVALID, '目标路径发生重定向')


def _checked_roots(source_root, target_root):
    if type(source_root) is not str or type(target_root) is not str \
            or not source_root or not target_root:
        raise ReleaseAllowlistError(CODE_PLAN_INVALID, '源与目标都必须是路径')
    source = os.path.abspath(source_root)
    target = os.path.abspath(target_root)
    if not os.path.isdir(source):
        raise ReleaseAllowlistError(CODE_SOURCE_INVALID, '`%s` 不是目录' % source_root)
    _check_target_path(target)
    if _fold_key(source) == _fold_key(target) or is_inside(source, target):
        # A target inside the source would be read back as material on the next
        # walk: the builder would be publishing its own output.
        raise ReleaseAllowlistError(CODE_TARGET_INVALID,
                                    '目标 `%s` 落在源 `%s` 里面' % (target_root, source_root))
    return source, target


def plan(source_root, target_root):
    """What a build would copy and what it would leave behind.  Writes nothing.

    Read-only on purpose, and stated as a property rather than a hope: the
    acceptance runs this over a source and compares the tree before and after,
    because a planning step that quietly touched the source would make every
    later comparison be about a tree that no longer exists.
    """
    source, _target = _checked_roots(source_root, target_root)
    copies, refused = _walk_source(source)
    return _plan_payload(copies, refused)


def _target_state(target):
    _check_target_path(target)
    if not os.path.exists(target):
        return 'absent'
    if not os.path.isdir(target):
        raise ReleaseAllowlistError(CODE_TARGET_INVALID, '`%s` 已经是一个文件' % target)
    return 'empty' if not os.listdir(target) else 'occupied'


def build(source_root, target_root, plan_digest):
    """Carry out the plan, then read the result back.

    The plan is recomputed rather than trusted, and compared with the digest the
    caller confirmed: a build that acted on the range it was *told* about would
    publish whatever the source became in the meantime, and the caller would have
    confirmed a list nobody built.
    """
    if type(plan_digest) is not str or len(plan_digest) != DIGEST_LENGTH:
        raise ReleaseAllowlistError(CODE_PLAN_INVALID, '构建必须带上它确认过的计划摘要')
    source, target = _checked_roots(source_root, target_root)
    fresh = plan(source, target)
    if fresh['planDigest'] != plan_digest:
        raise ReleaseAllowlistError(CODE_PLAN_STALE,
                                    '计划摘要现在是 %s，调用方确认的是 %s'
                                    % (fresh['planDigest'][:16], plan_digest[:16]))
    if _target_state(target) == 'occupied':
        # Neither merged nor cleared.  Merging would leave entries no rule in
        # this run ever saw; clearing would make this layer responsible for
        # deleting whatever else was there.  Staging a fresh directory is T07.4's
        # business, and refusing is the only honest answer this layer can give
        # about a directory it did not create.
        raise ReleaseAllowlistError(CODE_TARGET_NOT_EMPTY,
                                    '`%s` 里已经有 %d 个条目'
                                    % (target_root, len(os.listdir(target))))

    directories = sorted({entry['path'].split('/')[0] for entry in fresh['copies']})
    os.makedirs(target, exist_ok=True)
    _check_target_path(target)
    for directory in directories:
        destination_directory = os.path.join(target, directory)
        _check_target_path(destination_directory)
        os.makedirs(destination_directory, exist_ok=True)
    for entry in fresh['copies']:
        origin = os.path.join(source, *entry['path'].split('/'))
        destination = os.path.join(target, *entry['path'].split('/'))
        with open(origin, 'rb') as handle:
            data = handle.read()
        _check_target_path(destination)
        with open(destination, 'wb') as handle:
            handle.write(data)
        with open(destination, 'rb') as handle:
            written = handle.read()
        if _digest_bytes(written) != entry['digest'] or len(written) != entry['byteSize']:
            raise ReleaseAllowlistError(CODE_COPY_CHANGED,
                                        '`%s` 写出 %d 字节，读到 %d 字节'
                                        % (entry['path'], len(written), entry['byteSize']))

    landed = _walk_target(target)
    if digest_of_walk(landed) != digest_of_walk(fresh['copies']):
        # The account and the directory are two claims about one build, made from
        # two directions; a build whose own record disagrees with its own output
        # cannot be summarised by either.
        raise ReleaseAllowlistError(CODE_RECORD_DRIFT,
                                    '记录说 %d 份，回读得到 %d 份'
                                    % (len(fresh['copies']), len(landed)))
    return {
        'schemaVersion': 1,
        'allowlistVersion': ALLOWLIST_VERSION,
        'planDigest': fresh['planDigest'],
        'copied': fresh['copies'],
        'refused': fresh['refused'],
        'counts': fresh['counts'],
        'targetEntryCount': len(landed),
        'targetDigest': digest_of_walk(landed),
    }


def _walk_target(target):
    """What is actually in the target, read a second time by this layer."""
    found = []
    for directory in sorted(os.listdir(target), key=_sort_key):
        full = os.path.join(target, directory)
        if not os.path.isdir(full):
            continue
        for name in sorted(os.listdir(full), key=_sort_key):
            leaf = os.path.join(full, name)
            if not os.path.isfile(leaf):
                continue
            with open(leaf, 'rb') as handle:
                data = handle.read()
            found.append({'path': '%s/%s' % (directory, name), 'kind': None,
                          'byteSize': len(data), 'digest': _digest_bytes(data)})
    found.sort(key=lambda entry: _sort_key(entry['path']))
    return found


def contract():
    """The vocabulary of this layer, for the cross-language pin."""
    return {
        'schemaVersion': 1,
        'allowlistVersion': ALLOWLIST_VERSION,
        'layout': [{'directory': directory, 'extensions': list(extensions)}
                   for directory, extensions in LAYOUT],
        'allowedExtensions': list(ALLOWED_EXTENSIONS),
        'privateTokens': list(PRIVATE_TOKENS),
        'privateParts': list(PRIVATE_PARTS),
        'privatePrefixes': list(PRIVATE_PREFIXES),
        'privateSuffixes': list(PRIVATE_SUFFIXES),
        'planKeys': list(PLAN_KEYS),
        'copyKeys': list(COPY_KEYS),
        'refusedKeys': list(REFUSED_KEYS),
        'countKeys': list(COUNT_KEYS),
        'recordKeys': list(RECORD_KEYS),
        'stopCodes': list(ReleaseAllowlistError.STOP_CODES),
        'exclusionCodes': list(ReleaseAllowlistError.EXCLUSION_CODES),
        'guardCodes': list(ReleaseAllowlistError.GUARD_CODES),
        'codes': list(ReleaseAllowlistError.CODES),
        # Which of those codes a caller can be refused at.  Printed for the same
        # reason the guards are: so that "a guard is not a stage" is a line in
        # the pin rather than a convention in one language.
        'stages': list(ReleaseAllowlistError.STAGES),
        'messages': {code: ReleaseAllowlistError.MESSAGES[code]
                     for code in ReleaseAllowlistError.CODES},
        # The rules a language could get wrong quietly, printed rather than left
        # in whichever library happened to be used.
        'nameRule': 'nfkc-then-ascii-lowercase',
        'markerRule': 'ascii-marker-is-a-whole-word-chinese-marker-is-a-substring',
        'extensionRule': 'last-dot',
        'pathOrder': 'utf8-bytes',
        'maxEntries': MAX_ENTRIES,
        'maxFileBytes': MAX_FILE_BYTES,
    }

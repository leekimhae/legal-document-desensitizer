"""The harness for the atomic release publisher (T07.4).

    python tools/review/atomic_release_harness.py contract
    python tools/review/atomic_release_harness.py sweep [--json]
    python tools/review/atomic_release_harness.py names
    python tools/review/atomic_release_harness.py state   --root <dir>
    python tools/review/atomic_release_harness.py publish --root <dir> --release <id> --work <dir>
    python tools/review/atomic_release_harness.py crash   --root <dir> --release <id> --work <dir>

`sweep` materialises the corpus from the checked-in fixture, drives the engine
over it, and then asks the filesystem the same questions a second time with the
code written in this file - its own fold, its own extension rule, its own walk of
a version, its own check that a version is whole.  A rule that only exists in the
module it is testing is a rule that agrees with itself; the whole point of this
board's claim is that a reader who never reads the manifest still gets the right
release, and only a second reader can say that.

**The interruption is a killed process, not a raised exception.**  Each of the
layer's eight checkpoints is exercised by spawning *this file* as a child that
publishes a second release into an area that already has a first one current, and
calls `os._exit(70)` at the point named in `T074_CHECKPOINT`.  An exception would
run the interpreter's unwinding, the context managers and the `finally` blocks of
whatever was on the stack; a process that ends without unwinding does not.  Only
the second kind is what a power cut does, and only the second kind can be
measured by looking at the disk afterwards.

A guard raised by the engine is caught and *named* rather than folded into a
return value or allowed to become a crash: a guard says the module contradicted
itself, so the sweep records which guard fired and carries on.  A harness that
died on it would report `harness-crash`, which is a measurement of the harness
rather than of the guard, and a reader would go looking in the corpus for a fault
that is not there.

Nothing written here is an implementation of a rule the engine also implements
*as code*: the vocabulary (which layout, which names, which keys) is read from
the engine's own contract, and everything else is derived.  That is the same
split the two boards below this one use, and the reason the cross-language pin
and this harness can disagree with the engine in three different ways.
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import traceback
import unicodedata
import uuid

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(REPO, 'python-core'))
sys.dont_write_bytecode = True

from desensitizer_core.publish import agent_index as ai  # noqa: E402
from desensitizer_core.publish import atomic_release as ar  # noqa: E402
from desensitizer_core.publish import release_allowlist as ra  # noqa: E402
from desensitizer_core.publish import safe_markdown as sm  # noqa: E402

BASE = os.path.join(REPO, '.runtime', 't074-harness')
FIXTURE = os.path.join(REPO, 'tests', 'product', 'fixtures', 'atomic-release-cases.json')

ENTRY_CHECKPOINT = 'T074_CHECKPOINT'
EXIT_KILLED = 70
EXCLUDED_BYTES = '# 这份笔记不进发布。\n'.encode('utf-8')


# ---------------------------------------------------------------------------
# A second implementation of the name rules
#
# Written out again on purpose.  It shares the *vocabulary* - which layout, which
# extensions - and nothing else.  The engine folds with `unicodedata.normalize`
# then a hand-written `A`-`Z` pass; this folds the same way and that is the rule
# the layer below already printed as `nameRule`.  What it does not share is the
# code that decides placement, extension or a version number's acceptability, so
# a rule that drifted would drift in one place and be caught here.
# ---------------------------------------------------------------------------
def own_fold(name):
    return ''.join(chr(ord(character) + 32) if 'A' <= character <= 'Z' else character
                   for character in unicodedata.normalize('NFKC', name))


def own_extension(name):
    """Everything after the last dot, folded, and nothing when there is no head."""
    dot = name.rfind('.')
    if dot <= 0:
        return ''
    return '.' + own_fold(name[dot + 1:])


def own_placement(directory, layout):
    """The extensions a directory holds, or `None` when the layout has no such name."""
    folded = own_fold(directory)
    for entry in layout:
        if own_fold(entry['directory']) == folded:
            return list(entry['extensions'])
    return None


def own_release_id_refusal(release_id, limits):
    """Whether this layer would make a directory for the number, and why not.

    The same rule, spelled out a second time: one path component, ASCII only, no
    leading dot, not a device name, not longer than the declared bound.  The
    device names are here for the reason the engine gives: on Windows a rename
    onto `CON` does not create a directory.
    """
    if release_id == '':
        return 'empty'
    if len(release_id) > limits['releaseIdMaxLength']:
        return 'too-long'
    if release_id[0] == '.':
        return 'leading-dot'
    for character in release_id:
        if not (character.isascii() and (character.isalnum() or character in '._-')):
            return 'character'
    stem = release_id.split('.')[0].upper()
    if stem in ('CON', 'PRN', 'AUX', 'NUL'):
        return 'device'
    if len(stem) == 4 and stem[:3] in ('COM', 'LPT') and stem[3] in '123456789':
        return 'device'
    return None


def own_uuid_shape(text):
    """Whether a staging suffix is a UUID, checked here rather than by `uuid`."""
    parts = text.split('-')
    if [len(part) for part in parts] != [8, 4, 4, 4, 12]:
        return False
    return all(character in '0123456789abcdefABCDEF' for part in parts for character in part)


def own_entries(directory, contract):
    """Every file a version holds, and every reason one of them is not a version.

    The layout question, asked without the engine: one level of directory that
    the layout names, then files inside it whose extension that directory holds,
    plus the two documents that are not material.  `manifest.json` is skipped
    because it *describes* the tree and cannot be one of the things it describes.
    """
    layout = contract['layout']
    root_files = set(contract['rootFiles'])
    manifest_name = contract['manifestName']
    entries, problems = [], []
    for name in sorted(os.listdir(directory), key=lambda text: text.encode('utf-8')):
        full = os.path.join(directory, name)
        if os.path.isdir(full):
            extensions = own_placement(name, layout)
            if extensions is None:
                problems.append((name, 'directory-outside-layout'))
                continue
            for child in sorted(os.listdir(full), key=lambda text: text.encode('utf-8')):
                relative = '%s/%s' % (name, child)
                if os.path.isdir(os.path.join(full, child)):
                    problems.append((relative, 'directory-in-material'))
                elif own_extension(child) not in extensions:
                    problems.append((relative, 'extension-not-allowed'))
                else:
                    entries.append(_describe(os.path.join(full, child), relative))
        elif name == manifest_name:
            continue
        elif name in root_files:
            entries.append(_describe(full, name))
        else:
            problems.append((name, 'file-outside-layout'))
    entries.sort(key=lambda entry: entry['path'].encode('utf-8'))
    problems.sort(key=lambda item: item[0].encode('utf-8'))
    return entries, problems


def _describe(full, relative):
    with open(full, 'rb') as handle:
        data = handle.read()
    return {'path': relative, 'byteSize': len(data), 'digest': hashlib.sha256(data).hexdigest()}


def own_content_digest(entries):
    """A tree reduced to one quantity: paths, sizes and bytes, canonically."""
    payload = [{'path': entry['path'], 'byteSize': entry['byteSize'], 'digest': entry['digest']}
               for entry in entries]
    text = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def own_utf16_key(text):
    """The order the other language gets from its own string comparison.

    Written out rather than described, because this is the one rule of the three
    that *looks* like the same answer: both orders are sorted, and the manifest
    would be a sorted list either way.  Only a pair of names the two rules
    disagree about can tell them apart, and the corpus holds one.
    """
    return text.encode('utf-16-be')


def own_visible(name):
    """A name a reader can see, with the characters that print as nothing named.

    Two of the names in this corpus are a private-use character and a character
    outside the basic plane.  Written raw into a log line they are blank and a
    reader would take the check for broken; written as code points they are the
    evidence they are supposed to be.
    """
    return ''.join(character if character.isascii() and character.isprintable()
                   else 'U+%04X' % ord(character) for character in name)


def short(code):
    """A code without its prefix, for details a reader has to fit on one line."""
    return code.replace('SENSITIVE_PUBLISH_', '')


def redact(text):
    """A detail with this machine taken out of it.

    The engine's own sentences name where a path landed, and that *is* the
    evidence - but the evidence has to be relative to the corpus.  A measurement
    carrying the absolute path of the review machine is a leak dressed as an
    explanation, and the check that forbids one would then be the thing it cannot
    see.
    """
    return str(text).replace(BASE, '<runtime>').replace(REPO, '<repo>').replace('\\', '/')


# ---------------------------------------------------------------------------
# Looking at a release area
# ---------------------------------------------------------------------------
def read_bytes(path):
    with open(path, 'rb') as handle:
        return handle.read()


def write_bytes(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as handle:
        handle.write(data)


def try_read_bytes(path):
    try:
        return read_bytes(path)
    except OSError:
        return None


def try_listdir(path):
    try:
        return sorted(os.listdir(path))
    except OSError:
        return []


def snapshot(root):
    """Every file under a tree: relative path and content digest, and nothing else.

    Deliberately without sizes or times: two runs a second apart differ in mtime,
    and a check that called that a change would be reporting the clock.
    """
    found = {}
    if not os.path.isdir(root):
        return found
    for directory, _children, files in os.walk(root):
        for name in files:
            full = os.path.join(directory, name)
            found[os.path.relpath(full, root).replace('\\', '/')] = \
                hashlib.sha256(read_bytes(full)).hexdigest()
    return found


def version_facts(directory, release_id, contract):
    """One version on disk: is it whole, and by which of this file's own rules."""
    raw = try_read_bytes(os.path.join(directory, contract['manifestName']))
    document = None
    if raw is not None:
        try:
            document = json.loads(raw.decode('utf-8'))
        except (ValueError, UnicodeDecodeError):
            document = None
    entries, problems = own_entries(directory, contract)
    facts = {'releaseId': release_id,
             'manifestDigest': None if raw is None else hashlib.sha256(raw).hexdigest(),
             'entryCount': len(entries),
             'treeDigest': own_content_digest(entries),
             'whole': False, 'why': 'no-manifest'}
    if document is not None:
        if type(document) is not dict or set(document) != set(contract['manifestKeys']):
            facts['why'] = 'manifest-not-ours'
        elif document.get('releaseId') != release_id:
            facts['why'] = 'manifest-not-ours'
        elif problems:
            facts['why'] = 'layout:%s' % problems[0][1]
        elif facts['treeDigest'] != document.get('contentDigest'):
            facts['why'] = 'bytes-do-not-match-the-manifest'
        else:
            facts['why'] = None
            facts['whole'] = True
    return facts


def look(root, contract):
    """A release area, enumerated here, with no call into the engine.

    Everything the sweep claims about an interrupted publish is claimed against
    this function, and this function only reads directories.
    """
    parent = os.path.dirname(root)
    versions_dir = os.path.join(root, contract['versionsDirectory'])
    versions = []
    if os.path.isdir(versions_dir):
        for name in try_listdir(versions_dir):
            full = os.path.join(versions_dir, name)
            if os.path.isdir(full):
                versions.append(version_facts(full, name, contract))
    pointer_raw = try_read_bytes(os.path.join(root, contract['pointerName']))
    pointer = None
    if pointer_raw is not None:
        try:
            pointer = json.loads(pointer_raw.decode('utf-8'))
        except (ValueError, UnicodeDecodeError):
            pointer = None
    standing = []
    if type(pointer) is dict:
        for entry in versions:
            if entry['releaseId'] == pointer.get('releaseId') \
                    and entry['manifestDigest'] == pointer.get('manifestSha256') \
                    and entry['whole']:
                standing.append(entry['releaseId'])
    prefix = contract['stagingPrefix'] + root_scope(root) + '-'
    staging = [name for name in try_listdir(parent)
               if name.startswith(prefix)
               and own_uuid_shape(name[len(prefix):])]
    return {
        'rootDigest': hashlib.sha256(json.dumps(snapshot(root), sort_keys=True,
                                                ensure_ascii=False).encode('utf-8')).hexdigest(),
        'installed': sorted(snapshot(root)),
        'pointerPresent': pointer_raw is not None,
        'pointerByteSize': 0 if pointer_raw is None else len(pointer_raw),
        'pointerEndsWithNewline': bool(pointer_raw) and pointer_raw.endswith(b'\n'),
        'pointerReadable': type(pointer) is dict,
        'pointerReleaseId': pointer.get('releaseId') if type(pointer) is dict else None,
        'pointerStandsBehind': standing,
        'versions': versions,
        'wholeVersions': [entry['releaseId'] for entry in versions if entry['whole']],
        'staging': staging,
        'stagingInsideRoot': [name for name in try_listdir(root)
                              if name.startswith(contract['stagingPrefix'])],
        'journalPresent': os.path.exists(scoped_journal(root, contract)),
        'journal': read_json_or_none(scoped_journal(root, contract)),
        'journalStray': os.path.exists(scoped_journal(root, contract) + '.next'),
        'strays': [name for name in contract['rootStrays']
                   if os.path.exists(os.path.join(root, name))],
        # The ledger is *beside* the root and never inside it, so it is read here
        # as well as checked separately: a history that leaked into the folder the
        # Agent is granted would be a name that folder's policy does not list.
        'ledgerPresent': os.path.exists(scoped_ledger(root, contract)),
        'ledger': read_json_or_none(scoped_ledger(root, contract)),
        'ledgerStray': os.path.exists(scoped_ledger(root, contract) + '.next'),
        'ledgerInsideRoot': [name for name in try_listdir(root)
                             if name.startswith(contract['ledgerName'][:-5])],
    }


def root_scope(root):
    canonical = os.path.normcase(os.path.realpath(root)).replace('\\', '/')
    return hashlib.sha256(canonical.encode('utf-8')).hexdigest()


def scoped_journal(root, contract):
    return os.path.join(os.path.dirname(root),
                        contract['journalName'][:-5] + '-' + root_scope(root) + '.json')


def scoped_ledger(root, contract):
    """The ledger's name for one root, derived here rather than asked for.

    Scoped by the root the same way the journal is, and read from beside the root:
    the point of the ledger is that the folder a reader is granted does not contain
    it, so a harness that looked for it *inside* the root would find nothing and
    call that a pass.
    """
    return os.path.join(os.path.dirname(root),
                        contract['ledgerName'][:-5] + '-' + root_scope(root) + '.json')


def read_json_or_none(path):
    raw = try_read_bytes(path)
    if raw is None:
        return None
    try:
        return json.loads(raw.decode('utf-8'))
    except (ValueError, UnicodeDecodeError):
        return None


def pointer_is_honest(seen):
    """Whether the live pointer names a version that is whole on the same disk.

    The one invariant every interruption has to leave standing: the pointer is
    either not there yet, or it names a version this file has itself checked
    byte for byte.  A picture of a pointer that names something absent, or names
    a version whose bytes disagree with its own manifest, is the failure this
    layer exists to make impossible.
    """
    if not seen['pointerPresent']:
        return True, 'no pointer yet'
    if not seen['pointerReadable']:
        return False, 'the pointer is %d bytes and is not a document' % seen['pointerByteSize']
    if not seen['pointerStandsBehind']:
        return False, 'the pointer names `%s`, and that is not whole here' % seen['pointerReleaseId']
    return True, 'the pointer names `%s`, which is whole' % seen['pointerReleaseId']


# ---------------------------------------------------------------------------
# The corpus, and the seam T07.4 leaves open
# ---------------------------------------------------------------------------
def read_fixture():
    with open(FIXTURE, 'rb') as handle:
        return json.loads(handle.read().decode('utf-8'))


def release_in(fixture, release_id):
    for release in fixture['releases']:
        if release['releaseId'] == release_id:
            return release
    raise SystemExit('the fixture declares no release `%s`' % release_id)


def cut_spans(text, findings):
    """The safe text, rebuilt from the report by cutting the intervals it names.

    T07.1 records *intervals* rather than replacement strings, which is what makes
    a second party able to rebuild the same text and compare it: a report of what
    was removed is checkable, a report of what was written is a second copy.
    """
    spans = sorted((span for finding in findings for span in finding['removals']),
                   key=lambda item: item['start'])
    pieces, cursor = [], 0
    for span in spans:
        pieces.append(text[cursor:span['start']])
        cursor = span['end']
    pieces.append(text[cursor:])
    return ''.join(pieces)


def source_for(work, release, fixture):
    """The tree T07.3 rebuilds: written by T07.1, and described for T07.2.

    Three boards in three steps, because a publish of a directory this file made
    up would be a publish of nothing: the material has to come out of the safe
    markdown board, be carried by the allowlist board, and be described by the
    index board before there is anything to decide the *timing* of.
    """
    source = os.path.join(work, 'src-%s' % release['releaseId'])
    document_id = release['documentId']
    markdown = '%s\n\n%s\n' % (release['heading'], release['body'])
    report = sm.sanitize([{'documentId': document_id,
                           'path': 'versions/%s/documents/%s.md' % (release['releaseId'],
                                                                    document_id),
                           'markdown': markdown}], release['releaseId'])
    safe = cut_spans(markdown, report['documents'][0]['findings'])
    write_bytes(os.path.join(source, 'documents', '%s.md' % document_id), safe.encode('utf-8'))
    write_bytes(os.path.join(source, 'assets', fixture['assetName']),
                bytes.fromhex(fixture['assetHex']))
    # The two names whose order is decided differently by the two rules a language
    # could use for a path: UTF-8 bytes, which is what the contract prints, and
    # UTF-16 code units, which is what a naive sort in the other language uses.
    for name in fixture['orderNames']:
        write_bytes(os.path.join(source, 'assets', name), bytes.fromhex(fixture['assetHex']))
    # A name the allowlist refuses, so that the release and the tree it was built
    # from are genuinely different trees: a publisher that copied its input would
    # still satisfy every count in this corpus.
    write_bytes(os.path.join(source, fixture['excludedName']), EXCLUDED_BYTES)
    plan = ra.plan(source, os.path.join(work, 'no-such-target'))
    return {'source': source, 'markdown': markdown, 'safe': safe, 'report': report, 'plan': plan,
            'documentId': document_id,
            'provenance': {'sourcePlanDigest': plan['planDigest'], 'indexDigest': None,
                           'reportDigest': report['reportDigest']}}


def _note_entry_paths(version):
    """The paths the version's own note lists, taken from its `entry:` fact lines.

    `None` when there is no note or it carries no facts block - which is a reading
    of "this is not the document T07.2 writes", not a value to compare with.
    """
    raw = try_read_bytes(os.path.join(version, ai.BOUNDARY_FILES[0][0]))
    if raw is None:
        return None
    try:
        lines = raw.decode('utf-8').replace('\r\n', '\n').split('\n')
    except UnicodeDecodeError:
        return None
    try:
        start = lines.index(ai.FACTS_OPEN)
        end = lines.index(ai.FACTS_CLOSE)
    except ValueError:
        return None
    found = [line[len('entry: '):].split(' ')[0]
             for line in lines[start + 1:end] if line.startswith('entry: ')]
    return sorted(found)


def _files_of_version(version):
    """Every file of a published version, release-relative, in byte order."""
    found = []
    for name in sorted(os.listdir(version), key=_byte_key):
        full = os.path.join(version, name)
        if os.path.isdir(full):
            found.extend('%s/%s' % (name, child)
                         for child in sorted(os.listdir(full), key=_byte_key))
        else:
            found.append(name)
    return found


def _byte_key(text):
    return text.encode('utf-8')


def publish_release(root, release, work, hook=None):
    """One whole publish, with the candidate filled by the two boards below.

    `provenance` is filled in *during* the fill: what the index of a candidate is
    cannot be known before the candidate exists, and a provenance recorded after
    the fact would be a note about a release rather than a claim about one.
    """
    context = source_for(work, release, fixture_of())
    provenance = context['provenance']
    holder = {}
    plan_digest = context['plan']['planDigest']

    def fill(staging):
        holder['build'] = ra.build(context['source'], staging, plan_digest)
        # The version's two non-material documents, written in the one order that
        # works: the safety report is part of the tree the index describes.
        documents = ai.write_version_documents(staging, context['report'])
        holder['index'] = documents['payload']
        provenance['indexDigest'] = documents['payload']['indexDigest']

    outcome = ar.publish(root, release['releaseId'], fill, provenance, checkpoint=hook)
    outcome['build'] = holder['build']
    outcome['index'] = holder['index']
    outcome['context'] = context
    return outcome


_FIXTURE = {}


def fixture_of():
    """The fixture, read once per process."""
    if not _FIXTURE:
        _FIXTURE.update(read_fixture())
    return _FIXTURE


# ---------------------------------------------------------------------------
# The sweep
# ---------------------------------------------------------------------------
class Sweep(object):
    def __init__(self):
        self.fixture = read_fixture()
        self.contract = ar.contract()
        self.checks = []
        self.guards = []
        self.measurements = {}

    def record(self, identifier, ok, detail):
        self.checks.append({'id': identifier, 'ok': bool(ok), 'detail': str(detail)[:400]})

    def note_guard(self, code, where):
        if code not in self.guards:
            self.guards.append(code)

    def catch(self, where, action, fallback, expect_guard=False):
        """Run `action`, naming a guard or a crash rather than becoming one.

        `expect_guard` is for the one scenario that *deliberately* makes the layer
        contradict itself: a guard raised there is the measurement, so it must not
        also be counted as a guard the sweep tripped over without knowing why.
        """
        try:
            return action()
        except ar.AtomicReleaseError as error:
            if error.code in ar.AtomicReleaseError.GUARD_CODES:
                if not expect_guard:
                    self.note_guard(error.code, where)
                return dict(fallback, guard=error.code, detail=redact(error.detail))
            return dict(fallback, stop=error.code, detail=redact(error.detail))
        except Exception:
            return dict(fallback, crashed=traceback.format_exc().strip().splitlines()[-1])

    @staticmethod
    def stopped(outcome):
        """Whether an action was refused, guarded or crashed - anything but done."""
        return 'stop' in outcome or 'guard' in outcome or 'crashed' in outcome

    @staticmethod
    def why(outcome):
        return outcome.get('guard') or outcome.get('stop') or outcome.get('crashed')

    def seeded(self, identifier, root, releases, work, hook=None):
        """Seed an area with one or more releases, or report the scenario as unrunnable.

        A scenario whose precondition did not hold has to say so in one line rather
        than crash: several of them delete a pointer by name afterwards, and a
        scenario that got as far as `FileNotFoundError` would be reported as a
        harness fault - which is exactly the misattribution this whole board is
        written to avoid.
        """
        for release in releases:
            outcome = self.catch('seed', lambda: publish_release(root, release, work, hook), {})
            if self.stopped(outcome):
                self.record(identifier, False,
                            '语料没能播出 `%s`：%s' % (release['releaseId'], self.why(outcome)))
                return False
        return True

    # -- one publish, observed at every point it can be interrupted ----------
    def scenario_publish(self):
        case = os.path.join(BASE, 's1')
        shutil.rmtree(case, ignore_errors=True)
        os.makedirs(case)
        root, work = os.path.join(case, 'agent'), os.path.join(case, 'work')
        os.makedirs(root)
        contract = self.contract
        observations = []

        def hook(name):
            # Facts that only exist while the publish is *at* this point: by the
            # time the run is over the staging directory has been renamed away, so
            # "where the candidate is" has to be read here or not at all.
            observation = {'name': name, 'area': look(root, contract),
                           'snap': snapshot(root), 'extra': {}}
            if observation['area']['staging']:
                staged = os.path.join(case, observation['area']['staging'][0])
                try:
                    observation['extra'] = {
                        'sibling': os.path.dirname(staged) == case,
                        'inside': ar.is_inside(root, staged),
                        'sameVolume': os.stat(staged).st_dev == os.stat(root).st_dev,
                    }
                except OSError:
                    observation['extra'] = {}
            observations.append(observation)

        release = self.fixture['releases'][0]
        outcome = self.catch('publish', lambda: publish_release(root, release, work, hook),
                             {'stage': 'crashed'})
        if self.stopped(outcome):
            self.record('the-first-release-is-published-at-all', False,
                        '发布没有跑完：%s' % self.why(outcome))
            return None
        self.record('the-first-release-is-published-at-all', True,
                    '一次发布经过 %d 个检查点，落到版本 `%s`，%d 个条目 %d 字节'
                    % (len(observations), outcome['releaseId'], outcome['entryCount'],
                       outcome['byteCount']))

        seen = {observation['name']: observation for observation in observations}
        visited = [observation['name'] for observation in observations]
        self.record('every-checkpoint-is-one-the-contract-prints',
                    visited == list(ar.CHECKPOINTS),
                    '一次发布经过 %d 个检查点：%s' % (len(visited), '、'.join(visited)))

        staged = seen.get('staging-created', {}).get('extra') or {}
        self.record('the-candidate-is-a-sibling-of-the-root-on-the-same-volume',
                    bool(staged.get('sibling') and not staged.get('inside')
                         and staged.get('sameVolume')),
                    '暂存区是 `%s`（与发布根同级=%s、被发布根包含=%s、与发布根同一个卷=%s）'
                    % (self._staging_name(seen, 'staging-created'), staged.get('sibling'),
                       staged.get('inside'), staged.get('sameVolume')))

        filled = seen.get('candidate-filled', {}).get('area')
        prepared = seen.get('candidate-prepared', {}).get('area')
        committed = seen.get('version-committed', {}).get('area')
        self.record('nothing-is-created-inside-the-version-directory-until-the-rename',
                    bool(filled and prepared and committed
                         and not filled['versions'] and not prepared['versions']
                         and [entry['releaseId'] for entry in committed['versions']]
                         == [release['releaseId']]),
                    '候选填完与校验完时 `versions/` 里有 %d/%d 个版本，重命名之后有 %d 个'
                    % (len(filled['versions']) if filled else -1,
                       len(prepared['versions']) if prepared else -1,
                       len(committed['versions']) if committed else -1))

        honest = []
        for observation in observations:
            sentence = pointer_is_honest(observation['area'])
            honest.append('%s=%s' % (observation['name'],
                                     observation['area']['pointerReleaseId'] or '无'))
            if not sentence[0]:
                honest.append('!!%s' % sentence[1])
        self.record('the-live-pointer-is-at-every-point-absent-or-whole',
                    all(pointer_is_honest(observation['area'])[0] for observation in observations),
                    '八处检查点上指针的读数：%s（每一处要么没有指针，要么指向一个完整的版本）'
                    % '；'.join(honest))

        written = seen.get('pointer-written', {}).get('area')
        switched = seen.get('pointer-switched', {}).get('area')
        self.record('the-pointer-is-written-beside-its-name-and-replaced-in-one-step',
                    bool(written and switched
                         and not written['pointerPresent']
                         and not switched['stagingInsideRoot']
                         and switched['pointerPresent']),
                    '写完同伴文件时指针还不在（`%s.next` 在），切换之后指针在而同伴不在；'
                    '指针 %d 字节、以换行结束=%s'
                    % (contract['pointerName'], switched['pointerByteSize']
                       if switched else -1,
                       switched['pointerEndsWithNewline'] if switched else None))

        instructions = try_read_bytes(os.path.join(root, contract['rootInstructionsName']))
        text = '' if instructions is None else instructions.decode('utf-8')
        named = [release['releaseId'] for release in self.fixture['releases']
                 if release['releaseId'] in text]
        self.record('the-note-in-the-root-names-no-version',
                    instructions is not None and not named
                    and contract['pointerName'] in text,
                    '根目录的 `%s` 有 %d 字节，提到指针 %s，提到 %d 个版本号'
                    % (contract['rootInstructionsName'], len(text or ''),
                       contract['pointerName'] in text, len(named)))

        installed = set(seen['done']['area']['installed']) if 'done' in seen else set()
        strays = [name for name in contract['rootStrays'] if name in installed]
        expected = {entry['path'] for entry in outcome['build']['copied']} \
            | set(contract['rootFiles']) | {contract['manifestName']}
        version_prefix = '%s/%s/' % (contract['versionsDirectory'], release['releaseId'])
        present = {path[len(version_prefix):] for path in installed if path.startswith(version_prefix)}
        self.record('the-release-holds-what-the-allowlist-carried-and-not-the-source',
                    present == expected and not strays
                    and self.fixture['excludedName'] not in present,
                    '版本里有 %d 个条目：清单里的 %d 份材料加 %s；被拒的 `%s` %s在版本里，'
                    '根目录没有遗留同伴文件（%d 个）'
                    % (len(present), len(outcome['build']['copied']),
                       '、'.join('`%s`' % name for name in contract['rootFiles']),
                       self.fixture['excludedName'],
                       '' if self.fixture['excludedName'] in present else '不', len(strays)))

        self.record('the-published-release-is-what-the-index-board-reads',
                    self._reads_back(root, release, outcome, contract),
                    self._reads_back_detail)

        shape = self._shape_of(root, contract)
        self.record('the-three-documents-carry-the-keys-the-contract-prints', shape[0], shape[1])
        self.record('the-manifest-lists-its-entries-in-the-order-the-contract-prints',
                    self._order_holds(root, release, contract),
                    self._order_detail)
        # Read here rather than after the scenarios that try to publish the same
        # number twice: "a publish that ran to completion leaves an area with no
        # findings" is a claim about a clean publish, and an area a later scenario
        # deliberately half-wrote is not one.
        state = ar.inspect(root)
        self.record('a-publish-that-ran-to-completion-leaves-an-area-with-no-findings',
                    state['consistent'] and state['issues'] == [],
                    '自检说：%d 个版本、%d 个暂存名、%d 个半成品、问题 %d 条'
                    % (len(state['versions']), len(state['staging']), len(state['strays']),
                       len(state['issues'])))
        return root

    _reads_back_detail = ''
    _order_detail = ''

    def _order_holds(self, root, release, contract):
        """Whether the manifest's entry order is the one the contract prints."""
        version = os.path.join(root, contract['versionsDirectory'], release['releaseId'])
        manifest = read_json_or_none(os.path.join(version, contract['manifestName'])) or {}
        listed = [entry['path'] for entry in manifest.get('entries', [])]
        by_bytes = sorted(listed, key=lambda path: path.encode('utf-8'))
        pair = ['assets/%s' % name for name in self.fixture['orderNames'] if
                'assets/%s' % name in listed]
        flips = (len(pair) == 2
                 and sorted(pair, key=lambda path: path.encode('utf-8'))
                 == list(reversed(sorted(pair, key=own_utf16_key))))
        self._order_detail = (
            '清单里 %d 个条目按 `%s` 的字节序排；`%s` 与 `%s` 这两个名字若改按码元排会前后互换，'
            '所以这条顺序不是两种规则都同意的那一种'
            % (len(listed), contract['pathOrder'],
               own_visible(pair[0].split('/')[-1]) if pair else '（缺）',
               own_visible(pair[1].split('/')[-1]) if pair else '（缺）'))
        return listed == by_bytes and flips

    def _reads_back(self, root, release, outcome, contract):
        """T07.2 is handed the published version and asked what it can read.

        Two halves, because the publisher writes one file the index cannot know
        about: the index is built while the candidate is being filled, and the
        manifest is written after it, by the step that decides the candidate is a
        release.  The manifest is therefore a document *about* the version - the
        same category as the version's own note and its report - and the version's
        note lists the material and not its own record.  Measured rather than
        argued: the difference between the note that ships and one rebuilt from the
        tree has to be exactly that one file.

        The note is read as the note it is - Markdown with a facts block - and the
        listing is taken from its `entry:` lines.  Reading it as JSON would be this
        harness asserting the shape it was asked to stop asserting.
        """
        version = os.path.join(root, contract['versionsDirectory'], release['releaseId'])
        # Both names from the boards that write them rather than typed in here.
        note = _note_entry_paths(version)
        try:
            index, _instructions = ai.build_index(version, outcome['context']['report'])
        except ai.AgentIndexError as error:
            self._reads_back_detail = '上一板拒绝读回已发布的版本：%s：%s' % (error.code,
                                                                      redact(error.detail))
            return False
        carried = sorted(entry['path'] for entry in outcome['build']['copied'])
        rebuilt = sorted(entry['path'] for entry in index['entries'])
        on_disk = sorted(_files_of_version(version))
        boundary = ai.BOUNDARY_FILES[0][0]
        # A version is written in three moments, and "the index agrees with the
        # tree" is three statements rather than one.  The index that ships lists
        # the material and the report - the report first, because the index
        # describes a directory the report is already standing in.  The manifest
        # is added afterwards by the release layer, from its own walk, so a rebuild
        # of the committed version lists exactly one more line.  And the boundary
        # document is skipped by the walk by name, so no rebuild ever lists it and
        # the shipped version holds exactly one file the index does not name.  A
        # single equality would have said "something is off" without saying which
        # moment was wrong.
        shipped = sorted(set(carried) | {ai.SAFETY_REPORT_NAME})
        after_commit = sorted(set(shipped) | {contract['manifestName']})
        whole_version = sorted(set(after_commit) | {boundary})
        ok = note is not None and note == shipped and rebuilt == after_commit \
            and on_disk == whole_version
        self._reads_back_detail = \
            ('上一板重读已发布的版本：说明书的 %d 条 entry 行与允许清单搬过去的 %d 份材料'
             '加脱敏报告%s；提交后再走一遍，索引多出的恰好是发布层后写的 `%s`；'
             '整份版本的 %d 个文件里，索引不列的只有按名字跳过的 `%s`'
             % (len(note or []), len(carried), '逐条相同' if note == shipped else '对不上',
                contract['manifestName'], len(on_disk), boundary))
        return ok

    def _shape_of(self, root, contract):
        """The documents this layer writes, as documents with fixed keys.

        The pointer is checked against the bytes on disk as well as against its key
        tuple: `manifestSha256` is the one claim it makes about the release, so a
        pointer that parses but names a digest no manifest on disk has is a document
        this layer could not have written - which is what the schema pin refuses and
        what a key-tuple check alone would believe.
        """
        pointer = read_json_or_none(os.path.join(root, contract['pointerName']))
        journal = read_json_or_none(scoped_journal(root, contract))
        ledger = read_json_or_none(scoped_ledger(root, contract))
        versions_dir = os.path.join(root, contract['versionsDirectory'])
        version = try_listdir(versions_dir)
        manifest_file = os.path.join(versions_dir, version[0], contract['manifestName']) \
            if version else None
        manifest = read_json_or_none(manifest_file) if manifest_file else None
        problems = []
        for name, document, keys in (('指针', pointer, contract['pointerKeys']),
                                     ('清单', manifest, contract['manifestKeys']),
                                     ('日志', journal, contract['journalKeys'])):
            if type(document) is not dict or set(document) != set(keys):
                problems.append('%s的键不是 %d 个' % (name, len(keys)))
        if ledger is not None and (type(ledger) is not dict
                                   or set(ledger) != set(contract['ledgerKeys'])):
            problems.append('台账的键不是 %d 个' % len(contract['ledgerKeys']))
        if type(pointer) is dict and manifest_file is not None:
            raw = try_read_bytes(manifest_file)
            if raw is None or hashlib.sha256(raw).hexdigest() != pointer.get('manifestSha256'):
                problems.append('指针里的清单摘要不是盘上那份清单的')
        return not problems, ('指针 %d 个键、清单 %d 个键、日志 %d 个键（停在 %s）、台账 %s，%s'
                              % (len(contract['pointerKeys']), len(contract['manifestKeys']),
                                 len(contract['journalKeys']),
                                 (journal or {}).get('state'),
                                 ('%d 条记录' % len(ledger['entries']))
                                 if type(ledger) is dict and type(ledger.get('entries')) is list
                                 else '（无）',
                                 '；'.join(problems) or '逐条相符'))

    def _staging_name(self, seen, checkpoint):
        entry = seen.get(checkpoint)
        area = entry['area'] if entry else None
        return area['staging'][0] if area and area['staging'] else '（没有）'

    # -- a second release, and a number that is taken ------------------------
    def scenario_second(self, root):
        case = os.path.dirname(root)
        work = os.path.join(case, 'work')
        contract = self.contract
        first, second = self.fixture['releases'][0], self.fixture['releases'][1]
        before = snapshot(root)
        outcome = self.catch('publish-2', lambda: publish_release(root, second, work, None),
                             {'stage': 'refused'})
        if self.stopped(outcome):
            self.record('a-second-release-is-published-beside-the-first', False,
                        '第二次发布没有跑完：%s' % self.why(outcome))
            return
        after = snapshot(root)
        # Only what was there before can be *rewritten*: the second version is
        # added, and an added file is not a change to the first one.
        touched = sorted(path for path in before if before[path] != after.get(path))
        added = sorted(path for path in after if path not in before)
        self.record('publishing-beside-the-first-release-does-not-rewrite-one-byte-of-it',
                    touched == [contract['pointerName']],
                    '第二次发布添了 %d 个文件，改动了 %d 个（%s）；上一版的 %d 个文件逐字节未变'
                    % (len(added),
                       len(touched), '、'.join('`%s`' % path for path in touched) or '（无）',
                       len(before) - 1))
        # The relation between two versions moved off the pointer and into the
        # ledger, so the claim is made in two places: the pointer must not carry it
        # (it is the one file the Agent is allowed to read, and the policy lists
        # exactly which names are in it), and the ledger - which is *not* in the
        # folder the Agent is granted - must carry it exactly.
        seen = look(root, contract)
        pointer_now = read_json_or_none(os.path.join(root, contract['pointerName'])) or {}
        self.record('the-pointer-carries-no-relation-between-versions',
                    sorted(pointer_now) == sorted(contract['pointerKeys'])
                    and 'previousReleaseId' not in pointer_now,
                    '指针只有 %s 三个键，没有记「上一版」——那份关系在台账里'
                    % '、'.join('`%s`' % key for key in sorted(pointer_now)))
        entries = ((seen['ledger'] or {}).get('entries') or [])
        last = entries[-1] if entries else {}
        self.record('the-ledger-remembers-where-the-release-came-from',
                    outcome['previousReleaseId'] == first['releaseId']
                    and last.get('kind') == ar.LEDGER_KIND_PUBLISHED
                    and last.get('releaseId') == second['releaseId']
                    and last.get('previousReleaseId') == first['releaseId']
                    and last.get('manifestDigest') == outcome['manifestDigest']
                    and seen['ledgerInsideRoot'] == [],
                    '台账新添的一条是 %s `%s`（上一版 `%s`），清单摘要与本次发布逐位相同；'
                    '盘上 %d 个版本，被授予的目录里没有台账（%d 个同名文件）'
                    % (last.get('kind'), last.get('releaseId'), last.get('previousReleaseId'),
                       len(seen['versions']), len(seen['ledgerInsideRoot'])))

        # Publishing the same number twice, and the same number in another case.
        taken = self.catch('publish-twice',
                           lambda: publish_release(root, first, work, None), {'stage': 'refused'})
        twice_ok = (taken.get('stop') == ar.CODE_VERSION_EXISTS
                    and not look(root, contract)['staging']
                    and snapshot(root) == after)
        self.record('a-number-that-is-taken-is-refused-having-written-nothing', twice_ok,
                    '重发 `%s` 得到 %s，暂存区剩 %d 个候选，整棵树 %s'
                    % (first['releaseId'], short(taken.get('stop') or taken.get('guard')
                                                 or taken.get('crashed') or '没有拒绝'),
                       len(look(root, contract)['staging']),
                       '一个字节都没变' if snapshot(root) == after else '变了'))

        # The same number in another case.  Asked of `begin` rather than of
        # `publish`, because the board below refuses an upper-cased release id
        # before this layer is reached at all (`releaseId` is required to be a v4
        # UUID) - and the question here is which directory this *filesystem* would
        # hand the rename to, which is the reason the check happens before a
        # candidate is built.
        upper = first['releaseId'].upper()
        cased = self.catch('begin-cased', lambda: ar.begin(root, upper), {'stage': 'refused'})
        self.record('the-same-number-in-another-case-is-the-same-number',
                    cased.get('stop') == ar.CODE_VERSION_EXISTS
                    and not look(root, contract)['staging'],
                    '拿 `%s` 去开一次发布，得到 %s，暂存区剩 %d 个候选'
                    % (upper, short(cased.get('stop') or cased.get('guard')
                                    or cased.get('crashed') or '没有拒绝'),
                       len(look(root, contract)['staging'])))

        pointer_before = try_read_bytes(os.path.join(root, contract['pointerName']))
        again = self.catch('switch-current', lambda: ar.switch(root, second['releaseId']),
                           {'stage': 'refused'})
        self.record('switching-to-the-version-that-is-already-current-changes-nothing',
                    again.get('stop') == ar.CODE_ALREADY_CURRENT
                    and try_read_bytes(os.path.join(root, contract['pointerName'])) == pointer_before,
                    '对当前版本再切一次得到 %s，指针字节%s'
                    % (short(again.get('stop') or again.get('guard') or again.get('crashed')
                             or '没有拒绝'),
                       '未变' if try_read_bytes(os.path.join(root, contract['pointerName']))
                       == pointer_before else '变了'))

    # -- an interruption, made by killing a process --------------------------
    def scenario_crash(self):
        contract = self.contract
        first, second = self.fixture['releases'][0], self.fixture['releases'][1]
        whole, left_open, recovered = [], [], []
        for checkpoint in contract['checkpoints']:
            case = os.path.join(BASE, 's3', checkpoint)
            shutil.rmtree(case, ignore_errors=True)
            os.makedirs(case)
            root, work = os.path.join(case, 'agent'), os.path.join(case, 'work')
            os.makedirs(root)
            if not self.seeded('a-release-can-be-seeded-to-interrupt', root, [first], work):
                return
            before = snapshot(root)
            previous_prefix = '%s/%s/' % (contract['versionsDirectory'], first['releaseId'])
            previous = {path: digest for path, digest in before.items()
                        if path.startswith(previous_prefix)}
            environment = dict(os.environ)
            environment[ENTRY_CHECKPOINT] = checkpoint
            child = subprocess.run([sys.executable, os.path.abspath(__file__), 'crash',
                                    '--root', root, '--release', second['releaseId'],
                                    '--work', work],
                                   env=environment, capture_output=True, timeout=180)
            if child.returncode != EXIT_KILLED:
                self.record('the-child-dies-at-the-point-it-was-told-to', False,
                            '在 %s 处子进程的退出码是 %d，尾部输出 %s'
                            % (checkpoint, child.returncode,
                               redact(child.stderr.decode('utf-8', 'replace').strip()[-160:])))
                return
            interrupted = look(root, contract)
            honest, _sentence = pointer_is_honest(interrupted)
            whole.append((checkpoint, honest, interrupted['pointerReleaseId']))
            settled = snapshot(root)
            untouched = all(settled.get(path) == digest for path, digest in previous.items())
            left_open.append((checkpoint, untouched, len(interrupted['staging']),
                              len(interrupted['versions']),
                              interrupted['pointerReleaseId'], len(previous)))
            outcome = self.catch('recover', lambda: ar.recover(root), {'stage': 'refused'})
            after = look(root, contract)
            ok_pointer, sentence_after = pointer_is_honest(after)
            recovered.append((checkpoint, outcome, after, ok_pointer, sentence_after,
                              snapshot(root)))

        self.record('the-child-dies-at-the-point-it-was-told-to', len(whole) == len(contract['checkpoints']),
                    '%d 个检查点各杀了一个进程，退出码是 %d' % (len(whole), EXIT_KILLED))
        self.record('an-interruption-leaves-the-pointer-absent-or-pointing-at-a-whole-version',
                    all(entry[1] for entry in whole),
                    '八处检查点上指针的完整性：%s'
                    % '、'.join('%s=%s' % (entry[0], '完整' if entry[1] else '不完整')
                               for entry in whole))
        named = {entry[2] for entry in whole if entry[2] is not None}
        self.record('an-interruption-leaves-the-pointer-either-the-old-release-or-the-new-one',
                    named <= {first['releaseId'], second['releaseId']},
                    '八处检查点上指针指向：%s（只可能是上一版或已完整就位的新版）'
                    % '、'.join('%s=%s' % (entry[0], entry[2] or '无') for entry in whole))
        self.record('an-interruption-does-not-put-a-candidate-inside-the-release-root',
                    all(not entry[2]['stagingInsideRoot'] for entry in recovered),
                    '八处中断之后发布根里都没有暂存目录；候选留在发布根的父目录里'
                    '（各为 %s 个），它们是发布根的兄弟，由恢复删掉'
                    % '/'.join(str(entry[2]) for entry in left_open))
        self.record('an-interruption-leaves-the-previous-release-byte-for-byte',
                    all(entry[1] for entry in left_open),
                    '中断之后上一版的 %d 个文件在 %d/%d 处逐字节未变'
                    % (left_open[0][5], sum(1 for entry in left_open if entry[1]),
                       len(left_open)))

        with_stop = [name for name, outcome, _a, _p, _s, _snap in recovered
                     if self.stopped(outcome)]
        self.record('recovery-puts-the-interrupted-area-back-into-a-state-a-reader-can-live-with',
                    not with_stop and all(entry[3] and not entry[2]['staging']
                                          and not entry[2]['strays'] and not entry[2]['journalStray']
                                          for entry in recovered),
                    '八个检查点恢复之后：没有候选、没有半成品、指针各自指向 %s'
                    % '、'.join('`%s`' % (entry[2]['pointerReleaseId']) for entry in recovered))

        idempotent = []
        for checkpoint, _outcome, _after, _ok, _sentence, snap in recovered:
            case = os.path.join(BASE, 's3', checkpoint)
            root = os.path.join(case, 'agent')
            second_pass = self.catch('recover-twice', lambda: ar.recover(root), {'stage': 'refused'})
            idempotent.append(not self.stopped(second_pass) and snapshot(root) == snap)
        self.record('recovery-changes-nothing-the-second-time', all(idempotent),
                    '第二次恢复在 %d/%d 个检查点上让整棵树逐字节不变'
                    % (sum(1 for entry in idempotent if entry), len(idempotent)))

        unreferenced = []
        for checkpoint, outcome, after, _ok, _sentence, _snap in recovered:
            if checkpoint in ('version-committed', 'pointer-written'):
                unreferenced.append('%s:%s' % (checkpoint, ','.join(entry['releaseId']
                                                                    for entry in after['versions']
                                                                    if entry['releaseId']
                                                                    != after['pointerReleaseId'])))
        self.record('a-version-that-was-committed-but-not-pointed-at-is-kept-and-not-deleted',
                    all(entry.split(':', 1)[1] == second['releaseId'] for entry in unreferenced),
                    '版本已就位而指针未换的那两处，恢复之后仍留着未受引用的 `%s`'
                    % second['releaseId'])

    # -- abstention --------------------------------------------------------
    def scenario_abstention(self):
        contract = self.contract
        first, second = self.fixture['releases'][0], self.fixture['releases'][1]

        case = os.path.join(BASE, 's4')
        shutil.rmtree(case, ignore_errors=True)
        os.makedirs(case)
        root, work = os.path.join(case, 'agent'), os.path.join(case, 'work')
        os.makedirs(root)
        if not self.seeded('two-releases-can-be-seeded-to-recover-around',
                           root, [first, second], work):
            return
        os.remove(os.path.join(root, contract['pointerName']))
        before = snapshot(root)
        two = self.catch('recover-two', lambda: ar.recover(root), {})
        self.record('recovery-refuses-to-guess-between-two-candidates',
                    two.get('stop') == ar.CODE_POINTER_DANGLING and snapshot(root) == before,
                    '两个版本都在、指针不在时恢复得到 %s，整棵树 %s'
                    % (short(two.get('stop') or two.get('guard') or two.get('crashed')
                             or '没有拒绝'),
                       '一个字节都没改' if snapshot(root) == before else '被改动了'))

        one_case = os.path.join(BASE, 's4-one')
        shutil.rmtree(one_case, ignore_errors=True)
        os.makedirs(one_case)
        one_root, one_work = os.path.join(one_case, 'agent'), os.path.join(one_case, 'work')
        os.makedirs(one_root)
        if not self.seeded('one-release-can-be-seeded-to-recover-for',
                           one_root, [first], one_work):
            return
        os.remove(os.path.join(one_root, contract['pointerName']))
        single = self.catch('recover-one', lambda: ar.recover(one_root), {})
        one_after = look(one_root, contract)
        self.record('recovery-repairs-the-pointer-when-there-is-exactly-one-candidate',
                    single.get('pointerRepaired') is True
                    and single.get('actions', [None])[0] == '%s:%s'
                    % (ar.ACTION_REPAIRED_POINTER, first['releaseId'])
                    and one_after['pointerStandsBehind'] == [first['releaseId']],
                    '盘上只有 `%s` 时恢复的动作是 %s，之后指针指向 %s'
                    % (first['releaseId'], '、'.join(single.get('actions') or ['（没有动作）']),
                       one_after['pointerReleaseId']))

        edited_case = os.path.join(BASE, 's4-edited')
        shutil.rmtree(edited_case, ignore_errors=True)
        os.makedirs(edited_case)
        edited_root, edited_work = os.path.join(edited_case, 'agent'), \
            os.path.join(edited_case, 'work')
        os.makedirs(edited_root)
        if not self.seeded('a-release-can-be-seeded-to-edit-after-publication',
                           edited_root, [first], edited_work):
            return
        material = os.path.join(edited_root, contract['versionsDirectory'], first['releaseId'],
                                'documents', '%s.md' % first['documentId'])
        write_bytes(material, read_bytes(material) + b'\n<!-- edited after publication -->\n')
        before = snapshot(edited_root)
        edited = self.catch('recover-edited', lambda: ar.recover(edited_root), {})
        self.record('recovery-does-not-route-around-a-version-edited-after-publication',
                    edited.get('stop') == ar.CODE_POINTER_DANGLING
                    and snapshot(edited_root) == before,
                    '把已发布版本的正文改了一个字节（清单没动）之后恢复得到 %s，树 %s'
                    % (short(edited.get('stop') or edited.get('guard') or edited.get('crashed')
                             or '没有拒绝'),
                       '未被改动' if snapshot(edited_root) == before else '被改动了'))

        journal_case = os.path.join(BASE, 's4-journal')
        shutil.rmtree(journal_case, ignore_errors=True)
        os.makedirs(journal_case)
        journal_root = os.path.join(journal_case, 'agent')
        os.makedirs(journal_root)
        journal = scoped_journal(journal_root, contract)
        write_bytes(journal, b'{ this is not a document\n')
        before = snapshot(journal_root)
        broken = self.catch('recover-journal', lambda: ar.recover(journal_root), {})
        self.record('recovery-refuses-a-journal-it-cannot-read-and-keeps-the-disk',
                    broken.get('stop') == ar.CODE_JOURNAL_INVALID
                    and snapshot(journal_root) == before
                    and read_bytes(journal) == b'{ this is not a document\n',
                    '日志是一段坏字节时恢复得到 %s，发布区 %d 个文件与日志本身都原样'
                    % (short(broken.get('stop') or broken.get('guard') or broken.get('crashed')
                             or '没有拒绝'), len(before)))

    # -- going back ---------------------------------------------------------
    def scenario_rollback(self):
        contract = self.contract
        first, second = self.fixture['releases'][0], self.fixture['releases'][1]
        case = os.path.join(BASE, 's5')
        shutil.rmtree(case, ignore_errors=True)
        os.makedirs(case)
        root, work = os.path.join(case, 'agent'), os.path.join(case, 'work')
        os.makedirs(root)
        if not self.seeded('two-releases-can-be-seeded-to-go-back-between',
                           root, [first, second], work):
            return
        before = snapshot(root)
        ledger_before = read_json_or_none(scoped_ledger(root, contract))
        outcome = self.catch('rollback', lambda: ar.rollback(root, to=first['releaseId']), {})
        after = snapshot(root)
        ledger_after = read_json_or_none(scoped_ledger(root, contract))
        changed = sorted(path for path in set(before) | set(after)
                         if before.get(path) != after.get(path))
        self.record('going-back-changes-one-file-and-no-version',
                    changed == [contract['pointerName']]
                    and outcome.get('releaseId') == first['releaseId']
                    and outcome.get('previousReleaseId') == second['releaseId'],
                    '回退改动了 %d 个文件（%s），两个版本 %d 个文件一个都没动'
                    % (len(changed), '、'.join('`%s`' % path for path in changed) or '（无）',
                       len(before) - 1))

        # A rollback with no target is refused rather than guessed.  "The previous
        # release" is a question about history, and a switch takes a version: an
        # implementation that inferred one would be answering a question it was not
        # asked, from a record it does not own.
        notold = self.catch('rollback-no-target', lambda: ar.rollback(root), {})
        self.record('going-back-without-naming-a-version-is-refused',
                    notold.get('stop') == ar.CODE_RELEASE_ID_INVALID
                    and snapshot(root) == after,
                    '不点名版本的回退得到 %s，树%s'
                    % (short(notold.get('stop') or notold.get('guard') or notold.get('crashed')
                             or '没有拒绝'),
                       '未变' if snapshot(root) == after else '被改动了'))

        # Both ends of the move are recorded, and the ledger grew by exactly one
        # entry.  One entry rather than "at least one" on purpose: a rollback that
        # rewrote the ledger instead of appending to it would still pass every check
        # about where the pointer points.
        was = (ledger_before or {}).get('entries') or []
        now = (ledger_after or {}).get('entries') or []
        grew = now[len(was):]
        self.record('going-back-appends-both-ends-to-the-ledger',
                    len(now) == len(was) + 1 and len(grew) == 1
                    and grew[0].get('kind') == ar.LEDGER_KIND_ROLLED_BACK
                    and grew[0].get('releaseId') == first['releaseId']
                    and grew[0].get('previousReleaseId') == second['releaseId'],
                    '台账从 %d 条增到 %d 条，新的一条是 %s：`%s` ← `%s`'
                    % (len(was), len(now), grew[0].get('kind') if grew else '（无）',
                       grew[0].get('releaseId') if grew else '（无）',
                       grew[0].get('previousReleaseId') if grew else '（无）'))

        # The release left behind is still there and still whole - the *point* of
        # never overwriting it.  Proved by naming it again rather than by reading a
        # field back: if that version had been deleted or damaged, this second move
        # could not complete, and "the field says it is fine" would not notice.
        again = self.catch('rollback-forward',
                           lambda: ar.rollback(root, to=second['releaseId']), {})
        still_there = look(root, contract)
        self.record('the-release-left-behind-is-still-available-to-go-back-to',
                    again.get('releaseId') == second['releaseId']
                    and again.get('previousReleaseId') == first['releaseId']
                    and sorted(still_there['wholeVersions'])
                    == sorted([first['releaseId'], second['releaseId']]),
                    '从 `%s` 再点名回到 `%s`；盘上 %d 个版本都仍然完整（%s）'
                    % (first['releaseId'], again.get('releaseId'),
                       len(still_there['wholeVersions']),
                       '、'.join('`%s`' % name for name in sorted(still_there['wholeVersions']))))

        before = snapshot(root)
        absent = self.catch('rollback-absent', lambda: ar.rollback(root, to='9f3a-absent'), {})
        self.record('going-back-to-a-version-that-is-not-there-is-refused-and-writes-nothing',
                    absent.get('stop') == ar.CODE_NO_VERSION and snapshot(root) == before,
                    '回退到一个不在盘上的编号得到 %s，树%s'
                    % (short(absent.get('stop') or absent.get('guard') or absent.get('crashed')
                             or '没有拒绝'),
                       '未变' if snapshot(root) == before else '被改动了'))

    # -- the other language gets asked the same questions --------------------
    def scenario_names(self):
        contract = self.contract
        layout = contract['layout']
        limits = {'releaseIdMaxLength': contract['releaseIdMaxLength']}
        answers = []
        for entry in self.fixture['names']:
            _directory, extensions = ar._placement(entry['directory'])
            answers.append({'name': entry['name'], 'directory': entry['directory'],
                            'extension': ar._extension_of(entry['name']),
                            'ownExtension': own_extension(entry['name']),
                            'canonicalDirectory': entry['canonicalDirectory'],
                            'ownDirectory': (own_placement(entry['directory'], layout)
                                             and entry['directory']) or None,
                            'engineExtensions': list(extensions),
                            'ownExtensions': own_placement(entry['directory'], layout),
                            'declared': entry['extension']})
        disagreeing = [answer for answer in answers
                       if answer['extension'] != answer['ownExtension']
                       or answer['engineExtensions'] != (answer['ownExtensions'] or [])]
        self.record('the-name-rules-answer-the-battery-the-corpus-declares-not-disagreeing',
                    not disagreeing,
                    '%d 个名字：扩展名与所在目录的实测答案与本文件第二遍实现逐条相同'
                    % len(answers))

        numbers = []
        for entry in self.fixture['releaseIds']:
            try:
                ar._checked_release_id(entry['releaseId'])
                engine = None
            except ar.AtomicReleaseError as error:
                engine = error.code
            own = own_release_id_refusal(entry['releaseId'], limits)
            numbers.append({'releaseId': entry['releaseId'], 'engine': engine,
                            'own': own, 'declared': entry['refused']})
        wrong = [entry for entry in numbers
                 if (entry['engine'] == ar.CODE_RELEASE_ID_INVALID) != bool(entry['own'])]
        self.record('the-version-number-rule-answers-the-battery-the-corpus-declares-not-disagreeing',
                    not wrong,
                    '%d 个版本号形状：本层的接受/拒绝与本文件第二遍实现逐条相同（拒了 %d 个）'
                    % (len(numbers), sum(1 for entry in numbers if entry['own'])))
        self.measurements['names'] = answers
        self.measurements['releaseIds'] = numbers

    # -- reading ------------------------------------------------------------
    def scenario_inspect(self, root):
        """`inspect` against a second enumeration, and nothing about consistency.

        This scenario runs on an area some earlier scenario has deliberately
        half-written, so the claim here is narrowly that the report and the
        hand-written walk see the same thing - a report that agreed with itself
        about an area it had never looked at would pass any test of consistency.
        """
        contract = self.contract
        report = ar.inspect(root)
        dumped = json.dumps(report, ensure_ascii=False, sort_keys=True)
        leaks = [needle for needle in (BASE, REPO, BASE[:2]) if needle in dumped]
        self.record('the-inspection-names-no-path-from-this-machine', not leaks,
                    '报告有 %d 字节，含 %d 个本机路径片段，提到 %d 个版本、%d 个暂存名'
                    % (len(dumped), len(leaks), len(report['versions']), len(report['staging'])))
        seen = look(root, contract)
        agreed = (sorted(entry['releaseId'] for entry in report['versions'])
                  == sorted(entry['releaseId'] for entry in seen['versions'])
                  and report['staging'] == seen['staging']
                  and report['strays'] == seen['strays']
                  and report['current'] == read_json_or_none(os.path.join(
                      root, contract['pointerName'])))
        self.record('the-inspection-agrees-with-a-second-enumeration-of-the-same-area', agreed,
                    '报告与逐层列举都说：版本 %s、暂存 %s、半成品 %s；报告说一致=%s、问题 %d 条'
                    % ('、'.join(entry['releaseId'][:8] for entry in report['versions']) or '无',
                       len(report['staging']), len(report['strays']), report['consistent'],
                       len(report['issues'])))

    # -- the one clause this layer can only trip over itself ------------------
    def scenario_guards(self):
        """Both guards, each asked for and asked *not* for.

        The candidate-drift guard says the manifest validated a moment ago is not
        the manifest on disk now, and it is the one a caller can reach - by
        arranging for the candidate to move between the two moments.  The
        pointer-drift guard says the bytes written were not the bytes read back,
        and nothing a caller can do produces that; the only way to meet it is to
        make it fire.  So the path here runs all the way through `switch`, which is
        where the second guard lives, and both halves of each question are
        measured: a run nobody interfered with gets all the way to a current
        version, and a run with one byte added to the manifest is refused *by
        name*.  A check that only proved the second half would pass on an engine
        whose guard fires always, which is a different bug with the same colour.
        """
        contract = self.contract
        release = self.fixture['releases'][0]
        case = os.path.join(BASE, 's6')
        shutil.rmtree(case, ignore_errors=True)
        verdicts = {}
        for label, tamper in (('untouched', False), ('moved', True)):
            area = os.path.join(case, label)
            root, work = os.path.join(area, 'agent'), os.path.join(area, 'work')
            os.makedirs(root)
            context = source_for(work, release, self.fixture)
            staged = ar.begin(root, release['releaseId'])
            ra.build(context['source'], staged['stagingPath'], context['plan']['planDigest'])
            documents = ai.write_version_documents(staged['stagingPath'], context['report'])
            context['provenance']['indexDigest'] = documents['payload']['indexDigest']
            prepared = ar.prepare(staged['stagingPath'], release['releaseId'],
                                  context['provenance'])
            if tamper:
                manifest = os.path.join(staged['stagingPath'], contract['manifestName'])
                write_bytes(manifest, read_bytes(manifest) + b' ')

            def run_the_four_steps(_root=root, _staged=staged, _prepared=prepared,
                                   _switch=not tamper):
                outcome = {'committed': ar.commit(_root, _staged['stagingPath'],
                                                  release['releaseId'],
                                                  _prepared['manifestDigest'])}
                if _switch:
                    outcome['current'] = ar.switch(_root, release['releaseId'])
                return outcome

            verdicts[label] = self.catch('commit-%s' % label, run_the_four_steps,
                                         {'stage': 'refused'}, expect_guard=True)
        reached = (verdicts['untouched'].get('current') or {}).get('releaseId')
        self.record('the-guard-that-says-the-candidate-moved-fires-and-only-then',
                    reached == release['releaseId']
                    and verdicts['moved'].get('guard') == ar.CODE_CANDIDATE_DRIFT,
                    '同一棵候选：没被动过时提交并切换成功（当前 `%s`），清单多一个字节时被 %s 抓住'
                    '（不是崩溃、不是别的码）'
                    % (reached, short(verdicts['moved'].get('guard')
                                      or verdicts['moved'].get('stop')
                                      or verdicts['moved'].get('crashed') or '没有拒绝')))

    def run(self):
        root = self.scenario_publish()
        if root is not None:
            self.scenario_second(root)
            self.scenario_inspect(root)
        self.scenario_crash()
        self.scenario_abstention()
        self.scenario_rollback()
        self.scenario_guards()
        self.scenario_names()
        return {'checks': self.checks, 'measurements': self.measurements, 'guards': self.guards}


# ---------------------------------------------------------------------------
# The killable child
# ---------------------------------------------------------------------------
def killed_at():
    return os.environ.get(ENTRY_CHECKPOINT)


def crash_main(argv):
    """Publish one release into a prepared area, and die at the named point.

    Dying here rather than raising is the whole point: `os._exit` runs no
    `finally`, no `__del__` and no interpreter shutdown, so what is left on disk
    is what a power cut would leave.
    """
    root = argv[argv.index('--root') + 1]
    release_id = argv[argv.index('--release') + 1]
    work = argv[argv.index('--work') + 1]
    target = killed_at()

    def hook(name):
        if target is not None and name == target:
            sys.stdout.flush()
            sys.stderr.flush()
            os._exit(EXIT_KILLED)

    release = release_in(read_fixture(), release_id)
    publish_release(root, release, work, hook)
    return 0


def publish_main(argv):
    root = argv[argv.index('--root') + 1]
    release_id = argv[argv.index('--release') + 1]
    work = argv[argv.index('--work') + 1]
    outcome = publish_release(root, release_in(read_fixture(), release_id), work, None)
    print(json.dumps({'releaseId': outcome['releaseId'],
                      'manifestDigest': outcome['manifestDigest'],
                      'contentDigest': outcome['contentDigest'],
                      'previousReleaseId': outcome['previousReleaseId'],
                      'stagingName': outcome['stagingName'],
                      'entryCount': outcome['entryCount'],
                      'byteCount': outcome['byteCount']},
                     ensure_ascii=False, sort_keys=True))
    return 0


def names_main():
    """The engine's own answers to the battery, for the other language to compare."""
    fixture = read_fixture()
    contract = ar.contract()
    layout = contract['layout']
    answers = []
    for entry in fixture['names']:
        _directory, extensions = ar._placement(entry['directory'])
        answers.append({'name': entry['name'], 'directory': entry['directory'],
                        'extension': ar._extension_of(entry['name']),
                        'extensions': list(extensions),
                        'crosses': ar._extension_of(entry['name']) in extensions,
                        'canonicalDirectory': next(
                            (item['directory'] for item in layout
                             if ar._fold_name(item['directory']) == ar._fold_name(entry['directory'])),
                            None),
                        'why': entry['why']})
    numbers = []
    for entry in fixture['releaseIds']:
        try:
            ar._checked_release_id(entry['releaseId'])
            code = None
        except ar.AtomicReleaseError as error:
            code = error.code
        numbers.append({'releaseId': entry['releaseId'], 'refused': code is not None,
                        'code': code, 'why': entry['why']})
    print(json.dumps({'names': answers, 'releaseIds': numbers, 'releaseVersion': ar.RELEASE_VERSION},
                     ensure_ascii=False, sort_keys=True))
    return 0


def recover_main(argv):
    """Recover an area from the outside, so a caller can kill a publish and then ask.

    The killing and the recovery are separate processes on purpose: a caller that
    recovered inside the same process that died would be recovering from a
    condition it had arranged rather than from one it found.
    """
    root = os.path.abspath(argv[argv.index('--root') + 1])
    try:
        outcome = ar.recover(root)
    except ar.AtomicReleaseError as error:
        print(json.dumps({'ok': False, 'code': error.code, 'detail': redact(error.detail)},
                         ensure_ascii=False, sort_keys=True))
        return 0
    print(json.dumps({'ok': True, 'actions': outcome['actions'],
                      'pointerRepaired': outcome['pointerRepaired'],
                      'removedStaging': outcome['removedStaging'],
                      'unreferenced': outcome['unreferenced'],
                      'pending': outcome['pending'],
                      'releaseId': (outcome['current'] or {}).get('releaseId'),
                      'consistent': outcome['after']['consistent']},
                     ensure_ascii=False, sort_keys=True))
    return 0


def state_main(argv):
    root = argv[argv.index('--root') + 1]
    print(json.dumps(look(os.path.abspath(root), ar.contract()), ensure_ascii=False, sort_keys=True))
    return 0


def sweep():
    shutil.rmtree(BASE, ignore_errors=True)
    os.makedirs(BASE, exist_ok=True)
    return Sweep().run()


def main(argv):
    command = argv[1] if len(argv) > 1 else 'sweep'
    if command == 'contract':
        print(json.dumps(ar.contract(), ensure_ascii=False, sort_keys=True))
        return 0
    if command == 'names':
        return names_main()
    if command == 'state':
        return state_main(argv)
    if command == 'publish':
        return publish_main(argv)
    if command == 'crash':
        return crash_main(argv)
    if command == 'recover':
        return recover_main(argv)
    if command == 'sweep':
        result = sweep()
        if '--json' in argv:
            print(json.dumps(result, ensure_ascii=False, sort_keys=True))
        else:
            for check in result['checks']:
                print('%s %s — %s' % ('ok  ' if check['ok'] else 'FAIL', check['id'],
                                      check['detail']))
            failed = [check for check in result['checks'] if not check['ok']]
            print('sweep: %d/%d checks, %d guard(s) raised'
                  % (len(result['checks']) - len(failed), len(result['checks']),
                     len(result['guards'])))
        return 0
    raise SystemExit('unknown command: %s' % command)


if __name__ == '__main__':
    sys.exit(main(sys.argv))

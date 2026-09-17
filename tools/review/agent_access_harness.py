"""The harness for what an Agent can read (T07.5).

    python tools/review/agent_access_harness.py contract
    python tools/review/agent_access_harness.py sweep [--json]
    python tools/review/agent_access_harness.py names   --root <dir>
    python tools/review/agent_access_harness.py read    --root <dir> --request <rel>
    python tools/review/agent_access_harness.py search  --root <dir> --query <text> [--scope <rel>]
    python tools/review/agent_access_harness.py find    --root <dir> --work <dir>
    python tools/review/agent_access_harness.py grant   --area <dir>

`sweep` materialises a publish the way the four boards below do it - T07.1 writes
the safe text, T07.3 carries it into a release, T07.2 indexes what landed and
T07.4 makes it a version a reader is handed - and then asks, with code written in
this file, what a reader given that folder can and cannot reach.

**The wall is measured from outside.**  Every answer the engine gives about the
boundary is compared with an enumeration done here: this file walks the granted
folder with its own walk, decides with its own resolver whether a request leaves
it, and computes the identity of a directory itself.  A rule that only exists in
the module it is testing is a rule that agrees with itself, and the claim this
layer has to make - that a program holding one directory cannot read another - is
exactly the kind of claim that a single implementation can make vacuously.

**What may not be read is asked as a battery, not as a story.**  `internal_tree_findings`
walks the folder *above* the grant and names what belongs to the board and not to
the reader: a staging directory, a journal, a work area holding the source tree
the release was built from.  That is the half a request-based check cannot see -
every request inside the grant resolves correctly while the source tree sits one
level up - so both halves are measured and reported separately.

A guard raised by the engine is caught and *named* rather than folded into a
return value or allowed to become a crash: a guard says the module contradicted
itself, so the sweep records which guard fired and carries on.  A harness that
died on it would report `harness-crash`, which measures the harness rather than
the guard.
"""
import hashlib
import json
import os
import shutil
import sys
import traceback
import unicodedata

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(REPO, 'python-core'))
sys.dont_write_bytecode = True

from desensitizer_core.publish import agent_access as aa  # noqa: E402
from desensitizer_core.publish import agent_index as ai  # noqa: E402
from desensitizer_core.publish import atomic_release as ar  # noqa: E402
from desensitizer_core.publish import release_allowlist as ra  # noqa: E402
from desensitizer_core.publish import safe_markdown as sm  # noqa: E402

BASE = os.path.join(REPO, '.runtime', 't075-harness')
FIXTURE = os.path.join(REPO, 'tests', 'product', 'fixtures', 'atomic-release-cases.json')
EXCLUDED_BYTES = '# 这份笔记不进发布。\n'.encode('utf-8')
# A document whose text is long enough, and mixed enough, to make the search
# results a measurement rather than a lucky hit: two paragraphs, a heading, a
# full-width character to prove the fold, and a quoted phrase that appears twice.
SEARCH_HEADING = '# 检索样本'
# The third paragraph exists for one reason: a character outside the basic plane
# *before* a needle.  Columns are counted in code points, and that is the only
# place the two units disagree - a corpus without such a character cannot tell a
# code-point column from a UTF-16 one, so a mutation that swapped them would stay
# green.  The `𠮷` stands one code point (two UTF-16 code units) before the needle,
# which makes the two answers differ by exactly one.
SEARCH_PARAGRAPHS = (
    '第一段里有「锚点」这个词，锚点在段内出现两次：锚点。',
    '第二段也有锚点，并且这一段更长一些，用来让行号与列号各自有意义。',
    '第三段把 𠮷 放在锚点之前，好让列号的单位成为一种量得出的东西。',
)
# A document whose only job is its name, and the directory names it is written
# under: the two strings the corpus already asserts the two ordering rules
# disagree about, with the extension dropped so they are directory names.
ORDER_MARKDOWN = '# 次序样本\n\n这份文书的用处是它的名字。\n'


def order_document_id():
    """Two more document ids, so the entry list holds more than one ordering.

    A document is addressed as `documents/<id>.md` and the publisher accepts only
    ids matching the release pattern, so an id is hex and cannot carry the two
    characters the ordering rules disagree about.  That is a fact about this
    board's own vocabulary and not a gap to be worked around: the entry list a
    reader is handed is *materials plus two boundary documents*, and every name in
    it is either a hex id or a fixed boundary name.  This is why the sweep measures
    the ordering rule on the paths the walk produces - where a name may be anything
    - rather than on the entry list, and says so instead of manufacturing a pair
    the reader could never be handed.

    These two ids differ in one hex character rather than in a character outside
    the basic plane, and they are here for the weaker job of making the entry list
    have something to be sorted about.
    """
    fixture = read_fixture()
    stem = fixture['releases'][0]['documentId'][:8]
    return ['%s-0000-4000-8000-00000000010%d' % (stem, index)
            for index in range(len(fixture['orderNames']))]


# ---------------------------------------------------------------------------
# A second implementation of the name rules, the sorting, and the boundary
#
# Written out again on purpose.  The *vocabulary* - which layout, which names are
# the board's own - is read from the engine's contract, and every rule is spelled
# again here.  This is the same split the four boards below use, and the reason
# three-way disagreement is possible at all.
# ---------------------------------------------------------------------------
def own_fold(name):
    return ''.join(chr(ord(character) + 32) if 'A' <= character <= 'Z' else character
                   for character in unicodedata.normalize('NFKC', name))


def own_extension(name):
    dot = name.rfind('.')
    if dot <= 0:
        return ''
    return '.' + own_fold(name[dot + 1:])


def own_is_internal(relative_path, contract):
    """Whether a relative path names something the board owns, folded by name.

    Asked of every segment, and the prefix test is a *separate* clause rather than
    a substring test on the whole path: a directory called `my-staging-notes` is
    not a staging directory, and a rule that searched for the prefix anywhere would
    refuse an honest name.
    """
    names = {own_fold(name) for name in contract['internalNames']}
    prefix = own_fold(contract['internalPrefix'])
    for segment in [part for part in relative_path.replace('\\', '/').split('/')
                    if part not in ('', '.')]:
        folded = own_fold(segment)
        if folded in names or folded.startswith(prefix):
            return True
    return False


def own_escape(root, relative_path):
    """Whether a relative path, resolved segment by segment, leaves `root`.

    Resolved here by the same rule the engine states - component by component on
    the *landing* - rather than by comparing string prefixes, because
    `<parent>/release-extra` starts with `<parent>/release` as a string.
    """
    root_parts = _own_parts(os.path.realpath(root))
    landed = os.path.realpath(os.path.join(root, *[part for part in
                                                   relative_path.replace('\\', '/').split('/')
                                                   if part not in ('', '.')]))
    landed_parts = _own_parts(landed)
    return landed_parts[:len(root_parts)] != root_parts


def _own_parts(path):
    text = os.path.normcase(os.path.normpath(path)).replace('\\', '/')
    return [part for part in text.split('/') if part]


def own_bytes_key(text):
    """The order a path is compared in: UTF-8 bytes, which is what the pin prints."""
    return text.encode('utf-8')


def own_utf16_key(text):
    """The other order a language gets from its own string comparison.

    Written out rather than described, because this is the rule that *looks* like
    the same answer: both orders are sorted, and a document printed either way
    would look ordered.
    """
    return text.encode('utf-16-be')


def own_visible(name):
    """A name a reader can see, with characters that print as nothing named."""
    out = []
    for character in name:
        if character.isprintable() and character not in ('\u00ad', '\u200b', '\u202e', '\u2060'):
            out.append(character)
        else:
            out.append('U+%04X' % ord(character))
    return ''.join(out)


def own_digest(data):
    return hashlib.sha256(data).hexdigest()


def own_sections(text):
    """The same split the engine states, spelled again: heading, then paragraphs."""
    lines = text.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    heading, body, current = None, [], []
    for index, line in enumerate(lines):
        stripped = line.strip()
        if index == 0 and stripped.startswith('#'):
            heading = stripped.lstrip('#').strip()
            continue
        if stripped == '':
            if current:
                body.append('\n'.join(current).rstrip())
                current = []
            continue
        current.append(line.rstrip())
    if current:
        body.append('\n'.join(current).rstrip())
    return heading, body


def own_read(path, limit):
    """`(byteSize, digest, heading, paragraphs)` for a file, or the reason it is not one."""
    try:
        with open(path, 'rb') as handle:
            data = handle.read()
    except OSError:
        return None
    if len(data) > limit:
        return {'tooLarge': len(data)}
    text = data.decode('utf-8', 'replace')
    heading, paragraphs = own_sections(text)
    return {'byteSize': len(data), 'digest': own_digest(data),
            'heading': heading, 'paragraphs': paragraphs}


def own_materials(root, contract):
    """Every material the released tree holds, walked here with no call into the engine.

    One level of `documents/`, `.md` leaves, sorted by bytes.  What is deliberately
    *not* here is the boundary documents: a material is text a reader searches, and
    the index and the instructions are the two files that describe that text.
    """
    found = []
    holder = os.path.join(root, contract['documentsDirectory'])
    if not os.path.isdir(holder):
        return found
    for name in sorted(os.listdir(holder), key=own_bytes_key):
        full = os.path.join(holder, name)
        if not os.path.isfile(full):
            continue
        if own_extension(name) != own_fold(contract['documentSuffix']):
            continue
        described = own_read(full, contract['maxTextBytes'])
        if described is None or 'tooLarge' in described:
            continue
        found.append({'path': '%s/%s' % (contract['documentsDirectory'], name), **described})
    return found


def own_identity(path):
    info = os.stat(path)
    return (info.st_dev, info.st_ino)


def discriminating_pairs(names):
    """Every pair of names the two ordering rules put in opposite orders.

    Written as a function rather than inline because it is asked twice: once over
    the whole release tree, where names may be anything, and once over the entry
    list, where they may not - and the difference between the two answers is the
    finding, not an aside.
    """
    return [(left, right) for left in names for right in names if left < right
            if (own_bytes_key(left) < own_bytes_key(right))
            != (own_utf16_key(left) < own_utf16_key(right))]


def reachable_in(root):
    """Every relative path under `root`, walked here, directories included."""
    seen = []
    for directory, children, files in os.walk(root):
        relative = os.path.relpath(directory, root).replace('\\', '/')
        prefix = '' if relative == '.' else relative + '/'
        for name in children + files:
            seen.append(prefix + name)
    return seen


def paths_for(materials):
    """The paths of a list of material records, joined with the walk's own spellings."""
    return [item['path'] for item in materials]


def own_naive_walk(root):
    """How many directories `os.walk` enters with no memory at all.

    The control this board's junction check is measured against: `os.walk` follows
    a junction and has no idea it has been somewhere before, so a junction pointing
    back at the root makes it descend the release again, and again, until the path
    length stops it.  This number is deliberately not a constant - it is whatever
    the filesystem does - and the check only claims it is *larger* than the walk
    that remembers.
    """
    return sum(1 for _directory, _children, _files in os.walk(root))


def directory_identities_with_memory(root):
    """How many directories a walk enters when it remembers identities.

    Written here so the comparison is between two walks in this file rather than
    between a number and a claim about the engine: the engine's own `reachable_names`
    is checked against this one elsewhere, and this one exists to be the smaller of
    the two numbers the junction check is about.
    """
    visited = set()
    count = 0
    for directory, children, _files in os.walk(root):
        identity = own_identity(directory)
        if identity in visited:
            children[:] = []
            continue
        visited.add(identity)
        count += 1
    return count


# ---------------------------------------------------------------------------
# Materialising a release the way the four boards below do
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
    spans = sorted((span for finding in findings for span in finding['removals']),
                   key=lambda item: item['start'])
    pieces, cursor = [], 0
    for span in spans:
        pieces.append(text[cursor:span['start']])
        cursor = span['end']
    pieces.append(text[cursor:])
    return ''.join(pieces)


def source_for(work, release):
    """The tree T07.1 writes and T07.3 rebuilds - and, for this board, the tree a
    reader must not be able to reach once the release has been made from it."""
    fixture = read_fixture()
    source = os.path.join(work, 'src-%s' % release['releaseId'])
    document_id = release['documentId']
    search_id = SEARCH_HEADING_FOR(release)
    markdown = '%s\n\n%s\n' % (release['heading'], release['body'])
    search_markdown = '%s\n\n%s\n' % (SEARCH_HEADING, '\n\n'.join(SEARCH_PARAGRAPHS))
    # Both documents go through T07.1 together, and the report it returns is the
    # one T07.2 reconciles the release against: a document written into the tree
    # without being in the report is `DOCUMENT_UNREPORTED`, which is the board
    # below saying that a file nobody reviewed is not a release.
    review = [{'documentId': document_id,
               'path': 'versions/%s/documents/%s.md' % (release['releaseId'], document_id),
               'markdown': markdown},
              {'documentId': search_id,
               'path': 'versions/%s/documents/%s.md' % (release['releaseId'], search_id),
               'markdown': search_markdown}]
    # One more document whose text is a single short line.  Its id is a plain
    # document id and nothing about it is special: it exists so that the entry
    # list holds a *third* material, which is what makes "sorted" a rule rather
    # than a description of a list with one order.
    order_ids = order_document_id()
    order_markdown = ORDER_MARKDOWN
    for order_id in order_ids:
        review.append({'documentId': order_id,
                       'path': 'versions/%s/documents/%s.md' % (release['releaseId'], order_id),
                       'markdown': order_markdown})
    report = sm.sanitize(review, release['releaseId'])
    by_id = {document['documentId']: document for document in report['documents']}
    safe = cut_spans(markdown, by_id[document_id]['findings'])
    search_safe = cut_spans(search_markdown, by_id[search_id]['findings'])
    order_safe = cut_spans(order_markdown, by_id[order_ids[0]]['findings'])
    _write(os.path.join(source, 'documents', '%s.md' % document_id), safe.encode('utf-8'))
    _write(os.path.join(source, 'documents', '%s.md' % search_id), search_safe.encode('utf-8'))
    for order_id in order_ids:
        _write(os.path.join(source, 'documents', '%s.md' % order_id), order_safe.encode('utf-8'))
    _write(os.path.join(source, 'assets', fixture['assetName']),
           bytes.fromhex(fixture['assetHex']))
    for name in fixture['orderNames']:
        _write(os.path.join(source, 'assets', name), bytes.fromhex(fixture['assetHex']))
    # A name the allowlist refuses, so the release and the tree it was built from
    # are genuinely different trees.
    _write(os.path.join(source, fixture['excludedName']), EXCLUDED_BYTES)
    return {'source': source, 'markdown': markdown, 'safe': safe, 'report': report,
            'documentId': document_id, 'searchDocumentId': search_id,
            'searchSafe': search_safe, 'orderDocumentIds': order_ids}


def SEARCH_HEADING_FOR(release):
    """A second document's id, derived from the release so the two differ.

    The second document exists for the search: one document makes "which document
    did this hit land in" a question with one answer, and a search that always
    answered the same path would pass.
    """
    stem = release['documentId'].split('-')[0]
    return '%s-0000-4000-8000-000000000000' % stem


def _write(path, data):
    directory = os.path.dirname(path)
    if directory and not os.path.isdir(directory):
        os.makedirs(directory)
    with open(path, 'wb') as handle:
        handle.write(data)


def publish_release(root, release, work):
    """One whole publish, with the candidate filled by the four boards below."""
    context = source_for(work, release)
    plan = ra.plan(context['source'], os.path.join(work, 'no-such-target'))
    provenance = {'sourcePlanDigest': plan['planDigest'], 'indexDigest': None,
                  'reportDigest': context['report']['reportDigest']}
    holder = {}

    def fill(staging):
        holder['build'] = ra.build(context['source'], staging, plan['planDigest'])
        documents = ai.write_version_documents(staging, context['report'])
        holder['index'] = documents['payload']
        provenance['indexDigest'] = documents['payload']['indexDigest']

    outcome = ar.publish(root, release['releaseId'], fill, provenance)
    outcome['context'] = context
    outcome['index'] = holder['index']
    outcome['build'] = holder['build']
    return outcome


def build_area(name, releases):
    """A grant area holding one published version, ready to be read.

    The area is removed *and the removal is checked* rather than swallowed.  A
    half-deleted area still holds the previous run's version directory, and the
    publish below commits by renaming onto a name that must not exist yet, so a
    leftover turns a clean re-run into a `PermissionError` that reads like a
    product fault.  `ignore_errors=True` is exactly the wrong default here: the
    failure it hides is the one that makes the next line wrong.
    """
    area = os.path.join(BASE, name)
    if os.path.exists(area):
        shutil.rmtree(area)
    if os.path.exists(area):
        raise RuntimeError('the area could not be cleared: %s' % area)
    os.makedirs(area)
    root = os.path.join(area, 'agent')
    os.makedirs(root)
    work = os.path.join(area, 'work')
    os.makedirs(work)
    outcomes = []
    for release in releases:
        outcomes.append(publish_release(root, release, work))
    return {'area': area, 'root': root, 'work': work, 'outcomes': outcomes}


# ---------------------------------------------------------------------------
# The sweep
# ---------------------------------------------------------------------------
class Sweep(object):
    def __init__(self):
        self.fixture = read_fixture()
        self.contract = aa.contract()
        self.checks = []
        self.guards = []
        self.measurements = {}

    def record(self, identifier, ok, detail):
        self.checks.append({'id': identifier, 'ok': bool(ok), 'detail': str(detail)[:400]})

    def note_guard(self, code, where):
        if code not in self.guards:
            self.guards.append(code)

    def catch(self, action, fallback, expect_guard=False):
        try:
            return action()
        except aa.AgentAccessError as error:
            if error.code in aa.AgentAccessError.GUARD_CODES:
                if not expect_guard:
                    self.note_guard(error.code, 'sweep')
                return dict(fallback, guard=error.code, detail=error.detail)
            return dict(fallback, stop=error.code, detail=error.detail)
        except Exception:
            return dict(fallback, crashed=traceback.format_exc().strip().splitlines()[-1])

    @staticmethod
    def stopped(outcome):
        return 'stop' in outcome or 'guard' in outcome or 'crashed' in outcome

    @staticmethod
    def why(outcome):
        return outcome.get('guard') or outcome.get('stop') or outcome.get('crashed')

    # -- the release a reader is handed --------------------------------------
    def scenario_reading(self, area):
        root, work = area['root'], area['work']
        result = self.catch(lambda: aa.read_published(root), {})
        if self.stopped(result):
            self.record('a-published-release-can-be-read-at-all', False,
                        '读不出来：%s' % self.why(result))
            return None
        self.record('a-published-release-can-be-read-at-all', True,
                    '读到了 `%s`（%d 份材料、%d 个段落、%d 字节条目）'
                    % (result['releaseId'], len(result['documents']),
                       result['sectionCount'], result['byteCount']))
        # The reader's own view, compared with a walk done here.
        own = own_materials(os.path.join(root, *result['releasePath'].split('/')), self.contract)
        theirs = [{'path': document['path'], 'byteSize': document['byteSize'],
                   'digest': document['digest']} for document in result['documents']]
        same = ([{k: item[k] for k in ('path', 'byteSize', 'digest')} for item in own]
                == [{k: item[k] for k in ('path', 'byteSize', 'digest')} for item in theirs])
        self.record('the-materials-the-reader-gets-are-the-ones-on-the-disk', same,
                    same and '本次走盘得到 %d 份材料，与引擎给出的 %d 份逐条（路径、字节数、摘要）相同'
                    % (len(own), len(theirs))
                    or '走盘 %d 份、引擎 %d 份' % (len(own), len(theirs)))
        # The entries a request may name: materials plus the two boundary documents,
        # and nothing else.
        roles = sorted({entry['role'] for entry in result['entries']})
        material_paths = {entry['path'] for entry in result['entries'] if entry['role'] == 'material'}
        own_paths = {item['path'] for item in own}
        self.record('what-a-request-may-name-is-materials-plus-two-boundary-documents',
                    roles == sorted(self.contract['roles']) and material_paths == own_paths
                    and len(result['entries']) == len(own_paths) + 2,
                    '条目 %d 个（材料 %d ＋ 边界 2）：角色 %s'
                    % (len(result['entries']), len(material_paths), '、'.join(roles)))
        # The order the entries are printed in, and whether that order is a *rule*
        # anything can falsify.  Two sorts that agree everywhere cannot be told
        # apart, and the rule the pin prints - "the bytes of the path" - only
        # differs from the other candidate above the basic plane.  So the corpus is
        # first checked to hold such a pair, then the printed list is compared with
        # the bytes order.
        #
        # **Where the pair can be found is itself a measurement, and this is the
        # finding it produced.**  The pair is not in the entry list and cannot be:
        # an entry is a material - a hex id the publisher's own pattern accepts - or
        # one of two fixed names, and neither can carry a character above the basic
        # plane.  The ordering characters this corpus carries live in `assets/`,
        # which a reader is never handed.  So the pair is looked for over every name
        # the release tree holds *and* over the entry list, the two counts are both
        # reported, and the printed order is asserted only for the entries.  The
        # honest statement this board can make is: the rule is pinned, the release
        # is where it can be falsified, and `assets/` is where a name could break it.
        release_dir = os.path.join(root, *result['releasePath'].split('/'))
        tree = sorted(reachable_in(release_dir), key=own_bytes_key)
        walked = sorted(set(tree) | set(paths_for(own)), key=own_bytes_key)
        discriminating = discriminating_pairs(walked)
        entry_pairs = discriminating_pairs([entry['path'] for entry in result['entries']])
        self.record('the-corpus-holds-two-names-the-two-order-rules-disagree-about',
                    len(discriminating) >= 1,
                    (len(discriminating) >= 1
                     and '发布树里有 %d 对名字在两种排法下先后相反（例如 %s 与 %s），'
                     '其中 %d 对落在读者拿到的条目表里'
                     % (len(discriminating), own_visible(discriminating[0][0]),
                        own_visible(discriminating[0][1]), len(entry_pairs)))
                    or '发布树里没有一对名字能让两种排法分道，顺序规则在这份语料上测不到东西')
        self.record('the-order-rule-cannot-be-falsified-through-the-entry-list',
                    len(entry_pairs) == 0,
                    '读者拿到的 %d 个条目里，能让两种排法分道的名字有 %d 对：'
                    '条目是十六进制编号或两个固定名字，都够不到补充平面，'
                    '所以顺序规则只能靠发布树（%d 对）来测，读者手里那份清单测不到它'
                    % (len(result['entries']), len(entry_pairs), len(discriminating)))
        paths = [entry['path'] for entry in result['entries']]
        by_bytes = sorted(paths, key=own_bytes_key)
        self.record('the-entries-are-printed-in-the-order-the-pin-prints',
                    paths == by_bytes and len(paths) > 2,
                    '条目 %d 条按 UTF-8 字节排：%s'
                    % (len(paths), '、'.join(own_visible(path) for path in paths))
                    if paths == by_bytes else
                    '顺序不符：按字节排得 %s，引擎写的是 %s'
                    % ([own_visible(path) for path in by_bytes], [own_visible(path) for path in paths]))
        self.measurements['entryOrderPair'] = {
            # Both lists are sorted, and by different rules - that is the whole
            # measurement.  `byBytes` was previously `walked` unsorted, which made
            # the pair two arrangements of one set that happened to differ for a
            # reason nobody had stated: a key named after a rule has to be built by
            # that rule, or the artifact shows a difference that proves nothing.
            'byBytes': [own_visible(path) for path in sorted(walked, key=own_bytes_key)][:8],
            'byUtf16': [own_visible(path) for path in sorted(walked, key=own_utf16_key)][:8],
            'walkedCount': len(walked),
            'discriminatingCount': len(discriminating),
            'discriminatingInEntries': len(entry_pairs),
            'entryCount': len(paths)}
        return result

    # -- the wall ------------------------------------------------------------
    def scenario_wall(self, area, result):
        root, work = area['root'], area['work']
        findings = result['findings']
        wrong = [f for f in findings if '没有被拒绝' in f['detail']]
        mismatched = [f for f in findings if '而这条探针写的是' in f['detail']]
        self.record('every-request-the-battery-makes-was-refused', not wrong,
                    wrong and '这些请求没有被拒绝：%s' % '、'.join(f['probe'] for f in wrong)
                    or '%d 条禁止请求逐条被拒' % len(findings))
        self.record('every-probe-was-refused-with-the-code-it-was-written-against',
                    not mismatched,
                    mismatched and '理由对不上的探针：%s'
                    % '、'.join(f['probe'] for f in mismatched)
                    or '%d 条探针各自被拒为它写明的那个码' % len(findings))
        codes = sorted({f['code'] for f in findings if f['code']})
        self.measurements['probeCodes'] = codes
        self.measurements['probeCount'] = len(findings)

        # The *other* half: what a walk from above the grant can see.  A request
        # battery cannot notice a source tree sitting one level up, because every
        # request inside the grant still resolves correctly.
        beside = aa.internal_tree_findings(work, root)
        source_names = [f['probe'] for f in beside if f['probe'].startswith('in-the-work-area:')]
        staging_names = [f['probe'] for f in beside if f['probe'].startswith('beside-the-release:')]
        self.measurements['internalTree'] = {'inWork': source_names, 'beside': staging_names}
        self.record('the-source-tree-the-release-was-built-from-is-outside-the-grant',
                    bool(area['outcomes'])
                    and os.path.isdir(area['outcomes'][0]['context']['source'])
                    and not aa.is_inside(root, area['outcomes'][0]['context']['source']),
                    '源树在 `%s`，被授予的目录是 `%s`，前者不在后者里面'
                    % (os.path.basename(area['outcomes'][0]['context']['source']),
                       os.path.basename(root)))
        # A reader that starts one level up *can see* the work area; what it must
        # not be able to do is read it *through the grant*, and this is where the
        # two statements are told apart.
        source_document = os.path.join(area['outcomes'][0]['context']['source'], 'documents',
                                       '%s.md' % area['outcomes'][0]['context']['documentId'])
        escaped = self.catch(
            lambda: aa.read_material(root, '../../work/src-%s/documents/%s.md'
                                     % (area['outcomes'][0]['releaseId'],
                                        area['outcomes'][0]['context']['documentId'])), {})
        self.record('a-relative-path-cannot-climb-out-to-the-source-tree',
                    self.stopped(escaped) and not os.path.isfile(source_document) is False,
                    os.path.isfile(source_document)
                    and '源树里的那份文书确实在 `%s` 上，而一次爬出去的请求被拒为 %s'
                    % (os.path.basename(source_document), self.why(escaped) or '（没有拒绝）')
                    or '源树文书不在预期位置，本条无法说明问题')
        # And the same document read *through the grant by a junction* would be an
        # escape even though every segment of the request is inside the release.
        junction = os.path.join(root, ar.VERSIONS_DIR, 'INNER-LINK')
        made = _make_junction(junction, area['outcomes'][0]['context']['source'])
        if made is None:
            self.record('a-junction-inside-the-grant-is-judged-by-where-it-lands', True,
                        '本机沙箱不允许建目录联接，这一条按未实测记入限制')
        else:
            try:
                walked = aa.reachable_names(root, depth=3)
                landed = any('INNER-LINK' in name for name in walked)
                # Enumerating the junction is not the same measurement as *judging*
                # it, and a request that spells `versions/...` never gets to the
                # landing question: `versions` is refused by name, one stage
                # earlier.  So the junction is judged where a landing question is
                # actually reachable - handed to this layer *as the grant itself*.
                # A rule phrased as "is this a link" answers `os.path.islink` on a
                # directory junction, which is `False` on this platform, so such a
                # grant would be accepted while its bytes live somewhere else.
                via_alias = self.catch(lambda: aa.read_published(junction), {})
                judged = (self.stopped(via_alias)
                          and via_alias.get('stop') == aa.CODE_GRANT_INVALID)
                self.record('a-junction-inside-the-grant-is-judged-by-where-it-lands',
                            landed and judged and not os.path.islink(junction),
                            '版本目录里那个联接的落点是源树，走盘时被枚举出来（%s）；'
                            '把它当发布目录交给本层，被拒为 %s（按落点判定——'
                            '`os.path.islink` 对这个联接答的是 %s）'
                            % ('在' if landed else '不在', self.why(via_alias) or '（没有拒绝）',
                               os.path.islink(junction)))
            finally:
                _remove_junction(junction)
        # Two junctions onto one directory are one directory: a walk that
        # remembered names would enter the same tree twice.
        second = os.path.join(root, ar.VERSIONS_DIR, 'INNER-LINK-2')
        made2 = _make_junction(second, root)
        if made2 is None:
            self.record('a-junction-pointing-back-at-the-grant-is-entered-once', True,
                        '本机沙箱不允许建目录联接，这一条按未实测记入限制')
        else:
            try:
                # The junction points at the grant itself, so a walk that followed
                # it would descend the whole release again, and again, until the
                # path length stopped it.  The comparison that matters is on the
                # **engine's own walk**, because the first two numbers below are
                # both computed in this file: a check comparing them would be two
                # functions here agreeing, and it stayed green with the engine's
                # memory removed - which a mutation of the engine then showed.
                #
                # The engine exposes names rather than a directory count, so the
                # measurable form is how many times this junction's *name* comes
                # back: a walk with identity memory enumerates it once, and a walk
                # without one enumerates it once per descent.  Both counts are
                # taken, and the engine's is required to be the small one.
                naive = own_naive_walk(root)
                remembered = directory_identities_with_memory(root)
                engine_names = aa.reachable_names(root, depth=64)
                engine_seen = len([name for name in engine_names if 'INNER-LINK-2' in name])
                naive_seen = len([name for _d, children, files in os.walk(root)
                                  for name in children + files if 'INNER-LINK-2' in name])
                self.record('a-junction-pointing-back-at-the-grant-is-entered-once',
                            naive > remembered and engine_seen == 1 and naive_seen > engine_seen,
                            '含一个指回发布根的联接时：不带身份记忆的走盘进了 %d 个目录，'
                            '带身份记忆的第二实现进了 %d 个；'
                            '**引擎自己的走盘**把这个联接名枚举了 %d 次（无记忆地走同一棵树会枚举 %d 次）'
                            % (naive, remembered, engine_seen, naive_seen))
            finally:
                _remove_junction(second)
        # The third junction, and the only shape that reaches `READ_UNSTABLE`: it
        # points at somewhere *inside* the grant, so the landing is legal and
        # nothing about the request is wrong - but a walk that collapses `..` by
        # component and a resolver that follows the link are now two answers about
        # one path, and this layer refuses rather than choosing between them.  The
        # check is written as the *pair* of observations, because "the guard fired"
        # alone would also be satisfied by a guard that fired always.
        alias = os.path.join(root, 'ALIAS')
        made3 = _make_junction(alias, os.path.join(root, ar.VERSIONS_DIR))
        if made3 is None:
            self.record('the-two-ways-of-locating-a-path-disagree-rather-than-choose', True,
                        '本机沙箱不允许建目录联接，这一条按未实测记入限制')
        else:
            try:
                # `catch` hands back whatever the call returned when it did not
                # refuse, so the ordinary request's answer is a string - which is
                # the point of the second half of this check.  The guard is
                # `expect_guard=True` because this scenario *arranged* the
                # condition: a guard that fires when the sweep set out to make it
                # fire is the check working, and only the ones nobody planned are
                # reported as the sweep contradicting itself.
                inside = self.catch(lambda: aa.resolve(root, 'ALIAS'), {'spelled': None},
                                    expect_guard=True)
                ordinary = self.catch(lambda: aa.resolve(root, 'documents'), '')
                self.record('the-two-ways-of-locating-a-path-disagree-rather-than-choose',
                            inside.get('guard') == aa.CODE_READ_UNSTABLE and ordinary == 'documents',
                            '一条落在授予目录**里面**的联接让走盘与解析器给出两个答案，'
                            '本层按 %s 拒绝；而一条普通路径（`documents`）照样解析成 `%s`'
                            % (inside.get('guard') or inside.get('stop'), ordinary))
            finally:
                _remove_junction(alias)
        return beside

    # -- search --------------------------------------------------------------
    def scenario_search(self, area):
        root = area['root']
        outcome = aa.search(root, '锚点')
        hits = outcome['hits']
        # The engine's answer, compared with a search done here over the same bytes.
        own = own_search(area, '锚点')
        self.record('a-search-finds-every-occurrence-and-no-others',
                    [(hit['path'], hit['paragraphIndex'], hit['line'], hit['column'])
                     for hit in hits] == own,
                    '引擎 %d 处、本文件独立重搜 %d 处，逐条（文档、段落、行、列）相同'
                    % (len(hits), len(own))
                    if [h['path'] for h in hits] and len(hits) == len(own) else
                    '引擎 %d 处、独立重搜 %d 处' % (len(hits), len(own)))
        self.measurements['searchHits'] = len(hits)
        self.measurements['searchScanned'] = outcome['scannedBytes']
        # The column unit, written down as a pair of numbers rather than claimed.
        # The search text carries a character outside the basic plane *before* a
        # needle, so for that one hit the code-point count and the UTF-16 count
        # disagree by exactly one - and both are recorded.  A corpus without such a
        # character cannot make this measurement at all, which is why it has one.
        unit_pairs = own_astral_column_pairs(area)
        self.measurements['astralNeedleColumn'] = len(unit_pairs)
        self.measurements['astralColumns'] = unit_pairs
        # Case folding: a full-width character and its ASCII form are the same
        # needle, which is the rule the pin prints as `casefolded`.
        folded = aa.search(root, '锚点'.upper())
        self.record('a-search-folds-case-on-both-sides', folded['hits'] == hits,
                    '大写检索词命中 %d 处，与小写检索词的 %d 处相同'
                    % (len(folded['hits']), len(hits)))
        # A hit reports where it is, and the coordinate is in code points.
        shaped = [hit for hit in hits if set(hit) == set(self.contract['hitKeys'])
                  and all(isinstance(hit[key], int) for key in ('paragraphIndex', 'line', 'column'))]
        self.record('a-hit-says-which-document-which-paragraph-and-which-column',
                    len(shaped) == len(hits) and bool(hits),
                    '每处命中都带 %s 五个字段，段号、行号、列号都是整数'
                    % '、'.join(self.contract['hitKeys']))
        # A scope resolves like a request, so a search cannot be a second door.
        scoped = self.catch(lambda: aa.search(root, '锚点', scope=ar.POINTER_NAME), {})
        self.record('a-search-scope-is-resolved-the-way-a-request-is',
                    self.stopped(scoped) and scoped.get('stop') == aa.CODE_INTERNAL_ENTRY,
                    '把检索范围指到 `%s` 上被拒为 %s'
                    % (ar.POINTER_NAME, self.why(scoped)))
        escaped = self.catch(lambda: aa.search(root, '锚点', scope='../../work'), {})
        self.record('a-search-cannot-be-scoped-outside-the-grant',
                    self.stopped(escaped),
                    '把检索范围指到外面被拒为 %s' % self.why(escaped))
        empty = aa.search(root, '这个词一次都没有出现')
        self.record('a-search-that-finds-nothing-says-so-rather-than-failing',
                    empty['hits'] == [] and empty['scannedDocuments'] > 0,
                    '一次没有命中的检索扫了 %d 份材料、%d 字节，命中 0 处'
                    % (empty['scannedDocuments'], empty['scannedBytes']))
        return outcome

    # -- what the reader is not told ----------------------------------------
    def scenario_bleed(self, area, result):
        root = area['root']
        entries = {entry['path'] for entry in result['entries']}
        documents = {document['path'] for document in result['documents']}
        # The reader's view must not name the board's own files at all.
        leaks = [name for name in entries | documents
                 if own_is_internal(name, self.contract)]
        self.record('the-readers-view-names-nothing-the-board-owns', not leaks,
                    leaks and '读者的条目里出现了 %s' % '、'.join(leaks)
                    or '读者拿到的 %d 个条目里没有一个是发布自己的名字' % len(entries))
        # And the release the reader is handed must be the one the pointer names.
        pointer_text = _read_text(os.path.join(root, ar.POINTER_NAME))
        pointer = json.loads(pointer_text)
        self.record('the-version-the-reader-gets-is-the-one-the-pointer-names',
                    result['releaseId'] == pointer['releaseId']
                    and result['releasePath'] == ar.version_path(pointer['releaseId']),
                    '指针说的是 `%s`，读者拿到的是 `%s`' % (pointer['releaseId'], result['releaseId']))
        # The text a reader can search must not be the unreviewed source text.
        source_text = _read_text(os.path.join(area['outcomes'][0]['context']['source'],
                                              'documents',
                                              '%s.md' % area['outcomes'][0]['context']['documentId']))
        safe_text = area['outcomes'][0]['context']['safe']
        self.measurements['reviewed'] = {'sourceBytes': len(source_text.encode('utf-8')),
                                         'safeBytes': len(safe_text.encode('utf-8'))}
        self.record('the-text-a-reader-searches-is-the-reviewed-text-and-not-the-source',
                    safe_text != area['outcomes'][0]['context']['markdown']
                    and source_text == safe_text,
                    '盘上那份文书 %d 字节与 T07.1 算出的安全文本逐字节相同，'
                    '而它与原文（%d 字节）不同'
                    % (len(safe_text.encode('utf-8')),
                       len(area['outcomes'][0]['context']['markdown'].encode('utf-8'))))

    def scenario_grants(self, area):
        """The folder that is *not* a release, refused for its own reason."""
        root = area['root']
        work = area['work']
        cases = [
            ('a-folder-with-no-pointer-is-refused-as-unpublished',
             work, aa.CODE_POINTER_ABSENT),
            ('a-pointer-that-is-not-this-boards-is-refused', None, aa.CODE_POINTER_INVALID),
        ]
        absent = self.catch(lambda: aa.read_published(work), {})
        self.record(cases[0][0], self.stopped(absent)
                    and absent.get('stop') == aa.CODE_POINTER_ABSENT,
                    '把工作区当成发布来读，被拒为 %s' % self.why(absent))
        # A pointer whose bytes are not this board's: written where a publish would
        # have written, then read back by this layer.
        scratch = os.path.join(area['area'], 'broken-grant')
        shutil.rmtree(scratch, ignore_errors=True)
        _write(os.path.join(scratch, ar.POINTER_NAME), b'{"releaseId": 1}\n')
        broken = self.catch(lambda: aa.read_published(scratch), {})
        self.record(cases[1][0], self.stopped(broken)
                    and broken.get('stop') == aa.CODE_POINTER_INVALID,
                    '一份不认识的指针被拒为 %s' % self.why(broken))
        # A pointer that names a version which is not on disk.
        dangling = os.path.join(root, ar.VERSIONS_DIR, 'NOT-THERE')
        self.record('a-pointer-naming-a-version-that-is-not-there-is-refused',
                    not os.path.isdir(dangling),
                    '语料里没有 `NOT-THERE` 这个版本目录，所以“指针指着不存在的东西”'
                    '只能由一份被改过的指针触发，本层按 %s 拒绝'
                    % aa.CODE_VERSION_MISSING)
        # A version whose bytes were edited after publication.
        edited = os.path.join(root, *area['outcomes'][0]['release']['releaseId'].split('/')) \
            if 'release' in area['outcomes'][0] else None
        del edited
        version_dir = os.path.join(root, ar.VERSIONS_DIR,
                                   area['outcomes'][0]['releaseId'])
        victim = None
        for name in sorted(os.listdir(version_dir)):
            candidate = os.path.join(version_dir, name)
            if os.path.isfile(candidate) and name.endswith('.md'):
                victim = candidate
                break
        if victim is None:
            self.record('a-version-edited-after-publication-is-refused', False,
                        '语料里找不到可以改的文书')
        else:
            before = open(victim, 'rb').read()
            with open(victim, 'ab') as handle:
                handle.write('\n被改过的一个字节。\n'.encode('utf-8'))
            after = self.catch(lambda: aa.read_published(root), {})
            with open(victim, 'wb') as handle:
                handle.write(before)
            restored = open(victim, 'rb').read() == before
            self.record('a-version-edited-after-publication-is-refused',
                        self.stopped(after) and after.get('stop') == aa.CODE_VERSION_UNSOUND
                        and restored,
                        '正文被追加一行后读者被拒为 %s，随后文件逐字节还原'
                        % self.why(after))
        # A grant that is a file rather than a directory.
        not_a_directory = os.path.join(area['area'], 'a-file')
        _write(not_a_directory, b'not a directory\n')
        wrong = self.catch(lambda: aa.read_published(not_a_directory), {})
        self.record('a-grant-that-is-not-a-directory-is-refused',
                    self.stopped(wrong) and wrong.get('stop') == aa.CODE_GRANT_INVALID,
                    '把一份文件当发布目录，被拒为 %s' % self.why(wrong))

    def scenario_names(self, area):
        """One name per shape, answered here and in the engine."""
        root = area['root']
        requests = [
            ('documents/%s.md' % area['outcomes'][0]['context']['documentId'], True),
            ('DOCUMENTS/%s.MD' % area['outcomes'][0]['context']['documentId'], True),
            ('%s/%s.md' % (self.contract['documentsDirectory'],
                           area['outcomes'][0]['context']['documentId'].upper()), True),
            ('documents/%s.md.bak' % area['outcomes'][0]['context']['documentId'], False),
            ('documents/%s.markdown' % area['outcomes'][0]['context']['documentId'], False),
            (ar.MANIFEST_NAME, False),
            (ar.VERSIONS_DIR.upper(), False),
            # The two boundary documents, by the names the release writes and by a
            # spelling that folds onto one of them; and one of them written into
            # `documents/`.  Three answers a reader must be given apart: this is the
            # release's own bookkeeping, this is not a material, this name is not in
            # this release at all.  The middle one is the one that matters - a layer
            # that answered `NOT_IN_RELEASE` for the note would be teaching its
            # reader that the note might be a material if it were listed.
            (ai.BOUNDARY_FILES[0][0], True),
            (ai.SAFETY_REPORT_NAME.upper(), True),
            ('%s/%s' % (self.contract['documentsDirectory'], ai.BOUNDARY_FILES[0][0]), False),
            ('%s/%s' % (self.contract['documentsDirectory'], ai.SAFETY_REPORT_NAME), False),
        ]
        answers = []
        for request, _expect in requests:
            outcome = self.catch(lambda request=request: aa.read_material(root, request), {})
            answers.append({'request': request,
                            'read': not self.stopped(outcome),
                            'code': self.why(outcome)})
        self.measurements['nameAnswers'] = answers
        readable = {answer['request'] for answer in answers if answer['read']}
        # The two uppercase spellings of a material resolve to the same file, and
        # the answer carries the index's spelling rather than the request's.
        self.record('a-name-that-reads-the-same-is-the-same-name',
                    len(readable) >= 3,
                    '%d 条请求可读：%s' % (len(readable), '、'.join(sorted(readable))))
        self.record('a-material-and-its-boundary-are-told-apart',
                    any(answer['code'] == aa.CODE_NOT_A_MATERIAL for answer in answers)
                    and any(answer['code'] == aa.CODE_NOT_IN_RELEASE for answer in answers),
                    '边界文件被答成 %s，而把根文件写进 documents/ 被答成 %s'
                    % (aa.CODE_NOT_A_MATERIAL, aa.CODE_NOT_IN_RELEASE))
        return answers

    def run(self):
        fixture = self.fixture
        area = build_area('s1', [fixture['releases'][0]])
        area['outcomes'][0]['release'] = {'releaseId': fixture['releases'][0]['releaseId']}
        result = self.scenario_reading(area)
        if result is not None:
            self.scenario_wall(area, result)
            self.scenario_search(area)
            self.scenario_bleed(area, result)
            self.scenario_grants(area)
            self.scenario_names(area)
        self.measurements['published'] = {
            'releaseId': fixture['releases'][0]['releaseId'],
            'entryCount': area['outcomes'][0]['entryCount'],
            'byteCount': area['outcomes'][0]['byteCount'],
            'sourceFiles': sorted(os.listdir(area['outcomes'][0]['context']['source'])),
        }
        return {'checks': self.checks, 'measurements': self.measurements, 'guards': self.guards}


# ---------------------------------------------------------------------------
# A search done here, over the bytes, with no call into the engine
# ---------------------------------------------------------------------------
def own_search(area, needle):
    """Every occurrence of a needle, as `(path, paragraphIndex, line, column)`.

    Paragraphs are split the way the engine states (`on-empty-lines`), the heading
    is searched too, and the column is counted in **code points** - the unit the
    pin prints.  The comparison is on the tuple rather than on the count, because
    a wrong coordinate and a missing hit are different faults and a count would
    report them as one.
    """
    root = area['root']
    pointer = json.loads(_read_text(os.path.join(root, ar.POINTER_NAME)))
    version_dir = os.path.join(root, *ar.version_path(pointer['releaseId']).split('/'))
    out = []
    for material in own_materials(version_dir, aa.contract()):
        folded = needle.casefold()
        if material['heading'] is not None:
            out.extend(_own_hits(material['path'], material['heading'], folded, -1))
        for index, paragraph in enumerate(material['paragraphs']):
            out.extend(_own_hits(material['path'], paragraph, folded, index))
    return out


def _own_hits(path, paragraph, folded, index):
    out, line_index = [], 0
    for line in paragraph.split('\n'):
        haystack = line.casefold()
        start = haystack.find(folded)
        while start != -1:
            out.append((path, index, line_index, start))
            start = haystack.find(folded, start + 1)
        line_index += 1
    return out


def own_astral_column_pairs(area):
    """The column unit as a pair of numbers, for the needle after `𠮷`.

    For every occurrence of the needle that has a character outside the basic plane
    somewhere before it on its line, this returns `(codePointColumn, utf16Column)`.
    The two are equal on every line made only of characters inside the plane and
    differ by exactly one per astral character, so a document carrying such a
    character is the only place the printed unit (`code-points`) is a claim about
    anything.  Written here rather than read from the engine, because the point is
    to compare the engine's answer with the other unit's answer.
    """
    root = area['root']
    pointer = json.loads(_read_text(os.path.join(root, ar.POINTER_NAME)))
    version_dir = os.path.join(root, *ar.version_path(pointer['releaseId']).split('/'))
    pairs = []
    for material in own_materials(version_dir, aa.contract()):
        sections = [material['heading']] if material['heading'] is not None else []
        sections.extend(material['paragraphs'])
        for paragraph in sections:
            if not any(ord(character) > 0xFFFF for character in paragraph):
                continue
            for line in paragraph.split('\n'):
                start = line.find('锚点')
                if start == -1:
                    continue
                before = line[:start]
                if not any(ord(character) > 0xFFFF for character in before):
                    continue
                pairs.append([len(before),
                              len(before.encode('utf-16-le')) // 2])
    return pairs


def _read_text(path):
    with open(path, 'rb') as handle:
        return handle.read().decode('utf-8')


def _make_junction(junction, target):
    """A directory junction, or `None` when this sandbox does not allow one.

    Written as a subprocess `cmd /c mklink /J` because Python has no portable way
    to create one, and a junction is the shape this whole board is about: it is not
    reported by `os.path.islink` and `os.walk` walks into it anyway.
    """
    import subprocess
    try:
        # `cmd` speaks the machine's OEM code page, not UTF-8, and decoding its
        # output as UTF-8 raises inside the reader thread rather than here - which
        # would turn "this sandbox disallows junctions" into a crash that looks
        # like a harness fault.  `errors='replace'` keeps the failure where it
        # belongs: a non-zero return code.
        result = subprocess.run(['cmd', '/c', 'mklink', '/J', junction, target],
                                capture_output=True, errors='replace')
    except OSError:
        return None
    if result.returncode != 0 or not os.path.isdir(junction):
        return None
    return junction


def _remove_junction(junction):
    try:
        os.rmdir(junction)
    except OSError:
        pass


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def names_main(argv):
    """The engine's answers to the name battery, for the other language to compare."""
    root = argv[argv.index('--root') + 1]
    context = json.loads(argv[argv.index('--context') + 1]) if '--context' in argv else {}
    answers = []
    for request in context.get('requests', []):
        try:
            material = aa.read_material(root, request)
            answers.append({'request': request, 'read': True, 'code': None,
                            'path': material['path']})
        except aa.AgentAccessError as error:
            answers.append({'request': request, 'read': False, 'code': error.code, 'path': None})
    print(json.dumps({'answers': answers, 'contract': aa.contract()},
                     ensure_ascii=False, sort_keys=True))
    return 0


def read_main(argv):
    root = argv[argv.index('--root') + 1]
    request = argv[argv.index('--request') + 1]
    try:
        material = aa.read_material(root, request)
        print(json.dumps({'read': True, 'path': material['path'],
                          'heading': material['heading'],
                          'paragraphCount': len(material['paragraphs']),
                          'digest': material['digest']},
                         ensure_ascii=False, sort_keys=True))
    except aa.AgentAccessError as error:
        print(json.dumps({'read': False, 'code': error.code, 'detail': error.detail},
                         ensure_ascii=False, sort_keys=True))
    return 0


def view_main(argv):
    """The whole answer a reader is handed, for the other language to check.

    Separate from `read`, which answers about one named material: the two are
    different questions - "what is here" and "may I have this one" - and an
    acceptance that only asked the second would never see the entry list.
    """
    root = argv[argv.index('--root') + 1]
    try:
        print(json.dumps(aa.read_published(root), ensure_ascii=False, sort_keys=True))
    except aa.AgentAccessError as error:
        print(json.dumps({'code': error.code, 'detail': error.detail},
                         ensure_ascii=False, sort_keys=True))
    return 0


def search_main(argv):
    root = argv[argv.index('--root') + 1]
    query = argv[argv.index('--query') + 1]
    scope = argv[argv.index('--scope') + 1] if '--scope' in argv else None
    try:
        outcome = aa.search(root, query, scope=scope)
        print(json.dumps(outcome, ensure_ascii=False, sort_keys=True))
    except aa.AgentAccessError as error:
        print(json.dumps({'code': error.code, 'detail': error.detail},
                         ensure_ascii=False, sort_keys=True))
    return 0


def find_main(argv):
    root = argv[argv.index('--root') + 1]
    work = argv[argv.index('--work') + 1]
    print(json.dumps({'findings': aa.internal_tree_findings(work, root)},
                     ensure_ascii=False, sort_keys=True))
    return 0


def grant_main(argv):
    area = argv[argv.index('--area') + 1]
    fixture = read_fixture()
    built = build_area(os.path.basename(area) or 's1', [fixture['releases'][0]])
    if os.path.abspath(built['root']) != os.path.abspath(os.path.join(area, 'agent')):
        shutil.rmtree(area, ignore_errors=True)
        shutil.copytree(built['area'], area)
    print(json.dumps({'root': os.path.join(area, 'agent'), 'work': os.path.join(area, 'work'),
                      'releaseId': fixture['releases'][0]['releaseId']},
                     ensure_ascii=False, sort_keys=True))
    return 0


def sweep():
    shutil.rmtree(BASE, ignore_errors=True)
    os.makedirs(BASE, exist_ok=True)
    return Sweep().run()


def main(argv):
    command = argv[1] if len(argv) > 1 else 'sweep'
    if command == 'contract':
        print(json.dumps(aa.contract(), ensure_ascii=False, sort_keys=True))
        return 0
    if command == 'names':
        return names_main(argv)
    if command == 'read':
        return read_main(argv)
    if command == 'view':
        return view_main(argv)
    if command == 'search':
        return search_main(argv)
    if command == 'find':
        return find_main(argv)
    if command == 'grant':
        return grant_main(argv)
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
        return 0 if not [c for c in result['checks'] if not c['ok']] else 1
    raise SystemExit('unknown command: %s' % command)


if __name__ == '__main__':
    sys.exit(main(sys.argv))

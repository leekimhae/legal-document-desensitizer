"""The atomic release publisher, one property at a time.

Run from `python-core`:

    python -m unittest discover -s tests -p test_atomic_release.py

Every test here is written against a real filesystem, because the questions this
board answers are all questions about one: whether two paths are the same device,
whether a rename onto an existing name replaces it, whether a junction reports a
volume other than the one it was created on.  The three claims the task's
sentence makes - staging outside the root on the same volume, one rename making
an immutable version, one file-replace moving the pointer - are each paired with
the shape that would break them, so that "it passed" means "the counterexample
was tried".
"""
import json
import hashlib
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import patch

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from desensitizer_core.publish import agent_index as ai  # noqa: E402
from desensitizer_core.publish import atomic_release as ar  # noqa: E402
from desensitizer_core.publish import release_allowlist as ra  # noqa: E402

PNG = bytes.fromhex('89504e470d0a1a0a') + b'\x00' * 24
DOCUMENT_ID = 'a1b2c3d4-1111-4a11-8a11-111111111111'
SAFE_DOCUMENT = '# 材料一\n\n这段文字里没有指向别处的引用。\n'


def make_root(base, name='02_Agent脱敏材料'):
    root = os.path.join(base, name)
    os.makedirs(root)
    return root


def fill_candidate(staging, documents=(('d1', SAFE_DOCUMENT),), assets=(('a1', PNG),)):
    os.makedirs(os.path.join(staging, 'documents'), exist_ok=True)
    os.makedirs(os.path.join(staging, 'assets'), exist_ok=True)
    for name, text in documents:
        with open(os.path.join(staging, 'documents', name + '.md'), 'wb') as handle:
            handle.write(text.encode('utf-8'))
    for name, data in assets:
        with open(os.path.join(staging, 'assets', name + '.png'), 'wb') as handle:
            handle.write(data)
    # The two documents a version carries beside its material, under the names
    # the release layout prints rather than typed again here.
    with open(os.path.join(staging, ai.BOUNDARY_FILES[0][0]), 'wb') as handle:
        handle.write('# 说明\n'.encode('utf-8'))
    with open(os.path.join(staging, ai.SAFETY_REPORT_NAME), 'wb') as handle:
        handle.write(b'{}\n')


def write_bytes(path, data):
    with open(path, 'wb') as handle:
        handle.write(data)


def snapshot(directory):
    """Every byte under a directory, keyed by relative path."""
    found = {}
    for current, directories, names in os.walk(directory):
        directories.sort()
        for name in sorted(names):
            full = os.path.join(current, name)
            with open(full, 'rb') as handle:
                found[os.path.relpath(full, directory).replace('\\', '/')] = handle.read()
    return found


def junction(link, target):
    """A Windows directory junction, or a skipped test on a machine without one."""
    if os.name != 'nt':
        raise unittest.SkipTest('junctions are a Windows shape')
    import subprocess
    done = subprocess.run('mklink /J "%s" "%s"' % (link, target), shell=True,
                          capture_output=True)
    if done.returncode != 0:
        raise unittest.SkipTest('mklink refused: %s'
                                % (done.stdout or done.stderr).decode('gbk', 'replace')[:80])


def another_volume():
    """A second writable volume, or a skipped test on a one-volume machine."""
    for letter in 'DEFGH':
        candidate = letter + ':\\'
        try:
            if not os.path.isdir(candidate):
                continue
            if os.stat(candidate).st_dev == os.stat('C:\\').st_dev:
                continue
            # Windows os.access(W_OK) can report success for a drive root whose
            # ACL denies mkdir.  Passing it to tempfile.mkdtemp can then cause
            # PermissionError to be retried as a name collision for 2**31-1 names.
            # Probe once directly, without tempfile's retry loop.
            probe = os.path.abspath(os.path.join(
                candidate, 'CaseRedactor-t074-write-probe-' + uuid.uuid4().hex))
            if os.path.dirname(probe) != os.path.abspath(candidate):
                raise AssertionError('write probe must be directly under the volume root')
            os.mkdir(probe)
        except OSError:
            continue
        # Only remove the empty directory this call created.  A cleanup failure
        # is visible instead of silently leaving a probe on the selected drive.
        os.rmdir(probe)
        return candidate
    raise unittest.SkipTest('no second writable volume')


class AnotherVolumeTest(unittest.TestCase):
    def test_an_accessible_but_unwritable_root_is_rejected_without_tempfile_retry(self):
        roots = {'C:\\': 1, 'D:\\': 2, 'E:\\': 3}

        def make_probe(path):
            if os.path.dirname(path) == os.path.abspath('D:\\'):
                raise PermissionError('root write denied despite os.access')

        with patch('os.path.isdir', side_effect=lambda path: path in roots), \
                patch('os.access', return_value=True), \
                patch('os.stat', side_effect=lambda path: SimpleNamespace(st_dev=roots[path])), \
                patch('os.mkdir', side_effect=make_probe) as mkdir, \
                patch('os.rmdir') as rmdir, \
                patch('tempfile.mkdtemp', side_effect=AssertionError('must not retry')):
            self.assertEqual(another_volume(), 'E:\\')

        self.assertEqual(mkdir.call_count, 2)
        for call, root in zip(mkdir.call_args_list, ('D:\\', 'E:\\')):
            self.assertEqual(os.path.dirname(call.args[0]), os.path.abspath(root))
            self.assertTrue(os.path.basename(call.args[0]).startswith(
                'CaseRedactor-t074-write-probe-'))
        rmdir.assert_called_once_with(mkdir.call_args_list[1].args[0])

    def test_no_actually_writable_second_volume_skips_without_tempfile_retry(self):
        with patch('os.path.isdir', return_value=True), \
                patch('os.access', return_value=True), \
                patch('os.stat', side_effect=lambda path: SimpleNamespace(
                    st_dev=1 if path == 'C:\\' else 2)), \
                patch('os.mkdir', side_effect=PermissionError('root write denied')) as mkdir, \
                patch('os.rmdir') as rmdir, \
                patch('tempfile.mkdtemp', side_effect=AssertionError('must not retry')):
            with self.assertRaisesRegex(unittest.SkipTest, 'no second writable volume'):
                another_volume()

        self.assertEqual(mkdir.call_count, 5)
        rmdir.assert_not_called()


class AtomicReleaseTest(unittest.TestCase):
    def setUp(self):
        self.base = tempfile.mkdtemp(prefix='t074-')
        self.addCleanup(shutil.rmtree, self.base, ignore_errors=True)
        self.root = make_root(self.base)

    def test_empty_external_junction_is_refused_before_prepare_and_commit(self):
        for stage in ('prepare', 'commit'):
            with self.subTest(stage=stage):
                staging = ar.begin(self.root, stage)['stagingPath']
                fill_candidate(staging, assets=())
                prepared = ar.prepare(staging, stage)
                outside = os.path.join(self.base, 'outside-' + stage)
                os.mkdir(outside)
                link = os.path.join(staging, 'assets')
                os.rmdir(link)
                junction(link, outside)
                try:
                    with self.assertRaises(ar.AtomicReleaseError) as caught:
                        if stage == 'prepare':
                            ar.prepare(staging, stage)
                        else:
                            ar.commit(self.root, staging, stage, prepared['manifestDigest'])
                    self.assertEqual(caught.exception.code, ar.CODE_CANDIDATE_INVALID)
                    self.assertFalse(os.path.exists(os.path.join(self.root, 'versions', stage)))
                    self.assertEqual(os.listdir(outside), [])
                finally:
                    if os.path.lexists(link):
                        os.rmdir(link)

    # -- the shape of the release area -------------------------------------
    def test_a_root_that_is_not_a_directory_is_refused(self):
        target = os.path.join(self.base, 'nothing-here')
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.publish(target, 'v1', fill_candidate)
        self.assertEqual(caught.exception.code, ar.CODE_ROOT_INVALID)

    def test_a_root_whose_landing_is_elsewhere_is_refused(self):
        elsewhere = os.path.join(self.base, 'elsewhere')
        os.makedirs(elsewhere)
        link = os.path.join(self.base, 'linked-root')
        junction(link, elsewhere)
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.publish(link, 'v1', fill_candidate)
        self.assertEqual(caught.exception.code, ar.CODE_ROOT_INVALID)

    def test_a_version_directory_that_lands_elsewhere_is_refused(self):
        # Same volume, so the single-rename question is not what is being asked:
        # this is the boundary question, and a version renamed through a junction
        # would land outside the root the Agent was granted.
        elsewhere = os.path.join(self.base, 'versions-elsewhere')
        os.makedirs(elsewhere)
        junction(os.path.join(self.root, 'versions'), elsewhere)
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.publish(self.root, 'v1', fill_candidate)
        self.assertEqual(caught.exception.code, ar.CODE_ROOT_INVALID)

    def test_staging_on_another_volume_is_refused_before_anything_is_written(self):
        # The one configuration where the rename would not be one operation: the
        # version directory is reached through a junction onto a second volume,
        # while the candidate is built beside the root.  Measured on the devices,
        # because that is the only thing that decides it.
        # A unique target avoids deleting an unrelated directory left by a
        # different run on the second volume before this test starts.
        target = tempfile.mkdtemp(prefix='CaseRedactor-t074-versions-', dir=another_volume())
        self.addCleanup(shutil.rmtree, target, ignore_errors=True)
        junction(os.path.join(self.root, 'versions'), target)
        before = snapshot(self.root)
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.publish(self.root, 'v1', fill_candidate)
        self.assertEqual(caught.exception.code, ar.CODE_STAGING_INVALID)
        self.assertEqual(snapshot(self.root), before,
                         'a refusal about volumes must not have written anything')
        self.assertEqual([name for name in os.listdir(self.base)
                          if name.startswith(ar.STAGING_PREFIX)], [])

    def test_the_candidate_is_a_sibling_of_the_root_and_the_volume_agrees(self):
        started = ar.begin(self.root, 'v1')
        self.addCleanup(shutil.rmtree, started['stagingPath'], ignore_errors=True)
        self.assertEqual(os.path.dirname(started['stagingPath']), self.base)
        self.assertFalse(ar.is_inside(self.root, started['stagingPath']))
        self.assertTrue(ar.is_inside(self.base, started['stagingPath']))
        self.assertEqual(ar._volume(started['stagingPath']), ar._volume(self.root))

    def test_a_sibling_whose_name_starts_the_same_way_is_not_inside_the_root(self):
        sibling = self.root + '-extra'
        os.makedirs(sibling)
        self.assertFalse(ar.is_inside(self.root, sibling))
        self.assertTrue(ar.is_inside(self.base, sibling))

    # -- the version number ------------------------------------------------
    def test_a_release_id_that_is_a_path_is_refused(self):
        for release_id in ('../escape', 'a/b', 'a\\b', '..', '.hidden', '', 'a:b',
                           'con', 'COM1', 'x' * 65, 'nul.txt'):
            with self.subTest(release_id=release_id):
                with self.assertRaises(ar.AtomicReleaseError) as caught:
                    ar.publish(self.root, release_id, fill_candidate)
                self.assertEqual(caught.exception.code, ar.CODE_RELEASE_ID_INVALID)

    def test_a_release_id_is_refused_before_a_candidate_is_built(self):
        calls = []
        def fill(staging):
            calls.append(staging)
            fill_candidate(staging)
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.publish(self.root, 'bad/name', fill)
        self.assertEqual(caught.exception.code, ar.CODE_RELEASE_ID_INVALID)
        self.assertEqual(calls, [], 'the check happens before anything is built')

    # -- one candidate in, one version out ---------------------------------
    def test_the_manifest_describes_the_tree_and_the_reader_can_recompute_it(self):
        prepared = None
        def fill(staging):
            nonlocal prepared
            fill_candidate(staging, documents=(('d1', SAFE_DOCUMENT), ('d2', '# 二\n')))
            prepared = staging
        result = ar.publish(self.root, 'v1', fill, provenance={'indexDigest': 'a' * 64})
        manifest_file = os.path.join(self.root, ar.version_path('v1'), ar.MANIFEST_NAME)
        with open(manifest_file, 'rb') as handle:
            manifest = json.loads(handle.read().decode('utf-8'))
        self.assertEqual(set(manifest), set(ar.MANIFEST_KEYS))
        self.assertEqual(manifest['counts']['entryCount'], result['entryCount'])
        entries, problems = ar._scan_candidate(os.path.dirname(manifest_file))
        self.assertEqual(problems, [])
        self.assertEqual(ar.content_digest(entries), manifest['contentDigest'])
        self.assertEqual(manifest['provenance']['indexDigest'], 'a' * 64)
        self.assertNotIn(ar.MANIFEST_NAME,
                         [entry['path'] for entry in manifest['entries']],
                         'a summary cannot be part of what it summarises')

    def test_a_candidate_without_its_boundary_documents_is_refused(self):
        index_name = ai.BOUNDARY_FILES[0][0]
        for missing in ((index_name,), (ai.SAFETY_REPORT_NAME,),
                        (index_name, ai.SAFETY_REPORT_NAME)):
            with self.subTest(missing=missing):
                staging = os.path.join(self.base, 'candidate')
                shutil.rmtree(staging, ignore_errors=True)
                os.makedirs(os.path.join(staging, 'documents'))
                with open(os.path.join(staging, 'documents', 'd1.md'), 'wb') as handle:
                    handle.write(('# 一\n').encode('utf-8'))
                with open(os.path.join(staging, index_name), 'wb') as handle:
                    handle.write(('# 说明\n').encode('utf-8'))
                with open(os.path.join(staging, ai.SAFETY_REPORT_NAME), 'wb') as handle:
                    handle.write(b'{}\n')
                for name in missing:
                    os.remove(os.path.join(staging, name))
                with self.assertRaises(ar.AtomicReleaseError) as caught:
                    ar.prepare(staging, 'v1')
                self.assertEqual(caught.exception.code, ar.CODE_CANDIDATE_INVALID)
                self.assertIn('`%s`' % missing[0], caught.exception.detail)

    def test_every_way_a_candidate_is_not_a_version_has_its_own_reason(self):
        cases = {
            'file-outside-layout': lambda s: write_bytes(os.path.join(s, 'notes.txt'), b'x'),
            'directory-outside-layout': lambda s: os.makedirs(os.path.join(s, 'scratch')),
            'extension-not-allowed': lambda s: write_bytes(
                os.path.join(s, 'documents', 'a.txt'), b'x'),
            'directory-in-material': lambda s: os.makedirs(os.path.join(s, 'documents', 'inner')),
        }
        for reason, break_it in cases.items():
            with self.subTest(reason=reason):
                staging = os.path.join(self.base, 'candidate')
                shutil.rmtree(staging, ignore_errors=True)
                fill_candidate(staging)
                break_it(staging)
                with self.assertRaises(ar.AtomicReleaseError) as caught:
                    ar.prepare(staging, 'v1')
                self.assertEqual(caught.exception.code, ar.CODE_CANDIDATE_INVALID)
                self.assertIn(reason, caught.exception.detail)

    def test_a_candidate_is_refused_when_the_material_owns_a_second_name(self):
        staging = os.path.join(self.base, 'candidate')
        fill_candidate(staging)
        os.link(os.path.join(staging, 'documents', 'd1.md'),
                os.path.join(staging, 'assets', 'twin.png'))
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.prepare(staging, 'v1')
        self.assertEqual(caught.exception.code, ar.CODE_CANDIDATE_INVALID)
        self.assertIn('has-another-name', caught.exception.detail)

    def test_a_candidate_is_refused_when_a_file_is_a_link_somewhere_else(self):
        staging = os.path.join(self.base, 'candidate')
        fill_candidate(staging)
        outside = os.path.join(self.base, 'outside')
        os.makedirs(outside)
        junction(os.path.join(staging, 'documents', 'redirect'), outside)
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.prepare(staging, 'v1')
        self.assertEqual(caught.exception.code, ar.CODE_CANDIDATE_INVALID)
        self.assertIn('directory-in-material', caught.exception.detail)

    def test_the_name_rule_is_the_one_the_layer_below_states(self):
        # The same release is read by both boards: a version T07.3 built with a
        # full-width or capitalised name in it must not be refused here.
        self.assertEqual(ar.NAME_RULE, ra.contract()['nameRule'])
        self.assertEqual(ar._extension_of('Ａ.ＭＤ'), ra.extension_of('Ａ.ＭＤ'))
        self.assertEqual(ar._placement('Documents')[0], 'documents')
        self.assertEqual(ar._extension_of('附表.md.bak'), ra.extension_of('附表.md.bak'))

    def test_the_two_bounds_are_the_ones_the_layers_below_use(self):
        # Parity rather than coincidence: a release that passed the layer below
        # cannot fail a bound here, because a bound that differed would refuse
        # material that had already been allowed.
        self.assertEqual(ar.MAX_ENTRIES, ra.MAX_ENTRIES)
        self.assertEqual(ar.MAX_FILE_BYTES, ra.MAX_FILE_BYTES)
        self.assertEqual(ar.MAX_ENTRIES, ai.MAX_ENTRIES)
        self.assertEqual(ar.MAX_FILE_BYTES, ai.MAX_FILE_BYTES)

    def test_a_candidate_over_the_byte_bound_is_refused_under_its_own_code(self):
        staging = os.path.join(self.base, 'candidate')
        fill_candidate(staging)
        with open(os.path.join(staging, 'assets', 'big.png'), 'wb') as handle:
            handle.write(b'\x00' * (ar.MAX_FILE_BYTES + 1))
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.prepare(staging, 'v1')
        self.assertEqual(caught.exception.code, ar.CODE_ENTRY_TOO_LARGE)
        self.assertIn('assets/big.png', caught.exception.detail)

    def test_an_entry_in_the_wrong_place_is_not_answered_with_a_size(self):
        # The order matters: a file outside the layout is not answered with
        # "too large", because that reason sends a reader to shrink a file that is
        # in the wrong directory.
        staging = os.path.join(self.base, 'candidate')
        fill_candidate(staging)
        with open(os.path.join(staging, 'notes.txt'), 'wb') as handle:
            handle.write(b'x')
        with open(os.path.join(staging, 'assets', 'big.png'), 'wb') as handle:
            handle.write(b'\x00' * (ar.MAX_FILE_BYTES + 1))
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.prepare(staging, 'v1')
        self.assertEqual(caught.exception.code, ar.CODE_CANDIDATE_INVALID)
        self.assertIn('file-outside-layout', caught.exception.detail)

    # -- publishing --------------------------------------------------------
    def test_publishing_leaves_the_root_holding_a_pointer_and_a_whole_version(self):
        result = ar.publish(self.root, 'v1', fill_candidate)
        state = ar.inspect(self.root)
        self.assertTrue(state['consistent'], state['issues'])
        self.assertEqual(state['current']['releaseId'], 'v1')
        # The pointer names a release and the digest of its manifest; where that
        # release lives is a function of its number, so it is derived rather than
        # recorded - one fewer field to disagree with the directory it names.
        self.assertEqual(set(state['current']), set(ar.POINTER_KEYS))
        self.assertEqual(ar.version_path(state['current']['releaseId']), 'versions/v1')
        self.assertEqual(result['previousReleaseId'], None)
        self.assertIsNone(ar._read_journal(self.root)['releaseId'])
        self.assertEqual(ar._read_journal(self.root)['state'], 'idle')
        # The release area holds only what a reader is pointed at; the history
        # is kept beside it, scoped to this area, so that two areas sharing a
        # parent are two histories rather than one.
        self.assertEqual(sorted(os.listdir(self.root)),
                         [ar.ROOT_INSTRUCTIONS, ar.POINTER_NAME, ar.VERSIONS_DIR])
        self.assertEqual(os.path.dirname(ar._ledger_path(self.root)),
                         os.path.dirname(self.root))

    def test_the_root_note_names_no_version_and_is_written_once(self):
        template = os.path.abspath(os.path.join(
            os.path.dirname(__file__), '..', '..', 'templates', 'agent', 'AGENTS.md'))
        with open(template, 'r', encoding='utf-8') as handle:
            self.assertEqual(ar.ROOT_INSTRUCTIONS_TEXT, handle.read(),
                             'publisher root note must match the Main read policy')
        first = ar.publish(self.root, 'v1', fill_candidate)
        self.assertTrue(first['wroteInstructions'])
        second = ar.publish(self.root, 'v2', fill_candidate)
        self.assertFalse(second['wroteInstructions'], 'the same text is not rewritten')
        with open(os.path.join(self.root, ar.ROOT_INSTRUCTIONS), 'rb') as handle:
            text = handle.read().decode('utf-8')
        self.assertNotIn('versions/v1/', text)
        self.assertNotIn('versions/v2/', text)
        self.assertIn(ar.POINTER_NAME, text)

    def test_a_published_version_is_never_overwritten(self):
        ar.publish(self.root, 'v1', fill_candidate)
        before = snapshot(os.path.join(self.root, ar.VERSIONS_DIR, 'v1'))
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.publish(self.root, 'v1', fill_candidate, provenance=None)
        self.assertEqual(caught.exception.code, ar.CODE_VERSION_EXISTS)
        self.assertEqual(snapshot(os.path.join(self.root, ar.VERSIONS_DIR, 'v1')), before)
        # The refusal happened before a candidate was even made, so nothing at
        # all was left behind by the attempt.
        self.assertEqual(ar._staging_names(self.root), [])

    def test_a_version_number_differing_only_in_case_is_the_same_version(self):
        ar.publish(self.root, 'Version-1', fill_candidate)
        before = snapshot(os.path.join(self.root, ar.VERSIONS_DIR))
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.publish(self.root, 'version-1', fill_candidate)
        self.assertEqual(caught.exception.code, ar.CODE_VERSION_EXISTS)
        self.assertEqual(snapshot(os.path.join(self.root, ar.VERSIONS_DIR)), before)

    def test_the_previous_version_survives_a_publish_byte_for_byte(self):
        ar.publish(self.root, 'v1', fill_candidate)
        first = snapshot(os.path.join(self.root, ar.VERSIONS_DIR, 'v1'))
        ar.publish(self.root, 'v2', fill_candidate)
        self.assertEqual(snapshot(os.path.join(self.root, ar.VERSIONS_DIR, 'v1')), first)
        state = ar.inspect(self.root)
        self.assertEqual([entry['releaseId'] for entry in state['versions']], ['v1', 'v2'])
        self.assertEqual([entry['releaseId'] for entry in state['versions'] if entry['current']],
                         ['v2'])
        # Which version replaced which is history, and history is the ledger's:
        # the pointer names one release, and one release has no predecessor.
        self.assertEqual(set(state['current']), set(ar.POINTER_KEYS))
        self.assertEqual([(entry['releaseId'], entry['previousReleaseId'])
                          for entry in ar.ledger(self.root)['entries']],
                         [('v1', None), ('v2', 'v1')])

    def test_the_pointer_is_one_document_and_the_next_name_is_gone(self):
        ar.publish(self.root, 'v1', fill_candidate)
        self.assertFalse(os.path.exists(os.path.join(self.root, ar.POINTER_NEXT)))
        with open(os.path.join(self.root, ar.POINTER_NAME), 'rb') as handle:
            raw = handle.read()
        self.assertEqual(set(json.loads(raw.decode('utf-8'))), set(ar.POINTER_KEYS))
        # Canonical bytes and one newline: a pointer printed some other way is a
        # different file, and the digest of a file two writers print differently
        # is not the digest of its content.
        self.assertTrue(raw.endswith(b'\n'))
        self.assertEqual(raw, ar._encode(json.loads(raw.decode('utf-8'))))

    def test_every_point_the_contract_prints_is_one_a_publish_actually_reaches(self):
        # The contract prints eight points an interruption can be modelled at, and
        # the acceptance kills a process at each of them.  A point the pipeline
        # never fires would leave that test killing a child that runs to
        # completion - and a child that exits zero is indistinguishable, from the
        # outside, from one that finished the publish it was supposed to abandon.
        seen = []

        def hook(name):
            pointer = os.path.join(self.root, ar.POINTER_NAME)
            current = None
            if os.path.exists(pointer):
                with open(pointer, 'rb') as handle:
                    current = json.loads(handle.read().decode('utf-8'))
            versions = os.path.join(self.root, ar.VERSIONS_DIR)
            seen.append((name, current, sorted(os.listdir(versions)) if os.path.isdir(versions)
                         else []))

        ar.publish(self.root, 'v1', fill_candidate, checkpoint=hook)
        self.assertEqual([name for name, _current, _versions in seen], list(ar.CHECKPOINTS))
        at = dict((name, (current, versions)) for name, current, versions in seen)
        # The version directory is not there until the rename, and the pointer does
        # not name it until the swap: the two ordering claims of this board, read at
        # the points they are about.
        self.assertEqual(at['candidate-prepared'][1], [])
        self.assertEqual(at['version-committed'][1], ['v1'])
        self.assertIsNone(at['version-committed'][0])
        self.assertIsNone(at['pointer-written'][0])
        self.assertEqual(at['pointer-switched'][0]['releaseId'], 'v1')
        self.assertTrue(all(current is None or set(current) == set(ar.POINTER_KEYS)
                            for _name, current, _versions in seen))

    def test_a_pointer_this_layer_cannot_read_is_refused_rather_than_replaced(self):
        ar.publish(self.root, 'v1', fill_candidate)
        with open(os.path.join(self.root, ar.POINTER_NAME), 'wb') as handle:
            handle.write(b'{"releaseId": ')
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.publish(self.root, 'v2', fill_candidate)
        self.assertEqual(caught.exception.code, ar.CODE_POINTER_INVALID)
        with open(os.path.join(self.root, ar.POINTER_NAME), 'rb') as handle:
            self.assertEqual(handle.read(), b'{"releaseId": ',
                             'the unreadable pointer was left for the caller to decide about')

    def test_a_version_whose_bytes_moved_is_not_published(self):
        ar.publish(self.root, 'v1', fill_candidate)
        with open(os.path.join(self.root, ar.VERSIONS_DIR, 'v1', 'documents', 'd1.md'), 'wb') as handle:
            handle.write(('# 改过的\n').encode('utf-8'))
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.switch(self.root, 'v1')
        self.assertEqual(caught.exception.code, ar.CODE_NO_VERSION)

    def test_switching_to_the_current_version_is_refused(self):
        ar.publish(self.root, 'v1', fill_candidate)
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.switch(self.root, 'v1')
        self.assertEqual(caught.exception.code, ar.CODE_ALREADY_CURRENT)

    def test_the_commit_refuses_a_candidate_that_moved_after_being_validated(self):
        started = ar.begin(self.root, 'v1')
        fill_candidate(started['stagingPath'])
        prepared = ar.prepare(started['stagingPath'], 'v1')
        with open(os.path.join(started['stagingPath'], 'documents', 'd1.md'), 'wb') as handle:
            handle.write(('# 换了一段\n').encode('utf-8'))
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.commit(self.root, started['stagingPath'], 'v1', prepared['manifestDigest'])
        self.assertEqual(caught.exception.code, ar.CODE_CANDIDATE_INVALID)
        self.assertIn('清单说内容是', caught.exception.detail)

    def test_a_manifest_swapped_for_another_is_the_guard_and_not_a_refusal(self):
        started = ar.begin(self.root, 'v1')
        fill_candidate(started['stagingPath'])
        prepared = ar.prepare(started['stagingPath'], 'v1')
        with open(os.path.join(started['stagingPath'], ar.MANIFEST_NAME), 'wb') as handle:
            handle.write(b'{"schemaVersion": 1}\n')
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.commit(self.root, started['stagingPath'], 'v1', prepared['manifestDigest'])
        self.assertEqual(caught.exception.code, ar.CODE_CANDIDATE_DRIFT)
        self.assertIn(caught.exception.code, ar.AtomicReleaseError.GUARD_CODES)

    # -- going back --------------------------------------------------------
    def test_going_back_points_at_the_named_version_without_touching_either(self):
        ar.publish(self.root, 'v1', fill_candidate)
        ar.publish(self.root, 'v2', fill_candidate)
        before = snapshot(os.path.join(self.root, ar.VERSIONS_DIR))
        result = ar.rollback(self.root, to='v1')
        self.assertEqual(result['releaseId'], 'v1')
        self.assertEqual(result['previousReleaseId'], 'v2')
        state = ar.inspect(self.root)
        self.assertTrue(state['consistent'], state['issues'])
        self.assertEqual(state['current']['releaseId'], 'v1')
        self.assertEqual(snapshot(os.path.join(self.root, ar.VERSIONS_DIR)), before,
                         'going back writes nothing into either version')

    def test_going_back_to_a_named_version_that_is_not_there_is_refused(self):
        ar.publish(self.root, 'v1', fill_candidate)
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.rollback(self.root, to='v9')
        self.assertEqual(caught.exception.code, ar.CODE_NO_VERSION)

    def test_rollback_cannot_publish_an_unclaimed_candidate(self):
        ar.publish(self.root, 'v1', fill_candidate)
        started = ar.begin(self.root, 'v2')
        fill_candidate(started['stagingPath'])
        prepared = ar.prepare(started['stagingPath'], 'v2')
        ar.commit(self.root, started['stagingPath'], 'v2', prepared['manifestDigest'])
        pointer = snapshot(os.path.join(self.root, ar.POINTER_NAME))
        ledger = snapshot(ar._ledger_path(self.root))
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.rollback(self.root, to='v2')
        self.assertEqual(caught.exception.code, ar.CODE_NO_VERSION)
        self.assertEqual(snapshot(os.path.join(self.root, ar.POINTER_NAME)), pointer)
        self.assertEqual(snapshot(ar._ledger_path(self.root)), ledger)

    def test_going_back_without_saying_where_to_is_refused(self):
        ar.publish(self.root, 'v1', fill_candidate)
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.rollback(self.root)
        self.assertEqual(caught.exception.code, ar.CODE_RELEASE_ID_INVALID)

    # -- the case the application makes --------------------------------------
    def test_a_case_the_application_made_can_be_published(self):
        # The application lays an unpublished pointer down when it makes a case's
        # Agent folder, and the note in the release root tells a reader what it
        # means.  A publish that called it damage would refuse every case the
        # application ever made - which is the whole of "the two halves do not
        # recognise each other" this test exists to keep shut.
        write_bytes(os.path.join(self.root, ar.POINTER_NAME),
                    json.dumps(ar.POINTER_UNPUBLISHED).encode('utf-8'))
        outcome = ar.publish(self.root, 'v1', fill_candidate)
        self.assertEqual(outcome['releaseId'], 'v1')
        self.assertIsNone(outcome['previousReleaseId'],
                          'the unpublished pointer is no release that came before')
        self.assertEqual(outcome['current'], {
            'schemaVersion': 1, 'releaseId': 'v1',
            'manifestSha256': outcome['manifestDigest']})
        with open(ar._ledger_path(self.root), encoding='utf-8') as handle:
            ledger = json.load(handle)
        self.assertEqual([entry['previousReleaseId'] for entry in ledger['entries']], [None])

    def test_the_unpublished_pointer_is_read_as_no_release_at_all(self):
        write_bytes(os.path.join(self.root, ar.POINTER_NAME),
                    json.dumps(ar.POINTER_UNPUBLISHED).encode('utf-8'))
        state = ar.inspect(self.root)
        self.assertIsNone(state['current'], 'an unpublished pointer names no version')
        self.assertTrue(state['consistent'], state['issues'])
        self.assertEqual(state['issues'], [])
        self.assertEqual(state['versions'], [])

    def test_a_half_written_pointer_is_still_a_refusal(self):
        # "Nothing published yet" is one document, not a family of them: a number
        # that is missing while the digest is not is a half-written pointer, and
        # the two must not become one state because one of them is the empty one.
        for spelling, why in (
            ({'schemaVersion': 1, 'releaseId': None, 'manifestSha256': 'a' * 64},
             'a digest without a number'),
            ({'schemaVersion': 1, 'releaseId': 'v1', 'manifestSha256': None},
             'a number without a digest'),
            ({'schemaVersion': 1, 'releaseId': None, 'manifestSha256': None, 'staging': None},
             'the unpublished values with a key this layer does not write'),
            (list(ar.POINTER_UNPUBLISHED.items()), 'the right values in the wrong document'),
        ):
            write_bytes(os.path.join(self.root, ar.POINTER_NAME),
                        json.dumps(spelling).encode('utf-8'))
            with self.assertRaises(ar.AtomicReleaseError) as caught:
                ar.publish(self.root, 'v1', fill_candidate)
            self.assertEqual(caught.exception.code, ar.CODE_POINTER_INVALID, why)
            self.assertEqual(os.listdir(self.root), [ar.POINTER_NAME], why)

    def test_recovery_leaves_the_unpublished_pointer_where_the_application_put_it(self):
        # The placeholder is the application's document, not this layer's: recovery
        # has nothing to repair and must not tidy it away, or the next application
        # read would find a case whose Agent folder lost the only file it looks at.
        write_bytes(os.path.join(self.root, ar.POINTER_NAME),
                    json.dumps(ar.POINTER_UNPUBLISHED).encode('utf-8'))
        outcome = ar.recover(self.root)
        self.assertEqual(outcome['actions'], [ar.ACTION_NOTHING_TO_DO])
        self.assertFalse(outcome['pointerRepaired'])
        self.assertIsNone(outcome['current'])
        with open(os.path.join(self.root, ar.POINTER_NAME), encoding='utf-8') as handle:
            self.assertEqual(json.load(handle), ar.POINTER_UNPUBLISHED)

    def test_every_move_is_recorded_in_an_internal_ledger(self):
        # What replaced the pointer's "previous release" field: the relation lives
        # in the release layer's own ledger, both ends of every move, and the
        # ledger sits beside the pointer rather than inside any version - a record
        # an Agent could read would be a record a reader could be misled by.
        ar.publish(self.root, 'v1', fill_candidate)
        ar.publish(self.root, 'v2', fill_candidate)
        ledger_path = ar._ledger_path(self.root)
        self.assertTrue(os.path.isfile(ledger_path))
        self.assertEqual(os.path.dirname(ledger_path), os.path.dirname(self.root))
        with open(ledger_path, encoding='utf-8') as handle:
            before = json.load(handle)
        self.assertEqual(set(before), set(ar.LEDGER_KEYS))
        self.assertEqual([entry['kind'] for entry in before['entries']],
                         [ar.LEDGER_KIND_PUBLISHED, ar.LEDGER_KIND_PUBLISHED])
        self.assertEqual([entry['previousReleaseId'] for entry in before['entries']],
                         [None, 'v1'])
        ar.rollback(self.root, to='v1')
        with open(ledger_path, encoding='utf-8') as handle:
            after = json.load(handle)
        self.assertEqual(set(after['entries'][-1]), set(ar.LEDGER_ENTRY_KEYS))
        self.assertEqual((after['entries'][-1]['kind'], after['entries'][-1]['releaseId'],
                          after['entries'][-1]['previousReleaseId']),
                         (ar.LEDGER_KIND_ROLLED_BACK, 'v1', 'v2'))
        self.assertEqual([entry['kind'] for entry in after['entries'][:-1]],
                         [ar.LEDGER_KIND_PUBLISHED, ar.LEDGER_KIND_PUBLISHED])
        self.assertNotIn(os.path.basename(ledger_path),
                         os.listdir(os.path.join(self.root, ar.version_path('v2'))),
                         'the ledger is not part of any version an Agent may read')
        self.assertEqual([entry['kind'] for entry in ar.ledger(self.root)['entries']],
                         [ar.LEDGER_KIND_PUBLISHED, ar.LEDGER_KIND_PUBLISHED,
                          ar.LEDGER_KIND_ROLLED_BACK])

    # -- recovery ----------------------------------------------------------
    def test_bug03_failed_cleanup_preserves_journal_pointer_and_retry(self):
        from unittest.mock import patch
        ar.publish(self.root, 'v1', fill_candidate)
        started = ar.begin(self.root, 'v2')
        fill_candidate(started['stagingPath'])
        write_bytes(ar._journal_path(self.root) + '.next', b'interrupted journal')
        write_bytes(os.path.join(self.root, ar.POINTER_NEXT), b'interrupted pointer')
        before = snapshot(self.base)
        checkpoints = []

        def denied(path, ignore_errors=False):
            if not ignore_errors:
                raise PermissionError('staging is locked')

        with patch.object(ar.shutil, 'rmtree', side_effect=denied):
            with self.assertRaises(PermissionError):
                ar.recover(self.root, checkpoint=checkpoints.append)
        self.assertEqual(snapshot(self.base), before)
        self.assertEqual(checkpoints, [])
        self.assertEqual(ar._read_journal(self.root)['state'], 'staging')
        result = ar.recover(self.root)
        self.assertEqual(result['removedStaging'], [started['stagingName']])
        self.assertFalse(os.path.lexists(started['stagingPath']))
        self.assertEqual(ar._read_journal(self.root)['state'], 'idle')
        self.assertEqual(result['current']['releaseId'], 'v1')
        self.assertEqual(ar.recover(self.root)['removedStaging'], [])

    def test_bug03_silent_cleanup_cannot_be_reported_as_success(self):
        from unittest.mock import patch
        started = ar.begin(self.root, 'v1')
        fill_candidate(started['stagingPath'])
        with open(ar._journal_path(self.root), 'rb') as handle:
            journal = handle.read()
        with patch.object(ar.shutil, 'rmtree', return_value=None):
            with self.assertRaises(OSError):
                ar.recover(self.root)
        with open(ar._journal_path(self.root), 'rb') as handle:
            self.assertEqual(handle.read(), journal)
        self.assertTrue(os.path.isdir(started['stagingPath']))

    def test_bug03_partial_batch_failure_is_retryable_without_clearing_journal(self):
        from unittest.mock import patch
        first = ar.begin(self.root, 'v1')
        second = ar.begin(self.root, 'v2')
        for candidate in (first, second):
            fill_candidate(candidate['stagingPath'])
        names = ar._staging_names(self.root)
        remaining = os.path.join(self.base, names[1])
        before_journal = ar._read_journal(self.root)
        real_remove = shutil.rmtree

        def remove_then_fail(path, ignore_errors=False):
            if path == remaining:
                if not ignore_errors:
                    raise PermissionError('second candidate is locked')
                return
            real_remove(path)

        with patch.object(ar.shutil, 'rmtree', side_effect=remove_then_fail):
            with self.assertRaises(PermissionError):
                ar.recover(self.root)
        self.assertFalse(os.path.lexists(os.path.join(self.base, names[0])))
        self.assertTrue(os.path.isdir(remaining))
        self.assertEqual(ar._read_journal(self.root), before_journal)
        self.assertEqual(ar.recover(self.root)['removedStaging'], [names[1]])
        self.assertEqual(ar._read_journal(self.root)['state'], 'idle')

    def test_bug03_missing_child_is_not_mistaken_for_missing_candidate(self):
        from unittest.mock import patch
        started = ar.begin(self.root, 'v1')
        fill_candidate(started['stagingPath'])
        journal = ar._read_journal(self.root)
        with patch.object(ar.shutil, 'rmtree', side_effect=FileNotFoundError('missing child')):
            with self.assertRaises(OSError):
                ar.recover(self.root)
        self.assertEqual(ar._read_journal(self.root), journal)
        self.assertTrue(os.path.isdir(started['stagingPath']))

    def test_bug03_candidate_already_gone_is_safe_to_finish(self):
        from unittest.mock import patch
        started = ar.begin(self.root, 'v1')
        shutil.rmtree(started['stagingPath'])
        with patch.object(ar, '_staging_names', return_value=[started['stagingName']]):
            result = ar.recover(self.root)
        self.assertEqual(result['removedStaging'], [started['stagingName']])
        self.assertEqual(ar._read_journal(self.root)['state'], 'idle')

    @unittest.skipUnless(os.name == 'nt', 'Windows read-only deletion semantics')
    def test_bug03_real_readonly_file_preserves_pending_journal_until_retry(self):
        import stat
        started = ar.begin(self.root, 'v1')
        locked = os.path.join(started['stagingPath'], 'locked.txt')
        write_bytes(locked, b'synthetic pending candidate')
        before = snapshot(self.base)
        os.chmod(locked, stat.S_IREAD)
        try:
            with self.assertRaises(PermissionError):
                ar.recover(self.root)
            self.assertEqual(snapshot(self.base), before)
            self.assertEqual(ar._read_journal(self.root)['state'], 'staging')
        finally:
            if os.path.exists(locked):
                os.chmod(locked, stat.S_IWRITE | stat.S_IREAD)
        result = ar.recover(self.root)
        self.assertEqual(result['removedStaging'], [started['stagingName']])
        self.assertFalse(os.path.lexists(started['stagingPath']))
        self.assertEqual(ar._read_journal(self.root)['state'], 'idle')

    def test_bug02_sibling_roots_have_independent_journals_and_candidates(self):
        other = make_root(self.base, 'agent-other')
        first = ar.begin(self.root, 'v1')
        first_journal = ar._read_journal(self.root)
        second = ar.begin(other, 'v1')
        self.assertEqual(ar._read_journal(self.root), first_journal)
        self.assertEqual(ar.inspect(self.root)['staging'], [first['stagingName']])
        self.assertEqual(ar.inspect(other)['staging'], [second['stagingName']])
        self.assertNotEqual(ar._read_journal(other), first_journal)

    def test_bug02_recovery_preserves_every_byte_of_the_sibling_publish(self):
        other = make_root(self.base, 'agent-other')
        first = ar.begin(self.root, 'v1')
        second = ar.begin(other, 'v1')
        fill_candidate(first['stagingPath'])
        fill_candidate(second['stagingPath'])
        foreign = snapshot(second['stagingPath'])
        journal = ar._read_journal(other)
        # Recovery runs in a fresh process: ownership must survive a restart,
        # rather than depending on an in-memory list of sessions.
        run = subprocess.run([sys.executable, '-B', '-c',
                              'import sys,json; sys.path.insert(0,sys.argv[1]); '
                              'from desensitizer_core.publish import atomic_release as ar; '
                              'print(json.dumps(ar.recover(sys.argv[2])))',
                              os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                              self.root], capture_output=True, text=True, check=True, timeout=30)
        recovered = json.loads(run.stdout)
        self.assertEqual(recovered['removedStaging'], [first['stagingName']])
        self.assertTrue(os.path.isdir(second['stagingPath']))
        self.assertEqual(snapshot(second['stagingPath']), foreign)
        self.assertEqual(ar._read_journal(other), journal)
        prepared = ar.prepare(second['stagingPath'], 'v1')
        ar.commit(other, second['stagingPath'], 'v1', prepared['manifestDigest'])
        ar.switch(other, 'v1')
        self.assertEqual(ar.inspect(other)['current']['releaseId'], 'v1')
        self.assertEqual(ar.recover(self.root)['removedStaging'], [])

    def test_bug02_journal_next_and_corruption_are_scoped_to_one_root(self):
        other = make_root(self.base, 'agent-other')
        ar.begin(self.root, 'v1')
        second = ar.begin(other, 'v1')
        def journal_path(root):
            canonical = os.path.normcase(os.path.realpath(root)).replace('\\', '/')
            key = hashlib.sha256(canonical.encode('utf-8')).hexdigest()
            return os.path.join(self.base, ar.JOURNAL_NAME[:-5] + '-' + key + '.json')
        own, foreign = journal_path(self.root), journal_path(other)
        write_bytes(own + '.next', b'own interrupted journal')
        write_bytes(foreign + '.next', b'foreign interrupted journal')
        write_bytes(foreign, b'foreign corrupt journal')
        ar.recover(self.root)
        self.assertFalse(os.path.exists(own + '.next'))
        self.assertTrue(os.path.isdir(second['stagingPath']))
        with open(foreign + '.next', 'rb') as handle:
            self.assertEqual(handle.read(), b'foreign interrupted journal')
        before = snapshot(self.base)
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.recover(other)
        self.assertEqual(caught.exception.code, ar.CODE_JOURNAL_INVALID)
        self.assertEqual(snapshot(self.base), before)

    def test_bug02_orphan_before_journal_write_only_belongs_to_its_root(self):
        from unittest.mock import patch
        other = make_root(self.base, 'agent-other')
        second = ar.begin(other, 'v1')
        fill_candidate(second['stagingPath'])
        with patch.object(ar, '_write_journal', side_effect=OSError('interrupted')):
            with self.assertRaises(OSError):
                ar.begin(self.root, 'v1')
        orphan = ar.inspect(self.root)['staging']
        self.assertEqual(len(orphan), 1)
        self.assertNotIn(second['stagingName'], orphan)
        before = snapshot(second['stagingPath'])
        self.assertEqual(ar.recover(self.root)['removedStaging'], orphan)
        self.assertEqual(snapshot(second['stagingPath']), before)

    def test_bug02_legacy_unowned_material_is_never_claimed_or_deleted(self):
        legacy = os.path.join(self.base, ar.STAGING_PREFIX + '00000000-0000-4000-8000-000000000000')
        os.mkdir(legacy)
        fill_candidate(legacy)
        write_bytes(os.path.join(self.base, ar.JOURNAL_NAME), b'legacy journal')
        write_bytes(os.path.join(self.base, ar.JOURNAL_STRAY), b'legacy next')
        before = snapshot(self.base)
        self.assertEqual(ar.inspect(self.root)['staging'], [])
        self.assertEqual(ar.recover(self.root)['removedStaging'], [])
        self.assertEqual(snapshot(self.base), before)

    def test_bug02_root_aliases_reopen_the_same_scope(self):
        started = ar.begin(self.root, 'v1')
        alias = os.path.join(self.root, '.')
        if os.name == 'nt':
            alias = alias.upper()
        self.assertEqual(ar.inspect(alias)['staging'], [started['stagingName']])
        self.assertEqual(ar.recover(alias)['removedStaging'], [started['stagingName']])

    def test_a_candidate_left_behind_is_removed_and_the_pointer_is_left_alone(self):
        ar.publish(self.root, 'v1', fill_candidate)
        started = ar.begin(self.root, 'v9')
        before = snapshot(self.root)
        result = ar.recover(self.root)
        self.assertEqual(result['removedStaging'], [started['stagingName']])
        self.assertFalse(result['pointerRepaired'])
        self.assertEqual(result['current']['releaseId'], 'v1')
        self.assertEqual(snapshot(self.root), before,
                         'nothing inside the root was touched')
        self.assertFalse(os.path.exists(started['stagingPath']))
        self.assertTrue(result['after']['consistent'], result['after']['issues'])

    def test_an_unfinished_pointer_next_is_removed_and_the_old_pointer_is_kept(self):
        ar.publish(self.root, 'v1', fill_candidate)
        with open(os.path.join(self.root, ar.POINTER_NEXT), 'wb') as handle:
            handle.write(b'{"half": ')
        self.assertFalse(ar.inspect(self.root)['consistent'])
        result = ar.recover(self.root)
        self.assertFalse(os.path.exists(os.path.join(self.root, ar.POINTER_NEXT)))
        self.assertEqual(result['current']['releaseId'], 'v1')
        self.assertTrue(result['after']['consistent'], result['after']['issues'])

    def test_a_lost_pointer_is_put_back_when_there_is_only_one_candidate(self):
        ar.publish(self.root, 'v1', fill_candidate)
        os.remove(os.path.join(self.root, ar.POINTER_NAME))
        result = ar.recover(self.root)
        self.assertTrue(result['pointerRepaired'])
        self.assertEqual(result['current']['releaseId'], 'v1')
        self.assertTrue(result['after']['consistent'], result['after']['issues'])

    def test_a_lost_pointer_with_two_candidates_is_refused_and_changes_nothing(self):
        ar.publish(self.root, 'v1', fill_candidate)
        ar.publish(self.root, 'v2', fill_candidate)
        os.remove(os.path.join(self.root, ar.POINTER_NAME))
        started = ar.begin(self.root, 'v9')
        before_root = snapshot(self.root)
        before_parent = sorted(os.listdir(self.base))
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.recover(self.root)
        self.assertEqual(caught.exception.code, ar.CODE_POINTER_DANGLING)
        self.assertEqual(snapshot(self.root), before_root,
                         'a recovery that refuses must change nothing at all')
        self.assertEqual(sorted(os.listdir(self.base)), before_parent,
                         'not even the candidate that was waiting to be cleaned')
        self.assertTrue(os.path.isdir(started['stagingPath']))

    def test_a_pointer_naming_a_missing_version_falls_back_only_to_a_single_one(self):
        ar.publish(self.root, 'v1', fill_candidate)
        ar.publish(self.root, 'v2', fill_candidate)
        shutil.rmtree(os.path.join(self.root, ar.VERSIONS_DIR, 'v2'))
        result = ar.recover(self.root)
        self.assertEqual(result['current']['releaseId'], 'v1')
        self.assertTrue(result['pointerRepaired'])
        self.assertTrue(result['after']['consistent'], result['after']['issues'])

    def test_a_version_edited_after_publication_is_never_routed_around(self):
        # Two ways an outside edit can show, and neither is repaired by pointing
        # somewhere else: the manifest can be replaced, or the material can be
        # changed while the manifest still claims the old bytes.  The second is
        # the one a digest comparison alone would miss.
        ar.publish(self.root, 'v1', fill_candidate)
        ar.publish(self.root, 'v2', fill_candidate)
        current = os.path.join(self.root, ar.VERSIONS_DIR, 'v2')
        with open(os.path.join(current, ar.MANIFEST_NAME), 'ab') as handle:
            handle.write(b' ')
        before = snapshot(self.root)
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.recover(self.root)
        self.assertEqual(caught.exception.code, ar.CODE_POINTER_DANGLING)
        self.assertEqual(snapshot(self.root), before)

        # The first edit is undone by hand, and the canonical bytes are restored
        # exactly, so the second run starts from a version the pointer agrees with.
        with open(os.path.join(current, ar.MANIFEST_NAME), 'rb') as handle:
            manifest = json.loads(handle.read().decode('utf-8'))
        with open(os.path.join(current, ar.MANIFEST_NAME), 'wb') as handle:
            handle.write(ar._encode(manifest))
        with open(os.path.join(current, 'documents', 'd1.md'), 'wb') as handle:
            handle.write(('# 换过一段\n').encode('utf-8'))
        self.assertEqual(ar.inspect(self.root)['current']['releaseId'], 'v2')
        before = snapshot(self.root)
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.recover(self.root)
        self.assertEqual(caught.exception.code, ar.CODE_POINTER_DANGLING)
        self.assertIn('bytes-do-not-match-the-manifest', caught.exception.detail)
        self.assertEqual(snapshot(self.root), before)

    def test_a_journal_this_layer_cannot_read_is_refused_and_changes_nothing(self):
        ar.publish(self.root, 'v1', fill_candidate)
        journal = ar._journal_path(self.root)
        with open(journal, 'wb') as handle:
            handle.write(b'not json at all')
        before = snapshot(self.root)
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.recover(self.root)
        self.assertEqual(caught.exception.code, ar.CODE_JOURNAL_INVALID)
        self.assertEqual(snapshot(self.root), before)
        with open(journal, 'rb') as handle:
            self.assertEqual(handle.read(), b'not json at all')

    def test_recovery_reports_the_publish_that_was_in_flight(self):
        started = ar.begin(self.root, 'v1')
        fill_candidate(started['stagingPath'])
        prepared = ar.prepare(started['stagingPath'], 'v1')
        ar.commit(self.root, started['stagingPath'], 'v1', prepared['manifestDigest'])
        ar._write_journal(self.root, {'state': 'committed', 'releaseId': 'v1', 'staging': None})
        state = ar.inspect(self.root)
        self.assertIn('journal:in-flight', state['issues'])
        self.assertEqual(state['staging'], [], 'the candidate became the version')
        result = ar.recover(self.root)
        self.assertEqual(result['pending'], {'state': 'committed', 'releaseId': 'v1',
                                            'staging': None})
        # A committed version is never deleted: it is a whole release, and it is
        # exactly what finishing the interrupted publish needs.  With one version
        # on disk and no pointer, putting the pointer back is not a guess.
        self.assertTrue(os.path.isdir(os.path.join(self.root, ar.VERSIONS_DIR, 'v1')))
        self.assertTrue(result['pointerRepaired'])
        self.assertEqual(result['current']['releaseId'], 'v1')
        self.assertTrue(result['after']['consistent'], result['after']['issues'])
        self.assertEqual(result['actions'],
                         ['%s:v1' % ar.ACTION_REPAIRED_POINTER, ar.ACTION_CLEARED_JOURNAL])

    def test_explicit_discard_keeps_a_committed_first_version_unclaimed(self):
        started = ar.begin(self.root, 'v1')
        fill_candidate(started['stagingPath'])
        prepared = ar.prepare(started['stagingPath'], 'v1')
        ar.commit(self.root, started['stagingPath'], 'v1', prepared['manifestDigest'])
        ar._write_journal(self.root, {'state': 'committed', 'releaseId': 'v1', 'staging': None})
        before_versions = sorted(os.listdir(os.path.join(self.root, ar.VERSIONS_DIR)))
        result = ar.recover(self.root, adopt=False)
        self.assertFalse(result['pointerRepaired'])
        self.assertIsNone(result['current'])
        self.assertEqual(result['unreferenced'], ['v1'])
        self.assertEqual(sorted(os.listdir(os.path.join(self.root, ar.VERSIONS_DIR))), before_versions)
        self.assertFalse(os.path.exists(os.path.join(self.root, ar.POINTER_NAME)))
        self.assertIn('%s:v1' % ar.ACTION_KEPT_UNREFERENCED, result['actions'])
        self.assertIn(ar.ACTION_CLEARED_JOURNAL, result['actions'])
        self.assertIsNone(ar.inspect(self.root)['current'], 'restart must still see no published version')

    def test_explicit_discard_keeps_the_old_pointer_and_both_versions(self):
        ar.publish(self.root, 'v1', fill_candidate)
        started = ar.begin(self.root, 'v2')
        fill_candidate(started['stagingPath'])
        prepared = ar.prepare(started['stagingPath'], 'v2')
        ar.commit(self.root, started['stagingPath'], 'v2', prepared['manifestDigest'])
        ar._write_journal(self.root, {'state': 'committed', 'releaseId': 'v2', 'staging': None})
        pointer_path = os.path.join(self.root, ar.POINTER_NAME)
        with open(pointer_path, 'rb') as stream:
            before_pointer = stream.read()
        before_versions = sorted(os.listdir(os.path.join(self.root, ar.VERSIONS_DIR)))
        result = ar.recover(self.root, adopt=False)
        self.assertFalse(result['pointerRepaired'])
        self.assertEqual(result['current']['releaseId'], 'v1')
        self.assertEqual(result['unreferenced'], ['v2'])
        with open(pointer_path, 'rb') as stream:
            self.assertEqual(stream.read(), before_pointer)
        self.assertEqual(sorted(os.listdir(os.path.join(self.root, ar.VERSIONS_DIR))), before_versions)

    def test_explicit_adoption_selects_a_named_candidate_beside_an_old_current(self):
        ar.publish(self.root, 'v1', fill_candidate)
        started = ar.begin(self.root, 'v2')
        fill_candidate(started['stagingPath'])
        prepared = ar.prepare(started['stagingPath'], 'v2')
        ar.commit(self.root, started['stagingPath'], 'v2', prepared['manifestDigest'])
        ar._write_journal(self.root, {'state': 'committed', 'releaseId': 'v2', 'staging': None})
        before_versions = sorted(os.listdir(os.path.join(self.root, ar.VERSIONS_DIR)))
        try:
            result = ar.recover(self.root, adopt=True, to='v2')
        except TypeError as error:
            self.fail('recover must accept the lawyer-selected candidate: %s' % error)
        self.assertTrue(result['pointerRepaired'])
        self.assertEqual(result['current']['releaseId'], 'v2')
        self.assertEqual(sorted(os.listdir(os.path.join(self.root, ar.VERSIONS_DIR))), before_versions)
        self.assertIn('%s:v2' % ar.ACTION_REPAIRED_POINTER, result['actions'])

    def test_explicit_adoption_checks_pointer_bytes_before_any_cleanup(self):
        ar.publish(self.root, 'v1', fill_candidate)
        started = ar.begin(self.root, 'v2')
        fill_candidate(started['stagingPath'])
        prepared = ar.prepare(started['stagingPath'], 'v2')
        ar.commit(self.root, started['stagingPath'], 'v2', prepared['manifestDigest'])
        pointer_before = snapshot(os.path.join(self.root, ar.POINTER_NAME))
        journal_before = snapshot(ar._journal_path(self.root))
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.recover(self.root, adopt=True, to='v2',
                       expected_pointer_sha256='0' * 64)
        self.assertEqual(caught.exception.code, ar.CODE_POINTER_DRIFT)
        self.assertEqual(snapshot(os.path.join(self.root, ar.POINTER_NAME)), pointer_before)
        self.assertEqual(snapshot(ar._journal_path(self.root)), journal_before)

    def _candidate_with_current(self):
        ar.publish(self.root, 'v1', fill_candidate)
        started = ar.begin(self.root, 'v2')
        fill_candidate(started['stagingPath'])
        prepared = ar.prepare(started['stagingPath'], 'v2')
        ar.commit(self.root, started['stagingPath'], 'v2', prepared['manifestDigest'])
        ar._write_journal(self.root, {'state': 'committed', 'releaseId': 'v2', 'staging': None})
        pointer = os.path.join(self.root, ar.POINTER_NAME)
        return prepared, pointer, ar._read_bytes(pointer)

    def test_adoption_manifest_witness_matches_the_selected_version(self):
        prepared, pointer, before = self._candidate_with_current()
        result = ar.recover(self.root, adopt=True, to='v2',
                            expected_pointer_sha256=hashlib.sha256(before).hexdigest(),
                            expected_manifest_sha256=prepared['manifestDigest'])
        self.assertTrue(result['pointerRepaired'])
        self.assertEqual(result['current']['releaseId'], 'v2')
        self.assertEqual(result['current']['manifestSha256'], prepared['manifestDigest'])
        self.assertEqual(sorted(os.listdir(os.path.join(self.root, ar.VERSIONS_DIR))), ['v1', 'v2'])

    def test_adoption_wrong_manifest_witness_refuses_before_cleanup(self):
        _prepared, _pointer, before_pointer = self._candidate_with_current()
        before = snapshot(self.root)
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.recover(self.root, adopt=True, to='v2',
                       expected_pointer_sha256=hashlib.sha256(before_pointer).hexdigest(),
                       expected_manifest_sha256='0' * 64)
        self.assertEqual(caught.exception.code, ar.CODE_CANDIDATE_DRIFT)
        self.assertEqual(snapshot(self.root), before)

    def test_adoption_pointer_change_at_switch_is_preserved(self):
        _prepared, pointer, before = self._candidate_with_current()
        foreign = before + b'\n'
        original_switch = ar.switch
        def changed(*args, **kwargs):
            write_bytes(pointer, foreign)
            return original_switch(*args, **kwargs)
        with patch.object(ar, 'switch', side_effect=changed):
            with self.assertRaises(ar.AtomicReleaseError) as caught:
                ar.recover(self.root, adopt=True, to='v2',
                           expected_pointer_sha256=hashlib.sha256(before).hexdigest())
        self.assertEqual(caught.exception.code, ar.CODE_POINTER_DRIFT)
        self.assertEqual(ar._read_bytes(pointer), foreign)
        self.assertTrue(os.path.isdir(os.path.join(self.root, ar.VERSIONS_DIR, 'v2')))

    def test_adoption_pointer_change_after_flush_is_preserved(self):
        _prepared, pointer, before = self._candidate_with_current()
        foreign = before + b'\n'
        original_write = ar._write_by_single_rename
        def changed(target, data, *args, **kwargs):
            if target == pointer:
                callback = kwargs.get('checkpoint')
                def after_flush(stage):
                    if stage == 'pointer-written':
                        write_bytes(pointer, foreign)
                    if callback is not None:
                        callback(stage)
                kwargs['checkpoint'] = after_flush
            return original_write(target, data, *args, **kwargs)
        with patch.object(ar, '_write_by_single_rename', side_effect=changed):
            with self.assertRaises(ar.AtomicReleaseError) as caught:
                ar.recover(self.root, adopt=True, to='v2',
                           expected_pointer_sha256=hashlib.sha256(before).hexdigest())
        self.assertEqual(caught.exception.code, ar.CODE_POINTER_DRIFT)
        self.assertEqual(ar._read_bytes(pointer), foreign)
        self.assertTrue(os.path.isdir(os.path.join(self.root, ar.VERSIONS_DIR, 'v2')))

    def test_adoption_manifest_change_at_switch_does_not_move_the_pointer(self):
        prepared, pointer, before = self._candidate_with_current()
        manifest = os.path.join(self.root, ar.VERSIONS_DIR, 'v2', ar.MANIFEST_NAME)
        original_switch = ar.switch
        def changed(*args, **kwargs):
            write_bytes(manifest, ar._read_bytes(manifest) + b'\n')
            return original_switch(*args, **kwargs)
        with patch.object(ar, 'switch', side_effect=changed):
            with self.assertRaises(ar.AtomicReleaseError) as caught:
                ar.recover(self.root, adopt=True, to='v2',
                           expected_pointer_sha256=hashlib.sha256(before).hexdigest(),
                           expected_manifest_sha256=prepared['manifestDigest'])
        self.assertEqual(caught.exception.code, ar.CODE_CANDIDATE_DRIFT)
        self.assertEqual(ar._read_bytes(pointer), before)
        self.assertTrue(os.path.isfile(manifest))

    def test_explicit_discard_never_guesses_between_two_unclaimed_versions(self):
        ar.publish(self.root, 'v1', fill_candidate)
        ar.publish(self.root, 'v2', fill_candidate)
        os.remove(os.path.join(self.root, ar.POINTER_NAME))
        started = ar.begin(self.root, 'v9')
        before_versions = sorted(os.listdir(os.path.join(self.root, ar.VERSIONS_DIR)))
        result = ar.recover(self.root, adopt=False)
        self.assertEqual(result['removedStaging'], [started['stagingName']])
        self.assertIsNone(result['current'])
        self.assertFalse(result['pointerRepaired'])
        self.assertEqual(result['unreferenced'], ['v1', 'v2'])
        self.assertEqual(sorted(os.listdir(os.path.join(self.root, ar.VERSIONS_DIR))), before_versions)
        self.assertFalse(os.path.exists(os.path.join(self.root, ar.POINTER_NAME)))

    def test_explicit_discard_requires_a_boolean_choice(self):
        before = snapshot(self.root)
        with self.assertRaises(ar.AtomicReleaseError) as caught:
            ar.recover(self.root, adopt=0)
        self.assertEqual(caught.exception.code, ar.CODE_CANDIDATE_INVALID)
        self.assertEqual(snapshot(self.root), before)

    def test_a_journal_naming_a_candidate_that_is_gone_is_still_believed(self):
        ar.publish(self.root, 'v1', fill_candidate)
        ar._write_journal(self.root, {'state': 'staging',
                                      'releaseId': None, 'staging': ar.STAGING_PREFIX + '0' * 8})
        state = ar.inspect(self.root)
        self.assertIn('journal:in-flight', state['issues'])
        result = ar.recover(self.root)
        self.assertEqual(result['pending']['state'], 'staging')
        self.assertTrue(result['after']['consistent'], result['after']['issues'])

    def test_inspecting_writes_nothing(self):
        ar.publish(self.root, 'v1', fill_candidate)
        started = ar.begin(self.root, 'v9')
        before_root, before_parent = snapshot(self.root), snapshot(self.base)
        ar.inspect(self.root)
        self.assertEqual(snapshot(self.root), before_root)
        self.assertEqual(snapshot(self.base), before_parent)
        self.assertEqual(ar._staging_names(self.root), [started['stagingName']])

    def test_inspect_does_not_treat_denied_pointer_journal_or_ledger_as_absent(self):
        ar.publish(self.root, 'v1', fill_candidate)
        paths = ((os.path.join(self.root, ar.POINTER_NAME),
                  'pointer:SENSITIVE_PUBLISH_POINTER_INVALID'),
                 (ar._journal_path(self.root),
                  'journal:SENSITIVE_PUBLISH_JOURNAL_INVALID'),
                 (ar._ledger_path(self.root),
                  'ledger:SENSITIVE_PUBLISH_LEDGER_INVALID'))
        original_stat = os.stat
        for target, issue in paths:
            with self.subTest(target=target):
                def denied(path, *args, **kwargs):
                    if os.fspath(path) == target:
                        raise PermissionError(13, 'access denied', target)
                    return original_stat(path, *args, **kwargs)
                with patch.object(os, 'stat', side_effect=denied):
                    state = ar.inspect(self.root)
                self.assertIn(issue, state['issues'])

    def test_inspect_refuses_a_status_name_that_exists_but_does_not_resolve(self):
        ar.publish(self.root, 'v1', fill_candidate)
        pointer = os.path.join(self.root, ar.POINTER_NAME)
        original_stat = os.stat
        def unresolved(path, *args, **kwargs):
            if os.fspath(path) == pointer:
                raise FileNotFoundError(2, 'target not found', pointer)
            return original_stat(path, *args, **kwargs)
        with patch.object(os, 'stat', side_effect=unresolved):
            state = ar.inspect(self.root)
        self.assertIn('pointer:SENSITIVE_PUBLISH_POINTER_INVALID', state['issues'])

    def test_inspect_refuses_denied_versions_or_manifest_instead_of_hiding_them(self):
        ar.publish(self.root, 'v1', fill_candidate)
        versions = os.path.join(self.root, ar.VERSIONS_DIR)
        manifest = os.path.join(versions, 'v1', ar.MANIFEST_NAME)
        from desensitizer_core.sensitive import checked_io
        original_stat, original_listdir, original_open = os.stat, os.listdir, checked_io.reader
        for stage, target in (('versions-stat', versions), ('manifest-stat', manifest)):
            with self.subTest(stage=stage):
                def denied(path, *args, **kwargs):
                    if os.fspath(path) == target:
                        raise PermissionError(13, 'access denied', target)
                    return original_stat(path, *args, **kwargs)
                with patch.object(os, 'stat', side_effect=denied):
                    with self.assertRaises(ar.AtomicReleaseError) as caught:
                        ar.inspect(self.root)
                self.assertEqual(caught.exception.code, ar.CODE_CANDIDATE_INVALID)
        def denied_list(path):
            if os.fspath(path) == versions:
                raise PermissionError(13, 'access denied', versions)
            return original_listdir(path)
        with patch.object(os, 'listdir', side_effect=denied_list):
            with self.assertRaises(ar.AtomicReleaseError) as caught:
                ar.inspect(self.root)
        self.assertEqual(caught.exception.code, ar.CODE_CANDIDATE_INVALID)
        def denied_open(path, *args, **kwargs):
            if os.fspath(path) == manifest:
                raise PermissionError(13, 'access denied', manifest)
            return original_open(path, *args, **kwargs)
        with patch.object(checked_io, 'reader', side_effect=denied_open):
            with self.assertRaises(ar.AtomicReleaseError) as caught:
                ar.inspect(self.root)
        self.assertEqual(caught.exception.code, ar.CODE_CANDIDATE_INVALID)

    def test_inspect_refuses_denied_parent_listing_and_stray_presence_checks(self):
        ar.begin(self.root, 'v1')
        original_listdir, original_stat = os.listdir, os.stat
        def denied_list(path):
            if os.fspath(path) == self.base:
                raise PermissionError(13, 'access denied', self.base)
            return original_listdir(path)
        with patch.object(os, 'listdir', side_effect=denied_list):
            with self.assertRaises(ar.AtomicReleaseError) as caught:
                ar.inspect(self.root)
        self.assertEqual(caught.exception.code, ar.CODE_STAGING_INVALID)
        for target, code in ((os.path.join(self.root, ar.POINTER_NEXT), ar.CODE_ROOT_INVALID),
                             (os.path.join(self.root, ar.ROOT_INSTRUCTIONS + '.next'), ar.CODE_ROOT_INVALID),
                             (ar._journal_path(self.root) + '.next', ar.CODE_JOURNAL_INVALID),
                             (ar._ledger_path(self.root) + '.next', ar.CODE_LEDGER_INVALID)):
            with self.subTest(target=target):
                write_bytes(target, b'partial')
                def denied(path, *args, **kwargs):
                    if os.fspath(path) == target:
                        raise PermissionError(13, 'access denied', target)
                    return original_stat(path, *args, **kwargs)
                with patch.object(os, 'stat', side_effect=denied):
                    with self.assertRaises(ar.AtomicReleaseError) as caught:
                        ar.inspect(self.root)
                self.assertEqual(caught.exception.code, code)
                os.remove(target)

    def test_inspecting_never_names_a_path_on_this_machine(self):
        ar.publish(self.root, 'v1', fill_candidate)
        started = ar.begin(self.root, 'v9')
        ar._write_journal(self.root, {'state': 'staging', 'releaseId': None,
                                      'staging': started['stagingName']})
        state = ar.inspect(self.root)
        text = json.dumps(state, ensure_ascii=False)
        self.assertNotIn(self.base, text)
        self.assertNotIn(self.root, text)
        # A release is named by its number, and where it lives is derivable from
        # that number - so the inspection has no path to leak in the first place.
        self.assertEqual(state['current']['releaseId'], 'v1')
        self.assertEqual([version['releaseId'] for version in state['versions']], ['v1'])
        self.assertNotIn('versionPath', text)

    # -- the pipeline this board publishes ---------------------------------
    def test_what_the_layers_below_build_is_what_this_board_publishes(self):
        # The candidate is produced by T07.3 into the staging directory and read
        # by T07.2, so the thing this board makes visible is a real release rather
        # than a directory of files that look like one.  The report comes from
        # T07.1 rather than from a hand-written dictionary: a report assembled by
        # this test would be a shape this test believes in.
        from desensitizer_core.publish import safe_markdown as sm
        release_id = '7f3a1c2e-9b4d-4a61-8c05-2d6e8f1b3a47'
        source = os.path.join(self.base, 'src')
        os.makedirs(os.path.join(source, 'documents'))
        os.makedirs(os.path.join(source, 'assets'))
        with open(os.path.join(source, 'assets', 'a1.png'), 'wb') as handle:
            handle.write(PNG)
        with open(os.path.join(source, 'documents', 'internal-notes.md'), 'wb') as handle:
            handle.write(('# 内部\n').encode('utf-8'))
        raw = '# 材料一\n\n这段文字里有一处 [外链](https://example.invalid/x)。\n'
        report = sm.sanitize([{'documentId': DOCUMENT_ID,
                               'path': 'versions/%s/documents/%s.md' % (release_id, DOCUMENT_ID),
                               'markdown': raw}], release_id)
        document = report['documents'][0]
        removals = sorted((span for finding in document['findings']
                           for span in finding['removals']), key=lambda item: item['start'])
        pieces, cursor = [], 0
        for span in removals:
            pieces.append(raw[cursor:span['start']])
            cursor = span['end']
        pieces.append(raw[cursor:])
        safe = ''.join(pieces)
        with open(os.path.join(source, 'documents', DOCUMENT_ID + '.md'), 'wb') as handle:
            handle.write(safe.encode('utf-8'))

        provenance = {'reportDigest': report['reportDigest']}

        def fill(staging):
            plan = ra.plan(source, staging)
            ra.build(source, staging, plan['planDigest'])
            provenance['sourcePlanDigest'] = plan['planDigest']
            documents = ai.write_version_documents(staging, report)
            provenance['indexDigest'] = documents['payload']['indexDigest']

        result = ar.publish(self.root, release_id, fill, provenance=provenance)
        version = os.path.join(self.root, ar.version_path(release_id))
        self.assertTrue(os.path.isfile(os.path.join(version, ai.BOUNDARY_FILES[0][0])))
        self.assertTrue(os.path.isfile(os.path.join(version, ai.SAFETY_REPORT_NAME)))
        self.assertTrue(os.path.isfile(os.path.join(version, 'documents', DOCUMENT_ID + '.md')))
        self.assertFalse(os.path.exists(os.path.join(version, 'documents', 'internal-notes.md')),
                         'the material nobody allowed stayed in the source')
        with open(os.path.join(version, ar.MANIFEST_NAME), 'rb') as handle:
            manifest = json.loads(handle.read().decode('utf-8'))
        self.assertEqual(manifest['provenance'], provenance)
        self.assertEqual(set(manifest['provenance']), set(ar.PROVENANCE_KEYS))
        # And the index the layer below produced still reads this version back:
        # a version this board made visible is one T07.2 can describe again.
        index, _instructions = ai.build_index(version, report)
        self.assertEqual(index['releaseId'], release_id)
        self.assertEqual(result['entryCount'], manifest['counts']['entryCount'])
        self.assertEqual(result['entryCount'], len(os.listdir(os.path.join(version, 'documents')))
                         + len(os.listdir(os.path.join(version, 'assets'))) + len(ar.ROOT_FILES))


if __name__ == '__main__':
    unittest.main()

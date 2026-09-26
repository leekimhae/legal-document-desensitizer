"""Unit tests for the release allowlist (T07.3, `release-allowlist-v1`).

The trees these tests work on are built here rather than checked in, because the
two things this layer can only learn from a real filesystem do not survive being
written down as data: a hardlink whose bytes have a second name (`os.path.islink`
answers `False`, because a hardlink *is* the file) and a directory junction that
lands elsewhere (`os.path.islink` answers `False` too, while a walk goes straight
into it).  Both are stopped by a question asked of the path rather than of the
link's kind, and a test that described them in a dictionary would be measuring a
`startswith` on a string this file invented.

The third thing that cannot be described is the separator.  `os.path.realpath`
on Windows hands back backslashes, and a path compared after splitting on `/`
is one component long - which makes "is the target inside the source?" answer
`False` for a directory that is genuinely nested.  That was measured here, not
imagined: `test_a_target_under_the_source_is_refused` is a regression test for a
bug this file's first run found.
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).absolute().parents[1]))
from desensitizer_core.publish import release_allowlist as ra  # noqa: E402

REPO = Path(__file__).absolute().parents[2]
BASE = REPO / '.runtime' / 't073-unit'
PNG = bytes.fromhex('89504e470d0a1a0a') + b'\x00' * 24


def _link(path, target, kind='J'):
    """A real junction or hardlink, or a failure that says so.

    Returned rather than skipped: this environment creates both without
    elevation, and a test that quietly passed because the link was never made
    would be measuring the absence of the thing it is named after.
    """
    os.makedirs(os.path.dirname(path), exist_ok=True)
    result = subprocess.run(['cmd.exe', '/c', 'mklink', '/%s' % kind, path, target],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if result.returncode != 0 or not os.path.exists(path):
        raise AssertionError('本机拒绝创建链接（%s），这条测试无法测量' % path)


def _write(root, relative, data):
    full = os.path.join(str(root), *relative.split('/'))
    os.makedirs(os.path.dirname(full), exist_ok=True)
    mode = 'wb' if isinstance(data, bytes) else 'w'
    with open(full, mode, **({} if isinstance(data, bytes) else {'encoding': 'utf-8'})) as handle:
        handle.write(data)
    return full


def _snapshot(root):
    """Every file under `root`: size, mtime and bytes.

    Taken around the read-only step, because "planning writes nothing" is a
    claim about a tree and not about a line of code.
    """
    found = {}
    for directory, _children, files in os.walk(str(root)):
        for name in files:
            full = os.path.join(directory, name)
            info = os.stat(full)
            with open(full, 'rb') as handle:
                data = handle.read()
            found[os.path.relpath(full, str(root)).replace('\\', '/')] = (
                info.st_size, info.st_mtime_ns, hashlib.sha256(data).hexdigest())
    return found


def _file_metadata(root):
    records = []
    for directory, _children, files in os.walk(str(root)):
        for name in files:
            full = os.path.join(directory, name)
            with open(full, 'rb') as handle:
                data = handle.read()
            records.append({'path': os.path.relpath(full, str(root)).replace('\\', '/'),
                            'byteSize': len(data), 'digest': hashlib.sha256(data).hexdigest()})
    return records


class ReleaseTestCase(unittest.TestCase):
    def setUp(self):
        shutil.rmtree(str(BASE), ignore_errors=True)
        self.source = BASE / 'src'
        self.target = BASE / 'out'
        os.makedirs(str(self.source), exist_ok=True)

    def tearDown(self):
        shutil.rmtree(str(BASE), ignore_errors=True)

    def good(self):
        """Two documents and one asset: a source this layer has no argument with."""
        _write(self.source, 'documents/a1b2c3d4-1111-4a11-8a11-111111111111.md', '第一份材料的正文')
        _write(self.source, 'documents/鉴定意见-附表.md', '鉴定意见附表的正文')
        _write(self.source, 'assets/b2c3d4e5-6666-4b66-8b66-666666666666.png', PNG)

    def refused(self, relative, code, data='内容'):
        _write(self.source, relative, data)
        plan = ra.plan(str(self.source), str(self.target))
        found = {item['path']: item['code'] for item in plan['refused']}
        self.assertEqual(found.get(relative), code,
                         '`%s` 应被拒为 %s，实测 %s' % (relative, code, found.get(relative)))
        return plan


class TestTargetJunctions(ReleaseTestCase):
    def check_junction(self, *, nested=False, occupied=False, dangling=False):
        plan = ra.plan(str(self.source), str(self.target))
        outside = BASE / 'outside'
        outside.mkdir()
        if occupied:
            _write(outside, 'sentinel.txt', b'unchanged')
        link = self.target
        target = link / 'new' / 'release' if nested else link
        _link(str(link), str(outside))
        try:
            if dangling:
                outside.rmdir()
            before = _snapshot(outside)
            names = sorted(os.listdir(outside)) if outside.exists() else None
            for operation in (lambda: ra.plan(str(self.source), str(target)),
                              lambda: ra.build(str(self.source), str(target), plan['planDigest'])):
                with self.subTest(operation=operation):
                    with self.assertRaises(ra.ReleaseAllowlistError) as caught:
                        operation()
                    self.assertEqual(caught.exception.code, ra.CODE_TARGET_INVALID)
                    self.assertEqual(_snapshot(outside), before)
                    self.assertEqual(sorted(os.listdir(outside)) if outside.exists() else None, names)
            self.assertEqual(_snapshot(self.source), self.source_before)
        finally:
            # Remove only the junction entry, never recursively delete its target.
            os.rmdir(link)

    def setUp(self):
        super().setUp()
        self.good()
        self.source_before = _snapshot(self.source)

    def test_empty_target_junction_is_refused(self):
        self.check_junction()

    def test_occupied_target_junction_is_invalid_not_merely_nonempty(self):
        self.check_junction(occupied=True)

    def test_absent_target_beneath_a_junction_is_refused(self):
        self.check_junction(nested=True)

    def test_dangling_target_junction_is_refused(self):
        self.check_junction(dangling=True)

    def test_ordinary_empty_target_remains_supported(self):
        self.target.mkdir()
        plan = ra.plan(str(self.source), str(self.target))
        record = ra.build(str(self.source), str(self.target), plan['planDigest'])
        self.assertEqual(record['targetEntryCount'], 3)
        self.assertEqual(_snapshot(self.source), self.source_before)


class TestTheTwoLevels(ReleaseTestCase):
    def test_the_five_exclusions_each_carry_their_own_code(self):
        """Every exclusion, in one tree, each on the entry that earns it."""
        self.good()
        cases = [('.DS_Store', 'SENSITIVE_RELEASE_NAME_IS_PRIVATE'),
                 ('documents/内部纪要.md', 'SENSITIVE_RELEASE_NAME_IS_PRIVATE'),
                 ('documents/notes.txt', 'SENSITIVE_RELEASE_EXTENSION_NOT_ALLOWED'),
                 ('documents/材料', 'SENSITIVE_RELEASE_EXTENSION_NOT_ALLOWED'),
                 ('assets/附表.md', 'SENSITIVE_RELEASE_MISPLACED_MATERIAL'),
                 ('notes.md', 'SENSITIVE_RELEASE_MISPLACED_MATERIAL')]
        for relative, _code in cases:
            _write(self.source, relative, '被拒的正文')
        os.makedirs(str(self.source / 'drafts'), exist_ok=True)
        _write(self.source, 'drafts/草稿.md', '布局之外的目录里的材料')
        os.makedirs(str(self.source / 'documents' / '子目录.md'), exist_ok=True)
        plan = ra.plan(str(self.source), str(self.target))
        found = {item['path']: item['code'] for item in plan['refused']}
        for relative, code in cases:
            self.assertEqual(found.get(relative), code, '`%s` 的码不对：%s' % (relative, found))
        self.assertEqual(found.get('drafts'), 'SENSITIVE_RELEASE_DIRECTORY_NOT_ALLOWED')
        # A directory outside the layout is reported *itself*, not as the file
        # inside it: that is the path a reader has to go and look at, and the
        # walk does not descend into a tree nobody declared.
        self.assertNotIn('drafts/草稿.md', found)
        self.assertEqual(found.get('documents/子目录.md'), 'SENSITIVE_RELEASE_ENTRY_NOT_A_FILE')
        self.assertEqual(plan['counts']['refusedCount'], len(found))

    def test_an_exclusion_does_not_stop_the_build(self):
        """An exclusion is one entry left behind; the rest still get copied."""
        self.good()
        plan = self.refused('documents/notes.txt', 'SENSITIVE_RELEASE_EXTENSION_NOT_ALLOWED')
        self.assertEqual(plan['counts']['copyCount'], 3)
        record = ra.build(str(self.source), str(self.target), plan['planDigest'])
        self.assertEqual(sorted(entry['path'] for entry in record['copied']),
                         ['assets/b2c3d4e5-6666-4b66-8b66-666666666666.png',
                          'documents/a1b2c3d4-1111-4a11-8a11-111111111111.md',
                          'documents/鉴定意见-附表.md'])

    def test_a_stop_leaves_nothing_behind(self):
        """A stop is not one more refusal: it ends the run, having written nothing."""
        self.good()
        _write(self.source, 'documents/big.md', 'x' * (ra.MAX_FILE_BYTES + 1))
        with self.assertRaises(ra.ReleaseAllowlistError) as caught:
            ra.plan(str(self.source), str(self.target))
        self.assertEqual(caught.exception.code, 'SENSITIVE_RELEASE_ENTRY_TOO_LARGE')
        self.assertFalse(os.path.exists(str(self.target)),
                         '计划停下时不该有任何目录被建出来')

    def test_where_a_path_lands_is_asked_before_what_it_is_called(self):
        """A private-looking path that is really a junction stops, not excludes.

        The order is the point: if the name were asked first, the build would
        carry on and never see that this path is not where its bytes are.
        """
        self.good()
        _link(str(self.source / 'assets' / '内网'), str(self.source / 'assets'), 'J')
        with self.assertRaises(ra.ReleaseAllowlistError) as caught:
            ra.plan(str(self.source), str(self.target))
        self.assertEqual(caught.exception.code, 'SENSITIVE_RELEASE_SOURCE_IS_A_LINK')
        self.assertFalse(os.path.islink(str(self.source / 'assets' / '内网')),
                         '目录联接不被 `os.path.islink` 报告，这条测试才有意义')


class TestTheFilesystemQuestions(ReleaseTestCase):
    def test_a_junction_that_lands_elsewhere_stops_the_build(self):
        self.good()
        _link(str(self.source / 'assets' / '照片归档'), str(self.source / 'assets'), 'J')
        self.assertFalse(os.path.islink(str(self.source / 'assets' / '照片归档')))
        with self.assertRaises(ra.ReleaseAllowlistError) as caught:
            ra.plan(str(self.source), str(self.target))
        self.assertEqual(caught.exception.code, 'SENSITIVE_RELEASE_SOURCE_IS_A_LINK')
        self.assertIn('落点', caught.exception.detail)

    def test_bytes_with_another_name_stop_the_build(self):
        self.good()
        _link(str(self.source / 'assets' / '副本.png'),
              str(self.source / 'assets' / 'b2c3d4e5-6666-4b66-8b66-666666666666.png'), 'H')
        self.assertFalse(os.path.islink(str(self.source / 'assets' / '副本.png')))
        self.assertEqual(os.lstat(str(self.source / 'assets' / '副本.png')).st_nlink, 2)
        with self.assertRaises(ra.ReleaseAllowlistError) as caught:
            ra.plan(str(self.source), str(self.target))
        self.assertEqual(caught.exception.code, 'SENSITIVE_RELEASE_SOURCE_IS_A_HARDLINK')

    def test_a_target_under_the_source_is_refused(self):
        """The regression: a Windows path is not split by `/`.

        `realpath` hands back backslashes, so a comparison that splits on `/`
        sees one component and answers "not nested" for `src\\inner`.  The bug
        was silent in the worst way - the plan came back with a full list of
        copies, looking exactly like a plan.
        """
        self.good()
        inside = os.path.join(str(self.source), 'inner')
        self.assertTrue(ra.is_inside(str(self.source), inside))
        self.assertTrue(ra.is_inside(str(self.source), str(self.source)))
        with self.assertRaises(ra.ReleaseAllowlistError) as caught:
            ra.plan(str(self.source), inside)
        self.assertEqual(caught.exception.code, 'SENSITIVE_RELEASE_TARGET_INVALID')

    def test_a_sibling_that_starts_the_same_way_is_not_inside(self):
        """The other half: a string prefix would say yes to `release-extra`."""
        self.good()
        sibling = str(BASE) + '-extra'
        os.makedirs(sibling, exist_ok=True)
        try:
            self.assertFalse(ra.is_inside(str(self.source), sibling))
            plan = ra.plan(str(self.source), sibling)
            self.assertEqual(plan['counts']['copyCount'], 3)
        finally:
            shutil.rmtree(sibling, ignore_errors=True)

    def test_the_source_and_the_target_are_the_same_directory(self):
        self.good()
        with self.assertRaises(ra.ReleaseAllowlistError) as caught:
            ra.plan(str(self.source), str(self.source))
        self.assertEqual(caught.exception.code, 'SENSITIVE_RELEASE_TARGET_INVALID')

    def test_an_absent_source_and_an_empty_request_are_refused(self):
        with self.assertRaises(ra.ReleaseAllowlistError) as caught:
            ra.plan(str(BASE / 'nowhere'), str(self.target))
        self.assertEqual(caught.exception.code, 'SENSITIVE_RELEASE_SOURCE_INVALID')
        with self.assertRaises(ra.ReleaseAllowlistError) as caught:
            ra.plan('', str(self.target))
        self.assertEqual(caught.exception.code, 'SENSITIVE_RELEASE_PLAN_INVALID')


class TestTheNameRules(ReleaseTestCase):
    def test_the_fold_is_nfkc_then_ascii_lowercase(self):
        """Two folds, and neither of them is the library's `casefold`."""
        self.assertEqual(ra._fold('ＡＢＣ'), 'abc')
        self.assertEqual(ra._fold('INTERNAL-清单.md'), 'internal-清单.md')
        # `casefold` would answer 'ss' and 'i̇'.  Both are defensible in their own
        # table, which is exactly why neither is used: a rule that depends on a
        # Unicode table version is two rules, not one.
        self.assertEqual(ra._fold('ß'), 'ß')
        self.assertEqual(ra._fold('İ'), 'İ')
        self.assertEqual(ra.contract()['nameRule'], 'nfkc-then-ascii-lowercase')

    def test_an_ascii_marker_is_a_whole_word_and_a_chinese_marker_is_not(self):
        self.assertIsNone(ra.private_marker('withdrawal-notice.md'))
        self.assertIsNone(ra.private_marker('示意图-drawing.png'))
        self.assertIsNone(ra.private_marker('template-附表.png'))
        self.assertIsNone(ra.private_marker('drafts'))
        self.assertIsNotNone(ra.private_marker('raw-清单.md'))
        self.assertEqual(ra.private_marker('INTERNAL-清单.md'), 'internal')
        self.assertEqual(ra.private_marker('.附表.md'), '.')
        self.assertEqual(ra.private_marker('会议内部纪要.md'), '内部')
        self.assertEqual(ra.private_marker('原件说明.md'), None)

    def test_every_marker_has_a_call_site_and_the_first_one_is_the_verdict(self):
        """`matching_markers` is what makes "every word is used" measurable."""
        contract = ra.contract()
        markers = (list(contract['privateTokens']) + list(contract['privateParts'])
                   + list(contract['privatePrefixes']) + list(contract['privateSuffixes']))
        self.assertEqual(len(markers), 35)
        self.assertEqual(len(set(markers)), 35)
        shapes = (('tokens', contract['privateTokens'], '预%s备.md'),
                  ('parts', contract['privateParts'], '预%s备.md'),
                  ('prefixes', contract['privatePrefixes'], '%s附表.md'),
                  ('suffixes', contract['privateSuffixes'], '附表%s'))
        for kind, vocabulary, shape in shapes:
            for marker in vocabulary:
                self.assertIn(marker, ra.matching_markers(shape % marker),
                              '%s 里的标记 `%s` 应在它自己的位置上命中' % (kind, marker))
        self.assertEqual(ra.matching_markers('附表.md'), ())
        # All of them, in the order the questions are asked - not just the first,
        # because a marker with no call site would otherwise be invisible.
        self.assertEqual(ra.matching_markers('.-temp.bak'), ('.', '.bak', 'temp'))
        self.assertEqual(ra.private_marker('.-temp.bak'), '.')

    def test_the_extension_is_the_last_dot(self):
        self.assertEqual(ra.extension_of('archive.md.bak'), '.bak')
        self.assertEqual(ra.extension_of('说明.MD'), '.md')
        self.assertEqual(ra.extension_of('材料'), '')
        # A leading dot names the file rather than an extension - `splitext`
        # agrees, and `.DS_Store` is refused by the name rule long before this
        # question is asked.
        self.assertEqual(ra.extension_of('.DS_Store'), '')
        self.assertEqual(ra.contract()['extensionRule'], 'last-dot')

    def test_placement_is_a_directory_and_its_extensions_together(self):
        self.assertEqual(ra.placement('documents'), ('documents', ('.md',)))
        self.assertEqual(ra.placement('ASSETS'), ('assets', ('.png',)))
        self.assertEqual(ra.placement('TABLES'), ('tables', ('.json',)))
        self.assertEqual(ra.placement('drafts'), (None, ()))
        self.assertEqual(ra.contract()['layout'],
                         [{'directory': 'documents', 'extensions': ['.md']},
                          {'directory': 'tables', 'extensions': ['.json']},
                          {'directory': 'assets', 'extensions': ['.png']}])
        # One kind per directory: a directory that may hold something has to say
        # what it holds, or `tables/` would be walked and filed as documents.
        self.assertEqual(sorted(ra.KIND_OF_DIRECTORY), sorted(d for d, _e in ra.LAYOUT))
        self.assertEqual(sorted(set(ra.KIND_OF_DIRECTORY.values())), sorted(ra.ENTRY_KINDS))


class TestThePlanAndTheBuild(ReleaseTestCase):
    def test_a_plan_writes_nothing(self):
        self.good()
        _write(self.source, 'documents/notes.txt', '会被拒的正文')
        before = _snapshot(self.source)
        plan = ra.plan(str(self.source), str(self.target))
        self.assertEqual(before, _snapshot(self.source))
        self.assertFalse(os.path.exists(str(self.target)), '计划不该建目标目录')
        self.assertEqual(plan['counts']['copyCount'], 3)
        self.assertEqual(plan['counts']['refusedCount'], 1)

    def test_metadata_plan_matches_disk_copies_exclusions_digest_and_writes_nothing(self):
        self.good()
        _write(self.source, 'documents/notes.txt', '不发布')
        _write(self.source, 'assets/附表.md', '放错位置')
        _write(self.source, 'drafts/草稿.md', '不在布局内')
        before = _snapshot(self.source)
        metadata = _file_metadata(self.source)
        disk = ra.plan(str(self.source), str(self.target))
        self.assertTrue(callable(getattr(ra, 'plan_entries', None)))
        memory = ra.plan_entries(metadata)
        self.assertEqual(disk, memory)
        self.assertEqual(before, _snapshot(self.source))
        self.assertFalse(os.path.exists(str(self.target)))

    def test_metadata_plan_and_disk_plan_stop_on_the_same_file_bound(self):
        _write(self.source, 'documents/big.md', b'x' * (ra.MAX_FILE_BYTES + 1))
        metadata = _file_metadata(self.source)
        self.assertTrue(callable(getattr(ra, 'plan_entries', None)))
        with self.assertRaises(ra.ReleaseAllowlistError) as disk:
            ra.plan(str(self.source), str(self.target))
        with self.assertRaises(ra.ReleaseAllowlistError) as memory:
            ra.plan_entries(metadata)
        self.assertEqual(disk.exception.code, memory.exception.code)
        self.assertEqual('SENSITIVE_RELEASE_ENTRY_TOO_LARGE', memory.exception.code)
        self.assertFalse(os.path.exists(str(self.target)))

    def test_the_build_writes_the_bytes_the_plan_described(self):
        self.good()
        plan = ra.plan(str(self.source), str(self.target))
        record = ra.build(str(self.source), str(self.target), plan['planDigest'])
        self.assertEqual(record['planDigest'], plan['planDigest'])
        self.assertEqual(record['targetEntryCount'], len(record['copied']))
        for entry in record['copied']:
            full = os.path.join(str(self.target), *entry['path'].split('/'))
            with open(full, 'rb') as handle:
                data = handle.read()
            self.assertEqual(hashlib.sha256(data).hexdigest(), entry['digest'])
            self.assertGreater(entry['byteSize'], 0)
        self.assertEqual(record['counts']['copyCount'], 3)
        self.assertEqual(record['counts']['documentCount'], 2)
        self.assertEqual(record['counts']['assetCount'], 1)
        self.assertEqual(record['counts']['byteCount'],
                         sum(entry['byteSize'] for entry in record['copied']))

    def test_a_table_is_filed_as_a_table_and_not_as_a_second_document(self):
        """The middle directory, measured by kind and by count.

        A row in `tables/` is the same material as its document and a different
        kind of entry, so a layer that walked the directory and filed what it
        found as a document would publish the right *files* with the wrong
        *vocabulary* - and every count a reader checks would still add up.
        """
        self.good()
        _write(self.source, 'tables/a1b2c3d4-1111-4a11-8a11-111111111111.json',
               '{"rows": []}')
        plan = ra.plan(str(self.source), str(self.target))
        kinds = {entry['path']: entry['kind'] for entry in plan['copies']}
        self.assertEqual(kinds.get('tables/a1b2c3d4-1111-4a11-8a11-111111111111.json'),
                         'table')
        self.assertEqual(plan['counts']['tableCount'], 1)
        self.assertEqual(plan['counts']['documentCount'], 2)
        self.assertEqual(plan['counts']['copyCount'], 4)
        record = ra.build(str(self.source), str(self.target), plan['planDigest'])
        self.assertEqual(record['counts'], plan['counts'],
                         '计划里数出来的与建成之后回读出来的不是同一组数')

    def test_the_target_holds_the_copies_and_nothing_else(self):
        self.good()
        _write(self.source, 'documents/notes.txt', '会被拒的正文')
        plan = ra.plan(str(self.source), str(self.target))
        ra.build(str(self.source), str(self.target), plan['planDigest'])
        found = set()
        for name in sorted(os.listdir(str(self.target))):
            inner = os.path.join(str(self.target), name)
            if os.path.isdir(inner):
                found |= {'%s/%s' % (name, leaf) for leaf in os.listdir(inner)}
        self.assertEqual(found, {entry['path'] for entry in plan['copies']})

    def test_a_target_that_already_holds_something_is_refused_and_left_alone(self):
        self.good()
        os.makedirs(str(self.target), exist_ok=True)
        decoy = _write(self.target, '附表-草稿.md', b'pre-existing')
        plan = ra.plan(str(self.source), str(self.target))
        with self.assertRaises(ra.ReleaseAllowlistError) as caught:
            ra.build(str(self.source), str(self.target), plan['planDigest'])
        self.assertEqual(caught.exception.code, 'SENSITIVE_RELEASE_TARGET_NOT_EMPTY')
        with open(decoy, 'rb') as handle:
            self.assertEqual(handle.read(), b'pre-existing')

    def test_the_plan_is_recomputed_rather_than_trusted(self):
        self.good()
        plan = ra.plan(str(self.source), str(self.target))
        with self.assertRaises(ra.ReleaseAllowlistError) as caught:
            ra.build(str(self.source), str(self.target), 'f' * 64)
        self.assertEqual(caught.exception.code, 'SENSITIVE_RELEASE_PLAN_STALE')
        # And a digest that differs by one character from the real one: the
        # build does not trust the caller's copy of the plan, it recomputes.
        near = plan['planDigest'][:-1] + ('0' if plan['planDigest'][-1] != '0' else '1')
        with self.assertRaises(ra.ReleaseAllowlistError) as caught:
            ra.build(str(self.source), str(self.target), near)
        self.assertEqual(caught.exception.code, 'SENSITIVE_RELEASE_PLAN_STALE')
        self.assertFalse(os.path.exists(str(self.target)),
                         '被拒的构建不该留下半棵树')

    def test_the_same_source_plans_to_the_same_digest(self):
        self.good()
        first = ra.plan(str(self.source), str(self.target))
        second = ra.plan(str(self.source), str(self.target))
        self.assertEqual(first['planDigest'], second['planDigest'])
        _write(self.source, 'documents/新增.md', '第三份材料的正文')
        third = ra.plan(str(self.source), str(self.target))
        self.assertNotEqual(first['planDigest'], third['planDigest'])


class TestTheBounds(ReleaseTestCase):
    def test_a_file_over_the_byte_limit_stops_the_build(self):
        self.good()
        _write(self.source, 'documents/big.md', b'x' * (ra.MAX_FILE_BYTES + 1))
        with self.assertRaises(ra.ReleaseAllowlistError) as caught:
            ra.plan(str(self.source), str(self.target))
        self.assertEqual(caught.exception.code, 'SENSITIVE_RELEASE_ENTRY_TOO_LARGE')

    def test_a_file_exactly_at_the_byte_limit_is_copied(self):
        """The bound is a bound, not a guess about size."""
        _write(self.source, 'documents/exact.md', b'x' * ra.MAX_FILE_BYTES)
        plan = ra.plan(str(self.source), str(self.target))
        self.assertEqual(plan['counts']['copyCount'], 1)
        self.assertEqual(plan['counts']['byteCount'], ra.MAX_FILE_BYTES)

    def test_counting_past_the_entry_limit_stops_the_build(self):
        """Entries *and* exclusions count: the limit is on the reading, not the writing."""
        _write(self.source, 'documents/first.md', '正文')
        for index in range(ra.MAX_ENTRIES):
            _write(self.source, 'documents/filler-%04d.md' % index, '填充')
        with self.assertRaises(ra.ReleaseAllowlistError) as caught:
            ra.plan(str(self.source), str(self.target))
        self.assertEqual(caught.exception.code, 'SENSITIVE_RELEASE_TOO_MANY_ENTRIES')

    def test_the_counts_are_the_sums_of_what_they_name(self):
        self.good()
        _write(self.source, 'documents/notes.txt', '会被拒的正文')
        plan = ra.plan(str(self.source), str(self.target))
        self.assertEqual(plan['counts']['copyCount'], len(plan['copies']))
        self.assertEqual(plan['counts']['refusedCount'], len(plan['refused']))
        self.assertEqual(plan['counts']['byteCount'],
                         sum(entry['byteSize'] for entry in plan['copies']))


class TestTheContract(ReleaseTestCase):
    def test_every_code_is_printed_and_the_guards_are_outside_the_stages(self):
        contract = ra.contract()
        self.assertEqual(contract['codes'],
                         list(ra.ReleaseAllowlistError.STOP_CODES)
                         + list(ra.ReleaseAllowlistError.EXCLUSION_CODES)
                         + list(ra.ReleaseAllowlistError.GUARD_CODES))
        self.assertEqual(len(contract['codes']), 16)
        self.assertEqual(contract['stages'], ['stop', 'exclusion'])
        for stage in contract['stages']:
            self.assertNotIn(stage, contract['guardCodes'])
        for guard in contract['guardCodes']:
            self.assertNotIn(guard, contract['stopCodes'] + contract['exclusionCodes'])
        self.assertEqual(len(set(contract['codes'])), 16)

    def test_every_code_has_a_sentence_and_a_stage(self):
        contract = ra.contract()
        for code in contract['codes']:
            self.assertTrue(contract['messages'].get(code, '').strip(),
                            '码 `%s` 没有说明' % code)
        self.assertEqual(contract['allowlistVersion'], 'release-allowlist-v1')
        self.assertEqual(contract['maxEntries'], ra.MAX_ENTRIES)
        self.assertEqual(contract['maxFileBytes'], ra.MAX_FILE_BYTES)

    def test_no_source_raises_a_guard(self):
        """A guard says the module contradicted itself; no input can provoke one."""
        good = {'schemaVersion': 1}
        self.good()
        _write(self.source, 'documents/notes.txt', '会被拒的正文')
        _write(self.source, 'documents/big.md', b'x' * (ra.MAX_FILE_BYTES + 1))
        for arguments in ((str(self.source), str(self.target)),
                          (str(BASE / 'nowhere'), str(self.target)),
                          (str(self.source), str(self.source))):
            try:
                ra.plan(*arguments)
            except ra.ReleaseAllowlistError as error:
                self.assertNotIn(error.code, ra.ReleaseAllowlistError.GUARD_CODES,
                                 '守卫不该由输入激出：%s' % error.code)
        self.assertEqual(good, {'schemaVersion': 1})

    def test_the_contract_is_json_and_carries_no_absolute_path(self):
        serialised = json.dumps(ra.contract(), ensure_ascii=False, sort_keys=True)
        self.assertNotIn(str(BASE), serialised)


if __name__ == '__main__':
    unittest.main()

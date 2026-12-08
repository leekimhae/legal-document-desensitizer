"""Unit tests for the release index and its boundary (T07.2, `agent-index-v1`).

The tree these tests work on is built here rather than checked in, because two
of the things this layer refuses to be wrong about only exist on a real
filesystem: a directory junction that lands outside the release (which `os.walk`
descends into and `os.path.islink` does not report) and two spellings of one
Unicode name.  A test that described them in a data structure instead would be
measuring a `startswith` on a string this file invented.
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import unicodedata
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).absolute().parents[1]))
from desensitizer_core.publish import agent_index as ai  # noqa: E402
from desensitizer_core.publish import atomic_release as ar  # noqa: E402
from desensitizer_core.publish import release_allowlist as ra  # noqa: E402
from desensitizer_core.publish import safe_markdown as sm  # noqa: E402

REPO = Path(__file__).absolute().parents[2]
BASE = REPO / '.runtime' / 't072-unit'
RELEASE_ID = '7f3a1c2e-9b4d-4a61-8c05-2d6e8f1b3a47'
DOC_ID = 'a1b2c3d4-1111-4a11-8a11-111111111111'
DOC_TWO = 'a1b2c3d4-2222-4a22-8a22-222222222222'
ASSET_ID = 'b2c3d4e5-6666-4b66-8b66-666666666666'
PNG = bytes.fromhex('89504e470d0a1a0a') + b'\x00' * 24
OUTSIDE_NAME = '未发布的内部材料.md'


def _document_path(artifact_id):
    return 'versions/%s/documents/%s.md' % (RELEASE_ID, artifact_id)


def _sanitized(markdown, artifact_id=DOC_ID):
    report = sm.sanitize([{'documentId': 'm1', 'path': _document_path(artifact_id),
                           'markdown': markdown}], RELEASE_ID)
    return report, _safe_text(markdown, report['documents'][0])


def _material_metadata(root):
    records = []
    for directory, _children, files in os.walk(root):
        for name in files:
            full = os.path.join(directory, name)
            relative = os.path.relpath(full, root).replace('\\', '/')
            if relative in (ai.SAFETY_REPORT_NAME, ai.BOUNDARY_FILES[0][0]):
                continue
            with open(full, 'rb') as handle:
                data = handle.read()
            records.append({'path': relative, 'byteSize': len(data),
                            'digest': hashlib.sha256(data).hexdigest()})
    return records


def _safe_text(source, document):
    """The safe text of one document, recovered from its own removals."""
    removals = [span for finding in document['findings'] for span in finding['removals']]
    pieces, cursor = [], 0
    for span in sorted(removals, key=lambda item: item['start']):
        pieces.append(source[cursor:span['start']])
        cursor = span['end']
    pieces.append(source[cursor:])
    return ''.join(pieces)


def _link(path, target, kind='J'):
    """A real junction or hardlink, or a failure that says so.

    Returned rather than skipped: this environment can create junctions without
    elevation, and a test that quietly passed because the link was never made
    would be measuring the absence of the thing it is named after.
    """
    os.makedirs(os.path.dirname(path), exist_ok=True)
    result = subprocess.run(['cmd.exe', '/c', 'mklink', '/%s' % kind, path, target],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if result.returncode != 0 or not os.path.exists(path):
        raise AssertionError('本机拒绝创建链接（%s），这条检查无法测量' % path)


class TreeTestCase(unittest.TestCase):
    """A release directory built from a handful of lines."""

    def setUp(self):
        shutil.rmtree(BASE, ignore_errors=True)
        self.root = str(BASE / 'versions' / RELEASE_ID)
        os.makedirs(os.path.join(self.root, 'documents'), exist_ok=True)
        os.makedirs(os.path.join(self.root, 'assets'), exist_ok=True)

    def tearDown(self):
        shutil.rmtree(BASE, ignore_errors=True)

    def write(self, relative, data):
        target = os.path.join(self.root, relative)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        if isinstance(data, str):
            data = data.encode('utf-8')
        with open(target, 'wb') as handle:
            handle.write(data)
        return target

    def release(self, markdown, extra_documents=(), assets=(('assets/%s.png' % ASSET_ID, PNG),),
                on_disk=None):
        """Write a release and return `(root, report)`."""
        report, safe = _sanitized(markdown)
        documents = {'documents/%s.md' % DOC_ID: safe}
        for artifact_id, text in extra_documents:
            report_two, safe_two = _sanitized(text, artifact_id)
            report['documents'].extend(report_two['documents'])
            report['reportDigest'] = ai.report_digest(report)
            documents['documents/%s.md' % artifact_id] = safe_two
        for path, data in assets:
            self.write(path, data)
        for path, data in (on_disk or {}).items():
            self.write(path, data)
        for path, data in documents.items():
            self.write(path, data)
        return self.root, report


class InMemoryPlanTest(TreeTestCase):
    def release_with_source_count(self, count):
        root, report = self.release('本院认为。\n', assets=())
        for number in range(count - 1):
            self.write('assets/f%04d.png' % number, PNG)
        ai.write_report(root, report)
        metadata = _material_metadata(root)
        self.assertEqual(count, len(metadata))
        return root, report, metadata

    def test_maximum_source_entries_leave_room_for_both_boundary_documents(self):
        root, report, metadata = self.release_with_source_count(ai.MAX_ENTRIES - len(ai.BOUNDARY_FILES) - 1)
        planned = ai.plan_index(metadata, report)
        disk = ai.build_index(root, report)
        self.assertEqual(planned, disk)
        ai.write_release(root, *disk)
        prepared = ar.prepare(root, RELEASE_ID)
        self.assertEqual(ai.MAX_ENTRIES, prepared['entryCount'])

    def test_excess_source_entries_refuse_before_a_boundary_file_is_written(self):
        root, report, metadata = self.release_with_source_count(ai.MAX_ENTRIES - len(ai.BOUNDARY_FILES))
        self.assertEqual(len(metadata), ra.plan_entries(metadata)['counts']['copyCount'])
        for build in (lambda: ai.plan_index(metadata, report),
                      lambda: ai.build_index(root, report)):
            with self.assertRaises(ai.AgentIndexError) as caught:
                build()
            self.assertEqual(ai.CODE_TOO_MANY_ENTRIES, caught.exception.code)
        self.assertFalse(os.path.exists(os.path.join(root, ai.BOUNDARY_FILES[0][0])))

    def test_plan_matches_disk_index_report_note_and_digest_without_writes(self):
        root, report = self.release('本院认为，原告【姓名1】。\n',
                                    extra_documents=[(DOC_TWO, '被告【姓名2】已到庭。\n')])
        ai.write_report(root, report)
        metadata = _material_metadata(root)
        before = {path: (os.stat(os.path.join(root, path)).st_mtime_ns,
                         Path(root, path).read_bytes()) for path in
                  [item['path'] for item in metadata] + [ai.SAFETY_REPORT_NAME]}
        disk = ai.build_index(root, report)
        self.assertTrue(callable(getattr(ai, 'plan_index', None)))
        memory = ai.plan_index(metadata, report)
        self.assertEqual(disk, memory)
        self.assertEqual(before, {path: (os.stat(os.path.join(root, path)).st_mtime_ns,
                                        Path(root, path).read_bytes()) for path in before})
        self.assertFalse(os.path.exists(os.path.join(root, ai.BOUNDARY_FILES[0][0])))

    def test_plan_and_disk_reject_original_document_bytes_by_the_same_code(self):
        source = '原告【姓名1】参见 [卷宗](http://case.example.cn/1)。\n'
        report, _safe = _sanitized(source)
        self.write('documents/%s.md' % DOC_ID, source)
        ai.write_report(self.root, report)
        metadata = _material_metadata(self.root)
        self.assertTrue(callable(getattr(ai, 'plan_index', None)))
        with self.assertRaises(ai.AgentIndexError) as disk:
            ai.build_index(self.root, report)
        with self.assertRaises(ai.AgentIndexError) as memory:
            ai.plan_index(metadata, report)
        self.assertEqual(disk.exception.code, memory.exception.code)
        self.assertEqual('SENSITIVE_AGENT_RELEASE_NOT_CLEANED', memory.exception.code)

    def test_changed_report_bytes_cannot_match_the_read_only_index_digest(self):
        root, report = self.release('本院认为，原告【姓名1】。\n')
        planned, _note = ai.plan_index(_material_metadata(root), report)
        ai.write_report(root, report)
        with open(os.path.join(root, ai.SAFETY_REPORT_NAME), 'ab') as handle:
            handle.write(b' ')
        actual, _note = ai.build_index(root, report)
        self.assertNotEqual(planned['indexDigest'], actual['indexDigest'])


# ---------------------------------------------------------------------------
# The vocabulary
# ---------------------------------------------------------------------------
class ContractTest(unittest.TestCase):
    def test_the_contract_is_the_modules_own_tables(self):
        layer = ai.contract()
        self.assertEqual(layer['indexVersion'], ai.INDEX_VERSION)
        self.assertEqual(layer['entryKinds'], list(ai.ENTRY_KINDS))
        self.assertEqual(layer['excludedCodes'], list(ai.EXCLUDED_CODES))
        self.assertEqual(layer['countKeys'], list(ai.COUNT_KEYS))
        self.assertEqual(layer['indexKeys'], list(ai.INDEX_KEYS))
        self.assertEqual(layer['requestCodes'], list(ai.AgentIndexError.REQUEST_CODES))
        self.assertEqual(layer['buildCodes'], list(ai.AgentIndexError.BUILD_CODES))
        self.assertEqual(sorted(layer['codes']),
                         sorted(list(ai.AgentIndexError.REQUEST_CODES)
                                + list(ai.AgentIndexError.BUILD_CODES)
                                + list(ai.AgentIndexError.GUARD_CODES)))
        self.assertEqual(layer['boundaryFiles'],
                         [{'path': path, 'role': role} for path, role in ai.BOUNDARY_FILES])

    def test_every_code_has_a_message_and_no_message_carries_a_digit(self):
        for code in ai.AgentIndexError.CODES:
            message = ai.AgentIndexError.MESSAGES.get(code)
            self.assertTrue(message, code)
            self.assertEqual(ai._digit_runs(message), [], code)

    def test_the_stages_partition_the_codes(self):
        # Every code is either a refusal a release can be met with or one of the two
        # guards, and never both: the whole vocabulary is the union, the refusals are
        # the two stages, and no code is listed twice.
        self.assertEqual(set(ai.AgentIndexError.CODES),
                         set(ai.AgentIndexError.REFUSAL_CODES)
                         | set(ai.AgentIndexError.GUARD_CODES))
        self.assertEqual(set(ai.AgentIndexError.REFUSAL_CODES),
                         set(ai.AgentIndexError.REQUEST_CODES)
                         | set(ai.AgentIndexError.BUILD_CODES))
        self.assertEqual(len(ai.AgentIndexError.CODES), len(set(ai.AgentIndexError.CODES)))

    def test_the_guards_are_not_refusals(self):
        self.assertTrue(set(ai.AgentIndexError.GUARD_CODES)
                        .isdisjoint(ai.AgentIndexError.REFUSAL_CODES))
        for guard in ai.AgentIndexError.GUARD_CODES:
            self.assertNotIn(guard, ai.AgentIndexError.REQUEST_CODES)
            self.assertNotIn(guard, ai.AgentIndexError.BUILD_CODES)

    def test_the_boundary_file_is_the_index_and_is_named(self):
        # One document, and it is the one a reader is meant to read: the
        # machine-readable listing a program wants is the version's own
        # `manifest.json`, which the release layer writes from the same tree.
        self.assertEqual(list(ai.BOUNDARY_ROLES), ['index'])
        self.assertEqual([path for path, _role in ai.BOUNDARY_FILES], ['案件材料索引.md'])
        self.assertEqual(ai.BOUNDARY_PATHS, {'案件材料索引.md'})
        self.assertEqual(ai.SAFETY_REPORT_NAME, 'safety-report.json')
        self.assertNotIn(ai.SAFETY_REPORT_NAME, ai.BOUNDARY_PATHS)

    def test_the_prose_carries_no_digit(self):
        self.assertEqual(ai._digit_runs(ai.INSTRUCTIONS_PROSE), [])

    def test_the_fact_keys_are_the_only_keys_the_block_may_use(self):
        layer = ai.contract()
        self.assertEqual(sorted(ai.FACT_KEYS),
                         sorted(list(layer['factValueKeys']) + list(layer['factListKeys'])))
        self.assertEqual(list(ai.FACT_VALUE_KEYS),
                         ['releaseId'] + list(ai.COUNT_KEYS) + ['sourceReportDigest'])


# ---------------------------------------------------------------------------
# Where a path lands
# ---------------------------------------------------------------------------
class InsideTest(unittest.TestCase):
    def test_a_sibling_whose_name_starts_with_the_root_is_not_inside(self):
        root = os.path.join('C:', os.sep, 'cases', 'release')
        self.assertFalse(ai.is_inside(root, os.path.join('C:', os.sep, 'cases', 'release-extra', 'x.md')))
        self.assertTrue(ai.is_inside(root, os.path.join('C:', os.sep, 'cases', 'release', 'x.md')))
        self.assertTrue(ai.is_inside(root, root))

    def test_components_are_compared_whole(self):
        self.assertFalse(ai.is_inside('/a/b', '/a/bc'))
        self.assertFalse(ai.is_inside('/a/b', '/a'))
        self.assertTrue(ai.is_inside('/a/b', '/a/b/c/d'))

    def test_a_name_that_differs_only_in_case_is_the_same_name_here(self):
        if os.name != 'nt':
            self.skipTest('这个文件系统区分大小写')
        self.assertTrue(ai.is_inside('/cases/Release', '/cases/release/x.md'))
        self.assertEqual(ai.contract()['pathCase'], 'insensitive')

    def test_the_entry_order_is_by_utf8_bytes(self):
        paths = ['z.md', 'é-clash.md', unicodedata.normalize('NFD', 'é-clash.md'), 'a.md']
        # The decomposed spelling starts with a plain `e`, so it sorts before `z`
        # while the composed one (starting 0xC3) sorts after it.  Sorting these by
        # the language's own string order would put them in a different order in
        # the other language, which is why the rule is written down.
        self.assertEqual(sorted(paths, key=ai._sort_key),
                         ['a.md', unicodedata.normalize('NFD', 'é-clash.md'), 'z.md', 'é-clash.md'])


# ---------------------------------------------------------------------------
# One request
# ---------------------------------------------------------------------------
class RequestTest(TreeTestCase):
    def setUp(self):
        super().setUp()
        self.root, self.report = self.release('本院认为，原告【姓名1】已将 [附件](../assets/%s.png) 核对。\n' % ASSET_ID)
        self.index, self.text = ai.build_index(self.root, self.report)

    def refusal(self, request):
        with self.assertRaises(ai.AgentIndexError) as caught:
            ai.resolve_request(self.root, self.index, request)
        return caught.exception.code

    def test_a_material_resolves_to_its_own_spelling(self):
        self.assertEqual(ai.resolve_request(self.root, self.index, 'assets/%s.png' % ASSET_ID),
                         'assets/%s.png' % ASSET_ID)

    def test_the_answer_is_the_spelling_in_the_index_not_the_one_in_the_request(self):
        if os.name != 'nt':
            self.skipTest('这个文件系统区分大小写')
        self.assertEqual(ai.resolve_request(self.root, self.index, 'ASSETS/%s.PNG' % ASSET_ID),
                         'assets/%s.png' % ASSET_ID)

    def test_a_step_up_that_stays_inside_is_allowed(self):
        # The root *is* the version directory, so a request's first segment
        # cannot be `..` - a release-relative path is already the deepest thing
        # the reader is allowed to name.
        self.assertEqual(ai.resolve_request(self.root, self.index,
                                            'assets/../documents/%s.md' % DOC_ID),
                         'documents/%s.md' % DOC_ID)

    def test_a_step_up_past_the_root_is_refused_as_an_escape(self):
        self.assertEqual(self.refusal('../%s-extra/%s' % (RELEASE_ID, OUTSIDE_NAME)),
                         'SENSITIVE_AGENT_PATH_OUTSIDE_RELEASE')

    def test_the_shape_refusals_are_one_code(self):
        for request in ['', 'C:/windows/win.ini', '\\\\server\\share\\x', '/etc/passwd',
                        'assets//%s.png' % ASSET_ID, 'documents/', './assets/%s.png' % ASSET_ID,
                        'assets/%s.png ' % ASSET_ID, 17, None]:
            self.assertEqual(self.refusal(request), 'SENSITIVE_AGENT_REQUEST_INVALID', repr(request))

    def test_a_material_that_is_not_listed_is_refused_by_name(self):
        self.write('assets/extra.png', PNG)
        self.assertEqual(self.refusal('assets/extra.png'), 'SENSITIVE_AGENT_NOT_IN_INDEX')

    def test_the_boundary_document_is_readable(self):
        for path in (ai.BOUNDARY_FILES[0][0],):
            self.assertEqual(ai.resolve_request(self.root, self.index, path), path)


# ---------------------------------------------------------------------------
# Walking
# ---------------------------------------------------------------------------
class WalkTest(TreeTestCase):
    def test_the_entries_are_the_materials_and_the_kinds_are_by_directory(self):
        root, report = self.release('本院认为，原告【姓名1】。\n')
        index, _text = ai.build_index(root, report)
        self.assertEqual([entry['path'] for entry in index['entries']],
                         ['assets/%s.png' % ASSET_ID, 'documents/%s.md' % DOC_ID])
        self.assertEqual([entry['kind'] for entry in index['entries']], ['asset', 'document'])
        self.assertEqual(index['entries'][1]['byteSize'],
                         os.path.getsize(os.path.join(root, 'documents/%s.md' % DOC_ID)))

    def test_the_counts_are_the_entries_counted_twice(self):
        root, report = self.release('本院认为，原告【姓名1】。\n', assets=(('assets/%s.png' % ASSET_ID, PNG),
                                                                        ('assets/logo.png', PNG + b'x')))
        index, _text = ai.build_index(root, report)
        counts = index['counts']
        entries = index['entries']
        self.assertEqual(counts['entryCount'], len(entries))
        self.assertEqual(counts['byteCount'], sum(entry['byteSize'] for entry in entries))
        self.assertEqual(counts['documentCount'],
                         len([entry for entry in entries if entry['kind'] == 'document']))
        self.assertEqual(counts['assetCount'],
                         len([entry for entry in entries if entry['kind'] == 'asset']))
        self.assertEqual(counts['excludedCount'], len(index['excluded']))
        self.assertEqual(counts['distinctDigestCount'], len({entry['digest'] for entry in entries}))
        self.assertEqual(counts['longestPathLength'], max(len(entry['path']) for entry in entries))

    def test_the_digest_is_over_the_bytes_on_the_disk(self):
        root, report = self.release('本院认为，原告【姓名1】。\n')
        index, _text = ai.build_index(root, report)
        document = index['entries'][1]
        self.assertEqual(document['digest'], report['documents'][0]['safeDigest'])
        self.assertEqual(document['digest'],
                         ai._digest_bytes(Path(root, 'documents/%s.md' % DOC_ID).read_bytes()))

    def test_a_junction_that_lands_outside_is_excluded_and_never_walked(self):
        root, report = self.release('本院认为，原告【姓名1】。\n')
        sibling = os.path.join(os.path.dirname(root), RELEASE_ID + '-extra')
        os.makedirs(sibling, exist_ok=True)
        Path(sibling, OUTSIDE_NAME).write_bytes('内部材料\n'.encode('utf-8'))
        _link(os.path.join(root, 'link-out'), sibling)
        index, text = ai.build_index(root, report)
        self.assertEqual(index['excluded'], [{'path': 'link-out', 'code': ai.EXCLUDED_LINK_ESCAPES}])
        self.assertNotIn('link-out/', json.dumps(index, ensure_ascii=False))
        self.assertNotIn(OUTSIDE_NAME, json.dumps(index, ensure_ascii=False))
        self.assertNotIn(OUTSIDE_NAME, text)
        self.assertEqual(index['counts']['entryCount'], 2)

    def test_the_junction_is_invisible_to_the_link_test_which_is_why_nothing_asks_it(self):
        root, _report = self.release('本院认为，原告【姓名1】。\n')
        sibling = os.path.join(os.path.dirname(root), RELEASE_ID + '-extra')
        os.makedirs(sibling, exist_ok=True)
        _link(os.path.join(root, 'link-out'), sibling)
        self.assertFalse(os.path.islink(os.path.join(root, 'link-out')))
        self.assertTrue(os.path.isdir(os.path.join(root, 'link-out')))
        walked = [part for _directory, children, _files in os.walk(root) for part in children]
        self.assertIn('link-out', walked)

    def test_a_junction_that_lands_inside_is_recorded_as_already_walked(self):
        root, report = self.release('本院认为，原告【姓名1】。\n')
        _link(os.path.join(root, 'link-in'), os.path.join(root, 'assets'))
        index, _text = ai.build_index(root, report)
        self.assertEqual(index['excluded'],
                         [{'path': 'link-in', 'code': ai.EXCLUDED_ALREADY_WALKED}])
        self.assertNotIn('link-in/', json.dumps(index, ensure_ascii=False))

    def test_a_junction_pointing_at_the_root_stops_the_walk(self):
        root, report = self.release('本院认为，原告【姓名1】。\n')
        _link(os.path.join(root, 'loop'), root)
        index, _text = ai.build_index(root, report)
        self.assertEqual(index['excluded'], [{'path': 'loop', 'code': ai.EXCLUDED_ALREADY_WALKED}])
        self.assertEqual(index['counts']['entryCount'], 2)

    def test_two_spellings_of_one_name_are_both_excluded(self):
        root, report = self.release('本院认为，原告【姓名1】。\n')
        normalised = 'é-clash.md'
        decomposed = unicodedata.normalize('NFD', normalised)
        self.assertNotEqual(normalised, decomposed)
        self.write(normalised, 'one\n')
        self.write(decomposed, 'two\n')
        index, _text = ai.build_index(root, report)
        self.assertEqual(sorted(item['code'] for item in index['excluded']),
                         [ai.EXCLUDED_NAME_COLLISION] * 2)
        self.assertEqual(sorted(item['path'] for item in index['excluded']),
                         sorted([normalised, decomposed]))
        self.assertEqual(index['counts']['entryCount'], 2)

    def test_one_body_of_bytes_under_two_names_is_one_alias_group(self):
        root, report = self.release('本院认为，原告【姓名1】。\n')
        _link(os.path.join(root, 'hard.md'),
              os.path.join(root, 'assets', '%s.png' % ASSET_ID), kind='H')
        index, _text = ai.build_index(root, report)
        self.assertEqual(index['counts']['aliasGroupCount'], 1)
        self.assertEqual(index['aliasGroups'][0]['paths'], ['assets/%s.png' % ASSET_ID, 'hard.md'])
        self.assertEqual(index['counts']['distinctDigestCount'], 2)

    def test_the_boundary_document_is_declared_and_never_listed_as_a_material(self):
        root, report = self.release('本院认为，原告【姓名1】。\n')
        index, text = ai.build_index(root, report)
        name = ai.BOUNDARY_FILES[0][0]
        self.assertEqual([document['path'] for document in index['boundaryDocuments']], [name])
        self.assertNotIn(name, [entry['path'] for entry in index['entries']])
        written = ai.write_release(root, index, text)
        again, again_text = ai.build_index(root, report)
        self.assertEqual(written[name]['byteSize'], len(text.encode('utf-8')))
        self.assertEqual(written[name]['digest'], index['instructions']['digest'])
        self.assertEqual(again['indexDigest'], index['indexDigest'])
        self.assertEqual(again_text, text)

    def test_the_walk_does_not_depend_on_the_order_the_disk_returns_names(self):
        root, report = self.release('本院认为，原告【姓名1】。\n')
        first, first_text = ai.build_index(root, report)
        entries = os.listdir(os.path.join(root, 'assets'))
        self.assertEqual(len(entries), 1)
        second, second_text = ai.build_index(root, report)
        self.assertEqual(first['indexDigest'], second['indexDigest'])
        self.assertEqual(first_text, second_text)


# ---------------------------------------------------------------------------
# Reconciling with the report
# ---------------------------------------------------------------------------
class ReconcileTest(TreeTestCase):
    def test_the_source_digest_on_the_disk_is_refused_by_its_own_name(self):
        source = '本院认为，原告【姓名1】参见 [卷宗](http://case.example.cn/1)。\n'
        report, safe = _sanitized(source)
        with open(os.path.join(self.root, 'documents/%s.md' % DOC_ID), 'wb') as handle:
            handle.write(source.encode('utf-8'))
        self.assertLess(len(safe), len(source))
        with self.assertRaises(ai.AgentIndexError) as caught:
            ai.build_index(self.root, report)
        self.assertEqual(caught.exception.code, 'SENSITIVE_AGENT_RELEASE_NOT_CLEANED')

    def test_a_text_that_is_neither_is_a_different_code(self):
        report, safe = _sanitized('本院认为，原告【姓名1】。\n')
        with open(os.path.join(self.root, 'documents/%s.md' % DOC_ID), 'wb') as handle:
            handle.write((safe + '多出来的一句。\n').encode('utf-8'))
        with self.assertRaises(ai.AgentIndexError) as caught:
            ai.build_index(self.root, report)
        self.assertEqual(caught.exception.code, 'SENSITIVE_AGENT_DIGEST_MISMATCH')

    def test_carriage_returns_are_a_different_file_from_the_safe_text(self):
        report, safe = _sanitized('本院认为，原告【姓名1】。\n')
        with open(os.path.join(self.root, 'documents/%s.md' % DOC_ID), 'wb') as handle:
            handle.write(safe.replace('\n', '\r\n').encode('utf-8'))
        with self.assertRaises(ai.AgentIndexError) as caught:
            ai.build_index(self.root, report)
        self.assertEqual(caught.exception.code, 'SENSITIVE_AGENT_DIGEST_MISMATCH')

    def test_a_document_the_report_describes_and_the_disk_lacks(self):
        report, _safe = _sanitized('本院认为，原告【姓名1】。\n')
        with self.assertRaises(ai.AgentIndexError) as caught:
            ai.build_index(self.root, report)
        self.assertEqual(caught.exception.code, 'SENSITIVE_AGENT_DOCUMENT_MISSING')

    def test_a_document_on_the_disk_the_report_does_not_describe(self):
        root, report = self.release('本院认为，原告【姓名1】。\n')
        self.write('documents/%s.md' % DOC_TWO, '没有报告的一份。\n')
        with self.assertRaises(ai.AgentIndexError) as caught:
            ai.build_index(root, report)
        self.assertEqual(caught.exception.code, 'SENSITIVE_AGENT_DOCUMENT_UNREPORTED')

    def test_the_two_set_refusals_are_checked_before_the_bytes(self):
        root, report = self.release('本院认为，原告【姓名1】。\n')
        with open(os.path.join(root, 'documents/%s.md' % DOC_ID), 'wb') as handle:
            handle.write(b'the source text\n')
        self.write('documents/%s.md' % DOC_TWO, '没有报告的一份。\n')
        with self.assertRaises(ai.AgentIndexError) as caught:
            ai.build_index(root, report)
        self.assertEqual(caught.exception.code, 'SENSITIVE_AGENT_DOCUMENT_UNREPORTED')

    def test_two_documents_are_reconciled_one_by_one(self):
        root, report = self.release('本院认为，原告【姓名1】。\n',
                                    extra_documents=[(DOC_TWO, '被告【姓名2】已到庭。\n')])
        index, _text = ai.build_index(root, report)
        self.assertEqual(index['counts']['documentCount'], 2)
        self.assertEqual(index['sourceReportDigest'], report['reportDigest'])

    def test_the_report_is_checked_against_its_own_digest(self):
        _report, safe = _sanitized('本院认为，原告【姓名1】。\n')
        broken = {'schemaVersion': 1}
        with self.assertRaises(ai.AgentIndexError) as caught:
            ai.build_index(self.root, broken)
        self.assertEqual(caught.exception.code, 'SENSITIVE_AGENT_REPORT_INVALID')
        self.assertTrue(safe)

    def test_a_report_whose_digest_does_not_describe_it(self):
        report, _safe = _sanitized('本院认为，原告【姓名1】。\n')
        report['reportDigest'] = '0' * 64
        with self.assertRaises(ai.AgentIndexError) as caught:
            ai.build_index(self.root, report)
        self.assertEqual(caught.exception.code, 'SENSITIVE_AGENT_REPORT_INVALID')

    def test_a_report_about_another_version_is_refused(self):
        report, _safe = _sanitized('本院认为，原告【姓名1】。\n')
        report['documents'][0]['path'] = 'versions/00000000-0000-4000-8000-000000000000/documents/%s.md' % DOC_ID
        report['reportDigest'] = ai.report_digest(report)
        with self.assertRaises(ai.AgentIndexError) as caught:
            ai.build_index(self.root, report)
        self.assertEqual(caught.exception.code, 'SENSITIVE_AGENT_REPORT_INVALID')

    def test_the_recomputed_report_digest_is_the_one_the_engine_wrote(self):
        report, _safe = _sanitized('本院认为，原告【姓名1】。\n')
        self.assertEqual(ai.report_digest(report), report['reportDigest'])


# ---------------------------------------------------------------------------
# The bounds and the root
# ---------------------------------------------------------------------------
class BoundTest(TreeTestCase):
    def test_a_root_that_is_not_a_directory(self):
        for root in [str(BASE / 'nowhere'), str(BASE / 'versions' / RELEASE_ID / 'assets' / 'x'), '']:
            with self.assertRaises(ai.AgentIndexError) as caught:
                ai.build_index(root, {})
            self.assertIn(caught.exception.code,
                          ('SENSITIVE_AGENT_RELEASE_INVALID', 'SENSITIVE_AGENT_REPORT_INVALID'))

    def test_a_file_over_the_byte_bound_is_refused(self):
        root, report = self.release('本院认为，原告【姓名1】。\n')
        self.write('assets/big.png', b'\x00' * (ai.MAX_FILE_BYTES + 1))
        with self.assertRaises(ai.AgentIndexError) as caught:
            ai.build_index(root, report)
        self.assertEqual(caught.exception.code, 'SENSITIVE_AGENT_ENTRY_TOO_LARGE')

    def test_a_file_at_the_byte_bound_is_kept(self):
        root, report = self.release('本院认为，原告【姓名1】。\n')
        self.write('assets/exact.png', b'\x00' * ai.MAX_FILE_BYTES)
        index, _text = ai.build_index(root, report)
        self.assertEqual(index['counts']['entryCount'], 3)

    def test_too_many_entries_are_refused_while_the_walk_is_still_going(self):
        root, report = self.release('本院认为，原告【姓名1】。\n')
        for number in range(ai.MAX_ENTRIES):
            self.write('assets/f%04d.png' % number, b'x')
        with self.assertRaises(ai.AgentIndexError) as caught:
            ai.build_index(root, report)
        self.assertEqual(caught.exception.code, 'SENSITIVE_AGENT_TOO_MANY_ENTRIES')


# ---------------------------------------------------------------------------
# The instructions say what the index says
# ---------------------------------------------------------------------------
class InstructionsTest(TreeTestCase):
    def setUp(self):
        super().setUp()
        self.root, self.report = self.release('本院认为，原告【姓名1】。\n')
        # One exclusion of each kind the note has to be able to talk about: a
        # name a reader cannot tell apart from another line, and nothing else.
        self.write('é-clash.md', 'one\n')
        self.write(unicodedata.normalize('NFD', 'é-clash.md'), 'two\n')
        self.index, self.text = ai.build_index(self.root, self.report)

    def complaints(self, text):
        return ai.verify_instructions(self.index, text)

    def test_the_instructions_the_renderer_wrote_pass_the_verifier(self):
        self.assertEqual(self.complaints(self.text), [])

    def test_a_body_without_the_markers(self):
        self.assertEqual(self.complaints('没有标记的一段话'), ['marker:missing'])

    def test_a_number_in_the_prose_is_named(self):
        broken = self.text.replace('这份目录', '这份目录（第 2 版）')
        self.assertEqual(self.complaints(broken), ['prose:digit:2'])

    def test_a_changed_count_is_named_by_its_key(self):
        line = 'entryCount: %d' % self.index['counts']['entryCount']
        broken = self.text.replace(line, 'entryCount: %d' % (self.index['counts']['entryCount'] + 1))
        self.assertNotEqual(broken, self.text)
        # One complaint, not two: a single wrong number is one wrong claim, and
        # reporting it also as "missing" would send a reader to fix a line that
        # is already there.
        self.assertEqual(self.complaints(broken), ['facts:wrong:entryCount'])

    def test_a_dropped_line_is_named_in_full(self):
        broken = self.text.replace('entryCount: %d\n' % self.index['counts']['entryCount'], '')
        self.assertEqual(self.complaints(broken),
                         ['facts:missing:entryCount: %d' % self.index['counts']['entryCount']])

    def test_a_repeated_line_is_named(self):
        line = 'entryCount: %d' % self.index['counts']['entryCount']
        self.assertEqual(self.complaints(self.text.replace(line, line + '\n' + line)),
                         ['facts:repeated:%s' % line])

    def test_an_unknown_key_is_named(self):
        broken = self.text.replace('entryCount:', 'entryTotal:')
        complaints = self.complaints(broken)
        self.assertIn('facts:unknown-key:entryTotal', complaints)
        self.assertIn('facts:missing:entryCount: %d' % self.index['counts']['entryCount'], complaints)

    def test_a_dropped_code_line_is_named_in_full(self):
        code = ai.CODE_NOT_IN_INDEX
        line = 'code: request %s %s' % (code, ai.AgentIndexError.MESSAGES[code])
        self.assertIn('facts:missing:%s' % line, self.complaints(self.text.replace(line + '\n', '')))

    def test_a_code_with_another_reason_is_named_by_the_code(self):
        code = ai.CODE_NOT_IN_INDEX
        line = 'code: request %s %s' % (code, ai.AgentIndexError.MESSAGES[code])
        broken = self.text.replace(line, line.replace('不在材料清单里', '不在清单里'))
        self.assertNotEqual(broken, self.text)
        complaints = self.complaints(broken)
        self.assertIn('facts:wrong:code', complaints)
        self.assertIn('facts:missing:%s' % line, complaints)

    def test_a_changed_excluded_line_is_named_by_its_key(self):
        item = self.index['excluded'][0]
        line = 'excluded: %s %s' % (item['path'], item['code'])
        broken = self.text.replace(line, 'excluded: %s %s' % (item['path'], ai.CODE_LINK_ESCAPES_RELEASE))
        self.assertNotEqual(broken, self.text)
        complaints = self.complaints(broken)
        self.assertIn('facts:wrong:excluded', complaints)
        self.assertIn('facts:missing:%s' % line, complaints)

    def test_the_digest_of_the_instructions_is_over_their_own_bytes(self):
        self.assertEqual(self.index['instructions']['digest'], ai.digest_of_instructions(self.text))
        self.assertEqual(self.index['indexDigest'], ai.digest_of_index(self.index))

    def test_the_numbers_in_the_block_are_the_ones_the_index_holds(self):
        _prose, facts = ai._facts_block(self.text)
        block = {line.split(':', 1)[0]: line.split(':', 1)[1].strip() for line in facts}
        self.assertEqual(block['entryCount'], str(self.index['counts']['entryCount']))
        self.assertEqual(block['releaseId'], self.report['releaseId'])
        self.assertEqual(block['sourceReportDigest'], self.report['reportDigest'])

    def test_the_renderer_refuses_to_hand_back_a_note_that_contradicts_the_index(self):
        original = ai._fact_lines
        ai._fact_lines = lambda index: original(index)[:-1]
        try:
            with self.assertRaises(ai.AgentIndexError) as caught:
                ai.render_instructions(self.index)
            self.assertEqual(caught.exception.code, 'SENSITIVE_AGENT_INSTRUCTION_DRIFT')
        finally:
            ai._fact_lines = original

    def test_the_walk_and_the_resolver_are_made_to_agree(self):
        original = ai.resolve_request
        ai.resolve_request = lambda *args: (_ for _ in ()).throw(
            ai.AgentIndexError('SENSITIVE_AGENT_NOT_IN_INDEX'))
        try:
            with self.assertRaises(ai.AgentIndexError) as caught:
                ai.build_index(self.root, self.report)
            self.assertEqual(caught.exception.code, 'SENSITIVE_AGENT_WALK_UNSTABLE')
        finally:
            ai.resolve_request = original

    def test_the_index_carries_no_absolute_path(self):
        serialised = json.dumps(self.index, ensure_ascii=False)
        self.assertNotIn(str(BASE), serialised)
        self.assertNotIn('\\', serialised)
        self.assertNotIn('/', json.dumps(self.index['counts']))


if __name__ == '__main__':
    unittest.main()

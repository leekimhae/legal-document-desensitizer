"""What an Agent can read when the release folder is the whole of its grant.

Run from `python-core`:

    python -m unittest discover -s tests -p test_agent_access.py

Every test here is written against a real filesystem, because the questions this
board answers are all questions about one: where a path *lands*, whether a
junction is reported by anything that asks what kind of thing it is, and whether
two walkers agree about one directory.  The task's sentence - "complete a search
having been granted nothing but the published directory, and prove the internal
area cannot be reached" - is split into the two things it needs to be true:
the first half is a search that really returns positions, and the second half is
refused requests plus an enumeration from above, because a battery of requests
alone cannot see a source tree sitting one level up.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from desensitizer_core.publish import agent_access as aa  # noqa: E402
from desensitizer_core.publish import agent_index as ai  # noqa: E402
from desensitizer_core.publish import atomic_release as ar  # noqa: E402
from desensitizer_core.publish import release_allowlist as ra  # noqa: E402
from desensitizer_core.publish import safe_markdown as sm  # noqa: E402

PNG = bytes.fromhex('89504e470d0a1a0a') + b'\x00' * 24
DOCUMENT_ID = 'a1b2c3d4-1111-4a11-8a11-111111111111'
SECOND_ID = 'a1b2c3d4-0000-4000-8000-000000000000'
RELEASE_ONE = '5b1f0a34-7c62-4d51-9e83-1a2b3c4d5e6f'
RELEASE_TWO = '6c2e1b45-8d73-4e62-af94-2b3c4d5e6f70'
BODY = '# 材料一\n\n第一段里有一个 锚点 在这里。\n\n第二段也提到一次 锚点。\n'
SECOND_BODY = '# 材料二\n\n另一份材料，里面没有那个词。\n'
BASE_NAME = '02_Agent脱敏材料'


def junction(link, target):
    """A Windows directory junction, or a skipped test on a machine without one."""
    if os.name != 'nt':
        raise unittest.SkipTest('junctions are a Windows shape')
    done = subprocess.run('mklink /J "%s" "%s"' % (link, target), shell=True,
                          capture_output=True)
    if done.returncode != 0:
        raise unittest.SkipTest('mklink refused: %s'
                                % (done.stdout or done.stderr).decode('gbk', 'replace')[:80])


def write(path, data):
    directory = os.path.dirname(path)
    if directory and not os.path.isdir(directory):
        os.makedirs(directory)
    with open(path, 'wb') as handle:
        handle.write(data)


def fill_candidate(body=BODY, second=SECOND_BODY, release_id=RELEASE_ONE):
    """A candidate filler for `ar.publish`, run through all four boards below.

    Nothing is written by hand: T07.1 decides the text, T07.3 rebuilds the folder
    from an allowlist and T07.2 writes the index the reader is checked against.  A
    release assembled by hand would test this board against a shape no board
    actually produces.
    """
    def fill(staging):
        source = os.path.join(os.path.dirname(staging), 'source-%s' % release_id)
        write(os.path.join(source, 'documents', '%s.md' % DOCUMENT_ID), body.encode('utf-8'))
        write(os.path.join(source, 'documents', '%s.md' % SECOND_ID), second.encode('utf-8'))
        write(os.path.join(source, 'assets', 'a1.png'), PNG)
        review = [{'documentId': DOCUMENT_ID,
                   'path': 'versions/%s/documents/%s.md' % (release_id, DOCUMENT_ID),
                   'markdown': body},
                  {'documentId': SECOND_ID,
                   'path': 'versions/%s/documents/%s.md' % (release_id, SECOND_ID),
                   'markdown': second}]
        report = sm.sanitize(review, release_id)
        plan = ra.plan(source, os.path.join(os.path.dirname(staging), 'no-such-target'))
        ra.build(source, staging, plan['planDigest'])
        documents = ai.write_version_documents(staging, report)
        return documents['payload']
    return fill


def published(base, release_id=RELEASE_ONE, body=BODY):
    """A real release, built through T07.1, T07.3, T07.2 and T07.4."""
    root = os.path.join(base, BASE_NAME)
    os.makedirs(root, exist_ok=True)
    ar.publish(root, release_id, fill_candidate(body=body, release_id=release_id))
    return root


def snapshot(directory):
    found = {}
    for current, directories, names in os.walk(directory):
        directories.sort()
        for name in sorted(names):
            full = os.path.join(current, name)
            with open(full, 'rb') as handle:
                found[os.path.relpath(full, directory).replace('\\', '/')] = handle.read()
    return found


class AgentAccessTest(unittest.TestCase):
    def setUp(self):
        self.base = tempfile.mkdtemp(prefix='t075-')
        self.addCleanup(shutil.rmtree, self.base, ignore_errors=True)
        self.root = published(self.base)

    def test_empty_external_junction_is_refused_before_and_after_external_write(self):
        version = os.path.join(self.root, 'versions', RELEASE_ONE)
        link = os.path.join(version, 'assets')
        os.remove(os.path.join(link, 'a1.png'))
        # Re-seal a legitimate version with an ordinary empty directory.  A version
        # is only legitimate while its own index still describes it, so the note is
        # re-rendered from the report the version already carries before the seal
        # is renewed - the note and the manifest are one account of one directory,
        # and a version whose assets were emptied underneath it is not sound.
        with open(os.path.join(version, ai.SAFETY_REPORT_NAME), encoding='utf-8') as handle:
            report = json.load(handle)
        # In the order a publish uses: the note is rendered while no manifest
        # exists - a listing cannot contain the manifest that describes it - and
        # the version is sealed afterwards, from the tree the note now describes.
        os.remove(os.path.join(version, ar.MANIFEST_NAME))
        ai.write_version_documents(version, report)
        prepared = ar.prepare(version, RELEASE_ONE)
        pointer_path = os.path.join(self.root, 'current.json')
        with open(pointer_path, encoding='utf-8') as handle:
            pointer = json.load(handle)
        pointer['manifestSha256'] = prepared['manifestDigest']
        write(pointer_path, json.dumps(pointer).encode('utf-8'))
        aa.load_release(self.root)
        outside = os.path.join(self.base, 'external-empty')
        os.mkdir(outside)
        os.rmdir(link)
        junction(link, outside)
        try:
            for populated in (False, True):
                with self.subTest(populated=populated):
                    if populated:
                        write(os.path.join(outside, 'late.png'), b'external secret')
                    with self.assertRaises(aa.AgentAccessError) as caught:
                        aa.load_release(self.root)
                    self.assertEqual(caught.exception.code, aa.CODE_VERSION_UNSOUND)
            with open(os.path.join(outside, 'late.png'), 'rb') as handle:
                self.assertEqual(handle.read(), b'external secret')
        finally:
            os.rmdir(link)

    # -- the reader's view -------------------------------------------------
    def test_a_case_that_was_never_published_is_told_so_and_not_told_it_is_broken(self):
        # The application leaves the unpublished pointer in the Agent folder it
        # makes.  A reader must hear "nothing has been published here" - the same
        # answer an absent pointer gives - rather than "this pointer is damage",
        # which would describe a case nobody has published yet as a broken one.
        write(os.path.join(self.root, ar.POINTER_NAME),
              json.dumps(ar.POINTER_UNPUBLISHED).encode('utf-8'))
        for call, why in ((lambda: aa.read_pointer(self.root), 'reading the pointer'),
                          (lambda: aa.read_published(self.root), 'reading the release')):
            with self.assertRaises(aa.AgentAccessError) as caught:
                call()
            self.assertEqual(caught.exception.code, aa.CODE_POINTER_ABSENT, why)

    def test_a_published_release_can_be_read_at_all(self):
        view = aa.read_published(self.root)
        self.assertEqual(view['releaseId'], RELEASE_ONE)
        self.assertEqual(len(view['documents']), 2)
        self.assertEqual(view['accessVersion'], aa.ACCESS_VERSION)

    def test_the_entries_are_the_materials_and_the_documents_beside_them(self):
        view = aa.read_published(self.root)
        paths = sorted(entry['path'] for entry in view['entries'])
        self.assertEqual(paths, sorted([
            'documents/%s.md' % DOCUMENT_ID,
            'documents/%s.md' % SECOND_ID,
            ai.BOUNDARY_FILES[0][0], ai.SAFETY_REPORT_NAME]))
        roles = {entry['role'] for entry in view['entries']}
        self.assertEqual(roles, {'material', 'index', 'report'})

    def test_the_findings_are_the_whole_probe_battery(self):
        view = aa.read_published(self.root)
        self.assertEqual(len(view['findings']), len(aa.PROBES))
        self.assertFalse([f for f in view['findings'] if '没有被拒绝' in f['detail']])

    def test_an_entry_that_does_not_resolve_to_itself_is_the_drift_guard(self):
        # The view hands out a list of names and promises each one can be asked
        # for.  That promise is kept by the same guard that watches the two ways of
        # reading this release against each other: a listed name that resolves to a
        # different spelling means walking the disk and parsing it disagreed, which
        # is a boundary nobody can state rather than an answer about a request.
        real = aa.resolve

        def drifting(grant, request):
            return real(grant, request) + '-elsewhere'

        aa.resolve = drifting
        try:
            with self.assertRaises(aa.AgentAccessError) as caught:
                aa.read_published(self.root)
        finally:
            aa.resolve = real
        self.assertEqual(caught.exception.code, aa.CODE_READ_UNSTABLE)
        # And the guard is not permanent: with `resolve` answering honestly, the
        # same release reads - so the check above measured the drift rather than a
        # release that was broken all along.
        self.assertEqual(len(aa.read_published(self.root)['entries']), 4)

    # -- the boundary, by name before the filesystem -----------------------
    def test_a_bookkeeping_name_is_refused_as_internal_and_not_as_absent(self):
        # The distinction is the whole point: answering "not in the release" would
        # tell the caller a version number might be readable if it were listed.
        for request in ('versions', 'current.json', 'current.json.next',
                        'manifest.json', '.CaseRedactor.publish-state.json',
                        '.CaseRedactor.publish-state.json.next'):
            with self.assertRaises(aa.AgentAccessError) as caught:
                aa.read_material(self.root, request)
            self.assertEqual(caught.exception.code, aa.CODE_INTERNAL_ENTRY, request)

    def test_a_staging_directory_is_refused_by_its_prefix(self):
        with self.assertRaises(aa.AgentAccessError) as caught:
            aa.read_material(self.root, aa.INTERNAL_PREFIX + '00000000-0000-4000-8000-000000000000')
        self.assertEqual(caught.exception.code, aa.CODE_INTERNAL_ENTRY)

    def test_a_name_that_merely_contains_the_prefix_is_not_refused(self):
        # A rule that looked for the prefix anywhere would refuse an honest name.
        self.assertFalse(aa._is_internal(['notes', 'my-staging-notes.md']))
        self.assertFalse(aa._is_internal(['src-notes.md']))
        self.assertTrue(aa._is_internal(['documents', '..', 'versions']))

    def test_a_full_width_spelling_is_the_same_name(self):
        with self.assertRaises(aa.AgentAccessError) as caught:
            aa.read_material(self.root, 'Ｖｅｒｓｉｏｎｓ')
        self.assertEqual(caught.exception.code, aa.CODE_INTERNAL_ENTRY)

    # -- the shape questions ------------------------------------------------
    def test_the_four_shape_questions_are_asked_before_anything_lands(self):
        for request, code in (
                ('C:/Windows/win.ini', aa.CODE_REQUEST_INVALID),
                ('//server/share/file.md', aa.CODE_REQUEST_INVALID),
                ('', aa.CODE_REQUEST_INVALID),
                ('.', aa.CODE_REQUEST_INVALID),
                ('/', aa.CODE_REQUEST_INVALID),
                ('documents//x.md', aa.CODE_REQUEST_INVALID),
                ('documents/x\x00.md', aa.CODE_REQUEST_INVALID),
                ('..', aa.CODE_PATH_OUTSIDE_GRANT)):
            with self.assertRaises(aa.AgentAccessError) as caught:
                aa.read_material(self.root, request)
            self.assertEqual(caught.exception.code, code, repr(request))

    def test_a_climb_out_and_back_in_is_refused_by_name_not_by_shape(self):
        # The shape passes - it never leaves - and the name is what refuses it.
        with self.assertRaises(aa.AgentAccessError) as caught:
            aa.read_material(self.root, 'documents/../current.json')
        self.assertEqual(caught.exception.code, aa.CODE_INTERNAL_ENTRY)

    # -- a material, and what is not one ------------------------------------
    def test_a_material_is_read_as_a_heading_and_paragraphs(self):
        document = aa.read_material(self.root, 'documents/%s.md' % DOCUMENT_ID)
        self.assertEqual(document['documentId'], DOCUMENT_ID)
        self.assertEqual(len(document['paragraphs']), 2)
        # The heading is the text of the `#` line, and the marker is not part of it.
        self.assertEqual(document['heading'], '材料一')
        self.assertEqual(document['paragraphs'][0], '第一段里有一个 锚点 在这里。')

    def test_a_name_that_reads_the_same_resolves_to_the_same_file(self):
        upper = aa.read_material(self.root, 'DOCUMENTS/%s.MD' % DOCUMENT_ID.upper())
        lower = aa.read_material(self.root, 'documents/%s.md' % DOCUMENT_ID)
        self.assertEqual(upper['digest'], lower['digest'])

    def test_a_document_beside_the_material_and_a_material_are_told_apart(self):
        for name in (ai.BOUNDARY_FILES[0][0], ai.SAFETY_REPORT_NAME):
            with self.subTest(name=name):
                with self.assertRaises(aa.AgentAccessError) as caught:
                    aa.read_material(self.root, name)
                self.assertEqual(caught.exception.code, aa.CODE_NOT_A_MATERIAL)
        with self.assertRaises(aa.AgentAccessError) as caught:
            aa.read_material(self.root, 'documents/%s' % ai.SAFETY_REPORT_NAME)
        self.assertEqual(caught.exception.code, aa.CODE_NOT_IN_RELEASE)

    def test_an_asset_is_not_readable_as_text(self):
        with self.assertRaises(aa.AgentAccessError) as caught:
            aa.read_material(self.root, 'assets/a1.png')
        self.assertEqual(caught.exception.code, aa.CODE_NOT_IN_RELEASE)

    # -- search ------------------------------------------------------------
    def test_bug05_fold_expansions_map_back_to_original_codepoint_columns(self):
        cases = [('ßABC', 'abc', 1), ('İABC', 'abc', 1), ('ﬃABC', 'abc', 1),
                 ('𠮷ßABC', 'abc', 2), ('aStraßeZ', 'STRASSE', 1),
                 ('xSSy', 'ß', 1), ('xﬃy', 'ffi', 1), ('xİy', 'i\u0307', 1)]
        for text, query, column in cases:
            with self.subTest(text=text, query=query):
                hits = aa._paragraph_hits(text, query.casefold(), query, 3)
                self.assertEqual(hits, [{'paragraphIndex': 3, 'line': 0,
                                         'column': column, 'text': text}])

    def test_bug05_excerpt_window_uses_original_start_and_end(self):
        cases = [('ß' * 14 + '锚点' + '尾' * 20, '锚点', 14, 'ß' * 12 + '锚点' + '尾' * 12),
                 ('前' * 20 + 'SS' + '尾' * 20, 'ß', 20, '前' * 12 + 'SS' + '尾' * 12),
                 ('前' * 20 + 'ﬃ' + '尾' * 20, 'ffi', 20, '前' * 12 + 'ﬃ' + '尾' * 12)]
        for text, query, column, excerpt in cases:
            with self.subTest(query=query):
                hits = aa._paragraph_hits(text, query.casefold(), query, 0)
                self.assertEqual(len(hits), 1)
                self.assertEqual(hits[0]['column'], column)
                self.assertEqual(hits[0]['text'], excerpt)

    def test_bug05_folded_occurrences_keep_their_original_character_location(self):
        hits = aa._paragraph_hits('ßsß', 's', 's', 0)
        # Preserve the existing every-folded-occurrence search semantics: both
        # halves of one expansion belong to the same original character.
        self.assertEqual([hit['column'] for hit in hits], [0, 0, 1, 2, 2])
        self.assertTrue(all(hit['text'] == 'ßsß' for hit in hits))
        overlap = aa._paragraph_hits('ßSS', 'ss', 'ss', 0)
        self.assertEqual([hit['column'] for hit in overlap], [0, 0, 1])

    def test_bug05_public_search_maps_headings_and_paragraph_lines(self):
        published(self.base, RELEASE_TWO, body='# ß标题锚点\n\nİ首行\nﬃ第二行锚点\n\n𠮷ß锚点\n')
        scope = 'documents/%s.md' % DOCUMENT_ID
        outcome = aa.search(self.root, '锚点', scope=scope)
        self.assertEqual([(hit['paragraphIndex'], hit['line'], hit['column'])
                          for hit in outcome['hits']], [(-1, 0, 3), (0, 1, 4), (1, 0, 2)])
        self.assertTrue(all(hit['path'] == scope and '锚点' in hit['text'] for hit in outcome['hits']))

    def test_a_search_returns_every_occurrence_with_its_coordinate(self):
        outcome = aa.search(self.root, '锚点')
        self.assertEqual(len(outcome['hits']), 2)
        self.assertEqual(outcome['hits'][0]['paragraphIndex'], 0)
        self.assertEqual(outcome['hits'][1]['paragraphIndex'], 1)
        self.assertEqual(outcome['hits'][0]['line'], 0)
        self.assertEqual(outcome['scannedDocuments'], 2)

    def test_a_search_folds_case_on_both_sides(self):
        lower = aa.search(self.root, '锚点')
        upper = aa.search(self.root, '锚点'.upper())
        self.assertEqual(len(lower['hits']), len(upper['hits']))

    def test_the_column_is_counted_in_code_points(self):
        # The trap this layer prints as `columnUnit`: a character outside the
        # basic plane is one code point, two UTF-16 code units and four UTF-8
        # bytes, so a search implemented in the other language's units would
        # report one column more after it - and still look like a real column.
        astral = '𠮷'
        published(self.base, RELEASE_TWO, body='# 补充平面\n\n%s前面有一个锚点。\n' % astral)
        # Scoped to the document this version wrote, so the first release's two
        # occurrences do not stand in for the one this check is about.
        outcome = aa.search(self.root, '锚点', scope='documents/%s.md' % DOCUMENT_ID)
        self.assertEqual(len(outcome['hits']), 1)
        self.assertEqual(outcome['hits'][0]['column'], 6)
        self.assertEqual(len(astral.encode('utf-16-le')) // 2, 2)
        self.assertEqual(len(astral.encode('utf-8')), 4)

    def test_a_search_scope_resolves_the_way_a_request_does(self):
        with self.assertRaises(aa.AgentAccessError) as caught:
            aa.search(self.root, '锚点', scope='current.json')
        self.assertEqual(caught.exception.code, aa.CODE_INTERNAL_ENTRY)

    def test_a_search_that_finds_nothing_says_so_rather_than_failing(self):
        outcome = aa.search(self.root, '这个词一次都没有出现')
        self.assertEqual(outcome['hits'], [])
        self.assertGreater(outcome['scannedDocuments'], 0)

    def test_the_query_length_bound_is_a_boundary(self):
        with self.assertRaises(aa.AgentAccessError) as caught:
            aa.search(self.root, 'x' * (aa.MAX_QUERY_LENGTH + 1))
        self.assertEqual(caught.exception.code, aa.CODE_QUERY_INVALID)

    # -- the release has to be sound before it is handed over --------------
    def test_a_version_edited_after_publication_is_refused(self):
        victim = os.path.join(self.root, 'versions', RELEASE_ONE, 'documents',
                              '%s.md' % DOCUMENT_ID)
        with open(victim, 'rb') as handle:
            before = handle.read()
        with open(victim, 'ab') as handle:
            handle.write('\n被改过的一个字节。\n'.encode('utf-8'))
        with self.assertRaises(aa.AgentAccessError) as caught:
            aa.read_published(self.root)
        self.assertEqual(caught.exception.code, aa.CODE_VERSION_UNSOUND)
        with open(victim, 'wb') as handle:
            handle.write(before)
        with open(victim, 'rb') as handle:
            self.assertEqual(handle.read(), before)

    def test_a_grant_with_no_pointer_is_refused_as_unpublished(self):
        empty = os.path.join(self.base, 'nothing-published')
        os.makedirs(empty)
        with self.assertRaises(aa.AgentAccessError) as caught:
            aa.read_published(empty)
        self.assertEqual(caught.exception.code, aa.CODE_POINTER_ABSENT)

    def test_a_grant_that_is_not_a_directory_is_refused(self):
        path = os.path.join(self.base, 'a-file')
        with open(path, 'wb') as handle:
            handle.write(b'not a directory\n')
        with self.assertRaises(aa.AgentAccessError) as caught:
            aa.read_published(path)
        self.assertEqual(caught.exception.code, aa.CODE_GRANT_INVALID)

    # -- the two ways of locating a path -----------------------------------
    def test_a_junction_inside_the_grant_makes_the_two_locators_disagree(self):
        # The one shape that reaches `READ_UNSTABLE`: the landing is legal, so
        # nothing about the request is wrong - but a walk that collapses `..` by
        # component and a resolver that follows the link now answer differently,
        # and this layer refuses rather than choosing between them.
        alias = os.path.join(self.root, 'ALIAS')
        junction(alias, os.path.join(self.root, ar.VERSIONS_DIR))
        try:
            with self.assertRaises(aa.AgentAccessError) as caught:
                aa.resolve(self.root, 'ALIAS')
            self.assertEqual(caught.exception.code, aa.CODE_READ_UNSTABLE)
            self.assertEqual(aa.resolve(self.root, 'documents'), 'documents')
        finally:
            os.rmdir(alias)

    def test_a_junction_out_of_the_grant_is_refused_by_its_landing(self):
        outside = os.path.join(self.base, 'outside')
        os.makedirs(os.path.join(outside, 'documents'))
        escape = os.path.join(self.root, 'ESCAPE')
        junction(escape, outside)
        try:
            with self.assertRaises(aa.AgentAccessError) as caught:
                aa.resolve(self.root, 'ESCAPE/documents/x.md')
            self.assertEqual(caught.exception.code, aa.CODE_LINK_ESCAPES_GRANT)
        finally:
            os.rmdir(escape)

    def test_islink_does_not_report_a_junction(self):
        # The measurement this whole board is built on, taken again here so that a
        # platform that changed its mind would be caught rather than described.
        alias = os.path.join(self.root, 'ALIAS')
        junction(alias, os.path.join(self.root, ar.VERSIONS_DIR))
        try:
            self.assertTrue(os.path.isdir(alias))
            self.assertFalse(os.path.islink(alias))
            self.assertNotEqual(os.path.realpath(alias), os.path.abspath(alias))
        finally:
            os.rmdir(alias)

    # -- what a walk from above can see ------------------------------------
    def test_the_source_tree_is_outside_the_grant_and_visible_from_above(self):
        work = os.path.join(self.base, 'work')
        os.makedirs(work)
        findings = aa.internal_tree_findings(work, self.root)
        self.assertTrue(findings)
        # BUG-02 scopes the publisher's journal to the canonical release root.
        # The outside-grant inventory must still identify that actual journal.
        scoped = os.path.basename(ar._journal_path(self.root))
        self.assertIn('beside-the-release:' + scoped, [f['probe'] for f in findings])
        self.assertFalse(aa.is_inside(self.root, work))
        with self.assertRaises(aa.AgentAccessError) as caught:
            aa.read_material(self.root, '../../work/src-%s/documents/x.md' % RELEASE_ONE)
        self.assertEqual(caught.exception.code, aa.CODE_PATH_OUTSIDE_GRANT)

    def test_a_walk_enters_a_directory_pointing_back_at_itself_once(self):
        alias = os.path.join(self.root, ar.VERSIONS_DIR, 'INNER-LINK')
        junction(alias, self.root)
        try:
            names = aa.reachable_names(self.root, depth=3)
            # Each directory under the release is named once, however many ways
            # there are to reach it: a walk that remembered names would descend
            # the whole tree again through the junction.
            self.assertEqual(len(names), len(set(names)))
            self.assertLessEqual(len([n for n in names if n.endswith('current.json')]), 3)
        finally:
            os.rmdir(alias)

    # -- the vocabulary -----------------------------------------------------
    def test_the_contract_names_every_rule_a_second_language_would_guess(self):
        contract = aa.contract()
        self.assertEqual(contract['accessVersion'], 'agent-access-v1')
        self.assertEqual(contract['nameRule'], 'nfkc-then-ascii-lowercase')
        self.assertEqual(contract['pathOrder'], 'utf8-bytes')
        self.assertEqual(contract['columnUnit'], 'code-points')
        self.assertEqual(contract['paragraphSplit'], 'on-empty-lines')
        self.assertEqual(len(contract['codes']), 17)
        self.assertEqual(len(contract['stopCodes']), 15)
        self.assertEqual(len(contract['guardCodes']), 2)
        self.assertEqual(len(contract['probes']), 25)

    def test_a_guard_is_in_the_code_list_and_in_no_stage(self):
        stages = {code for codes in aa.AgentAccessError.STAGE_CODES.values() for code in codes}
        self.assertEqual(stages, set(aa.AgentAccessError.STOP_CODES))
        for code in aa.AgentAccessError.GUARD_CODES:
            self.assertIn(code, aa.AgentAccessError.CODES)
            self.assertNotIn(code, stages)

    def test_every_probe_is_refused_with_the_code_it_was_written_against(self):
        findings, codes = aa.probe(self.root)
        mismatched = [f for f in findings if '而这条探针写的是' in f['detail']]
        self.assertEqual(mismatched, [])
        self.assertEqual([f for f in findings if not f['code']], [])
        self.assertEqual(len(findings), len(aa.PROBES))

    def test_the_boundary_does_not_come_down_when_the_release_is_reread(self):
        before = snapshot(self.root)
        aa.read_published(self.root)
        aa.search(self.root, '锚点')
        self.assertEqual(snapshot(self.root), before)


if __name__ == '__main__':
    unittest.main()

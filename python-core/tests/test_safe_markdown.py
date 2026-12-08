"""Unit tests for the safe-Markdown pass (`safe-markdown-v1`, T07.1).

The acceptance's sweep measures what the task asks for - that no external link,
piece of hidden data, dangerous URI or out-of-directory reference survives, and
that a legitimate reference does - and these pin the smaller decisions the sweep
would have to reach around: how a destination is de-obfuscated, which spellings
of a local path are refused, where an unterminated construct stops, and what a
finding is allowed to hold.

Four facts shape every expectation below.

*A destination is classified after it is decoded.*  `%68%74%74%70://`,
`&#104;ttp://` and `ht<zero-width>tp://` are one destination spelled three ways,
and the disguise is itself a refusal even where the decoded form would resolve
inside the release - a path whose visible and parsed forms differ is a path
nobody approved.

*`..` is not the crime; leaving the release is.*  A document in `documents/`
references `../assets/<id>.png` all day and that reference is kept; what is
refused is a reference whose *resolved* path climbs above the release root, or
whose extension the publisher will not rebuild.

*An unfinished construct is not guessed at.*  A comment with no `-->` and an
element with no closing tag are removed to the end of the text, because that is
what a browser would hide.  Stopping at the next line break would be a guess,
and a guess that leaks is worse than a removal that is too large.

*The report does not carry the safe text.*  It carries coordinates, so the safe
text is recomputed by applying a round's removals to that round's input - which
is also why a finding from a later round indexes that round's text and not the
source.  `safe_of` below walks the chain and checks each round's own digests, so
no expectation here depends on trusting the engine's arithmetic twice.
"""
import json
import re
import sys
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core.publish import safe_markdown as sm  # noqa: E402

CORPUS = json.loads(
    (REPO / 'tests' / 'product' / 'fixtures' / 'safe-markdown-materials.json')
    .read_text(encoding='utf-8'))
RELEASE = CORPUS['releaseId']
DOC = 'a1b2c3d4-9999-4a99-8a99-999999999999'
ASSET = 'b2c3d4e5-6666-4b66-8b66-666666666666'
PATH = 'versions/' + RELEASE + '/documents/' + DOC + '.md'
ZERO_WIDTH = '\u200b'


def refusal(call):
    try:
        call()
    except sm.PublishError as error:
        return error.code
    return None


def one(markdown, document_id='d1', path=PATH):
    return sm.sanitize_document({'documentId': document_id, 'path': path, 'markdown': markdown},
                                RELEASE)


def safe_of(markdown, **kwargs):
    """The safe text, recomputed from the report's own removals, round by round.

    Applying every removal to the source at once would be right only while there
    is one removing round; the docstring above says why that is not the model, and
    the chain is checked here rather than assumed.
    """
    entry = one(markdown, **kwargs)
    current = markdown
    for detail in entry['roundDetails']:
        removals = sorted([span for finding in entry['findings']
                           if finding['round'] == detail['round']
                           for span in finding['removals']],
                          key=lambda span: span['start'])
        current = sm._apply_removals(current, removals)
        assert sm._digest(current) == detail['outputDigest'], detail['round']
    return current, entry


def kinds_of(markdown, **kwargs):
    _safe, entry = safe_of(markdown, **kwargs)
    return [finding['kind'] for finding in entry['findings']], entry


def fixture_documents(case_id):
    for case in CORPUS['cases']:
        if case['caseId'] == case_id:
            return [{'documentId': entry['documentId'], 'path': entry['path'],
                     'markdown': entry['markdown']} for entry in case['documents']]
    raise AssertionError('no case ' + case_id)


def publication_documents(case_id):
    for case in CORPUS['cases']:
        if case['caseId'] == case_id:
            return [{'documentId': entry['artifactId'], 'markdown': entry['markdown']}
                    for entry in case['documents']]
    raise AssertionError('no case ' + case_id)


class SafeTextOutput(unittest.TestCase):
    """Publication receives only the fixed-point text, bound to derived paths."""

    def publish(self, documents):
        self.assertTrue(callable(getattr(sm, 'sanitize_with_text', None)))
        return sm.sanitize_with_text(documents, RELEASE)

    def test_clean_document_retains_its_text_and_uses_a_derived_path(self):
        documents = publication_documents('clean')
        result = self.publish(documents)
        document = result['documents'][0]
        expected_path = 'versions/%s/documents/%s.md' % (RELEASE, documents[0]['documentId'])
        self.assertEqual(expected_path, document['path'])
        self.assertEqual(documents[0]['markdown'], document['markdown'])
        self.assertEqual(sm._digest(document['markdown']),
                         result['report']['documents'][0]['safeDigest'])
        self.assertEqual(result['report'], sm.sanitize([{
            'documentId': documents[0]['documentId'], 'path': expected_path,
            'markdown': documents[0]['markdown']}], RELEASE))

    def test_malicious_links_and_resources_cannot_survive_as_publication_text(self):
        documents = publication_documents('vectors')
        result = self.publish(documents)
        safe = result['documents'][0]['markdown']
        self.assertNotEqual(documents[0]['markdown'], safe)
        for secret in ('https://', 'javascript:', 'file:', 'C:\\', 'win.ini', '<script>',
                       '13800138000', '\u200b', '../../02_解析中间产物'):
            self.assertNotIn(secret, safe)
        self.assertIn('../assets/' + ASSET + '.png', safe)
        self.assertEqual(sm._digest(safe), result['report']['documents'][0]['safeDigest'])

    def test_later_round_removal_is_applied_before_returning_text(self):
        documents = publication_documents('rounds')
        result = self.publish(documents)
        safe = result['documents'][0]['markdown']
        self.assertEqual('命令  在此。', safe)
        self.assertEqual(3, result['report']['documents'][0]['rounds'])
        self.assertEqual(sm._digest(safe), result['report']['documents'][0]['safeDigest'])

    def test_only_trusted_uuid_ids_can_name_publication_files(self):
        document = publication_documents('clean')[0]
        self.assertEqual('SENSITIVE_PUBLISH_INPUT_INVALID', refusal(lambda:
            self.publish([{**document, 'path': '../../原文.md'}])))
        self.assertEqual('SENSITIVE_PUBLISH_INPUT_INVALID', refusal(lambda:
            self.publish([{**document, 'documentId': 'not-a-uuid'}])))

    def test_text_limit_is_enforced_before_publication_text_is_returned(self):
        document = publication_documents('clean')[0]
        document['markdown'] = 'x' * (sm.MAX_TEXT_CHARACTERS + 1)
        self.assertEqual('SENSITIVE_PUBLISH_TEXT_TOO_LONG', refusal(lambda:
            self.publish([document])))

    def test_document_count_bound_is_checked_before_any_document_name(self):
        documents = [publication_documents('clean')[0]] * sm.MAX_DOCUMENTS
        documents.append({'documentId': '../bad', 'markdown': 'text'})
        self.assertEqual('SENSITIVE_PUBLISH_TOO_MANY_DOCUMENTS', refusal(lambda:
            self.publish(documents)))


class Deobfuscation(unittest.TestCase):
    """A destination is classified after it is decoded, and the disguise is named."""

    def test_every_disguise_is_named_and_the_decoded_form_is_what_is_classified(self):
        cases = [
            ('%68%74%74%70://x.example.cn/', 'http://x.example.cn/', ['percent']),
            ('&#104;ttp://x.example.cn/', 'http://x.example.cn/', ['entity']),
            ('ht' + ZERO_WIDTH + 'tp://x.example.cn/', 'http://x.example.cn/', ['invisible']),
            ('  http://x.example.cn/  ', 'http://x.example.cn/', ['whitespace']),
            ('java&#x73;cript:alert(1)', 'javascript:alert(1)', ['entity']),
            ('%2e%2e%2fassets/a.png', '../assets/a.png', ['percent']),
        ]
        for raw, decoded, disguises in cases:
            text, found = sm._deobfuscate(raw)
            self.assertEqual(decoded, text, raw)
            self.assertEqual(disguises, list(found), raw)

    def test_case_is_not_a_disguise_because_a_scheme_is_case_insensitive(self):
        text, disguises = sm._deobfuscate('JaVaScRiPt:alert(1)')
        self.assertEqual('JaVaScRiPt:alert(1)', text)
        self.assertEqual([], list(disguises))
        self.assertEqual(sm.KIND_DANGEROUS_URI,
                         sm.classify_destination('JaVaScRiPt:alert(1)', 'documents/a.md')[0])

    def test_percent_decoding_leaves_multi_byte_escapes_alone(self):
        self.assertEqual('../%E8%A7%A3/x.txt', sm._percent_decode('%2e%2e%2f%E8%A7%A3%2fx.txt'))
        self.assertEqual('%zz', sm._percent_decode('%zz'))
        self.assertEqual('100%', sm._percent_decode('100%'))
        # A multi-byte escape is left exactly as written: decoding it would
        # invent a character this layer cannot classify.
        self.assertEqual('%C3%A9', sm._percent_decode('%C3%A9'))

    def test_a_disguised_reference_is_refused_even_when_it_decodes_to_something_legal(self):
        raw = '..%2fassets%2f' + ASSET + '.png'
        kind, _scheme, disguises = sm.classify_destination(raw, 'documents/a.md')
        self.assertEqual(sm.KIND_DANGEROUS_URI, kind)
        self.assertEqual(('percent',), disguises)
        self.assertIsNone(sm.classify_destination('../assets/' + ASSET + '.png',
                                                 'documents/a.md')[0])


class Destinations(unittest.TestCase):
    """Which spellings of a destination are refused, and which are kept."""

    def test_an_external_scheme_is_egress_and_an_image_is_named_differently(self):
        for scheme in sm.EXTERNAL_SCHEMES:
            kind, found, _ = sm.classify_destination(scheme + '://x.example.cn/a', 'documents/a.md')
            self.assertEqual(sm.KIND_EXTERNAL_LINK, kind, scheme)
            self.assertEqual(scheme, found)
        self.assertEqual(sm.KIND_EXTERNAL_IMAGE,
                         sm.classify_destination('https://x.example.cn/a', 'documents/a.md', True)[0])

    def test_every_dangerous_scheme_is_refused_by_name(self):
        for scheme in sm.DANGEROUS_SCHEMES:
            kind, found, _d = sm.classify_destination(scheme + ':payload', 'documents/a.md')
            self.assertEqual(sm.KIND_DANGEROUS_URI, kind, scheme)
            self.assertEqual(scheme, found)

    def test_an_unknown_scheme_is_refused_rather_than_granted_by_default(self):
        kind, scheme, _d = sm.classify_destination('weird:payload', 'documents/a.md')
        self.assertEqual(sm.KIND_DANGEROUS_URI, kind)
        self.assertEqual('weird', scheme)

    def test_an_absolute_drive_or_unc_path_is_outside(self):
        for raw in ('/etc/passwd', 'C:\\Windows\\win.ini', 'c:/windows/win.ini',
                    '\\\\server\\share\\x.png', '//server/share/x.png'):
            self.assertEqual(sm.KIND_OUTSIDE_REFERENCE,
                             sm.classify_destination(raw, 'documents/a.md')[0], raw)

    def test_a_parent_walk_is_kept_when_it_stays_inside_and_refused_when_it_does_not(self):
        self.assertIsNone(sm.classify_destination('../assets/' + ASSET + '.png',
                                                 'documents/a.md')[0])
        self.assertIsNone(sm.classify_destination('documents/' + DOC + '.md',
                                                 'documents/a.md')[0])
        for raw in ('../../02_解析中间产物/原文.txt', '../../../x.png', '../../x.md'):
            self.assertEqual(sm.KIND_OUTSIDE_REFERENCE,
                             sm.classify_destination(raw, 'documents/a.md')[0], raw)

    def test_an_extension_the_publisher_will_not_rebuild_is_outside(self):
        for raw in ('../assets/' + ASSET + '.exe', '../assets/' + ASSET + '.txt',
                    '../assets/' + ASSET, '../documents/note'):
            self.assertEqual(sm.KIND_OUTSIDE_REFERENCE,
                             sm.classify_destination(raw, 'documents/a.md')[0], raw)
        for extension in sm.ALLOWED_EXTENSIONS:
            self.assertIsNone(sm.classify_destination('../assets/a.' + extension,
                                                      'documents/a.md')[0], extension)

    def test_an_empty_destination_is_refused_and_a_fragment_is_not_a_reference(self):
        self.assertEqual(sm.KIND_OUTSIDE_REFERENCE,
                         sm.classify_destination('', 'documents/a.md')[0])
        for raw in ('#第一部分', '?q=1'):
            self.assertIsNone(sm.classify_destination(raw, 'documents/a.md')[0], raw)

    def test_an_empty_or_dot_segment_is_refused_because_it_is_not_a_path_anybody_read(self):
        self.assertEqual(sm.KIND_OUTSIDE_REFERENCE,
                         sm.classify_destination('../assets//a.png', 'documents/a.md')[0])
        self.assertEqual('documents/assets/a.png',
                         sm._resolve_inside('documents/a.md', 'assets/a.png'))
        self.assertEqual('assets/a.png', sm._resolve_inside('documents/a.md', '../assets/a.png'))
        self.assertIsNone(sm._resolve_inside('documents/a.md', '../../a.png'))


class Hidden(unittest.TestCase):
    """What a reader of the rendered page never sees as text goes entirely."""

    def test_a_comment_goes_with_its_delimiters(self):
        safe, entry = safe_of('前<!-- 13800138000 -->后')
        self.assertEqual([sm.KIND_HTML_COMMENT], [f['kind'] for f in entry['findings']])
        self.assertEqual('前后', safe)
        self.assertEqual(False, entry['findings'][0]['unterminated'])

    def test_an_unterminated_comment_is_removed_to_the_end_of_the_text(self):
        safe, entry = safe_of('前文\n<!-- 没有结束\n后面的一切都读不到 13800138000')
        self.assertEqual([sm.KIND_HTML_COMMENT], [f['kind'] for f in entry['findings']])
        self.assertEqual(True, entry['findings'][0]['unterminated'])
        self.assertEqual('前文\n', safe)

    def test_a_hidden_element_takes_its_whole_body(self):
        safe, entry = safe_of('前<span style="display:none">藏起来的话</span>后')
        self.assertEqual([sm.KIND_HIDDEN_ELEMENT], [f['kind'] for f in entry['findings']])
        self.assertEqual('span', entry['findings'][0]['element'])
        self.assertEqual('前后', safe)

    def test_an_active_element_is_a_hidden_element_because_its_body_is_never_shown(self):
        for raw, name in (('<script>alert(1)</script>', 'script'),
                          ('<div hidden>x</div>', 'div'),
                          ('<span onclick="steal()">x</span>', 'span'),
                          ('<iframe src="about:blank"></iframe>', 'iframe')):
            safe, entry = safe_of('a' + raw + 'b')
            self.assertEqual('ab', safe, raw)
            self.assertEqual(1, len(entry['findings']), raw)
            self.assertEqual(name, entry['findings'][0]['element'], raw)

    def test_every_hiding_style_is_recognised(self):
        for style in ('display:none', 'display: none !important', 'visibility:hidden',
                      'opacity:0', 'font-size:0', 'width:0', 'height:0',
                      'position:absolute;left:-9999px', 'clip:rect(0,0,0,0)',
                      'transform:scale(0)'):
            safe, entry = safe_of('a<span style="' + style + '">x</span>b')
            self.assertEqual('ab', safe, style)
            self.assertEqual(sm.KIND_HIDDEN_ELEMENT, entry['findings'][0]['kind'], style)
        safe, entry = safe_of('a<span aria-hidden="true">x</span>b')
        self.assertEqual('ab', safe)
        self.assertEqual(sm.KIND_HIDDEN_ELEMENT, entry['findings'][0]['kind'])

    def test_a_plain_formatting_element_is_left_alone(self):
        for raw in ('<b>粗体</b>', '<em>斜体</em>', '<span style="color:red">红</span>',
                    '<img src="../assets/' + ASSET + '.png" alt="附件">'):
            safe, entry = safe_of('a' + raw + 'b')
            self.assertEqual([], entry['findings'], raw)
            self.assertEqual('a' + raw + 'b', safe, raw)

    def test_an_unterminated_element_is_removed_to_the_end_of_the_text(self):
        safe, entry = safe_of('<div hidden>没有闭合\n后面还有一句')
        self.assertEqual([sm.KIND_HIDDEN_ELEMENT], [f['kind'] for f in entry['findings']])
        self.assertEqual(True, entry['findings'][0]['unterminated'])
        self.assertEqual('', safe)

    def test_an_invisible_character_is_removed_one_codepoint_at_a_time(self):
        for character in ('\u200b', '\u00ad', '\u2060', '\u202e', '\ufeff', '\u0000',
                          '\u0007', '\u007f', '\u0085', chr(0xE0000), chr(0xFE00)):
            safe, entry = safe_of('a' + character + 'b')
            self.assertEqual('ab', safe, repr(character))
            self.assertEqual([sm.KIND_INVISIBLE], [f['kind'] for f in entry['findings']])
            self.assertEqual(ord(character), entry['findings'][0]['codepoint'])

    def test_visible_whitespace_is_not_hidden_data(self):
        safe, entry = safe_of('甲\n\t乙  丙')
        self.assertEqual([], entry['findings'])
        self.assertEqual('甲\n\t乙  丙', safe)
        self.assertEqual(7, entry['safeLength'])

    def test_a_carriage_return_is_removed_so_the_release_is_spelled_with_line_feeds(self):
        safe, entry = safe_of('甲\r\n乙')
        self.assertEqual([sm.KIND_INVISIBLE], [f['kind'] for f in entry['findings']])
        self.assertEqual(13, entry['findings'][0]['codepoint'])
        self.assertEqual('甲\n乙', safe)


class References(unittest.TestCase):
    """A link keeps its label; an image, a bare URL and a definition do not."""

    def test_a_refused_link_keeps_its_label_and_loses_its_destination(self):
        safe, entry = safe_of('[一审卷宗](http://case.example.cn/1)')
        self.assertEqual('一审卷宗', safe)
        self.assertEqual(2, len(entry['findings'][0]['removals']))
        self.assertEqual(1, entry['stats']['refusedReferenceCount'])

    def test_a_refused_image_goes_whole(self):
        safe, entry = safe_of('前![照片](https://cdn.example.cn/p.png)后')
        self.assertEqual('前后', safe)
        self.assertEqual(1, len(entry['findings'][0]['removals']))
        self.assertEqual(sm.KIND_EXTERNAL_IMAGE, entry['findings'][0]['kind'])

    def test_a_reference_definition_goes_whole_and_its_uses_keep_their_labels(self):
        source = '[判例]: javascript:alert(1)\n依 [这个判例][判例] 所述。'
        safe, entry = safe_of(source)
        self.assertEqual('依 这个判例 所述。', safe)
        self.assertEqual([sm.KIND_DANGEROUS_URI, sm.KIND_DANGEROUS_URI],
                         [f['kind'] for f in entry['findings']])
        self.assertEqual('javascript', entry['findings'][0]['scheme'])
        self.assertEqual(2, entry['stats']['refusedReferenceCount'])

    def test_a_kept_definition_stays_and_every_construct_that_uses_it_is_counted(self):
        source = '[法规]: ../assets/' + ASSET + '.png\n依 [法规] 所述。'
        safe, entry = safe_of(source)
        self.assertEqual(source, safe)
        self.assertEqual([], entry['findings'])
        # Two reference constructs and one destination: the definition, and the
        # shortcut that uses it.  They are counted the same way when they are
        # refused, so counting them the same way here is the only consistent rule.
        self.assertEqual(2, entry['stats']['keptReferenceCount'])
        self.assertEqual(0, entry['stats']['refusedReferenceCount'])

    def test_a_bare_url_goes_whole_and_trailing_punctuation_stays(self):
        safe, entry = safe_of('见 https://bare.example.cn/x。')
        self.assertEqual('见 。', safe)
        self.assertEqual(sm.KIND_BARE_URL, entry['findings'][0]['kind'])
        self.assertEqual(0, entry['stats']['keptReferenceCount'])

    def test_a_url_beginning_inside_a_word_is_a_word(self):
        safe, entry = safe_of('seehttp://x.example.cn/a')
        self.assertEqual('seehttp://x.example.cn/a', safe)
        self.assertEqual([], entry['findings'])

    def test_an_autolink_is_a_destination_like_any_other(self):
        safe, entry = safe_of('见 <http://x.example.cn/a> 处')
        self.assertEqual('见  处', safe)
        self.assertEqual([sm.KIND_EXTERNAL_LINK], [f['kind'] for f in entry['findings']])

    def test_a_label_that_holds_a_url_loses_it_in_the_next_round(self):
        # Keeping the label is not a loophole: the label is read again, and a URL
        # in it is a URL.
        source = '[https://inside-label.example.cn/x](https://dest.example.cn/y)'
        safe, entry = safe_of(source)
        self.assertEqual('', safe)
        self.assertEqual(3, entry['rounds'])
        self.assertEqual([sm.KIND_EXTERNAL_LINK, sm.KIND_BARE_URL],
                         [f['kind'] for f in entry['findings']])


class Reporting(unittest.TestCase):
    """The report is the vocabulary plus measurements, and carries no removed text."""

    def test_every_kind_and_family_is_listed_with_a_count_even_at_zero(self):
        report = sm.sanitize(fixture_documents('clean'), RELEASE)
        self.assertEqual(list(sm.REMOVAL_KINDS), [entry['kind'] for entry in report['byKind']])
        self.assertEqual(list(sm.FAMILIES), [entry['family'] for entry in report['byFamily']])
        self.assertEqual([0] * len(sm.REMOVAL_KINDS),
                         [entry['count'] for entry in report['byKind']])

    def test_the_counts_are_the_lengths_of_the_lists_they_summarise(self):
        report = sm.sanitize(fixture_documents('vectors'), RELEASE)
        for entry in report['byKind']:
            matching = [f for f in report['findings'] if f['kind'] == entry['kind']]
            self.assertEqual(len(matching), entry['count'], entry['kind'])
            self.assertEqual(sum(sum(r['end'] - r['start'] for r in f['removals'])
                                 for f in matching),
                             entry['removedCharacterCount'], entry['kind'])
            self.assertEqual(sm.KIND_FAMILY[entry['kind']], entry['family'])
        for entry in report['byFamily']:
            matching = [f for f in report['findings'] if f['family'] == entry['family']]
            self.assertEqual(len(matching), entry['count'], entry['family'])
            self.assertEqual(sm.FAMILY_LABELS[entry['family']], entry['label'])
        self.assertEqual(sum(entry['count'] for entry in report['byKind']),
                         report['stats']['findingCount'])
        self.assertEqual(sum(entry['count'] for entry in report['byFamily']),
                         report['stats']['findingCount'])

    def test_a_report_recomputes_its_own_digest(self):
        report = sm.sanitize(fixture_documents('vectors'), RELEASE)
        body = {key: value for key, value in report.items() if key != 'reportDigest'}
        self.assertEqual(sm._digest(json.dumps(body, ensure_ascii=False, sort_keys=True,
                                               separators=(',', ':'))),
                         report['reportDigest'])

    def test_the_report_is_the_declared_vocabulary_and_nothing_else(self):
        report = sm.sanitize(fixture_documents('vectors'), RELEASE)
        self.assertEqual(sorted(sm.REPORT_KEYS), sorted(report))
        self.assertEqual(sorted(sm.REPORT_STATS_KEYS), sorted(report['stats']))
        self.assertEqual(sorted(sm.BY_KIND_KEYS), sorted(report['byKind'][0]))
        self.assertEqual(sorted(sm.BY_FAMILY_KEYS), sorted(report['byFamily'][0]))
        document = report['documents'][0]
        self.assertEqual(sorted(sm.DOCUMENT_KEYS), sorted(document))
        self.assertEqual(sorted(sm.DOCUMENT_STATS_KEYS), sorted(document['stats']))
        self.assertEqual(sorted(sm.ROUND_KEYS), sorted(document['roundDetails'][0]))
        self.assertEqual(sorted(sm.REMOVAL_KEYS), sorted(document['findings'][0]['removals'][0]))

    def test_no_field_of_a_finding_could_hold_the_removed_text(self):
        report = sm.sanitize(fixture_documents('vectors'), RELEASE)
        source = fixture_documents('vectors')[0]['markdown']
        self.assertEqual(sorted(sm.FINDING_KEYS), sorted(report['findings'][0]))
        for document in report['documents']:
            for finding in document['findings']:
                if finding['round'] != 1:
                    continue
                construct = source[finding['start']:finding['end']]
                for value in finding.values():
                    if isinstance(value, str):
                        self.assertNotIn(construct, value, finding['kind'])
                self.assertEqual(sm.KIND_FAMILY[finding['kind']], finding['family'])
                if finding['element'] is not None:
                    self.assertRegex(finding['element'], sm.ELEMENT_NAME_PATTERN)
                if finding['scheme'] is not None:
                    self.assertRegex(finding['scheme'], sm.SCHEME_PATTERN)
                if finding['disguises'] is not None:
                    self.assertTrue(set(finding['disguises']) <= set(sm.DISGUISES))

    def test_a_finding_is_the_materials_own_words_at_its_own_coordinates(self):
        report = sm.sanitize(fixture_documents('vectors'), RELEASE)
        source = fixture_documents('vectors')[0]['markdown']
        for finding in report['findings']:
            self.assertEqual(1, finding['round'])
            self.assertEqual(finding['end'] - finding['start'], finding['length'])
            spans = [(span['start'], span['end']) for span in finding['removals']]
            self.assertEqual(spans, sorted(spans))
            self.assertTrue(spans)
            for start, end in spans:
                self.assertGreaterEqual(start, finding['start'])
                self.assertLessEqual(end, finding['end'])
            for (_start, end), (next_start, _next) in zip(spans, spans[1:]):
                self.assertLessEqual(end, next_start)
            if finding['kind'] == sm.KIND_INVISIBLE:
                self.assertEqual(finding['codepoint'],
                                 ord(source[finding['start']:finding['end']]))

    def test_no_vector_survives_into_the_safe_text(self):
        safe, _entry = safe_of(fixture_documents('vectors')[0]['markdown'])
        for needle in ('http://', 'https://', 'javascript:', '%68%74%74%70', '&#104;ttp',
                       '<span', '<div', '<script', '<img src="https', '<!--', '-->',
                       ZERO_WIDTH, '\u00ad', '\u2060', 'C:\\', 'win.ini', '../../', '://'):
            self.assertNotIn(needle, safe, needle)
        # And the things that were allowed are still there, so "nothing survived"
        # is not the same statement as "everything was deleted".
        for kept in ('../assets/' + ASSET + '.png', '#第一部分', '<b>粗体保留</b>',
                     'documents/a1b2c3d4-3333-4a33-8a33-333333333333.md', '一审卷宗'):
            self.assertIn(kept, safe, kept)

    def test_a_document_with_nothing_wrong_keeps_every_character(self):
        markdown = fixture_documents('clean')[0]['markdown']
        safe, entry = safe_of(markdown)
        self.assertEqual(markdown, safe)
        self.assertEqual([], entry['findings'])
        self.assertEqual(1, entry['rounds'])
        self.assertEqual(4, entry['stats']['keptReferenceCount'])
        self.assertEqual(0, entry['stats']['refusedReferenceCount'])

    def test_the_fixed_point_needs_one_more_pass_than_there_were_removals(self):
        _safe, entry = safe_of(fixture_documents('rounds')[0]['markdown'])
        self.assertEqual(3, entry['rounds'])
        self.assertEqual([1, 1, 0], [item['findingCount'] for item in entry['roundDetails']])
        self.assertEqual([sm.KIND_HIDDEN_ELEMENT, sm.KIND_BARE_URL],
                         [finding['kind'] for finding in entry['findings']])
        self.assertEqual(True, entry['converged'])
        chain = entry['roundDetails']
        self.assertEqual(chain[0]['inputDigest'], sm._digest(
            fixture_documents('rounds')[0]['markdown']))
        for before, after in zip(chain, chain[1:]):
            self.assertEqual(before['outputDigest'], after['inputDigest'])

    def test_the_same_input_twice_gives_the_same_report(self):
        first = sm.sanitize(fixture_documents('vectors'), RELEASE)
        second = sm.sanitize(fixture_documents('vectors'), RELEASE)
        self.assertEqual(first['reportDigest'], second['reportDigest'])
        self.assertEqual(first['documents'][0]['safeDigest'],
                         second['documents'][0]['safeDigest'])

    def test_a_report_names_the_lengths_it_measured(self):
        report = sm.sanitize(fixture_documents('vectors'), RELEASE)
        self.assertEqual(sum(entry['stats']['sourceCharacterCount']
                             for entry in report['documents']),
                         report['stats']['sourceCharacterCount'])
        self.assertEqual(report['stats']['sourceCharacterCount']
                         - report['stats']['removedCharacterCount'],
                         report['stats']['safeCharacterCount'])
        self.assertEqual(report['stats']['keptReferenceCount']
                         + report['stats']['refusedReferenceCount'],
                         report['stats']['referenceCount'])
        self.assertEqual(len(report['documents']), report['stats']['documentCount'])


class Refusals(unittest.TestCase):
    """Every refusal is reachable from input; neither guard is."""

    def test_an_unknown_release_is_refused(self):
        for release in ('not-a-uuid', '11111111-2222-3333-4444-555555555555', '', None):
            self.assertEqual('SENSITIVE_PUBLISH_RELEASE_INVALID',
                             refusal(lambda: sm.sanitize(fixture_documents('clean'), release)))

    def test_a_malformed_document_list_is_refused(self):
        for documents in (None, 'x', [], {}):
            self.assertEqual('SENSITIVE_PUBLISH_INPUT_INVALID',
                             refusal(lambda: sm.sanitize(documents, RELEASE)))

    def test_a_malformed_document_is_refused(self):
        for document in ({}, {'documentId': 'd', 'path': PATH},
                         {'documentId': '', 'path': PATH, 'markdown': 'x'},
                         {'documentId': 'd', 'path': PATH, 'markdown': 7},
                         {'documentId': 'd', 'path': PATH, 'markdown': 'x', 'extra': 1},
                         'not-a-document'):
            self.assertEqual('SENSITIVE_PUBLISH_INPUT_INVALID',
                             refusal(lambda: sm.sanitize([document], RELEASE)), document)

    def test_a_document_outside_this_release_is_refused(self):
        other = 'versions/00000000-1111-4222-8333-444444444444/documents/' + DOC + '.md'
        for path in (other, 'documents/' + DOC + '.md', PATH + '.bak', ''):
            self.assertEqual('SENSITIVE_PUBLISH_DOCUMENT_PATH_OUTSIDE_RELEASE',
                             refusal(lambda: one('x', path=path)), path)

    def test_the_same_document_twice_in_one_release_is_refused(self):
        document = {'documentId': 'd1', 'path': PATH, 'markdown': 'x'}
        self.assertEqual('SENSITIVE_PUBLISH_DOCUMENT_DUPLICATE',
                         refusal(lambda: sm.sanitize([document, dict(document)], RELEASE)))

    def test_a_text_or_a_list_beyond_the_stated_bound_is_refused(self):
        self.assertEqual('SENSITIVE_PUBLISH_TEXT_TOO_LONG',
                         refusal(lambda: one('x' * (sm.MAX_TEXT_CHARACTERS + 1))))
        documents = [{'documentId': 'd%d' % index, 'path': PATH, 'markdown': 'x'}
                     for index in range(sm.MAX_DOCUMENTS + 1)]
        self.assertEqual('SENSITIVE_PUBLISH_TOO_MANY_DOCUMENTS',
                         refusal(lambda: sm.sanitize(documents, RELEASE)))

    def test_more_findings_than_the_bound_is_refused(self):
        self.assertEqual('SENSITIVE_PUBLISH_TOO_MANY_FINDINGS',
                         refusal(lambda: one(ZERO_WIDTH * (sm.MAX_FINDINGS + 1))))

    def test_a_document_that_never_stops_changing_is_refused_rather_than_half_cleaned(self):
        # Eight refusals inside eight refusals: each pass refuses the link outside
        # the one it just refused, so the text is still changing when the pass
        # limit runs out.  Handing it back would be publishing work that is not
        # finished, so it is refused by name instead.
        self.assertEqual('SENSITIVE_PUBLISH_NOT_CONVERGED',
                         refusal(lambda: one(fixture_documents('deep')[0]['markdown'])))
        self.assertGreater(sm.MAX_ROUNDS, 2)
        self.assertEqual(8, len(re.findall(r'\]\(javascript:', fixture_documents('deep')[0]['markdown'])))

    def test_eight_refusals_are_reachable_from_input_and_the_two_guards_are_not(self):
        reachable = {
            'SENSITIVE_PUBLISH_INPUT_INVALID': lambda: sm.sanitize([], RELEASE),
            'SENSITIVE_PUBLISH_RELEASE_INVALID': lambda: sm.sanitize(
                fixture_documents('clean'), 'x'),
            'SENSITIVE_PUBLISH_DOCUMENT_DUPLICATE': lambda: sm.sanitize(
                [{'documentId': 'd', 'path': PATH, 'markdown': 'x'}] * 2, RELEASE),
            'SENSITIVE_PUBLISH_DOCUMENT_PATH_OUTSIDE_RELEASE': lambda: one('x', path='x.md'),
            'SENSITIVE_PUBLISH_TEXT_TOO_LONG': lambda: one('x' * (sm.MAX_TEXT_CHARACTERS + 1)),
            'SENSITIVE_PUBLISH_TOO_MANY_DOCUMENTS': lambda: sm.sanitize(
                [{'documentId': 'd%d' % i, 'path': PATH, 'markdown': 'x'}
                 for i in range(sm.MAX_DOCUMENTS + 1)], RELEASE),
            'SENSITIVE_PUBLISH_TOO_MANY_FINDINGS': lambda: one(
                ZERO_WIDTH * (sm.MAX_FINDINGS + 1)),
            'SENSITIVE_PUBLISH_NOT_CONVERGED': lambda: one(
                fixture_documents('deep')[0]['markdown']),
        }
        for code, call in reachable.items():
            self.assertEqual(code, refusal(call), code)
        self.assertEqual(sorted(list(reachable) + list(sm.PublishError.GUARD_CODES)),
                         sorted(sm.PublishError.CODES))
        # A guard is this module contradicting itself, so it is not reachable by
        # feeding it anything - and the one that can be provoked at all is
        # provoked by handing the deletion model an overlap, not by a document.
        self.assertEqual('SENSITIVE_PUBLISH_REMOVALS_OVERLAP',
                         refusal(lambda: sm._apply_removals(
                             'abcdef', [{'start': 1, 'end': 4}, {'start': 3, 'end': 5}])))

    def test_the_two_guards_are_declared_as_guards(self):
        self.assertEqual(['SENSITIVE_PUBLISH_REMOVALS_OVERLAP',
                          'SENSITIVE_PUBLISH_SAFE_TEXT_CHANGED'],
                         list(sm.PublishError.GUARD_CODES))
        for guard in sm.PublishError.GUARD_CODES:
            self.assertIn(guard, sm.PublishError.CODES)
            self.assertTrue(sm.PublishError.MESSAGES[guard])

    def test_every_kind_is_reachable_from_the_corpus(self):
        seen = set()
        for case in CORPUS['cases']:
            if case['caseId'] == 'deep':
                continue
            for document in case['documents']:
                entry = one(document['markdown'], document_id=document['documentId'],
                            path=document['path'])
                seen.update(finding['kind'] for finding in entry['findings'])
        self.assertEqual(set(sm.REMOVAL_KINDS), seen)


class Contract(unittest.TestCase):
    """The pin is this module's own printed vocabulary."""

    def test_the_contract_is_the_modules_own_tables(self):
        contract = sm.contract()
        self.assertEqual(sm.PUBLISH_VERSION, contract['publishVersion'])
        self.assertEqual(list(sm.FAMILIES), contract['families'])
        # A *list* in family order, not a mapping: the pin is the printed
        # vocabulary, and the TypeScript half of this contract states the labels
        # the same way.  A dictionary here would compare unequal to the pin for a
        # reason that has nothing to do with what the labels say.
        self.assertEqual([sm.FAMILY_LABELS[family] for family in sm.FAMILIES],
                         contract['familyLabels'])
        self.assertEqual(list(sm.REMOVAL_KINDS), contract['kinds'])
        self.assertEqual({kind: sm.KIND_FAMILY[kind] for kind in sm.REMOVAL_KINDS},
                         contract['kindFamily'])
        self.assertEqual(list(sm.FINDING_KEYS), contract['findingKeys'])
        self.assertEqual(list(sm.DOCUMENT_KEYS), contract['documentKeys'])
        self.assertEqual(list(sm.ROUND_KEYS), contract['roundKeys'])
        self.assertEqual(list(sm.REPORT_KEYS), contract['reportKeys'])
        self.assertEqual(list(sm.DOCUMENT_STATS_KEYS), contract['statsKeys'])
        self.assertEqual(list(sm.REPORT_STATS_KEYS), contract['reportStatsKeys'])
        self.assertEqual(list(sm.EXTERNAL_SCHEMES), contract['externalSchemes'])
        self.assertEqual(list(sm.DANGEROUS_SCHEMES), contract['dangerousSchemes'])
        self.assertEqual(list(sm.ALLOWED_EXTENSIONS), contract['allowedExtensions'])
        self.assertEqual(list(sm.DISGUISES), contract['disguises'])
        self.assertEqual(len(sm.INVISIBLE_CODEPOINTS), contract['invisibleCodepointCount'])
        self.assertEqual(list(sm.PublishError.CODES), contract['codes'])
        self.assertEqual(list(sm.PublishError.GUARD_CODES), contract['guardCodes'])

    def test_every_kind_belongs_to_exactly_one_family_and_every_family_has_a_kind(self):
        for kind in sm.REMOVAL_KINDS:
            self.assertIn(sm.KIND_FAMILY[kind], sm.FAMILIES, kind)
        for family in sm.FAMILIES:
            self.assertTrue([kind for kind in sm.REMOVAL_KINDS
                             if sm.KIND_FAMILY[kind] == family], family)
        self.assertEqual(set(sm.REMOVAL_KINDS), set(sm.KIND_FAMILY))
        self.assertEqual(len(sm.REMOVAL_KINDS), len(set(sm.REMOVAL_KINDS)))
        self.assertEqual(len(sm.FAMILIES), len(set(sm.FAMILIES)))

    def test_the_document_path_pattern_admits_the_corpus_and_nothing_outside_a_release(self):
        for case in CORPUS['cases']:
            for document in case['documents']:
                self.assertRegex(document['path'], sm.DOCUMENT_PATH_PATTERN)
        for bad in ('documents/a.md', 'versions/../documents/a.md',
                    'versions/7f3a1c2e-9b4d-4a61-8c05-2d6e8f1b3a47/documents/x.txt'):
            self.assertNotRegex(bad, sm.DOCUMENT_PATH_PATTERN, bad)

    def test_the_two_boundaries_the_module_states_are_the_boundaries_it_enforces(self):
        self.assertEqual(sm.MAX_TEXT_CHARACTERS, 32 * 1024 * 1024)
        self.assertEqual(sm.MAX_DOCUMENTS, 64)
        self.assertEqual(sm.MAX_ROUNDS, 8)
        self.assertTrue(sm.INVISIBLE_CODEPOINTS.isdisjoint({0x09, 0x0A}))


class HtmlLinkLabels(unittest.TestCase):
    """BUG-04: removing a destination must not remove reviewed visible words."""

    def test_bug04_refused_html_anchor_keeps_its_visible_label(self):
        for destination in ['https://outside.example/a', 'mailto:x@example.test',
                            'javascript:alert(1)', '../../private.md']:
            with self.subTest(destination=destination):
                source = '𠮷前<a href="' + destination + '">已复核的文字</a>后'
                safe, entry = safe_of(source)
                self.assertEqual(safe, '𠮷前已复核的文字后')
                self.assertEqual(entry['findings'][0]['element'], 'a')
                self.assertEqual(len(entry['findings'][0]['removals']), 2)

    def test_bug04_preserved_label_still_cleans_hidden_and_active_contents(self):
        body = ('可见<strong>强调</strong><!--secret--><span hidden>secret</span>'
                '<script>secret()</script><img src="https://outside.example/p.png">'
                '![secret](https://outside.example/q.png)结尾')
        safe, entry = safe_of('<a href="https://outside.example/">' + body + '</a>')
        self.assertEqual(safe, '可见<strong>强调</strong>结尾')
        self.assertNotIn('secret', json.dumps(entry, ensure_ascii=False))
        self.assertEqual(safe_of(safe)[0], safe)

    def test_bug04_unclosed_visible_anchor_keeps_following_text(self):
        safe, _entry = safe_of('前<a href="https://outside.example/">标签\n后续正文')
        self.assertEqual(safe, '前标签\n后续正文')

    def test_bug04_event_handler_is_removed_without_erasing_visible_label(self):
        source = '<a href="https://outside.example/" onclick="secret()">可见文字</a>'
        self.assertEqual(safe_of(source)[0], '可见文字')
        hidden = '<a href="https://outside.example/" onclick="secret()" hidden>secret</a>'
        self.assertEqual(safe_of(hidden)[0], '')

    def test_bug04_nested_and_adjacent_anchors_keep_text_and_coordinates(self):
        source = ('𠮷<A HREF="https://outside.example/">甲'
                  '<a href="https://outside.example/b">乙</a>丙</A>'
                  '<a href="https://outside.example/c">丁</a>')
        self.assertEqual(safe_of(source)[0], '𠮷甲乙丙丁')

    def test_bug04_hidden_anchors_and_external_images_still_go_whole(self):
        for payload in ['<a href="https://outside.example/" hidden>secret</a>',
                        '<a href="https://outside.example/" style="display:none">secret</a>',
                        '<a href="https://outside.example/" aria-hidden="true">secret</a>',
                        '<img src="https://outside.example/p.png" alt="secret">']:
            with self.subTest(payload=payload):
                self.assertEqual(safe_of('前' + payload + '后')[0], '前后')
        self.assertEqual(safe_of('前<a href="https://outside.example/" hidden>secret\n尾')[0], '前')

    def test_bug04_safe_local_html_anchor_is_unchanged(self):
        source = '<a href="next.md"><em>已复核的文字</em></a>'
        self.assertEqual(safe_of(source)[0], source)


class AllowedLinkLabels(unittest.TestCase):
    """BUG-01: approving a local target never approves the label's contents."""

    def test_allowed_links_scan_each_label_with_original_coordinates(self):
        payloads = [
            ('<!--secret-->', '', sm.KIND_HTML_COMMENT),
            ('<span hidden>secret</span>', '', sm.KIND_HIDDEN_ELEMENT),
            ('<script>secret()</script>', '', sm.KIND_HIDDEN_ELEMENT),
            ('![secret](https://outside.example/image.png)', '', sm.KIND_EXTERNAL_IMAGE),
            ('<img src="https://outside.example/image.png">', '', sm.KIND_EXTERNAL_IMAGE),
            ('\u200b', '', sm.KIND_INVISIBLE),
            ('[visible](javascript:secret)', 'visible', sm.KIND_DANGEROUS_URI),
        ]
        for payload, replacement, kind in payloads:
            label = 'before' + payload + 'after'
            safe_label = 'before' + replacement + 'after'
            for suffix, definition in [
                ('(next.md)', ''),
                ('[local]', '\n\n[local]: next.md'),
                ('[]', '\n\n[' + label + ']: next.md'),
                ('', '\n\n[' + label + ']: next.md'),
            ]:
                with self.subTest(payload=payload, suffix=suffix):
                    source = '𠮷[' + label + ']' + suffix + definition
                    safe, entry = safe_of(source)
                    self.assertTrue(safe.startswith('𠮷[' + safe_label + ']' + suffix))
                    self.assertNotIn(payload, safe)
                    self.assertIn(kind, [f['kind'] for f in entry['findings']])
                    self.assertEqual(safe_of(safe)[0], safe)

    def test_safe_labels_and_nested_local_images_stay_byte_for_byte(self):
        for source in ['[plain](next.md)', '[![alt](../assets/a.png)](next.md)',
                       '[plain][local]\n\n[local]: next.md',
                       '[plain][]\n\n[plain]: next.md', '[plain]\n\n[plain]: next.md']:
            with self.subTest(source=source):
                self.assertEqual(safe_of(source)[0], source)

    def test_unterminated_hidden_label_does_not_expose_the_document_tail(self):
        for payload in ['<!--secret', '<span hidden>secret', '<script>secret']:
            source = 'prefix[visible' + payload + '](next.md)\nprivate tail'
            self.assertEqual(safe_of(source)[0], 'prefix[visible')


class CssResources(unittest.TestCase):
    def test_resource_styles_are_removed_without_losing_reviewed_words(self):
        styles = [
            'background:url(https://outside.example/pixel)',
            'background-image:URL(//outside.example/pixel)',
            "cursor:url('file:///C:/private.png'),auto",
            'list-style:url(%68%74%74%70%73://outside.example/pixel)',
            'background:url(&#104;ttps://outside.example/pixel)',
            r'background:u\72l(\68 ttps://outside.example/pixel)',
            r'background:\75\72\6c(file:///C:/private.png)',
            'background:image-set("https://outside.example/pixel" 1x)',
            'background:-webkit-image-set("file:///C:/private.png" 1x)',
            'background: url(data:image/png;base64,SECRET)',
            'background:url(../assets/local.png)',
            'background:u/**/rl(https://outside.example/pixel)',
            'background:url("https://outside.example/pixel)',
            'background:url(&quot;https://outside.example/pixel&quot;)',
            'background:var(--resource)',
        ]
        for style in styles:
            with self.subTest(style=style):
                quote = "'" if '"' in style else '"'
                source = '𠮷前<span style=' + quote + style + quote + '>已复核文字</span>后'
                safe, report = safe_of(source)
                self.assertEqual(safe, '𠮷前<span >已复核文字</span>后')
                self.assertGreater(report['stats']['refusedReferenceCount'], 0)
                self.assertNotIn('outside.example', json.dumps(report))
                self.assertEqual(safe_of(safe)[0], safe)

    def test_style_spans_include_duplicates_and_do_not_consume_other_attributes(self):
        for attrs in ['style="background:url(file:///a)" style="color:red"',
                      'style="color:red" STYLE="background:url(file:///a)"',
                      'style=background:url(file:///a)',
                      'style="background:url(file:///a)" style="cursor:url(file:///b)"']:
            source = '<span title="已核实" ' + attrs + '>文字</span>'
            safe, _ = safe_of(source)
            self.assertIn('title="已核实"', safe)
            self.assertIn('>文字</span>', safe)
            self.assertNotIn('file:', safe)

    def test_simple_styles_and_local_markdown_references_stay_unchanged(self):
        for source in ['<span style="color:red; font-size:12px; margin:0 2px">字</span>',
                       '<span style="background-color:#fff; opacity:1">字</span>',
                       '<span title="style=background:url(file:///example)">字</span>',
                       '[文字](next.md)', '![图](../assets/a.png)']:
            self.assertEqual(safe_of(source)[0], source)

    def test_hidden_body_is_never_exposed_by_removing_its_style(self):
        for style in ['display:none;background:url(file:///private)',
                      r'display:\6e one;background:url(file:///private)',
                      'display:&#110;one;background:url(file:///private)',
                      'display:/**/none;background:url(file:///private)']:
            safe, _ = safe_of('前<span style="' + style + '">secret</span>后')
            self.assertEqual(safe, '前后')

    def test_nested_payloads_and_local_link_labels_are_still_scanned(self):
        for source in ['<span style="background:url(file:///a)">ok<script>secret</script></span>',
                       '[<span style="background:url(file:///a)">ok</span>](next.md)']:
            safe, _ = safe_of(source)
            self.assertIn('ok', safe)
            self.assertNotIn('file:', safe)
            self.assertNotIn('secret', safe)


if __name__ == '__main__':
    unittest.main(verbosity=2)

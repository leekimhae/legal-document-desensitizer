"""Unit tests for the shape fold (T05.6): projection, boundaries, attribution.

Every rule module in this package reads one string and reports offsets into it,
so a scanned exhibit defeats them: the same identity number is written
`13800138000` in a typed contract, `138 0013 8000` after a layout engine spaced
the digits, `138\n0013\n8000` in a narrow column, `138OO138OOO` when OCR read the
zeros as letters, and `１３８ＯＯ１３８ＯＯＯ` when the font was full-width.
`folding.project` puts a folded view in front of the rules and keeps the route
back, which is what these tests measure.

The properties asserted here are the two hard rules and the attribution rule, and
they are stated as boundaries rather than as examples:

* **at most one separator**, and it must sit immediately before a digit-run
  character, so padding, a tab, a table pipe and a blank line all end a run
  instead of bridging it;
* **only characters no category treats as meaningful** may be rewritten, so the
  letter `B` is deliberately not folded even though it is an equally common OCR
  error for `8`, because it is a legal credit-code character and folding it
  would turn a verified code into a demoted one;
* `fold` records the highest-priority fold the **span contains**, not one the
  finding could not do without.  `0755 12345678` is found with the space fold
  switched off - the landline rule carries its own optional separator - so the
  field is an observation about the bytes, and necessity is measured separately
  by re-running with a fold disabled.  Asserting the stronger reading here would
  enshrine a claim the engine cannot keep.
"""
import ast
import hashlib
import importlib
import json
from pathlib import Path
import sys
import unittest

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
MODULE = REPO / 'python-core/desensitizer_core/sensitive/folding.py'
PACKAGE = REPO / 'python-core/desensitizer_core/sensitive'
CORPUS = REPO / 'python-core/tests/fixtures/sensitive-redteam-corpus-v1.json'
# One vector per fold kind, so each kind is attributed end to end rather than
# only inside the projection.
ATTRIBUTION = (
    ('联系电话：138 0013 8000。', 'phone', 'space'),
    ('联系电话：138\n0013\n8000。', 'phone', 'newline'),
    ('联系电话：138OO138OOO。', 'phone', 'ocr'),
    ('被告人張三，男，1985年3月5日出生。', 'name', 'traditional'),
)


def _data_literals(path):
    """String literals in `path`, minus docstrings.

    The traditional table's stated criterion is that each pair's simplified
    target occurs in the engine's own vocabulary or in the corpora.  The
    haystack has to be the engine's *data*, so docstrings are excluded: counting
    a character that only appears in prose would let the table justify itself
    with a comment about itself.
    """
    tree = ast.parse(path.read_text('utf-8'))
    docstrings = set()
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef)):
            body = getattr(node, 'body', None)
            if body and isinstance(body[0], ast.Expr) and isinstance(body[0].value, ast.Constant) \
                    and isinstance(body[0].value, str):
                docstrings.add(id(body[0].value))
    return [node.value for node in ast.walk(tree)
            if isinstance(node, ast.Constant) and isinstance(node.value, str)
            and id(node) not in docstrings]


class FoldTests(unittest.TestCase):
    def setUp(self):
        self.assertTrue(MODULE.is_file(), 'the shape fold is not implemented')
        self.f = importlib.import_module('desensitizer_core.sensitive.folding')
        self.sensitive = importlib.import_module('desensitizer_core.sensitive')

    def scan(self, text, folds=None):
        return self.sensitive.scan(
            text, {'policyVersion': self.sensitive.POLICY_VERSION,
                   'enabled': list(self.sensitive.IMPLEMENTED_IDS)}, folds)

    def without(self, kind):
        return [name for name in self.f.FOLD_KINDS if name != kind]

    def test_character_folds_keep_every_offset(self):
        # Length-preserving folds need no mapping at all, which is what makes a
        # finding's offsets usable without a translation table.
        for text in ('１３８ＯＯ１３８ＯＯＯ', '候明', '張三', '人氏法院'):
            projection = self.f.project(text)
            self.assertEqual(len(projection.text), len(text), text)
            self.assertEqual(tuple(projection.origin), tuple(range(len(text))), text)
        self.assertEqual(self.f.project('候明').text, '侯明')
        self.assertEqual(self.f.project('張三').text, '张三')

    def test_a_deleted_separator_is_inside_the_span_it_was_removed_from(self):
        text = '138 0013 8000'
        projection = self.f.project(text)
        self.assertEqual(projection.text, '13800138000')
        # The span covers the bytes the lawyer can see, so replacing it removes
        # the spaces too; a span that stopped at the digits would leave the
        # separators of the very number it replaced behind.
        self.assertEqual(projection.span(0, 11), (0, 13, 'space'))
        self.assertEqual(text[0:13], text)

    def test_at_most_one_separator_is_removed_and_padding_ends_a_run(self):
        self.assertEqual(self.f.project('138 0013 8000').text, '13800138000')
        # Two spaces are a column, not a line-break artefact: the run from `138`
        # ends there.  A later single space still folds, so the assertion is
        # about the joined form, not about "nothing changed".
        padded = self.f.project('138  0013 8000')
        self.assertNotEqual(padded.text, '13800138000')
        self.assertIn('  ', padded.text)
        # Padding, a pipe and a tab are all outside the separator set.
        for text in ('0755        12345678', '| 0755 | 12345678 |', '0755\t12345678'):
            self.assertEqual(self.f.project(text).text, text, text)

    def test_a_blank_line_ends_a_run_where_one_newline_does_not(self):
        self.assertEqual(self.f.project('138\n0013\n8000').text, '13800138000')
        self.assertEqual(self.f.project('138\n\n0013').text, '138\n\n0013')

    def test_crlf_is_one_unit(self):
        # Windows-authored scans deliver CRLF, and a CRLF is one line break, not
        # a break plus a blank line.
        self.assertEqual(self.f.project('138\r\n0013').text, '1380013')

    def test_macos_scan_keeps_mobile_before_english_field_label(self):
        # Exact four OCR blocks from the synthetic scan in run 46714236190.
        text = '姓名：张测试\nMobile：13800138000\nID:110105199001011232\nEmail: ops@example.com'
        self.assertEqual(hashlib.sha256(text.encode('utf-8')).hexdigest(),
                         '684ceef5e817130dc6182d36b508a573761cf082482691267316a885830788df')
        values = {'name': '张测试', 'phone': '13800138000',
                  'id_card': '110105199001011232', 'email': 'ops@example.com'}
        receipt = self.sensitive.scan(text, {'policyVersion': self.sensitive.POLICY_VERSION,
                                             'enabled': list(values)})
        self.assertEqual([(row['categoryId'], text[row['start']:row['end']])
                          for row in receipt['findings']], list(values.items()))
        redacted = self.sensitive.redacted_text(text, receipt)
        for row in receipt['findings']:
            self.assertNotIn(values[row['categoryId']], redacted)
            self.assertIn(row['suggestedToken'], redacted)
        for separator in (' ', '\r\n', '\n'):
            with self.subTest(separator=separator):
                line = '13800138000' + separator + 'ID:'
                self.assertEqual(self.f.project(line).text, line)
                # A wrapped OCR fragment can itself consist only of confused digits.
                self.assertEqual(self.f.project('13800138' + separator + 'OOO:').text,
                                 '13800138000:')

    def test_the_country_code_prefix_travels_with_the_number(self):
        # Leaving `+86` in the clear would still point at the same number range,
        # so the prefix is part of the span - but it is never doubled, which a
        # prefix handled in two places at once would do.
        projection = self.f.project('+86 138 0013 8000')
        self.assertEqual(projection.text, '+8613800138000')
        self.assertEqual(projection.span(0, 14), (0, 17, 'space'))

    def test_runs_shorter_than_the_minimum_are_left_alone(self):
        # No category has a seven-digit-or-shorter number, so folding a short
        # run buys nothing and risks sewing two unrelated digits together.
        self.assertEqual(self.f.project('1 2').text, '1 2')
        self.assertEqual(self.f.MIN_RUN_DIGITS, 4)

    def test_the_priority_order_names_every_kind_exactly_once(self):
        self.assertEqual(sorted(self.f.FOLD_PRIORITY), sorted(self.f.FOLD_KINDS))
        self.assertEqual(self.f.FOLD_STATES, ('none',) + self.f.FOLD_KINDS)

    def test_the_span_names_a_fold_it_contains_not_one_it_needs(self):
        text = '座机：0755 12345678。'
        self.assertEqual([finding['evidence']['fold'] for finding in
                          self.scan(text)['findings']], ['space'])
        # ... and the same finding is still there without the space fold, because
        # the landline rule carries its own separator.  Both halves are asserted:
        # the first alone would read as "the fold was needed", the second alone
        # would read as "the fold did nothing".
        reduced = [(finding['text'], finding['evidence']['fold'])
                   for finding in self.scan(text, self.without('space'))['findings']]
        self.assertEqual(reduced, [('0755 12345678', 'none')])

    def test_a_layout_the_fold_erased_still_decides_whether_to_keep_a_candidate(self):
        # The fold can *unmake* a run as well as hide one.  A grouped card that
        # fails Luhn is kept - the four-digit layout is evidence independent of
        # the check character - but the folded view is only a 19-digit run, whose
        # entire evidence is Luhn, so the folded pass alone drops it.  Both halves
        # are asserted, because "the grouped one is kept" alone would read as a
        # tolerance of bad check digits rather than a reading of the layout.
        kept = self.scan('卡号 6222 0202 0000 1234 567')['findings']
        self.assertEqual([(finding['variant'], finding['evidence']['checksum'],
                           finding['evidence']['fold'], finding['verified'])
                          for finding in kept],
                         [('grouped-unverified', 'failed', 'space', False)])
        # The same digits with no grouping to read: dropped, which is what
        # removes the seventeen-digit false positive T05.1 registered.
        self.assertEqual(self.scan('卡号 6222020200001234567')['findings'], [])
        self.assertEqual(self.scan('卡号 6222020200001234')['findings'], [])

    def test_the_second_pass_reports_nothing_the_folded_pass_already_answered(self):
        # The landline rule carries its own `[-\s]?`, so both views answer for the
        # same run.  Admitting the original-text answer unconditionally would
        # report this number twice - once per view - so the second pass has to be
        # restricted to runs the folded pass said nothing about.
        findings = self.scan('座机：0755 12345678。')['findings']
        self.assertEqual([(finding['text'], finding['evidence']['fold'],
                           finding['start'], finding['end']) for finding in findings],
                         [('0755 12345678', 'space', 3, 16)])
        # A document the fold joined nothing in has no such run at all, which is
        # the condition the scanner uses to skip the second pass entirely.
        self.assertFalse(self.f.project('身份证号 110101198503050039').has_merged_runs())
        self.assertTrue(self.f.project('138 0013 8000').has_merged_runs())

    def test_a_character_belongs_to_exactly_one_fold(self):
        # If one character could be rewritten by two folds, "which fold did this
        # finding depend on" would stop being answerable.
        self.assertFalse(set(self.f.TRADITIONAL_MAP) & set(self.f.OCR_CJK_MAP))
        self.assertFalse(set(self.f.TRADITIONAL_MAP) & set(self.f.FULLWIDTH_MAP))
        self.assertFalse(set(self.f.OCR_CJK_MAP) & set(self.f.FULLWIDTH_MAP))

    def test_every_table_entry_is_two_characters_and_never_self_mapping(self):
        for table in (self.f.TRADITIONAL_PAIRS, self.f.OCR_CJK_PAIRS,
                      self.f.OCR_DIGIT_PAIRS, self.f.FULLWIDTH_PAIRS):
            for entry in table:
                self.assertEqual(len(entry), 2, entry)
                self.assertNotEqual(entry[0], entry[1], entry)
        # The guard itself has to refuse a defect rather than tolerate it.
        with self.assertRaises(RuntimeError):
            self.f._pairs(['村'])
        with self.assertRaises(RuntimeError):
            self.f._pairs(['村村'])

    def test_the_traditional_table_is_justified_by_the_engines_own_vocabulary(self):
        # The criterion is two-sided: a pair is kept only when its simplified
        # target actually occurs in the engine's data or in the corpora, since a
        # pair whose target appears nowhere can neither help recognition nor be
        # verified.  Measured, not asserted - 29 entries failed this when it was
        # first written and were removed rather than the criterion relaxed.
        haystack = ['']
        for path in sorted(PACKAGE.rglob('*.py')):
            if path.name != 'folding.py':
                haystack.extend(_data_literals(path))
        haystack.append((REPO / 'python-core/tests/fixtures/sensitive-corpus-v3.json').read_text('utf-8'))
        haystack.append(CORPUS.read_text('utf-8'))
        text = ''.join(haystack)
        for name, table in (('traditional', self.f.TRADITIONAL_MAP),
                            ('ocrCjk', self.f.OCR_CJK_MAP),
                            ('ocrDigit', self.f.OCR_DIGIT_MAP),
                            ('fullwidth', self.f.FULLWIDTH_MAP)):
            unjustified = sorted(key + value for key, value in table.items() if value not in text)
            self.assertEqual(unjustified, [], '%s 表里有词表用不到的条目' % name)

    def test_unknown_kinds_and_non_text_are_refused(self):
        with self.assertRaises(ValueError):
            self.f.project('138 0013 8000', ('spaces',))
        with self.assertRaises(TypeError):
            self.f.project(b'138 0013 8000')

    def test_the_contract_pins_the_vocabulary_and_the_table_sizes(self):
        contract = self.f.contract()
        self.assertEqual(contract['foldingVersion'], self.f.FOLDING_VERSION)
        self.assertEqual(contract['kinds'], sorted(self.f.FOLD_KINDS))
        self.assertEqual(contract['priority'], list(self.f.FOLD_PRIORITY))
        self.assertEqual(contract['tables'], {'traditional': len(self.f.TRADITIONAL_MAP),
                                              'ocrCjk': len(self.f.OCR_CJK_MAP),
                                              'ocrDigit': len(self.f.OCR_DIGIT_MAP),
                                              'fullwidth': len(self.f.FULLWIDTH_MAP)})
        for name, table in contract['pairs'].items():
            self.assertEqual(len(table), contract['tables'][name], name)
            self.assertTrue(all(len(entry) == 2 for entry in table), name)

    def test_each_fold_kind_is_attributed_end_to_end(self):
        for text, category_id, kind in ATTRIBUTION:
            with self.subTest(kind=kind):
                hits = [finding for finding in self.scan(text)['findings']
                        if finding['categoryId'] == category_id]
                self.assertEqual([finding['evidence']['fold'] for finding in hits], [kind])
                # Disabling that one fold has to remove it: this is the measured
                # necessity claim the `fold` field itself does not make.
                gone = [finding for finding in self.scan(text, self.without(kind))['findings']
                        if finding['categoryId'] == category_id]
                self.assertEqual(gone, [])

    def test_the_redteam_corpus_states_every_expectation_explicitly(self):
        # A schema guard, not a reconciliation: the reconciliation is the
        # acceptance board's job.  It lives here because a corpus whose
        # expectation block is malformed would be read by the board as "nothing
        # expected", which is the one failure mode an expectation file must not
        # have.
        corpus = json.loads(CORPUS.read_text('utf-8'))
        self.assertEqual(corpus['corpusVersion'], 'sensitive-redteam-corpus-v1')
        requirements = [family['requirement'] for family in corpus['families']]
        self.assertEqual(len(requirements), len(set(requirements)), '族标签重复')
        for family in corpus['families']:
            self.assertIn(family['fold'], (None,) + self.f.FOLD_KINDS, family['id'])
            for case in family['cases']:
                for name in ('mustMatch', 'neverMatch'):
                    self.assertIsInstance(case[name], list, '%s.%s' % (case['id'], name))
                blocks = [case.get('foldProbe'), case.get('strictControl')]
                for block in blocks:
                    if block is None:
                        continue
                    self.assertIn('expect', block, case['id'])
                    self.assertIsInstance(block['expect'], list, case['id'])
                for entry in case['mustMatch'] + (case.get('foldProbe') or {}).get('expect', []) \
                        + (case.get('strictControl') or {}).get('expect', []):
                    self.assertEqual(sorted(entry), ['categoryId', 'context', 'fold', 'text',
                                                     'variant', 'verified'], case['id'])
                    self.assertIn(entry['fold'], self.f.FOLD_STATES, case['id'])
                if case.get('foldProbe'):
                    self.assertIn(case['foldProbe']['disable'], self.f.FOLD_KINDS, case['id'])


if __name__ == '__main__':
    unittest.main()

"""Unit tests for the hand-written word rules (`sensitive-manual-v1`, T06.6).

The acceptance's sweep measures what the task asks for - selecting words the
engine never named, the three scopes, the counts across materials, the overlaps
that must be refused, and the draft a revocation leaves behind - and these pin the
smaller pieces it would be tedious to reach from there: the paragraph pass, the
two coordinate systems a hit is stated in, the token a selection is offered, and
the trail's structure.

Three design facts shape every expectation below.

*A paragraph is the text read in one pass.*  It is the text split on newlines,
empty ones included, so the join puts it back exactly.  A cross-paragraph
selection is not a special case: it is a hit with more than one segment, and the
segments rejoin through the newline between them.  A selection may not begin or
end on a newline, because a boundary that is not on a character has no paragraph.

*The rules are appended and a revoke withdraws only one of them.*  The draft is
recomputed from the original text and the rules still in force, so revoking an
earlier rule cannot resurrect what a later one has since covered - nothing was
ever un-covered.  That is why two rules may not cover the same words, and why the
tests below check the *draft*, not the rule list.

*The case in `tests/product/fixtures/manual-materials.json` is the corpus.*  It
carries the empty paragraph, the phrase that occurs inside itself, the value the
engine already found, and the page map by construction; the file's own generator
asserts those, and this file asserts the rest rather than trusting them.
"""
import json
import sys
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core import sensitive  # noqa: E402
from desensitizer_core.sensitive import manual, review  # noqa: E402

FIXTURES = REPO / 'tests' / 'product' / 'fixtures'
CORPUS = json.loads((FIXTURES / 'manual-materials.json').read_text(encoding='utf-8'))
POLICY = {'policyVersion': sensitive.POLICY_VERSION, 'enabled': list(sensitive.IMPLEMENTED_IDS)}
SALT = 't066-manual-salt-0123456789'
ACTOR = 'lawyer-a'
AT = '2026-09-12T10:00:00Z'
AT2 = '2026-09-12T10:05:00Z'
PHONE = '13800138000'
IDENT = '110101198503050039'


# ---------------------------------------------------------------------------
# The corpus, and the listing the engine derives from it
# ---------------------------------------------------------------------------
def materials_of(case_id):
    return [case for case in CORPUS['cases'] if case['caseId'] == case_id][0]['materials']


def text_of(case_id, document_id):
    return next(material['text'] for material in materials_of(case_id)
                if material['documentId'] == document_id)


def listing_of(materials):
    documents = [{'documentId': material['documentId'], 'text': material['text']}
                 for material in materials]
    return review.findings_list(sensitive.resolve(documents, POLICY))


def rows_of(materials):
    return listing_of(materials)['rows']


def journal0():
    return manual.new_journal(review.REVIEW_VERSION, SALT)


def request(document_id, start, end, category_id='phone', scope=manual.SCOPE_THIS, token=None):
    return {'documentId': document_id, 'start': start, 'end': end,
            'categoryId': category_id, 'scope': scope, 'token': token}


def plan_of(materials, req, journal=None):
    return manual.plan_manual(materials, listing_of(materials), journal or journal0(), req, SALT)


def refusal(call):
    """The code a call refuses with, or `None` when it accepts."""
    try:
        call()
    except manual.ManualError as error:
        return error.code
    return None


def spans_of(text):
    return manual.paragraphs_of(text)


def hit_at(text, needle, occurrence=0):
    """The `[start, end)` of the n-th occurrence of `needle` - located here, not in the engine."""
    at, index = -1, -1
    while index < occurrence:
        at = text.find(needle, at + 1)
        if at == -1:
            raise AssertionError('%r does not occur %d times in the fixture' % (needle, occurrence + 1))
        index += 1
    return at, at + len(needle)


M1 = materials_of('m1')
M1_ROWS = rows_of(M1)
M1_LISTING = listing_of(M1)
PHONE_ROWS = [row for row in M1_ROWS if row['text'] == PHONE]
PHONE_TOKEN = next((row['suggestedToken'] for row in PHONE_ROWS if row['suggestedToken']), None)
TOKEN_OF_NAME = next((row['suggestedToken'] for row in M1_ROWS
                      if row['text'] == '张三' and row['suggestedToken']), None)


# ---------------------------------------------------------------------------
# The paragraphs, and where a selection sits in them
# ---------------------------------------------------------------------------
class CaseSupplement(unittest.TestCase):
    def setUp(self):
        self.materials = [{'documentId': 'b', 'text': '🙂卢愿光。卢\n愿光。'},
                          {'documentId': 'a', 'text': '卢愿\r\n光。卢\n\n愿光。原告：张三。'}]
        self.listing = listing_of(self.materials)
        self.req = request('b', 1, 4, 'name', 'every-unmarked')

    def test_cross_material_line_wraps_keep_exact_real_offsets_and_replay(self):
        added = manual.add_rule(journal0(), self.materials, self.listing, self.req, ACTOR, AT, SALT)
        plan = added['plan']
        self.assertEqual(3, plan['hitCount'])
        self.assertEqual(2, plan['affectedMaterialCount'])
        draft = manual.compose(self.materials, self.listing, manual.decode(manual.encode(added['journal'])), SALT)
        self.assertEqual({'卢愿光', '卢\n愿光', '卢愿\r\n光'}, {hit['text'] for hit in draft['hits']})
        self.assertIn('卢\n\n愿光', draft['documents'][1]['text'])
        self.assertEqual(1, plan_of(self.materials, {**self.req, 'scope': manual.SCOPE_ALL})['hitCount'])

    def test_exact_detected_occurrences_stay_in_the_review_queue(self):
        materials = [{'documentId': 'm', 'text': '原告：梁汉。代办—梁汉。'}]
        listing = listing_of(materials)
        self.assertEqual(1, len(listing['rows']))
        req = request('m', *hit_at(materials[0]['text'], '梁汉', 1), 'name', 'every-unmarked')
        plan = manual.plan_manual(materials, listing, journal0(), req, SALT)
        self.assertEqual([req['start']], [hit['start'] for hit in plan['materials'][0]['hits']])
        self.assertEqual([], plan['subsumed'])
        self.assertEqual(listing['rows'][0]['suggestedToken'], plan['token']['effective'])

    def test_keep_restore_revoke_are_distinct_and_reserved_ranges_survive_restart(self):
        journal = manual.add_rule(journal0(), self.materials, self.listing, self.req, ACTOR, AT, SALT)['journal']
        rule_id = journal['records'][0]['ruleId']
        kept = manual.revoke_rule(journal, self.materials, self.listing, rule_id, ACTOR, AT2, SALT, 'keep')
        draft = manual.compose(self.materials, self.listing, manual.decode(manual.encode(kept)), SALT)
        self.assertEqual(3, len(draft['keptHits']))
        self.assertFalse(draft['hits'])
        self.assertEqual([d['text'] for d in self.materials], [d['text'] for d in draft['documents']])
        self.assertEqual('SENSITIVE_MANUAL_RULE_OVERLAP', refusal(lambda: manual.plan_manual(
            self.materials, self.listing, kept, self.req, SALT)))
        restored = manual.revoke_rule(kept, self.materials, self.listing, rule_id, ACTOR, AT2, SALT, 'restore')
        self.assertEqual(3, len(manual.compose(self.materials, self.listing, restored, SALT)['hits']))
        for source in (kept, restored):
            revoked = manual.revoke_rule(source, self.materials, self.listing, rule_id, ACTOR, AT2, SALT)
            self.assertFalse(manual.compose(self.materials, self.listing, revoked, SALT).get('keptHits'))
            self.assertTrue(manual.plan_manual(self.materials, self.listing, revoked, self.req, SALT))

    def test_review_edits_reserve_their_tokens_before_a_supplement(self):
        listing = listing_of(self.materials)
        self.assertTrue(listing['rows'])
        listing['rows'][0]['reviewToken'] = '【人名2】'
        plan = manual.plan_manual(self.materials, listing, journal0(), self.req, SALT)
        self.assertNotIn(plan['token']['effective'], {listing['rows'][0]['suggestedToken'], '【人名2】'})
        self.assertEqual('SENSITIVE_MANUAL_TOKEN_TAKEN', refusal(lambda: manual.plan_manual(
            self.materials, listing, journal0(), {**self.req, 'token': '【人名2】'}, SALT)))

    def test_legacy_exact_hit_set_replays_in_canonical_or_original_material_order(self):
        materials = [{'documentId': 'b', 'text': '复核—梁汉。'}, {'documentId': 'a', 'text': '复核—梁汉。'}]
        listing = listing_of(materials)
        req = request('b', 3, 5, 'name', manual.SCOPE_ALL)
        journal = manual.add_rule(journal0(), materials, listing, req, ACTOR, AT, SALT)['journal']
        before = manual.compose(materials, listing, journal, SALT)
        record = journal['records'][0]
        reverse = list(reversed(before['hits']))
        record['hitDigest'] = manual._hit_digest(reverse)
        record['digest'] = manual._record_digest(record)
        self.assertEqual(before, manual.compose(materials, listing, journal, SALT))
        record['hitDigest'] = manual._hit_digest(reverse[:1])
        record['digest'] = manual._record_digest(record)
        self.assertEqual('SENSITIVE_MANUAL_RULE_STALE', refusal(lambda: manual.compose(materials, listing, journal, SALT)))

    def test_supplement_keeps_prior_local_decisions_and_binds_only_the_new_hits(self):
        local = {**self.req, 'scope': manual.SCOPE_THIS, 'token': '【人名99】'}
        added = manual.add_rule(journal0(), self.materials, self.listing, local, ACTOR, AT, SALT)['journal']
        first_id = added['records'][0]['ruleId']
        later = {**self.req, 'start': 5, 'end': 9}
        for keep_first in (False, True):
            journal = manual.revoke_rule(added, self.materials, self.listing, first_id, ACTOR, AT, SALT,
                                         'keep') if keep_first else added
            second = manual.add_rule(journal, self.materials, self.listing, later, ACTOR, AT, SALT)
            self.assertEqual(2, second['plan']['hitCount'])
            self.assertEqual('【人名99】', second['plan']['token']['effective'])
            withdrawn = manual.revoke_rule(second['journal'], self.materials, self.listing, first_id, ACTOR, AT, SALT)
            draft = manual.compose(self.materials, self.listing, withdrawn, SALT)
            self.assertEqual(2, len(draft['hits']))
            self.assertIn('🙂卢愿光。', draft['documents'][0]['text'])


class Paragraphs(unittest.TestCase):
    def test_the_paragraphs_split_on_newlines_and_the_join_restores_the_text(self):
        for text in (text_of('m1', 'm1'), 'a\n', '\n', 'a\nb\n', text_of('crossing', 'c1')):
            spans = spans_of(text)
            pieces = [text[start:start + length] for start, length in spans]
            self.assertEqual('\n'.join(pieces), text)
            # The spans tile the text: each paragraph begins where the one before it
            # ended plus the newline between them, so nothing is skipped and nothing
            # is read twice.
            for (start, length), (following, _next) in zip(spans, spans[1:]):
                self.assertEqual(following, start + length + 1)

    def test_an_empty_paragraph_is_a_paragraph(self):
        spans = spans_of('a\n\nb')
        self.assertEqual([(0, 1), (2, 0), (3, 1)], spans)

    def test_a_selection_across_a_paragraph_has_one_segment_per_paragraph_it_touches(self):
        text = text_of('crossing', 'c1')
        spans = spans_of(text)
        # From inside the first paragraph to inside the second: the newline between
        # them is not a paragraph, it is what the two segments rejoin through.
        start, end = spans[0][0] + 2, spans[1][0] + 2
        plan = plan_of(materials_of('crossing'), request('c1', start, end, 'name'))
        hit = plan['materials'][0]['hits'][0]
        self.assertEqual(2, len(hit['segments']))
        self.assertEqual([0, 1], [segment['paragraphIndex'] for segment in hit['segments']])
        self.assertEqual(text[start:end], hit['text'])
        self.assertIn('\n', hit['text'])
        self.assertEqual(start, hit['segments'][0]['start'])
        self.assertEqual(end, hit['segments'][1]['end'])
        self.assertEqual(2, plan['selection']['paragraphCount'])

    def test_a_selection_that_crosses_a_blank_line_has_no_segment_for_the_blank_one(self):
        text = text_of('m1', 'm1')
        spans = spans_of(text)
        self.assertEqual(4, len(spans))
        self.assertEqual(0, spans[2][1])
        start = spans[0][0] + spans[0][1] - 1        # the last character of paragraph 0
        end = spans[3][0] + 4                        # four characters into paragraph 3
        plan = plan_of(M1, request('m1', start, end, 'name'))
        hit = plan['materials'][0]['hits'][0]
        # The blank paragraph sits between the second and the third segment and
        # contributes nothing: an empty paragraph has no characters to be part of a
        # selection, so it is not a third segment with a length of zero.
        self.assertEqual([0, 1, 3], [segment['paragraphIndex'] for segment in hit['segments']])
        self.assertIn('\n\n', hit['text'])

    def test_a_hit_says_which_paragraphs_it_begins_and_ends_in(self):
        text = text_of('crossing', 'c1')
        spans = spans_of(text)
        start, end = spans[1][0] + 3, spans[2][0] + 2
        hit = plan_of(materials_of('crossing'),
                      request('c1', start, end, 'name'))['materials'][0]['hits'][0]
        self.assertEqual(1, hit['firstParagraph'])
        self.assertEqual(2, hit['lastParagraph'])
        self.assertEqual(hit['firstParagraph'], hit['segments'][0]['paragraphIndex'])
        self.assertEqual(hit['lastParagraph'], hit['segments'][-1]['paragraphIndex'])

    def test_a_selection_may_not_begin_or_end_on_a_newline(self):
        text = text_of('m1', 'm1')
        spans = spans_of(text)
        newline = spans[1][0] - 1
        self.assertEqual('\n', text[newline])
        self.assertEqual('SENSITIVE_MANUAL_SELECTION_INVALID',
                         refusal(lambda: plan_of(M1, request('m1', newline, newline + 4))))
        self.assertEqual('SENSITIVE_MANUAL_SELECTION_INVALID',
                         refusal(lambda: plan_of(M1, request('m1', newline - 3, newline + 1))))

    def test_a_selection_is_bounded_and_inside_its_material(self):
        text = text_of('m1', 'm1')
        self.assertEqual('SENSITIVE_MANUAL_SELECTION_INVALID',
                         refusal(lambda: plan_of(M1, request('m1', 0, len(text) + 1))))
        self.assertEqual('SENSITIVE_MANUAL_SELECTION_INVALID',
                         refusal(lambda: plan_of(M1, request('m1', 5, 5))))
        self.assertEqual('SENSITIVE_MANUAL_SELECTION_INVALID',
                         refusal(lambda: plan_of(M1, request('m1', -1, 3))))
        too_long = manual.MAX_SELECTION_LENGTH + 1
        long_material = [{'documentId': 'z', 'text': 'x' * (too_long + 10)}]
        self.assertEqual('SENSITIVE_MANUAL_SELECTION_INVALID',
                         refusal(lambda: plan_of(long_material, request('z', 0, too_long, 'name'))))

    def test_the_selection_is_read_from_the_material_rather_than_believed(self):
        text = text_of('m1', 'm1')
        plan = plan_of(M1, request('m1', 0, 4, 'name'))
        self.assertEqual(text[0:4], plan['selection']['text'])
        self.assertEqual(4, plan['selection']['length'])
        self.assertEqual('SENSITIVE_MANUAL_DOCUMENT_UNKNOWN',
                         refusal(lambda: plan_of(M1, request('nope', 0, 4, 'name'))))


# ---------------------------------------------------------------------------
# The journal: appended records, a chain, and a canonical spelling
# ---------------------------------------------------------------------------
class Journal(unittest.TestCase):
    def test_a_new_journal_is_empty_and_names_the_versions_it_was_made_under(self):
        journal = journal0()
        self.assertEqual([], journal['records'])
        self.assertEqual(review.REVIEW_VERSION, journal['reviewVersion'])
        self.assertEqual(manual.MANUAL_VERSION, journal['manualVersion'])
        self.assertEqual(manual.salt_fingerprint(SALT), journal['saltFingerprint'])
        self.assertNotIn(SALT, json.dumps(journal))

    def test_adding_a_rule_appends_one_record_and_leaves_the_journal_it_was_given_alone(self):
        before = journal0()
        outcome = manual.add_rule(before, M1, M1_LISTING,
                                  request('m1', *hit_at(text_of('m1', 'm1'), PHONE),
                                          scope=manual.SCOPE_ALL), ACTOR, AT, SALT)
        after = outcome['journal']
        self.assertEqual([], before['records'])
        self.assertEqual(1, len(after['records']))
        self.assertEqual('rule-000001', after['records'][0]['ruleId'])
        self.assertIsNone(after['records'][0]['previousDigest'])
        self.assertEqual(ACTOR, after['records'][0]['actor'])
        self.assertEqual(AT, after['records'][0]['at'])
        self.assertIsNone(after['records'][0]['revokes'])

    def test_the_second_record_links_to_the_first(self):
        first = manual.add_rule(journal0(), M1, M1_LISTING,
                                request('m1', *hit_at(text_of('m1', 'm1'), PHONE),
                                        scope=manual.SCOPE_ALL), ACTOR, AT, SALT)['journal']
        second = manual.add_rule(first, M1, M1_LISTING, request('m1', 0, 4, 'name'),
                                 ACTOR, AT2, SALT)['journal']
        self.assertEqual(first['records'][0]['digest'], second['records'][1]['previousDigest'])
        self.assertEqual([1, 2], [record['seq'] for record in second['records']])
        self.assertNotEqual(second['records'][0]['digest'], second['records'][1]['digest'])

    def test_encode_is_canonical_and_the_round_trip_is_a_fixpoint(self):
        journal = manual.add_rule(journal0(), M1, M1_LISTING,
                                  request('m1', *hit_at(text_of('m1', 'm1'), PHONE),
                                          scope=manual.SCOPE_ALL), ACTOR, AT, SALT)['journal']
        raw = manual.encode(journal)
        self.assertEqual(raw, manual.encode(manual.decode(raw)))
        self.assertEqual(manual.encode(manual.decode(manual.encode(manual.decode(raw)))), raw)
        self.assertTrue(raw.endswith(b'\n'))

    def test_the_trail_holds_no_selected_words(self):
        journal = manual.add_rule(journal0(), M1, M1_LISTING,
                                  request('m1', *hit_at(text_of('m1', 'm1'), PHONE),
                                          scope=manual.SCOPE_ALL), ACTOR, AT, SALT)['journal']
        journal = manual.add_rule(journal, M1, M1_LISTING, request('m1', 0, 4, 'name'),
                                  ACTOR, AT2, SALT)['journal']
        spelled = manual.encode(journal).decode('utf-8')
        self.assertNotIn(PHONE, spelled)
        self.assertNotIn('李四', spelled)
        # The token *is* carried: it is the published replacement, not the secret.
        self.assertIn('【电话1】', spelled)
        self.assertIn('valueDigest', spelled)

    def test_a_record_covers_every_other_field_of_itself(self):
        journal = manual.add_rule(journal0(), M1, M1_LISTING,
                                  request('m1', *hit_at(text_of('m1', 'm1'), PHONE),
                                          scope=manual.SCOPE_ALL), ACTOR, AT, SALT)['journal']
        for key, value in (('token', '【电话9】'), ('actor', 'someone-else'),
                           ('at', '2026-09-12T11:00:00Z'), ('hitCount', 1)):
            tampered = json.loads(json.dumps(journal))
            tampered['records'][0][key] = value
            self.assertEqual('SENSITIVE_MANUAL_JOURNAL_TAMPERED',
                             refusal(lambda: manual.encode(tampered)),
                             '%s is covered by the record digest' % key)

    def test_a_trail_with_a_gap_in_it_is_refused(self):
        first = manual.add_rule(journal0(), M1, M1_LISTING,
                                request('m1', *hit_at(text_of('m1', 'm1'), PHONE),
                                        scope=manual.SCOPE_ALL), ACTOR, AT, SALT)['journal']
        two = manual.add_rule(first, M1, M1_LISTING, request('m1', 0, 4, 'name'),
                              ACTOR, AT2, SALT)['journal']
        leftover = json.loads(json.dumps(two))
        leftover['records'] = leftover['records'][1:]
        raw = (json.dumps(leftover, sort_keys=True, separators=(',', ':'), ensure_ascii=False)
               + '\n').encode('utf-8')
        self.assertEqual('SENSITIVE_MANUAL_JOURNAL_TAMPERED', refusal(lambda: manual.decode(raw)))
        self.assertEqual('SENSITIVE_MANUAL_JOURNAL_TAMPERED', refusal(lambda: manual.decode(b'{}')))

    def test_a_revoke_is_a_new_record_naming_the_rule_it_withdraws(self):
        first = manual.add_rule(journal0(), M1, M1_LISTING,
                                request('m1', *hit_at(text_of('m1', 'm1'), PHONE),
                                        scope=manual.SCOPE_ALL), ACTOR, AT, SALT)['journal']
        after = manual.revoke_rule(first, M1, M1_LISTING, 'rule-000001', ACTOR, AT2, SALT)
        self.assertEqual(2, len(after['records']))
        self.assertEqual('revoke', after['records'][1]['kind'])
        self.assertEqual('rule-000001', after['records'][1]['ruleId'])
        self.assertEqual(1, after['records'][1]['revokes'])
        # The withdrawn rule is still there: the trail grew, it was not rewritten.
        self.assertEqual(after['records'][0], first['records'][0])
        self.assertEqual('SENSITIVE_MANUAL_REVOKE_STALE',
                         refusal(lambda: manual.revoke_rule(after, M1, M1_LISTING,
                                                            'rule-000001', ACTOR, AT2, SALT)))
        self.assertEqual('SENSITIVE_MANUAL_RULE_UNKNOWN',
                         refusal(lambda: manual.revoke_rule(after, M1, M1_LISTING,
                                                            'rule-000009', ACTOR, AT2, SALT)))

    def test_the_journal_is_sealed_with_the_case_it_was_opened_for(self):
        journal = journal0()
        self.assertEqual('SENSITIVE_MANUAL_INPUT_INVALID',
                         refusal(lambda: manual.replay(journal, M1, M1_LISTING, SALT + '-other')))

    def test_a_rule_whose_words_have_moved_is_stale(self):
        journal = manual.add_rule(journal0(), M1, M1_LISTING, request('m1', 0, 4, 'name'),
                                  ACTOR, AT, SALT)['journal']
        moved = json.loads(json.dumps(M1))
        moved[0]['text'] = '原告王五' + moved[0]['text'][4:]
        self.assertNotEqual(moved[0]['text'], M1[0]['text'])
        self.assertEqual('SENSITIVE_MANUAL_RULE_STALE',
                         refusal(lambda: manual.replay(journal, moved, listing_of(moved), SALT)))

    def test_a_rule_that_names_a_material_this_case_does_not_have_is_unknown(self):
        journal = manual.add_rule(journal0(), M1, M1_LISTING,
                                  request('m2', *hit_at(text_of('m1', 'm2'), PHONE)), ACTOR, AT, SALT)
        smaller = [material for material in M1 if material['documentId'] == 'm1']
        self.assertEqual('SENSITIVE_MANUAL_RULE_UNKNOWN',
                         refusal(lambda: manual.replay(journal['journal'], smaller,
                                                       listing_of(smaller), SALT)))


# ---------------------------------------------------------------------------
# The three scopes
# ---------------------------------------------------------------------------
class Scopes(unittest.TestCase):
    def test_this_occurrence_is_the_selection_itself(self):
        text = text_of('m1', 'm1')
        start, end = hit_at(text, PHONE, 1)
        plan = plan_of(M1, request('m1', start, end, scope=manual.SCOPE_THIS))
        self.assertEqual(1, plan['hitCount'])
        self.assertEqual([{'documentId': 'm1', 'start': start, 'end': end}],
                         [{'documentId': hit['documentId'], 'start': hit['start'], 'end': hit['end']}
                          for hit in plan['materials'][0]['hits']])
        self.assertEqual('仅本处', plan['scopeLabel'])
        self.assertFalse(plan['stats']['crossMaterial'])

    def test_here_and_after_reaches_forward_only(self):
        text = text_of('m1', 'm1')
        offsets = [at for at, _end in (hit_at(text, PHONE, index) for index in range(3))]
        self.assertEqual(3, len(offsets))
        plan = plan_of(M1, request('m1', offsets[1], offsets[1] + len(PHONE),
                                   scope=manual.SCOPE_AFTER))
        self.assertEqual(2, plan['hitCount'])
        self.assertEqual(sorted(offsets[1:]), sorted(hit['start'] for hit in plan['materials'][0]['hits']))
        self.assertNotIn(offsets[0], [hit['start'] for hit in plan['materials'][0]['hits']])
        self.assertEqual('当前位置及后文', plan['scopeLabel'])
        # It is a statement about an anchor in one material, so it never leaves it.
        self.assertEqual(['m1'], [material['documentId'] for material in plan['materials']])

    def test_every_material_enumerates_each_material_and_counts_them(self):
        text = text_of('m1', 'm1')
        start, end = hit_at(text, PHONE)
        plan = plan_of(M1, request('m1', start, end, scope=manual.SCOPE_ALL))
        self.assertEqual('全部材料', plan['scopeLabel'])
        self.assertEqual(['m1', 'm2', 'm3'], [entry['documentId'] for entry in plan['byMaterial']])
        self.assertEqual([3, 1, 1], [entry['hitCount'] for entry in plan['byMaterial']])
        self.assertEqual(5, plan['hitCount'])
        self.assertEqual(3, plan['affectedMaterialCount'])
        self.assertTrue(plan['stats']['crossMaterial'])
        # The counts are the enumeration's own lengths rather than a tally beside
        # it: the sum of the per-material counts is the total, and the total is the
        # list of hits.
        self.assertEqual(plan['hitCount'],
                         sum(entry['hitCount'] for entry in plan['byMaterial']))
        self.assertEqual(plan['hitCount'],
                         sum(len(material['hits']) for material in plan['materials']))
        self.assertEqual(plan['hitCount'], plan['stats']['crossMaterialHitCount'])
        self.assertEqual(sum(len(PHONE) for _ in range(5)), plan['stats']['redactedCharacterCount'])
        self.assertEqual([3 * len(PHONE), len(PHONE), len(PHONE)],
                         [entry['redactedCharacterCount'] for entry in plan['byMaterial']])

    def test_a_hit_says_which_page_it_landed_on(self):
        text = text_of('m1', 'm1')
        plan = plan_of(M1, request('m1', *hit_at(text, PHONE), scope=manual.SCOPE_ALL))
        by_document = {material['documentId']: material for material in plan['materials']}
        pages = {hit['start']: hit['pages'] for hit in by_document['m1']['hits']}
        self.assertEqual([1], pages[hit_at(text, PHONE, 0)[0]])
        self.assertEqual([1], pages[hit_at(text, PHONE, 1)[0]])
        self.assertEqual([2], pages[hit_at(text, PHONE, 2)[0]])
        # A material that declares no pages has no page map to read a hit off, so
        # its hits are on no page rather than on page one by default.
        self.assertIsNone(by_document['m2']['pages'])
        self.assertEqual([], by_document['m2']['hits'][0]['pages'])
        self.assertEqual([], by_document['m3']['hits'][0]['pages'])

    def test_the_selection_reports_the_pages_it_itself_touches(self):
        text = text_of('m1', 'm1')
        start, end = hit_at(text, PHONE, 2)
        plan = plan_of(M1, request('m1', start, end))
        self.assertEqual([2], plan['selection']['pages'])
        # The break is derived from the paragraphs rather than typed in, so the
        # expectation moves with the fixture instead of with a guess.
        spans = spans_of(text)
        self.assertEqual(4, len(spans))
        self.assertEqual(0, spans[2][1])
        page_end = spans[1][0] + spans[1][1] + 1
        self.assertEqual([{'page': 1, 'start': 0, 'end': page_end},
                          {'page': 2, 'start': page_end, 'end': len(text)}],
                         [{'page': page['page'], 'start': page['start'], 'end': page['end']}
                          for page in plan['materials'][0]['pages']])

    def test_a_phrase_that_occurs_inside_itself_is_refused_rather_than_ordered(self):
        materials = materials_of('overlap')
        text = materials[0]['text']
        start, end = hit_at(text, 'aa')
        self.assertEqual('SENSITIVE_MANUAL_SCOPE_INVALID',
                         refusal(lambda: plan_of(materials, request('o1', start, end, 'name',
                                                                    scope='everywhere'))))
        self.assertEqual('SENSITIVE_MANUAL_HITS_OVERLAP',
                         refusal(lambda: plan_of(materials, request('o1', start, end, 'name',
                                                                    scope=manual.SCOPE_ALL))))
        # The control: the same selection asked for once is a rule with one reading.
        plan = plan_of(materials, request('o1', start, end, 'name', scope=manual.SCOPE_THIS))
        self.assertEqual(1, plan['hitCount'])

    def test_a_category_with_no_rule_is_refused_rather_than_given_a_token(self):
        self.assertEqual('SENSITIVE_MANUAL_CATEGORY_INVALID',
                         refusal(lambda: plan_of(M1, request('m1', 0, 4, 'not-a-category'))))


# ---------------------------------------------------------------------------
# The token a selection is offered
# ---------------------------------------------------------------------------
class Tokens(unittest.TestCase):
    def test_words_that_already_carry_a_token_are_offered_that_token(self):
        self.assertTrue(PHONE_ROWS and all(row['suggestedToken'] for row in PHONE_ROWS),
                        'the corpus has to contain a phone number the engine already named')
        self.assertEqual(1, len({row['suggestedToken'] for row in PHONE_ROWS}))
        text = text_of('m1', 'm1')
        plan = plan_of(M1, request('m1', *hit_at(text, PHONE), scope=manual.SCOPE_ALL))
        self.assertEqual(PHONE_ROWS[0]['suggestedToken'], plan['token']['suggested'])
        self.assertEqual('existing', plan['token']['suggestedFrom'])
        self.assertEqual(plan['token']['suggested'], plan['token']['effective'])

    def test_words_the_engine_never_named_are_minted_from_the_categorys_own_label(self):
        taken = {row['suggestedToken'] for row in M1_ROWS if row['suggestedToken']}
        self.assertTrue(taken, 'the corpus has to contain at least one named value')
        plan = plan_of(M1, request('m1', 0, 4, 'name'))
        self.assertEqual('minted', plan['token']['suggestedFrom'])
        self.assertRegex(plan['token']['suggested'], r'^【姓名\d+】$')
        self.assertNotIn(plan['token']['suggested'], taken)
        # The lowest ordinal nobody has taken, computed here from the listing.
        ordinal = 1
        while '【姓名%d】' % ordinal in taken:
            ordinal += 1
        self.assertEqual('【姓名%d】' % ordinal, plan['token']['suggested'])

    def test_a_token_already_standing_for_something_else_is_refused(self):
        self.assertIsNotNone(TOKEN_OF_NAME)
        text = text_of('m1', 'm1')
        start, end = hit_at(text, PHONE)
        self.assertEqual('SENSITIVE_MANUAL_TOKEN_TAKEN',
                         refusal(lambda: plan_of(M1, request('m1', start, end, 'name',
                                                             token=TOKEN_OF_NAME))))
        self.assertEqual('SENSITIVE_MANUAL_TOKEN_INVALID',
                         refusal(lambda: plan_of(M1, request('m1', start, end, 'phone',
                                                             token='not-a-token'))))

    def test_the_same_words_under_the_same_token_are_the_consistency_case(self):
        text = text_of('m1', 'm1')
        plan = plan_of(M1, request('m1', *hit_at(text, PHONE), token=PHONE_ROWS[0]['suggestedToken']))
        self.assertEqual(PHONE_ROWS[0]['suggestedToken'], plan['token']['effective'])
        self.assertEqual('lawyer', plan['token']['source'])

    def test_the_category_is_part_of_a_values_identity(self):
        # The same characters read as two kinds of thing are two values, so one
        # token cannot name both - the digest the rule records includes the category.
        self.assertIsNotNone(TOKEN_OF_NAME)
        self.assertNotEqual(manual.value_digest(SALT, 'name', '张三'),
                            manual.value_digest(SALT, 'address', '张三'))
        first = manual.add_rule(journal0(), M1, M1_LISTING,
                                request('m2', *hit_at(text_of('m1', 'm2'), '张三'),
                                        category_id='name', token=TOKEN_OF_NAME),
                                ACTOR, AT, SALT)['journal']
        self.assertEqual('SENSITIVE_MANUAL_TOKEN_TAKEN',
                         refusal(lambda: manual.add_rule(
                             first, M1, M1_LISTING,
                             request('m3', *hit_at(text_of('m1', 'm3'), '张三'),
                                     category_id='address', token=TOKEN_OF_NAME),
                             ACTOR, AT2, SALT)))


# ---------------------------------------------------------------------------
# Overlapping what the engine already found, and overlapping each other
# ---------------------------------------------------------------------------
class Overlaps(unittest.TestCase):
    def rows_of_category(self, category_id):
        found = [row for row in M1_ROWS if row['categoryId'] == category_id]
        self.assertTrue(found, 'the corpus has to contain a %s' % category_id)
        return found

    def test_covering_part_of_a_value_the_engine_found_is_refused(self):
        row = self.rows_of_category('id_card')[0]
        self.assertEqual(IDENT, row['text'])
        half = (row['start'] + row['end']) // 2
        self.assertEqual('SENSITIVE_MANUAL_ENTITY_PARTIAL',
                         refusal(lambda: plan_of(M1, request('m1', row['start'], half, 'id_card'))))
        self.assertEqual('SENSITIVE_MANUAL_ENTITY_PARTIAL',
                         refusal(lambda: plan_of(M1, request('m1', half, row['end'], 'id_card'))))

    def test_covering_the_whole_of_it_is_allowed_and_reported_as_subsumed(self):
        row = self.rows_of_category('id_card')[0]
        plan = plan_of(M1, request('m1', row['start'], row['end'], 'id_card'))
        self.assertEqual([row['rowId']], [entry['rowId'] for entry in plan['subsumed']])
        self.assertEqual(row['start'], plan['subsumed'][0]['start'])
        self.assertEqual(row['end'], plan['subsumed'][0]['end'])
        self.assertEqual(1, plan['stats']['subsumedRowCount'])

    def test_a_subsumed_value_is_not_counted_twice(self):
        text = text_of('m1', 'm1')
        plan = plan_of(M1, request('m1', *hit_at(text, PHONE), scope=manual.SCOPE_ALL))
        contained = {row['rowId'] for row in M1_ROWS
                     if any(hit['documentId'] == row['documentId']
                            and hit['start'] <= row['start'] and row['end'] <= hit['end']
                            for material in plan['materials'] for hit in material['hits'])}
        self.assertEqual(5, len(contained))
        self.assertEqual(contained, {entry['rowId'] for entry in plan['subsumed']})
        self.assertEqual(len(plan['subsumed']),
                         len({entry['rowId'] for entry in plan['subsumed']}))

    def test_two_rules_may_not_cover_the_same_words(self):
        text = text_of('m1', 'm1')
        first = manual.add_rule(journal0(), M1, M1_LISTING,
                                request('m1', *hit_at(text, PHONE), scope=manual.SCOPE_ALL),
                                ACTOR, AT, SALT)
        # A selection that contains one of the first rule's hits is an overlap, not a
        # second redaction of the same words: the draft would otherwise depend on
        # which rule a reader spliced first.
        second = hit_at(text, '备用电话 ' + PHONE)
        self.assertEqual(hit_at(text, PHONE, 1)[1], second[1])
        self.assertEqual('SENSITIVE_MANUAL_RULE_OVERLAP',
                         refusal(lambda: manual.add_rule(first['journal'], M1, M1_LISTING,
                                                         request('m1', second[0], second[1]),
                                                         ACTOR, AT2, SALT)))
        # And withdrawing the first releases them: the draft is a function of the
        # rules still in force, so the overlap did not leave a permanent scar.
        freed = manual.revoke_rule(first['journal'], M1, M1_LISTING, 'rule-000001', ACTOR, AT2, SALT)
        plan = manual.plan_manual(M1, M1_LISTING, freed,
                                  request('m1', second[0], second[1]), SALT)
        self.assertEqual(1, plan['hitCount'])

    def test_a_rule_may_not_cover_words_another_rule_already_reaches_elsewhere(self):
        text = text_of('m1', 'm1')
        first = manual.add_rule(journal0(), M1, M1_LISTING,
                                request('m1', *hit_at(text, PHONE), scope=manual.SCOPE_ALL),
                                ACTOR, AT, SALT)
        self.assertEqual(5, first['plan']['hitCount'])
        # The same words, in a material the first rule reached: the words are
        # already covered, so a second rule for them would be a rule with no effect.
        self.assertEqual('SENSITIVE_MANUAL_RULE_OVERLAP',
                         refusal(lambda: manual.add_rule(
                             first['journal'], M1, M1_LISTING,
                             request('m2', *hit_at(text_of('m1', 'm2'), PHONE)),
                             ACTOR, AT2, SALT)))
        # A different phrase in the same material is fine, which is the control.
        other = manual.add_rule(first['journal'], M1, M1_LISTING,
                                request('m2', *hit_at(text_of('m1', 'm2'), '张三'), 'name'),
                                ACTOR, AT2, SALT)
        self.assertEqual(2, len(other['journal']['records']))


# ---------------------------------------------------------------------------
# The draft: what the rules in force produce, recomputed from the original
# ---------------------------------------------------------------------------
class Draft(unittest.TestCase):
    def two_rules(self):
        text = text_of('m1', 'm1')
        first = manual.add_rule(journal0(), M1, M1_LISTING,
                                request('m1', *hit_at(text, PHONE), scope=manual.SCOPE_ALL),
                                ACTOR, AT, SALT)
        second = manual.add_rule(first['journal'], M1, M1_LISTING,
                                 request('m1', 0, 4, 'name'), ACTOR, AT2, SALT)
        return first, second

    def draft_of(self, journal):
        return manual.compose(M1, M1_LISTING, journal, SALT)

    def test_an_empty_case_composes_to_the_text_it_started_from(self):
        draft = self.draft_of(journal0())
        self.assertEqual([], draft['hits'])
        self.assertEqual([], draft['rules'])
        for material, original in zip(draft['documents'], M1):
            self.assertEqual(original['text'], material['text'])
            self.assertEqual(len(original['text']), material['plainCharacterCount'])
            self.assertEqual(0, material['tokenCharacterCount'])
        self.assertEqual(0, draft['stats']['inForceCount'])
        self.assertEqual(sum(len(material['text']) for material in M1), draft['stats']['sourceLength'])
        self.assertEqual(draft['stats']['sourceLength'], draft['stats']['draftLength'])

    def test_the_draft_replaces_the_hits_and_leaves_the_words_between_them(self):
        _first, second = self.two_rules()
        self.assertIsNotNone(PHONE_TOKEN, 'the corpus has to carry a token for the phone number')
        name_token = second['plan']['token']['effective']
        draft = self.draft_of(second['journal'])
        replaced = {material['documentId']: material['text'] for material in draft['documents']}
        for document_id in ('m1', 'm2', 'm3'):
            self.assertNotIn(PHONE, replaced[document_id])
            self.assertIn(PHONE_TOKEN, replaced[document_id])
        self.assertNotIn('李四', replaced['m1'])
        self.assertIn(name_token, replaced['m1'])
        # Everything that is not a hit is the original word for word - including the
        # resident ID, which no rule covered.
        self.assertIn('，男，身份证号 ' + IDENT, replaced['m1'])
        self.assertIn('，备用电话 ', replaced['m1'])
        self.assertIn('证人张三称：其手机号为 ', replaced['m3'])

    def test_the_pieces_are_the_draft_and_the_plain_ones_are_the_text_minus_the_hits(self):
        _first, second = self.two_rules()
        draft = self.draft_of(second['journal'])
        for material, original in zip(draft['documents'], M1):
            self.assertEqual(material['text'], ''.join(piece['text'] for piece in material['pieces']))
            plain = ''.join(piece['text'] for piece in material['pieces'] if piece['kind'] == 'plain')
            self.assertEqual(len(plain), material['plainCharacterCount'])
            self.assertEqual(len(original['text']) - material['redactedCharacterCount'], len(plain))
            self.assertEqual(material['length'],
                             material['plainCharacterCount'] + material['tokenCharacterCount'])
            self.assertEqual(material['replacedHitCount'],
                             len([piece for piece in material['pieces'] if piece['kind'] == 'token']))

    def test_revoking_one_rule_does_not_restore_what_another_has_since_covered(self):
        _first, second = self.two_rules()
        name_token = second['plan']['token']['effective']
        before = {material['documentId']: material['text']
                  for material in self.draft_of(second['journal'])['documents']}
        self.assertNotIn('李四', before['m1'])
        self.assertNotIn(PHONE, before['m1'])
        withdrawn = manual.revoke_rule(second['journal'], M1, M1_LISTING,
                                       'rule-000001', ACTOR, AT2, SALT)
        after = {material['documentId']: material['text']
                 for material in self.draft_of(withdrawn)['documents']}
        # The phone number is back, because its rule was the one withdrawn ...
        self.assertIn(PHONE, after['m1'])
        self.assertIn(PHONE, after['m2'])
        self.assertNotIn(PHONE_TOKEN, after['m1'])
        # ... and the name the *other* rule covered is still gone: nothing was ever
        # un-covered, so no revocation order could bring it back.
        self.assertNotIn('李四', after['m1'])
        self.assertIn(name_token, after['m1'])
        view = manual.replay(withdrawn, M1, M1_LISTING, SALT)
        self.assertEqual(2, view['stats']['ruleCount'])
        self.assertEqual(1, view['stats']['inForceCount'])
        self.assertEqual(1, view['stats']['revokedCount'])
        # The withdrawal is a record of its own: it comes after both rules, and it
        # says which one it withdrew.
        self.assertEqual(len(second['journal']['records']) + 1, view['rules'][0]['revokedBy'])
        self.assertFalse(view['rules'][0]['inForce'])
        self.assertTrue(view['rules'][1]['inForce'])
        self.assertIsNone(view['rules'][1]['revokedBy'])

    def test_the_other_order_leaves_the_complementary_draft(self):
        _first, second = self.two_rules()
        name_token = second['plan']['token']['effective']
        withdrawn = manual.revoke_rule(second['journal'], M1, M1_LISTING,
                                       'rule-000002', ACTOR, AT2, SALT)
        after = {material['documentId']: material['text']
                 for material in self.draft_of(withdrawn)['documents']}
        self.assertIn('李四', after['m1'])
        self.assertNotIn(name_token, after['m1'])
        self.assertNotIn(PHONE, after['m1'])
        self.assertIn(PHONE_TOKEN, after['m1'])

    def test_the_draft_says_what_it_is_not(self):
        _first, second = self.two_rules()
        draft = self.draft_of(second['journal'])
        expected = len([row for row in M1_ROWS if row['entityId'] is None])
        self.assertEqual(expected, draft['stats']['unplacedRowCount'])
        self.assertEqual(2, draft['stats']['ruleCount'])
        self.assertEqual(2, draft['stats']['replacedRuleCount'])
        self.assertEqual(6, draft['stats']['replacedHitCount'])
        self.assertEqual(6, draft['stats']['tokenCount'])
        self.assertEqual(draft['stats']['inForceCount'], draft['stats']['replacedRuleCount'])
        # The draft's length is what its pieces say: the source minus the characters
        # the hits removed, plus one token per hit - derived from the rules rather
        # than read back off the documents.
        tokens = sum(len(rule['token']) * rule['hitCount']
                     for rule in draft['rules'] if rule['inForce'])
        self.assertEqual(draft['stats']['plainCharacterCount'] + tokens, draft['stats']['draftLength'])
        self.assertEqual(draft['stats']['sourceLength'] - draft['stats']['redactedCharacterCount'] + tokens,
                         draft['stats']['draftLength'])

    def test_the_same_rules_produce_the_same_plan_twice(self):
        text = text_of('m1', 'm1')
        req = request('m1', *hit_at(text, PHONE), scope=manual.SCOPE_ALL)
        first = plan_of(M1, req)
        second = plan_of(M1, req)
        self.assertEqual(first['planDigest'], second['planDigest'])
        self.assertEqual(len(first['planDigest']), 64)
        # The digest covers what was shown, so asking a different question is a
        # different plan even when every other number on it is the same.
        other = plan_of(M1, request('m1', req['start'], req['end']))
        self.assertNotEqual(first['planDigest'], other['planDigest'])
        self.assertEqual(other['hitCount'], 1)

    def test_the_two_guards_are_declared_and_are_not_input_refusals(self):
        guards = set(manual.ManualError.GUARD_CODES)
        self.assertEqual(2, len(guards))
        self.assertTrue(guards <= set(manual.ManualError.CODES))
        self.assertTrue(guards <= set(manual.contract()['guardCodes']))
        text = text_of('m1', 'm1')
        reached = {
            refusal(lambda: plan_of(M1, request('m1', *hit_at(text, PHONE), scope=manual.SCOPE_ALL))),
            refusal(lambda: plan_of(M1, request('m1', 0, 4, 'name'))),
            refusal(lambda: plan_of(M1, request('m1', *hit_at(text, PHONE, 2)))),
            # One legitimate refusal, so this test is not "the corpus happens to be
            # silent"; a scope the layer does not have is an input, not a guard.
            refusal(lambda: plan_of(M1, request('m1', 0, 4, 'name', scope='nonsense'))),
        }
        journal = manual.add_rule(journal0(), M1, M1_LISTING, request('m1', 0, 4, 'name'),
                                  ACTOR, AT, SALT)['journal']
        reached.add(refusal(lambda: manual.compose(M1, M1_LISTING, journal, SALT)))
        self.assertEqual({None, 'SENSITIVE_MANUAL_SCOPE_INVALID'}, reached)
        self.assertFalse(reached & guards,
                         'a well-formed case reached a guard: %s' % (reached & guards))


# ---------------------------------------------------------------------------
# The vocabulary the layer prints
# ---------------------------------------------------------------------------
class Vocabulary(unittest.TestCase):
    def test_the_contract_is_the_modules_own_declaration(self):
        contract = manual.contract()
        self.assertEqual(manual.MANUAL_VERSION, contract['manualVersion'])
        self.assertEqual(list(manual.SCOPES), contract['scopes'])
        self.assertEqual([manual.SCOPE_LABELS[scope] for scope in manual.SCOPES], contract['scopeLabels'])
        self.assertEqual(list(manual.ManualError.CODES), contract['codes'])
        self.assertEqual(list(manual.ManualError.GUARD_CODES), contract['guardCodes'])
        self.assertEqual(manual.MAX_SELECTION_LENGTH, contract['maxSelectionLength'])
        self.assertTrue(contract['requestKeys'])
        self.assertTrue(contract['recordKeys'])

    def test_scope_names_and_journal_operations(self):
        self.assertEqual(('this-occurrence', 'from-here-on', 'every-material', 'every-unmarked'), manual.SCOPES)
        self.assertEqual({'仅本处', '当前位置及后文', '全部材料', '全案未识别处'},
                         set(manual.SCOPE_LABELS.values()))
        self.assertEqual(('add', 'revoke', 'keep', 'restore'), manual.RECORD_KINDS)

    def test_the_kinds_of_material_this_layer_refuses(self):
        self.assertEqual('SENSITIVE_MANUAL_INPUT_INVALID',
                         refusal(lambda: manual.plan_manual([], M1_LISTING, journal0(),
                                                            request('m1', 0, 4, 'name'), SALT)))
        hole = json.loads(json.dumps(M1))
        hole[0]['pages'] = [{'page': 1, 'start': 0, 'end': 10},
                            {'page': 2, 'start': 11, 'end': len(hole[0]['text'])}]
        self.assertEqual('SENSITIVE_MANUAL_INPUT_INVALID',
                         refusal(lambda: manual.plan_manual(hole, M1_LISTING, journal0(),
                                                            request('m1', 0, 4, 'name'), SALT)))
        malformed = [{'documentId': 'z', 'text': '身份证号 ' + IDENT + '\ud800'}]
        self.assertEqual('SENSITIVE_MANUAL_INPUT_INVALID',
                         refusal(lambda: manual.plan_manual(malformed, M1_LISTING, journal0(),
                                                            request('z', 0, 4, 'name'), SALT)))
        renamed = json.loads(json.dumps(M1))
        renamed[1]['documentId'] = 'm1'
        self.assertEqual('SENSITIVE_MANUAL_INPUT_INVALID',
                         refusal(lambda: manual.plan_manual(renamed, M1_LISTING, journal0(),
                                                            request('m1', 0, 4, 'name'), SALT)))


if __name__ == '__main__':
    unittest.main(verbosity=2)

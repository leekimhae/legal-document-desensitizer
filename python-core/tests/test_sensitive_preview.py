"""The side-by-side preview (T06.2), by contract.

Two claims carry the task, and each is asserted on the engine's own output rather
than restated in prose.

**The two panes are one document, and they locate the same occurrence.**  The
preview is a projection of the findings list: one occurrence per row, per file,
in the list's own order.  What it adds is a *second* coordinate - where that
occurrence sits in the draft the engine would publish - and the sharp claim is
that the two are not merely both present but mutually consistent: each Agent span
holds that occurrence's token, and the text between consecutive spans is
byte-identical on both sides.  `ProjectionTests` recomputes the draft from
``resolution.redacted_case`` rather than from this layer's own walk, so "the
Agent side is the engine's redaction" is measured against the engine instead of
against the thing being measured.

**The boundary is a property of the content, not a caption.**  The Agent side has
no field able to hold a raw value, a category or a level, and an unfinished case
has no Agent side at all - the draft it would carry still contains the undecided
occurrence, so a pane labelled "Agent" showing it would be exactly the confusion
this task exists to remove.  `BoundaryTests` asserts both directions of that: the
Agent text must not contain any reported value *and* the source text must still
contain all of them, because a preview that showed nothing anywhere would satisfy
the first half for free.  `RefusalTests` then requires each named refusal to be
reachable from a real input, and `ContractTests` holds the printed vocabulary -
including which pane leaves the machine - to the code.
"""
from pathlib import Path
import json
import sys
import unittest

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core import sensitive  # noqa: E402
from desensitizer_core.sensitive import preview, review  # noqa: E402

POLICY = {'policyVersion': sensitive.POLICY_VERSION, 'enabled': list(sensitive.IMPLEMENTED_IDS)}
ID_ONE = '110101198503050039'
ID_TWO = '110101199003070011'

# A case the engine can finish: two documents, the same person named in both, and
# every occurrence anchored by an identity number.  This is the only shape in
# which the Agent pane has something true to show.
CLEARED = [{'documentId': 'c1', 'text': '被告人张三，身份证号 %s，联系电话 13800138000。' % ID_ONE},
           {'documentId': 'c2', 'text': '被害人张三，身份证号为 %s。' % ID_ONE}]
# A case it cannot finish: the third document names someone no identifier speaks
# for, so the engine abstains, the case is `resolved: false`, and the draft would
# still carry that name.
BLOCKED = [{'documentId': 'b1', 'text': '被告人张三，身份证号 %s。' % ID_ONE},
           {'documentId': 'b2', 'text': '被害人张三，身份证号为 %s。' % ID_TWO},
           {'documentId': 'b3', 'text': '另有证人张三到庭陈述。'}]


def receipt_of(documents):
    return sensitive.resolve(documents, POLICY)


def rows_of(receipt):
    return review.findings_list(receipt)['rows']


def occurrence_ids(document):
    return [occurrence['rowId'] for occurrence in document['source']['occurrences']]


class ProjectionTests(unittest.TestCase):
    """The preview loses no occurrence, and both panes agree about each one."""

    def test_every_row_becomes_one_occurrence_in_its_own_document(self):
        for documents in (CLEARED, BLOCKED):
            receipt = receipt_of(documents)
            listing = review.findings_list(receipt)
            built = preview.build_preview(documents, receipt)
            self.assertEqual(built['stats']['occurrenceCount'], listing['stats']['rowCount'])
            for document in built['documents']:
                expected = [row['rowId'] for row in listing['rows']
                            if row['documentId'] == document['documentId']]
                self.assertEqual(occurrence_ids(document), expected, document['documentId'])

    def test_the_two_panes_key_the_same_occurrences_in_the_same_order(self):
        built = preview.build_preview(CLEARED, receipt_of(CLEARED))
        self.assertTrue(built['publishable'])
        for document in built['documents']:
            agent = document['agent']
            self.assertIsNotNone(agent)
            self.assertEqual([span['rowId'] for span in agent['spans']], occurrence_ids(document))
            self.assertEqual(agent['length'], len(agent['text']))

    def test_each_coordinate_holds_its_own_text(self):
        built = preview.build_preview(CLEARED, receipt_of(CLEARED))
        for document in built['documents']:
            agent, source = document['agent'], document['source']
            for occurrence, span in zip(source['occurrences'], agent['spans']):
                self.assertEqual(source['text'][occurrence['start']:occurrence['end']], occurrence['text'])
                self.assertEqual(agent['text'][span['start']:span['end']], occurrence['token'])
                # The Agent coordinate is the source coordinate minus exactly what
                # the substitutions before it removed.  Recomputed here from the
                # values, not read back from the offset the layer produced.
                removed = sum(earlier['end'] - earlier['start'] - len(earlier['token'])
                              for earlier in source['occurrences'][:source['occurrences'].index(occurrence)])
                self.assertEqual(span['start'], occurrence['start'] - removed)

    def test_the_text_the_redaction_did_not_touch_is_identical(self):
        built = preview.build_preview(CLEARED, receipt_of(CLEARED))
        for document in built['documents']:
            agent, source = document['agent'], document['source']
            cursor_source = cursor_agent = 0
            for occurrence, span in zip(source['occurrences'], agent['spans']):
                self.assertEqual(source['text'][cursor_source:occurrence['start']],
                                 agent['text'][cursor_agent:span['start']])
                cursor_source, cursor_agent = occurrence['end'], span['end']
            self.assertEqual(source['text'][cursor_source:], agent['text'][cursor_agent:])
            # And the draft is shorter, so "identical outside the spans" is not
            # satisfied by two copies of the same string.
            self.assertLess(agent['length'], source['length'])

    def test_the_agent_text_is_the_engines_own_redaction(self):
        documents = CLEARED
        receipt = receipt_of(documents)
        expected = {entry['documentId']: entry['text'] for entry in sensitive.redacted_case(documents, receipt)}
        built = preview.build_preview(documents, receipt)
        for document in built['documents']:
            self.assertEqual(document['agent']['text'], expected[document['documentId']])

    def test_the_agent_text_rescans_clean_while_the_source_still_rescans_dirty(self):
        built = preview.build_preview(CLEARED, receipt_of(CLEARED))
        for document in built['documents']:
            self.assertEqual(sensitive.scan(document['agent']['text'], POLICY)['findings'], [],
                             document['documentId'])
            self.assertTrue(sensitive.scan(document['source']['text'], POLICY)['findings'],
                            '原文侧仍应报出发现，否则「零残留」是空话')


class BoundaryTests(unittest.TestCase):
    """Internal content and Agent content are told apart by what they can hold."""

    def test_the_agent_record_can_hold_nothing_internal(self):
        built = preview.build_preview(CLEARED, receipt_of(CLEARED))
        for document in built['documents']:
            self.assertEqual(sorted(document['agent']), ['length', 'spans', 'text'])
            for span in document['agent']['spans']:
                self.assertEqual(sorted(span), ['end', 'rowId', 'start'])
        # The control: the internal side is not restricted this way, and does
        # carry the raw values.
        for document in built['documents']:
            for occurrence in document['source']['occurrences']:
                self.assertIn(occurrence['text'], document['source']['text'])

    def test_no_raw_value_survives_on_the_agent_side(self):
        built = preview.build_preview(CLEARED, receipt_of(CLEARED))
        for document in built['documents']:
            for occurrence in document['source']['occurrences']:
                self.assertNotIn(occurrence['text'], document['agent']['text'], occurrence['rowId'])

    def test_exactly_one_agent_pane_and_it_is_last(self):
        for layout in ('full', 'focused'):
            built = preview.build_preview(CLEARED, receipt_of(CLEARED), layout)
            panes = built['panes']
            self.assertEqual(built['columns'], len(panes))
            self.assertEqual([pane['audience'] for pane in panes],
                             ['internal'] * (len(panes) - 1) + ['agent'])
            self.assertEqual(panes[-1]['paneId'], preview.AGENT_PANE)

    def test_both_layouts_keep_the_comparison_and_really_differ(self):
        columns = set()
        for layout, expected in (('full', 3), ('focused', 2)):
            built = preview.build_preview(CLEARED, receipt_of(CLEARED), layout)
            columns.add(built['columns'])
            present = [pane['paneId'] for pane in built['panes']]
            self.assertEqual(built['columns'], expected)
            for pane in preview.READING_PANES:
                self.assertIn(pane, present, layout)
        # The reduced layout drops the list, not the comparison - and the two
        # layouts are genuinely different screens.
        self.assertEqual(columns, {2, 3})
        self.assertEqual(preview.LAYOUTS[1][1], preview.READING_PANES)

    def test_an_unfinished_case_refuses_the_agent_pane_and_keeps_the_source(self):
        documents = BLOCKED
        receipt = receipt_of(documents)
        self.assertFalse(receipt['resolved'])
        built = preview.build_preview(documents, receipt)
        self.assertFalse(built['publishable'])
        panes = {pane['paneId']: pane for pane in built['panes']}
        agent = panes[preview.AGENT_PANE]
        self.assertEqual(agent['state'], 'refused')
        self.assertEqual(agent['refusalCode'], 'SENSITIVE_PREVIEW_AGENT_UNPUBLISHABLE')
        # It names what blocks it, from the rows themselves.
        blocking = [row['rowId'] for row in rows_of(receipt) if row['entityId'] is None]
        self.assertTrue(blocking)
        self.assertEqual(agent['blockingRowIds'], blocking)
        # Nothing else is taken away, and no draft exists anywhere.
        self.assertEqual(panes[preview.PANE_SOURCE]['state'], 'rendered')
        for document in built['documents']:
            self.assertIsNone(document['agent'])
            self.assertTrue(document['source']['occurrences'], document['documentId'])
        # The stat that would otherwise report work nobody did.
        self.assertEqual(built['stats']['substitutedCharacterCount'], 0)

    def test_a_finished_case_really_renders_the_agent_pane(self):
        # Non-vacuity for the refusal above: without this, every Agent-pane claim
        # could be satisfied by a preview that never showed one.
        built = preview.build_preview(CLEARED, receipt_of(CLEARED))
        panes = {pane['paneId']: pane for pane in built['panes']}
        self.assertEqual(panes[preview.AGENT_PANE]['state'], 'rendered')
        self.assertEqual(panes[preview.AGENT_PANE]['refusalCode'], None)
        self.assertEqual(panes[preview.AGENT_PANE]['blockingRowIds'], [])
        self.assertGreater(built['stats']['substitutedCharacterCount'], 0)
        self.assertEqual(built['stats']['agentDocumentCount'], len(built['documents']))


class RefusalTests(unittest.TestCase):
    """Every code the vocabulary names is reachable from a real input."""

    def test_an_unknown_layout_is_refused_by_name(self):
        for layout in ('sideways', '', None, 3):
            with self.assertRaises(preview.PreviewError) as caught:
                preview.build_preview(CLEARED, receipt_of(CLEARED), layout)
            self.assertEqual(caught.exception.code, 'SENSITIVE_PREVIEW_LAYOUT_INVALID')

    def test_a_row_naming_a_file_the_caller_did_not_hand_in_is_refused(self):
        receipt = receipt_of(BLOCKED)
        with self.assertRaises(preview.PreviewError) as caught:
            preview.build_preview(BLOCKED[:-1], receipt)
        self.assertEqual(caught.exception.code, 'SENSITIVE_PREVIEW_DOCUMENT_UNKNOWN')

    def test_a_receipt_that_disagrees_with_the_text_is_refused(self):
        documents = json.loads(json.dumps(CLEARED))
        documents[0]['text'] = '\u3000' + documents[0]['text']
        with self.assertRaises(preview.PreviewError) as caught:
            preview.build_preview(documents, receipt_of(CLEARED))
        self.assertEqual(caught.exception.code, 'SENSITIVE_PREVIEW_INPUT_INVALID')

    def test_a_receipt_that_contradicts_its_own_rows_is_refused(self):
        receipt = receipt_of(BLOCKED)
        receipt = json.loads(json.dumps(receipt))
        receipt['resolved'] = True
        with self.assertRaises(preview.PreviewError) as caught:
            preview.build_preview(BLOCKED, receipt)
        self.assertEqual(caught.exception.code, 'SENSITIVE_PREVIEW_INPUT_INVALID')

    def test_an_unreadable_receipt_is_refused(self):
        for receipt in (None, {}, {'resolutionVersion': 'nope'}, [], 'x'):
            with self.assertRaises(preview.PreviewError) as caught:
                preview.build_preview(CLEARED, receipt)
            self.assertEqual(caught.exception.code, 'SENSITIVE_PREVIEW_INPUT_INVALID')

    def test_a_text_outside_the_basic_plane_is_refused_rather_than_mis_sliced(self):
        # Offsets are code points and the renderer counts UTF-16 units, so the
        # two agree only inside the basic plane.  Appended rather than inserted,
        # so the refusal cannot be blamed on an offset that no longer lines up.
        documents = json.loads(json.dumps(CLEARED))
        documents[-1]['text'] = documents[-1]['text'] + '\U0001f600'
        with self.assertRaises(preview.PreviewError) as caught:
            preview.build_preview(documents, receipt_of(CLEARED))
        self.assertEqual(caught.exception.code, 'SENSITIVE_PREVIEW_INPUT_INVALID')


class ContractTests(unittest.TestCase):
    """The printed vocabulary, held to the code that produces the preview."""

    def test_the_contract_names_the_boundary(self):
        printed = preview.contract()
        self.assertEqual(printed['previewVersion'], preview.PREVIEW_VERSION)
        self.assertEqual(printed['reviewVersion'], review.REVIEW_VERSION)
        self.assertEqual(printed['audiences'], ['internal', 'agent'])
        self.assertEqual(printed['paneIds'], ['findings', 'source', 'redacted'])
        self.assertEqual({entry['paneId']: entry['audience'] for entry in printed['paneAudiences']},
                         {'findings': 'internal', 'source': 'internal', 'redacted': 'agent'})
        self.assertEqual(printed['agentPaneId'], 'redacted')
        self.assertEqual(printed['readingPaneIds'], ['source', 'redacted'])
        self.assertEqual(printed['defaultLayout'], 'full')
        self.assertEqual([entry['layout'] for entry in printed['layouts']], ['full', 'focused'])
        self.assertEqual([entry['paneIds'] for entry in printed['layouts']],
                         [['findings', 'source', 'redacted'], ['source', 'redacted']])
        self.assertEqual(printed['categoryIds'], list(sensitive.IMPLEMENTED_IDS))

    def test_every_layout_ends_on_the_agent_pane(self):
        # The pane that leaves the machine is the last one in every screen, which
        # is what the renderer labels; a layout that moved it would move the
        # boundary.
        for _layout, panes in preview.LAYOUTS:
            self.assertEqual(panes[-1], preview.AGENT_PANE)
            for pane in preview.READING_PANES:
                self.assertIn(pane, panes)

    def test_the_refusal_vocabulary_is_the_codes_the_layer_raises(self):
        printed = preview.contract()
        self.assertEqual(sorted(printed['codes']), sorted(preview.PreviewError.CODES))
        self.assertEqual(len(set(printed['codes'])), 4)
        # Every code is a code the exception can actually carry.
        self.assertEqual(preview.PreviewError('nope').code, 'SENSITIVE_PREVIEW_INPUT_INVALID')
        for code in preview.PreviewError.CODES:
            self.assertEqual(preview.PreviewError(code).code, code)


if __name__ == '__main__':
    unittest.main(verbosity=2)

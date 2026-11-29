"""WB-03 final image masks follow the standing lawyer decision."""
import sys
import copy
import base64
import hashlib
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path[:0] = [str(REPO / 'python-core'), str(Path(__file__).parent)]

from desensitizer_core.sensitive import decisions, manual, regions, review  # noqa: E402
from test_sensitive_regions import page, picture, receipt_of  # noqa: E402

SALT = 'synthetic-final-region-salt'
ACTOR = '测试律师'
AT = '2026-09-25T03:00:00Z'
IDENTITY = '110101198503050039'


def case(*, all_keep=False, edit_identity=False, mixed_block=False):
    lines = ([f'原告李四，身份证号 {IDENTITY}，', '到庭。'] if mixed_block
             else ['原告李四，', f'身份证号 {IDENTITY}，', '到庭。'])
    text = '\n'.join(lines)
    boxes = ([4, 4, 92, 38], [4, 40, 92, 58]) if mixed_block else (
        [4, 4, 92, 18], [4, 20, 92, 38], [4, 40, 92, 58])
    blocks = [
        {'blockId': f'p0001-b{index:04d}', 'bbox': bbox, 'text': line}
        for index, (line, bbox) in enumerate(zip(lines, boxes), 1)
    ]
    materials = [{'documentId': 'm1', 'text': text,
                  'pages': [page(1, 96, 64, picture(96, 64, 3), blocks)]}]
    receipt = receipt_of(materials)
    listing = review.findings_list(receipt)
    journal = decisions.new_journal(listing['resolutionVersion'], SALT)
    for row in listing['rows']:
        kind = 'keep' if all_keep or row['categoryId'] == 'name' else ('edit' if edit_identity else 'confirm')
        journal = decisions.decide(journal, listing, SALT, row['rowId'], kind, ACTOR, AT,
                                   token='【身份证3】' if kind == 'edit' else None)
    decision = decisions.replay(journal, listing, SALT)
    documents = [{'documentId': 'm1', 'text': text}]
    manual_draft = manual.replay(manual.new_journal(listing['reviewVersion'], SALT),
                                 documents, listing, SALT)
    return materials, receipt, decision, manual_draft


def source_documents(documents, ocr_ids):
    return [dict(document, sourceKind='ocr' if document['documentId'] in ocr_ids else 'verified-text',
                 sourceSha256=hashlib.sha256(('source:' + document['text']).encode()).hexdigest(),
                 routeJobId='00000000-0000-4000-8000-000000000001',
                 jobId='00000000-0000-4000-8000-000000000002') for document in documents]


def mixed_case(*, undecided_text=False, suffix='', extra_ocr=False):
    materials, _receipt, _decision, _draft = case()
    documents = [{'documentId': 'm1', 'text': materials[0]['text']},
                 {'documentId': 'm2', 'text': '电话13800138000；备注长安镇。' + suffix},
                 {'documentId': 'm3', 'text': '当事人：星河公司。'},
                 {'documentId': 'm4', 'text': '普通说明材料。'}]
    if extra_ocr:
        second = copy.deepcopy(materials[0])
        second['documentId'] = 'm5'
        materials.append(second)
        documents.insert(2, {'documentId': 'm5', 'text': second['text']})
    receipt = receipt_of(documents)
    listing = review.findings_list(receipt)
    journal = decisions.new_journal(listing['resolutionVersion'], SALT)
    for row in listing['rows']:
        if undecided_text and row['documentId'] == 'm2':
            continue
        journal = decisions.decide(journal, listing, SALT, row['rowId'],
            'keep' if row['categoryId'] == 'name' else 'confirm', ACTOR, AT)
    start = documents[1]['text'].index('长安镇')
    added = manual.add_rule(manual.new_journal(listing['reviewVersion'], SALT), documents,
        listing, {'documentId': 'm2', 'start': start, 'end': start + 3,
                  'categoryId': 'address', 'scope': manual.SCOPE_THIS, 'token': None}, ACTOR, AT, SALT)
    return (materials, receipt, decisions.replay(journal, listing, SALT),
            manual.compose(documents, listing, added['journal'], SALT),
            source_documents(documents, {item['documentId'] for item in materials}))


class MixedCaseScope(unittest.TestCase):
    def plan(self, data):
        materials, receipt, decision, draft, documents = data
        try:
            return regions.plan_final_regions(materials, receipt, decision, draft,
                                              case_documents=documents)
        except TypeError as error:
            self.fail('Final masks must accept the complete mixed source bundle: ' + str(error))

    def test_mixed_final_plan_keeps_full_decision_and_manual_scope_but_only_ocr_pages(self):
        data = mixed_case()
        plan = self.plan(data)
        self.assertTrue(plan['publishable'])
        self.assertEqual([item['documentId'] for item in plan['materials']], ['m1'])
        self.assertEqual(len(plan['materials'][0]['pages']), 1)
        self.assertEqual(data[3]['hits'][0]['documentId'], 'm2')

    def test_non_ocr_undecided_row_blocks_the_image_plan(self):
        plan = self.plan(mixed_case(undecided_text=True))
        self.assertFalse(plan['publishable'])
        self.assertIn('UNDECIDED', plan['blockers'])

    def test_non_ocr_text_and_provenance_changes_invalidate_the_context(self):
        original = mixed_case()
        before = self.plan(original)
        for field, value in [('sourceSha256', 'a' * 64),
                             ('jobId', '00000000-0000-4000-8000-000000000003'),
                             ('routeJobId', '00000000-0000-4000-8000-000000000004')]:
            changed = copy.deepcopy(original)
            changed[4][1][field] = value
            self.assertNotEqual(self.plan(changed)['contextDigest'], before['contextDigest'])
        self.assertNotEqual(self.plan(mixed_case(suffix='改'))['contextDigest'], before['contextDigest'])

    def test_ocr_requires_both_jobs_and_no_source_accepts_a_half_job_pair(self):
        original = mixed_case()
        for document_index, pairs in (
                (0, ((None, None), (None, original[4][0]['jobId']),
                     (original[4][0]['routeJobId'], None))),
                (1, ((None, original[4][1]['jobId']),
                     (original[4][1]['routeJobId'], None)))):
            for route_job, job in pairs:
                with self.subTest(document=document_index, routeJobId=route_job, jobId=job):
                    changed = copy.deepcopy(original)
                    changed[4][document_index].update(routeJobId=route_job, jobId=job)
                    with self.assertRaises(regions.RegionError):
                        self.plan(changed)

    def test_legacy_verified_text_accepts_both_null_job_ids(self):
        changed = mixed_case()
        before = self.plan(changed)
        changed[4][1].update(routeJobId=None, jobId=None)
        after = self.plan(changed)
        self.assertTrue(after['publishable'])
        self.assertNotEqual(before['contextDigest'], after['contextDigest'])

    def test_complete_source_bundle_cannot_omit_duplicate_reorder_or_reclassify(self):
        original = mixed_case()
        mutations = [lambda docs: docs.pop(), lambda docs: docs.__setitem__(1, copy.deepcopy(docs[0])),
                     lambda docs: docs.reverse(), lambda docs: docs[1].update(text='改源'),
                     lambda docs: docs[0].update(sourceKind='verified-text'),
                     lambda docs: docs[1].update(sourceKind='ocr'),
                     lambda docs: docs[1].update(sourceKind='unknown'),
                     lambda docs: docs[1].update(sourceSha256='not-a-hash'),
                     lambda docs: docs[1].update(jobId='not-a-uuid'),
                     lambda docs: docs[1].update(untrusted=True)]
        for mutate in mutations:
            with self.subTest(mutation=mutate):
                changed = copy.deepcopy(original)
                mutate(changed[4])
                with self.assertRaises(regions.RegionError):
                    self.plan(changed)

    def test_non_ocr_manual_hit_still_must_match_the_bound_source(self):
        changed = mixed_case()
        changed[3]['hits'][0]['start'] += 1
        with self.assertRaises(regions.RegionError):
            self.plan(changed)

    def test_ocr_subset_must_keep_the_declared_order_and_every_ocr_material(self):
        original = mixed_case(extra_ocr=True)
        self.assertEqual([item['documentId'] for item in self.plan(original)['materials']], ['m1', 'm5'])
        for omit in (False, True):
            changed = copy.deepcopy(original)
            if omit:
                changed[0].pop()
            else:
                changed[0].reverse()
            with self.assertRaises(regions.RegionError):
                self.plan(changed)


class FinalMask(unittest.TestCase):
    def test_manual_wrapped_name_masks_both_lines_and_each_rule_occurs_once_per_box(self):
        lines = ['签收：卢愿', '光，抄送卢愿光。', '其他说明。']
        blocks = [{'blockId': f'p0001-b{i:04d}', 'text': line,
                   'bbox': [4, 20 * i - 18, 90, 20 * i - 3]}
                  for i, line in enumerate(lines, 1)]
        text = '\n'.join(lines)
        materials = [{'documentId': 'm1', 'text': text,
                      'pages': [page(1, 96, 64, picture(96, 64, 3), blocks)]}]
        receipt = receipt_of(materials)
        listing = review.findings_list(receipt)
        decisions_journal = decisions.new_journal(listing['resolutionVersion'], SALT)
        decision = decisions.replay(decisions_journal, listing, SALT)
        documents = [{'documentId': 'm1', 'text': text}]
        start = text.index('卢愿光')
        added = manual.add_rule(manual.new_journal(listing['reviewVersion'], SALT), documents, listing,
            {'documentId': 'm1', 'start': start, 'end': start + 3, 'scope': 'every-unmarked',
             'categoryId': 'name', 'token': None}, ACTOR, AT, SALT)
        draft = manual.compose(documents, listing, added['journal'], SALT)
        self.assertEqual([hit['text'] for hit in draft['hits']], ['卢愿\n光', '卢愿光'])
        plan = regions.plan_final_regions(materials, receipt, decision, draft)
        self.assertTrue(plan['publishable'])
        boxes = plan['materials'][0]['pages'][0]['boxes']
        self.assertEqual([(box['blockId'], box['ruleIds']) for box in boxes],
                         [(block['blockId'], ['rule-000001']) for block in blocks[:2]])

    def test_manually_kept_text_protects_its_ocr_block_until_the_rule_is_revoked(self):
        materials, receipt, decision, _ = case()
        text = materials[0]['text']
        listing = review.findings_list(receipt)
        documents = [{'documentId': 'm1', 'text': text}]
        start = text.index('身份证号')
        added = manual.add_rule(manual.new_journal(listing['reviewVersion'], SALT), documents, listing,
            {'documentId': 'm1', 'start': start, 'end': start + 4, 'scope': manual.SCOPE_THIS,
             'categoryId': 'name', 'token': None}, ACTOR, AT, SALT)
        kept = manual.revoke_rule(added['journal'], documents, listing, 'rule-000001', ACTOR, AT, SALT, mode='keep')
        with self.assertRaises(regions.RegionError) as caught:
            regions.plan_final_regions(materials, receipt, decision, manual.compose(documents, listing, kept, SALT))
        self.assertEqual(caught.exception.code, 'SENSITIVE_REGION_KEEP_MASK_CONFLICT')
        revoked = manual.revoke_rule(kept, documents, listing, 'rule-000001', ACTOR, AT, SALT)
        plan = regions.plan_final_regions(materials, receipt, decision, manual.compose(documents, listing, revoked, SALT))
        self.assertTrue(plan['publishable'])

    def test_all_kept_page_is_byte_identical_after_painter(self):
        materials, receipt, decision, manual_draft = case(all_keep=True)
        plan = regions.plan_final_regions(materials, receipt, decision, manual_draft)
        self.assertEqual(plan['materials'][0]['pages'][0]['boxes'], [])
        prepared = regions._materials(materials)[0]['pages'][0]
        painted = regions._paint(prepared, [])
        self.assertEqual(painted['image'], materials[0]['pages'][0]['image'])
        self.assertFalse(painted['reencoded'])

    def test_file_backed_page_metadata_yields_the_same_final_plan(self):
        materials, receipt, decision, manual_draft = case()
        original = regions.plan_final_regions(materials, receipt, decision, manual_draft)
        metadata = copy.deepcopy(materials)
        for item in metadata:
            for one_page in item['pages']:
                blob, digest, (_width, _height, channels) = regions._image(one_page.pop('image'))
                self.assertTrue(blob)
                one_page['imageSha256'] = digest
                one_page['channels'] = channels
        staged = regions.plan_final_regions(metadata, receipt, decision, manual_draft,
                                            verified_images=True)
        self.assertEqual(staged, original)

    def test_pagewise_file_painter_binds_source_bytes_and_kept_pixels(self):
        materials, receipt, decision, manual_draft = case()
        plan = regions.plan_final_regions(materials, receipt, decision, manual_draft)
        page_input = materials[0]['pages'][0]
        blob = base64.b64decode(page_input['image'])
        prepared = regions._materials(materials)[0]['pages'][0]
        painted = regions.paint_final_page(prepared, blob,
                                           plan['materials'][0]['pages'][0]['boxes'])
        self.assertGreater(painted['changedPixelCount'], 0)
        self.assertEqual(painted['outsideChangedPixelCount'], 0)
        with self.assertRaises(regions.RegionError) as caught:
            regions.paint_final_page(prepared, blob + b'changed',
                                     plan['materials'][0]['pages'][0]['boxes'])
        self.assertEqual(caught.exception.code, 'SENSITIVE_REGION_REGION_STALE')

    def test_edited_decision_still_masks_the_occurrence(self):
        materials, receipt, decision, manual_draft = case(edit_identity=True)
        plan = regions.plan_final_regions(materials, receipt, decision, manual_draft)
        self.assertEqual(plan['materials'][0]['pages'][0]['boxes'][0]['blockId'], 'p0001-b0002')

    def test_revoked_decision_blocks_the_final_plan(self):
        materials, receipt, _decision, manual_draft = case()
        listing = review.findings_list(receipt)
        journal = decisions.new_journal(listing['resolutionVersion'], SALT)
        for row in listing['rows']:
            kind = 'keep' if row['categoryId'] == 'name' else 'confirm'
            journal = decisions.decide(journal, listing, SALT, row['rowId'], kind, ACTOR, AT)
        identity = next(row for row in listing['rows'] if row['categoryId'] != 'name')
        journal = decisions.decide(journal, listing, SALT, identity['rowId'], 'revoke', ACTOR,
                                   AT, revokes=len(journal['records']))
        plan = regions.plan_final_regions(materials, receipt,
                                          decisions.replay(journal, listing, SALT), manual_draft)
        self.assertFalse(plan['publishable'])
        self.assertIn('UNDECIDED', plan['blockers'])
        self.assertEqual(plan['materials'][0]['pages'][0]['boxes'], [])

    def test_revoked_manual_rule_stops_masking_its_block(self):
        materials, receipt, decision, _draft = case()
        listing = review.findings_list(receipt)
        documents = [{'documentId': 'm1', 'text': materials[0]['text']}]
        start = materials[0]['text'].index('到庭')
        request = {'documentId': 'm1', 'start': start, 'end': start + 2,
                   'categoryId': 'name', 'scope': manual.SCOPE_THIS, 'token': None}
        added = manual.add_rule(manual.new_journal(listing['reviewVersion'], SALT),
                                documents, listing, request, ACTOR, AT, SALT)
        revoked = manual.revoke_rule(added['journal'], documents, listing,
                                     'rule-000001', ACTOR, AT, SALT)
        draft = manual.replay(revoked, documents, listing, SALT)
        plan = regions.plan_final_regions(materials, receipt, decision, draft)
        self.assertEqual([box['blockId'] for box in plan['materials'][0]['pages'][0]['boxes']],
                         ['p0001-b0002'])

    def test_keep_preserves_its_block_while_confirm_masks_only_its_own_block(self):
        materials, receipt, decision, manual_draft = case()
        plan = regions.plan_final_regions(materials, receipt, decision, manual_draft)
        self.assertTrue(plan['publishable'])
        self.assertEqual([box['blockId'] for box in plan['materials'][0]['pages'][0]['boxes']],
                         ['p0001-b0002'])
        self.assertEqual(len(plan['planDigest']), 64)

    def test_keep_and_confirm_or_edit_in_one_ocr_rectangle_refuse_instead_of_painting_keep(self):
        for edit in (False, True):
            with self.subTest(edit=edit):
                materials, receipt, decision, manual_draft = case(
                    edit_identity=edit, mixed_block=True)
                block = materials[0]['pages'][0]['blocks'][0]
                self.assertEqual(block['bbox'], [4, 4, 92, 38])
                self.assertIn('李四', block['text'])
                self.assertIn(IDENTITY, block['text'])
                listing = review.findings_list(receipt)
                kept = [row for row in listing['rows'] if row['categoryId'] == 'name']
                masked = [row for row in listing['rows'] if row['categoryId'] != 'name']
                self.assertTrue(kept and masked)
                self.assertTrue(all(row['start'] < len(block['text']) and
                                    row['end'] <= len(block['text'])
                                    for row in kept + masked))
                with self.assertRaises(regions.RegionError) as caught:
                    regions.plan_final_regions(materials, receipt, decision, manual_draft)
                self.assertEqual(caught.exception.code,
                                 'SENSITIVE_REGION_KEEP_MASK_CONFLICT')

    def test_kept_ocr_rectangle_refuses_an_in_force_manual_mask_in_the_same_block(self):
        materials, receipt, decision, _draft = case(all_keep=True, mixed_block=True)
        listing = review.findings_list(receipt)
        documents = [{'documentId': 'm1', 'text': materials[0]['text']}]
        request = {'documentId': 'm1', 'start': 0, 'end': 2,
                   'categoryId': 'name', 'scope': manual.SCOPE_THIS, 'token': None}
        added = manual.add_rule(manual.new_journal(listing['reviewVersion'], SALT),
                                documents, listing, request, ACTOR, AT, SALT)
        draft = manual.replay(added['journal'], documents, listing, SALT)
        self.assertEqual(materials[0]['pages'][0]['blocks'][0]['bbox'], [4, 4, 92, 38])
        self.assertEqual(draft['hits'][0]['text'], '原告')
        with self.assertRaises(regions.RegionError) as caught:
            regions.plan_final_regions(materials, receipt, decision, draft)
        self.assertEqual(caught.exception.code, 'SENSITIVE_REGION_KEEP_MASK_CONFLICT')

    def test_in_force_manual_selection_adds_its_own_block(self):
        materials, receipt, decision, _ = case()
        listing = review.findings_list(receipt)
        documents = [{'documentId': 'm1', 'text': materials[0]['text']}]
        start = materials[0]['text'].index('到庭')
        request = {'documentId': 'm1', 'start': start, 'end': start + 2,
                   'categoryId': 'name', 'scope': manual.SCOPE_THIS, 'token': None}
        added = manual.add_rule(manual.new_journal(listing['reviewVersion'], SALT),
                                documents, listing, request, ACTOR, AT, SALT)
        draft = manual.replay(added['journal'], documents, listing, SALT)
        plan = regions.plan_final_regions(materials, receipt, decision, draft)
        boxes = plan['materials'][0]['pages'][0]['boxes']
        self.assertEqual([box['blockId'] for box in boxes], ['p0001-b0002', 'p0001-b0003'])
        self.assertEqual(boxes[1]['ruleIds'], ['rule-000001'])

    def test_a_missing_in_force_manual_hit_cannot_make_a_safe_plan(self):
        materials, receipt, decision, _ = case()
        listing = review.findings_list(receipt)
        documents = [{'documentId': 'm1', 'text': materials[0]['text']}]
        start = materials[0]['text'].index('到庭')
        request = {'documentId': 'm1', 'start': start, 'end': start + 2,
                   'categoryId': 'name', 'scope': manual.SCOPE_THIS, 'token': None}
        added = manual.add_rule(manual.new_journal(listing['reviewVersion'], SALT),
                                documents, listing, request, ACTOR, AT, SALT)
        draft = manual.replay(added['journal'], documents, listing, SALT)
        forged = copy.deepcopy(draft)
        forged['hits'] = []
        with self.assertRaises(regions.RegionError) as caught:
            regions.plan_final_regions(materials, receipt, decision, forged)
        self.assertEqual(caught.exception.code, 'SENSITIVE_REGION_REGION_STALE')

    def test_manual_hit_for_another_material_cannot_disappear(self):
        materials, receipt, decision, manual_draft = case()
        changed = copy.deepcopy(manual_draft)
        changed['rules'] = [{'ruleId': 'rule-000001', 'inForce': True, 'hitCount': 1}]
        changed['hits'] = [{'ruleId': 'rule-000001', 'documentId': 'elsewhere',
                            'start': 0, 'end': 2, 'text': '原告'}]
        with self.assertRaises(regions.RegionError) as caught:
            regions.plan_final_regions(materials, receipt, decision, changed)
        self.assertEqual(caught.exception.code, 'SENSITIVE_REGION_REGION_STALE')

    def test_decision_and_manual_history_are_bound_even_when_boxes_match(self):
        materials, receipt, decision, manual_draft = case()
        original = regions.plan_final_regions(materials, receipt, decision, manual_draft)
        changed = copy.deepcopy(decision)
        changed['entries'][0]['actor'] = '另一律师'
        other = regions.plan_final_regions(materials, receipt, changed, manual_draft)
        self.assertNotEqual(original['contextDigest'], other['contextDigest'])
        self.assertNotEqual(original['planDigest'], other['planDigest'])
        changed_rule = copy.deepcopy(manual_draft)
        changed_rule['records'] = [{'audit': 'new'}]
        other = regions.plan_final_regions(materials, receipt, decision, changed_rule)
        self.assertNotEqual(original['planDigest'], other['planDigest'])

    def test_ocr_material_must_match_sealed_receipt(self):
        materials, receipt, decision, manual_draft = case()
        changed = copy.deepcopy(materials)
        changed[0]['text'] = changed[0]['text'].replace('李四', '王五')
        changed[0]['pages'][0]['blocks'][0]['text'] = '原告王五，'
        with self.assertRaises(regions.RegionError) as caught:
            regions.plan_final_regions(changed, receipt, decision, manual_draft)
        self.assertEqual(caught.exception.code, 'SENSITIVE_REGION_REGION_STALE')

    def test_manual_selection_across_blocks_is_refused(self):
        materials, receipt, decision, manual_draft = case()
        changed = copy.deepcopy(manual_draft)
        split_at = materials[0]['text'].index('\n')
        changed['rules'] = [{'ruleId': 'rule-000001', 'inForce': True, 'hitCount': 1}]
        changed['hits'] = [{'ruleId': 'rule-000001', 'documentId': 'm1',
                            'start': split_at - 1, 'end': split_at + 2,
                            'text': materials[0]['text'][split_at - 1:split_at + 2]}]
        with self.assertRaises(regions.RegionError) as caught:
            regions.plan_final_regions(materials, receipt, decision, changed)
        self.assertEqual(caught.exception.code, 'SENSITIVE_REGION_SPAN_SPLIT')


if __name__ == '__main__':
    unittest.main()

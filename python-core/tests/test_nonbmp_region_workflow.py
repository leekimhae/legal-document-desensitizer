"""WB08-T-NONBMP-REGION-01: original code-point offsets across the real text chain."""
import base64
import copy
import hashlib
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path[:0] = [str(REPO / 'python-core'), str(Path(__file__).parent)]

from desensitizer_core import sensitive, sidecar_worker as worker
from desensitizer_core.sensitive import decisions, manual, preview, regions, review
from desensitizer_core.publish import final_text, safe_markdown
from test_sensitive_regions import whole, picture
from test_final_regions import source_documents, SALT, ACTOR, AT

PHONE = '13800138000'
RELEASE = 'a02f3515-77bb-4f28-96d5-b33c4ad73911'
IDENTITY = '00000000:0000000000000000'
REAL_SHA = '0a209987c85512318bb549a2a211e649588d853cb2a3202186ebff67344786ff'
TEXT = PHONE + '𠮷；电话' + PHONE + '。长安镇𠮷；长安镇。😀'


def cohort():
    actual = (REPO / 'tests/fixtures/T03.3/txt-utf8.txt').read_bytes()
    if len(actual) != 116 or hashlib.sha256(actual).hexdigest() != REAL_SHA:
        raise AssertionError('Actual T UTF-8 fixture identity changed')
    materials = [whole('OCR电话13900139000。', picture(96, 64, 3))]
    documents = [{'documentId': 'm1', 'text': materials[0]['text']},
                 {'documentId': 'm2', 'text': actual.decode('utf-8')},
                 {'documentId': 'm3', 'text': TEXT}]
    receipt = sensitive.resolve(documents, {'policyVersion': sensitive.POLICY_VERSION,
                                           'enabled': ['phone']})
    listing = review.findings_list(receipt)
    journal = decisions.new_journal(listing['resolutionVersion'], SALT)
    for row in listing['rows']:
        journal = decisions.decide(journal, listing, SALT, row['rowId'], 'confirm', ACTOR, AT)
    return materials, documents, receipt, listing, journal


def draft_of(documents, listing):
    return manual.compose(documents, listing,
                          manual.new_journal(listing['reviewVersion'], SALT), SALT)


def write_index(root, data):
    materials, documents, receipt, listing, journal = data
    draft = draft_of(documents, listing)
    job = root / 'job'
    directory = job / 'region-input'
    directory.mkdir(parents=True)
    metadata = copy.deepcopy(materials)
    pages = []
    for number, material in enumerate(metadata, 1):
        for ordinal, page in enumerate(material['pages'], 1):
            blob = base64.b64decode(page.pop('image'))
            name = f'page-{number:04d}-{ordinal:04d}.png'
            (directory / name).write_bytes(blob)
            page.update(imageSha256=hashlib.sha256(blob).hexdigest(), channels=3)
            pages.append({'documentId': material['documentId'], 'page': ordinal,
                          'name': name, 'bytes': len(blob), 'sha256': hashlib.sha256(blob).hexdigest(),
                          'identity': IDENTITY})
    index = {'version': 'region-input-v2', 'sourceKind': 'ocr-verified-files',
             'caseDocuments': source_documents(documents, {'m1'}), 'materials': metadata,
             'receipt': receipt, 'decision': decisions.replay(journal, listing, SALT),
             'manualDraft': draft, 'pages': pages}
    body = json.dumps(index, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    (directory / 'index.json').write_bytes(body)
    request = {'method': 'sensitive.region-final-plan', 'params': {
        'inputPath': str(root), 'outputPath': str(job), 'inputIdentity': IDENTITY,
        'outputDirectoryIdentity': IDENTITY, 'input': {
            'indexSha256': hashlib.sha256(body).hexdigest(), 'indexBytes': len(body),
            'indexIdentity': IDENTITY}}}
    return request, job, index


class NonBmpWorkflow(unittest.TestCase):
    def test_actual_fixture_and_mixed_suggestions_keep_only_bmp_ocr_pages(self):
        materials, documents, receipt, _listing, _journal = cohort()
        self.assertEqual(len(documents[1]['text']), 65)
        self.assertEqual(len(documents[1]['text'].encode('utf-16-le')) // 2, 66)
        plan = regions.plan_regions(materials, receipt,
                                    case_documents=source_documents(documents, {'m1'}))
        self.assertTrue(plan['publishable'])
        self.assertEqual([item['documentId'] for item in plan['materials']], ['m1'])

    def test_preview_projects_findings_before_and_after_nonbmp_and_repeated_values(self):
        _materials, documents, receipt, listing, _journal = cohort()
        built = preview.build_preview(documents, receipt)
        source = next(item for item in built['documents'] if item['documentId'] == 'm3')
        rows = [row for row in listing['rows'] if row['documentId'] == 'm3']
        self.assertEqual([row['start'] for row in rows], [0, TEXT.index(PHONE, 1)])
        self.assertEqual(source['source']['text'], TEXT)
        self.assertNotIn(PHONE, source['agent']['text'])
        self.assertEqual(source['agent']['text'].count('𠮷'), 2)
        for occurrence, span in zip(source['source']['occurrences'], source['agent']['spans']):
            self.assertEqual(TEXT[occurrence['start']:occurrence['end']], PHONE)
            self.assertEqual(source['agent']['text'][span['start']:span['end']], occurrence['token'])

    def test_decision_draft_and_final_plan_keep_scalar_text_and_codepoint_tokens(self):
        materials, documents, receipt, listing, journal = cohort()
        decided = decisions.apply_decisions(documents, listing, journal, SALT)
        expected = TEXT.replace(PHONE, next(row['suggestedToken'] for row in listing['rows']
                                           if row['documentId'] == 'm3'))
        self.assertEqual(next(item['text'] for item in decided['documents']
                              if item['documentId'] == 'm3'), expected)
        draft = draft_of(documents, listing)
        plan = regions.plan_final_regions(materials, receipt,
            decisions.replay(journal, listing, SALT), draft,
            case_documents=source_documents(documents, {'m1'}))
        self.assertTrue(plan['publishable'])
        self.assertEqual([item['documentId'] for item in plan['materials']], ['m1'])
        result = final_text.derive_final_text(documents, receipt,
            decisions.replay(journal, listing, SALT), draft)
        self.assertEqual(next(item['markdown'] for item in result if item['documentId'] == 'm3'), expected)
        self.assertEqual(next(item['markdown'] for item in result if item['documentId'] == 'm2'), documents[1]['text'])

    def test_manual_plan_apply_revoke_uses_original_codepoints_after_nonbmp(self):
        _materials, documents, receipt, listing, journal = cohort()
        start = TEXT.index('长安镇')
        request = {'documentId': 'm3', 'start': start, 'end': start + 3,
                   'categoryId': 'address', 'scope': manual.SCOPE_ALL, 'token': None}
        empty = manual.new_journal(listing['reviewVersion'], SALT)
        plan = manual.plan_manual(documents, listing, empty, request, SALT)
        self.assertEqual(plan['hitCount'], 2)
        added = manual.add_rule(empty, documents, listing, request, ACTOR, AT, SALT)
        draft = manual.compose(documents, listing, added['journal'], SALT)
        self.assertEqual([hit['start'] for hit in draft['hits']], [start, TEXT.index('长安镇', start + 1)])
        final = final_text.derive_final_text(documents, receipt,
            decisions.replay(journal, listing, SALT), draft)
        text = next(item['markdown'] for item in final if item['documentId'] == 'm3')
        self.assertNotIn('长安镇', text)
        self.assertEqual(text.count('𠮷'), 2)
        revoked = manual.revoke_rule(added['journal'], documents, listing,
                                    draft['rules'][0]['ruleId'], ACTOR, AT, SALT)
        restored = manual.compose(documents, listing, revoked, SALT)
        self.assertEqual(restored['hits'], [])
        self.assertEqual(next(item['text'] for item in restored['documents'] if item['documentId'] == 'm3'), TEXT)
        again = final_text.derive_final_text(documents, receipt,
            decisions.replay(journal, listing, SALT), restored)
        self.assertEqual(next(item['markdown'] for item in again if item['documentId'] == 'm3').count('长安镇'), 2)

    def test_shifted_manual_hit_and_changed_scalar_source_are_refused(self):
        materials, documents, receipt, listing, journal = cohort()
        draft = draft_of(documents, listing)
        bad = copy.deepcopy(documents)
        bad[2]['text'] = bad[2]['text'].replace('𠮷', '甲', 1)
        with self.assertRaises(regions.RegionError):
            regions.plan_regions(materials, receipt, case_documents=source_documents(bad, {'m1'}))
        with self.assertRaises(safe_markdown.PublishError):
            final_text.derive_final_text(bad, receipt, decisions.replay(journal, listing, SALT), draft)
        start = TEXT.index('长安镇')
        added = manual.add_rule(manual.new_journal(listing['reviewVersion'], SALT), documents,
            listing, {'documentId': 'm3', 'start': start, 'end': start + 3,
                      'categoryId': 'address', 'scope': manual.SCOPE_THIS, 'token': None}, ACTOR, AT, SALT)
        forged = manual.compose(documents, listing, added['journal'], SALT)
        forged['hits'][0]['start'] += 1
        forged['hits'][0]['end'] += 1
        with self.assertRaises(regions.RegionError):
            regions.plan_final_regions(materials, receipt, decisions.replay(journal, listing, SALT),
                                       forged, case_documents=source_documents(documents, {'m1'}))
        with self.assertRaises(safe_markdown.PublishError):
            final_text.derive_final_text(documents, receipt, decisions.replay(journal, listing, SALT), forged)

    def test_lone_surrogates_are_named_refusals_in_every_text_entry(self):
        materials, documents, receipt, listing, journal = cohort()
        bad = copy.deepcopy(documents)
        bad[2]['text'] = TEXT.replace('𠮷', '\ud800', 1)
        with self.assertRaises(preview.PreviewError):
            preview.build_preview(bad, receipt)
        with self.assertRaises(decisions.DecisionError):
            decisions.apply_decisions(bad, listing, journal, SALT)
        with self.assertRaises(manual.ManualError):
            manual.compose(bad, listing, manual.new_journal(listing['reviewVersion'], SALT), SALT)
        source = source_documents(documents, {'m1'})
        source[2]['text'] = bad[2]['text']
        with self.assertRaises(regions.RegionError):
            regions.plan_regions(materials, receipt, case_documents=source)
        draft = draft_of(documents, listing)
        with self.assertRaises(safe_markdown.PublishError):
            final_text.derive_final_text(bad, receipt, decisions.replay(journal, listing, SALT), draft)

    def test_ocr_nonbmp_is_still_refused(self):
        materials = [whole('OCR𠮷；电话13900139000。', picture(96, 64, 3))]
        receipt = sensitive.resolve([{'documentId': 'm1', 'text': materials[0]['text']}],
            {'policyVersion': sensitive.POLICY_VERSION, 'enabled': ['phone']})
        with self.assertRaises(regions.RegionError) as caught:
            regions.plan_regions(materials, receipt)
        self.assertEqual(caught.exception.code, 'SENSITIVE_REGION_INPUT_INVALID')

    def test_verified_text_hash_length_text_and_order_bindings_remain_required(self):
        materials, documents, receipt, listing, journal = cohort()
        source = source_documents(documents, {'m1'})
        for mutate in (lambda docs: docs[1].update(text=docs[1]['text'] + '改'),
                       lambda docs: docs[2].update(text=TEXT.replace('𠮷', '甲', 1)),
                       lambda docs: docs.reverse(),
                       lambda docs: docs[1].update(sourceSha256='not-a-sha')):
            changed = copy.deepcopy(source)
            mutate(changed)
            with self.subTest(source_mutation=mutate), self.assertRaises(regions.RegionError):
                regions.plan_regions(materials, receipt, case_documents=changed)
        draft = draft_of(documents, listing)
        for field, value in [('textLength', len(documents[1]['text']) + 1),
                             ('textSha256', '0' * 64)]:
            altered = copy.deepcopy(receipt)
            altered['documents'][1][field] = value
            with self.subTest(binding=field), self.assertRaises(regions.RegionError):
                regions.plan_final_regions(materials, altered, decisions.replay(journal, listing, SALT),
                                           draft, case_documents=source)
            with self.subTest(publication_binding=field), self.assertRaises(safe_markdown.PublishError):
                final_text.derive_final_text(documents, altered, decisions.replay(journal, listing, SALT), draft)

    def test_ocr_lone_surrogate_is_a_named_refusal(self):
        _materials, _documents, receipt, _listing, _journal = cohort()
        malformed = [whole('OCR\ud800；电话13900139000。', picture(96, 64, 3))]
        with self.assertRaises(regions.RegionError) as caught:
            regions.plan_regions(malformed, receipt)
        self.assertEqual(caught.exception.code, 'SENSITIVE_REGION_INPUT_INVALID')

    def test_changed_provenance_invalidates_old_worker_render_and_publish_context(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            request, job, index = write_index(root, cohort())
            with patch.object(worker, '_open_verified', side_effect=lambda path, _identity, directory=False: os.open(path, os.O_RDONLY)), \
                 patch.object(worker, '_case_inputs', return_value=(root, job)):
                old = worker.case_region_final_plan(request, job)['receipt']
                index['caseDocuments'][1]['sourceSha256'] = 'a' * 64
                body = json.dumps(index, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
                (job / 'region-input' / 'index.json').write_bytes(body)
                request['params']['input'].update(indexSha256=hashlib.sha256(body).hexdigest(), indexBytes=len(body))
                new = worker.case_region_final_plan(request, job)['receipt']
                self.assertNotEqual(new['contextDigest'], old['contextDigest'])
                rendering = copy.deepcopy(request)
                rendering['method'] = 'sensitive.region-render'
                rendering['params']['input']['planDigest'] = old['planDigest']
                with self.assertRaises(worker.EngineError) as caught:
                    worker.case_region_render(rendering, job)
                self.assertEqual(caught.exception.code, 'SENSITIVE_REGION_REGION_STALE')
                self.assertFalse((job / 'region-output').exists())
                publish = copy.deepcopy(request)
                publish['method'] = 'sensitive.publish-safe-text'
                publish['params']['sourceSha256'] = publish['params']['input']['indexSha256']
                publish['params']['input'].update(releaseId=RELEASE, expectedContextDigest=old['contextDigest'])
                with self.assertRaises(worker.EngineError) as caught:
                    worker.case_publish_safe_text(publish, job)
                self.assertEqual(caught.exception.code, 'SENSITIVE_RELEASE_PLAN_STALE')
                self.assertFalse((job / 'publish-safe-text').exists())

    def test_worker_final_plan_render_and_safe_publication_accept_actual_txt(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            request, job, index = write_index(root, cohort())
            with patch.object(worker, '_open_verified', side_effect=lambda path, _identity, directory=False: os.open(path, os.O_RDONLY)), \
                 patch.object(worker, '_case_inputs', return_value=(root, job)):
                suggestion = copy.deepcopy(request)
                suggestion['method'] = 'sensitive.region-plan'
                self.assertEqual(worker.case_region_plan(suggestion, job)['receipt']['materials'][0]['documentId'], 'm1')
                plan = worker.case_region_final_plan(request, job)['receipt']
                rendering = copy.deepcopy(request)
                rendering['method'] = 'sensitive.region-render'
                rendering['params']['input']['planDigest'] = plan['planDigest']
                rendered = worker.case_region_render(rendering, job)['receipt']
                self.assertEqual([page['documentId'] for page in rendered['pages']], ['m1'])
                publish = copy.deepcopy(request)
                publish['method'] = 'sensitive.publish-safe-text'
                publish['params']['sourceSha256'] = publish['params']['input']['indexSha256']
                publish['params']['input'].update(releaseId=RELEASE, expectedContextDigest=plan['contextDigest'])
                result = worker.case_publish_safe_text(publish, job)['receipt']
                text = '\n'.join((job / 'publish-safe-text' / item['name']).read_text(encoding='utf-8')
                                 for item in result['files'] if item['name'].startswith('documents/'))
                self.assertNotIn(PHONE, text)
                self.assertIn('𠮷', text)
                self.assertEqual(len([item for item in result['files'] if item['name'].startswith('documents/')]), 3)


if __name__ == '__main__':
    unittest.main()
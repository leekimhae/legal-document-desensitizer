"""Minimal regression from R4/8 saved products; no import, parsing or OCR."""
import base64
import hashlib
import json
import os
from pathlib import Path
import sys
import unittest

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core import sensitive  # noqa: E402
from desensitizer_core.sensitive import decisions, manual, regions, review  # noqa: E402
from desensitizer_core.sensitive.rules import name  # noqa: E402
from desensitizer_core.publish.final_text import derive_final_text  # noqa: E402
from desensitizer_core.publish.safe_markdown import PublishError  # noqa: E402

FIXTURES = Path(__file__).parent / 'fixtures/wb08-r4-final-text'
SALT = 'synthetic-wb08-minimal-review-salt'
ACTOR = 'WB08-minimal-001'
AT = '2026-11-14T12:00:00Z'
POLICY = {'policyVersion': sensitive.POLICY_VERSION, 'enabled': list(sensitive.IMPLEMENTED_IDS)}


def case(skip_reference=False):
    fixture = json.loads((FIXTURES / 'materials.json').read_text('utf-8'))
    documents = [{'documentId': d['documentId'], 'text': d['text']} for d in fixture['documents']]
    for source, d in zip(fixture['documents'], documents):
        assert hashlib.sha256(d['text'].encode()).hexdigest() == source['textSha256']
    initial = sensitive.resolve(documents, POLICY)
    people = [f for doc in initial['documents'] for f in doc['findings']
              if f['categoryId'] == 'name' and f['text'] == '王同名']
    assert len(people) == 3, 'Both parties and the buyer reference must be findings'
    buyer = [f['mentionId'] for f in people if f['mentionId'].startswith('m01:')
             or f['start'] == 41]
    supplier = [f['mentionId'] for f in people if f['mentionId'].startswith('m02:') and f['start'] == 27]
    assert len(buyer) == 2 and len(supplier) == 1
    receipt = sensitive.resolve(documents, POLICY, [{'kind': 'partition', 'clusters': [buyer, supplier]}])
    listing = review.findings_list(receipt)
    journal = decisions.new_journal(listing['resolutionVersion'], SALT)
    reference = next(row for row in listing['rows'] if row['documentId'] == 'm02' and row['start'] == 41)
    for row in listing['rows']:
        if skip_reference and row['rowId'] == reference['rowId']:
            continue
        journal = decisions.decide(journal, listing, SALT, row['rowId'], 'confirm', ACTOR, AT)
    decision = decisions.replay(journal, listing, SALT)
    draft = manual.compose(documents, listing, manual.new_journal(listing['reviewVersion'], SALT), SALT)
    pages = []
    for p in fixture['scan']['pages']:
        image = (FIXTURES / p['imageFile']).read_bytes()
        assert hashlib.sha256(image).hexdigest() == p['imageSha256']
        pages.append({'page': p['page'], 'width': p['width'], 'height': p['height'],
                      'image': base64.b64encode(image).decode(), 'blocks': p['blocks']})
    images = [{'documentId': 'm06', 'text': documents[5]['text'], 'pages': pages}]
    provenance = [dict(d, sourceKind='ocr' if d['documentId'] == 'm06' else 'verified-text',
                       sourceSha256=fixture['documents'][i]['sourceSha256'],
                       routeJobId='00000000-0000-4000-8000-000000000001',
                       jobId='00000000-0000-4000-8000-000000000002') for i, d in enumerate(documents)]
    return documents, images, provenance, receipt, listing, decision, draft


class PartyNameCoverage(unittest.TestCase):
    def test_prefix_party_names_cover_references_and_both_roles(self):
        for text, expected in [
            ('与采购方王同名不是同一人', ['王同名']),
            ('与供货方李四不是同一人', ['李四']),
            ('与供货方任不群不是同一人', ['任不群']),
            ('采购方：欧阳修文；供货方：赵明。', ['欧阳修文', '赵明']),
            ('采购方张某某。', ['张某某']),
        ]:
            self.assertEqual([text[a:b] for a, b, *_ in name.find(text)], expected)

    def test_deployed_postfix_role_recognition_is_preserved(self):
        for text in ['王同名（采购方代表）', '张三(供货方代表)']:
            self.assertEqual(len(name.find(text)), 1, text)
        for text in ['王同名（采购方代表等人）', '采购方依法收货，供货方单位交付。',
                     '采购方某某。', '王同名在场。']:
            self.assertEqual(name.find(text), (), text)

    def test_all_six_final_texts_have_no_confirmed_name_or_company_residue(self):
        docs, images, provenance, receipt, listing, decision, draft = case()
        self.assertEqual(len(listing['rows']), 14)
        self.assertEqual(decision['stats']['undecidedCount'], 0)
        plan = regions.plan_final_regions(images, receipt, decision, draft, case_documents=provenance)
        self.assertTrue(plan['publishable'], plan['blockers'])
        self.assertEqual(len(plan['materials']), 1)
        self.assertEqual(len(plan['materials'][0]['pages']), 2)
        final = derive_final_text(docs, receipt, decision, draft)
        texts = {d['documentId']: d['markdown'] for d in final}
        checked = []
        for entity in receipt['entities']:
            if entity['categoryId'] not in ('name', 'organization'):
                continue
            for document_id in entity['documentIds']:
                occurrences = sum(mention.startswith(document_id + ':') for mention in entity['mentionIds'])
                self.assertEqual(texts[document_id].count(entity['token']), occurrences)
            for value in entity['surfaceForms']:
                for document_id, text in texts.items():
                    self.assertNotIn(value, text, f'{document_id}: unredacted {entity["categoryId"]}')
                checked.append({'categoryId': entity['categoryId'], 'value': value, 'token': entity['token']})
        buyer = next(row for row in listing['rows'] if row['documentId'] == 'm01' and row['text'] == '王同名')
        supplier = next(row for row in listing['rows'] if row['documentId'] == 'm02' and row['start'] == 27)
        reference = next(row for row in listing['rows'] if row['documentId'] == 'm02' and row['start'] == 41)
        self.assertEqual(reference['entityId'], buyer['entityId'])
        self.assertEqual(reference['suggestedToken'], buyer['suggestedToken'])
        self.assertNotEqual(supplier['suggestedToken'], buyer['suggestedToken'])
        self.assertIn('与采购方' + buyer['suggestedToken'] + '不是同一人', texts['m02'])
        self.assertIn('EXAMPLE-NOT-ID-001', texts['m02'])
        self.assertIn('208元', texts['m06'])
        self.assertIn('WB08-FINAL-20261112', texts['m06'])
        pages = []
        destination = Path(os.environ['WB08_MINFIX_OUTPUT']) if os.environ.get('WB08_MINFIX_OUTPUT') else None
        for page in plan['materials'][0]['pages']:
            blob = (FIXTURES / f'page-{page["page"]:04d}.png').read_bytes()
            metadata = dict(page, channels=regions.read_dimensions(blob)[2])
            rendered = regions.paint_final_page(metadata, blob, page['boxes'])
            self.assertEqual(rendered['outsideChangedPixelCount'], 0)
            self.assertEqual(rendered['boxCount'], 1)
            pixels = base64.b64decode(rendered.pop('image'))
            if destination:
                output = destination.parent / f'scan-page-{page["page"]}.png'
                output.write_bytes(pixels)
                pages.append(dict(rendered, page=page['page'], path=str(output)))
        if destination:
            destination.with_name('final-plan.json').write_text(json.dumps(plan, ensure_ascii=False, indent=2), 'utf-8')
            destination.write_text(json.dumps({
                'scope': 'saved-six-products-only', 'parserExecuted': False, 'ocrExecuted': False,
                'documents': final, 'confirmedNamesAndCompanies': checked,
                'undecidedCount': 0, 'planDigest': plan['planDigest'],
                'contextDigest': plan['contextDigest'], 'ocrMaterials': 1, 'pages': 2,
                'safePages': pages, 'originalValueResidueCount': 0}, ensure_ascii=False, indent=2), 'utf-8')

    def test_undecided_reference_blocks_both_final_plan_and_release_text(self):
        docs, images, provenance, receipt, _listing, decision, draft = case(skip_reference=True)
        self.assertEqual(decision['stats']['undecidedCount'], 1)
        plan = regions.plan_final_regions(images, receipt, decision, draft, case_documents=provenance)
        self.assertFalse(plan['publishable'])
        self.assertIn('UNDECIDED', plan['blockers'])
        with self.assertRaises(PublishError) as failure:
            derive_final_text(docs, receipt, decision, draft)
        self.assertEqual(failure.exception.code, 'SENSITIVE_PUBLISH_INPUT_INVALID')


if __name__ == '__main__':
    unittest.main()

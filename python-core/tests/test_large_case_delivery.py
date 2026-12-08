"""Product-sized synthetic inputs with no dependence on live workspace files."""
import base64
import copy
import json
import os
from pathlib import Path
import tempfile
import unittest
import zipfile
from io import BytesIO
from unittest.mock import patch

from desensitizer_core import artifact_word, sidecar_worker as worker
from desensitizer_core.publish import agent_index, atomic_release, safe_markdown
from desensitizer_core.sensitive import manual, regions, review
from test_final_regions import SALT, source_documents
import test_publish_sealed_package_worker as published
from test_region_worker_products import digest, prepare
from test_sensitive_regions import page, picture, receipt_of


def region_fixture(counts, *, text_per_page=True):
    image = picture(96, 64, 3)
    blank = base64.b64encode(regions.encode_image(96, 64, 3, b'\xff' * (96 * 64 * 3))).decode('ascii')
    materials = []
    for doc, count in enumerate(counts):
        pages, texts = [], []
        for number in range(1, count + 1):
            blocks = []
            if number == 9 or text_per_page and number != 12:
                for index, (box, text) in enumerate((
                    ([4, 4, 92, 27], '身份证号 110101198503050039，'),
                    ([4, 20, 92, 38], '电话 13800138000。'),
                ), 1):
                    blocks.append({'blockId': f'p{number:04d}-b{index:04d}', 'bbox': box, 'text': text})
                    texts.append(text)
            pages.append(page(number, 96, 64, image if blocks else blank, blocks))
        materials.append({'documentId': f'm{doc}', 'text': '\n'.join(texts), 'pages': pages})
    receipt = receipt_of(materials)
    listing = review.findings_list(receipt)
    decision = {'resolutionVersion': listing['resolutionVersion'],
                'entries': [{'rowId': row['rowId'], 'documentId': row['documentId'], 'state': 'confirm'}
                            for row in listing['rows']]}
    documents = [{'documentId': mat['documentId'], 'text': mat['text']} for mat in materials]
    draft = manual.replay(manual.new_journal(listing['reviewVersion'], SALT), documents, listing, SALT)
    return materials, receipt, decision, draft, source_documents(documents, {m['documentId'] for m in materials})


class LargeCaseDelivery(unittest.TestCase):
    def test_89_pages_overlap_blank_page_and_keep_conflict(self):
        materials, receipt, decision, draft, _ = region_fixture([89])
        suggested = regions.plan_regions(materials, receipt)
        self.assertEqual(suggested['stats']['pageCount'], 89)
        self.assertGreater(suggested['stats']['occurrenceCount'], 100)
        self.assertEqual(suggested['materials'][0]['pages'][11]['blocks'], [])
        final = regions.plan_final_regions(materials, receipt, decision, draft)
        self.assertTrue(final['publishable'])
        rendered = regions.render_region_plan(materials, suggested)['materials'][0]['pages'][8]
        self.assertEqual(rendered['output']['boxPixelCount'], 88 * 34)
        self.assertEqual(rendered['output']['outsideChangedPixelCount'], 0)
        materials[0]['pages'][11]['image'] = materials[0]['pages'][8]['image']
        nonblank = regions.plan_regions(materials, receipt)
        with self.assertRaisesRegex(regions.RegionError, 'TEXT_MISMATCH'):
            regions.render_region_plan(materials, nonblank)
        kept = copy.deepcopy(decision)
        kept['entries'][0]['state'] = 'keep'
        with self.assertRaisesRegex(regions.RegionError, 'KEEP_MASK_CONFLICT'):
            regions.plan_final_regions(materials, receipt, kept, draft)

    def test_3000_pages_write_worker_receipt_larger_than_one_mib(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            request, job, _, _ = prepare(root, fixture=region_fixture([1000] * 3, text_per_page=False))
            with patch.object(worker, '_case_inputs', return_value=(root, job)), patch.object(
                worker, '_open_verified', side_effect=lambda path, *_: os.open(path, os.O_RDONLY)
            ):
                plan = worker.case_region_final_plan(request, job)['receipt']
                request['params']['input']['planDigest'] = plan['planDigest']
                result = worker.case_region_render(request, job)['receipt']
            raw = (job / 'region-output' / 'receipt.json').read_bytes()
            self.assertGreater(len(raw), 1024**2)
            self.assertEqual(len(result['pages']), 3000)
            self.assertEqual(json.loads(raw), result)
            self.assertTrue(all(item['outsideChangedPixelCount'] == 0 for item in result['pages']))

    def test_large_sanitized_text_and_more_than_1280_pages_publish_atomically(self):
        fixture = published.SealedPublisher('test_valid_package_publishes_only_sealed_files_and_derived_index')
        fixture.setUp()
        self.addCleanup(fixture.doCleanups)
        params = fixture.request['params']
        safe = safe_markdown.sanitize_with_text([{
            'documentId': published.DOCUMENT_ID, 'markdown': '合成脱敏正文。\n' * 65_000,
        }], published.RELEASE_ID)
        for item, body in zip(params['safeText']['files'], (
            safe['documents'][0]['markdown'].encode(), agent_index._encode_document(safe['report'])
        )):
            (fixture.package / item['name']).write_bytes(body)
            item.update(bytes=len(body), sha256=digest(body))
        for index in range(1280):
            body = regions.encode_image(1, 1, 3, index.to_bytes(3, 'big'))
            sha = digest(body)
            path = fixture.page_dir / (sha + '.png')
            path.write_bytes(body)
            params['safePages'].append(dict(sha256=sha, bytes=len(body), identity=published.identity(path)))
        params['reportDigest'] = safe['report']['reportDigest']
        names = ('releaseId', 'safeText', 'safePages')
        plan = dict(fixture.request, method='publish.plan', params={key: params[key] for key in names})
        receipt = worker._dispatch_publish(worker._validate(plan), fixture.case)['receipt']
        self.assertEqual(len(receipt['materialByteSizes']), 1282)
        self.assertGreater(max(receipt['materialByteSizes']), 1024**2)
        binding = {'workspaceId': plan['caseId'], 'epochId': '743b295a-2b85-4bd5-877e-f7b1572269b4'}
        plan['params']['publicationBinding'] = binding
        planned = worker._dispatch_publish(worker._validate(plan), fixture.case)['receipt']
        target = fixture.case / '05_发布暂存' / 'publication-candidates' / plan['jobId']
        names = [item['name'] for item in params['safeText']['files']]
        names.extend('assets/' + item['sha256'] + '.png' for item in params['safePages'])
        names.append('案件材料索引.md')
        for name in names:
            path = target / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b'')
        prepared = dict(plan, method='publish.prepare', params={
            **plan['params'], **{key: planned[key] for key in ('sourcePlanDigest', 'indexDigest', 'reportDigest')},
            'candidate': {'path': str(target), 'identity': published.identity(target),
                          'files': [{'name': name, 'identity': published.identity(target / name)} for name in names]},
        })
        self.assertEqual(worker._dispatch_publish(worker._validate(prepared), fixture.case)['receipt'], planned)
        self.assertGreater((target / fixture.doc_name).stat().st_size, 1024**2)
        params.update(sourcePlanDigest=receipt['sourcePlanDigest'], indexDigest=receipt['indexDigest'])
        result = worker._dispatch_publish(worker._validate(fixture.request), fixture.root)
        self.assertEqual(result['receipt']['reached'], list(atomic_release.CHECKPOINTS))
        version = fixture.root / 'versions' / published.RELEASE_ID
        self.assertEqual(len(list((version / 'assets').iterdir())), 1281)
        self.assertGreater((version / fixture.doc_name).stat().st_size, 1024**2)

    def test_editable_word_can_reopen_more_than_one_mib_of_text(self):
        source = ('合成案卷【人名1】。\n' * 48_000).strip()
        model = artifact_word.prepare('txt', source)
        expected = model['text'].replace('【人名1】', '张三')
        word = artifact_word.render(model, {'【人名1】': '张三'}, expected)
        with zipfile.ZipFile(BytesIO(word)) as archive:
            xml = archive.read('word/document.xml')
            self.assertGreater(len(xml), 1024**2)
            self.assertNotIn('【人名1】'.encode(), xml)
            self.assertIn('张三'.encode(), xml)
        body, _, _ = artifact_word.safe_body(word)
        self.assertEqual(artifact_word.visible(body), expected)

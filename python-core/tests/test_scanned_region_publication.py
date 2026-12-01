"""One staged OCR page through final masks, safe text and the v2 publish worker."""
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from uuid import uuid4

sys.dont_write_bytecode = True
sys.path[:0] = [str(Path(__file__).resolve().parents[1]), str(Path(__file__).resolve().parent)]
from desensitizer_core import sensitive, sidecar_worker as worker
from desensitizer_core.publish import atomic_release
from desensitizer_core.sensitive import decisions, manual, regions, review
from test_final_regions import ACTOR, AT, SALT
from test_mineru_ocr import native_identity


def digest(body):
    return hashlib.sha256(body).hexdigest()


def request(case, job_id, method, params):
    return worker._validate({'protocolVersion': 1, 'type': 'request', 'caseId': case.name,
        'jobId': job_id, 'requestId': str(uuid4()), 'method': method, 'timeoutMs': 120000,
        'params': params})


def staged_job(case, method, index, image, extra=None):
    job = case / '02_解析中间产物' / str(uuid4())
    staging = job / 'region-input'
    staging.mkdir(parents=True)
    page = staging / 'page-0001-0001.png'
    page.write_bytes(image)
    source = {'name': page.name, 'documentId': index['materials'][0]['documentId'], 'page': 1,
              'identity': native_identity(page), 'bytes': len(image), 'sha256': digest(image)}
    body = json.dumps(dict(index, pages=[source]), ensure_ascii=False).encode('utf-8')
    index_file = staging / 'index.json'
    index_file.write_bytes(body)
    ref = {'indexIdentity': native_identity(index_file), 'indexBytes': len(body), 'indexSha256': digest(body)}
    frame = request(case, job.name, method, {'inputPath': str(case), 'inputIdentity': native_identity(case),
        'outputPath': str(job), 'outputDirectoryIdentity': native_identity(job), 'format': 'txt',
        'sourceSha256': ref['indexSha256'], 'input': {**ref, **(extra or {})}})
    return job, worker._dispatch_case(frame, job, None)['receipt']


class ScannedRegionPublication(unittest.TestCase):
    def test_original_resolution_and_reviewed_tokens_reach_same_candidate(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        case = Path(temp.name).resolve() / '案件 空间' / str(uuid4())
        values = {'name': '张测试', 'phone': '13800138000', 'id_card': '110105199001011232',
                  'email': 'ops@example.com'}
        lines = ['姓名：' + values['name'], 'Mobile：' + values['phone'],
                 'ID:' + values['id_card'], 'Email: ' + values['email']]
        # Replay the four OCR lines at the original PDFium resolution. The
        # installed DMG test supplies the real glyph rasterizer and PaddleOCR.
        width, height = 2400, 1121
        pixels = bytearray(b'\xff') * (width * height * 3)
        blocks = []
        for i, line in enumerate(lines):
            left, top = 112, 64 + 215 * i
            right, bottom = left + len(line) * 40, top + 80
            blocks.append({'blockId': f'p0001-b{i + 1:04d}', 'bbox': [left, top, right, bottom], 'text': line})
            start = ((top + 10) * width + left + 2) * 3
            pixels[start:start + 90] = bytes(90)
        image = regions.encode_image(width, height, 3, pixels)
        doc = {'documentId': str(uuid4()), 'text': '\n'.join(lines)}
        self.assertEqual(digest(doc['text'].encode('utf-8')),
                         '684ceef5e817130dc6182d36b508a573761cf082482691267316a885830788df')
        receipt = sensitive.resolve([doc], {'policyVersion': sensitive.POLICY_VERSION, 'enabled': list(values)})
        listing = review.findings_list(receipt)
        self.assertEqual({row['categoryId']: row['text'] for row in listing['rows']}, values)
        trail = decisions.new_journal(listing['resolutionVersion'], SALT)
        for row in listing['rows']:
            trail = decisions.decide(trail, listing, SALT, row['rowId'], 'confirm', ACTOR, AT)
        index = {'version': 'region-input-v2', 'sourceKind': 'ocr-verified-files', 'receipt': receipt,
            'caseDocuments': [dict(doc, sourceKind='ocr', sourceSha256=digest(image),
                                   jobId=str(uuid4()), routeJobId=str(uuid4()))],
            'materials': [dict(doc, pages=[{'page': 1, 'width': width, 'height': height, 'channels': 3,
                'imageSha256': digest(image), 'blocks': blocks}])],
            'decision': decisions.replay(trail, listing, SALT),
            'manualDraft': manual.compose([doc], listing, manual.new_journal(listing['reviewVersion'], SALT), SALT)}

        _, final = staged_job(case, 'sensitive.region-final-plan', index, image)
        self.assertTrue(final['publishable'])
        boxes = final['materials'][0]['pages'][0]['boxes']
        self.assertEqual([box['bbox'] for box in boxes], [block['bbox'] for block in blocks])
        self.assertEqual({row for box in boxes for row in box['rowIds']}, {row['rowId'] for row in listing['rows']})
        render_job, render = staged_job(case, 'sensitive.region-render', index, image, {'planDigest': final['planDigest']})
        painted, = render['pages']
        self.assertNotEqual(painted['sha256'], digest(image))
        self.assertGreater(painted['changedPixelCount'], 0)
        self.assertEqual(painted['outsideChangedPixelCount'], 0)
        safe_png = case / '05_发布暂存' / 'regions' / 'pages' / (painted['sha256'] + '.png')
        safe_png.parent.mkdir(parents=True)
        shutil.copyfile(render_job / 'region-output' / painted['name'], safe_png)
        release_id = str(uuid4())
        text_job, sealed = staged_job(case, 'sensitive.publish-safe-text', index, image,
            {'releaseId': release_id, 'expectedContextDigest': final['contextDigest']})
        package = text_job / 'publish-safe-text'
        files = [dict(item, identity=native_identity(package / item['name'])) for item in sealed['files']]
        params = {'releaseId': release_id, 'publicationBinding': {'workspaceId': case.name, 'epochId': str(uuid4())},
            'safeText': {'packagePath': str(package), 'packageIdentity': native_identity(package),
                         'contextDigest': sealed['contextDigest'], 'files': files},
            'safePages': [{'sha256': painted['sha256'], 'bytes': painted['bytes'], 'identity': native_identity(safe_png)}]}
        plan = worker._dispatch_publish(request(case, str(uuid4()), 'publish.plan', params), case)['receipt']
        candidate = case / '05_发布暂存' / 'publication-candidates' / str(uuid4())
        names = [item['name'] for item in files] + ['assets/' + safe_png.name, '案件材料索引.md']
        for name in names:
            path = candidate / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.touch()
        params.update({key: plan[key] for key in ('sourcePlanDigest', 'indexDigest', 'reportDigest')})
        params['candidate'] = {'path': str(candidate), 'identity': native_identity(candidate),
            'files': [{'name': name, 'identity': native_identity(candidate / name)} for name in names]}
        prepared = worker._dispatch_publish(request(case, candidate.name, 'publish.prepare', params), case)['receipt']
        self.assertEqual(prepared, plan)
        entries = []
        for name in sorted(names):
            body = (candidate / name).read_bytes()
            entries.append({'path': name, 'byteSize': len(body), 'digest': digest(body)})
        self.assertEqual(atomic_release.content_digest(entries), plan['candidateContentDigest'])
        exported = (candidate / files[0]['name']).read_bytes()
        self.assertEqual(digest(exported), files[0]['sha256'])
        text = exported.decode('utf-8')
        for row in listing['rows']:
            self.assertNotIn(row['text'], text)
            self.assertIn(row['suggestedToken'], text)
        output = (candidate / 'assets' / safe_png.name).read_bytes()
        self.assertEqual(digest(output), painted['sha256'])
        self.assertEqual(regions.read_dimensions(output), (width, height, 3))


if __name__ == '__main__':
    unittest.main()

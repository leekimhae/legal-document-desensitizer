"""Verify the received report binding and replay four known synthetic texts.

No native job, target process, signature writer or publication is invoked.
"""
import argparse
import copy
import hashlib
import json
import sys
import unittest
import zipfile
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
REPO = HERE.parents[4]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core.publish import safe_markdown
from desensitizer_core.sensitive import signature

RELEASE = '17bfe905-f281-42bd-8c3a-c7badd2115ec'
WORKSPACE = '6c0b6283-3d31-4ec1-addc-cdc81b1176fc'
MANIFEST_SHA = 'f487cabc642d465946555531cfc8fac2149f0ee5258b3a47f7d7ef20533af712'
REPORT_DIGEST = 'f4d07751b1e56f495d5c6aad2769918a6a685136c8f06841c9fff3483089018b'
REPORT_FILE_SHA = '7b44dbf5b5e186ab286ec5a803945fcdb7430ae77663700085af0a0a89bd2475'
ZIP_SHA = '4b5abbdefdc960e9dc1faafa26c1aeff011e2d91b573d072db08349f835745ab'


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def decode(raw):
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError('Duplicate JSON key')
            result[key] = value
        return result
    return json.loads(raw.decode('utf-8'), object_pairs_hook=unique)


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8')


def load():
    manifest_raw = (HERE / 'manifest.json').read_bytes()
    report_raw = (HERE / 'safety-report.json').read_bytes()
    return manifest_raw, report_raw, decode(manifest_raw), decode(report_raw)


def replay(report):
    parsed = HERE.parent / 'raw-region-source-review-20261015/parsed'
    jobs = [
        ('b4f57abf-9969-4751-bae3-ad6ddc29e41e', 'synthetic-small-scan.pdf', True),
        ('9157fc91-6126-49d7-9630-ac85a49ae461', 'docx-structure.docx', False),
        ('8d94947e-3d85-4c67-be56-e416e630f41f', 'doc-08.txt', False),
        ('dda6d4f6-9b4e-4bc6-93b6-2fbeac482b62', 'text-chinese.pdf', False),
    ]
    by_digest = {}
    for job, name, replace_company in jobs:
        source_file = 'ocr.json' if replace_company else 'document.md'
        raw = (parsed / job / source_file).read_bytes()
        text = ('\n'.join(block['text'] for block in decode(raw)['blocks'])
                if replace_company else raw.decode('utf-8'))
        if replace_company:
            if text.count('星河公司') != 2:
                raise ValueError('Unexpected OCR company count')
            text = text.replace('星河公司', '【企业1】')
        digest = sha(text.encode('utf-8'))
        if digest in by_digest:
            raise ValueError('Ambiguous source digest')
        by_digest[digest] = (text, name, sha(raw))
    inputs, mappings = [], []
    for document in report['documents']:
        text, name, source_sha = by_digest[document['sourceDigest']]
        inputs.append({'documentId': document['documentId'], 'markdown': text})
        mappings.append({'documentId': document['documentId'], 'sourceName': name,
                         'receivedParserBytesSha256': source_sha,
                         'projectedSourceDigest': document['sourceDigest']})
    return safe_markdown.sanitize_with_text(inputs, RELEASE), mappings


class ReceivedReportTests(unittest.TestCase):
    def test_archive_and_member_bytes_match_received_files(self):
        self.assertEqual(sha((HERE / 'manifest.zip').read_bytes()), ZIP_SHA)
        with zipfile.ZipFile(HERE / 'manifest.zip') as archive:
            self.assertEqual(archive.namelist(), ['manifest.json', 'safety-report.json'])
            self.assertIsNone(archive.testzip())
            for name in archive.namelist():
                self.assertEqual(archive.read(name), (HERE / name).read_bytes())

    def test_both_distinct_report_hashes_and_ui_manifest_bind(self):
        manifest_raw, report_raw, manifest, report = load()
        self.assertEqual(sha(manifest_raw), MANIFEST_SHA)
        self.assertEqual(sha(report_raw), REPORT_FILE_SHA)
        self.assertNotEqual(REPORT_FILE_SHA, REPORT_DIGEST)
        self.assertEqual(signature.report_digest(report), REPORT_DIGEST)
        self.assertEqual(report['reportDigest'], REPORT_DIGEST)
        self.assertEqual(manifest['provenance']['reportDigest'], REPORT_DIGEST)
        self.assertEqual(manifest['workspaceId'], WORKSPACE)
        self.assertEqual(manifest['releaseId'], report['releaseId'])
        self.assertEqual(report['releaseId'], RELEASE)
        self.assertEqual(manifest_raw, canonical(manifest))
        self.assertEqual(sha(canonical(manifest['entries'])), manifest['contentDigest'])
        self.assertEqual(manifest['counts']['entryCount'], len(manifest['entries']))
        self.assertEqual(manifest['counts']['byteCount'], sum(e['byteSize'] for e in manifest['entries']))
        entry = next(e for e in manifest['entries'] if e['path'] == 'safety-report.json')
        self.assertEqual((entry['digest'], entry['byteSize']), (sha(report_raw), len(report_raw)))

    def test_all_four_report_bodies_reproduce_and_safe_text_hashes_match_manifest(self):
        _, _, manifest, report = load()
        rebuilt, mappings = replay(report)
        self.assertEqual(len(mappings), 4)
        self.assertEqual(rebuilt['report'], report)
        entries = {e['path']: e for e in manifest['entries']}
        for document in rebuilt['documents']:
            relative = document['path'].removeprefix(f'versions/{RELEASE}/')
            raw = document['markdown'].encode('utf-8')
            self.assertEqual((sha(raw), len(raw)),
                             (entries[relative]['digest'], entries[relative]['byteSize']))

    def test_only_docx_external_link_contributes_refused_reference(self):
        _, _, _, report = load()
        self.assertTrue(report['stats']['converged'])
        self.assertEqual(report['stats']['documentCount'], 4)
        self.assertEqual(report['stats']['refusedReferenceCount'], 1)
        blocked = [d for d in report['documents'] if d['stats']['refusedReferenceCount']]
        self.assertEqual(len(blocked), 1)
        self.assertEqual(blocked[0]['sourceDigest'],
                         '9d4c95a394311108a87d417c4387e2b9f9ce84c479e59f4bd8c56e97843bb784')
        self.assertEqual([(f['kind'], f['scheme'], f['start'], f['end'])
                          for f in blocked[0]['findings']], [('external-link', 'https', 115, 153)])
        pdf = next(d for d in report['documents'] if d['sourceDigest'] ==
                   '8ce22bf3c211a4d178fbc3186c3618d232a8b4cc4f24bf5ccd9c19a2b7ced18e')
        self.assertEqual(pdf['stats']['refusedReferenceCount'], 0)
        self.assertEqual(pdf['findings'][0]['codepoint'], 12)

    def test_actual_bound_report_reproduces_blocked_and_tampering_is_drift(self):
        _, _, manifest, report = load()
        with self.assertRaises(signature.SignatureError) as caught:
            signature._checked_report(manifest, report)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_REPORT_BLOCKED')
        changed = copy.deepcopy(report)
        changed['stats']['refusedReferenceCount'] = 0
        with self.assertRaises(signature.SignatureError) as caught:
            signature._checked_report(manifest, changed)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_REPORT_DRIFT')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--write-result', action='store_true')
    args = parser.parse_args()
    result = unittest.TextTestRunner(verbosity=2).run(
        unittest.defaultTestLoader.loadTestsFromTestCase(ReceivedReportTests))
    if result.wasSuccessful():
        _, _, manifest, report = load()
        _, mappings = replay(report)
        receipt = {'schemaVersion': 1, 'scope': 'received publication manifest/report and local pure report-gate replay',
            'workspaceId': WORKSPACE, 'releaseId': RELEASE, 'zipSha256': ZIP_SHA,
            'manifestFileSha256': MANIFEST_SHA, 'reportFileSha256': REPORT_FILE_SHA,
            'reportDigest': REPORT_DIGEST, 'documentCount': 4, 'manifestEntryCount': 8,
            'reportFullyReproducedFromReceivedTexts': True, 'safeTextExpectedHashesMatchManifest': True,
            'converged': True, 'refusedReferenceCount': 1, 'sourceMapping': mappings,
            'confirmedReportCause': 'DOCX external-link https retained as historical refusal count after cleanup',
            'signatureReportGate': 'SENSITIVE_SIGN_REPORT_BLOCKED',
            'textPdfFormFeedAlsoRemovedButNotRefusedReference': True,
            'targetRuntimeOrPublicationHeadDirectlyObserved': False,
            'publishedPayloadBytesAllReceived': False, 'successfulSignatureVerified': False,
            'productModified': False,
            'nextAction': 'preserve this refusal; independently test access, read and revoke; separate clean signature positive later',
            'gates': {'functionalAcceptance': False, 'cleanEnvironmentVerified': False,
                'offlineAcceptance': False, 'formalAcceptance': False, 'distributionAllowed': False,
                'productionReady': False, 'wb09Ready': False}}
        if args.write_result:
            (HERE / 'receipt.json').write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        print(json.dumps({'tests': result.testsRun, 'passed': True, 'reportCauseConfirmed': True,
                          'fullReportReproduced': True, 'targetSignatureSucceeded': False}))
    raise SystemExit(0 if result.wasSuccessful() else 1)

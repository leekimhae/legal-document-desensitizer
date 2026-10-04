"""WB-04a: publisher sees only sealed, identity-bound safe files."""
import copy
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).absolute().parents[1]))

from desensitizer_core import sidecar_worker as worker  # noqa: E402
from desensitizer_core.publish import agent_index, atomic_release, release_allowlist, safe_markdown  # noqa: E402


RELEASE_ID = 'f354bf13-c393-4ab6-8e80-6b0ac6747ac4'
DOCUMENT_ID = 'a1b2c3d4-1111-4a11-8a11-111111111111'
JOB_ID = 'e2fef54f-25a6-4e0e-a6aa-3822856980bf'
CASE_JOB_ID = '341e4f3b-81d9-481a-8a1f-fd9c77875a36'
CASE_ID = 'e19cb57a-d904-4516-bcc4-a959ed58d0ce'
PNG = bytes.fromhex('89504e470d0a1a0a') + b'\0' * 24


def identity(path):
    info = os.stat(path)
    return f'{info.st_dev & 0xffffffff:08x}:{info.st_ino:016x}'


def checked_open(path, expected, directory=False):
    info = os.stat(path, follow_symlinks=False)
    if identity(path) != expected or os.path.islink(path) or os.path.isdir(path) != directory:
        raise worker.WorkerError()
    return os.open(os.devnull if directory else path, os.O_RDONLY)


class SealedPublisher(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        base = Path(self.temp.name)
        self.case = base / CASE_ID
        self.package = self.case / '02_解析中间产物' / CASE_JOB_ID / 'publish-safe-text'
        (self.package / 'documents').mkdir(parents=True)
        self.page_dir = self.case / '05_发布暂存' / 'regions' / 'pages'
        self.page_dir.mkdir(parents=True)
        self.root = base / 'external' / '02_Agent脱敏材料'
        self.root.mkdir(parents=True)
        self.release = safe_markdown.sanitize_with_text([
            {'documentId': DOCUMENT_ID, 'markdown': '# 安全文书\n'}], RELEASE_ID)
        self.report = self.release['report']
        self.report_body = agent_index._encode_document(self.report)
        self.doc_name = f'documents/{DOCUMENT_ID}.md'
        self.doc_body = self.release['documents'][0]['markdown'].encode('utf-8')
        (self.package / self.doc_name).write_bytes(self.doc_body)
        (self.package / 'safety-report.json').write_bytes(self.report_body)
        self.page_digest = hashlib.sha256(PNG).hexdigest()
        (self.page_dir / f'{self.page_digest}.png').write_bytes(PNG)
        files = [
            {'name': self.doc_name, 'bytes': len(self.doc_body),
             'sha256': hashlib.sha256(self.doc_body).hexdigest(),
             'identity': identity(self.package / self.doc_name)},
            {'name': 'safety-report.json', 'bytes': len(self.report_body),
             'sha256': hashlib.sha256(self.report_body).hexdigest(),
             'identity': identity(self.package / 'safety-report.json')},
        ]
        materials = [{'path': self.doc_name, 'byteSize': files[0]['bytes'],
                      'digest': files[0]['sha256']},
                     {'path': f'assets/{self.page_digest}.png', 'byteSize': len(PNG),
                      'digest': self.page_digest}]
        source = release_allowlist.plan_entries(materials)
        index, self.instructions = agent_index.plan_index(materials, self.report)
        self.request = {'protocolVersion': 1, 'type': 'request',
                        'requestId': 'c1869f49-b152-4343-a9e0-1218a0bab4f5',
                        'caseId': CASE_ID,
                        'jobId': JOB_ID, 'method': 'publish.publish', 'timeoutMs': 120000,
                        'params': {'rootPath': str(self.root),
                                   'rootIdentity': identity(self.root),
                                   'rootKey': atomic_release._root_key(str(self.root)),
                                   'releaseId': RELEASE_ID,
                                   'sourcePlanDigest': source['planDigest'],
                                   'indexDigest': index['indexDigest'],
                                   'reportDigest': self.report['reportDigest'],
                                   'safeText': {'packagePath': str(self.package),
                                                'packageIdentity': identity(self.package),
                                                'contextDigest': 'a' * 64,
                                                'files': files},
                                   'safePages': [{'sha256': self.page_digest, 'bytes': len(PNG),
                                                  'identity': identity(self.page_dir / f'{self.page_digest}.png')}]}}
        self.open = patch.object(worker, '_open_verified', side_effect=checked_open)
        self.sid = patch('desensitizer_core.publish.windows_acl.current_appcontainer_sid', return_value=None)
        self.open.start()
        self.sid.start()
        self.addCleanup(self.open.stop)
        self.addCleanup(self.sid.stop)

    def test_valid_package_publishes_only_sealed_files_and_derived_index(self):
        self.assertEqual(worker._validate(copy.deepcopy(self.request)), self.request)
        result = worker._dispatch_publish(self.request, self.root)
        self.assertEqual(result['operation'], 'publish')
        self.assertEqual(result['receipt']['current']['releaseId'], RELEASE_ID)
        self.assertEqual(set(result['receipt']['current']),
                         {'releaseId', 'manifestSha256'})
        self.assertEqual(result['receipt']['reached'], list(atomic_release.CHECKPOINTS))
        version = self.root / 'versions' / RELEASE_ID
        self.assertEqual((version / self.doc_name).read_bytes(), self.doc_body)
        self.assertEqual((version / f'assets/{self.page_digest}.png').read_bytes(), PNG)
        self.assertEqual((version / 'safety-report.json').read_bytes(), self.report_body)
        self.assertEqual((version / '案件材料索引.md').read_text(encoding='utf-8'),
                         self.instructions)
        self.assertNotIn(str(self.case), json.dumps(result, ensure_ascii=False))

    def test_drift_and_wrong_identity_refuse_before_journal_or_candidate(self):
        for edit in ('text', 'image', 'identity', 'digest', 'report'):
            with self.subTest(edit=edit):
                changed = copy.deepcopy(self.request)
                if edit == 'text':
                    (self.package / self.doc_name).write_bytes(b'tampered')
                elif edit == 'image':
                    (self.page_dir / f'{self.page_digest}.png').write_bytes(b'tampered')
                elif edit == 'identity':
                    changed['params']['safeText']['files'][0]['identity'] = '00000000:0000000000000000'
                elif edit == 'digest':
                    changed['params']['sourcePlanDigest'] = '0' * 64
                else:
                    changed['params']['reportDigest'] = '0' * 64
                with self.assertRaises(worker.EngineError) as caught:
                    worker._dispatch_publish(changed, self.root)
                self.assertTrue(caught.exception.code.startswith('SENSITIVE_'))
                self.assertEqual(list(self.root.iterdir()), [])
                self.assertFalse(any(p.name.startswith('.CaseRedactor.publish-state')
                                     for p in self.root.parent.iterdir()))
                (self.package / self.doc_name).write_bytes(self.doc_body)
                (self.page_dir / f'{self.page_digest}.png').write_bytes(PNG)

    def test_over_budget_refuses_before_engine_write(self):
        for edit in ('file-size', 'entries'):
            with self.subTest(edit=edit):
                changed = copy.deepcopy(self.request)
                if edit == 'file-size':
                    changed['params']['safePages'][0]['bytes'] = atomic_release.MAX_FILE_BYTES + 1
                else:
                    changed['params']['safePages'] *= atomic_release.MAX_ENTRIES
                with self.assertRaises(worker.EngineError) as caught:
                    worker._dispatch_publish(changed, self.root)
                self.assertIn(caught.exception.code,
                              ('SENSITIVE_PUBLISH_ENTRY_TOO_LARGE',
                               'SENSITIVE_PUBLISH_TOO_MANY_ENTRIES'))
                self.assertEqual(list(self.root.iterdir()), [])

    def test_change_after_preflight_keeps_unfinished_evidence_for_explicit_recovery(self):
        original = atomic_release.publish
        document = self.package / self.doc_name

        def alter_after_preflight(*args, **kwargs):
            document.write_bytes(b'tampered after preflight')
            return original(*args, **kwargs)

        with patch.object(atomic_release, 'publish', side_effect=alter_after_preflight):
            with self.assertRaises(worker.EngineError) as caught:
                worker._dispatch_publish(self.request, self.root)
        self.assertEqual(caught.exception.code, 'SENSITIVE_RELEASE_PLAN_STALE')
        self.assertFalse((self.root / 'versions' / RELEASE_ID).exists())
        self.assertTrue(any(p.name.startswith('.CaseRedactor.publish-state')
                            for p in self.root.parent.iterdir()))
        self.assertTrue(any(p.name.startswith('.CaseRedactor.publish-staging-')
                            for p in self.root.parent.iterdir()))

    def test_early_failure_staging_name_matches_job_for_targeted_recovery(self):
        expected_name = atomic_release._staging_prefix(str(self.root)) + JOB_ID

        def interrupt(stage):
            if stage == 'staging-created':
                raise RuntimeError('injected early stop')

        with self.assertRaisesRegex(RuntimeError, 'injected early stop'):
            worker._dispatch_publish(self.request, self.root, checkpoint=interrupt)

        self.assertTrue((self.root.parent / expected_name).is_dir())
        snapshot = atomic_release.inspect(str(self.root))
        self.assertEqual(snapshot['staging'], [expected_name])
        self.assertEqual(snapshot['journal']['state'], 'staging')
        self.assertEqual(snapshot['journal']['staging'], expected_name)
        self.assertIn('staging:unpublished-candidate', snapshot['issues'])
        self.assertIn('journal:in-flight', snapshot['issues'])
        self.assertFalse((self.root / 'versions' / RELEASE_ID).exists())

    def test_rejects_extra_raw_input_fields_and_wrong_package_layout(self):
        changed = copy.deepcopy(self.request)
        changed['params']['rawOcrPath'] = str(self.case / 'raw.txt')
        with self.assertRaises(worker.ProtocolError):
            worker._validate(changed)
        changed = copy.deepcopy(self.request)
        changed['params']['safeText']['packagePath'] = str(self.case / 'raw')
        with self.assertRaises(worker.EngineError):
            worker._dispatch_publish(changed, self.root)
        changed['params']['safeText']['packagePath'] = str(
            self.case / '02_解析中间产物' / 'not-a-uuid' / 'publish-safe-text')
        with self.assertRaises(worker.EngineError):
            worker._dispatch_publish(changed, self.root)


if __name__ == '__main__':
    unittest.main()

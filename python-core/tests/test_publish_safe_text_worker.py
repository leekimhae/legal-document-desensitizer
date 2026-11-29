"""WB-04a's case-confined safe-text package; no release root is granted."""
import copy
import hashlib
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path[:0] = [str(REPO / 'python-core'), str(Path(__file__).parent)]

from desensitizer_core import sidecar_worker as worker  # noqa: E402
from desensitizer_core.sensitive import regions  # noqa: E402
from desensitizer_core.publish import final_text  # noqa: E402
from test_publish_final_text import empty_draft  # noqa: E402
from test_region_worker_products import prepare  # noqa: E402

RELEASE_ID = 'a02f3515-77bb-4f28-96d5-b33c4ad73911'


class SafeTextPackage(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.request, self.job, self.index, _ = prepare(self.root)
        self.index['manualDraft'] = empty_draft(self.index['materials'], self.index['receipt'])
        index_body = json.dumps(self.index, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
        (self.job / 'region-input' / 'index.json').write_bytes(index_body)
        self.request['params']['input'].update({
            'indexSha256': hashlib.sha256(index_body).hexdigest(), 'indexBytes': len(index_body)})
        context = regions.plan_final_regions(self.index['materials'], self.index['receipt'],
            self.index['decision'], self.index['manualDraft'], verified_images=True,
            case_documents=self.index['caseDocuments'])
        self.request['method'] = 'sensitive.publish-safe-text'
        self.request['params']['sourceSha256'] = self.request['params']['input']['indexSha256']
        self.request['params']['input'].update({
            'releaseId': RELEASE_ID, 'expectedContextDigest': context['contextDigest']})
        self.open = patch.object(worker, '_open_verified',
                                 side_effect=lambda path, _identity, directory=False:
                                 os.open(path, os.O_RDONLY))
        self.inputs = patch.object(worker, '_case_inputs', return_value=(self.root, self.job))
        self.open.start()
        self.inputs.start()
        self.addCleanup(self.open.stop)
        self.addCleanup(self.inputs.stop)

    def test_package_contains_only_recomputed_safe_text_and_fixed_named_files(self):
        result = worker.case_publish_safe_text(self.request, self.job)
        receipt = result['receipt']
        self.assertEqual(set(receipt), {'releaseId', 'contextDigest', 'reportDigest', 'files'})
        self.assertEqual(receipt['releaseId'], RELEASE_ID)
        self.assertEqual(result['engine'], 'sensitive')
        self.assertEqual(result['operation'], 'publish-safe-text')
        self.assertEqual(len(receipt['files']), 2)
        for item in receipt['files']:
            self.assertEqual(set(item), {'name', 'bytes', 'sha256'})
            self.assertNotIn('..', item['name'].split('/'))
            body = (self.job / 'publish-safe-text' / item['name']).read_bytes()
            self.assertEqual((len(body), hashlib.sha256(body).hexdigest()),
                             (item['bytes'], item['sha256']))
        self.assertEqual(len(list((self.job / 'publish-safe-text' / 'documents').iterdir())), 1)
        report = json.loads((self.job / 'publish-safe-text' / 'safety-report.json').read_text(encoding='utf-8'))
        self.assertEqual(report['reportDigest'], receipt['reportDigest'])
        document_body = (self.job / 'publish-safe-text' / receipt['files'][0]['name']).read_text(encoding='utf-8')
        self.assertEqual(hashlib.sha256(document_body.encode('utf-8')).hexdigest(),
                         report['documents'][0]['safeDigest'])
        self.assertNotIn('110101198503050039', document_body)
        self.assertNotIn('110101198503050039', json.dumps(report, ensure_ascii=False))
        self.assertIn('李四', document_body)
        self.assertNotIn('m1', json.dumps(receipt))
        self.assertNotIn(str(self.root), json.dumps(receipt))
        self.assertNotIn('publish-safe-text.tmp', [p.name for p in self.job.iterdir()])

    def test_mixed_package_preserves_all_four_texts_and_non_ocr_manual_replacements(self):
        root = self.root / 'mixed'
        request, job, index, _ = prepare(root, mixed=True)
        try:
            context = regions.plan_final_regions(index['materials'], index['receipt'],
                index['decision'], index['manualDraft'], verified_images=True,
                case_documents=index['caseDocuments'])
        except TypeError as error:
            self.fail('Mixed safe-text publication needs the complete source scope: ' + str(error))
        request['method'] = 'sensitive.publish-safe-text'
        request['params']['sourceSha256'] = request['params']['input']['indexSha256']
        request['params']['input'].update(releaseId=RELEASE_ID,
                                         expectedContextDigest=context['contextDigest'])
        with patch.object(worker, '_case_inputs', return_value=(root, job)):
            result = worker.case_publish_safe_text(request, job)['receipt']
        documents = [item for item in result['files'] if item['name'].startswith('documents/')]
        self.assertEqual(len(documents), 4)
        text = '\n'.join((job / 'publish-safe-text' / item['name']).read_text(encoding='utf-8')
                         for item in documents)
        self.assertNotIn('13800138000', text)
        self.assertNotIn('长安镇', text)
        self.assertNotIn('星河公司', text)
        self.assertIn('【地址1】', text)
        self.assertIn('普通说明材料', text)

    def test_text_only_package_binds_the_whole_cohort_without_a_render(self):
        index = self.index
        index['materials'] = []
        index['pages'] = []
        # A missing OCR material must never silently take the no-image path.
        with self.assertRaises(regions.RegionError):
            regions.plan_final_regions([], index['receipt'], index['decision'],
                index['manualDraft'], verified_images=True, case_documents=index['caseDocuments'])
        index['caseDocuments'][0]['sourceKind'] = 'verified-text'
        body = json.dumps(index, ensure_ascii=False).encode('utf8')
        (self.job / 'region-input' / 'index.json').write_bytes(body)
        params = self.request['params']
        params['input'].update(indexSha256=hashlib.sha256(body).hexdigest(), indexBytes=len(body))
        params['sourceSha256'] = params['input']['indexSha256']
        plan = regions.plan_final_regions([], index['receipt'], index['decision'],
            index['manualDraft'], verified_images=True, case_documents=index['caseDocuments'])
        self.assertTrue(plan['publishable'])
        self.assertEqual(plan['materials'], [])
        params['input']['expectedContextDigest'] = plan['contextDigest']
        result = worker.case_publish_safe_text(self.request, self.job)['receipt']
        self.assertEqual(len(result['files']), 2)
        safe = (self.job / 'publish-safe-text' / result['files'][0]['name']).read_text(encoding='utf8')
        self.assertIn('【身份证', safe)
        self.assertNotIn('110101198503050039', safe)
        self.assertFalse((self.job / 'region-output').exists())

    @staticmethod
    def _windows_rename_error(winerror):
        error = PermissionError(13, 'transient Windows directory rename failure')
        error.winerror = winerror
        return error

    def _assert_transient_windows_directory_retry(self, winerror):
        real_rename = worker.os.rename
        attempts = []
        control = Mock()

        def transient_rename(source, target):
            attempts.append((source, target))
            if len(attempts) < 3:
                raise self._windows_rename_error(winerror)
            return real_rename(source, target)

        with patch.object(worker, '_WINDOWS_RENAME_RETRY', True), \
                patch.object(worker.os, 'rename', side_effect=transient_rename), \
                patch.object(worker.time, 'sleep') as sleep:
            result = worker.case_publish_safe_text(self.request, self.job, control)

        self.assertEqual(result['operation'], 'publish-safe-text')
        self.assertEqual(len(attempts), 3)
        self.assertEqual([item.args[0] for item in sleep.call_args_list], [0.01, 0.02])
        self.assertEqual(control.check_running.call_count, 6)
        self.assertTrue((self.job / 'publish-safe-text').is_dir())
        self.assertFalse((self.job / 'publish-safe-text.tmp').exists())

    def test_windows_safe_text_commit_retries_access_denied(self):
        self._assert_transient_windows_directory_retry(5)

    def test_windows_safe_text_commit_retries_sharing_violation(self):
        self._assert_transient_windows_directory_retry(32)

    def test_windows_safe_text_commit_retries_lock_violation(self):
        self._assert_transient_windows_directory_retry(33)

    def test_windows_safe_text_commit_stops_after_five_busy_retries(self):
        error = self._windows_rename_error(32)
        with patch.object(worker, '_WINDOWS_RENAME_RETRY', True), \
                patch.object(worker.os, 'rename', side_effect=error) as rename, \
                patch.object(worker.time, 'sleep') as sleep:
            with self.assertRaises(PermissionError) as caught:
                worker.case_publish_safe_text(self.request, self.job)

        self.assertIs(caught.exception, error)
        self.assertEqual(rename.call_count, 6)
        self.assertEqual([item.args[0] for item in sleep.call_args_list],
                         [0.01, 0.02, 0.03, 0.04, 0.05])
        self.assertFalse((self.job / 'publish-safe-text').exists())
        self.assertTrue((self.job / 'publish-safe-text.tmp').is_dir())

    def test_windows_safe_text_commit_checks_cancel_after_wait_before_retry(self):
        error = self._windows_rename_error(32)
        cancelled = worker.WorkerError('CANCELLED')
        control = Mock()
        control.check_running.side_effect = [None, None, None, None, cancelled]
        with patch.object(worker, '_WINDOWS_RENAME_RETRY', True), \
                patch.object(worker.os, 'rename', side_effect=error) as rename, \
                patch.object(worker.time, 'sleep') as sleep:
            with self.assertRaises(worker.WorkerError) as caught:
                worker.case_publish_safe_text(self.request, self.job, control)

        self.assertIs(caught.exception, cancelled)
        self.assertEqual(rename.call_count, 1)
        self.assertEqual([item.args[0] for item in sleep.call_args_list], [0.01])
        self.assertFalse((self.job / 'publish-safe-text').exists())
        self.assertTrue((self.job / 'publish-safe-text.tmp').is_dir())

    def test_safe_text_commit_does_not_retry_an_unclassified_windows_error(self):
        error = self._windows_rename_error(87)
        with patch.object(worker, '_WINDOWS_RENAME_RETRY', True), \
                patch.object(worker.os, 'rename', side_effect=error) as rename, \
                patch.object(worker.time, 'sleep') as sleep:
            with self.assertRaises(PermissionError) as caught:
                worker.case_publish_safe_text(self.request, self.job)

        self.assertIs(caught.exception, error)
        self.assertEqual(rename.call_count, 1)
        sleep.assert_not_called()
        self.assertFalse((self.job / 'publish-safe-text').exists())
        self.assertTrue((self.job / 'publish-safe-text.tmp').is_dir())

    def test_safe_text_commit_does_not_retry_outside_windows(self):
        error = self._windows_rename_error(32)
        with patch.object(worker, '_WINDOWS_RENAME_RETRY', False), \
                patch.object(worker.os, 'rename', side_effect=error) as rename, \
                patch.object(worker.time, 'sleep') as sleep:
            with self.assertRaises(PermissionError) as caught:
                worker.case_publish_safe_text(self.request, self.job)

        self.assertIs(caught.exception, error)
        self.assertEqual(rename.call_count, 1)
        sleep.assert_not_called()
        self.assertFalse((self.job / 'publish-safe-text').exists())
        self.assertTrue((self.job / 'publish-safe-text.tmp').is_dir())

    def test_stale_context_or_spoofed_index_refuses_before_output(self):
        for edit in ('context', 'source', 'path'):
            with self.subTest(edit=edit):
                changed = copy.deepcopy(self.request)
                if edit == 'context':
                    changed['params']['input']['expectedContextDigest'] = '0' * 64
                elif edit == 'source':
                    changed['params']['sourceSha256'] = '0' * 64
                else:
                    changed['params']['input']['sourcePath'] = '../original.txt'
                with self.assertRaises(worker.EngineError):
                    worker.case_publish_safe_text(changed, self.job)
                self.assertFalse((self.job / 'publish-safe-text').exists())

    def test_single_file_limit_refuses_without_partial_bundle(self):
        from desensitizer_core.publish import agent_index
        with patch.object(agent_index, 'MAX_FILE_BYTES', 1):
            with self.assertRaises(worker.EngineError) as caught:
                worker.case_publish_safe_text(self.request, self.job)
        self.assertEqual(caught.exception.code, agent_index.CODE_ENTRY_TOO_LARGE)
        self.assertFalse((self.job / 'publish-safe-text').exists())

    def test_a_sanitized_empty_document_keeps_a_zero_byte_receipt(self):
        source_id = self.index['materials'][0]['documentId']
        with patch.object(final_text, 'derive_final_text', return_value=[
                {'documentId': source_id, 'markdown': '<!-- synthetic -->'}]):
            result = worker.case_publish_safe_text(self.request, self.job)
        document = result['receipt']['files'][0]
        self.assertEqual(document['bytes'], 0)
        self.assertEqual(document['sha256'], hashlib.sha256(b'').hexdigest())
        self.assertEqual((self.job / 'publish-safe-text' / document['name']).read_bytes(), b'')

    def test_index_fact_or_original_page_drift_refuses_without_output(self):
        index_path = self.job / 'region-input' / 'index.json'
        original = index_path.read_bytes()
        page_path = self.job / 'region-input' / 'page-0001-0001.png'
        page_original = page_path.read_bytes()
        for kind in ('ocr-text', 'ocr-coordinate', 'decision', 'manual', 'page'):
            with self.subTest(kind=kind):
                index_path.write_bytes(original)
                page_path.write_bytes(page_original)
                changed = copy.deepcopy(self.request)
                if kind == 'page':
                    page_path.write_bytes(page_original[:-1] + bytes([page_original[-1] ^ 1]))
                else:
                    index = copy.deepcopy(self.index)
                    if kind == 'ocr-text':
                        index['materials'][0]['text'] += 'tampered'
                    elif kind == 'ocr-coordinate':
                        index['materials'][0]['pages'][0]['blocks'][0]['bbox'][0] += 1
                    elif kind == 'decision':
                        index['decision']['entries'][0]['state'] = 'redact'
                    else:
                        index['manualDraft']['manualVersion'] = 'tampered'
                    body = json.dumps(index, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
                    index_path.write_bytes(body)
                    changed['params']['input']['indexSha256'] = hashlib.sha256(body).hexdigest()
                    changed['params']['input']['indexBytes'] = len(body)
                    changed['params']['sourceSha256'] = changed['params']['input']['indexSha256']
                with self.assertRaises(worker.EngineError) as caught:
                    worker.case_publish_safe_text(changed, self.job)
                self.assertTrue(caught.exception.code.startswith('SENSITIVE_'))
                self.assertFalse((self.job / 'publish-safe-text').exists())


if __name__ == '__main__':
    unittest.main()

"""Repeat the received snapshot replay without writing or starting native/model jobs.

Run: <Codex Python> -B artifacts/WB-08/mixed-region-fix-20261015/test_received_snapshot_replay.py -v
"""
import sys
sys.dont_write_bytecode = True

import json
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import received_snapshot_replay as replay


class ReceivedSnapshotReplay(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.actual = replay.compute()
        cls.saved = json.loads(replay.RESULT.read_text(encoding='utf-8'))

    def test_source_bound_result_is_reproducible(self):
        self.assertEqual(self.actual, self.saved)
        self.assertEqual(len(self.actual['sourceFiles']), 16)
        self.assertEqual(self.actual['script']['sha256'], replay.sha(Path(replay.__file__).read_bytes()))

    def test_complete_received_texts_are_preserved_without_inventing_non_ocr_pages(self):
        self.assertEqual(self.actual['totalTextLength'], 450)
        self.assertEqual((self.actual['sourceCount'], self.actual['ocrSourceCount'],
                          self.actual['verifiedTextSourceCount']), (4, 1, 3))
        self.assertEqual(self.actual['result']['ocrDocumentIds'], [replay.OCR_DOCUMENT])
        self.assertEqual([page['page'] for page in self.actual['ocrPages']], [1, 2])
        self.assertTrue(all(page['channels'] == 3 for page in self.actual['ocrPages']))

    def test_real_planner_returns_both_organization_coordinates_on_the_two_received_pages(self):
        self.assertEqual(self.actual['result']['stats']['blockCount'], 12)
        self.assertEqual(self.actual['result']['stats']['boxCount'], 2)
        self.assertEqual([item['categoryId'] for item in self.actual['result']['occurrences']],
                         ['organization', 'organization'])
        self.assertEqual({item['page'] for item in self.actual['result']['occurrences']}, {1, 2})

    def test_replay_keeps_target_and_later_product_gates_unverified(self):
        self.assertTrue(self.actual['scope'].startswith('offline-memory-only-received-'))
        self.assertTrue(all(value is False for value in self.actual['boundaries'].values()))
        self.assertNotIn('text', self.actual['caseDocuments'][0])
        self.assertTrue(all('text' not in item and 'token' not in item
                            for item in self.actual['result']['occurrences']))


if __name__ == '__main__':
    unittest.main()

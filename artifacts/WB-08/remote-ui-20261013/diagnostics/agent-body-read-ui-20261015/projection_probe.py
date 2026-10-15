"""Replay received synthetic texts through the existing Agent section projection.

No target read, native job, grant mutation or product modification is performed.
"""
import hashlib
import importlib.util
import json
import sys
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
REPO = HERE.parents[4]
spec = importlib.util.spec_from_file_location(
    'received_report_replay', HERE.parent / 'sign-report-raw-20261015/verify_report.py')
prior = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prior)
from desensitizer_core.publish import agent_access

_, _, MANIFEST, REPORT = prior.load()
REBUILT, MAPPINGS = prior.replay(REPORT)
NAMES = {item['documentId']: item['sourceName'] for item in MAPPINGS}
ENTRIES = {entry['path']: entry for entry in MANIFEST['entries']}
ROWS = []
for document in REBUILT['documents']:
    raw = document['markdown'].encode('utf-8')
    relative = document['path'].removeprefix(f'versions/{prior.RELEASE}/')
    # The actual material parser accepts the manifest-relative documents path.
    material = agent_access.material_from_bound_bytes(relative, raw)
    heading, paragraphs = material['heading'], material['paragraphs']
    display = '\n\n'.join(part for part in [heading, *paragraphs] if part)
    ROWS.append({
        'sourceName': NAMES[document['documentId']], 'path': relative,
        'safeBodySha256': hashlib.sha256(raw).hexdigest(), 'safeBodyBytes': len(raw),
        'safeBodyCharacters': len(document['markdown']),
        'headingCharacters': len(heading or ''), 'paragraphCount': len(paragraphs),
        'headingEqualsFirstParagraph': bool(paragraphs) and heading == paragraphs[0],
        'displayCharacters': len(display),
        'displaySha256': hashlib.sha256(display.encode('utf-8')).hexdigest(),
    })


class ProjectionTests(unittest.TestCase):
    def test_expected_safe_bodies_are_bound_to_the_received_manifest(self):
        self.assertEqual(REBUILT['report'], REPORT)
        self.assertEqual(len(ROWS), 4)
        for row in ROWS:
            self.assertEqual((row['safeBodySha256'], row['safeBodyBytes']),
                             (ENTRIES[row['path']]['digest'], ENTRIES[row['path']]['byteSize']))

    def test_actual_section_parser_reproduces_three_duplicate_display_patterns(self):
        expected = {
            'synthetic-small-scan.pdf': (107, 107, 1, True, 216),
            'doc-08.txt': (134, 134, 1, True, 270),
            'text-chinese.pdf': (57, 8, 3, True, 65),
            'docx-structure.docx': (117, 4, 7, False, 115),
        }
        for row in ROWS:
            self.assertEqual((row['safeBodyCharacters'], row['headingCharacters'],
                              row['paragraphCount'], row['headingEqualsFirstParagraph'],
                              row['displayCharacters']), expected[row['sourceName']])
        renderer = (REPO / 'desktop/renderer/src/ReleasePanel.tsx').read_text(encoding='utf-8')
        self.assertIn("[readResult.heading, ...readResult.paragraphs].filter(Boolean).join('\\n\\n')", renderer)

    def test_safe_content_matches_the_specific_visible_replacement_and_removal(self):
        documents = {NAMES[item['documentId']]: item['markdown'] for item in REBUILT['documents']}
        self.assertEqual(documents['synthetic-small-scan.pdf'].count('【企业1】'), 2)
        self.assertNotIn('星河公司', documents['synthetic-small-scan.pdf'])
        self.assertIn('长安镇', documents['doc-08.txt'])
        self.assertIn('来源', documents['docx-structure.docx'])
        self.assertNotIn('https://example.invalid/evidence', documents['docx-structure.docx'])


if __name__ == '__main__':
    result = unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(ProjectionTests))
    if result.wasSuccessful():
        output = {'scope': 'local replay and existing projection only; not target response bytes',
                  'releaseId': prior.RELEASE, 'targetReadResponseBytesReceived': False,
                  'productModified': False, 'duplicateDisplayFixed': False, 'documents': ROWS}
        (HERE / 'projection.json').write_text(json.dumps(output, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    raise SystemExit(0 if result.wasSuccessful() else 1)

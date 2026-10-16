"""Display provenance must distinguish metadata from genuine repeated content."""
import hashlib
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import uuid

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from desensitizer_core.publish import agent_access  # noqa: E402
from desensitizer_core import sidecar_worker  # noqa: E402


class AgentMaterialDisplayTests(unittest.TestCase):
    def test_same_bytes_keep_canonical_sections_and_unambiguous_heading_origin(self):
        relative = 'documents/%s.md' % uuid.uuid4()
        cases = [
            ('', 'none', None, []),
            (' \r\n\r\n', 'none', None, []),
            ('首段', 'first-paragraph', '首段', ['首段']),
            ('首段\r\n第二行\r\n\r\n后段', 'first-paragraph', '首段\n第二行', ['首段\n第二行', '后段']),
            ('同文\n\n同文', 'first-paragraph', '同文', ['同文', '同文']),
            ('# 同文\n\n同文', 'markdown', '同文', ['同文']),
            ('# 标题\n\n正文\n\n正文', 'markdown', '标题', ['正文', '正文']),
            ('#', 'markdown', '', []),
            ('\n# 标题\n\n正文', 'first-paragraph', '# 标题', ['# 标题', '正文']),
        ]
        for text, origin, heading, paragraphs in cases:
            with self.subTest(text=text):
                raw = text.encode('utf-8')
                canonical = agent_access.material_from_bound_bytes(relative, raw)
                display = agent_access.material_display_from_bound_bytes(relative, raw)
                self.assertEqual(display, {'material': canonical, 'headingOrigin': origin})
                self.assertEqual(tuple(canonical), agent_access.MATERIAL_KEYS)
                self.assertEqual(canonical['heading'], heading)
                self.assertEqual(canonical['paragraphs'], paragraphs)
                self.assertEqual(canonical['digest'], hashlib.sha256(raw).hexdigest())
                self.assertEqual(canonical['byteSize'], len(raw))

    def worker_result(self, raw):
        release_id, document_id = str(uuid.uuid4()), str(uuid.uuid4())
        with tempfile.TemporaryDirectory(prefix='agent-display-',
                                         dir=Path(__file__).resolve().parents[2] / 'artifacts' / 'WB-08') as temporary:
            file = (Path(temporary) / '02_Agent脱敏材料' / 'versions' /
                    release_id / 'documents' / (document_id + '.md'))
            file.parent.mkdir(parents=True)
            file.write_bytes(raw)
            request = {'params': {'filePath': str(file), 'fileIdentity': 'owned-test-handle',
                       'relativePath': 'documents/%s.md' % document_id,
                       'sourceSha256': hashlib.sha256(raw).hexdigest(),
                       'sourceBytes': len(raw), 'releaseId': release_id}}
            with patch.object(sidecar_worker, '_open_verified',
                              side_effect=lambda path, _identity: os.open(path, os.O_RDONLY)):
                return sidecar_worker._bound_agent_material(request)

    def test_worker_carries_provenance_of_the_same_bound_bytes(self):
        for text, origin in [('同文\n\n同文', 'first-paragraph'),
                             ('# 同文\n\n同文', 'markdown'), ('', 'none')]:
            with self.subTest(text=text):
                result = self.worker_result(text.encode('utf-8'))
                self.assertEqual(result['headingOrigin'], origin)
                self.assertEqual(set(result), {'engine', 'state', 'operation', 'material',
                                               'headingOrigin', 'productionReady'})
                self.assertEqual(result['material']['digest'],
                                 hashlib.sha256(text.encode('utf-8')).hexdigest())

    def test_display_provenance_does_not_raise_the_existing_frame_budget(self):
        with self.assertRaises(sidecar_worker.WorkerError) as raised:
            self.worker_result(b'A' * 700_000)
        self.assertEqual(raised.exception.code, 'RESOURCE_LIMIT')


if __name__ == '__main__':
    unittest.main()

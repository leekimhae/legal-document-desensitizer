"""A fixed-version Agent read reuses the published material parser without a pointer."""
import hashlib
from pathlib import Path
import sys
import unittest
import uuid

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from desensitizer_core.publish import agent_access  # noqa: E402


class BoundMaterialTests(unittest.TestCase):
    def test_bound_bytes_have_the_existing_material_shape_and_sections(self):
        document_id = str(uuid.uuid4())
        relative = 'documents/%s.md' % document_id
        raw = '# 安全标题\r\n\r\n第一段\r\n第二行\r\n'.encode('utf-8')
        material = agent_access.material_from_bound_bytes(relative, raw)
        self.assertEqual(material, {
            'documentId': document_id,
            'path': relative,
            'digest': hashlib.sha256(raw).hexdigest(),
            'byteSize': len(raw),
            'heading': '安全标题',
            'paragraphs': ['第一段\n第二行'],
        })
        for bad in ('current.json', 'versions/x/documents/%s.md' % document_id,
                    'documents/../current.json', 'documents/%s.png' % document_id):
            with self.subTest(bad=bad):
                with self.assertRaises(agent_access.AgentAccessError):
                    agent_access.material_from_bound_bytes(bad, raw)


if __name__ == '__main__':
    unittest.main()

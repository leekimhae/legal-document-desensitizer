"""A safe document may be too large after paragraph serialization."""
import hashlib
from pathlib import Path
import sys
import tempfile
import unittest
import uuid

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from desensitizer_core import sidecar_worker  # noqa: E402
from test_sidecar_worker import native_identity  # noqa: E402


class AgentMaterialFrameBudgetTests(unittest.TestCase):
    def test_legal_document_with_oversized_material_row_has_named_refusal(self):
        case_id, release_id, document_id = (str(uuid.uuid4()) for _ in range(3))
        with tempfile.TemporaryDirectory() as temporary:
            file = (Path(temporary) / case_id / '02_Agent脱敏材料' / 'versions' /
                    release_id / 'documents' / (document_id + '.md'))
            file.parent.mkdir(parents=True)
            raw = b'A' * 700_000
            file.write_bytes(raw)
            request = {'caseId': case_id, 'params': {
                'filePath': str(file), 'fileIdentity': native_identity(file),
                'relativePath': 'documents/%s.md' % document_id,
                'sourceSha256': hashlib.sha256(raw).hexdigest(),
                'sourceBytes': len(raw), 'releaseId': release_id,
            }}
            with self.assertRaises(sidecar_worker.WorkerError) as result:
                sidecar_worker._bound_agent_material(request)
            self.assertEqual(result.exception.code, 'RESOURCE_LIMIT')


if __name__ == '__main__':
    unittest.main()

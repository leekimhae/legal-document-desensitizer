import hashlib
import json
import unittest
import uuid
import sys
import tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from desensitizer_core.publish import publication_v2 as v2


def digest(value):
    return hashlib.sha256(value).hexdigest()


class PublicationV2ContractTests(unittest.TestCase):
    def manifest(self):
        entries = [{'path': 'safety-report.json', 'byteSize': 2, 'digest': digest(b'{}')},
                   {'path': '案件材料索引.md', 'byteSize': 3, 'digest': digest(b'abc')}]
        return {'schemaVersion': 2, 'releaseVersion': 'wb05-publication-v2',
                'workspaceId': str(uuid.uuid4()), 'epochId': str(uuid.uuid4()), 'releaseId': str(uuid.uuid4()),
                'entries': entries, 'counts': {'entryCount': 2, 'byteCount': 5},
                'contentDigest': digest(v2.canonical_bytes(entries)),
                'provenance': {'sourcePlanDigest': digest(b'plan'), 'indexDigest': digest(b'semantic index'),
                               'reportDigest': digest(b'semantic report')}}

    def test_manifest_exact_canonical_and_semantic_provenance(self):
        document = self.manifest()
        self.assertEqual(v2.parse_manifest(v2.canonical_bytes(document)), document)

    def test_reject_duplicate_json_unknown_fields_and_noncanonical_bytes(self):
        document = self.manifest()
        for raw in [json.dumps(document).encode(), v2.canonical_bytes(document) + b'\n',
                    b'{"schemaVersion":2,"schemaVersion":2}', b'\xff',
                    v2.canonical_bytes({**document, 'extra': True})]:
            with self.assertRaises(v2.PublicationV2Error):
                v2.parse_manifest(raw)

    def test_refuse_content_size_count_path_and_provenance_mutations(self):
        document = self.manifest()
        mutations = [{**document, 'contentDigest': 'b' * 64},
                     {**document, 'counts': {'entryCount': True, 'byteCount': 5}},
                     {**document, 'provenance': {**document['provenance'], 'sourcePlanDigest': None}},
                     {**document, 'entries': [{**document['entries'][0], 'path': '../outside.json'}, document['entries'][1]]}]
        for mutated in mutations:
            with self.assertRaises(v2.PublicationV2Error):
                v2.parse_manifest(v2.canonical_bytes(mutated))

    def test_format_and_record_bind_epoch_resource_and_exact_schema(self):
        manifest = self.manifest()
        anchor = {'schemaVersion': 2, 'protocol': 'wb05-activation-v2', 'workspaceId': manifest['workspaceId'],
                  'epochId': manifest['epochId'], 'rootRole': 'publication', 'resourceKeys': ['publication']}
        self.assertEqual(v2.parse_format(v2.canonical_bytes(anchor)), anchor)
        record = {'schemaVersion': 2, 'protocol': 'wb05-activation-v2', 'workspaceId': manifest['workspaceId'],
                  'epochId': manifest['epochId'], 'resourceKey': 'publication', 'sequence': 1,
                  'predecessorDigest': 'a' * 64, 'operationId': str(uuid.uuid4()),
                  'tokenDigest': 'b' * 64, 'requestDigest': 'c' * 64,
                  'object': {'kind': 'publication', 'releaseId': manifest['releaseId'],
                             'manifestSha256': digest(v2.canonical_bytes(manifest)), 'contentDigest': manifest['contentDigest'],
                             'entryCount': 2, 'byteCount': 5, 'sourcePlanDigest': manifest['provenance']['sourcePlanDigest']}}
        self.assertEqual(v2.parse_activation(v2.canonical_bytes(record)), record)
        for changed in [{**record, 'sequence': 4097}, {**record, 'resourceKey': 'mapping'},
                        {**record, 'schemaVersion': 1}, {**record, 'epochId': 'unknown'}]:
            with self.assertRaises(v2.PublicationV2Error):
                v2.parse_activation(v2.canonical_bytes(changed))

    def test_legacy_publish_and_pointer_entrypoints_refuse_v2_marker_even_if_corrupt(self):
        from desensitizer_core.publish import atomic_release as ar, agent_access as aa
        with tempfile.TemporaryDirectory(prefix='wb05-python-v2-') as directory:
            root = Path(directory)
            (root / 'publication-format.v2.json').write_bytes(b'{}')
            (root / 'current.json').write_text(json.dumps({'schemaVersion': 1, 'releaseId': str(uuid.uuid4()),
                                                         'manifestSha256': 'a' * 64}), encoding='utf-8')
            with self.assertRaises(ar.AtomicReleaseError):
                ar._checked_root(str(root))
            with self.assertRaises(aa.AgentAccessError):
                aa.read_pointer(str(root))
            self.assertEqual((root / 'publication-format.v2.json').read_bytes(), b'{}')


if __name__ == '__main__':
    unittest.main()

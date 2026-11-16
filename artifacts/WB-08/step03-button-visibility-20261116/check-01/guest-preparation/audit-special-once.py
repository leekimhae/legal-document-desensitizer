import hashlib
import json
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[1] / 'actual'
workspace = 'a6c58330-7a8d-4ee1-be72-cef26ec76f4d'
material = 'eef8e066-f380-47b5-b469-47bb5473a623'
operation = 'd5b55464-57b2-49fc-83da-5a80a2b2d495'
source_sha = '2add9ce65f44b66be2245d8a9685d22379b7b0f45f87b1d41af138e24537a1a2'
with zipfile.ZipFile(root / 'button-visibility-evidence-20261116-01.zip') as archive:
    names = archive.namelist()
    case_names = [n for n in names if n.startswith('new-case/')]
    def read(name):
        return json.loads(archive.read(name).decode('utf-8-sig'))
    def one(candidates):
        assert len(candidates) == 1, candidates
        return candidates[0]
    imports = [n for n in case_names if '/imports/' in n and n.endswith('.json')]
    imported = read(one(imports))
    assert imported['workspaceId'] == workspace and len(imported['files']) == 1
    assert imported['files'][0]['materialId'] == material
    routes = [read(n) for n in case_names if n.endswith('/route.json')]
    assert len(routes) == 1 and routes[0]['workspaceId'] == workspace
    route = routes[0]
    assert route['materialId'] == material and route['sourceSha256'] == source_sha
    assert route['status'] == 'succeeded' and route['finalEngine'] == 'markitdown'
    assert len(route['attempts']) == 1 and route['attempts'][0]['engine'] == 'markitdown'
    assert route['attempts'][0]['status'] == 'succeeded'
    head_name = one([n for n in case_names if '/scan/successors/next-' in n and n.endswith('.json')])
    head = read(head_name)
    assert head['workspaceId'] == workspace and head['resourceKey'] == 'scan'
    assert head['sequence'] == 1 and head['operationId'] == operation
    container_name = one([n for n in case_names if '/scan/objects/' in n and n.endswith('/container.json')])
    raw = archive.read(container_name)
    container = json.loads(raw)
    assert len(raw) == head['object']['bytes'] == 6100
    assert hashlib.sha256(raw).hexdigest() == head['object']['sha256']
    assert container['operationId'] == operation and container['action'] == 'scan.run'
    documents = container['payload']['documents']
    assert len(documents) == 1 and documents[0]['documentId'] == material
    assert documents[0]['textSha256'] == source_sha and len(documents[0]['findings']) == 4
    assert container['resultPayload']['documents'] == documents
    assert len(container['payload']['enabled']) == 12 and len(container['payload']['disabled']) == 0
    ledger_name = one([n for n in case_names if n.endswith('/.idempotency.v2.jsonl')])
    rows = [json.loads(line) for line in archive.read(ledger_name).decode('utf-8-sig').splitlines() if line.strip()]
    assert len(rows) == 2 and [r['state'] for r in rows] == ['pending', 'committed']
    assert [r['seq'] for r in rows] == [1, 2]
    assert all(r['action'] == 'scan.run' and r['workspaceId'] == workspace and r['operationId'] == operation for r in rows)
    assert rows[1]['resultPayload']['documents'] == documents
    assert not any('/resolve/' in n or 'step03-resolve.intent.json' in n for n in names)
    recognition = read(one([n for n in names if n == 'runtime/step03-tools/step03-recognition.intent.json']))
    assert recognition['workspaceId'] == workspace and recognition['actionId'] == 'step03-recognition'
    assert recognition['control'] == '运行本案识别'
    result = {'status': 'PASS', 'workspaceId': workspace, 'materialId': material,
              'caseFiles': len(case_names), 'importReceipts': 1, 'routes': 1, 'parseAttempts': 1,
              'engine': 'markitdown', 'ocrAttempts': 0, 'scanSuccessors': 1, 'scanSequence': 1,
              'scanOperations': 1, 'ledgerRows': 2, 'ledgerStates': ['pending', 'committed'],
              'documents': 1, 'findings': 4, 'enabledCategories': 12, 'recognitionIntents': 1,
              'resolveArtifacts': 0, 'rawValuesPrinted': False, 'fullR4': False, 'round15Started': False}
with (root / 'special-once-audit.json').open('x', encoding='utf-8') as stream:
    json.dump(result, stream, indent=2)
print(json.dumps(result))

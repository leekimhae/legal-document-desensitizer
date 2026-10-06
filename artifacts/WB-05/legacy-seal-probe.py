"""Measure the retained legacy writer at its last successful path check."""
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
from unittest.mock import patch
import uuid

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / 'python-core' / 'tests'))
from test_sensitive_signature import _Base, SIGNED_AT, signature

sources = ['python-core/desensitizer_core/sensitive/signature.py',
           'python-core/tests/test_sensitive_signature.py', 'artifacts/WB-05/legacy-seal-probe.py']
def binding():
    return {p: hashlib.sha256((REPO / p).read_bytes()).hexdigest() for p in sources}

before = binding()
rows = []
for attack in ('clean-control', 'hardlink-after-last-check'):
    fixture = _Base()
    fixture.setUp()
    scratch = fixture.scratch
    try:
        directory, manifest, report = fixture.fixture()
        record, _ = signature.record(manifest, report, directory, 'lawyer-001', SIGNED_AT, 'wb05-probe')
        section = scratch / 'case' / signature.SIGNATURE_SECTION
        section.mkdir(parents=True)
        target = section / signature.SIGNATURE_NAME
        external = scratch / 'outside.jsonl'
        target.write_bytes(b'')
        external.write_bytes(b'')
        original_check = signature._checked_ledger_path
        checks = [0]
        def synchronized_check(*args, **kwargs):
            result = original_check(*args, **kwargs)
            checks[0] += 1
            if attack != 'clean-control' and checks[0] == 2:
                target.unlink()
                os.link(external, target)
            return result
        code = None
        count = None
        with patch.object(signature, '_checked_ledger_path', synchronized_check):
            try:
                count = signature.seal([record], target)
            except signature.SignatureError as error:
                code = error.code
        outside = external.read_bytes()
        rows.append({'attack': attack, 'lastCheckCount': checks[0], 'refusal': code,
                     'returnedCount': count, 'outsideByteCount': len(outside),
                     'outsideUnchanged': outside == b'',
                     'outsideContainsRecord': record['recordDigest'].encode() in outside,
                     'outsideSha256': hashlib.sha256(outside).hexdigest(),
                     'passed': (count == 1 and outside == b'') if attack == 'clean-control'
                     else (code is not None and outside == b'')})
    finally:
        fixture.doCleanups()
        rows[-1]['cleanupAbsent'] = not scratch.exists()

# Distinguish a syntactically valid JSON record missing its final newline.
fixture = _Base()
fixture.setUp()
try:
    directory, manifest, report = fixture.fixture()
    record, _ = signature.record(manifest, report, directory, 'lawyer-001', SIGNED_AT, 'wb05-probe')
    try:
        signature.prepare_append([record], json.dumps(record).encode())
        truncation_code = None
    except signature.SignatureError as error:
        truncation_code = error.code
finally:
    fixture.doCleanups()
after = binding()
result = {'task': 'WB-05', 'runId': str(uuid.uuid4()), 'scope': 'retained legacy Python seal; not product UI',
          'productionReady': False, 'before': before, 'after': after,
          'sourceUnchanged': before == after, 'results': rows,
          'truncationCode': truncation_code,
          'status': 'passed' if before == after and all(r['passed'] for r in rows) else 'failed'}
(REPO / 'artifacts/WB-05/legacy-seal-probe.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')
print(json.dumps({k: result[k] for k in ('runId', 'status', 'results', 'truncationCode')}))
sys.exit(0 if result['status'] == 'passed' else 1)

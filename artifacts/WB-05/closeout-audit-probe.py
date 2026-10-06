"""Bounded synthetic regression for the retained audit append entry."""
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
from unittest.mock import patch

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'python-core'))
from desensitizer_core.sensitive import audit

digest = lambda raw: hashlib.sha256(raw).hexdigest()
with tempfile.TemporaryDirectory(prefix='wb05-audit-owned-') as temporary:
    root = Path(temporary)
    directory = root / audit.AUDIT_SECTION
    directory.mkdir()
    target = directory / audit.AUDIT_NAME
    outside = root / 'external-sentinel.txt'
    outside.write_bytes(b'outside-sentinel')
    before = outside.read_bytes()
    document, _ = audit.entry('wb05-audit-owned', 'synthetic-reviewer', 'mapping-recovered',
                              'succeeded', '2026-10-06T00:00:00Z', 'wb05-correlation')
    classify = audit.classify_target
    attack_created = False
    def after_classification(*args, **kwargs):
        global attack_created
        result = classify(*args, **kwargs)
        os.link(outside, target)
        attack_created = True
        return result
    code = None
    with patch.object(audit, 'classify_target', after_classification):
        try:
            audit.append([document], target)
        except audit.AuditError as error:
            code = error.code
    after = outside.read_bytes()
    measurement = {'attackCreated': attack_created, 'code': code,
                   'beforeBytes': len(before), 'afterBytes': len(after),
                   'beforeSha256': digest(before), 'afterSha256': digest(after),
                   'externalBytesUnchanged': before == after}
print(json.dumps(measurement, sort_keys=True))
assert attack_created and before == after and code, 'audit append must reject the link without external writes'

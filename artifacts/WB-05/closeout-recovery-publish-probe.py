"""Synthetic retained-writer checks; no UI reachability claim."""
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
from unittest.mock import patch
sys.dont_write_bytecode = True
repo = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(repo / 'python-core'), str(repo / 'python-core/tests')]
from desensitizer_core.sensitive import recovery
from desensitizer_core.publish import atomic_release
from test_sensitive_recovery import _Workspace, _recovery_commit_context

def report(name, before, after, code, created):
    return {'name': name, 'attackCreated': created, 'code': code,
            'beforeBytes': len(before), 'afterBytes': len(after),
            'beforeSha256': hashlib.sha256(before).hexdigest(),
            'afterSha256': hashlib.sha256(after).hexdigest(),
            'externalBytesUnchanged': before == after}

rows = []
fixture = _Workspace()
fixture.setUp()
try:
    session, grant = fixture.confirmed()
    outside = fixture.root / 'external-sentinel.txt'
    outside.write_bytes(b'external-sentinel')
    before = outside.read_bytes()
    check = recovery._check_prestate
    created = False
    def after_check(*args, **kwargs):
        global created
        result = check(*args, **kwargs)
        if not created:
            os.link(outside, fixture.staging())
            created = True
        return result
    code = None
    with patch.object(recovery, '_check_prestate', after_check):
        try:
            session.recover(grant, fixture.target, fixture.master,
                            commit_context=_recovery_commit_context())
        except recovery.RecoveryError as error:
            code = error.code
    rows.append(report('recovery-staging', before, outside.read_bytes(), code, created))
finally:
    fixture.doCleanups()

with tempfile.TemporaryDirectory(prefix='wb05-publish-owned-') as directory:
    root = Path(directory)
    outside = root / 'external-sentinel.txt'
    outside.write_bytes(b'external-sentinel')
    before = outside.read_bytes()
    target = root / 'current.json'
    os.link(outside, str(target) + '.next')
    code = None
    try:
        atomic_release._write_by_single_rename(str(target), b'{"synthetic":true}\n')
    except (atomic_release.AtomicReleaseError, OSError) as error:
        code = getattr(error, 'code', type(error).__name__)
    rows.append(report('publication-next', before, outside.read_bytes(), code, True))
print(json.dumps(rows, sort_keys=True))
assert all(row['attackCreated'] and row['externalBytesUnchanged'] and row['code'] for row in rows)

"""Actual publication-parent replacement, with synthetic safe candidate bytes."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from unittest.mock import patch
sys.dont_write_bytecode = True
repo = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(repo / 'python-core'), str(repo / 'python-core/tests')]
from desensitizer_core.publish import atomic_release as ar
from test_atomic_release import fill_candidate

with tempfile.TemporaryDirectory(prefix='wb05-version-owned-') as base:
    root = Path(base) / '02_Agent脱敏材料'; root.mkdir()
    outside = Path(base) / 'outside'; outside.mkdir()
    started = ar.begin(str(root), 'wb05-version')
    fill_candidate(started['stagingPath'])
    prepared = ar.prepare(started['stagingPath'], 'wb05-version')
    versions = root / ar.VERSIONS_DIR
    classify = ar._refuse_if_published
    created = False
    def after_check(*args):
        global created
        result = classify(*args)
        if not created:
            versions.rename(root / 'versions.retired')
            made = subprocess.run(['cmd', '/c', 'mklink', '/J', str(versions), str(outside)], capture_output=True)
            assert made.returncode == 0
            created = True
        return result
    code = None
    with patch.object(ar, '_refuse_if_published', after_check):
        try:
            ar.commit(str(root), started['stagingPath'], 'wb05-version', prepared['manifestDigest'])
        except (ar.AtomicReleaseError, OSError) as error:
            code = getattr(error, 'code', type(error).__name__)
    report = {'attackCreated': created, 'code': code, 'outsideEntryCount': len(list(outside.iterdir()))}
print(json.dumps(report, sort_keys=True))
assert created and code and report['outsideEntryCount'] == 0

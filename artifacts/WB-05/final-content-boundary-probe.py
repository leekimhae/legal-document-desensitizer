"""Scoped final WB-05 acceptance: normal controls and deterministic late writes.

The Native attack variant adds only an actor at the final rename seam; it is
compiled in its own temporary root and never installed. Python calls the retained
commit entry directly; this does not establish UI/AppContainer reachability.
"""
import base64
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import uuid
from unittest.mock import patch

sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / 'python-core'), str(REPO / 'python-core/tests')]
from desensitizer_core.publish import atomic_release as ar
from desensitizer_core.sensitive import checked_io
from test_atomic_release import fill_candidate, make_root


def digest(data):
    return hashlib.sha256(data).hexdigest()


sources = ['desktop/native/PathBroker.cs', 'out/native/PathBroker.exe',
           'python-core/desensitizer_core/sensitive/checked_io.py',
           'python-core/desensitizer_core/publish/atomic_release.py',
           'python-core/tests/test_atomic_release.py',
           'artifacts/WB-05/final-content-boundary-probe.py']
def bindings():
    return {path: digest((REPO / path).read_bytes()) for path in sources}


report = dict(task='WB-05', runId=str(uuid.uuid4()), productionReady=False,
              scope='Final two content boundaries only; synthetic local material',
              before=bindings(), rows=[])
roots = []
owned = tempfile.TemporaryDirectory(prefix='wb05-final-content-')
scratch = Path(owned.name)
roots.append(str(scratch))
try:
    native = (REPO / 'desktop/native/PathBroker.cs').read_text(encoding='utf-8')
    start = native.index('static object AtomicWrite(')
    seam = 'Array.Copy(name,0,rename,offset,name.Length);'
    position = native.index(seam, start) + len(seam)
    actor = '\nif (mode == "replace") { File.WriteAllBytes(path, Encoding.UTF8.GetBytes("changed-after-check")); File.WriteAllBytes(path+".observed", File.ReadAllBytes(path)); }\n'
    variant = native[:position] + actor + native[position:]
    source = scratch / 'PathBroker.cs'
    executable = scratch / 'PathBroker.exe'
    source.write_text(variant, encoding='utf-8')
    compiler = Path(os.environ['SystemRoot']) / 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    built = subprocess.run([str(compiler), '/nologo', '/target:exe', '/platform:x64',
                            '/reference:System.Web.Extensions.dll', '/out:' + str(executable), str(source)],
                           capture_output=True, timeout=30)
    assert built.returncode == 0, built.stdout.decode('utf-8', 'replace')
    report['nativeVariant'] = dict(sourceSha256=digest(variant.encode('utf-8')),
                                   seam=seam, actorOnly=True, installed=False)
    def request(program, **params):
        params['id'] = str(uuid.uuid4())
        done = subprocess.run([str(program)], input=json.dumps(params) + '\n', capture_output=True,
                              encoding='utf-8', timeout=10)
        assert done.returncode == 0, done.stderr
        return json.loads(done.stdout)
    outside = scratch / 'external-sentinel'
    outside.write_bytes(b'external-unchanged')
    outside_before = digest(outside.read_bytes())
    for attack in (False, True):
        path = scratch / ('mapping-attack' if attack else 'mapping-control')
        old, new = b'approved-old', b'approved-new'
        path.write_bytes(old)
        program = executable if attack else REPO / 'out/native/PathBroker.exe'
        info = request(program, op='inspect', path=str(path))
        assert info['ok'] is True, 'Native inspect refused: ' + json.dumps(info)
        result = request(program, op='atomic-write', path=str(path), access='replace',
                         identity=info['result']['identity'], expectedBytes=len(old),
                         expectedSha256=digest(old), data=base64.b64encode(new).decode('ascii'))
        created = attack and Path(str(path) + '.observed').read_bytes() == b'changed-after-check'
        refused = result.get('ok') is False
        row = dict(finding='WB05-11', scenario='late-write' if attack else 'normal-control',
                   attackCreated=created, refused=refused, nativeResponse=result,
                   resultingSha256=digest(path.read_bytes()),
                   outsideUnchanged=digest(outside.read_bytes()) == outside_before,
                   passed=refused if attack else result['ok'] and path.read_bytes() == new)
        if attack:
            row['oldComparedContentChangedBeforeRename'] = created
            row['changedOldContentOverwritten'] = created and result['ok'] and path.read_bytes() == new
        report['rows'].append(row)
    for attack in (False, True):
        base = scratch / ('python-attack' if attack else 'python-control')
        base.mkdir()
        root = make_root(str(base))
        staging = ar.begin(root, 'v1')['stagingPath']
        fill_candidate(staging)
        prepared = ar.prepare(staging, 'v1')
        real_rename = checked_io._rename
        reached = []
        def after_validate(k, handle, destination, replace):
            if attack and destination == os.path.join(root, ar.VERSIONS_DIR, 'v1'):
                changed = Path(staging) / 'documents/d1.md'
                changed.write_bytes(b'# Changed after final validation\n')
                reached.append(changed.read_bytes())
            return real_rename(k, handle, destination, replace)
        refused = False
        try:
            with patch.object(checked_io, '_rename', after_validate):
                ar.commit(root, staging, 'v1', prepared['manifestDigest'])
        except (OSError, ar.AtomicReleaseError):
            refused = True
        promoted = Path(root) / ar.VERSIONS_DIR / 'v1/documents/d1.md'
        changed_promoted = promoted.exists() and promoted.read_bytes() == b'# Changed after final validation\n'
        report['rows'].append(dict(finding='WB05-12', scenario='late-write' if attack else 'normal-control',
                                   attackCreated=bool(reached), refused=refused,
                                   changedContentPromoted=changed_promoted,
                                   outsideUnchanged=digest(outside.read_bytes()) == outside_before,
                                   passed=refused if attack else not refused and promoted.exists()))
except Exception as error:
    report['diagnosticError'] = dict(type=type(error).__name__, message=str(error))
finally:
    owned.cleanup()
    report['cleanupAbsent'] = all(not Path(path).exists() for path in roots)
    report['after'] = bindings()
    report['sourceUnchanged'] = report['before'] == report['after']
report['status'] = ('error' if 'diagnosticError' in report else 'passed'
                    if len(report['rows']) == 4 and all(row['passed'] for row in report['rows'])
                    and report['cleanupAbsent'] and report['sourceUnchanged'] else 'failed')
destination = REPO / ('artifacts/WB-05/final-content-boundary-' + report['runId'] + '.json')
destination.write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
print(json.dumps(dict(report=str(destination.relative_to(REPO)), status=report['status'], rows=report['rows'],
                     cleanupAbsent=report['cleanupAbsent'], sourceUnchanged=report['sourceUnchanged']), ensure_ascii=False))
sys.exit(0 if report['status'] == 'passed' else 1)

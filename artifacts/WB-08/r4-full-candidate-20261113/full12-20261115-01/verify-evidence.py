import hashlib
import json
from pathlib import Path
import zipfile

root = Path(__file__).resolve().parent
read = lambda name: json.loads((root / name).read_text(encoding='utf-8-sig'))
manifest = read('guest-evidence-manifest.json')
archive = root / Path(manifest['path'].replace('\\', '/')).name
data = archive.read_bytes()
assert len(data) == manifest['bytes']
assert hashlib.sha256(data).hexdigest() == manifest['sha256']
protection = read('protection-and-snapshot.json')
with zipfile.ZipFile(archive) as zipped:
    assert zipped.testzip() is None
    names = zipped.namelist()
    assert len(names) == len(set(names)) == len(manifest['files'])
    assert set(names) == {row['path'] for row in manifest['files']}
    for row in manifest['files']:
        raw = zipped.read(row['path'])
        assert len(raw) == row['bytes']
        assert hashlib.sha256(raw).hexdigest() == row['sha256']
    for row in protection['newCaseSnapshot']['files']:
        raw = zipped.read('new-case-after-normal-close/' + row['relativePath'])
        assert row['sourceStable'] and len(raw) == row['bytes']
        assert hashlib.sha256(raw).hexdigest() == row['sha256']
    assert 'round-bindings.ps1' not in names
    assert not any('step03-recognition.intent' in name for name in names)
    assert not any('step03-policy-read.intent' in name for name in names)
    assert not any('/state-v2/scan/objects/' in name or '/state-v2/resolve/objects/' in name for name in names)
    failed = zipped.read('r4-attempt12-evidence-20261115.zip')
    assert len(failed) == 0
result = dict(status='PASS', archiveBytes=len(data), archiveSha256=manifest['sha256'],
              members=len(manifest['files']), crc='PASS', allMemberSha256='PASS',
              newCaseSnapshotFiles=len(protection['newCaseSnapshot']['files']), snapshotSha256='PASS',
              missingRoundBindingsConfirmed=True, sensitiveRecognitionNotSubmitted=True,
              failedArchivePreservedBytes=0, businessRetried=False, round13Started=False)
with (root / 'archive-verification.json').open('x', encoding='utf-8') as output:
    json.dump(result, output, ensure_ascii=False, indent=2)
    output.write('\n')
print(json.dumps(result))

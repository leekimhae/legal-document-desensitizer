import hashlib,json,zipfile
from pathlib import Path
root=Path(__file__).resolve().parent
read=lambda name:json.loads((root/name).read_text(encoding='utf-8-sig'))
manifest=read('guest-evidence-manifest.json')
archive=root/Path(manifest['path'].replace('\\','/')).name
data=archive.read_bytes()
assert len(data)==manifest['bytes'] and hashlib.sha256(data).hexdigest()==manifest['sha256']
protection=read('protection-and-snapshot.json')
with zipfile.ZipFile(archive) as z:
    assert z.testzip() is None
    names=z.namelist()
    assert len(names)==len(set(names))==len(manifest['files'])
    assert set(names)=={row['path'] for row in manifest['files']}
    for row in manifest['files']:
        raw=z.read(row['path'])
        assert len(raw)==row['bytes'] and hashlib.sha256(raw).hexdigest()==row['sha256']
    for row in protection['newCaseSnapshot']['files']:
        raw=z.read('new-case-after-normal-close/'+row['relativePath'])
        assert row['sourceStable'] and len(raw)==row['bytes'] and hashlib.sha256(raw).hexdigest()==row['sha256']
    for name in ['round-bindings.ps1','verify-dependencies.ps1','invoke-checked-step03.ps1','read-view.ps1']:
        assert name in names
    assert not any('step03-recognition.intent' in name or 'step03-policy-read.intent' in name for name in names)
    assert not any('/state-v2/scan/objects/' in name or '/state-v2/resolve/objects/' in name for name in names)
    raw_error=json.loads(z.read('bridge-step03-read-on02.json'))
    assert raw_error['success'] is False and 'verify-dependencies.ps1' in raw_error['error']
result=dict(status='PASS',archiveBytes=len(data),archiveSha256=manifest['sha256'],members=len(manifest['files']),crc='PASS',allMemberSha256='PASS',newCaseSnapshotFiles=len(protection['newCaseSnapshot']['files']),snapshotSha256='PASS',allDependencyFilesPresent=True,sensitiveRecognitionNotSubmitted=True,businessRetried=False,round14Started=False)
with (root/'archive-verification.json').open('x',encoding='utf-8') as f:json.dump(result,f,ensure_ascii=False,indent=2)
print(json.dumps(result))

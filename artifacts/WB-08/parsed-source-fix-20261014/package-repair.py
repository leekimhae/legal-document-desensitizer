import hashlib, json, pathlib, zipfile

HERE = pathlib.Path(__file__).resolve().parent
BUNDLE = HERE / 'repair-bundle'
contract_bytes = (BUNDLE / 'repair-contract.json').read_bytes()
contract = json.loads(contract_bytes)
source = contract['productSourceCommit']
name = 'WB08-parsed-source-repair-' + source[:8]
files = ['apply-repair.cmd', 'apply-repair.ps1', 'repair-contract.json', 'README.txt']
files += ['payload/' + row['path'] for row in contract['entries']]
assert len(files) == len(set(files)) == 9
target = HERE / (name + '.zip')
assert not target.exists(), 'Do not overwrite a handed-off ZIP'
fingerprints = []
with zipfile.ZipFile(target, 'x', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
    for member in files:
        body = (BUNDLE / member).read_bytes()
        if member.startswith('payload/'):
            row = next(row for row in contract['entries'] if row['path'] == member[8:])
            assert len(body) == row['next']['bytes']
            assert hashlib.sha256(body).hexdigest() == row['next']['sha256']
        info = zipfile.ZipInfo(name + '/' + member, (2026, 10, 14, 0, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED
        info.external_attr = 0o100644 << 16
        archive.writestr(info, body, compresslevel=9)
        fingerprints.append({'path': member, 'bytes': len(body), 'sha256': hashlib.sha256(body).hexdigest()})
with zipfile.ZipFile(target) as archive:
    assert len(archive.infolist()) == 9
    assert archive.testzip() is None
    for row in fingerprints:
        assert archive.read(name + '/' + row['path']) == (BUNDLE / row['path']).read_bytes()
raw = target.read_bytes()
receipt = {'schemaVersion': 1, 'scope': 'incremental-candidate-handoff',
           'zip': {'path': target.name, 'bytes': len(raw), 'sha256': hashlib.sha256(raw).hexdigest(), 'members': 9},
           'productSourceCommit': source, 'baseZipSha256': contract['baseZipSha256'],
           'contract': {'bytes': len(contract_bytes), 'sha256': hashlib.sha256(contract_bytes).hexdigest()},
           'assets': fingerprints, 'crcAndExactMemberBytesVerified': True, 'actualTargetRun': False,
           'functionalAcceptance': False, 'cleanEnvironmentVerified': False, 'offlineAcceptance': False,
           'formalAcceptance': False, 'distributionAllowed': False, 'productionReady': False, 'wb09Ready': False}
(HERE / 'repair-handoff.json').write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(receipt, ensure_ascii=False))

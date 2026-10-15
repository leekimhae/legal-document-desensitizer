"""Package only this sibling's finalized source candidate; create ZIP exclusively."""
import hashlib
import json
import pathlib
import zipfile

HERE = pathlib.Path(__file__).resolve().parent
BUNDLE = HERE / 'repair-bundle'


def main():
    contract_raw = (BUNDLE / 'repair-contract.json').read_bytes()
    contract = json.loads(contract_raw)
    assert contract['purpose'] == 'WB08MixedRegionRepair' and contract['finalized'] is True
    assert len(contract['entries']) == 9 and len(contract['prerequisites']) == 65
    assert all(contract[field] is False for field in
               ('functionalAcceptance', 'distributionAllowed', 'productionReady'))
    members = ['apply-repair.cmd', 'apply-repair.ps1', 'README.txt', 'repair-contract.json']
    members += ['payload/' + row['path'] for row in contract['entries']]
    assert len(members) == 13 and len(set(members)) == 13
    for row in contract['entries']:
        raw = (BUNDLE / 'payload' / row['path']).read_bytes()
        assert len(raw) == row['next']['bytes']
        assert hashlib.sha256(raw).hexdigest() == row['next']['sha256']
    output = HERE / ('WB08-mixed-region-repair-' + contract['productSourceCommit'][:8] + '.zip')
    assert not output.exists(), 'REFUSE_OVERWRITE'
    with zipfile.ZipFile(output, 'x', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name in members:
            path = BUNDLE / name
            assert path.is_relative_to(BUNDLE)
            assert all(not parent.is_symlink() and not parent.is_junction()
                       for parent in (path, *path.parents) if parent.exists())
            info = zipfile.ZipInfo('WB08-mixed-region-repair/' + name, (2026, 10, 15, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            archive.writestr(info, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    with zipfile.ZipFile(output) as archive:
        assert archive.testzip() is None
        assert archive.namelist() == ['WB08-mixed-region-repair/' + name for name in members]
        for name in members:
            assert archive.read('WB08-mixed-region-repair/' + name) == (BUNDLE / name).read_bytes()
    raw = output.read_bytes()
    report = {'schemaVersion': 1, 'productSourceCommit': contract['productSourceCommit'],
              'sourceFinalized': True, 'zip': {'name': output.name, 'bytes': len(raw),
              'sha256': hashlib.sha256(raw).hexdigest(), 'members': len(members)},
              'contractSha256': hashlib.sha256(contract_raw).hexdigest(),
              'memberByteEqualityVerified': True, 'crcVerified': True, 'actualTargetRun': False,
              'functionalAcceptance': False, 'distributionAllowed': False, 'productionReady': False}
    target = HERE / 'package-verification.json'
    with target.open('x', encoding='utf-8', newline='\n') as stream:
        json.dump(report, stream, ensure_ascii=False, indent=2)
        stream.write('\n')
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()

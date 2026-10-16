"""Package exactly the reviewed fixed-target cancellation tool, then check CRCs."""
from pathlib import Path
import hashlib
import json
import zipfile

root = Path(__file__).resolve().parent
members = ['cancel-pending-prompt.cmd', 'cancel-pending-prompt.ps1', 'README.txt']
archive = root / 'WB08-cancel-pending-prompt-20261016.zip'
with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED) as output:
    for name in members:
        output.writestr(name, (root / name).read_bytes())
with zipfile.ZipFile(archive) as checked:
    assert checked.namelist() == members
    assert checked.testzip() is None
    for name in members:
        assert checked.read(name) == (root / name).read_bytes()
    listing = [{'path': item.filename, 'bytes': item.file_size,
                'crc32': f'{item.CRC:08x}',
                'sha256': hashlib.sha256(checked.read(item.filename)).hexdigest()}
               for item in checked.infolist()]
receipt = {
    'schemaVersion': 1,
    'purpose': 'normal-cancel-only-fixed-target-native-passphrase-window',
    'targetRoot': r'C:\Users\T\Desktop\WB08验收\法律文书脱敏助手-便携版',
    'expectedNativeSha256': '6816ba24db9aaafc1ee2e6a0206ff021a3a44bf65650661442057525c39095fb',
    'archive': archive.name, 'bytes': archive.stat().st_size,
    'sha256': hashlib.sha256(archive.read_bytes()).hexdigest(),
    'exactMembersAndCrcPassed': True, 'members': listing,
    'developmentTest': {'nodeTests': 2, 'passed': 2, 'scenarios': [
        'normal-WM_CLOSE-exit3-no-owned-residue', 'wrong-hash-no-close',
        'wrong-parent-no-close', 'multiple-candidates-no-close'],
        'log': 'green.log', 'secretsEntered': False,
        'allOwnedPidsAbsentAfterFixtureCleanup': True},
    'targetMachineExecutionObserved': False,
    'mappingCreated': False, 'currentRoundCompleted': False,
}
(root / 'delivery.json').write_text(json.dumps(receipt, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps({'archive': archive.name, 'bytes': receipt['bytes'],
                  'sha256': receipt['sha256'], 'members': len(members),
                  'crcPassed': True}, ensure_ascii=False))

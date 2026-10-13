"""Package only the bounded probe assets; never read a model or case."""
import hashlib
import json
from pathlib import Path
import zipfile

root = Path(__file__).absolute().parent
contract_path = root / 'probe-contract.json'
contract = json.loads(contract_path.read_text(encoding='utf-8'))
names = [row['path'] for row in contract['assets']] + ['probe-contract.json']
expected = {row['path']: row for row in contract['assets']}
output = root.parent / 'WB08-torch-token-control-e51b9c7b-v1.zip'
for name in names:
    if '/' in name or '\\' in name or (root / name).is_symlink():
        raise ValueError('PACKAGE_SCOPE')
    data = (root / name).read_bytes()
    if name in expected:
        row = expected[name]
        if len(data) != row['bytes'] or hashlib.sha256(data).hexdigest() != row['sha256']:
            raise ValueError('PACKAGE_BINDING')
with zipfile.ZipFile(output, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
    for name in names:
        archive.writestr(name, (root / name).read_bytes())
with zipfile.ZipFile(output) as archive:
    if archive.testzip() is not None or archive.namelist() != names:
        raise ValueError('PACKAGE_CRC')
    for name in names:
        if archive.read(name) != (root / name).read_bytes():
            raise ValueError('PACKAGE_BYTES')
print(json.dumps({'zipBytes': output.stat().st_size,
                  'zipSha256': hashlib.sha256(output.read_bytes()).hexdigest(),
                  'entries': len(names), 'crcPassed': True, 'bytesMatched': True}, separators=(',', ':')))

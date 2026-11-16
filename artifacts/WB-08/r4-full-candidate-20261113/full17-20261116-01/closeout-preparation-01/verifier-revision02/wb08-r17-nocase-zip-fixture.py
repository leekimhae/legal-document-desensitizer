"""Synthetic ZIP protocol fixture only: never reads guest/old-case content."""
import copy
import hashlib
import importlib.util
import json
import ntpath
from pathlib import Path
import sys
import zipfile

spec = importlib.util.spec_from_file_location('nocase_verifier', sys.argv[1])
verifier = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verifier)
root = Path(sys.argv[2])
binding_bytes = (root / 'binding.json').read_bytes()
binding = json.loads(binding_bytes)
pack = lambda value: json.dumps(value, ensure_ascii=False).encode('utf-8')
digest = lambda data: hashlib.sha256(data).hexdigest()
baseline = {'directories': [{**row, 'idMatch': True, 'sddlMatch': True} for row in binding['directories']], 'protectedFiles': binding['protectedFiles'], 'installPins': binding['installPins'], 'preservedCases': binding['preservedCases'], 'sourceMaterials': []}
for case in baseline['preservedCases']:
    case['pass'] = True
additional = [{'root': directory, 'directories': [row['path'] for row in binding['directories'] if row['path'].lower() == directory.lower() or row['path'].lower().startswith(directory.lower() + '\\')], 'files': [{**row, 'match': True} for row in binding['additionalFrozenFiles'] if row['path'].lower().startswith(directory.lower() + '\\')], 'exactSetMatch': True} for directory in binding['additionalRoots']]
state = {'context': {'identity': binding['product']['identity'], 'session': 1, 'elevated': False, 'psVersion': '5.1.fixture', 'apartment': 'STA', 'effectivePolicy': 'Restricted', 'processPolicy': None, 'scopes': binding['originalContext']['policies'], 'commandLine': 'powershell.exe -NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand fixture'}, 'network': binding['originalContext']['network'], 'processes': []}
flags = {'caseCreated': False, 'businessReplayed': False, 'oldCasesCopied': False, 'fullR4PassClaimed': False}
protection = {'before': {'baseline': baseline, 'additional': additional}, 'after': {'baseline': baseline, 'additional': additional}, 'stable': True, 'normalClose': binding['normalClose'], 'normalCloseReceiptSha256': binding['normalCloseReceiptSha256'], 'firstStop': binding['firstStop'], 'product': binding['product'], 'output': {'empty': True, 'files': 0, 'directories': ['', '正例', '负例']}, 'state': state, 'stateAfter': state, **flags}


def make(mode):
    files = {'runtime/' + row['name']: (root / row['name']).read_bytes() for row in binding['runtimePins']}
    files['runtime/create-positive.ps1'] = b'# static definition only'
    files['runtime/tools/one.ps1'] = b'# nested static definition'
    if mode == 'business':
        files['runtime/bridge-create-positive.json'] = b'{}'
    sources = []
    for name, data in files.items():
        pin = {'bytes': len(data), 'sha256': digest(data)}
        sources.append({'archivePath': name, 'source': ntpath.join(binding['runDir'], *name[len('runtime/'):].split('/')), 'role': 'runtime', 'before': pin, 'copied': pin, 'after': pin, 'stable': True})
    directories = [{'archivePath': 'runtime/', 'source': binding['runDir'], 'role': 'runtime'}, {'archivePath': 'runtime/tools/', 'source': ntpath.join(binding['runDir'], 'tools'), 'role': 'runtime'}]
    manifest = {'kind': 'WB08_R17_NOCASE_COLLECTION', 'run': binding['run'], 'runtimeRoot': binding['runDir'], 'excluded': [], 'sourceFilesNotMoved': True, 'hostOriginals': binding['hostOriginals'], 'sources': sources, 'directories': directories, **flags}
    report = copy.deepcopy(protection)
    if mode == 'identity':
        report['before']['baseline']['directories'][0]['sddl'] = 'changed'
        report['after']['baseline']['directories'][0]['sddl'] = 'changed'
    if mode == 'extra-missing':
        report['before']['additional'][0]['files'].pop()
        report['after']['additional'][0]['files'].pop()
    if mode == 'bytes':
        files['runtime/create-positive.ps1'] = b'changed after manifest'
    files.update({'closeout-binding.json': binding_bytes, 'collection-manifest.json': pack(manifest), 'protection-after-stop.json': pack(report), 'host-originals/r4-start.once.json': (root / 'r4-start.once.json').read_bytes(), 'host-originals/first-stop.json': (root / 'first-stop.json').read_bytes()})
    zip_path = root / (mode + '.zip')
    with zipfile.ZipFile(zip_path, 'x', compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('runtime/', b'')
        archive.writestr('runtime/tools/', b'')
        archive.writestr('host-originals/', b'hidden directory payload' if mode == 'directory-payload' else b'')
        for name, data in files.items():
            archive.writestr(name, data)
    raw = zip_path.read_bytes()
    result = {'status': 'COLLECTED_R17_NOCASE_EVIDENCE', 'run': binding['run'], 'bytes': len(raw), 'sha256': digest(raw), 'files': len(sources), 'directories': len(directories), 'metadataFiles': 5, 'metadataDirectories': 1, 'sourceStableAfterZip': True, 'protectionStableAfterZip': True, 'outputEmptyAfterZip': True, 'stateAfter': state, 'productStarted': False, **flags}
    result_path = root / (mode + '.result.json')
    result_path.write_bytes(pack(result))
    return zip_path, result_path


if len(sys.argv) == 4 and sys.argv[3] == 'directory-payload-only':
    zip_path, result_path = make('directory-payload')
    try:
        verifier.verify(zip_path, result_path, root / 'binding.json')
    except ValueError:
        print(json.dumps({'directoryPayloadRejected': True, 'actualGuestExecuted': False}))
    else:
        raise AssertionError('nonempty directory member accepted')
else:
    zip_path, result_path = make('valid')
    assert verifier.verify(zip_path, result_path, root / 'binding.json')['status'] == 'PASS'
    rejected = 0
    for mode in ['bytes', 'business', 'identity', 'extra-missing']:
        zip_path, result_path = make(mode)
        try:
            verifier.verify(zip_path, result_path, root / 'binding.json')
        except ValueError:
            rejected += 1
        else:
            raise AssertionError('unsafe fixture accepted: ' + mode)
    assert rejected == 4
    print(json.dumps({'syntheticZip': 'PASS', 'rejected': rejected, 'actualGuestExecuted': False}))

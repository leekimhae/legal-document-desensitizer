"""Read-only integrity verification for an exported WB08 review bundle. No VM calls."""
import hashlib
import json
from pathlib import Path, PurePosixPath
import sys
import zipfile

FORBIDDEN = {'.git', 'node_modules', '.runtime', '.pnpm-store', 'torch-cache', '__pycache__'}

def need(ok, code):
    if not ok:
        raise ValueError(code)

def safe(name):
    p = PurePosixPath(name)
    return bool(name) and not p.is_absolute() and '\\' not in name and ':' not in name and str(p) == name and not any(x in {'.', '..'} or x.lower() in FORBIDDEN for x in p.parts)

def sha(data):
    return hashlib.sha256(data).hexdigest()

def verify(root, archive=None):
    root = Path(root)
    manifest_bytes = (root / 'MANIFEST.json').read_bytes()
    m = json.loads(manifest_bytes)
    need(m['kind'] == 'WB08_AGENT_REVIEW_EXPORT' and m['readOnlyExport'] is True and m['round18Allowed'] is False and m['r4Result'] == 'FAIL_STEP01_TOOL_BLOCKED', 'EXPORT_SCOPE')
    expected = {}
    for row in m['files']:
        name = row['path']
        need(safe(name) and name not in expected and name != 'MANIFEST.json', 'UNSAFE_OR_DUPLICATE_PATH')
        expected[name] = row
    actual = set()
    for p in root.rglob('*'):
        need(not p.is_symlink() and not getattr(p.lstat(), 'st_file_attributes', 0) & 0x400, 'REPARSE_NOT_ALLOWED')
        if p.is_file():
            name = p.relative_to(root).as_posix()
            need(safe(name), 'FORBIDDEN_FILE_PATH')
            if name != 'MANIFEST.json':
                actual.add(name)
    need(actual == set(expected), 'EXACT_FILE_SET')
    total = 0
    for name, row in expected.items():
        data = (root / name).read_bytes()
        need(len(data) == row['bytes'] and sha(data) == row['sha256'], 'FILE_HASH ' + name)
        if row.get('gitBlob'):
            blob = hashlib.sha1(b'blob ' + str(len(data)).encode() + b'\0' + data).hexdigest()
            need(blob == row['gitBlob'], 'GIT_BLOB ' + name)
        total += len(data)
    need(set(m['requiredFiles']).issubset(expected), 'MISSING_CRITICAL_FILES')
    inventory = json.loads((root / m['sourceInventory']).read_bytes())
    for group in inventory['groups']:
        names = {row['path'] for row in m['files'] if row['originKind'] == group['originKind']}
        need(names == set(group['paths']) and len(names) == group['count'], 'SOURCE_COVERAGE')
    main = m['candidateMain']
    need(sha((root / main['path']).read_bytes()) == main['sha256'], 'CANDIDATE_MAIN')
    result = {'status': 'PASS', 'kind': 'WB08_HANDOFF_EXPORT_VERIFICATION', 'files': len(expected) + 1, 'bytesWithoutManifest': total, 'sourceGroups': {g['originKind']: g['count'] for g in inventory['groups']}, 'round18Allowed': False, 'vmCalls': 0}
    if archive:
        prefix = root.name + '/'
        with zipfile.ZipFile(archive) as z:
            infos = z.infolist()
            names = [x.filename for x in infos]
            need(len(names) == len(set(x.casefold() for x in names)), 'ZIP_DUPLICATE')
            need(set(names) == {prefix + n for n in expected} | {prefix + 'MANIFEST.json'}, 'ZIP_EXACT_MEMBERS')
            need(z.testzip() is None, 'ZIP_CRC')
            for info in infos:
                need(not info.is_dir() and not info.flag_bits & 1 and (info.external_attr >> 16) & 0o170000 != 0o120000, 'ZIP_MEMBER_TYPE')
                rel = info.filename[len(prefix):]
                need(z.read(info) == (root / rel).read_bytes(), 'ZIP_TREE_BYTES')
        data = Path(archive).read_bytes()
        result['archive'] = {'bytes': len(data), 'sha256': sha(data), 'members': len(names), 'crc': 'PASS', 'exactBytes': 'PASS'}
    return result

if __name__ == '__main__':
    need(len(sys.argv) in (1, 2, 3), 'USAGE_ROOT_OPTIONAL_ZIP')
    print(json.dumps(verify(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent, sys.argv[2] if len(sys.argv) > 2 else None), ensure_ascii=False))

"""Host-only verification of the stopped, single-TXT step03 evidence collection.

This verifies collection/protection evidence. It does not promote the separate
scan/resolve/UI audit, a full R4, publication, signing, or recovery result.
"""
import argparse
import hashlib
import json
import ntpath
from pathlib import Path
import re
import stat
import sys
import zipfile

RUN = 'step03-chain-20261116-01'
CASE_ID = 'ad1f03b6-77b0-4e0e-b9db-6cb4fba95176'
GUEST = r'C:\Users\Public\Documents\WB08-Acceptance\tool-checks\step03-chain-20261116-01'
CASE = r'C:\Users\小李\AppData\Local\CaseRedactor\workspaces' + '\\' + CASE_ID
OUTPUT = r'C:\Users\小李\Desktop\WB08-Step03Chain-20261116-01'
INSTALL = r'C:\PaddleCandidate-05\CaseRedactor-Paddle'
START = '2026-11-16T11:51:26.6100727Z'
INITIALIZER_RELATIVE = 'positive/02_Agent脱敏材料/publication-format.v2.json'
INITIALIZER_SHA = '0a738a7f77a7c735f6e5f19d6e69699dc223ffead8c994d6d7d609b425a44fb6'
METADATA = {'collection-manifest.json', 'protection-after-stop.json', 'closeout-binding.json'}
SCOPES = {'MachinePolicy', 'UserPolicy', 'Process', 'CurrentUser', 'LocalMachine'}


def require(condition, code):
    if not condition:
        raise ValueError(code)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def parse(data):
    return json.loads(data.decode('utf-8-sig'))


def keyed(rows, key, code):
    require(isinstance(rows, list), code)
    result = {}
    for row in rows:
        value = row.get(key)
        require(isinstance(value, str) and value and value.casefold() not in result, code)
        result[value.casefold()] = row
    return result


def exact_false(obj, keys):
    require(all(obj.get(k) is False for k in keys), 'BUSINESS_CLAIM')


def product(p):
    return (p.get('mainPid') == 6100 and p.get('startedUtc') == START
            and p.get('exe') == INSTALL + r'\runtime\electron\electron.exe'
            and p.get('entry') == INSTALL + r'\start-portable.cmd'
            and p.get('identity') == r'DESKTOP-NTBK127\小李' and p.get('session') == 1)


def normal_close(value, expected):
    clean = dict(value)
    clean.pop('sourceReceiptSha256', None)
    require(clean == expected and clean.get('status') == 'CLOSED'
            and product(clean.get('product', {})) and clean.get('normalCloseRequested') is True
            and clean.get('forceUsed') is False and clean.get('remaining') == [], 'NORMAL_CLOSE')


def directory_id(value):
    found = re.search(r'0x([a-fA-F0-9]{32})(?![a-fA-F0-9])', value or '')
    require(found is not None, 'DIRECTORY_ID_FORMAT')
    return found[1].lower()


def compare_pins(actual, expected, code):
    aa, ee = keyed(actual, 'path', code), keyed(expected, 'path', code)
    require(aa.keys() == ee.keys(), code + '_SET')
    for key, old in ee.items():
        row = aa[key]
        require(row.get('bytes') == old.get('bytes') and isinstance(old.get('bytes'), int)
                and row.get('sha256') == old.get('sha256') and row.get('match') is True, code)


def output_initializer(archive, binding):
    expected = binding['outputInitializer']
    marker = archive.read('output/' + INITIALIZER_RELATIVE)
    require(len(marker) == expected.get('bytes') == 209 and digest(marker) == expected.get('sha256') == INITIALIZER_SHA,
            'OUTPUT_INITIALIZER_BYTES')
    value = json.loads(marker.decode('utf-8'))
    require(set(value) == {'epochId', 'protocol', 'resourceKeys', 'rootRole', 'schemaVersion', 'workspaceId'}
            and value.get('schemaVersion') == 2 and value.get('protocol') == 'wb05-activation-v2'
            and value.get('workspaceId') == CASE_ID and value.get('rootRole') == 'publication'
            and value.get('resourceKeys') == ['publication']
            and value.get('epochId') == 'e80edad4-188f-4dd3-acc9-34e32773da6f'
            and json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode('utf-8') == marker
            and value == expected.get('format'), 'OUTPUT_INITIALIZER_SCHEMA')
    require(expected.get('classification') == 'INITIALIZATION_MARKER_ONLY'
            and expected.get('relativePath') == INITIALIZER_RELATIVE
            and expected.get('path') == OUTPUT + '\\' + INITIALIZER_RELATIVE.replace('/', '\\')
            and expected.get('caseManifest', {}).get('path') == CASE + r'\00_任务配置\versions\00000001.json',
            'OUTPUT_INITIALIZER_BINDING')
    manifest_bytes = archive.read('new-case-after-normal-close/00_任务配置/versions/00000001.json')
    require(digest(manifest_bytes) == expected['caseManifest'].get('sha256'), 'OUTPUT_CASE_MANIFEST_BYTES')
    manifest = parse(manifest_bytes)
    publication = manifest.get('storage', {}).get('publication', {})
    require(manifest.get('schemaVersion') == 2 and manifest.get('workspaceId') == CASE_ID
            and manifest.get('publishRoot') == OUTPUT + r'\positive\02_Agent脱敏材料'
            and manifest.get('storage', {}).get('protocol') == 'wb05-activation-v2'
            and publication.get('epochId') == value['epochId'] and publication.get('formatSha256') == INITIALIZER_SHA
            and manifest.get('storage', {}).get('case', {}).get('epochId') != value['epochId'],
            'OUTPUT_CASE_PUBLICATION_BINDING')


def protection(value, binding):
    require(value.get('before') == value.get('after') and value.get('stable') is True,
            'PROTECTION_STABLE')
    actual = value['after']
    aa = keyed(actual.get('directories'), 'path', 'DIRECTORY_SET')
    ee = keyed(binding['directories'], 'path', 'DIRECTORY_SET')
    require(len(aa) == 95 and aa.keys() == ee.keys(), 'DIRECTORY_SET')
    for key, old in ee.items():
        row = aa[key]
        require(directory_id(row.get('id')) == directory_id(old.get('id'))
                and row.get('sddl') == old.get('sddl') and row.get('idMatch') is True
                and row.get('sddlMatch') is True, 'DIRECTORY_CHANGED')
    require(len(binding['protectedFiles']) == 12 and len(binding['installPins']) == 5,
            'PIN_COUNT')
    compare_pins(actual.get('protectedFiles'), binding['protectedFiles'], 'PROTECTED_FILE')
    compare_pins(actual.get('installPins'), binding['installPins'], 'INSTALL_PIN')
    aa = keyed(actual.get('preservedCases'), 'source', 'OLD_CASE_FILESET')
    ee = keyed(binding['preservedCases'], 'source', 'OLD_CASE_FILESET')
    require(aa.keys() == ee.keys() and sorted(len(v['files']) for v in ee.values()) == [13, 31, 34],
            'OLD_CASE_FILESET')
    for key, old in ee.items():
        row = aa[key]
        actual_files = keyed(row.get('files'), 'relativePath', 'OLD_CASE_FILESET')
        expected_files = keyed(old['files'], 'relativePath', 'OLD_CASE_FILESET')
        require(row.get('pass') is True and actual_files.keys() == expected_files.keys(),
                'OLD_CASE_FILESET')
        for name, pinned in expected_files.items():
            observed = actual_files[name]
            require(observed.get('bytes') == pinned['bytes']
                    and observed.get('sha256') == pinned['sha256']
                    and observed.get('match') is True, 'OLD_CASE_BYTES')
    require(len(binding['materials']) == 1 and len(actual.get('sourceMaterials', [])) == 1,
            'CURRENT_ORIGINAL_COUNT')
    original, observed = binding['materials'][0], actual['sourceMaterials'][0]
    require(all(observed.get(k) == original[k] for k in ['sourcePath', 'storedPath', 'materialId'])
            and observed.get('match') is True, 'CURRENT_ORIGINAL_BINDING')
    snap = {'bytes': original['sourceBytes'], 'sha256': original['sourceSha256']}
    require(observed.get('source') == snap and observed.get('stored') == snap,
            'CURRENT_ORIGINAL_BYTES')
    normal_close(value.get('normalClose', {}), binding['normalClose'])
    require(value['normalClose'].get('sourceReceiptSha256') == binding['normalCloseReceiptSha256'],
            'NORMAL_CLOSE_RECEIPT')
    require(value.get('processes') == [] and value.get('network')
            and all(n.get('Status') == 'Disconnected' for n in value['network']), 'OFFLINE_IDLE')
    policy = value.get('executionPolicy', {})
    scopes = policy.get('scopes', [])
    require(policy.get('effective') == 'Restricted' and policy.get('processEnvironment') is None
            and len(scopes) == 5 and {r.get('scope') for r in scopes} == SCOPES
            and all(r.get('policy') == 'Undefined' for r in scopes)
            and policy.get('identity') == binding['product']['identity']
            and policy.get('session') == 1 and policy.get('elevated') is False
            and policy.get('apartment') == 'STA' and str(policy.get('psVersion', '')).startswith('5.1.')
            and policy.get('noBypass') is True, 'ORIGINAL_EXECUTION_CONTEXT')
    line = policy.get('commandLine', '')
    require(all(re.search(r'(?i)(?:^|\s)-' + flag + r'\b', line)
                for flag in ['NoProfile', 'NonInteractive', 'STA'])
            and re.search(r'(?i)-(?:ExecutionPolicy|ep)\s+Bypass', line) is None,
            'ORIGINAL_COMMAND_FLAGS')
    require(value.get('forbiddenBusinessEvidence') == []
            and value.get('recoveredMappingAbsent') is True
            and value.get('oldCasesNotCopied') is True and value.get('outputFileCount') == 1
            and value.get('releasedArtifactCount') == 0
            and value.get('outputInitialization') == binding.get('outputInitializer'),
            'OUT_OF_SCOPE_BUSINESS')
    exact_false(value, ['step03PassClaimed', 'fullR4Allowed'])


def verify(zip_path, result, binding_bytes):
    binding = parse(binding_bytes)
    require(binding.get('schemaVersion') == 2 and binding.get('closeoutRevision') == '02'
            and binding.get('kind') == 'WB08_STEP03_SPECIAL_CLOSEOUT_BINDING'
            and binding.get('run') == RUN and binding.get('workspaceId') == CASE_ID
            and binding.get('runDir') == GUEST and binding.get('caseRoot') == CASE
            and binding.get('outputRoot') == OUTPUT and binding.get('install') == INSTALL
            and binding.get('closeoutRoot') == GUEST + r'\closeout-20261116-02'
            and product(binding.get('product', {})), 'EXACT_SPECIAL_BINDING')
    exact_false(binding, ['allowProductStart', 'allowBusinessReplay', 'fullR4Allowed',
                          'step04Allowed', 'step03PassClaimed'])
    normal_close(binding.get('normalClose', {}), binding.get('normalClose', {}))
    data = Path(zip_path).read_bytes()
    require(result.get('bytes') == len(data) and result.get('sha256') == digest(data), 'ZIP_SHA')
    require(result.get('status') == 'COLLECTED_STEP03_SPECIAL_EVIDENCE'
            and result.get('run') == RUN and result.get('workspaceId') == CASE_ID
            and result.get('path') == binding['closeoutRoot'] + r'\step03-special-evidence-20261116.zip'
            and result.get('closeoutRevision') == '02' and result.get('metadataFiles') == 3 and result.get('sourceStableAfterZip') is True
            and result.get('protectionStableAfterZip') is True
            and result.get('outputInitializerStableAfterZip') is True
            and result.get('productProcessesAfter') == [] and result.get('networkAfter')
            and all(n.get('Status') == 'Disconnected' for n in result['networkAfter'])
            and result.get('businessResult') == 'NOT_ASSERTED_BY_COLLECTION', 'RESULT_BINDING')
    exact_false(result, ['businessReplayed', 'productStarted', 'step03PassClaimed'])
    with zipfile.ZipFile(zip_path) as archive:
        entries = archive.infolist()
        require(len(entries) < 20000 and sum(e.file_size for e in entries) < 1024**3,
                'ZIP_BOUNDS')
        seen = set()
        for entry in entries:
            name = entry.filename
            require(name and not name.startswith('/') and '\\' not in name and ':' not in name
                    and all(p and p not in ('.', '..') for p in name.rstrip('/').split('/')),
                    'UNSAFE_MEMBER')
            require(name.casefold() not in seen, 'DUPLICATE_MEMBER')
            seen.add(name.casefold())
            require(not (entry.flag_bits & 1) and not stat.S_ISLNK(entry.external_attr >> 16),
                    'UNSAFE_MEMBER_TYPE')
            require(re.match(r'(?i)^recovered[-_]?mapping(?:[.-].*)?$', name.rstrip('/').rsplit('/', 1)[-1])
                    is None, 'RECOVERED_MAPPING')
        require(archive.testzip() is None, 'CRC')
        require(METADATA.issubset(archive.namelist()), 'METADATA_MISSING')
        require(archive.read('closeout-binding.json') == binding_bytes, 'BINDING_BYTES')
        manifest = parse(archive.read('collection-manifest.json'))
        report = parse(archive.read('protection-after-stop.json'))
        for obj in [manifest, report]:
            require(obj.get('run') == RUN and obj.get('workspaceId') == CASE_ID
                    and obj.get('schemaVersion') == 2 and obj.get('closeoutRevision') == '02', 'METADATA_SCOPE')
        require(manifest.get('kind') == 'WB08_STEP03_SPECIAL_CLOSEOUT'
                and manifest.get('excluded') == [binding['closeoutRoot']]
                and manifest.get('recoveredMappingAbsent') is True
                and manifest.get('sourceFilesNotMoved') is True, 'MANIFEST_SCOPE')
        exact_false(manifest, ['businessReplayed', 'oldCasesCopied', 'step03PassClaimed'])
        files = keyed(manifest.get('sources'), 'archivePath', 'MANIFEST_FILES')
        directories = keyed(manifest.get('directories'), 'archivePath', 'MANIFEST_DIRECTORIES')
        expected = {r['archivePath'] for r in files.values()} | {r['archivePath'] for r in directories.values()} | METADATA
        require(set(archive.namelist()) == expected and len(entries) == len(expected), 'EXACT_MEMBER_SET')
        require(result.get('files') == len(files) and result.get('directories') == len(directories),
                'RESULT_MEMBER_COUNTS')
        roots = {'runtime': ('runtime', GUEST), 'newcase': ('new-case-after-normal-close', CASE),
                 'output': ('output', OUTPUT)}
        for row in list(files.values()) + list(directories.values()):
            role = row.get('role')
            require(role in roots, 'SOURCE_ROLE')
            prefix, root = roots[role]
            name = row['archivePath']
            require(name.startswith(prefix + '/'), 'SOURCE_ROOT')
            relative = name[len(prefix) + 1:].rstrip('/')
            source = root + ('\\' + relative.replace('/', '\\') if relative else '')
            require(row.get('source') == source, 'SOURCE_ROOT')
            own_root = ntpath.basename(binding['closeoutRoot'])
            require(not (role == 'runtime' and (relative == own_root
                        or relative.startswith(own_root + '/'))), 'SELF_COLLECTION')
        require(all(p + '/' in directories for p, _ in roots.values()), 'PREFIX_DIRECTORIES')
        for row in directories.values():
            entry = archive.getinfo(row['archivePath'])
            require(entry.is_dir() and entry.file_size == 0, 'DIRECTORY_ENTRY')
        for row in files.values():
            name = row['archivePath']
            require(not name.endswith('/') and (row.get('role') != 'output'
                    or name == 'output/' + INITIALIZER_RELATIVE), 'OUTPUT_INITIALIZER_FILESET')
            require(row.get('stable') is True and row.get('before') == row.get('copied') == row.get('after'),
                    'SOURCE_UNSTABLE')
            content = archive.read(name)
            require(row['after'] == {'bytes': len(content), 'sha256': digest(content)}, 'MEMBER_SHA')
            parent = name.rsplit('/', 1)[0] + '/'
            require(parent.casefold() in directories, 'PARENT_DIRECTORY_MISSING')
            leaf = name.rsplit('/', 1)[-1]
            require(not re.match(r'(?i)^(?:step(?:0?[4-9]|10)[-_.].*\.intent\.json|step03-name-split.*\.json|negative-.*\.intent\.json)$', leaf),
                    'OUT_OF_SCOPE_BUSINESS')
        pins = keyed(binding['hostEvidence'], 'name', 'FACT_PIN_SET')
        require(set(pins) == {'bridge-basic-admission.json', 'bridge-basic-normal-close.json',
                'product-bound.json', 'step01-materials.json', 'parse-proof.json', 'product-launch.intent.json'}, 'FACT_PIN_SET')
        for name, pin in pins.items():
            content = archive.read('runtime/' + name)
            require(len(content) == pin['bytes'] and digest(content) == pin['sha256'], 'RAW_FACT_SHA')
        close = parse(archive.read('runtime/bridge-basic-normal-close.json'))
        require(close.get('success') is True and len(close.get('output', [])) == 1, 'NORMAL_CLOSE_RECEIPT')
        normal_close(close['output'][0], binding['normalClose'])
        require(digest(archive.read('runtime/bridge-basic-normal-close.json')) == binding['normalCloseReceiptSha256'], 'NORMAL_CLOSE_RECEIPT')
        require(digest(archive.read('runtime/bridge-basic-admission.json')) == binding['admissionReceiptSha256'], 'ADMISSION_RECEIPT')
        step = parse(archive.read('runtime/step01-materials.json'))
        require(step.get('status') == 'PASS' and step.get('workspace', {}).get('workspaceId') == CASE_ID
                and step['workspace'].get('caseRoot') == CASE and product(step.get('product', {}))
                and step.get('receiptCount') == 1 and step.get('materials') == binding['materials'], 'STEP01_BINDING')
        require(step['workspace'].get('manifestPath') == binding['outputInitializer']['caseManifest']['path']
                and step['workspace'].get('manifestSha256') == binding['outputInitializer']['caseManifest']['sha256'],
                'OUTPUT_CASE_STEP01_BINDING')
        require(len([r for r in files.values() if r.get('role') == 'output']) == 1,
                'OUTPUT_INITIALIZER_FILESET')
        output_initializer(archive, binding)
        material = binding['materials'][0]
        relative = material['storedPath'][len(CASE) + 1:].replace('\\', '/')
        original = archive.read('new-case-after-normal-close/' + relative)
        require(len(original) == material['sourceBytes'] == 212
                and digest(original) == material['sourceSha256'], 'CURRENT_ORIGINAL_BYTES')
        parsed = parse(archive.read('runtime/parse-proof.json'))
        require(parsed.get('status') == 'PASS' and parsed.get('workspaceId') == CASE_ID
                and parsed.get('materialId') == material['materialId']
                and parsed.get('sourceSha256') == material['sourceSha256']
                and parsed.get('noOCR') is True and parsed.get('finalEngine') == 'markitdown', 'PARSE_BINDING')
        protection(report, binding)
    return {'status': 'PASS', 'run': RUN, 'workspaceId': CASE_ID,
            'zipBytes': len(data), 'zipSha256': digest(data), 'members': len(entries),
            'files': len(files), 'directories': len(directories), 'crc': 'PASS',
            'exactMembers': 'PASS', 'memberBytesSha256': 'PASS', 'sourceSnapshotsStable': 'PASS',
            'protectedDirectories': 95, 'protectedFiles': 12, 'oldCaseFiles': 78, 'installPins': 5,
            'normalClose': 'PASS', 'offlineOriginalPolicy': 'PASS', 'oldCasesCopied': False,
            'outputInitializer': 'INITIALIZATION_MARKER_ONLY', 'outputFiles': 1, 'releasedArtifactCount': 0,
            'step03PassClaimed': False, 'businessResult': 'NOT_ASSERTED_BY_COLLECTION',
            'limits': ['Separate current scan/resolve and UI completion audit remains authoritative.',
                       'No raw IPC snapshot or full R4 acceptance is inferred by this verifier.']}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ['zip', 'result', 'binding', 'out']:
        parser.add_argument('--' + name, required=True)
    args = parser.parse_args()
    require(not Path(args.out).exists(), 'FRESH_OUTPUT_REQUIRED')
    try:
        result = verify(args.zip, parse(Path(args.result).read_bytes()), Path(args.binding).read_bytes())
        status = 0
    except Exception as exc:
        result = {'status': 'FAIL', 'run': RUN, 'error': str(exc), 'step03PassClaimed': False}
        status = 1
    with open(args.out, 'x', encoding='utf-8', newline='\n') as stream:
        json.dump(result, stream, ensure_ascii=False, indent=2)
        stream.write('\n')
    print(json.dumps(result, ensure_ascii=False))
    return status


if __name__ == '__main__':
    sys.exit(main())

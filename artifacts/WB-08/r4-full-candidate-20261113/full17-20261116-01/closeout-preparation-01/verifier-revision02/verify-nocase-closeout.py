"""Independent host-only ZIP/CRC/old-protection verifier for stopped R17 NO_CASE."""
import hashlib
import json
import ntpath
from pathlib import Path, PurePosixPath
import re
import sys
import zipfile
import zlib

RUN = 'full17-20261116-01'
ALLOWED_LABELS = {'start-product', 'initial-casefield-readiness-observe-01', 'r17-control-close-after-failure', 'prestart-offline', 'stage-helper-libs', 'stage-external-tools', 'r4-full17-preflight-read'}
META = {'collection-manifest.json', 'protection-after-stop.json', 'closeout-binding.json', 'host-originals/r4-start.once.json', 'host-originals/first-stop.json'}


def require(condition, code):
    if not condition:
        raise ValueError('R17_NOCASE_' + code)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def parse(data):
    return json.loads(data.decode('utf-8-sig'))


def indexed(rows, key):
    require(isinstance(rows, list), 'ROWS_REQUIRED')
    result = {row[key]: row for row in rows}
    require(len(result) == len(rows), 'DUPLICATE_KEY')
    return result


def equal_pins(expected, observed, key):
    left, right = indexed(expected, key), indexed(observed, key)
    require(left.keys() == right.keys(), 'PROTECTED_EXACT_SET')
    for name, pin in left.items():
        require(right[name]['bytes'] == pin['bytes'] and right[name]['sha256'] == pin['sha256'] and right[name].get('match') is True, 'PROTECTED_BYTES')


def no_business(relative):
    leaf = relative.rsplit('/', 1)[-1]
    match = re.fullmatch(r'bridge-(.+)\.json', leaf, re.I) or re.fullmatch(r'(.+)\.claim\.json', leaf, re.I)
    require(not match or match[1].lower() in ALLOWED_LABELS, 'BUSINESS_OR_UNKNOWN_CLAIM_BRIDGE')
    require(not leaf.lower().endswith('.intent.json') or leaf == 'product-launch.intent.json', 'BUSINESS_INTENT')
    require(not re.fullmatch(r'(?:create-intent|parent-intent|positive-case|negative-case|import-intent|parse-proof|step0[1-9][-_].*|step10[-_].*)\.json', leaf, re.I), 'BUSINESS_DATA')


def state(value, binding):
    context = value['context']
    require(context['identity'] == binding['product']['identity'] and context['session'] == 1 and context['elevated'] is False and str(context['psVersion']).startswith('5.1.') and context['apartment'] == 'STA' and context['effectivePolicy'] == 'Restricted' and context['processPolicy'] is None, 'ORIGINAL_CONTEXT')
    scopes = indexed(context['scopes'], 'scope')
    require(set(scopes) == {'CurrentUser', 'LocalMachine', 'MachinePolicy', 'Process', 'UserPolicy'} and all(row['policy'] == 'Undefined' for row in scopes.values()), 'ORIGINAL_POLICY')
    line = context['commandLine']
    require(all(re.search(pattern, line, re.I) for pattern in [r'-NoProfile\b', r'-NonInteractive\b', r'-STA\b', r'-WindowStyle\s+Hidden\b']) and not re.search(r'-(?:ExecutionPolicy|ep)\s+Bypass', line, re.I), 'ORIGINAL_FLAGS')
    require(value['processes'] == [] and value['network'] and sorted(value['network'], key=lambda row: row['Name']) == sorted(binding['originalContext']['network'], key=lambda row: row['Name']) and all(row['Status'] == 'Disconnected' for row in value['network']), 'OFFLINE_ZERO_PRODUCT')


def protection(value, binding):
    require(value['before'] == value['after'] and value['stable'] is True and value['normalClose'] == binding['normalClose'] and value['normalCloseReceiptSha256'] == binding['normalCloseReceiptSha256'] and value['firstStop'] == binding['firstStop'] and value['product'] == binding['product'], 'PROTECTION_STABLE_BINDING')
    actual = value['after']['baseline']
    dirs = indexed(actual['directories'], 'path')
    require(set(dirs) == {row['path'] for row in binding['directories']}, 'DIRECTORY_EXACT_SET')
    for row in binding['directories']:
        found = dirs[row['path']]
        require(found['id'].lower() == row['id'].lower() and found['sddl'] == row['sddl'] and found['idMatch'] is True and found['sddlMatch'] is True, 'DIRECTORY_ID_SDDL')
    equal_pins(binding['protectedFiles'], actual['protectedFiles'], 'path')
    equal_pins(binding['installPins'], actual['installPins'], 'path')
    cases = indexed(actual['preservedCases'], 'source')
    require(set(cases) == {row['source'] for row in binding['preservedCases']} and actual['sourceMaterials'] == [], 'OLD_CASE_SCOPE')
    for row in binding['preservedCases']:
        require(cases[row['source']]['pass'] is True, 'OLD_CASE_PASS')
        equal_pins(row['files'], cases[row['source']]['files'], 'relativePath')
    extra = indexed(value['after']['additional'], 'root')
    require(set(extra) == set(binding['additionalRoots']), 'EXTRA_ROOT_SET')
    for root, found in extra.items():
        prefix = root.lower() + '\\'
        expected_dirs = {row['path'] for row in binding['directories'] if row['path'].lower() == root.lower() or row['path'].lower().startswith(prefix)}
        expected_files = [row for row in binding['additionalFrozenFiles'] if row['path'].lower().startswith(prefix)]
        require(found['exactSetMatch'] is True and len(found['directories']) == len(set(found['directories'])) and set(found['directories']) == expected_dirs, 'EXTRA_DIRECTORY_SET')
        equal_pins(expected_files, found['files'], 'path')
    require(value['output']['empty'] is True and value['output']['files'] == 0 and set(value['output']['directories']) == {'', '正例', '负例'}, 'EMPTY_OUTPUT')
    for key in ['state', 'stateAfter']:
        state(value[key], binding)
    for key in ['caseCreated', 'businessReplayed', 'oldCasesCopied', 'fullR4PassClaimed']:
        require(value[key] is False, 'NOCASE_FLAGS')


def verify(zip_path, result_path, binding_path):
    zip_bytes, result_bytes, binding_bytes = Path(zip_path).read_bytes(), Path(result_path).read_bytes(), Path(binding_path).read_bytes()
    result, binding = parse(result_bytes), parse(binding_bytes)
    require(binding['run'] == RUN and binding['kind'] == 'WB08_R17_NOCASE_CLOSEOUT_BINDING' and binding['product']['mainPid'] == 3884 and binding['product']['startedUtc'] == '2026-11-16T14:44:23.7573710Z', 'RUN_PRODUCT_BINDING')
    require([len(binding[key]) for key in ['directories', 'protectedFiles', 'installPins', 'preservedCases', 'additionalFrozenFiles', 'additionalRoots']] == [197, 12, 5, 3, 651, 3], 'PROTECTION_COUNTS')
    closed = binding['normalClose']
    require(closed['status'] == 'CLOSED' and closed['before']['pid'] == 3884 and closed['before']['path'] == binding['product']['exe'] and closed['normalCloseRequested'] is True and closed['forceUsed'] is False and closed['remaining'] == [] and closed['r4Step09Executed'] is False, 'NORMAL_CLOSE')
    require(result['status'] == 'COLLECTED_R17_NOCASE_EVIDENCE' and result['run'] == RUN and result['bytes'] == len(zip_bytes) and result['sha256'] == digest(zip_bytes) and result['metadataFiles'] == 5 and result['metadataDirectories'] == 1 and result['sourceStableAfterZip'] is True and result['protectionStableAfterZip'] is True and result['outputEmptyAfterZip'] is True, 'RESULT_ZIP_BINDING')
    for key in ['businessReplayed', 'productStarted', 'caseCreated', 'oldCasesCopied', 'fullR4PassClaimed']:
        require(result[key] is False, 'RESULT_NOCASE_FLAGS')
    state(result['stateAfter'], binding)
    with zipfile.ZipFile(zip_path) as archive:
        infos = archive.infolist()
        names = [entry.filename for entry in infos]
        require(len(names) == len(set(name.casefold() for name in names)), 'ZIP_DUPLICATE')
        for entry in infos:
            name = entry.filename
            require(name and '\\' not in name and ':' not in name and not name.startswith('/') and '..' not in PurePosixPath(name).parts and str(PurePosixPath(name)) == name.rstrip('/') and not entry.flag_bits & 1 and (entry.external_attr >> 16) & 0o170000 != 0o120000, 'ZIP_UNSAFE_MEMBER')
            if entry.is_dir():
                require(entry.file_size == 0 and archive.read(name) == b'', 'ZIP_DIRECTORY_NONEMPTY')
        require(archive.testzip() is None, 'ZIP_CRC')
        require(archive.read('closeout-binding.json') == binding_bytes, 'BINDING_ORIGINAL_BYTES')
        manifest = parse(archive.read('collection-manifest.json'))
        report = parse(archive.read('protection-after-stop.json'))
        require(manifest['kind'] == 'WB08_R17_NOCASE_COLLECTION' and manifest['run'] == RUN and manifest['runtimeRoot'] == binding['runDir'] and manifest['excluded'] == [] and manifest['sourceFilesNotMoved'] is True and manifest['hostOriginals'] == binding['hostOriginals'], 'MANIFEST_SCOPE')
        for key in ['businessReplayed', 'caseCreated', 'oldCasesCopied', 'fullR4PassClaimed']:
            require(manifest[key] is False, 'MANIFEST_NOCASE_FLAGS')
        sources, directories = indexed(manifest['sources'], 'archivePath'), indexed(manifest['directories'], 'archivePath')
        require(set(names) == set(sources) | set(directories) | META | {'host-originals/'} and result['files'] == len(sources) and result['directories'] == len(directories), 'ZIP_EXACT_MEMBERS')
        for name, row in sources.items():
            require(name.startswith('runtime/') and row['role'] == 'runtime' and row['source'] == ntpath.join(binding['runDir'], *name[len('runtime/'):].split('/')) and row['stable'] is True, 'ONLY_NEW_RUNTIME_COPIED')
            no_business(name[len('runtime/'):])
            data = archive.read(name)
            actual = {'bytes': len(data), 'sha256': digest(data)}
            require(all(row[key] == actual for key in ['before', 'copied', 'after']) and zlib.crc32(data) & 0xffffffff == archive.getinfo(name).CRC, 'MEMBER_BYTES_CRC')
        for name, row in directories.items():
            require(name.startswith('runtime/') and name.endswith('/') and row['role'] == 'runtime' and row['source'] == ntpath.join(binding['runDir'], *name[len('runtime/'):].strip('/').split('/')).rstrip('\\') and archive.getinfo(name).is_dir(), 'RUNTIME_DIRECTORIES_ONLY')
        for pin in binding['runtimePins']:
            data = archive.read('runtime/' + pin['name'])
            require(len(data) == pin['bytes'] and digest(data) == pin['sha256'], 'RAW_RUNTIME_PIN')
        for original in binding['hostOriginals']:
            data = archive.read(original['name'])
            require(original['provenance'] == 'HOST_ONLY_ORIGINAL_NOT_GUEST_ORIGIN' and len(data) == original['bytes'] and digest(data) == original['sha256'], 'HOST_ORIGINAL_PROVENANCE')
        protection(report, binding)
    return {'status': 'PASS', 'kind': 'R17_NOCASE_ZIP_INDEPENDENT_VERIFICATION', 'run': RUN, 'members': len(names), 'files': len(sources), 'directories': len(directories), 'metadataFiles': 5, 'metadataDirectories': 1, 'bytes': len(zip_bytes), 'sha256': digest(zip_bytes), 'crc': 'PASS', 'exactMembers': 'PASS', 'oldProtection': 'PASS', 'caseCreated': False, 'businessReplayed': False, 'fullR4PassClaimed': False}


if __name__ == '__main__':
    require(len(sys.argv) == 5, 'USAGE_ZIP_RESULT_BINDING_NEW_OUTPUT')
    verification = verify(*sys.argv[1:4])
    with open(sys.argv[4], 'x', encoding='utf-8', newline='\n') as output:
        json.dump(verification, output, ensure_ascii=False, indent=2)
        output.write('\n')
    print(json.dumps(verification, ensure_ascii=False))

"""Independent, metadata-only verifier for the R15 closed-case evidence ZIP."""
import argparse
import hashlib
import json
import ntpath
import re
import stat
import sys
import unicodedata
import uuid
import zipfile
from pathlib import Path, PurePosixPath

RUN = 'full15-20261116-01'
ROUND = 15
OUTPUT_NAME = 'WB08虚拟机输出-R4-20261113-第15次'
SNAPSHOT_PREFIX = 'new-case-after-normal-close/'
SENSITIVE = 'recovered-mapping.json'
SHA = re.compile(r'^[0-9a-f]{64}$')
FIELD = re.compile(r'^[A-Za-z_][A-Za-z0-9_]{0,63}$')

class VerificationError(Exception):
    pass

def require(condition, code):
    if not condition:
        raise VerificationError(code)

def digest(raw):
    return hashlib.sha256(raw).hexdigest()

def sha_file(path):
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()

def norm_win(value):
    require(isinstance(value, str) and ntpath.isabs(value), 'ABSOLUTE_WINDOWS_PATH_REQUIRED')
    require(not value.startswith(('\\\\', '//')), 'UNC_PATH_REJECTED')
    return ntpath.normpath(value).casefold()

def member_path(value):
    require(isinstance(value, str) and value and '\\' not in value and '\x00' not in value, 'UNSAFE_ZIP_PATH')
    require(not ntpath.isabs(value) and not value.startswith('/'), 'UNSAFE_ZIP_PATH')
    parts = value.split('/')
    require(all(part and part not in ('.', '..') and ':' not in part and not part.endswith((' ', '.')) for part in parts), 'UNSAFE_ZIP_PATH')
    require(not value.endswith('/'), 'DIRECTORY_ZIP_MEMBER_REJECTED')
    require(PurePosixPath(value).name.casefold() != SENSITIVE, 'RECOVERED_MAPPING_IN_ARCHIVE_FORBIDDEN')
    return unicodedata.normalize('NFC', value).casefold()

def metadata_path(value):
    require(isinstance(value, str), 'INVALID_EXCLUSION_PATH')
    normalized = value.replace('\\', '/')
    parts = normalized.split('/')
    require(parts and all(p and p not in ('.', '..') and ':' not in p for p in parts), 'INVALID_EXCLUSION_PATH')
    require(not ntpath.isabs(normalized), 'INVALID_EXCLUSION_PATH')
    require(parts[-1].casefold() == SENSITIVE, 'NON_MAPPING_SENSITIVE_EXCLUSION')
    return normalized

def read_json_bytes(raw, label):
    try:
        value = json.loads(raw.decode('utf-8-sig'))
    except (ValueError, UnicodeError):
        raise VerificationError('INVALID_JSON:' + label) from None
    require(isinstance(value, dict), 'JSON_OBJECT_REQUIRED:' + label)
    return value

def unique_rows(rows, key, code):
    require(isinstance(rows, list), code)
    result = {}
    for row in rows:
        require(isinstance(row, dict), code)
        normalized = key(row)
        require(normalized not in result, code)
        result[normalized] = row
    return result

def frozen_union(preflight, annex, binding):
    base = unique_rows(preflight.get('frozenDirectories'), lambda r: norm_win(r.get('path')), 'PREFLIGHT_DIRECTORY_DUPLICATE')
    extra = unique_rows(annex.get('frozenDirectories'), lambda r: norm_win(r.get('path')), 'ANNEX_DIRECTORY_DUPLICATE')
    require(annex.get('run') == RUN and annex.get('productStarted') is False and annex.get('businessCalls') == 0, 'READONLY_CURRENT_ANNEX_REQUIRED')
    require(not set(base).intersection(extra), 'FROZEN_UNION_DUPLICATE')
    require(preflight.get('frozenDirectoryCount') == len(base) == binding.get('expectedPreflightFrozenDirectoryCount'), 'BASE_PREFLIGHT_COUNT_DIFFERS')
    require(len(extra) == binding.get('expectedAnnexFrozenDirectoryCount'), 'ANNEX_COUNT_DIFFERS')
    union = {**base, **extra}
    require(len(union) == binding.get('expectedFrozenDirectoryCount') and len(union) > 0, 'DYNAMIC_FROZEN_COUNT_DIFFERS')
    return union

def verify_preserved_old_evidence(binding, protection):
    expected = unique_rows(binding.get('protectedEvidenceFiles'), lambda r: norm_win(r.get('path')), 'PROTECTED_EVIDENCE_BINDING_INVALID')
    actual = unique_rows(protection.get('protectedEvidenceFiles'), lambda r: norm_win(r.get('path')), 'PROTECTED_EVIDENCE_PROOF_INVALID')
    require(set(expected) == set(actual), 'PROTECTED_EVIDENCE_COVERAGE_DIFFERS')
    for key, item in expected.items():
        row = actual[key]
        require(row.get('match') is True and row.get('sha256') == item.get('expectedSha256'), 'PROTECTED_EVIDENCE_SHA_CHANGED')
        if item.get('bytes') is not None:
            require(row.get('bytes') == item['bytes'], 'PROTECTED_EVIDENCE_SIZE_CHANGED')
    sets = unique_rows(binding.get('preservedCaseFileSets'), lambda r: norm_win(r.get('source')), 'PRESERVED_CASE_BINDING_INVALID')
    proofs = unique_rows(protection.get('preservedCases'), lambda r: norm_win(r.get('source')), 'PRESERVED_CASE_PROOF_INVALID')
    require(set(sets) == set(proofs), 'PRESERVED_CASE_COVERAGE_DIFFERS')
    count = 0
    for key, item in sets.items():
        files = unique_rows(item.get('files'), lambda r: member_path(r.get('relativePath')), 'PRESERVED_CASE_DUPLICATE')
        proof = proofs[key]
        rows = unique_rows(proof.get('files'), lambda r: member_path(r.get('relativePath')), 'PRESERVED_CASE_PROOF_DUPLICATE')
        require(proof.get('pass') is True and proof.get('expectedFiles') == proof.get('actualFiles') == len(files) and set(rows) == set(files), 'PRESERVED_CASE_FILE_SET_CHANGED')
        for name, source in files.items():
            row = rows[name]
            require(row.get('match') is True and row.get('bytes') == source.get('bytes') and row.get('sha256') == source.get('sha256'), 'PRESERVED_CASE_BYTES_CHANGED')
        count += len(files)
    return len(expected), count

def verify(root, manifest_name='guest-evidence-manifest.json', binding_path=None):
    root = Path(root).resolve()
    require(root.is_dir(), 'EVIDENCE_ROOT_MISSING')
    manifest_file = root / manifest_name
    require(manifest_file.is_file() and not manifest_file.is_symlink(), 'MANIFEST_MISSING_OR_SYMLINK')
    manifest = read_json_bytes(manifest_file.read_bytes(), 'manifest')
    require(manifest.get('run') == RUN and manifest.get('round') == ROUND, 'MANIFEST_ROUND_BINDING')
    archive_name = ntpath.basename(str(manifest.get('path', '')))
    require(archive_name and '/' not in archive_name and '\\' not in archive_name and archive_name.lower().endswith('.zip'), 'ARCHIVE_NAME_REQUIRED')
    archive = root / archive_name
    require(archive.is_file() and not archive.is_symlink(), 'ARCHIVE_MISSING_OR_SYMLINK')
    require(type(manifest.get('bytes')) is int and archive.stat().st_size == manifest['bytes'], 'ARCHIVE_BYTES_DIFFER')
    require(SHA.fullmatch(str(manifest.get('sha256', ''))) and sha_file(archive) == manifest['sha256'], 'ARCHIVE_SHA256_DIFFERS')
    require(manifest.get('snapshotSourceNotMoved') is True and manifest.get('businessRetried') is False, 'MANIFEST_PRESERVATION_REQUIRED')
    listed = unique_rows(manifest.get('files'), lambda r: member_path(r.get('path')), 'MANIFEST_DUPLICATE_OR_INVALID_PATH')
    with zipfile.ZipFile(archive) as z:
        infos = z.infolist()
        seen = {}
        for info in infos:
            key = member_path(info.filename)
            require(key not in seen, 'ZIP_DUPLICATE_OR_CASE_COLLISION')
            require(not stat.S_ISLNK(info.external_attr >> 16), 'ZIP_SYMLINK_FORBIDDEN')
            require(not (info.flag_bits & 1), 'ENCRYPTED_ZIP_MEMBER_REJECTED')
            require(info.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED), 'ZIP_COMPRESSION_UNSUPPORTED')
            seen[key] = info
        require(set(seen) == set(listed), 'ZIP_MANIFEST_MEMBER_SET_DIFFERS')
        require(all(seen[key].filename == listed[key]['path'] for key in seen), 'ZIP_MANIFEST_PATH_CASE_DIFFERS')
        try:
            require(z.testzip() is None, 'ZIP_CRC_FAILED')
        except (zipfile.BadZipFile, RuntimeError, EOFError):
            raise VerificationError('ZIP_CRC_FAILED') from None
        for key, row in listed.items():
            require(type(row.get('bytes')) is int and row['bytes'] >= 0 and SHA.fullmatch(str(row.get('sha256', ''))), 'MEMBER_MANIFEST_METADATA_INVALID')
            h = hashlib.sha256()
            count = 0
            with z.open(seen[key]) as stream:
                for block in iter(lambda: stream.read(1024 * 1024), b''):
                    count += len(block)
                    h.update(block)
            require(count == row['bytes'] and h.hexdigest() == row['sha256'], 'MEMBER_BYTES_OR_SHA256_DIFFER:' + row['path'])

        def metadata(name, explicit=None):
            require(name.casefold() in seen, 'REQUIRED_METADATA_MISSING:' + name)
            raw = z.read(seen[name.casefold()])
            local = Path(explicit) if explicit else root / name
            if local.is_file():
                require(not local.is_symlink() and local.read_bytes() == raw, 'HOST_ARCHIVE_METADATA_DIFFERS:' + name)
            elif explicit:
                raise VerificationError('EXPLICIT_BINDING_MISSING')
            return read_json_bytes(raw, name), raw

        binding, binding_raw = metadata('closeout-binding.json', binding_path)
        require(manifest.get('bindingSha256') == digest(binding_raw), 'MANIFEST_BINDING_SHA256_DIFFERS')
        preflight, preflight_raw = metadata('preflight-binding.json')
        annex, annex_raw = metadata('frozen-directories-annex.json')
        step, step_raw = metadata('step01-materials.json')
        protection, _ = metadata('protection-and-snapshot.json')
        close, _ = metadata('normal-close.json')
        require(binding.get('run') == RUN and binding.get('round') == ROUND, 'CLOSEOUT_BINDING_ROUND')
        require(binding.get('preflightSha256') == digest(preflight_raw) and binding.get('step01Sha256') == digest(step_raw), 'PINNED_CURRENT_INPUT_SHA256_DIFFERS')
        require(binding.get('annexSha256') == digest(annex_raw) == manifest.get('annexSha256'), 'PINNED_ANNEX_SHA256_DIFFERS')
        require(preflight.get('run') == RUN and preflight.get('round') == ROUND and preflight.get('status') == 'PREFLIGHT_PASS_NO_PRODUCT_START', 'PREFLIGHT_ROUND_BINDING')
        require(preflight.get('outputWasAbsent') is True, 'NEW_OUTPUT_PREFLIGHT_REQUIRED')
        require(step.get('status') == 'PASS' and step.get('receiptCount') == 1 and len(step.get('materials', [])) == 6 and len({r.get('materialId') for r in step['materials']}) == 6 and not step.get('errors'), 'STEP01_PASS_REQUIRED')
        workspace, product = step.get('workspace', {}), step.get('product', {})
        workspace_id = workspace.get('workspaceId')
        try:
            require(str(uuid.UUID(str(workspace_id))) == workspace_id, 'WORKSPACE_UUID_INVALID')
        except (ValueError, AttributeError):
            raise VerificationError('WORKSPACE_UUID_INVALID') from None
        output = preflight.get('output', '')
        require(ntpath.basename(output) == OUTPUT_NAME and ntpath.basename(ntpath.dirname(output)).casefold() == 'desktop', 'ROUND15_OUTPUT_BINDING')
        user_home = ntpath.dirname(ntpath.dirname(output))
        expected_case = ntpath.join(user_home, 'AppData', 'Local', 'CaseRedactor', 'workspaces', workspace_id)
        require(norm_win(workspace.get('caseRoot')) == norm_win(expected_case), 'CURRENT_CASE_ROOT_BINDING')
        require(norm_win(workspace.get('publishRoot')) == norm_win(ntpath.join(output, '正例', '02_Agent脱敏材料')), 'CURRENT_PUBLISH_ROOT_BINDING')
        run_dir = binding.get('runDir')
        require(norm_win(run_dir) == norm_win('C:\\Users\\Public\\Documents\\WB08-Acceptance\\results\\' + RUN), 'RUN_DIRECTORY_BINDING')
        require(norm_win(binding.get('install')) == norm_win(preflight.get('install')), 'INSTALL_BINDING')
        require(type(product.get('mainPid')) is int and product['mainPid'] > 0, 'BOUND_MAIN_PID_REQUIRED')
        require(norm_win(product.get('exe')) == norm_win(ntpath.join(binding['install'], 'runtime', 'electron', 'electron.exe')), 'BOUND_PRODUCT_EXE_DIFFERS')
        require(protection.get('run') == RUN and protection.get('round') == ROUND and protection.get('pass') is True and protection.get('remaining') == [], 'PROTECTION_PASS_REQUIRED')
        close_proof = protection.get('closeProof', {})
        require(close_proof.get('status') == 'CLOSED' and close_proof.get('forceUsed') is False and close_proof.get('allCandidateProcessesAbsent') is True, 'NATURAL_CLOSED_PROOF_REQUIRED')
        require(close.get('forceUsed') is False and close.get('normalCloseRequested') is True, 'NORMAL_CLOSE_REQUEST_REQUIRED')
        require(close_proof.get('normalCloseRequested') is True and close_proof.get('before') == close.get('before'), 'CLOSE_PROOF_RECEIPT_DIFFERS')
        require(close.get('before', {}).get('pid') == product['mainPid'] and close_proof.get('before', {}).get('pid') == product['mainPid'], 'CLOSE_PID_NOT_CURRENT_ROUND')
        require(norm_win(close.get('before', {}).get('path')) == norm_win(product['exe']), 'CLOSE_PROCESS_PATH_DIFFERS')
        require(close.get('before', {}).get('startedUtc') == product.get('startedUtc'), 'CLOSE_PROCESS_START_DIFFERS')
        require(close.get('status') in ('CLOSED', 'UNKNOWN'), 'NORMAL_CLOSE_STATUS_INVALID')
        frozen = frozen_union(preflight, annex, binding)
        actual = unique_rows(protection.get('directories'), lambda r: norm_win(r.get('path')), 'PROTECTION_DIRECTORY_DUPLICATE')
        require(set(actual) == set(frozen), 'FROZEN_DIRECTORY_COVERAGE_DIFFERS')
        for key, prior in frozen.items():
            current = actual[key]
            require(current.get('idMatch') is True and current.get('sddlMatch') is True and current.get('id') == prior.get('id') and current.get('sddl') == prior.get('sddl'), 'OLD_DIRECTORY_ID_OR_SDDL_CHANGED')
        pins = unique_rows(binding.get('oldPinnedFiles'), lambda r: norm_win(r.get('path')), 'OLD_PIN_BINDING_INVALID')
        old = unique_rows(protection.get('oldPinnedFiles'), lambda r: norm_win(r.get('path')), 'OLD_PIN_PROOF_INVALID')
        require(len(pins) == 4 and set(old) == set(pins), 'FOUR_OLD_PINS_REQUIRED')
        for key, expected in pins.items():
            row = old[key]
            require(SHA.fullmatch(str(expected.get('expectedSha256', ''))) and row.get('match') is True and row.get('sha256') == row.get('expectedSha256') == expected['expectedSha256'], 'OLD_PIN_SHA256_CHANGED')
        protected_evidence_count, preserved_case_files = verify_preserved_old_evidence(binding, protection)
        snap = protection.get('newCaseSnapshot', {})
        require(norm_win(snap.get('source')) == norm_win(workspace['caseRoot']) and norm_win(snap.get('destination')) == norm_win(ntpath.join(run_dir, 'new-case-after-normal-close')), 'SNAPSHOT_CURRENT_CASE_BINDING')
        require(snap.get('sourceFilesNotRemoved') is True, 'SNAPSHOT_SOURCE_PRESERVATION_REQUIRED')
        snapshot = unique_rows(snap.get('files'), lambda r: member_path(r.get('relativePath')), 'SNAPSHOT_DUPLICATE_OR_UNSAFE')
        snapshot_members = {key[len(SNAPSHOT_PREFIX):]: info for key, info in seen.items() if key.startswith(SNAPSHOT_PREFIX)}
        require(set(snapshot) == set(snapshot_members), 'SNAPSHOT_ARCHIVE_MEMBER_SET_DIFFERS')
        for key, row in snapshot.items():
            entry = listed[member_path(SNAPSHOT_PREFIX + row['relativePath'])]
            require(row.get('sourceStable') is True and row.get('bytes') == entry['bytes'] and row.get('sha256') == entry['sha256'], 'SNAPSHOT_BYTES_OR_SHA256_DIFFER')
        exclusions = unique_rows(snap.get('excludedSensitive', []), lambda r: metadata_path(r.get('relativePath')).casefold(), 'SNAPSHOT_EXCLUSION_INVALID')
        global_exclusions = unique_rows(manifest.get('excludedSensitive', []), lambda r: metadata_path(r.get('relativePath')).casefold(), 'MANIFEST_EXCLUSION_INVALID')
        for key, row in global_exclusions.items():
            require(type(row.get('bytes')) is int and row['bytes'] >= 0 and SHA.fullmatch(str(row.get('sha256', ''))), 'EXCLUSION_METADATA_INVALID')
            require(type(row.get('recordCount')) is int and row['recordCount'] >= 0 and type(row.get('valueCount')) is int and row['valueCount'] >= 0, 'EXCLUSION_COUNTS_REQUIRED')
            require(isinstance(row.get('fields'), list) and all(isinstance(f, str) and FIELD.fullmatch(f) for f in row['fields']), 'EXCLUSION_FIELD_NAMES_ONLY')
            require(row.get('reason') == 'RECOVERED_MAPPING_METADATA_ONLY', 'EXCLUSION_METADATA_DIFFERS')
            if key.startswith(SNAPSHOT_PREFIX):
                require(key[len(SNAPSHOT_PREFIX):] in exclusions, 'EXCLUSION_COVERAGE_DIFFERS')
        for key, row in exclusions.items():
            candidates = (key, (SNAPSHOT_PREFIX + key).casefold())
            matches = [global_exclusions[k] for k in candidates if k in global_exclusions]
            require(len(matches) == 1, 'EXCLUSION_COVERAGE_DIFFERS')
            global_row = matches[0]
            require(type(row.get('bytes')) is int and row['bytes'] >= 0 and SHA.fullmatch(str(row.get('sha256', ''))), 'EXCLUSION_METADATA_INVALID')
            require(type(row.get('recordCount')) is int and row['recordCount'] >= 0 and type(row.get('valueCount')) is int and row['valueCount'] >= 0, 'EXCLUSION_COUNTS_REQUIRED')
            require(isinstance(row.get('fields'), list) and all(isinstance(f, str) and FIELD.fullmatch(f) for f in row['fields']), 'EXCLUSION_FIELD_NAMES_ONLY')
            require(global_row.get('bytes') == row['bytes'] and global_row.get('sha256') == row['sha256'] and global_row.get('reason') == 'RECOVERED_MAPPING_METADATA_ONLY', 'EXCLUSION_METADATA_DIFFERS')
        return dict(status='PASS', run=RUN, round=ROUND, archiveBytes=archive.stat().st_size, archiveSha256=manifest['sha256'], members=len(infos), crc='PASS', allMemberSha256='PASS', dynamicFrozenDirectories=len(frozen), basePreflightDirectories=preflight['frozenDirectoryCount'], annexDirectories=len(annex['frozenDirectories']), oldPinnedFiles=4, protectedEvidenceFiles=protected_evidence_count, preservedOldCaseFiles=preserved_case_files, snapshotFiles=len(snapshot), excludedRecoveredMappingFiles=len(global_exclusions), recoveredMappingPlaintextInArchive=False, naturalCloseVerified=True, sourceFilesNotRemoved=True, businessRetried=False)

def main():
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
        sys.stderr.reconfigure(encoding='utf-8')
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parent.parent)
    parser.add_argument('--manifest', default='guest-evidence-manifest.json')
    parser.add_argument('--binding', type=Path)
    parser.add_argument('--output', type=Path)
    parser.add_argument('--no-write', action='store_true')
    args = parser.parse_args()
    try:
        result = verify(args.root, args.manifest, args.binding)
        if not args.no_write:
            output = args.output or args.root / 'archive-verification.json'
            with output.open('x', encoding='utf-8') as stream:
                json.dump(result, stream, ensure_ascii=False, indent=2)
        print(json.dumps(result, ensure_ascii=False))
        return 0
    except (VerificationError, zipfile.BadZipFile, OSError) as error:
        print(json.dumps({'status': 'FAIL', 'error': str(error)}, ensure_ascii=False))
        return 1

if __name__ == '__main__':
    raise SystemExit(main())

"""Verify the immutable R15 runtime-only, before-case closeout ZIP; never extract files."""
import argparse
import base64
import hashlib
import json
import ntpath
import re
import stat
import sys
import unicodedata
import zipfile
from pathlib import Path

RUN='full15-20261116-01'
REPORT='before-case-report.json'
ARCHIVE='r4-attempt15-before-case-evidence-20261116.zip'
SHA=re.compile(r'^[0-9a-f]{64}$')
UUID=re.compile(r'^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$',re.I)
EXTENSIONS={'.json','.jsonl','.ps1','.mjs','.txt','.log','.png','.stderr','.stdout'}
BUSINESS={'create-intent.json','parent-intent.json','positive-case.json','import-intent.json','step01-materials.json','step02-activation-intent.json','step03-recognition.intent.json'}
CASE_PARTS={'workspaces','new-case-after-normal-close','case-snapshot','02_agent脱敏材料','00_任务配置','01_原始材料','04_审计与恢复','runtime\\electron'}
class VerificationError(Exception):pass

def require(ok,code):
    if not ok:raise VerificationError(code)
def sha(raw):return hashlib.sha256(raw).hexdigest()
def file_sha(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda:f.read(1024*1024),b''):h.update(block)
    return h.hexdigest()
def windows_key(path):
    require(isinstance(path,str) and ntpath.isabs(path) and not path.startswith(('\\\\','//')),'ABSOLUTE_WINDOWS_METADATA_PATH_REQUIRED')
    return ntpath.normpath(path).casefold()
def path_key(name):
    require(isinstance(name,str) and name and '\\' not in name and '\x00' not in name and not ntpath.isabs(name),'UNSAFE_ARCHIVE_PATH')
    parts=name.split('/')
    require(all(p and p not in ('.','..') and ':' not in p and not p.endswith((' ','.')) for p in parts),'UNSAFE_ARCHIVE_PATH')
    require(parts[-1].casefold()!='recovered-mapping.json','RECOVERED_MAPPING_PLAINTEXT_FORBIDDEN')
    require(name==REPORT or (parts[0]=='runtime' and len(parts)>1),'RUNTIME_ONLY_MEMBER_REQUIRED')
    if name!=REPORT:
        require(parts[-1].casefold() not in BUSINESS,'BUSINESS_EVIDENCE_FORBIDDEN')
        require(not any(p.casefold() in CASE_PARTS or UUID.fullmatch(p) for p in parts[1:-1]),'CASE_CONTENT_PATH_FORBIDDEN')
        require(ntpath.splitext(parts[-1])[1].casefold() in EXTENSIONS,'RUNTIME_EXTENSION_FORBIDDEN')
    return unicodedata.normalize('NFC',name).casefold()
def json_object(raw,label):
    try:value=json.loads(raw.decode('utf-8-sig'))
    except (ValueError,UnicodeError):raise VerificationError('INVALID_JSON:'+label) from None
    require(isinstance(value,dict),'JSON_OBJECT_REQUIRED:'+label)
    return value
def unique(rows,key,code):
    require(isinstance(rows,list),code)
    result={}
    for row in rows:
        require(isinstance(row,dict),code)
        k=key(row);require(k not in result,code);result[k]=row
    return result
def valid_file_metadata(row):
    require(type(row.get('bytes')) is int and row['bytes']>=0 and SHA.fullmatch(str(row.get('sha256',''))),'FILE_METADATA_INVALID')

def preserved_case_files(case):
    # Case-proof row contract is metadata only; no path from here is ever opened.
    rows=case.get('files')
    require(isinstance(rows,list),'PRESERVED_CASE_FILE_METADATA_REQUIRED')
    def case_path(row):
        value=row.get('relativePath',row.get('path'))
        require(isinstance(value,str) and value and not ntpath.isabs(value) and '\x00' not in value,'PRESERVED_CASE_RELATIVE_PATH_REQUIRED')
        value=value.replace('\\','/')
        require(all(p and p not in ('.','..') and ':' not in p for p in value.split('/')),'PRESERVED_CASE_RELATIVE_PATH_REQUIRED')
        return unicodedata.normalize('NFC',value).casefold()
    indexed=unique(rows,case_path,'PRESERVED_CASE_DUPLICATE_METADATA')
    for row in indexed.values():valid_file_metadata(row);require(row.get('match') is True,'OLD_CASE_FILE_METADATA_CHANGED')
    require(type(case.get('expectedFiles')) is int and type(case.get('actualFiles')) is int and case['expectedFiles']==case['actualFiles']==len(indexed),'OLD_CASE_METADATA_COUNT_DIFFERS')
    return indexed

def verify_context(report):
    before,after=report.get('contextBefore'),report.get('contextAfter')
    require(isinstance(before,dict) and before==after and report.get('contextUnchanged') is True,'ORDINARY_CONTEXT_CHANGED')
    require(before.get('machine')=='DESKTOP-NTBK127' and before.get('identity')=='DESKTOP-NTBK127\\小李' and before.get('elevated') is False and before.get('session')==1,'ORDINARY_USER_SESSION_REQUIRED')
    require(isinstance(before.get('psVersion'),str) and before['psVersion'].startswith('5.1.') and before.get('apartment')=='STA','PS51_STA_REQUIRED')
    require(windows_key(before.get('executablePath'))==windows_key('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'),'ORIGINAL_POWERSHELL_EXE_REQUIRED')
    command=before.get('commandLine','')
    matched=re.fullmatch(r'"?C:\\Windows\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe"? -NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand ([A-Za-z0-9+/=]+)',command,re.I)
    require(matched is not None and not re.search(r'-(?:ExecutionPolicy|EP)\b|\bBypass\b',command,re.I),'ORIGINAL_FLAGS_WITHOUT_BYPASS_REQUIRED')
    try:decoded=base64.b64decode(matched[1],validate=True).decode('utf-16le')
    except (ValueError,UnicodeError):raise VerificationError('ENCODED_COMMAND_INVALID') from None
    require(not re.search(r'Set-ExecutionPolicy|-(?:ExecutionPolicy|EP)\b|\bBypass\b',decoded,re.I),'ENCODED_POLICY_OVERRIDE_FORBIDDEN')
    policy=unique(before.get('policyList'),lambda r:r.get('scope'),'POLICY_SCOPE_DUPLICATE')
    require(set(policy)=={'MachinePolicy','UserPolicy','Process','CurrentUser','LocalMachine'} and all(r.get('policy')=='Undefined' for r in policy.values()),'FIVE_UNDEFINED_POLICY_SCOPES_REQUIRED')
    require(before.get('effectivePolicy')=='Restricted' and 'processPolicy' in before and before['processPolicy'] is None,'UNCHANGED_RESTRICTED_POLICY_REQUIRED')
    require(report.get('networkAfter')==report.get('network'),'NETWORK_CHANGED_DURING_CAPTURE')
    ids_before,ids_after=report.get('workspaceIdsBefore'),report.get('workspaceIdsAfter')
    require(isinstance(ids_before,list) and isinstance(ids_after,list) and len(ids_before)==len(ids_after)==13 and all(isinstance(v,str) and UUID.fullmatch(v) for v in ids_before+ids_after),'THIRTEEN_OLD_WORKSPACE_UUIDS_REQUIRED')
    require(len(set(ids_before))==len(set(ids_after))==13 and set(ids_before)==set(ids_after),'WORKSPACE_UUID_SET_CHANGED')
    return set(ids_before)

def verify(root,manifest_name=ARCHIVE+'.manifest.json'):
    root=Path(root).resolve()
    require(Path(manifest_name).name==manifest_name,'MANIFEST_LEAF_REQUIRED')
    manifest_path=root/manifest_name
    require(manifest_path.is_file() and not manifest_path.is_symlink(),'MANIFEST_MISSING_OR_SYMLINK')
    manifest=json_object(manifest_path.read_bytes(),'manifest')
    require(manifest.get('run')==RUN and manifest.get('round')==15,'MANIFEST_R15_BINDING')
    require(manifest.get('caseNotCreated') is True and 'workspaceId' in manifest and manifest['workspaceId'] is None,'MANIFEST_ZERO_CASE_REQUIRED')
    require(manifest.get('sourceFilesNotMoved') is True and manifest.get('oldCasesNotCopied') is True and manifest.get('round16Started') is False,'MANIFEST_PRESERVATION_REQUIRED')
    archive_name=ntpath.basename(str(manifest.get('path','')))
    require(archive_name==ARCHIVE,'R15_BEFORE_CASE_ARCHIVE_NAME_REQUIRED')
    archive=root/archive_name
    require(archive.is_file() and not archive.is_symlink(),'ARCHIVE_MISSING_OR_SYMLINK')
    require(type(manifest.get('bytes')) is int and archive.stat().st_size==manifest['bytes'],'ARCHIVE_BYTES_DIFFER')
    require(SHA.fullmatch(str(manifest.get('sha256',''))) and file_sha(archive)==manifest['sha256'],'ARCHIVE_SHA256_DIFFERS')
    rows=unique(manifest.get('files'),lambda r:path_key(r.get('path')),'MANIFEST_DUPLICATE_OR_INVALID_MEMBER')
    require(len(rows)<=1025 and REPORT in rows,'RUNTIME_FILE_COUNT_OR_REPORT_INVALID')
    with zipfile.ZipFile(archive) as z:
        entries={}
        for info in z.infolist():
            k=path_key(info.filename)
            require(k not in entries,'ZIP_DUPLICATE_OR_CASE_COLLISION')
            require(not stat.S_ISLNK(info.external_attr>>16),'ZIP_SYMLINK_FORBIDDEN')
            require(not info.flag_bits&1 and info.compress_type in (zipfile.ZIP_STORED,zipfile.ZIP_DEFLATED),'ZIP_FEATURE_FORBIDDEN')
            entries[k]=info
        require(set(entries)==set(rows),'ZIP_MANIFEST_MEMBER_SET_DIFFERS')
        require(all(entries[k].filename==rows[k]['path'] for k in rows),'ZIP_MANIFEST_MEMBER_CASE_DIFFERS')
        try:require(z.testzip() is None,'ZIP_CRC_FAILED')
        except (zipfile.BadZipFile,RuntimeError,EOFError):raise VerificationError('ZIP_CRC_FAILED') from None
        for k,row in rows.items():
            valid_file_metadata(row);require(row.get('sourceStable') is True,'SOURCE_STABILITY_REQUIRED')
            h=hashlib.sha256();size=0
            with z.open(entries[k]) as f:
                for block in iter(lambda:f.read(1024*1024),b''):size+=len(block);h.update(block)
            require(size==row['bytes'] and h.hexdigest()==row['sha256'],'MEMBER_BYTES_OR_SHA256_DIFFER')
        report_raw=z.read(entries[REPORT])
        report=json_object(report_raw,REPORT)
        local=root/REPORT
        if local.is_file():require(not local.is_symlink() and local.read_bytes()==report_raw,'HOST_ARCHIVE_REPORT_DIFFERS')
        require(report.get('run')==RUN and report.get('round')==15 and report.get('status')=='R15_CLOSED_BEFORE_CASE_CAPTURED','REPORT_R15_STATUS_BINDING')
        require(report.get('caseNotCreated') is True and 'workspaceId' in report and report['workspaceId'] is None,'REPORT_ZERO_CASE_REQUIRED')
        for flag in ('step01Fabricated','caseContentCopied','round16Started'):require(report.get(flag) is False,'ZERO_CASE_FLAG_REQUIRED:'+flag)
        for flag in ('sourceFilesNotMoved','oldCasesNotCopied','workspaceUUIDSetUnchanged'):require(report.get(flag) is True,'ZERO_CASE_PRESERVATION_REQUIRED:'+flag)
        for counter in ('createCalls','imports','parsing','sensitiveScan','outputFiles','publishDirectories'):require(type(report.get(counter)) is int and report[counter]==0,'ZERO_CASE_COUNTER_REQUIRED:'+counter)
        require(report.get('businessEvidence')==[] and report.get('remaining')==[],'ZERO_CASE_BUSINESS_OR_PROCESS_EVIDENCE')
        require(report.get('fullR4Acceptance')=='NOT_PASSED','FULL_R4_NOT_PASSED_REQUIRED')
        old_workspace_ids=verify_context(report)
        network=report.get('network')
        require(isinstance(network,list) and network and all(n.get('Status',n.get('status'))=='Disconnected' for n in network),'DISCONNECTED_NETWORK_REQUIRED')
        close=report.get('closeProof',{})
        require(close.get('forceUsed') is False and close.get('normalCloseRequested') is True and close.get('status') in ('CLOSED','UNKNOWN'),'NORMAL_NO_FORCE_CLOSE_REQUIRED')
        before=close.get('before',{})
        require(close.get('run')==RUN and close.get('round')==15 and close.get('utc')=='2026-11-16T07:42:26.5021693Z' and before.get('session')==1,'ACTUAL_R15_CLOSE_RECEIPT_REQUIRED')
        require(close.get('caseNotCreated') is True and 'workspaceId' in close and close['workspaceId'] is None and close.get('remaining')==[] and close.get('round16Started') is False,'CLOSE_ZERO_CASE_REQUIRED')
        for counter in ('createCalls','imports','parsing','sensitiveScan'):require(type(close.get(counter)) is int and close[counter]==0,'CLOSE_ZERO_COUNTER_REQUIRED')
        require(before.get('pid')==5804 and before.get('startedUtc')=='2026-11-16T07:34:10.1627833Z' and windows_key(before.get('path'))==windows_key('C:\\PaddleCandidate-05\\CaseRedactor-Paddle\\runtime\\electron\\electron.exe'),'EXACT_R15_MAIN_CLOSE_BINDING')
        require('runtime/preflight-binding.json' in entries and 'runtime/before-case-normal-close.json' in entries,'PINNED_RUNTIME_CONTROL_METADATA_REQUIRED')
        preflight_raw=z.read(entries['runtime/preflight-binding.json'])
        require(report.get('preflightSha256')==sha(preflight_raw),'RUNTIME_PREFLIGHT_SHA256_DIFFERS')
        preflight=json_object(preflight_raw,'runtime preflight')
        require(preflight.get('run')==RUN and preflight.get('round')==15,'RUNTIME_PREFLIGHT_R15_BINDING')
        local_preflight=root/'preflight-binding.json'
        if local_preflight.is_file():require(not local_preflight.is_symlink() and local_preflight.read_bytes()==preflight_raw,'HOST_RUNTIME_PREFLIGHT_DIFFERS')
        require(json_object(z.read(entries['runtime/before-case-normal-close.json']),'runtime normal close')==close,'RUNTIME_CLOSE_PROOF_DIFFERS')
        directories=unique(report.get('directories'),lambda r:windows_key(r.get('path')),'FROZEN_DIRECTORY_DUPLICATE')
        require(len(directories)==81,'EIGHTY_ONE_OLD_DIRECTORIES_REQUIRED')
        for row in directories.values():require(row.get('idMatch') is True and row.get('sddlMatch') is True and re.search(r'0x[0-9a-f]{16,}',str(row.get('id','')),re.I) and isinstance(row.get('sddl'),str) and row['sddl'],'OLD_DIRECTORY_ID_OR_SDDL_FAILED')
        for old in preflight.get('frozenDirectories',[]):
            key=windows_key(old.get('path'));require(key in directories and directories[key]['id']==old.get('id') and directories[key]['sddl']==old.get('sddl'),'PREFLIGHT_FROZEN_DIRECTORY_DIFFERS')
        pins=unique(report.get('oldPinnedFiles'),lambda r:windows_key(r.get('path')),'OLD_PIN_DUPLICATE')
        protected=unique(report.get('protectedEvidenceFiles'),lambda r:windows_key(r.get('path')),'PROTECTED_EVIDENCE_DUPLICATE')
        require(len(pins)==4 and len(protected)==7,'FOUR_PINS_SEVEN_EVIDENCE_REQUIRED')
        for row in list(pins.values())+list(protected.values()):require(row.get('match') is True and SHA.fullmatch(str(row.get('expectedSha256',''))) and row.get('sha256')==row['expectedSha256'],'OLD_EVIDENCE_SHA256_CHANGED')
        for row in protected.values():require(type(row.get('bytes')) is int and row['bytes']>=0,'PROTECTED_EVIDENCE_BYTES_REQUIRED')
        cases=report.get('preservedCases')
        require(isinstance(cases,list) and len(cases)==2 and all(c.get('pass') is True for c in cases),'TWO_OLD_CASE_METADATA_PROOFS_REQUIRED')
        case_files=[preserved_case_files(c) for c in cases]
        require(sorted(map(len,case_files))==[13,31],'OLD_CASE_31_PLUS_13_METADATA_REQUIRED')
        case_sources=[windows_key(c.get('source')) for c in cases]
        require(len(set(case_sources))==2 and all(p in directories for p in case_sources) and all(ntpath.basename(c['source']) in old_workspace_ids for c in cases),'OLD_CASE_SOURCE_NOT_FROZEN')
        for field in ('preflightSha256','annexSha256'):require(SHA.fullmatch(str(report.get(field,''))),'PINNED_PREFLIGHT_AND_ANNEX_SHA_REQUIRED')
        copied=unique(report.get('copiedFiles'),lambda r:path_key(r.get('path')),'COPIED_RUNTIME_DUPLICATE')
        runtime={k:v for k,v in rows.items() if k!=REPORT}
        require(set(copied)==set(runtime),'COPIED_RUNTIME_MEMBER_SET_DIFFERS')
        require(sum(r['bytes'] for r in runtime.values())<=134217728,'RUNTIME_BYTES_LIMIT')
        for k,row in copied.items():valid_file_metadata(row);require(row.get('sourceStable') is True and row['bytes']==runtime[k]['bytes'] and row['sha256']==runtime[k]['sha256'],'COPIED_RUNTIME_METADATA_DIFFERS')
        return dict(status='PASS',run=RUN,round=15,archiveBytes=archive.stat().st_size,archiveSha256=manifest['sha256'],members=len(rows),crc='PASS',allMemberSha256='PASS',workspaceId=None,caseNotCreated=True,step01Fabricated=False,caseContentCopied=False,businessActions=0,naturalClosedNow=True,initialCloseStatus=close['status'],forceUsed=False,frozenDirectories=81,oldPinnedFiles=4,protectedEvidenceFiles=7,preservedCaseMetadataCounts=sorted(map(len,case_files)),runtimeOnly=True,round16Started=False)

def main():
    if hasattr(sys.stdout,'reconfigure'):sys.stdout.reconfigure(encoding='utf-8');sys.stderr.reconfigure(encoding='utf-8')
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--root',type=Path,default=Path(__file__).resolve().parent.parent);p.add_argument('--manifest',default=ARCHIVE+'.manifest.json');p.add_argument('--output',type=Path);p.add_argument('--no-write',action='store_true');args=p.parse_args()
    try:
        result=verify(args.root,args.manifest)
        if not args.no_write:
            with (args.output or args.root/'before-case-archive-verification.json').open('x',encoding='utf-8') as f:json.dump(result,f,ensure_ascii=False,indent=2)
        print(json.dumps(result,ensure_ascii=False));return 0
    except (VerificationError,zipfile.BadZipFile,OSError) as error:print(json.dumps({'status':'FAIL','error':str(error)},ensure_ascii=False));return 1
if __name__=='__main__':raise SystemExit(main())

"""Synthetic-only tests. Fixtures remain below this directory as local evidence."""
import copy
import hashlib
import importlib.util
import io
import json
import stat
import subprocess
import sys
import unittest
import uuid
import zipfile
from pathlib import Path
sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('r14_archive_verifier', HERE / 'verify-evidence.py')
verifier = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verifier)

RUN = verifier.RUN
CASE = '12345678-1234-1234-1234-123456789abc'
OUTPUT = 'C:\\Users\\小李\\Desktop\\' + verifier.OUTPUT_NAME
CASE_ROOT = 'C:\\Users\\小李\\AppData\\Local\\CaseRedactor\\workspaces\\' + CASE
RUN_ROOT = 'C:\\Users\\Public\\Documents\\WB08-Acceptance\\results\\' + RUN
INSTALL = 'C:\\PaddleCandidate-05\\CaseRedactor-Paddle'
START = '2026-11-16T03:21:17.3643116Z'
raw_json = lambda value: json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
sha = lambda raw: hashlib.sha256(raw).hexdigest()

class Fixture:
    def __init__(self):
        self.step = {'status':'PASS','errors':[], 'workspace':{'workspaceId':CASE,'caseRoot':CASE_ROOT,'publishRoot':OUTPUT+'\\正例\\02_Agent脱敏材料'},'product':{'mainPid':1234,'exe':INSTALL+'\\runtime\\electron\\electron.exe','startedUtc':START}}
        self.preflight = {'run':RUN,'round':14,'status':'PREFLIGHT_PASS_NO_PRODUCT_START','outputWasAbsent':True,'output':OUTPUT,'install':INSTALL,'frozenDirectoryCount':2,'frozenDirectories':[{'path':'C:\\old\\a','id':'File ID 0x001122334455667788','sddl':'O:SYD:(A;;FA;;;SY)'},{'path':'C:\\old\\b','id':'File ID 0x998877665544332211','sddl':'O:SYD:(A;;FA;;;SY)'}]}
        self.old_pins = [{'path':'C:\\old\\pinned-%d.json'%i,'expectedSha256':sha(str(i).encode())} for i in range(4)]
        self.binding = {'run':RUN,'round':14,'runDir':RUN_ROOT,'install':INSTALL,'expectedFrozenDirectoryCount':2,'oldPinnedFiles':self.old_pins}
        self.close = {'status':'CLOSED','forceUsed':False,'normalCloseRequested':True,'before':{'pid':1234,'path':self.step['product']['exe'],'startedUtc':START,'session':1}}
        self.snapshot_payload = {'task.json': b'{"synthetic":true}'}
        self.exclusion = {'relativePath':'04_audit/recovered-mapping.json','bytes':128,'sha256':sha(b'synthetic omitted bytes'),'fields':['records','token','categoryId','values'],'recordCount':2,'valueCount':3,'reason':'RECOVERED_MAPPING_METADATA_ONLY'}
        self.protection = {'run':RUN,'round':14,'pass':True,'remaining':[], 'directories':[{**r,'idMatch':True,'sddlMatch':True} for r in self.preflight['frozenDirectories']], 'oldPinnedFiles':[{**r,'sha256':r['expectedSha256'],'match':True} for r in self.old_pins], 'closeProof':{'status':'CLOSED','forceUsed':False,'allCandidateProcessesAbsent':True,'normalCloseRequested':True,'before':copy.deepcopy(self.close['before'])},'newCaseSnapshot':{'source':CASE_ROOT,'destination':RUN_ROOT+'\\new-case-after-normal-close','sourceFilesNotRemoved':True,'files':[{'relativePath':k,'bytes':len(v),'sha256':sha(v),'sourceStable':True} for k,v in self.snapshot_payload.items()],'excludedSensitive':[copy.deepcopy(self.exclusion)]}}
        self.extra_members = []
        self.global_exclusions = [{**self.exclusion,'relativePath':'new-case-after-normal-close/'+self.exclusion['relativePath']}]
        self.corrupt_crc = False
        self.bad_manifest_hash = False
        self.manifest_mutation = None

    def write(self):
        directory = HERE / 'synthetic-fixtures' / str(uuid.uuid4())
        directory.mkdir(parents=True, exist_ok=False)
        self.binding['step01Sha256'] = sha(raw_json(self.step))
        self.binding['preflightSha256'] = sha(raw_json(self.preflight))
        members = [('closeout-binding.json',raw_json(self.binding),False),('preflight-binding.json',raw_json(self.preflight),False),('step01-materials.json',raw_json(self.step),False),('normal-close.json',raw_json(self.close),False),('protection-and-snapshot.json',raw_json(self.protection),False)]
        members += [('new-case-after-normal-close/'+k,v,False) for k,v in self.snapshot_payload.items()]
        members += self.extra_members
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer,'w',compression=zipfile.ZIP_STORED) as z:
            for name,raw,symlink in members:
                info = zipfile.ZipInfo(name)
                if symlink:
                    info.create_system = 3
                    info.external_attr = (stat.S_IFLNK | 0o777) << 16
                z.writestr(info,raw)
        archive = buffer.getvalue()
        if self.corrupt_crc:
            marker = b'{"synthetic":true}'
            position = archive.index(marker)
            archive = archive[:position] + b'X' + archive[position+1:]
        manifest = {'run':RUN,'round':14,'path':RUN_ROOT+'\\r4-attempt14-evidence-20261116.zip','bytes':len(archive),'sha256':sha(archive),'bindingSha256':sha(raw_json(self.binding)),'snapshotSourceNotMoved':True,'businessRetried':False,'files':[{'path':name,'bytes':len(raw),'sha256':sha(raw)} for name,raw,_ in members],'excludedSensitive':self.global_exclusions}
        if self.bad_manifest_hash:
            manifest['sha256'] = '0'*64
        if self.manifest_mutation:
            self.manifest_mutation(manifest)
        for name,raw,_ in members[:5]:
            with (directory/name).open('xb') as f:f.write(raw)
        with (directory/'r4-attempt14-evidence-20261116.zip').open('xb') as f:f.write(archive)
        with (directory/'guest-evidence-manifest.json').open('xb') as f:f.write(raw_json(manifest))
        return directory

class ArchiveVerifierTests(unittest.TestCase):
    def accept(self,fixture):
        return verifier.verify(fixture.write())
    def reject(self,fixture,error):
        with self.assertRaises(verifier.VerificationError) as caught:
            self.accept(fixture)
        self.assertIn(error,str(caught.exception))
    def test_valid_dynamic_binding_and_metadata_only_exclusion(self):
        result = self.accept(Fixture())
        self.assertEqual(result['status'],'PASS')
        self.assertEqual(result['dynamicFrozenDirectories'],2)
        self.assertEqual(result['excludedRecoveredMappingFiles'],1)
        self.assertFalse(result['recoveredMappingPlaintextInArchive'])
    def test_late_natural_close_after_initial_unknown_is_allowed(self):
        f=Fixture();f.close['status']='UNKNOWN';f.protection['closeProof']['initialCloseStatus']='UNKNOWN'
        self.assertEqual(self.accept(f)['status'],'PASS')
    def test_unicode_decomposed_snapshot_name_is_bound_exactly(self):
        f=Fixture();f.snapshot_payload={'re\u0301sume.json':b'{"synthetic":true}'}
        f.protection['newCaseSnapshot']['files']=[{'relativePath':k,'bytes':len(v),'sha256':sha(v),'sourceStable':True} for k,v in f.snapshot_payload.items()]
        self.assertEqual(self.accept(f)['status'],'PASS')
    def test_extra_run_mapping_exclusion_is_metadata_only(self):
        f=Fixture();f.global_exclusions.append({**f.exclusion,'relativePath':'other/recovered-mapping.json'})
        self.assertEqual(self.accept(f)['excludedRecoveredMappingFiles'],2)
    def test_any_mapping_member_is_rejected_before_content_read(self):
        f=Fixture();f.extra_members.append(('other/RECOVERED-MAPPING.JSON',b'synthetic omitted content',False))
        self.reject(f,'RECOVERED_MAPPING_IN_ARCHIVE_FORBIDDEN')
    def test_path_traversal(self):
        f=Fixture();f.extra_members.append(('../escape.txt',b'x',False));self.reject(f,'UNSAFE_ZIP_PATH')
    def test_absolute_path(self):
        f=Fixture();f.extra_members.append(('C:/escape.txt',b'x',False));self.reject(f,'UNSAFE_ZIP_PATH')
    def test_case_collision(self):
        f=Fixture();f.extra_members.append(('STEP01-MATERIALS.JSON',b'{}',False));self.reject(f,'MANIFEST_DUPLICATE_OR_INVALID_PATH')
    def test_symlink(self):
        f=Fixture();f.extra_members.append(('link.txt',b'target',True));self.reject(f,'ZIP_SYMLINK_FORBIDDEN')
    def test_crc_damage_with_updated_archive_hash(self):
        f=Fixture();f.corrupt_crc=True;self.reject(f,'ZIP_CRC_FAILED')
    def test_archive_hash(self):
        f=Fixture();f.bad_manifest_hash=True;self.reject(f,'ARCHIVE_SHA256_DIFFERS')
    def test_member_hash(self):
        f=Fixture();f.manifest_mutation=lambda m:m['files'][0].update(sha256='0'*64);self.reject(f,'MEMBER_BYTES_OR_SHA256_DIFFER')
    def test_wrong_case_source(self):
        f=Fixture();f.protection['newCaseSnapshot']['source']='C:\\unrelated';self.reject(f,'SNAPSHOT_CURRENT_CASE_BINDING')
    def test_wrong_publish_round(self):
        f=Fixture();f.step['workspace']['publishRoot']=OUTPUT.replace('第14次','第13次')+'\\正例\\02_Agent脱敏材料';self.reject(f,'CURRENT_PUBLISH_ROOT_BINDING')
    def test_forced_close(self):
        f=Fixture();f.protection['closeProof']['forceUsed']=True;self.reject(f,'NATURAL_CLOSED_PROOF_REQUIRED')
    def test_unrelated_pid(self):
        f=Fixture();f.close['before']['pid']=4444;f.protection['closeProof']['before']['pid']=4444;self.reject(f,'CLOSE_PID_NOT_CURRENT_ROUND')
    def test_dropped_old_directory(self):
        f=Fixture();f.protection['directories'].pop();self.reject(f,'FROZEN_DIRECTORY_COVERAGE_DIFFERS')
    def test_old_id_mismatch_despite_pass_flags(self):
        f=Fixture();f.protection['directories'][0]['id']='different';self.reject(f,'OLD_DIRECTORY_ID_OR_SDDL_CHANGED')
    def test_old_pin_drift_despite_pass_flags(self):
        f=Fixture();f.protection['oldPinnedFiles'][0].update(sha256='0'*64,expectedSha256='0'*64);self.reject(f,'OLD_PIN_SHA256_CHANGED')
    def test_mapping_metadata_cannot_contain_value_text_in_field_names(self):
        f=Fixture();f.protection['newCaseSnapshot']['excludedSensitive'][0]['fields']=['SYNTHETIC VALUE'];self.reject(f,'EXCLUSION_FIELD_NAMES_ONLY')
    def test_missing_mapping_exclusion(self):
        f=Fixture();f.global_exclusions=[];self.reject(f,'EXCLUSION_COVERAGE_DIFFERS')
    def test_replay_does_not_overwrite_verification(self):
        root=Fixture().write()
        command=[sys.executable,str(HERE/'verify-evidence.py'),'--root',str(root)]
        first=subprocess.run(command,capture_output=True,text=True,encoding='utf-8');self.assertEqual(first.returncode,0,first.stdout+first.stderr)
        before=(root/'archive-verification.json').read_bytes()
        second=subprocess.run(command,capture_output=True,text=True,encoding='utf-8');self.assertEqual(second.returncode,1)
        self.assertEqual((root/'archive-verification.json').read_bytes(),before)

if __name__=='__main__':
    unittest.main(verbosity=2)

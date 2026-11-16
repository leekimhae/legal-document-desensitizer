"""Pure synthetic ZIP guards; no VM, product, old case, or Git access."""
import base64,copy,hashlib,importlib.util,io,json,stat,subprocess,sys,unittest,uuid,zipfile
from pathlib import Path
sys.dont_write_bytecode=True
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('r15_before_case_verify',HERE/'verify-before-case-evidence.py');v=importlib.util.module_from_spec(spec);spec.loader.exec_module(v)
raw=lambda x:json.dumps(x,ensure_ascii=False,separators=(',',':')).encode('utf-8')
sha=lambda x:hashlib.sha256(x).hexdigest()
class Fixture:
 def __init__(self):
  ids=['00000000-0000-0000-0000-%012d'%i for i in range(1,14)]
  home='C:\\Users\\小李\\AppData\\Local\\CaseRedactor\\workspaces\\'
  dirs=[{'path':home+i,'id':'File ID 0x%032x'%(n+1),'sddl':'O:SYD:(A;;FA;;;SY)','idMatch':True,'sddlMatch':True} for n,i in enumerate(ids)]
  dirs += [{'path':'C:\\old\\metadata-%02d'%i,'id':'File ID 0x%032x'%(100+i),'sddl':'O:SYD:(A;;FA;;;SY)','idMatch':True,'sddlMatch':True} for i in range(68)]
  self.preflight={'run':v.RUN,'round':15,'status':'PREFLIGHT_PASS_NO_PRODUCT_START','frozenDirectoryCount':76,'frozenDirectories':[{k:r[k] for k in ('path','id','sddl')} for r in dirs[:76]]}
  self.close={'run':v.RUN,'round':15,'utc':'2026-11-16T07:42:26.5021693Z','caseNotCreated':True,'workspaceId':None,'remaining':[],'round16Started':False,'createCalls':0,'imports':0,'parsing':0,'sensitiveScan':0,'forceUsed':False,'normalCloseRequested':True,'status':'CLOSED','before':{'pid':5804,'path':'C:\\PaddleCandidate-05\\CaseRedactor-Paddle\\runtime\\electron\\electron.exe','startedUtc':'2026-11-16T07:34:10.1627833Z','session':1}}
  context={'machine':'DESKTOP-NTBK127','identity':'DESKTOP-NTBK127\\小李','elevated':False,'session':1,'executablePath':'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe','commandLine':'"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand '+base64.b64encode("Write-Output 'synthetic'".encode('utf-16le')).decode(),'psVersion':'5.1.26100.9818','apartment':'STA','effectivePolicy':'Restricted','processPolicy':None,'policyList':[{'scope':s,'policy':'Undefined'} for s in ('MachinePolicy','UserPolicy','Process','CurrentUser','LocalMachine')]}
  pins=[{'path':'C:\\old\\pin%d.json'%i,'sha256':sha(str(i).encode()),'expectedSha256':sha(str(i).encode()),'match':True} for i in range(4)]
  evidence=[{'path':'C:\\old\\evidence%d.json'%i,'bytes':i,'sha256':sha(str(i).encode()),'expectedSha256':sha(str(i).encode()),'match':True} for i in range(7)]
  cases=[{'source':home+ids[i],'expectedFiles':count,'actualFiles':count,'pass':True,'files':[{'relativePath':'metadata/file-%02d.json'%j,'bytes':j,'sha256':sha(str(j).encode()),'match':True} for j in range(count)]} for i,count in enumerate((31,13))]
  self.report={'status':'R15_CLOSED_BEFORE_CASE_CAPTURED','run':v.RUN,'round':15,'caseNotCreated':True,'workspaceId':None,'step01Fabricated':False,'caseContentCopied':False,'createCalls':0,'imports':0,'parsing':0,'sensitiveScan':0,'closeProof':copy.deepcopy(self.close),'remaining':[],'network':[{'Name':'Ethernet0','Status':'Disconnected'}],'networkAfter':[{'Name':'Ethernet0','Status':'Disconnected'}],'outputFiles':0,'publishDirectories':0,'workspaceUUIDSetUnchanged':True,'workspaceIdsBefore':ids,'workspaceIdsAfter':ids[:],'businessEvidence':[],'annexSha256':sha(b'synthetic annex'),'directories':dirs,'oldPinnedFiles':pins,'protectedEvidenceFiles':evidence,'preservedCases':cases,'sourceFilesNotMoved':True,'oldCasesNotCopied':True,'fullR4Acceptance':'NOT_PASSED','round16Started':False,'contextBefore':context,'contextAfter':copy.deepcopy(context),'contextUnchanged':True}
  self.extra=[];self.corrupt_crc=False;self.bad_hash=False;self.manifest_mutation=None
 def write(self):
  target=HERE/'synthetic-before-case-fixtures'/str(uuid.uuid4());target.mkdir(parents=True,exist_ok=False)
  runtime=[('runtime/preflight-binding.json',raw(self.preflight),False),('runtime/before-case-normal-close.json',raw(self.close),False),('runtime/ready.json',b'{"synthetic-marker-R15-runtime":true}',False)]
  self.report['preflightSha256']=sha(runtime[0][1])
  self.report['copiedFiles']=[{'path':n,'bytes':len(b),'sha256':sha(b),'sourceStable':True} for n,b,_ in runtime]
  members=runtime+[(v.REPORT,raw(self.report),False)]+self.extra
  buffer=io.BytesIO()
  with zipfile.ZipFile(buffer,'w',compression=zipfile.ZIP_STORED) as z:
   for name,b,symlink in members:
    info=zipfile.ZipInfo(name)
    if symlink:info.create_system=3;info.external_attr=(stat.S_IFLNK|0o777)<<16
    z.writestr(info,b)
  archive=buffer.getvalue()
  if self.corrupt_crc:
   marker=b'{"synthetic-marker-R15-runtime":true}';at=archive.index(marker);archive=archive[:at]+b'X'+archive[at+1:]
  manifest={'run':v.RUN,'round':15,'caseNotCreated':True,'workspaceId':None,'path':'C:\\runtime-closeout\\'+v.ARCHIVE,'bytes':len(archive),'sha256':sha(archive),'sourceFilesNotMoved':True,'oldCasesNotCopied':True,'round16Started':False,'files':[{'path':n,'bytes':len(b),'sha256':sha(b),'sourceStable':True} for n,b,_ in members]}
  if self.bad_hash:manifest['sha256']='0'*64
  if self.manifest_mutation:self.manifest_mutation(manifest)
  for name,data in ((v.ARCHIVE,archive),(v.ARCHIVE+'.manifest.json',raw(manifest)),(v.REPORT,raw(self.report)),('preflight-binding.json',raw(self.preflight))):
   with (target/name).open('xb') as f:f.write(data)
  return target
class BeforeCaseVerifierTests(unittest.TestCase):
 def accept(self,f):return v.verify(f.write())
 def reject(self,f,error):
  with self.assertRaises(v.VerificationError) as c:self.accept(f)
  self.assertIn(error,str(c.exception))
 def test_valid_zero_case(self):
  r=self.accept(Fixture());self.assertEqual(r['status'],'PASS');self.assertEqual(r['preservedCaseMetadataCounts'],[13,31]);self.assertIsNone(r['workspaceId'])
 def test_initial_unknown_but_now_closed(self):
  f=Fixture();f.close['status']='UNKNOWN';f.report['closeProof']['status']='UNKNOWN';self.assertTrue(self.accept(f)['naturalClosedNow'])
 def test_extra_context_allowed(self):
  f=Fixture();f.report['futureContext']={'purpose':'synthetic metadata'};self.assertEqual(self.accept(f)['status'],'PASS')
 def test_traversal(self):
  f=Fixture();f.extra=[('runtime/../escape.json',b'{}',False)];self.reject(f,'UNSAFE_ARCHIVE_PATH')
 def test_absolute_path(self):
  f=Fixture();f.extra=[('C:/escape.json',b'{}',False)];self.reject(f,'UNSAFE_ARCHIVE_PATH')
 def test_non_runtime_member(self):
  f=Fixture();f.extra=[('old-case.json',b'{}',False)];self.reject(f,'RUNTIME_ONLY_MEMBER_REQUIRED')
 def test_case_directory(self):
  f=Fixture();f.extra=[('runtime/workspaces/old/case.json',b'{}',False)];self.reject(f,'CASE_CONTENT_PATH_FORBIDDEN')
 def test_recovered_plaintext(self):
  f=Fixture();f.extra=[('runtime/RECOVERED-MAPPING.JSON',b'synthetic forbidden data',False)];self.reject(f,'RECOVERED_MAPPING_PLAINTEXT_FORBIDDEN')
 def test_business_step01_member(self):
  f=Fixture();f.extra=[('runtime/step01-materials.json',b'{}',False)];self.reject(f,'BUSINESS_EVIDENCE_FORBIDDEN')
 def test_case_collision(self):
  f=Fixture();f.extra=[('runtime/READY.JSON',b'{}',False)];self.reject(f,'MANIFEST_DUPLICATE_OR_INVALID_MEMBER')
 def test_symlink(self):
  f=Fixture();f.extra=[('runtime/link.txt',b'elsewhere',True)];self.reject(f,'ZIP_SYMLINK_FORBIDDEN')
 def test_crc_with_updated_outer_hash(self):
  f=Fixture();f.corrupt_crc=True;self.reject(f,'ZIP_CRC_FAILED')
 def test_outer_sha(self):
  f=Fixture();f.bad_hash=True;self.reject(f,'ARCHIVE_SHA256_DIFFERS')
 def test_member_sha(self):
  f=Fixture();f.manifest_mutation=lambda m:m['files'][0].update(sha256='0'*64);self.reject(f,'MEMBER_BYTES_OR_SHA256_DIFFER')
 def test_wrong_round(self):
  f=Fixture();f.report['round']=14;self.reject(f,'REPORT_R15_STATUS_BINDING')
 def test_invented_workspace(self):
  f=Fixture();f.report['workspaceId']=str(uuid.uuid4());self.reject(f,'REPORT_ZERO_CASE_REQUIRED')
 def test_fabricated_step01(self):
  f=Fixture();f.report['step01Fabricated']=True;self.reject(f,'ZERO_CASE_FLAG_REQUIRED')
 def test_import_counter(self):
  f=Fixture();f.report['imports']=1;self.reject(f,'ZERO_CASE_COUNTER_REQUIRED')
 def test_force_close(self):
  f=Fixture();f.close['forceUsed']=True;f.report['closeProof']['forceUsed']=True;self.reject(f,'NORMAL_NO_FORCE_CLOSE_REQUIRED')
 def test_wrong_main_pid(self):
  f=Fixture();f.close['before']['pid']=9999;f.report['closeProof']['before']['pid']=9999;self.reject(f,'EXACT_R15_MAIN_CLOSE_BINDING')
 def test_wrong_close_timestamp(self):
  f=Fixture();f.close['utc']='2026-11-16T00:00:00Z';f.report['closeProof']['utc']=f.close['utc'];self.reject(f,'ACTUAL_R15_CLOSE_RECEIPT_REQUIRED')
 def test_close_counter_nonzero(self):
  f=Fixture();f.close['imports']=1;f.report['closeProof']['imports']=1;self.reject(f,'CLOSE_ZERO_COUNTER_REQUIRED')
 def test_abbreviated_execution_policy_argument(self):
  f=Fixture();command=f.report['contextBefore']['commandLine'].replace(' -NoProfile',' -EP Restricted -NoProfile');f.report['contextBefore']['commandLine']=command;f.report['contextAfter']['commandLine']=command;self.reject(f,'ORIGINAL_FLAGS_WITHOUT_BYPASS_REQUIRED')
 def test_context_changed(self):
  f=Fixture();f.report['contextAfter']['session']=2;self.reject(f,'ORDINARY_CONTEXT_CHANGED')
 def test_policy_override(self):
  f=Fixture();f.report['contextBefore']['effectivePolicy']='Bypass';f.report['contextAfter']['effectivePolicy']='Bypass';self.reject(f,'UNCHANGED_RESTRICTED_POLICY_REQUIRED')
 def test_encoded_policy_override(self):
  f=Fixture();command=f.report['contextBefore']['commandLine'].split('-EncodedCommand')[0]+'-EncodedCommand '+base64.b64encode("Set-ExecutionPolicy Bypass".encode('utf-16le')).decode();f.report['contextBefore']['commandLine']=command;f.report['contextAfter']['commandLine']=command;self.reject(f,'ENCODED_POLICY_OVERRIDE_FORBIDDEN')
 def test_network_changed(self):
  f=Fixture();f.report['networkAfter'][0]['Status']='Up';self.reject(f,'NETWORK_CHANGED_DURING_CAPTURE')
 def test_new_workspace_uuid(self):
  f=Fixture();f.report['workspaceIdsAfter'][-1]=str(uuid.uuid4());self.reject(f,'WORKSPACE_UUID_SET_CHANGED')
 def test_missing_old_directory(self):
  f=Fixture();f.report['directories'].pop();self.reject(f,'EIGHTY_ONE_OLD_DIRECTORIES_REQUIRED')
 def test_old_pin_drift(self):
  f=Fixture();f.report['oldPinnedFiles'][0]['sha256']='0'*64;self.reject(f,'OLD_EVIDENCE_SHA256_CHANGED')
 def test_protected_evidence_missing(self):
  f=Fixture();f.report['protectedEvidenceFiles'].pop();self.reject(f,'FOUR_PINS_SEVEN_EVIDENCE_REQUIRED')
 def test_wrong_old_case_count(self):
  f=Fixture();f.report['preservedCases'][0]['actualFiles']=30;self.reject(f,'OLD_CASE_METADATA_COUNT_DIFFERS')
 def test_old_case_metadata_changed(self):
  f=Fixture();f.report['preservedCases'][0]['files'][0]['match']=False;self.reject(f,'OLD_CASE_FILE_METADATA_CHANGED')
 def test_create_new_replay(self):
  root=Fixture().write();cmd=[sys.executable,str(HERE/'verify-before-case-evidence.py'),'--root',str(root)]
  first=subprocess.run(cmd,capture_output=True,encoding='utf-8');self.assertEqual(first.returncode,0,first.stdout+first.stderr)
  original=(root/'before-case-archive-verification.json').read_bytes();second=subprocess.run(cmd,capture_output=True,encoding='utf-8');self.assertEqual(second.returncode,1);self.assertEqual((root/'before-case-archive-verification.json').read_bytes(),original)
if __name__=='__main__':unittest.main(verbosity=2)

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex'), raw=v=>Buffer.from(JSON.stringify(v));
function removeFixtureRoot(root){const absolute=fs.realpathSync(root),parent=fs.realpathSync(os.tmpdir());assert.equal(path.dirname(absolute).toLowerCase(),parent.toLowerCase());assert.match(path.basename(absolute),/^wb08-(?:special-|closeout-)/u);fs.rmSync(absolute,{recursive:true,force:true});}
const RUN='step03-chain-20261116-01', ID='ad1f03b6-77b0-4e0e-b9db-6cb4fba95176';
const GUEST=String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\step03-chain-20261116-01`;
const PRODUCT={mainPid:6100,startedUtc:'2026-11-16T11:51:26.6100727Z',exe:String.raw`C:\PaddleCandidate-05\CaseRedactor-Paddle\runtime\electron\electron.exe`,entry:String.raw`C:\PaddleCandidate-05\CaseRedactor-Paddle\start-portable.cmd`,identity:String.raw`DESKTOP-NTBK127\小李`,session:1};
export function fixture(){
 const digest=sha(Buffer.alloc(212,120)), item=(p,i)=>({path:p,bytes:i+1,sha256:digest,match:true});
 const dirs=Array.from({length:95},(_,i)=>({path:'C:\\fixture-old\\dir'+i,id:'0x'+i.toString(16).padStart(32,'0'),sddl:'fixture-sddl',idMatch:true,sddlMatch:true}));
 const cases=[31,13,34].map((n,c)=>({source:'C:\\fixture-old\\case'+c,files:Array.from({length:n},(_,i)=>({relativePath:'file'+i+'.bin',bytes:i,sha256:digest,match:true})),pass:true}));
 const context={identity:PRODUCT.identity,session:1,elevated:false,psVersion:'5.1.26100.9818',apartment:'STA',effectivePolicy:'Restricted',processPolicy:null,scopes:['MachinePolicy','UserPolicy','Process','CurrentUser','LocalMachine'].map(scope=>({scope,policy:'Undefined'}))};
 const admission={status:'READ_ONLY_ADMISSION_PASS',run:RUN,context,directories:dirs.slice(0,86),additionalDirectories:dirs.slice(86),protectedFiles:Array.from({length:12},(_,i)=>item('C:\\fixture-old\\pin'+i,i)),installPins:Array.from({length:5},(_,i)=>item('C:\\PaddleCandidate-05\\CaseRedactor-Paddle\\pin'+i,i)),preservedCases:cases,network:[{Name:'Ethernet',Status:'Disconnected'}],processes:[],output:{path:String.raw`C:\Users\小李\Desktop\WB08-Step03Chain-20261116-01`,exists:false}};
 const close={status:'CLOSED',product:PRODUCT,normalCloseRequested:true,forceUsed:false,remaining:[]};
 const outputInitializer=raw({epochId:'e80edad4-188f-4dd3-acc9-34e32773da6f',protocol:'wb05-activation-v2',resourceKeys:['publication'],rootRole:'publication',schemaVersion:2,workspaceId:ID});
 const caseManifest=raw({schemaVersion:2,dataVersion:2,workspaceId:ID,publishRoot:admission.output.path+'\\positive\\02_Agent脱敏材料',storage:{protocol:'wb05-activation-v2',case:{epochId:'00000000-0000-4000-8000-000000000002'},publication:{epochId:'e80edad4-188f-4dd3-acc9-34e32773da6f',formatSha256:sha(outputInitializer)}}});
 const material={name:'fixture.txt',materialId:'52126f6a-1111-4111-8111-111111111111',sourcePath:'C:\\fixture-input\\fixture.txt',sourceBytes:212,sourceSha256:digest,storedPath:'C:\\Users\\小李\\AppData\\Local\\CaseRedactor\\workspaces\\'+ID+'\\01_原始材料\\fixture.txt',storedBytes:212,storedSha256:digest,status:'IMPORTED'};
 const caseRoot='C:\\Users\\小李\\AppData\\Local\\CaseRedactor\\workspaces\\'+ID;
 const step01={status:'PASS',workspace:{workspaceId:ID,caseRoot,publishRoot:admission.output.path+'\\positive\\02_Agent脱敏材料',manifestPath:caseRoot+'\\00_任务配置\\versions\\00000001.json',manifestSha256:sha(caseManifest)},product:PRODUCT,materials:[material],receiptCount:1};
 return {admission:raw({success:true,output:[admission]}),normalClose:raw({success:true,output:[close]}),productBound:raw(PRODUCT),step01:raw(step01),parse:raw({status:'PASS',workspaceId:ID,materialId:material.materialId,sourceSha256:digest,noOCR:true,finalEngine:'markitdown'}),launchIntent:raw({product:PRODUCT}),outputInitializer,caseManifest};
}
async function module(){return import('../../tools/wb08/step03-special/prepare-closeout.mjs');}
test('closeout binds real normal close, exact current case/product and all admission protection sets',async()=>{
 const {buildCloseoutBinding}=await module(), b=buildCloseoutBinding(fixture());
 assert.equal(b.run,RUN);assert.equal(b.workspaceId,ID);assert.equal(b.runDir,GUEST);assert.equal(b.product.mainPid,6100);
 assert.equal(b.directories.length,95);assert.equal(b.protectedFiles.length,12);assert.equal(b.installPins.length,5);assert.deepEqual(b.preservedCases.map(r=>r.files.length),[31,13,34]);
 assert.equal(b.allowProductStart,false);assert.equal(b.allowBusinessReplay,false);assert.equal(b.fullR4Allowed,false);assert.equal(b.step03PassClaimed,false);
 assert.equal(b.hostEvidence.length,6);assert.equal(b.normalCloseReceiptSha256,sha(fixture().normalClose));
 assert.equal(b.closeoutRoot,GUEST+'\\closeout-20261116-02');assert.equal(b.closeoutRevision,'02');assert.equal(b.outputInitializer.relativePath,'positive/02_Agent脱敏材料/publication-format.v2.json');assert.equal(b.outputInitializer.bytes,209);
});
for(const [name,mutate,error] of [
 ['missing real close',f=>{delete f.normalClose;},/NORMAL_CLOSE_REQUIRED/],
 ['forced close',f=>{const r=JSON.parse(f.normalClose);r.output[0].forceUsed=true;f.normalClose=raw(r);},/NORMAL_CLOSE/],
 ['wrong close PID',f=>{const r=JSON.parse(f.normalClose);r.output[0].product.mainPid=5872;f.normalClose=raw(r);},/NORMAL_CLOSE/],
 ['shortened start UTC',f=>{const r=JSON.parse(f.productBound);r.startedUtc='2026-11-16T11:51:26.610Z';f.productBound=raw(r);},/PRODUCT_BINDING/],
 ['missing protected size',f=>{const r=JSON.parse(f.admission);delete r.output[0].protectedFiles[0].bytes;f.admission=raw(r);},/PIN/],
 ['missing old case member',f=>{const r=JSON.parse(f.admission);r.output[0].preservedCases[2].files.pop();f.admission=raw(r);},/OLD_CASE/],
 ['duplicate old directory',f=>{const r=JSON.parse(f.admission);r.output[0].additionalDirectories[0]=r.output[0].directories[0];f.admission=raw(r);},/DIRECTOR/],
 ['failed admission directory identity',f=>{const r=JSON.parse(f.admission);r.output[0].directories[0].idMatch=false;f.admission=raw(r);},/DIRECTOR/],
 ['old case scope',f=>{const r=JSON.parse(f.step01);r.workspace.workspaceId='a4f94565-49f9-4d87-8a9a-4e688e3c9a85';f.step01=raw(r);},/CASE/],
 ['OCR parse',f=>{const r=JSON.parse(f.parse);r.noOCR=false;f.parse=raw(r);},/PARSE/],
 ['online admission',f=>{const r=JSON.parse(f.admission);r.output[0].network[0].Status='Up';f.admission=raw(r);},/ADMISSION/],
 ['missing output initializer',f=>{delete f.outputInitializer;},/OUTPUT_INITIALIZER/],
 ['initializer wrong workspace',f=>{const r=JSON.parse(f.outputInitializer);r.workspaceId='a4f94565-49f9-4d87-8a9a-4e688e3c9a85';f.outputInitializer=raw(r);},/OUTPUT_INITIALIZER/],
 ['initializer changed raw bytes',f=>{f.outputInitializer=Buffer.concat([f.outputInitializer,Buffer.from('\n')]);},/OUTPUT_INITIALIZER/],
 ['initializer extra key',f=>{const r=JSON.parse(f.outputInitializer);r.published=true;f.outputInitializer=raw(r);},/OUTPUT_INITIALIZER/],
])test('binding rejects '+name,async()=>{const {buildCloseoutBinding}=await module(), f=fixture();mutate(f);assert.throws(()=>buildCloseoutBinding(f),error);});
test('preparation refuses missing real close before creating an output directory',async()=>{
 const {prepareCloseout}=await module(), root=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-special-closeout-'));
 try{const f=fixture();for(const [key,name]of Object.entries({admission:'bridge-basic-admission.json',productBound:'product-bound.json',step01:'step01-materials.json',parse:'parse-proof.json',launchIntent:'product-launch-intent.json'}))fs.writeFileSync(path.join(root,name),f[key]);
 assert.throws(()=>prepareCloseout({baseRoot:root,artifactRoot:path.join(root,'prepared')}),/NORMAL_CLOSE_REQUIRED/);assert.equal(fs.existsSync(path.join(root,'prepared')),false);
 }finally{removeFixtureRoot(root);}
});
test('preparation freezes two transport files and short SHA-gated commands without overwriting',async()=>{
 const {prepareCloseout}=await module(),root=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-special-prepare-'));
 try{const f=fixture();for(const [key,name]of Object.entries({admission:'bridge-basic-admission.json',normalClose:'bridge-basic-normal-close.json',productBound:'product-bound.json',step01:'step01-materials.json',parse:'parse-proof.json',launchIntent:'product-launch-intent.json',outputInitializer:'publication-format.v2.original.json'}))fs.writeFileSync(path.join(root,name),f[key]);
 const out=path.join(root,'prepared'),r=prepareCloseout({baseRoot:root,artifactRoot:out});assert.equal(r.vmActions,0);assert.equal(r.transferFiles.length,2);
 for(const pin of r.transferFiles){const b=fs.readFileSync(path.join(out,pin.name));assert.equal(b.length,pin.bytes);assert.equal(sha(b),pin.sha256);}
 assert.equal(fs.readFileSync(path.join(out,'closeout.ps1'),'utf8').includes('__BINDING_SHA256__'),false);
 for(const name of ['create-stage-root.ps1','run-collector.ps1'])assert(fs.readFileSync(path.join(out,name)).length<8000,'short bootstrap, no embedded binding or collector');
 const q=s=>"'"+s.replaceAll("'","''")+"'",code=`$ErrorActionPreference='Stop';foreach($n in @('closeout.ps1','create-stage-root.ps1','run-collector.ps1')){$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText((Join-Path ${q(out)} $n),[Text.Encoding]::UTF8),[ref]$t,[ref]$e);if($e.Count){throw ($e|Out-String)}};'GENERATED_PS51_PARSE_PASS'`;
 const parsed=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8'});assert.equal(parsed.status,0,parsed.stderr+parsed.stdout);assert.match(parsed.stdout,/GENERATED_PS51_PARSE_PASS/);
 const before=sha(fs.readFileSync(path.join(out,'preparation.json')));assert.throws(()=>prepareCloseout({baseRoot:root,artifactRoot:out}),/FRESH_HOST_PREPARATION/);assert.equal(sha(fs.readFileSync(path.join(out,'preparation.json'))),before);
 }finally{removeFixtureRoot(root);}
});
test('collector definitions parse in host PS5.1 and copy uses CreateNew without editing source',()=>{
 const script=path.resolve('tools/wb08/step03-special/closeout.ps1');assert(fs.existsSync(script),'collector source required');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-closeout-copy-')),source=path.join(root,'source.txt'),dest=path.join(root,'copy.txt');fs.writeFileSync(source,'fixture-original');
 const q=s=>"'"+s.replaceAll("'","''")+"'";
 const code=`$ErrorActionPreference='Stop';$text=[IO.File]::ReadAllText(${q(script)},[Text.Encoding]::UTF8);$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$t,[ref]$e);if($e.Count){throw ($e|Out-String)};. ([scriptblock]::Create($text)) -DefinitionsOnly;$r=Copy-StableFile ${q(source)} ${q(dest)} 'runtime/fixture.txt' 'runtime';if(!$r.stable){throw 'NOT_STABLE'};try{$null=Copy-StableFile ${q(source)} ${q(dest)} 'runtime/fixture.txt' 'runtime';throw 'OVERWRITE_ACCEPTED'}catch{if($_.Exception.Message-eq'OVERWRITE_ACCEPTED'){throw}};'HOST_PS51_DEFINITIONS_COPY_PASS'`;
 try{const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8'});assert.equal(r.status,0,r.stderr+r.stdout);assert.match(r.stdout,/HOST_PS51_DEFINITIONS_COPY_PASS/);assert.equal(fs.readFileSync(source,'utf8'),'fixture-original');assert.equal(fs.readFileSync(dest,'utf8'),'fixture-original');}finally{removeFixtureRoot(root);}
});
test('host PS5.1 native directory identity and protection reader reject changed original bytes',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-closeout-protect-')),source=path.join(root,'pin.bin');fs.writeFileSync(source,'fixture-pin');
 const q=s=>"'"+s.replaceAll("'","''")+"'",script=path.resolve('tools/wb08/step03-special/closeout.ps1');
 const code=`$ErrorActionPreference='Stop';. ([scriptblock]::Create([IO.File]::ReadAllText(${q(script)},[Text.Encoding]::UTF8))) -DefinitionsOnly;Initialize-CloseoutDirectoryId;$dir=${q(root)};$pin=${q(source)};$id=[Step03CloseoutDirectoryId]::Read($dir);if((Normalize-DirectoryId $id).Length-ne32){throw 'BAD_ID'};$v=Get-StableFile $pin;$binding=@{directories=@(@{path=$dir;id=$id;sddl=(Get-Acl -LiteralPath $dir).Sddl});protectedFiles=@(@{path=$pin;bytes=$v.bytes;sha256=$v.sha256});installPins=@();preservedCases=@();materials=@()};$r=Get-CloseoutProtection $binding;if($r.directories.Count-ne1-or$r.protectedFiles.Count-ne1){throw 'PROTECTION_MISSING'};[IO.File]::WriteAllText($pin,'changed-fixture');try{$null=Get-CloseoutProtection $binding;throw 'CHANGED_PIN_ACCEPTED'}catch{if($_.Exception.Message-notmatch'CLOSEOUT_PROTECTED_FILE_CHANGED'){throw}};'HOST_NATIVE_PROTECTION_PASS'`;
 // Codex's parent PowerShell 7 module path otherwise shadows Windows PS5.1 Security type data.
 const env={...process.env,PSModulePath:path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/Modules')};
 try{const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',env});assert.equal(r.status,0,r.stderr+r.stdout);assert.match(r.stdout,/HOST_NATIVE_PROTECTION_PASS/);}finally{removeFixtureRoot(root);}
});
test('host PS5.1 accepts only the exact initialization marker and rejects extra files or wrong publication binding',async()=>{
 const {buildCloseoutBinding}=await module(),f=fixture(),b=buildCloseoutBinding(f),root=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-closeout-marker-'));
 try{
 b.outputRoot=path.join(root,'output');b.caseRoot=path.join(root,'case');b.outputInitializer.path=path.join(b.outputRoot,...b.outputInitializer.relativePath.split('/'));b.outputInitializer.caseManifest.path=path.join(b.caseRoot,'00_任务配置/versions/00000001.json');
 fs.mkdirSync(path.dirname(b.outputInitializer.path),{recursive:true});fs.mkdirSync(path.dirname(b.outputInitializer.caseManifest.path),{recursive:true});fs.writeFileSync(b.outputInitializer.path,f.outputInitializer);
 const manifest=JSON.parse(f.caseManifest);manifest.publishRoot=path.dirname(b.outputInitializer.path);const mb=raw(manifest);fs.writeFileSync(b.outputInitializer.caseManifest.path,mb);b.outputInitializer.caseManifest.sha256=sha(mb);
 const q=s=>"'"+s.replaceAll("'","''")+"'",script=path.resolve('tools/wb08/step03-special/closeout.ps1');
 const invoke=(expected='')=>{
  const fixtureBinding={workspaceId:b.workspaceId,outputRoot:b.outputRoot,caseRoot:b.caseRoot,outputInitializer:b.outputInitializer};
  const command=`$ErrorActionPreference='Stop';. ([scriptblock]::Create([IO.File]::ReadAllText(${q(script)},[Text.Encoding]::UTF8))) -DefinitionsOnly;$b=${q(JSON.stringify(fixtureBinding))}|ConvertFrom-Json;try{$r=Get-OutputInitialization $b;${expected?"throw 'UNSAFE_OUTPUT_ACCEPTED'":"if($r.classification-cne'INITIALIZATION_MARKER_ONLY'){throw 'WRONG_CLASSIFICATION'}"}}catch{${expected?`if($_.Exception.Message-notmatch${q(expected)}){throw}`:'throw'}};'OUTPUT_MARKER_FIXTURE_PASS'`;
  const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(command,'utf16le').toString('base64')],{encoding:'utf8'});assert.equal(r.status,0,r.stderr+r.stdout);assert.match(r.stdout,/OUTPUT_MARKER_FIXTURE_PASS/);
 };
 invoke();fs.writeFileSync(path.join(b.outputRoot,'published.txt'),'forbidden');invoke('OUTPUT_INITIALIZER_FILESET');fs.unlinkSync(path.join(b.outputRoot,'published.txt'));
 fs.writeFileSync(b.outputInitializer.path,Buffer.concat([f.outputInitializer,Buffer.from('\n')]));invoke('OUTPUT_INITIALIZER_BYTES');fs.writeFileSync(b.outputInitializer.path,f.outputInitializer);
 const wrongRoot={...manifest,publishRoot:path.join(root,'wrong-publication')},wrong=raw(wrongRoot);fs.writeFileSync(b.outputInitializer.caseManifest.path,wrong);b.outputInitializer.caseManifest.sha256=sha(wrong);invoke('OUTPUT_CASE_PUBLICATION_BINDING');
 const wrongCase={...manifest,workspaceId:'00000000-0000-4000-8000-000000000999'},wc=raw(wrongCase);fs.writeFileSync(b.outputInitializer.caseManifest.path,wc);b.outputInitializer.caseManifest.sha256=sha(wc);invoke('OUTPUT_CASE_PUBLICATION_BINDING');
 }finally{removeFixtureRoot(root);}
});
test('independent ZIP verifier rejects corruption, changed evidence and false protection claims',async()=>{
 const {buildCloseoutBinding}=await module(),f=fixture(),binding=buildCloseoutBinding(f),root=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-closeout-zip-'));
 const input={binding,facts:Object.fromEntries(Object.entries(f).map(([k,b])=>[k,b.toString('base64')]))};fs.writeFileSync(path.join(root,'fixture.json'),JSON.stringify(input));
 const code=String.raw`
import sys,importlib.util,json,base64,hashlib,zipfile,copy,ntpath,pathlib
sys.dont_write_bytecode=True
spec=importlib.util.spec_from_file_location('verifier',sys.argv[1]);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
root=pathlib.Path(sys.argv[2]);fixture=json.loads((root/'fixture.json').read_text(encoding='utf-8'));b=fixture['binding'];bb=json.dumps(b,ensure_ascii=False).encode();h=lambda d:hashlib.sha256(d).hexdigest()
facts={k:base64.b64decode(v) for k,v in fixture['facts'].items()};names={'admission':'bridge-basic-admission.json','normalClose':'bridge-basic-normal-close.json','productBound':'product-bound.json','step01':'step01-materials.json','parse':'parse-proof.json','launchIntent':'product-launch.intent.json'}
payload={'runtime/'+names[k]:facts[k] for k in names};payload['runtime/step03-tools/fixture-evidence.json']=b'{}';material=b'x'*212;payload['new-case-after-normal-close/01_原始材料/fixture.txt']=material
payload['new-case-after-normal-close/00_任务配置/versions/00000001.json']=facts['caseManifest'];payload['output/positive/02_Agent脱敏材料/publication-format.v2.json']=facts['outputInitializer']
roles={'runtime':b['runDir'],'newcase':b['caseRoot'],'output':b['outputRoot']};prefixes={'runtime':'runtime','newcase':'new-case-after-normal-close','output':'output'}
sources=[]
for n,data in payload.items():
 role='runtime' if n.startswith('runtime/') else ('output' if n.startswith('output/') else 'newcase');rel=n.split('/',1)[1];snap={'bytes':len(data),'sha256':h(data)};sources.append({'archivePath':n,'source':roles[role]+'\\'+rel.replace('/','\\'),'role':role,'before':snap.copy(),'copied':snap.copy(),'after':snap.copy(),'stable':True})
ds={'runtime/','runtime/step03-tools/','new-case-after-normal-close/','new-case-after-normal-close/01_原始材料/','new-case-after-normal-close/00_任务配置/','new-case-after-normal-close/00_任务配置/versions/','output/','output/positive/','output/positive/02_Agent脱敏材料/'}
dirs=[]
for n in sorted(ds):
 role=next(k for k,p in prefixes.items() if n.startswith(p+'/'));rel=n[len(prefixes[role])+1:].rstrip('/');dirs.append({'archivePath':n,'source':roles[role]+('\\'+rel.replace('/','\\') if rel else ''),'role':role})
manifest={'schemaVersion':2,'closeoutRevision':'02','kind':'WB08_STEP03_SPECIAL_CLOSEOUT','run':b['run'],'workspaceId':b['workspaceId'],'sources':sources,'directories':dirs,'excluded':[b['closeoutRoot']],'businessReplayed':False,'oldCasesCopied':False,'recoveredMappingAbsent':True,'sourceFilesNotMoved':True,'step03PassClaimed':False}
protection_set={k:copy.deepcopy(b[k]) for k in ['directories','protectedFiles','installPins','preservedCases']}
for d in protection_set['directories']:d.update(idMatch=True,sddlMatch=True)
mat=b['materials'][0];snap={'bytes':212,'sha256':h(material)};protection_set['sourceMaterials']=[{'sourcePath':mat['sourcePath'],'storedPath':mat['storedPath'],'materialId':mat['materialId'],'source':snap,'stored':snap,'match':True}]
normal=copy.deepcopy(b['normalClose']);normal['sourceReceiptSha256']=b['normalCloseReceiptSha256'];policy={'effective':'Restricted','scopes':b['admissionContext']['scopes'],'processEnvironment':None,'psVersion':'5.1.26100.9818','apartment':'STA','identity':b['product']['identity'],'session':1,'elevated':False,'commandLine':'powershell.exe -NoProfile -NonInteractive -STA -EncodedCommand fixture','noBypass':True}
protection={'schemaVersion':2,'closeoutRevision':'02','run':b['run'],'workspaceId':b['workspaceId'],'normalClose':normal,'processes':[],'network':[{'Name':'Ethernet','Status':'Disconnected'}],'executionPolicy':policy,'before':protection_set,'after':copy.deepcopy(protection_set),'stable':True,'forbiddenBusinessEvidence':[],'recoveredMappingAbsent':True,'oldCasesNotCopied':True,'outputInitialization':copy.deepcopy(b['outputInitializer']),'outputFileCount':1,'releasedArtifactCount':0,'step03PassClaimed':False,'fullR4Allowed':False}
def write(mod=None):
 mm,pp,files=copy.deepcopy(manifest),copy.deepcopy(protection),payload.copy()
 if mod:mod(mm,pp,files)
 z=root/'fixture.zip'
 with zipfile.ZipFile(z,'w',compression=zipfile.ZIP_STORED) as a:
  for d in dirs:a.writestr(d['archivePath'],b'')
  for n,data in files.items():a.writestr(n,data)
  a.writestr('collection-manifest.json',json.dumps(mm,ensure_ascii=False));a.writestr('protection-after-stop.json',json.dumps(pp,ensure_ascii=False));a.writestr('closeout-binding.json',bb)
 data=z.read_bytes();result={'status':'COLLECTED_STEP03_SPECIAL_EVIDENCE','closeoutRevision':'02','run':b['run'],'workspaceId':b['workspaceId'],'path':b['closeoutRoot']+'\\step03-special-evidence-20261116.zip','bytes':len(data),'sha256':h(data),'files':len(mm['sources']),'directories':len(dirs),'metadataFiles':3,'sourceStableAfterZip':True,'protectionStableAfterZip':True,'outputInitializerStableAfterZip':True,'networkAfter':[{'Status':'Disconnected'}],'productProcessesAfter':[],'businessReplayed':False,'productStarted':False,'step03PassClaimed':False,'businessResult':'NOT_ASSERTED_BY_COLLECTION'}
 return z,result
z,r=write();report=m.verify(z,r,bb);assert report['status']=='PASS';assert report['step03PassClaimed'] is False
count=1
def reject(code,mod=None,resultmod=None):
 global count
 z,r=write(mod)
 if resultmod:resultmod(r)
 try:m.verify(z,r,bb)
 except (ValueError,zipfile.BadZipFile,RuntimeError) as e:
  assert code in str(e),(code,str(e));count+=1;return
 raise AssertionError('accepted '+code)
reject('ZIP_SHA',resultmod=lambda r:r.update(sha256='0'*64))
reject('EXACT_MEMBER',lambda mm,pp,ff:ff.update({'runtime/extra.txt':b'extra'}))
reject('EXACT_MEMBER',lambda mm,pp,ff:ff.pop('runtime/step03-tools/fixture-evidence.json'))
reject('MEMBER_SHA',lambda mm,pp,ff:ff.update({'runtime/step03-tools/fixture-evidence.json':b'[]'}))
reject('SOURCE_UNSTABLE',lambda mm,pp,ff:mm['sources'][0]['after'].update(sha256='0'*64))
reject('UNSAFE_MEMBER',lambda mm,pp,ff:ff.update({'../escape.txt':b'x'}))
reject('RECOVERED_MAPPING',lambda mm,pp,ff:ff.update({'runtime/recovered-mapping.json':b'plaintext'}))
reject('PROTECTION_STABLE',lambda mm,pp,ff:pp['after']['protectedFiles'][0].update(sha256='0'*64))
def both(mm,pp,ff):
 for phase in ['before','after']:pp[phase]['protectedFiles'][0]['bytes']+=1
reject('PROTECTED_FILE',both)
def oldcase(mm,pp,ff):
 for phase in ['before','after']:pp[phase]['preservedCases'][2]['files'].pop()
reject('OLD_CASE_FILESET',oldcase)
reject('NORMAL_CLOSE',lambda mm,pp,ff:pp['normalClose'].update(forceUsed=True))
reject('BUSINESS_CLAIM',lambda mm,pp,ff:mm.update(step03PassClaimed=True))
reject('SOURCE_ROOT',lambda mm,pp,ff:mm['sources'][0].update(source=b['preservedCases'][0]['source']+'\\file0.bin'))
def changedid(mm,pp,ff):
 for phase in ['before','after']:pp[phase]['directories'][0]['id']='0x'+'f'*32
reject('DIRECTORY_CHANGED',changedid)
def install(mm,pp,ff):
 for phase in ['before','after']:pp[phase]['installPins'][0]['sha256']='0'*64
reject('INSTALL_PIN',install)
reject('OFFLINE_IDLE',lambda mm,pp,ff:pp['processes'].append({'ProcessId':6100}))
reject('ORIGINAL_EXECUTION_CONTEXT',lambda mm,pp,ff:pp['executionPolicy'].update(effective='Bypass'))
reject('ORIGINAL_COMMAND_FLAGS',lambda mm,pp,ff:pp['executionPolicy'].update(commandLine='powershell.exe -NoProfile -NonInteractive -STA -ExecutionPolicy Bypass'))
def extra_output(mm,pp,ff):
 n='output/positive/02_Agent脱敏材料/release.json';ff[n]=b'{}';snap={'bytes':2,'sha256':h(b'{}')};mm['sources'].append({'archivePath':n,'source':b['outputRoot']+'\\positive\\02_Agent脱敏材料\\release.json','role':'output','before':snap,'copied':snap,'after':snap,'stable':True})
reject('OUTPUT_INITIALIZER_FILESET',extra_output)
def altered_marker(mm,pp,ff):
 n='output/positive/02_Agent脱敏材料/publication-format.v2.json';ff[n]+=b'\n';row=next(r for r in mm['sources'] if r['archivePath']==n);snap={'bytes':len(ff[n]),'sha256':h(ff[n])};row.update(before=snap,copied=snap,after=snap)
reject('OUTPUT_INITIALIZER_BYTES',altered_marker)
def wrong_output_path(mm,pp,ff):
 old='output/positive/02_Agent脱敏材料/publication-format.v2.json';new='output/positive/02_Agent脱敏材料/other.json';ff[new]=ff.pop(old);row=next(r for r in mm['sources'] if r['archivePath']==old);row.update(archivePath=new,source=b['outputRoot']+'\\positive\\02_Agent脱敏材料\\other.json')
reject('OUTPUT_INITIALIZER_FILESET',wrong_output_path)
def marker_claim(mm,pp,ff):pp['outputInitialization']['format']['workspaceId']='00000000-0000-4000-8000-000000000999'
reject('OUT_OF_SCOPE_BUSINESS',marker_claim)
z,r=write();data=z.read_bytes();idx=data.index(material);data=data[:idx]+b'y'+data[idx+1:];z.write_bytes(data);r.update(bytes=len(data),sha256=h(data))
try:m.verify(z,r,bb)
except (ValueError,zipfile.BadZipFile) as e:assert 'CRC' in str(e);count+=1
else:raise AssertionError('accepted bad CRC')
print('ZIP_FIXTURES_PASS '+str(count))
`;
 try{const py=path.resolve('.runtime/python/python.exe'),r=spawnSync(py,['-B','-c',code,path.resolve('tools/wb08/step03-special/verify-closeout.py'),root],{encoding:'utf8'});assert.equal(r.status,0,r.stderr+r.stdout);assert.match(r.stdout,/ZIP_FIXTURES_PASS 24/);}finally{removeFixtureRoot(root);}
});

import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
export const RUN='step03-chain-20261116-01';
const ID='ad1f03b6-77b0-4e0e-b9db-6cb4fba95176', INSTALL=String.raw`C:\PaddleCandidate-05\CaseRedactor-Paddle`;
const GUEST=String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\step03-chain-20261116-01`;
const OUTPUT=String.raw`C:\Users\小李\Desktop\WB08-Step03Chain-20261116-01`;
const CASE=String.raw`C:\Users\小李\AppData\Local\CaseRedactor\workspaces\ad1f03b6-77b0-4e0e-b9db-6cb4fba95176`;
const START='2026-11-16T11:51:26.6100727Z', EXE=INSTALL+String.raw`\runtime\electron\electron.exe`;
const INITIALIZER_SHA='0a738a7f77a7c735f6e5f19d6e69699dc223ffead8c994d6d7d609b425a44fb6';
const INITIALIZER_RELATIVE='positive/02_Agent脱敏材料/publication-format.v2.json';
const sha=b=>createHash('sha256').update(b).digest('hex'),json=v=>Buffer.from(JSON.stringify(v,null,2)+'\n'),q=v=>"'"+v.replaceAll("'","''")+"'";
const need=(ok,code)=>{if(!ok)throw Error(code);}, read=(v,code)=>{need(Buffer.isBuffer(v)||typeof v==='string',code);return JSON.parse(v.toString().replace(/^\uFEFF/u,''));};
const unique=(rows,key,code)=>{need(Array.isArray(rows),code);const values=rows.map(r=>String(r[key]).toLowerCase());need(values.every(v=>v&&v!=='undefined')&&new Set(values).size===rows.length,code);};
const pin=(r,code)=>need(typeof r.path==='string'&&Number.isSafeInteger(r.bytes)&&r.bytes>=0&&/^[a-f0-9]{64}$/u.test(r.sha256)&&r.match===true,code);
const product=p=>p?.mainPid===6100&&p.startedUtc===START&&p.exe===EXE&&p.entry===INSTALL+'\\start-portable.cmd'&&p.identity===String.raw`DESKTOP-NTBK127\小李`&&p.session===1;
export function buildCloseoutBinding(facts){
 need(facts?.normalClose,'SPECIAL_NORMAL_CLOSE_REQUIRED');
 const receipt=read(facts.admission,'SPECIAL_ADMISSION_REQUIRED'),closeReceipt=read(facts.normalClose,'SPECIAL_NORMAL_CLOSE_REQUIRED');
 need(receipt.success===true&&receipt.output?.length===1,'SPECIAL_ADMISSION_RECEIPT');
 const a=receipt.output[0],c=closeReceipt.output?.[0],p=read(facts.productBound,'SPECIAL_PRODUCT_BINDING'),s=read(facts.step01,'SPECIAL_CASE_REQUIRED'),parse=read(facts.parse,'SPECIAL_PARSE_REQUIRED');
 need(product(p),'SPECIAL_PRODUCT_BINDING');
 need(closeReceipt.success===true&&closeReceipt.output?.length===1&&c?.status==='CLOSED'&&product(c.product)&&c.normalCloseRequested===true&&c.forceUsed===false&&Array.isArray(c.remaining)&&c.remaining.length===0,'SPECIAL_REAL_NORMAL_CLOSE_REQUIRED');
 need(a.status==='READ_ONLY_ADMISSION_PASS'&&a.run===RUN&&a.output?.path===OUTPUT&&a.output.exists===false&&Array.isArray(a.processes)&&a.processes.length===0&&a.network?.length>0&&a.network.every(n=>n.Status==='Disconnected'),'SPECIAL_ADMISSION_SCOPE');
 const context=a.context;need(context?.identity===p.identity&&context.session===1&&context.elevated===false&&context.apartment==='STA'&&context.psVersion?.startsWith('5.1.')&&context.effectivePolicy==='Restricted'&&context.processPolicy===null&&context.scopes?.length===5&&context.scopes.every(r=>r.policy==='Undefined')&&new Set(context.scopes.map(r=>r.scope)).size===5,'SPECIAL_ADMISSION_CONTEXT');
 need(a.directories?.length===86&&a.additionalDirectories?.length===9,'SPECIAL_DIRECTORY_COUNT');
 need(a.directories.every(d=>d.idMatch===true&&d.sddlMatch===true),'SPECIAL_DIRECTORY_ADMISSION_MATCH');
 const dirs=[...a.directories,...a.additionalDirectories];unique(dirs,'path','SPECIAL_DIRECTORY_DUPLICATE');for(const d of dirs)need(typeof d.sddl==='string'&&d.sddl&&/0x[a-f0-9]{32}/iu.test(d.id),'SPECIAL_DIRECTORY_BASELINE');
 need(a.protectedFiles?.length===12&&a.installPins?.length===5,'SPECIAL_PIN_COUNT');
 for(const [rows,label]of [[a.protectedFiles,'PROTECTED'],[a.installPins,'INSTALL']]){unique(rows,'path','SPECIAL_'+label+'_PIN_DUPLICATE');for(const r of rows)pin(r,'SPECIAL_'+label+'_PIN');}
 need(a.installPins.every(r=>r.path.toLowerCase().startsWith((INSTALL+'\\').toLowerCase())),'SPECIAL_INSTALL_PIN_SCOPE');
 need(a.preservedCases?.length===3&&a.preservedCases.map(r=>r.files?.length).join(',')==='31,13,34','SPECIAL_OLD_CASE_COUNTS');unique(a.preservedCases,'source','SPECIAL_OLD_CASE_DUPLICATE');
 for(const old of a.preservedCases){need(old.pass===true&&old.source!==CASE,'SPECIAL_OLD_CASE_SCOPE');unique(old.files,'relativePath','SPECIAL_OLD_CASE_FILESET');for(const f of old.files)need(typeof f.relativePath==='string'&&!f.relativePath.split(/[\\/]/u).some(x=>!x||x==='.'||x==='..'||x.includes(':'))&&Number.isSafeInteger(f.bytes)&&f.bytes>=0&&/^[a-f0-9]{64}$/u.test(f.sha256)&&f.match===true,'SPECIAL_OLD_CASE_PIN');}
 need(s.status==='PASS'&&s.workspace?.workspaceId===ID&&s.workspace.caseRoot===CASE&&s.workspace.publishRoot===OUTPUT+'\\positive\\02_Agent脱敏材料'&&product(s.product)&&s.materials?.length===1&&s.receiptCount===1,'SPECIAL_CASE_BINDING');
 const material=s.materials[0];need(material.sourceBytes===212&&material.storedBytes===212&&material.sourceSha256===material.storedSha256&&/^[a-f0-9]{64}$/u.test(material.sourceSha256)&&/\.txt$/iu.test(material.sourcePath)&&material.storedPath?.startsWith(CASE+'\\'),'SPECIAL_ONE_TXT_ORIGINAL');
 need(parse.status==='PASS'&&parse.workspaceId===ID&&parse.materialId===material.materialId&&parse.sourceSha256===material.sourceSha256&&parse.noOCR===true&&parse.finalEngine==='markitdown','SPECIAL_PARSE_BINDING');
 read(facts.launchIntent,'SPECIAL_LAUNCH_INTENT_REQUIRED');
 need(Buffer.isBuffer(facts.outputInitializer)&&facts.outputInitializer.length===209&&sha(facts.outputInitializer)===INITIALIZER_SHA,'SPECIAL_OUTPUT_INITIALIZER_ORIGINAL_BYTES');
 const initializer=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(facts.outputInitializer));
 need(Object.keys(initializer).sort().join(',')==='epochId,protocol,resourceKeys,rootRole,schemaVersion,workspaceId'&&initializer.schemaVersion===2&&initializer.protocol==='wb05-activation-v2'&&initializer.workspaceId===ID&&initializer.epochId==='e80edad4-188f-4dd3-acc9-34e32773da6f'&&initializer.rootRole==='publication'&&Array.isArray(initializer.resourceKeys)&&initializer.resourceKeys.length===1&&initializer.resourceKeys[0]==='publication','SPECIAL_OUTPUT_INITIALIZER_SCHEMA');
 need(Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(initializer).sort(([a],[b])=>a.localeCompare(b))))).equals(facts.outputInitializer),'SPECIAL_OUTPUT_INITIALIZER_CANONICAL');
 need(s.workspace.manifestPath===CASE+'\\00_任务配置\\versions\\00000001.json'&&/^[a-f0-9]{64}$/u.test(s.workspace.manifestSha256),'SPECIAL_OUTPUT_INITIALIZER_CASE_MANIFEST');
 const outputInitializer={classification:'INITIALIZATION_MARKER_ONLY',relativePath:INITIALIZER_RELATIVE,path:OUTPUT+'\\'+INITIALIZER_RELATIVE.replaceAll('/','\\'),bytes:209,sha256:INITIALIZER_SHA,format:initializer,caseManifest:{path:s.workspace.manifestPath,sha256:s.workspace.manifestSha256}};
 const names={admission:'bridge-basic-admission.json',normalClose:'bridge-basic-normal-close.json',productBound:'product-bound.json',step01:'step01-materials.json',parse:'parse-proof.json',launchIntent:'product-launch.intent.json'};
 return {schemaVersion:2,closeoutRevision:'02',kind:'WB08_STEP03_SPECIAL_CLOSEOUT_BINDING',run:RUN,workspaceId:ID,runDir:GUEST,caseRoot:CASE,outputRoot:OUTPUT,outputInitializer,install:INSTALL,closeoutRoot:GUEST+'\\closeout-20261116-02',product:p,normalClose:c,normalCloseReceiptSha256:sha(facts.normalClose),admissionReceiptSha256:sha(facts.admission),admissionContext:context,directories:dirs.map(({path,id,sddl})=>({path,id,sddl})),protectedFiles:a.protectedFiles,installPins:a.installPins,preservedCases:a.preservedCases,materials:[material],hostEvidence:Object.entries(names).map(([key,name])=>({name,bytes:Buffer.byteLength(facts[key]),sha256:sha(facts[key])})),allowProductStart:false,allowBusinessReplay:false,fullR4Allowed:false,step04Allowed:false,step03PassClaimed:false,businessResult:'NOT_ASSERTED_BY_COLLECTION'};
}
export function prepareCloseout({baseRoot,artifactRoot,repo=fileURLToPath(new URL('../../../',import.meta.url))}={}){
 baseRoot=path.resolve(baseRoot??path.join(repo,'artifacts/WB-08/step03-chain-20261116/check-01'));
 artifactRoot=path.resolve(artifactRoot??path.join(baseRoot,'closeout-preparation-02'));
 const names={admission:'bridge-basic-admission.json',normalClose:'bridge-basic-normal-close.json',productBound:'product-bound.json',step01:'step01-materials.json',parse:'parse-proof.json',launchIntent:'product-launch-intent.json',outputInitializer:'publication-format.v2.original.json'},facts={};
 need(fs.existsSync(path.join(baseRoot,names.normalClose)),'SPECIAL_NORMAL_CLOSE_REQUIRED');
 for(const [key,name]of Object.entries(names))facts[key]=fs.readFileSync(path.join(baseRoot,name));
 const binding=buildCloseoutBinding(facts),bytes=json(binding),template=fs.readFileSync(path.join(repo,'tools/wb08/step03-special/closeout.ps1'),'utf8');
 need(template.split('__BINDING_SHA256__').length===2,'SPECIAL_COLLECTOR_SENTINEL');
 const script=Buffer.from(template.replace('__BINDING_SHA256__',sha(bytes))),scriptPath=binding.closeoutRoot+'\\closeout.ps1',bindingPath=binding.closeoutRoot+'\\closeout-binding.json';
 const plain="$parent=Get-Item -LiteralPath $root -Force;while($parent){if($parent.Attributes-band[IO.FileAttributes]::ReparsePoint){throw 'SPECIAL_STAGE_REPARSE'};$parent=$parent.Parent};";
 const create=Buffer.from("$ErrorActionPreference='Stop';$root="+q(binding.closeoutRoot)+";if(Test-Path -LiteralPath $root){throw 'SPECIAL_FRESH_CLOSEOUT_ROOT_REQUIRED'};$root=[IO.Path]::GetDirectoryName($root);"+plain+"$null=New-Item -ItemType Directory -Path "+q(binding.closeoutRoot)+" -ErrorAction Stop;[ordered]@{status='FRESH_CLOSEOUT_ROOT_CREATED';path="+q(binding.closeoutRoot)+";businessAction=$false}\n");
 const command=Buffer.from("$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$root="+q(binding.closeoutRoot)+";"+plain+
   "function Hash-CloseoutBytes([byte[]]$b){$h=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($h.ComputeHash($b))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}};"+
   "$members=@(Get-ChildItem -LiteralPath $root -Force);if($members.Count-ne2-or@($members|Where-Object{$_.PSIsContainer-or($_.Attributes-band[IO.FileAttributes]::ReparsePoint)-or$_.Name-cnotin@('closeout.ps1','closeout-binding.json')}).Count){throw 'SPECIAL_FRESH_TWO_FILE_STAGE_REQUIRED'};"+
   "foreach($r in @(@{path="+q(bindingPath)+";size="+bytes.length+";sha="+q(sha(bytes))+"},@{path="+q(scriptPath)+";size="+script.length+";sha="+q(sha(script))+"})){$v=[IO.File]::ReadAllBytes($r.path);if($v.Length-ne$r.size-or(Hash-CloseoutBytes $v)-cne$r.sha){throw 'SPECIAL_STAGE_SHA'}};"+
   "$b=[IO.File]::ReadAllBytes("+q(scriptPath)+");if((Hash-CloseoutBytes $b)-cne"+q(sha(script))+"){throw 'SPECIAL_COLLECTOR_CHANGED'};& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($b))) -BindingPath "+q(bindingPath)+"\n");
 need(!fs.existsSync(artifactRoot),'SPECIAL_FRESH_HOST_PREPARATION_REQUIRED');fs.mkdirSync(artifactRoot);
 for(const [name,data]of [['closeout-binding.json',bytes],['closeout.ps1',script],['create-stage-root.ps1',create],['run-collector.ps1',command]])fs.writeFileSync(path.join(artifactRoot,name),data,{flag:'wx'});
 const report={status:'PREPARED_NOT_EXECUTED',run:RUN,workspaceId:ID,artifactRoot,guestRoot:binding.closeoutRoot,guestZip:binding.closeoutRoot+'\\step03-special-evidence-20261116.zip',guestResult:binding.closeoutRoot+'\\result.json',bindingSha256:sha(bytes),collectorSha256:sha(script),createCommandSha256:sha(create),commandSha256:sha(command),transferFiles:[{name:'closeout-binding.json',bytes:bytes.length,sha256:sha(bytes)},{name:'closeout.ps1',bytes:script.length,sha256:sha(script)}],directories:95,protectedFiles:12,oldCaseFiles:78,installPins:5,vmActions:0,step03PassClaimed:false};
 fs.writeFileSync(path.join(artifactRoot,'preparation.json'),json(report),{flag:'wx'});return report;
}
if(process.argv[1]&&fs.existsSync(process.argv[1])&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))){if(process.argv.length!==2)throw Error('NO_ARGUMENTS');console.log(JSON.stringify(prepareCloseout()));}

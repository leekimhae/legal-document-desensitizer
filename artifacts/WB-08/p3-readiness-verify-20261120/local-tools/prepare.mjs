import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

export const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export const run='p3-readiness-verify-20261120-01';
export const p3Commit='076f750e27ec5cbffcd803d68dbae7ca3d2d1c0b';
export const guestRoot=String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p3-readiness-verify-20261120-01`;
export const outputRoot=String.raw`C:\Users\小李\Desktop\WB08只读验证-P3-20261120-01`;
const networkRoot=String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p3-verify-network-precheck-20261120-01`;
const networkTask='WB08-P3-VERIFY-NETWORK-20261120-01';
export const required=['config.json','diagnose.ps1','initial-readiness-p3.ps1','readiness.ps1','driver.mjs',
 'prepare.mjs','transport.mjs','query-pin.cs','window-metadata.cs'];
export const sourceBytePins=Object.freeze({
 'readiness.ps1':'6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850',
 'initial-readiness-p3.ps1':'79ce2839fedad1af3bafdf840994a5c66d8992aa45d0c1dd28e918c8e4d60d67',
 'query-pin.cs':'040b9a2b25cb45360db46aac83a2b124b7018e6f308ea11fe65c6e0a4ee34830',
 'window-metadata.cs':'4461e8efc27a9b7b09fb50f993196e31dfa75da63f9df1c7397bb82b19ae33ac',
});
export const flatEvidencePaths=Object.freeze(['paths.json','collector.ps1','probe.ps1','manifest.json','stage-meta.json','measurement.claim.json','result.json','result-meta.json','task.xml','cleanup.json'].map(name=>String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-protection-paths-20261117-01-`+name));
// P2-01 failed admission; the user confirmed its output was never created, so it is not old evidence.
export const protectedRoots=Object.freeze([
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\results\full17-20261116-01`,
 String.raw`C:\Users\小李\Desktop\WB08虚拟机输出-R4-20261113-第17次`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-01`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-02`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-retry-network-precheck-20261117-02`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-03`,
 String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261117-03`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-third-network-precheck-20261117-03`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\source-availability-20261117-01`,
 String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261117-02`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-fourth-network-precheck-20261117-04`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-04`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-fifth-network-precheck-20261117-05`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-05`,
 String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261117-05`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-sixth-network-precheck-20261118-06`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261118-06`,
 String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261118-06`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-metadata-timing-20261118-01`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-seventh-network-precheck-20261118-07`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261118-07`,
 String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261118-07`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-refresh-measurement-20261118-01`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-eighth-network-precheck-20261118-08`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261118-08`,
 String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261118-08`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-baseline-measurement-20261118-01`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-ninth-network-precheck-20261119-09`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261119-09`,
 String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261119-09`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-getowner-measurement-20261119-01`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-tenth-network-precheck-20261119-10`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261119-10`,
 String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261119-10`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-snapshot-measurement-20261119-02`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-snapshot-measurement-20261119-03`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-eleventh-network-precheck-20261119-11`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261119-11`,
 String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261119-11`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-twelfth-network-precheck-20261119-12`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261119-12`,
 String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261119-12`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-exit-measurement-20261119-01`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-exit-measurement-20261119-02`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-exit-measurement-20261119-03`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-thirteenth-network-precheck-20261119-13`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261119-13`,
 String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261119-13`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-fourteenth-network-precheck-20261120-14`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261120-14`,
 String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261120-14`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-fifteenth-network-precheck-20261120-15`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261120-15`,
 String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261120-15`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-sixteenth-network-precheck-20261120-16`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261120-16`,
 String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261120-16`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-seventeenth-network-precheck-20261120-17`,
 String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261120-17`,
 String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261120-17`,
 networkRoot,
]);
const fail=code=>{throw Error(code);};
export function assertFlatEvidencePins(pins){
 if(!Array.isArray(pins)||pins.length!==flatEvidencePaths.length)fail('P3_FLAT_EVIDENCE_SCHEMA');
 for(const [index,pin] of pins.entries())if(!pin||typeof pin!=='object'||Array.isArray(pin)||Object.keys(pin).sort().join(',')!=='bytes,path,sha256'||pin.path!==flatEvidencePaths[index]||!Number.isSafeInteger(pin.bytes)||pin.bytes<0||typeof pin.sha256!=='string'||!/^[a-f0-9]{64}$/u.test(pin.sha256))fail('P3_FLAT_EVIDENCE_SCHEMA');
}
function scope(config){
 if(!config||config.kind!=='WB08_P3_READINESS_VERIFICATION'||config.run!==run||config.budget?.maxStarts!==1||config.budget?.maxSamples!==1||config.guestRoot!==guestRoot||config.outputRoot!==outputRoot||config.install!==String.raw`C:\PaddleCandidate-05\CaseRedactor-Paddle`||config.account!==String.raw`DESKTOP-NTBK127\小李`||config.session!==1||config.maxWaitSeconds!==30||config.installPins?.length!==5||config.protection?.directories?.length!==197||config.protection?.files?.length!==651||!isDeepStrictEqual(config.protection?.additionalRoots,[...protectedRoots])||Object.hasOwn(config,'recorder'))fail('P3_SCOPE');
 assertFlatEvidencePins(config.protection.flatEvidenceFiles);
}
export function assertDispatchProof({authorization,deployment,network,networkSha256,cleanup,xmlSha256,preDispatch,manifest},config,report,task,mode){
 scope(config);
 if(!['stage','run'].includes(mode)||authorization?.run!==run||authorization.manifestSha256!==report.manifestSha256||authorization.approvedSingleDiagnostic!==true||authorization.notR18!==true||authorization.p3Authorized!==true||authorization.maxStarts!==1||authorization.maxSamples!==1||authorization.vmwareCable?.disconnected!==true||!['USER_CONFIRMED_THIS_TURN','VMWARE_DEVICE_MENU'].includes(authorization.vmwareCable.source))fail('P3_DISPATCH_AUTHORIZATION');
 if(deployment?.run!==run||deployment.manifestSha256!==report.manifestSha256||deployment.networkSha256!==networkSha256||!/^[a-f0-9]{64}$/u.test(networkSha256)||deployment.guestRoot!==guestRoot||deployment.outputRoot!==outputRoot||deployment.protectionPaths!==914||deployment.p3Commit!==p3Commit||deployment.flatEvidenceFiles!==10)fail('P3_DEPLOYMENT_PROOF');
 const members=Array.isArray(manifest?.files)?manifest.files.filter(row=>row?.name!=='config.json'):[];
 if(manifest?.run!==run||members.length!==required.length-1||!Array.isArray(deployment.sourcePins)||deployment.sourcePins.length!==members.length||!members.every((row,i)=>row?.name===deployment.sourcePins[i]?.name&&row?.sha256===deployment.sourcePins[i]?.sha256))fail('P3_DEPLOYMENT_MEMBER_PINS');
 if(network?.kind!=='WB08_P3_VERIFY_NETWORK_PREREQUISITE'||network.run!==run||network.status!=='P3_VERIFY_OFFLINE_CONTEXT_PASS'||network.productStarts!==0||network.uiaSamples!==0||network.networkChanged!==false||network.diagnosticGuestRootExists!==false||network.outputRootExists!==false||network.error!==null||!Array.isArray(network.candidateProcesses)||network.candidateProcesses.length)fail('P3_NETWORK_PROOF');
 if(!Array.isArray(network.network)||network.network.filter(row=>row?.name==='Ethernet0').length!==1||!network.network.every(row=>row?.status==='Disconnected'))fail('P3_NETWORK_DISCONNECTED_REQUIRED');
 const context=network.context;
 if(context?.identity!==config.account||context.session!==config.session||context.elevated!==false||typeof context.psVersion!=='string'||!context.psVersion.startsWith('5.1.')||context.apartment!=='STA'||context.effectivePolicy!=='Restricted'||context.processPolicy!==null)fail('P3_NETWORK_CONTEXT_REQUIRED');
 const scopes=['CurrentUser','LocalMachine','MachinePolicy','Process','UserPolicy'];
 if(!Array.isArray(context.scopes)||!isDeepStrictEqual(context.scopes.map(row=>row?.scope).sort(),scopes)||!context.scopes.every(row=>row?.policy==='Undefined'))fail('P3_NETWORK_POLICY_REQUIRED');
 if(!isDeepStrictEqual(network.flatEvidenceFiles,config.protection.flatEvidenceFiles))fail('P3_NETWORK_EVIDENCE_PINS');
 if(cleanup?.task!==networkTask||cleanup.remaining!==false||cleanup.forceUsed!==false||cleanup.productStarts!==0||cleanup.uiaSamples!==0||!/^[a-f0-9]{64}$/u.test(xmlSha256)||cleanup.xmlSha256!==xmlSha256)fail('P3_NETWORK_CLEANUP_PROOF');
 if(mode==='run'&&(preDispatch?.run!==run||preDispatch.manifestSha256!==report.manifestSha256||preDispatch.task!==task.taskName||preDispatch.taskArgumentSha256!==digest(Buffer.from(task.argument,'utf8'))||preDispatch.hostOldFrozen!==true||preDispatch.networkFrozen!==true))fail('P3_PRE_DISPATCH_PROOF');
}
function plain(file){const stat=fs.lstatSync(file);if(stat.isSymbolicLink()||!stat.isFile())fail('P3_NOT_PLAIN_FILE');return stat;}
export function diagnosticInputs({config,sources}){
 scope(config);
 const inputs=new Map([['config.json',Buffer.from(JSON.stringify(config,null,2)+'\n')]]);
 for(const item of sources){
  if(item.name==='manifest.json'||inputs.has(item.name))fail('P3_LABEL_COLLISION');
  if(!required.includes(item.name))fail('P3_CLOSURE_INCOMPLETE');
  plain(item.source);inputs.set(item.name,fs.readFileSync(item.source));
 }
 if(required.some(name=>!inputs.has(name)))fail('P3_CLOSURE_INCOMPLETE');
 const files=required.map(name=>{const bytes=inputs.get(name);const sha256=digest(bytes);assertSourcePin(name,sha256);return {name,bytes:bytes.length,sha256};});
 const manifestBytes=Buffer.from(JSON.stringify({schemaVersion:1,kind:'WB08_P3_TOOL_MANIFEST',run:config.run,files},null,2)+'\n');
 return {inputs,manifestBytes};
}
function assertSourcePin(name,sha256){
 if(Object.hasOwn(sourceBytePins,name)&&sourceBytePins[name]!==sha256)fail('P3_INPUT_PIN '+name);
}
export function writeDiagnostic({root,config,sources}){
 if(fs.existsSync(root))fail('P3_ROOT_COLLISION');
 const {inputs,manifestBytes}=diagnosticInputs({config,sources});
 fs.mkdirSync(path.dirname(root),{recursive:true});
 fs.mkdirSync(root);
 for(const [name,bytes] of inputs)fs.writeFileSync(path.join(root,name),bytes,{flag:'wx'});
 fs.writeFileSync(path.join(root,'manifest.json'),manifestBytes,{flag:'wx'});
 return verifyClosure(root);
}
export function verifyClosure(root){
 plain(path.join(root,'manifest.json'));const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'));
 if(manifest.schemaVersion!==1||manifest.kind!=='WB08_P3_TOOL_MANIFEST'||manifest.run!==run||!Array.isArray(manifest.files)||manifest.files.length!==required.length)fail('P3_MANIFEST');
 const names=new Set();for(const row of manifest.files){
  if(!required.includes(row.name)||names.has(row.name.toLowerCase()))fail('P3_LABEL_COLLISION');names.add(row.name.toLowerCase());
  if(!Number.isSafeInteger(row.bytes)||row.bytes<0||!/^[a-f0-9]{64}$/u.test(row.sha256))fail('P3_MANIFEST_PIN');
  assertSourcePin(row.name,row.sha256);
  const file=path.join(root,row.name);if(!fs.existsSync(file))fail('MISSING_TOOL '+row.name);plain(file);
  const bytes=fs.readFileSync(file);if(bytes.length!==row.bytes||digest(bytes)!==row.sha256)fail('TOOL_SHA_DIFFERS '+row.name);
 }
 if(fs.readdirSync(root).some(name=>!required.includes(name)&&name!=='manifest.json'))fail('P3_UNLISTED_TOOL');
 const config=JSON.parse(fs.readFileSync(path.join(root,'config.json'),'utf8'));scope(config);if(config.run!==manifest.run)fail('P3_SCOPE');
 return {kind:'WB08_P3_HOST_PREFLIGHT',run:config.run,files:manifest.files.length,manifestSha256:digest(fs.readFileSync(path.join(root,'manifest.json'))),vmActions:0};
}
export function snapshotTrees(roots){
 const directories=[],files=[];
 function visit(dir){
  const stat=fs.lstatSync(dir);if(stat.isSymbolicLink()||!stat.isDirectory())fail('P3_OLD_ROOT_NOT_PLAIN');
  directories.push({path:dir,id:String(stat.ino),birthtimeMs:stat.birthtimeMs,mode:stat.mode});
  for(const entry of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
   const file=path.join(dir,entry.name);if(entry.isSymbolicLink())fail('P3_OLD_REPARSE');if(entry.isDirectory()){visit(file);continue;}
   const st=plain(file),bytes=fs.readFileSync(file);files.push({path:file,id:String(st.ino),bytes:bytes.length,sha256:digest(bytes),mtimeMs:st.mtimeMs,mode:st.mode});
  }
 }
 for(const root of [...new Set(roots.map(item=>path.resolve(item)))].sort())visit(root);
 return {kind:'WB08_P3_OLD_HOST_FINGERPRINTS',roots:roots.map(item=>path.resolve(item)),directories,files};
}
export function taskCommand(config,manifestSha,runnerSha){
 scope(config);if(!/^[a-f0-9]{64}$/u.test(manifestSha)||!/^[a-f0-9]{64}$/u.test(runnerSha))fail('P3_TASK_PIN');
 const q=value=>"'"+value.replaceAll("'","''")+"'",taskName='WB08-'+config.run.toUpperCase();
 const bootstrap="$ErrorActionPreference='Stop';$r="+q(config.guestRoot)+";foreach($v in @(@('manifest.json',"+q(manifestSha)+"),@('diagnose.ps1',"+q(runnerSha)+"))){if((Get-FileHash -LiteralPath (Join-Path $r $v[0]) -Algorithm SHA256).Hash.ToLowerInvariant()-cne$v[1]){throw 'P3_BOOTSTRAP_SHA'}};& ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $r 'diagnose.ps1'),[Text.Encoding]::UTF8))) -Root $r";
 const encoded=Buffer.from(bootstrap,'utf16le').toString('base64');if(encoded.length>=7000)fail('P3_COMMAND_TOO_LONG');
 const argument='-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand '+encoded;
 const script="$ErrorActionPreference='Stop';$n="+q(taskName)+";if(Get-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue){throw 'P3_TASK_COLLISION'};$a=New-ScheduledTaskAction -Execute 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' -Argument "+q(argument)+";$p=New-ScheduledTaskPrincipal -UserId 'DESKTOP-NTBK127\\小李' -LogonType Interactive -RunLevel Limited;$null=Register-ScheduledTask -TaskName $n -Action $a -Principal $p;Start-ScheduledTask -TaskName $n;[ordered]@{status='P3_TASK_STARTED';task=$n;productStartBudget=1;sampleBudget=1}|ConvertTo-Json -Compress";
 return {taskName,bootstrap,argument,script};
}
export const returnNames=['result.json','before.json','anchor.json','sample.json','after.json','start.claim.json','sample.claim.json','close-proof.json'];
export function assertCloseProof(result,receipts){
 const close=result?.close;
 if(result?.run!==run||result.kind!=='WB08_P3_READINESS_VERIFICATION_RESULT'||result.cleanup?.verified!==true||
    result.starts!==1||![0,1].includes(result.samples)||!isDeepStrictEqual(receipts?.close,close)||
    close?.status!=='CLOSED'||close.forceUsed!==false||close.normalCloseRequested!==true||close.closeCalls!==1||
    close.anchor?.windowClass!=='Chrome_WidgetWin_1'||close.anchor?.session!==1||
    close.remainingChecked!==true||!Array.isArray(close.remaining)||close.remaining.length||close.error!==null)fail('P3_CLOSE_NOT_PROVEN');
 const proof=close.exitProof,utc=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}Z$/u;
 if(!Number.isSafeInteger(close.anchor.mainPid)||close.anchor.mainPid<=0||proof?.checked!==true||proof.exited!==true||proof.pid!==close.anchor.mainPid||proof.startedUtc!==close.anchor.startedUtc||proof.source!=='GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE'||!utc.test(proof.startedUtc)||!utc.test(proof.exitUtc)||!Number.isFinite(Date.parse(proof.exitUtc))||proof.exitUtc<proof.startedUtc)fail('P3_CLOSE_NOT_PROVEN');
}
export function planCollection(inventory){
 if(inventory.kind!=='WB08_P3_RETURN_INVENTORY'||inventory.run!==run||!Array.isArray(inventory.files)||inventory.files.length!==returnNames.length)fail('P3_RETURN_INVENTORY');
 const seen=new Set();for(const row of inventory.files){
  if(!returnNames.includes(row.name)||seen.has(row.name)||typeof row.exists!=='boolean')fail('P3_RETURN_INVENTORY');seen.add(row.name);
  if(row.exists&&(!Number.isSafeInteger(row.bytes)||row.bytes<0||!/^[a-f0-9]{64}$/u.test(row.sha256)))fail('P3_RETURN_PIN');
 }
 return {available:inventory.files.filter(row=>row.exists),missing:inventory.files.filter(row=>!row.exists).map(row=>row.name)};
}
export function receivePinned({directory,file,row}){
 if(!returnNames.includes(row.name))fail('P3_RETURN_NAME');plain(file);const bytes=fs.readFileSync(file);
 if(bytes.length!==row.bytes||digest(bytes)!==row.sha256)fail('P3_RETURN_SHA');
 fs.mkdirSync(directory,{recursive:true});const target=path.join(directory,row.name);
 if(fs.existsSync(target)){plain(target);const existing=fs.readFileSync(target);if(existing.length!==row.bytes||digest(existing)!==row.sha256)fail('P3_RECEIVED_COLLISION');return 'VERIFIED_EXISTING';}
 fs.copyFileSync(file,target,fs.constants.COPYFILE_EXCL);return 'COPIED';
}
export function cleanupCommand(config,task){
 scope(config);const argumentSha=digest(Buffer.from(task.argument,'utf8'));
 return rootTaskCleanupScript(task.taskName,argumentSha,config.guestRoot)+";[ordered]@{status='P3_TASK_REMOVED';remaining=$false;forceUsed=$false;xmlSha256=$xmlSha}|ConvertTo-Json -Compress";
}
export function rootTaskCleanupScript(taskName,argumentSha,root){
 if(!/^[a-f0-9]{64}$/u.test(argumentSha)||!((taskName==='WB08-'+run.toUpperCase()&&root===guestRoot)||(taskName===networkTask&&root===networkRoot)))fail('P3_CLEANUP_BINDING');
 const q=value=>"'"+value.replaceAll("'","''")+"'";
 return "$ErrorActionPreference='Stop';$n="+q(taskName)+";$t=Get-ScheduledTask -TaskName $n -TaskPath '\\' -ErrorAction Stop;$i=Get-ScheduledTaskInfo -TaskName $n -TaskPath '\\' -ErrorAction Stop;$h=[Security.Cryptography.SHA256]::Create();try{$aSha=([BitConverter]::ToString($h.ComputeHash([Text.Encoding]::UTF8.GetBytes($t.Actions[0].Arguments)))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()};if($t.TaskName-cne$n-or$t.TaskPath-cne'\\'-or$t.State-ne'Ready'-or$i.LastTaskResult-ne0-or$t.Principal.RunLevel-ne'Limited'-or$t.Principal.LogonType-ne'Interactive'-or$t.Principal.UserId-notin@('DESKTOP-NTBK127\\小李','小李','S-1-5-21-2495684262-3924623351-999977332-1001')-or$t.Actions.Count-ne1-or$t.Actions[0].Execute-ine'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'-or$aSha-cne"+q(argumentSha)+"){throw 'P3_CLEANUP_BINDING'};$xml=Export-ScheduledTask -TaskName $n -TaskPath '\\' -ErrorAction Stop;$p="+q(root+'\\task.xml')+";$b=[Text.UTF8Encoding]::new($false).GetBytes($xml);$h=[Security.Cryptography.SHA256]::Create();try{$xmlSha=([BitConverter]::ToString($h.ComputeHash($b))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()};$s=[IO.File]::Open($p,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$s.Write($b,0,$b.Length);$s.Flush($true)}finally{$s.Dispose()};if((Get-FileHash -LiteralPath $p -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()-cne$xmlSha){throw 'P3_CLEANUP_XML_PIN'};Unregister-ScheduledTask -TaskName $n -TaskPath '\\' -Confirm:$false -ErrorAction Stop;$remaining=@(Get-ScheduledTask -TaskPath '\\' -ErrorAction Stop|Where-Object{$_.TaskName-ceq$n-and$_.TaskPath-ceq'\\'});if($remaining.Count-ne0){throw 'P3_CLEANUP_TASK_REMAINING'}";
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const wb08 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const root = path.join(wb08, 'p3-readiness-verify-20261120');
  const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  const save = (name, value) => fs.writeFileSync(path.join(root, name), JSON.stringify(value, null, 2) + '\n', {flag:'wx'});
  const prior = path.join(wb08, 'p2-seventeenth-20261120');
  const old = read(path.join(prior, 'host-protection-before.json'));
  const networkRoot = path.join(root, 'network-prerequisite');
  const roots = [...new Set([
    ...old.inventory.trees.map(row => row.root),
    prior,
    ...['01', '02', '03'].map(n => path.join(wb08, 'p2-exit-measurement-20261119-' + n)),
  ].map(p => fs.realpathSync(p)))].sort();
  const oldFiles = fs.readdirSync(wb08)
    .filter(name => /^p2-(?:protection-paths|protection-list-fix|fifth|metadata-projection)-20261117-01-/u.test(name))
    .sort().map(name => path.join(wb08, name));
  for (const {file} of old.inventory.evidence) assert.ok(oldFiles.includes(file), `Missing prior protection file ${file}`);
  function treeSummary(root) {
    const tree = snapshotTrees([root]);
    return {root, directories:tree.directories.length, files:tree.files.length, sha256:digest(JSON.stringify(tree))};
  }
  function snapshot() {
    const trees = roots.map(treeSummary);
    const evidence = oldFiles.map(file => {
      const st = fs.lstatSync(file);
      assert.ok(st.isFile() && !st.isSymbolicLink(), file);
      return {file, id:String(st.ino), bytes:st.size, mtimeMs:st.mtimeMs, mode:st.mode, sha256:digest(fs.readFileSync(file))};
    });
    return {utc:new Date().toISOString(),run,inventory:{trees,evidence},counts:{
      roots:trees.length,
      directories:trees.reduce((sum, item) => sum + item.directories, 0),
      files:trees.reduce((sum, item) => sum + item.files, 0),
      flatEvidence:evidence.length,
    },network:treeSummary(networkRoot)};
  }
  function closure() {
    const tools = path.join(root, run, 'tools');
    const report = verifyClosure(tools);
    assert.equal(report.files, required.length);
    return {tools,report};
  }
  function parserReceipt(tools, manifest, task, config) {
    const scripts = manifest.files.filter(row => row.name.endsWith('.ps1')).map(({name}) => ({name,text:fs.readFileSync(path.join(tools,name), 'utf8')}));
    scripts.push({name:'bootstrap',text:task.bootstrap},{name:'dispatch',text:task.script},{name:'cleanup',text:cleanupCommand(config,task)});
    const parse = `$ErrorActionPreference='Stop';[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$rows=[Console]::In.ReadToEnd()|ConvertFrom-Json;$parsed=@(foreach($item in $rows){$t=$null;$e=$null;$null=[Management.Automation.Language.Parser]::ParseInput($item.text,[ref]$t,[ref]$e);[ordered]@{name=$item.name;parseErrors=$e.Count}});[ordered]@{powershell=$PSVersionTable.PSVersion.ToString();scripts=$parsed}|ConvertTo-Json -Depth 5`;
    const parsed = spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(parse,'utf16le').toString('base64')],{input:JSON.stringify(scripts),encoding:'utf8',windowsHide:true,timeout:15000});
    assert.equal(parsed.status,0,parsed.stderr);
    const result = JSON.parse(parsed.stdout.replace(/^\uFEFF/u,''));
    assert.match(result.powershell,/^5\.1\./u);
    assert.deepEqual(result.scripts.map(row => row.name),scripts.map(row => row.name));
    assert.ok(result.scripts.every(row => row.parseErrors === 0));
    return result;
  }
  const mode = process.argv[2];
  const baseline = 'host-protection-before.json';
  const later = 'host-protection-after.json';
  if (mode === 'snapshot-before' || mode === 'snapshot-after') {
    const data = snapshot();
    save(mode === 'snapshot-before' ? baseline : later, data);
    console.log(JSON.stringify({mode,...data.counts,networkFiles:data.network.files}));
  } else if (mode === 'verify-closure') {
    console.log(JSON.stringify(closure().report));
  } else if (mode === 'verify-pre-dispatch') {
    const {tools,report} = closure();
    const manifest = read(path.join(tools,'manifest.json'));
    const config = read(path.join(tools,'config.json'));
    const task = taskCommand(config, report.manifestSha256, manifest.files.find(row => row.name === 'diagnose.ps1').sha256);
    assert.equal(task.taskName,'WB08-P3-READINESS-VERIFY-20261120-01');
    const parser = parserReceipt(tools,manifest,task,config);
    const before = read(path.join(root, baseline));
    const current = snapshot();
    assert.deepEqual(current.inventory,before.inventory,'P3_HOST_OLD_PROTECTION_DRIFT');
    assert.deepEqual(current.network,before.network,'P3_NETWORK_MIRROR_DRIFT');
    const proof = {run,manifestSha256:report.manifestSha256,task:task.taskName,taskArgumentSha256:digest(task.argument),
      hostOldFrozen:true,networkFrozen:true,hostOld:{status:'HOST_OLD_PROTECTION_PASS',...current.counts},network:current.network,parser,utc:new Date().toISOString()};
    save('host-pre-dispatch.json',proof);
    console.log(JSON.stringify(proof));
  } else if (mode === 'compare-snapshots') {
    const before = read(path.join(root, baseline));
    const after = read(path.join(root, later));
    assert.equal(before.run,run);
    assert.equal(after.run,run);
    const hostOldFrozen = JSON.stringify(before.inventory) === JSON.stringify(after.inventory);
    const networkFrozen = JSON.stringify(before.network) === JSON.stringify(after.network);
    const comparison = {run,status:hostOldFrozen && networkFrozen ? 'HOST_OLD_PROTECTION_PASS' : 'HOST_OLD_PROTECTION_FAIL',
      hostOldFrozen,networkFrozen,counts:after.counts,network:after.network,
      beforeSha256:digest(fs.readFileSync(path.join(root,baseline))),afterSha256:digest(fs.readFileSync(path.join(root,later)))};
    save('host-protection-comparison.json',comparison);
    console.log(JSON.stringify(comparison));
    if (!hostOldFrozen || !networkFrozen) process.exitCode = 1;
  } else {
    throw Error('P3_HOST_PROTECTION_MODE');
  }
}

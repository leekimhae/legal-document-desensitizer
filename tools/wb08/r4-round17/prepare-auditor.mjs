// Explicit round-17 derivative of the frozen round-16 six-material audit.
// No product, guest connection, business action or old-directory mutation.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex'),need=(v,c)=>{if(!v)throw Error(c);};
const RUN='full17-20261116-01',TABLE_SHA='b558b833f403253656005c793c46e27d0eef7b4fabad1923422f32c4e86afbd8';
const repoDefault=fileURLToPath(new URL('../../../',import.meta.url));
export function round17AuditorSources(repo=repoDefault){
 const original=path.join(repo,'.task-work/r16-preparation-hostfix02'),tableBytes=fs.readFileSync(path.join(original,'call-table.json'));
 need(sha(tableBytes)===TABLE_SHA,'FROZEN_R16_SOURCE_TABLE_CHANGED');const table=JSON.parse(tableBytes),lineage=[];
 const read=name=>{const file='r4-full16-review/'+name,pin=table.inventory.find(row=>row.file===file),bytes=fs.readFileSync(path.join(original,file));need(pin&&pin.bytes===bytes.length&&pin.sha256===sha(bytes),'FROZEN_R16_AUDITOR_SOURCE_CHANGED:'+name);lineage.push({name,source:path.join(original,file),bytes:bytes.length,sha256:sha(bytes)});return bytes.toString('utf8');};
 let audit=read('audit-current-step03.mjs').replaceAll('full16-20261116-01',RUN).replaceAll('strict-r16','strict-r17');
 const begin=audit.indexOf(' const legacy=compatibility!==null;'),end=audit.indexOf(' const capture=json(captureBytes)',begin);need(begin>=0&&end>begin,'R17_AUDIT_HEADER_TRANSFORM');
 audit=audit.slice(0,begin)+" requireFact(compatibility===null&&snapshotManifestBytes===null,'R17_LEGACY_COMPATIBILITY_FORBIDDEN');\n const auditedRun=run,round=17;\n"+audit.slice(end);
 let a=audit.indexOf(" if(legacy&&compatibility.kind==='closed-snapshot'){");let b=audit.indexOf(' const anchor=',a);need(a>=0&&b>a,'R17_LEGACY_SNAPSHOT_TRANSFORM');audit=audit.slice(0,a)+audit.slice(b);
 a=audit.indexOf('   if(legacy){');b=audit.indexOf('   const matches=',a);need(a>=0&&b>a,'R17_LEGACY_DIRECTORY_TRANSFORM');audit=audit.slice(0,a)+audit.slice(b);
 const productChecks=` requireFact(capture.run===run,'R17_CAPTURE_RUN_REQUIRED');
 const product=proof.product,live=capture.live;
 requireFact(product&&Number.isInteger(product.mainPid)&&product.mainPid>0&&product.identity==='DESKTOP-NTBK127\\\\小李'&&product.session===1&&norm(product.exe)===norm('C:\\\\PaddleCandidate-05\\\\CaseRedactor-Paddle\\\\runtime\\\\electron\\\\electron.exe')&&norm(product.entry)===norm('C:\\\\PaddleCandidate-05\\\\CaseRedactor-Paddle\\\\start-portable.cmd')&&Number.isFinite(Date.parse(product.startedUtc)),'R17_ACTUAL_PRODUCT_BINDING');
 requireFact(live&&live.pid===product.mainPid&&live.uiPid===product.mainPid&&live.session===1&&live.identity===product.identity&&live.elevated===false&&norm(live.exe)===norm(product.exe)&&Number.isFinite(Date.parse(live.startedUtc))&&Math.abs(Date.parse(live.startedUtc)-Date.parse(product.startedUtc))<=1,'R17_CAPTURE_LIVE_PRODUCT_BINDING');
`;
 audit=audit.replace(' const workspaceId=proof.workspace?.workspaceId',productChecks+' const workspaceId=proof.workspace?.workspaceId');
 audit=audit.replace("const currentScanProof=scanValid&&!legacy?", "const currentScanProof=scanValid&&resources.scan.sequence===1&&resources.resolve.kind==='none'&&resources.policy.kind==='none'&&ledger.length===2?");
 audit=audit.replace("mode:legacy?'compatibility-audit':'strict-r17',compatibility,admissionAllowed:!legacy", "mode:'strict-r17',admissionAllowed:true");
 audit=audit.replace("epochId:format.epochId,step3Pass:false,resources", "epochId:format.epochId,product,step3Pass:false,resources");
 a=audit.indexOf("   limits:['Immutable saved bytes");b=audit.indexOf('\n}',a);need(a>=0&&b>a,'R17_LIMITS_TRANSFORM');audit=audit.slice(0,a)+"   limits:['Strict six-material round-17 saved-byte audit only.','Immutable saved bytes, not a live locked transaction or an original IPC capture.','Current-scan admission is the initial unique scan with no resolve; final resolution may have multiple fully verified generations.','Final snapshot rendering is checked by the separately pinned round-17 snapshot verifier; no release permission is inferred.']};"+audit.slice(b);
 audit=audit.replace('if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){','if(process.argv[1]&&fs.existsSync(process.argv[1])&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))){');
 need(!/\blegacy\b/u.test(audit),'R17_LEGACY_BRANCH_LEFTOVER');
 const guard=read('step03-guard.mjs');
 let capture=read('capture-review.ps1').replaceAll('R16','R17');
 capture=capture.replace('$report=[ordered]@{capturedUtc=',"$report=[ordered]@{run='"+RUN+"';live=$null;capturedUtc=");
 const insertion=`$config=Join-Path $caseRoot '00_任务配置'
foreach($file in (Read-R17CaptureDirectory $config)){
    if(!$file.PSIsContainer -and $file.Name -in @('review-salt.json','decision-generation.json')){Add-R17CaptureSource $file.FullName}
}
$liveProcess=Get-Process -Id $scope.product.mainPid -ErrorAction Stop
$report.live=[ordered]@{pid=$liveProcess.Id;uiPid=(Get-R17Main).Current.ProcessId;startedUtc=$liveProcess.StartTime.ToUniversalTime().ToString('o');exe=$liveProcess.Path;identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name;session=$liveProcess.SessionId;elevated=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)}
`;
 need(capture.includes('$report.capturedUtc='),'R17_CAPTURE_INSERTION_POINT');capture=capture.replace('$report.capturedUtc=',insertion+'$report.capturedUtc=');
 const snapshot=fs.readFileSync(path.join(repo,'tools/wb08/r4-round17/snapshot-render-template.mjs'),'utf8');
 return {files:new Map([['audit-current-step03.mjs',Buffer.from(audit)],['step03-guard.mjs',Buffer.from(guard)],['snapshot-render-verifier.mjs',Buffer.from(snapshot)],['capture-review.ps1',Buffer.from(capture)]]),lineage,run:RUN,originalTableSha256:TABLE_SHA};
}
export function prepareRound17Auditor({repo=repoDefault,destination=path.join(repoDefault,'.task-work/r17-auditor-source-01/r4-full17-review')}={}){
 need(!fs.existsSync(destination),'R17_AUDITOR_DESTINATION_EXISTS');const result=round17AuditorSources(repo);fs.mkdirSync(destination,{recursive:true});
 const files=[];for(const [name,bytes]of result.files){fs.writeFileSync(path.join(destination,name),bytes,{flag:'wx'});files.push({name,path:path.resolve(destination,name),bytes:bytes.length,sha256:sha(bytes)});}
 const manifest={schemaVersion:1,kind:'ROUND17_SIX_MATERIAL_AUDITOR_SOURCES',run:result.run,originalTableSha256:result.originalTableSha256,lineage:result.lineage,files,guestExecuted:false,businessStarted:false};
 fs.writeFileSync(path.join(destination,'auditor-source-manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});return manifest;
}
if(process.argv[1]&&fs.existsSync(process.argv[1])&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))){need(process.argv.length===2,'NO_ARGUMENTS');console.log(JSON.stringify(prepareRound17Auditor()));}

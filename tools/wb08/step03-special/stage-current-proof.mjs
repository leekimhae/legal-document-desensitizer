// SPECIAL one-material proof protocol. No product/scan/resolve action is sent.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {createRequire,isBuiltin} from 'node:module';
import {preflightTable,sha256} from '../r4-host/planning.mjs';
import {encodedCommand} from '../r4-host/transport.mjs';
const RUN='step03-chain-20261116-01',MAIN='C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\'+RUN,CHILD=MAIN+'\\step03-tools';
const repo=fileURLToPath(new URL('../../../',import.meta.url)),BASE=path.join(repo,'artifacts/WB-08/step03-chain-20261116/check-01');
const need=(ok,code)=>{if(!ok)throw Error(code);},json=bytes=>JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/u,''));
const same=(a,b)=>path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase();
function within(base,file){const actual=fs.realpathSync(file),root=fs.realpathSync(base),relative=path.relative(root,actual);need(relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative),'SPECIAL_PROOF_SOURCE_OUTSIDE_RUN');return actual;}
function inventoryMap(root,report){return new Map(report.table.inventory.map(row=>[fs.realpathSync(path.resolve(root,row.file)).toLowerCase(),row]));}
export function validateSpecialProofBundle({proof,audit,refs}){
 need(proof?.run===RUN&&proof.status==='CURRENT_SCAN_VALID'&&proof.valid===true&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u.test(proof.workspaceId)&&/^[a-f0-9]{64}$/u.test(proof.scanContainerSha256),'SPECIAL_PROOF_CURRENT_BINDING');
 need(audit?.run===RUN&&audit.mode==='strict-step03-special'&&audit.status==='FACTS_ONLY'&&audit.admissionAllowed===true&&audit.step3Pass===false&&audit.workspaceId===proof.workspaceId&&isDeepStrictEqual(audit.currentScanProof,proof),'SPECIAL_PROOF_AUDIT_BINDING');
 need(proof.sourceBindings?.length===1&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u.test(proof.sourceBindings[0].documentId),'SPECIAL_PROOF_EXACT_SINGLE_SOURCE');
 const evidence=proof.evidenceRefs;need(evidence?.workspaceId===proof.workspaceId&&evidence.scan?.path===evidence.resolve?.path,'SPECIAL_PROOF_REFERENCE_BINDING');
 for(const key of ['scan','resolve','parsedSources','step01'])need(Buffer.isBuffer(refs[key])&&sha256(refs[key])===evidence[key]?.sha256,'SPECIAL_PROOF_EVIDENCE_SHA256:'+key);
 return proof;
}
export function collectSpecialAuditorImportClosure(root,entry){
 const rows=new Map(),visited=new Set();
 const add=file=>{const actual=fs.realpathSync(file),key=actual.toLowerCase();if(!rows.has(key)){const bytes=fs.readFileSync(actual);rows.set(key,{file:actual,bytes:bytes.length,sha256:sha256(bytes)});}return actual;};
 const visit=file=>{
  file=add(file);const key=file.toLowerCase();if(visited.has(key))return;visited.add(key);
  const text=fs.readFileSync(file,'utf8').replace(/^\s*\/\/[^\r\n]*|\/\*[\s\S]*?\*\//gmu,'');
  need(!/\b(?:import|require)\s*\(/u.test(text),'SPECIAL_AUDITOR_DYNAMIC_LOADER:'+file);
  const imports=/(?:^|[;\n])\s*(?:import\s+(?:[^;]*?\s+from\s*)?|export\s+[^;]*?\s+from\s*)(['"])([^'"]+)\1/gmu;
  for(const match of text.matchAll(imports)){
   const specifier=match[2];if(isBuiltin(specifier))continue;
   if(specifier.startsWith('./')||specifier.startsWith('../'))visit(path.resolve(path.dirname(file),specifier));
   else{
    need(specifier==='zod','SPECIAL_AUDITOR_PACKAGE:'+specifier);
    const manifest=add(createRequire(pathToFileURL(file)).resolve('zod/package.json')),pkg=json(fs.readFileSync(manifest)),target=pkg.exports?.['.']?.import;
    need(pkg.name==='zod'&&typeof target==='string'&&target.startsWith('./'),'SPECIAL_AUDITOR_PACKAGE_EXPORT');
    const destination=path.resolve(path.dirname(manifest),target);need(path.relative(path.dirname(manifest),destination).split(path.sep)[0]!=='..','SPECIAL_AUDITOR_PACKAGE_ESCAPE');visit(destination);
   }
  }
 };
 visit(path.resolve(root,entry));return [...rows.values()].sort((a,b)=>a.file.localeCompare(b.file));
}
export function validateSpecialAuditorClosure(root,report,entry){
 const expected=report.table.auditorDependencies;need(Array.isArray(expected)&&expected.length>0,'SPECIAL_AUDITOR_MANIFEST_REQUIRED');
 const inventory=inventoryMap(root,report),key=file=>fs.realpathSync(path.resolve(root,file)).toLowerCase(),pins=new Map();
 for(const row of expected){const k=key(row.file);need(!pins.has(k),'SPECIAL_AUDITOR_DUPLICATE');pins.set(k,row);}
 const actual=collectSpecialAuditorImportClosure(root,entry);need(actual.length===pins.size,'SPECIAL_AUDITOR_COVERAGE');
 for(const row of actual){const k=key(row.file),pin=pins.get(k),item=inventory.get(k);need(pin&&item&&pin.bytes===row.bytes&&pin.sha256===row.sha256&&item.bytes===row.bytes&&item.sha256===row.sha256,'SPECIAL_AUDITOR_SHA256:'+row.file);}
 return {files:actual.length};
}
export async function prepareSpecialCurrentProofTransfer(root){
 root=path.resolve(root);const report=preflightTable(root),inventory=inventoryMap(root,report),gate=path.join(root,'special-binding.mjs');
 need(inventory.has(fs.realpathSync(gate).toLowerCase()),'SPECIAL_PROOF_GATE_NOT_PINNED');
 need(inventory.has(fs.realpathSync(fileURLToPath(import.meta.url)).toLowerCase()),'SPECIAL_PROOF_PROTOCOL_NOT_PINNED');
 const {readSpecialBinding,assertSpecialStartup}=await import(pathToFileURL(gate));
 need(typeof readSpecialBinding==='function'&&typeof assertSpecialStartup==='function','SPECIAL_PROOF_GATE_INTERFACE');
 const binding=readSpecialBinding(root,report);assertSpecialStartup(root,report,binding,{id:'stage-special-current-proof',mode:'host'});
 const base=path.resolve(root,binding.base);
 need(binding.run===RUN&&binding.expectedMaterialCount===1&&binding.fullR4Allowed===false&&binding.guestRoot===CHILD&&same(base,BASE)&&same(path.resolve(root,binding.startOnce),path.join(base,'special-start.once.json')),'SPECIAL_PROOF_TRANSFER_BINDING');
 const start=json(fs.readFileSync(path.resolve(root,binding.startOnce)));
 need(start.run===RUN&&start.tableSha256==='d01584a4d13f9f4ec70f2a883e40c7d18d37700b2ea904959e26345706866b09'&&start.claimedBeforeProductStart===true&&start.maxProductStart===1,'SPECIAL_PROOF_ORIGINAL_START_BINDING');
 const settings=report.table.specialProof;need(settings&&typeof settings.auditorFile==='string'&&settings.inputFiles,'SPECIAL_PROOF_SETTINGS_REQUIRED');
 const auditor=fs.realpathSync(path.resolve(root,settings.auditorFile));need(same(auditor,path.join(repo,'tools/wb08/step03-special/audit.mjs')),'SPECIAL_PROOF_OWNING_AUDITOR_REQUIRED');
 validateSpecialAuditorClosure(root,report,auditor);
 const keys=['config','productBound','launchIntent','proof','parse','seal','capture','settled'];
 need(Object.keys(settings.inputFiles).length===keys.length&&keys.every(key=>typeof settings.inputFiles[key]==='string'),'SPECIAL_PROOF_INPUT_SETTINGS');
 const files=Object.fromEntries(keys.map(key=>[key,within(base,settings.inputFiles[key])])),raw=Object.fromEntries(keys.map(key=>[key,fs.readFileSync(files[key])]));
 for(const key of keys.slice(0,6)){const pin=inventory.get(files[key].toLowerCase());need(pin&&pin.bytes===raw[key].length&&pin.sha256===sha256(raw[key]),'SPECIAL_PROOF_FACT_NOT_FROZEN:'+key);}
 const {auditSpecialStep03}=await import(pathToFileURL(auditor));
 const audit=auditSpecialStep03({phase:'current-scan',configBytes:raw.config,productBoundBytes:raw.productBound,launchIntentBytes:raw.launchIntent,proofBytes:raw.proof,parseBytes:raw.parse,sealBytes:raw.seal,captureBytes:raw.capture,settledBytes:raw.settled,paths:{capture:files.capture,settled:files.settled,proof:files.proof}});
 const proof=audit.currentScanProof,refs={scan:raw.capture,resolve:raw.capture,parsedSources:raw.settled,step01:raw.proof};validateSpecialProofBundle({proof,audit,refs});
 const outputFile=(file,expected)=>{need(typeof file==='string'&&same(file,path.join(base,expected)),'SPECIAL_PROOF_OUTPUT_PATH');return path.join(base,expected);};
 const auditFile=outputFile(settings.auditFile,'chain-current-scan-audit.json'),proofFile=outputFile(settings.proofFile,'step03-current-scan-valid.json');
 const proofBytes=Buffer.from(JSON.stringify(proof,null,2)+'\n'),auditBytes=Buffer.from(JSON.stringify(audit,null,2)+'\n');
 return {kind:'VERIFIED_SPECIAL_CURRENT_PROOF',root,base,binding,tableSha256:report.tableSha256,proof,audit,proofFile,auditFile,proofBytes,auditBytes,proofSha256:sha256(proofBytes),guestPath:CHILD+'\\step03-current-scan-valid.json'};
}
export function planSpecialProofRpc(prepared,token=randomUUID()){
 need(prepared.kind==='VERIFIED_SPECIAL_CURRENT_PROOF'&&prepared.proof?.run===RUN&&prepared.proof.status==='CURRENT_SCAN_VALID'&&prepared.proof.valid===true&&prepared.proof.sourceBindings?.length===1&&prepared.guestPath===CHILD+'\\step03-current-scan-valid.json'&&Buffer.isBuffer(prepared.proofBytes)&&sha256(prepared.proofBytes)===prepared.proofSha256,'SPECIAL_PROOF_RPC_PLAN_BINDING');
 need(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u.test(token),'SPECIAL_PROOF_TOKEN');
 const temporary=CHILD+'\\proof-transfer-'+token+'.json',receiptPath=CHILD+'\\proof-transfer-'+token+'-receipt.json',q=v=>"'"+v.replaceAll("'","''")+"'";
 const record={status:'SPECIAL_PROOF_STAGED_AND_VERIFIED',run:RUN,workspaceId:prepared.proof.workspaceId,guestPath:prepared.guestPath,bytes:prepared.proofBytes.length,sha256:prepared.proofSha256,scanContainerSha256:prepared.proof.scanContainerSha256};
 const script=["$ErrorActionPreference='Stop';if($env:COMPUTERNAME-cne'DESKTOP-NTBK127'){throw 'MACHINE'}",'$bytes=[IO.File]::ReadAllBytes('+q(temporary)+')',"if($bytes.Length-ne"+record.bytes+"-or(Get-FileHash -LiteralPath "+q(temporary)+" -Algorithm SHA256).Hash.ToLowerInvariant()-cne"+q(record.sha256)+"){throw 'SPECIAL_CURRENT_PROOF_BYTES_DIFFERS'}",'$stream=[IO.File]::Open('+q(prepared.guestPath)+',[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}','$receipt=[Text.UTF8Encoding]::new($false).GetBytes('+q(JSON.stringify(record))+')','$out=[IO.File]::Open('+q(receiptPath)+',[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$out.Write($receipt,0,$receipt.Length);$out.Flush($true)}finally{$out.Dispose()}'].join(';');
 const session=prepared.binding.session,host=path.join(session,'outbox',token+'-step03-current-scan-valid.json'),receiptHost=path.join(session,'inbox',token+'-proof-receipt.json'),readbackHost=path.join(session,'inbox',token+'-proof-readback.json');
 const encoded=encodedCommand(script); // Fail oversized/invalid command before claiming once.
 return {token,record,host,receiptHost,readbackHost,proofBytes:prepared.proofBytes,script,operations:[{action:'stage-file',payload:{hostPath:host,guestPath:temporary}},{action:'run-guest',payload:{arguments:['-NoProfile','-NonInteractive','-EncodedCommand',encoded],wait:true}},{action:'fetch-file',payload:{guestPath:receiptPath,hostPath:receiptHost}},{action:'fetch-file',payload:{guestPath:prepared.guestPath,hostPath:readbackHost}}]};
}
export async function executeSpecialProofRpc(plan,{connect,writeFile=(file,bytes)=>fs.writeFileSync(file,bytes,{flag:'wx'}),readFile=file=>fs.readFileSync(file)}={}){
 need(typeof connect==='function','SPECIAL_PROOF_CONNECT_REQUIRED');writeFile(plan.host,plan.proofBytes);
 for(const operation of plan.operations){const reply=await connect(operation.action,operation.payload);need(reply?.ok===true&&reply.data?.exitCode===0,'SPECIAL_PROOF_RPC_REFUSED:'+operation.action);}
 const receipt=json(readFile(plan.receiptHost)),readback=readFile(plan.readbackHost);
 need(isDeepStrictEqual(receipt,plan.record)&&Buffer.isBuffer(readback)&&readback.equals(plan.proofBytes),'SPECIAL_PROOF_REMOTE_READBACK_DIFFERS');
 return {...receipt,remoteReadbackSha256:sha256(readback),automaticReplayAllowed:false};
}
export async function stageSpecialCurrentProof(root){
 const prepared=await prepareSpecialCurrentProofTransfer(root),plan=planSpecialProofRpc(prepared),once=path.join(prepared.base,'chain-current-proof-transfer.once.json');
 need(!fs.existsSync(once),'SPECIAL_PROOF_TRANSFER_ALREADY_CLAIMED_OBSERVE_ONLY');
 for(const [file,bytes]of [[prepared.auditFile,prepared.auditBytes],[prepared.proofFile,prepared.proofBytes]]){if(fs.existsSync(file))need(fs.readFileSync(file).equals(bytes),'SPECIAL_PROOF_EXISTING_FACTS_DIFFER');else fs.writeFileSync(file,bytes,{flag:'wx'});}
 fs.writeFileSync(once,JSON.stringify({run:RUN,workspaceId:prepared.proof.workspaceId,sha256:prepared.proofSha256,guestPath:prepared.guestPath,tableSha256:prepared.tableSha256,claimedBeforeTransfer:true,automaticReplayAllowed:false})+'\n',{flag:'wx'});
 const broker=path.join(prepared.binding.session,'Invoke-GuestConnection.ps1');
 const result=await executeSpecialProofRpc(plan,{connect:(action,payload)=>{const r=spawnSync('pwsh',['-NoProfile','-File',broker,'-Action',action,'-PayloadJson',JSON.stringify(payload),'-TimeoutSeconds','90'],{encoding:'utf8',windowsHide:true,timeout:98000});need(r.status===0,'SPECIAL_PROOF_BROKER_EXIT:'+action);return json(Buffer.from(r.stdout));}});
 fs.writeFileSync(path.join(prepared.base,'chain-current-proof-transfer-result.json'),JSON.stringify({...result,tableSha256:prepared.tableSha256},null,2)+'\n',{flag:'wx'});return result;
}
if(process.argv[1]&&fs.existsSync(process.argv[1])&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))){need(process.argv.length===3,'USAGE: node stage-current-proof.mjs phase2-tool-root');const result=await stageSpecialCurrentProof(process.argv[2]);console.log(JSON.stringify(result));}

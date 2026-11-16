import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {createRequire,isBuiltin} from 'node:module';
import {preflightTable,readLiveBinding,sha256} from '../r4-host/planning.mjs';
import {encodedCommand} from '../r4-host/transport.mjs';
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u;
const need=(condition,code)=>{if(!condition)throw Error(code);};
const json=bytes=>JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/u,''));
export function validateProofBundle({run,proof,audit,refs}){
 need(proof.run===run&&proof.status==='CURRENT_SCAN_VALID'&&proof.valid===true,'PROOF_CURRENT_ROUND');
 need(uuid.test(proof.workspaceId)&&/^[a-f0-9]{64}$/u.test(proof.scanContainerSha256),'PROOF_IDENTITY');
 need(run==='full17-20261116-01'&&audit.run===run&&audit.mode==='strict-r17'&&audit.status==='FACTS_ONLY'&&audit.admissionAllowed===true&&audit.step3Pass===false&&audit.workspaceId===proof.workspaceId,'PROOF_STRICT_AUDIT');
 need(isDeepStrictEqual(audit.currentScanProof,proof),'PROOF_AUDIT_DIFFERS');
 need(audit.resources?.scan?.kind==='current'&&audit.resources.scan.sequence===1&&audit.resources.resolve?.kind==='none'&&audit.ledgerRows===2,'PROOF_INITIAL_SCAN_LIFECYCLE');
 need(proof.sourceBindings?.length===6&&new Set(proof.sourceBindings.map(row=>row.documentId)).size===6&&proof.sourceBindings.every(row=>uuid.test(row.documentId)),'PROOF_SIX_SOURCES');
 const evidence=proof.evidenceRefs;
 need(evidence?.workspaceId===proof.workspaceId&&evidence.scan?.path===evidence.resolve?.path,'PROOF_REFERENCE_BINDING');
 for(const key of ['scan','resolve','parsedSources','step01'])need(Buffer.isBuffer(refs[key])&&sha256(refs[key])===evidence[key]?.sha256,'PROOF_EVIDENCE_SHA256 '+key);
 return proof;
}
function within(root,file){
 const full=fs.realpathSync(path.resolve(file)),relative=path.relative(fs.realpathSync(path.resolve(root)),full);
 need(relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative),'PROOF_SOURCE_OUTSIDE_RUN');
 return full;
}
export function validateTransferBinding(root,binding){
 need(binding.round===17&&binding.run==='full17-20261116-01','PROOF_TRANSFER_ROUND');
 root=path.resolve(root);need(path.basename(path.dirname(root))==='.task-work'&&path.basename(root)==='r17-preparation-02','PROOF_TRANSFER_TOOL_ROOT');
 const base=path.resolve(root,binding.base),expected=path.resolve(root,'../../artifacts/WB-08/r4-full-candidate-20261113',binding.run);
 need(base.toLowerCase()===expected.toLowerCase(),'PROOF_TRANSFER_BASE');
 need(binding.guestRoot==='C:\\Users\\Public\\Documents\\WB08-Acceptance\\results\\'+binding.run,'PROOF_TRANSFER_GUEST_ROOT');
 need(path.resolve(root,binding.startOnce).toLowerCase()===path.join(base,'r4-start.once.json').toLowerCase(),'PROOF_TRANSFER_START_ONCE');
 return {base,startOnce:path.join(base,'r4-start.once.json')};
}
export function collectAuditorImportClosure(root,entry='r4-full17-review/audit-current-step03.mjs'){
 const rows=new Map(),visited=new Set();
 const add=file=>{
  const actual=fs.realpathSync(file),key=actual.toLowerCase();
  if(!rows.has(key)){const bytes=fs.readFileSync(actual);rows.set(key,{file:actual,bytes:bytes.length,sha256:sha256(bytes)});}
  return actual;
 };
 const visit=file=>{
  file=add(file);const key=file.toLowerCase();if(visited.has(key))return;visited.add(key);
  const text=fs.readFileSync(file,'utf8').replace(/^\s*\/\/[^\r\n]*|\/\*[\s\S]*?\*\//gmu,'');
  // This closed audit graph uses only static ESM imports/re-exports. Reject other loaders.
  need(!/\b(?:import|require)\s*\(/u.test(text),'AUDITOR_DEPENDENCY_DYNAMIC_IMPORT '+file);
  const imports=/(?:^|[;\n])\s*(?:import\s+(?:[^;]*?\s+from\s*)?|export\s+[^;]*?\s+from\s*)(['"])([^'"]+)\1/gmu;
  for(const match of text.matchAll(imports)){
   const specifier=match[2];if(isBuiltin(specifier))continue;
   if(specifier.startsWith('./')||specifier.startsWith('../'))visit(path.resolve(path.dirname(file),specifier));
   else{
    need(specifier==='zod','AUDITOR_DEPENDENCY_PACKAGE '+specifier);
    const manifest=add(createRequire(pathToFileURL(file)).resolve('zod/package.json')),pkg=json(fs.readFileSync(manifest));
    const target=pkg.exports?.['.']?.import;
    need(pkg.name==='zod'&&typeof target==='string'&&target.startsWith('./'),'AUDITOR_DEPENDENCY_PACKAGE_EXPORT');
    const destination=path.resolve(path.dirname(manifest),target);
    need(path.relative(path.dirname(manifest),destination).split(path.sep)[0]!=='..','AUDITOR_DEPENDENCY_PACKAGE_ESCAPE');
    visit(destination);
   }
  }
 };
 visit(path.resolve(root,entry));return [...rows.values()].sort((a,b)=>a.file.localeCompare(b.file));
}
export function validateAuditorImportClosure(root,report,entry='r4-full17-review/audit-current-step03.mjs',metadataKey='auditorDependencies'){
 need(['auditorDependencies','snapshotAuditorDependencies'].includes(metadataKey),'AUDITOR_METADATA_KEY');
 const expected=report.table[metadataKey];need(Array.isArray(expected)&&expected.length>0,'AUDITOR_DEPENDENCY_MANIFEST_REQUIRED');
 const key=file=>fs.realpathSync(path.resolve(root,file)).toLowerCase();
 const pinned=new Map(),inventory=new Map(report.table.inventory.map(row=>[key(row.file),row]));
 for(const row of expected){const name=key(row.file);need(!pinned.has(name),'AUDITOR_DEPENDENCY_DUPLICATE');pinned.set(name,row);}
 const actual=collectAuditorImportClosure(root,entry);
 need(actual.length===pinned.size,'AUDITOR_DEPENDENCY_COVERAGE');
 for(const row of actual){
  const pin=pinned.get(key(row.file)),item=inventory.get(key(row.file));
  need(pin&&item&&pin.bytes===row.bytes&&pin.sha256===row.sha256&&item.bytes===row.bytes&&item.sha256===row.sha256,'AUDITOR_DEPENDENCY_SHA256 '+row.file);
 }
 return {files:actual.length};
}
export async function prepareCurrentProofTransfer(root){
 root=path.resolve(root);const report=preflightTable(root),binding=readLiveBinding(root,report);
 const {base,startOnce}=validateTransferBinding(root,binding),proofFile=path.join(base,'step03-current-scan-valid.json'),auditFile=path.join(base,'step03-current-scan-audit.json');
 const proofBytes=fs.readFileSync(proofFile),proof=json(proofBytes),audit=json(fs.readFileSync(auditFile));
 const refs=Object.fromEntries(['scan','resolve','parsedSources','step01'].map(key=>[key,fs.readFileSync(within(base,proof.evidenceRefs[key].path))]));
 validateProofBundle({run:binding.run,proof,audit,refs});
 const auditor='r4-full17-review/audit-current-step03.mjs';
 need(report.table.inventory.some(item=>item.file===auditor),'PINNED_CURRENT_AUDITOR_REQUIRED');
 validateAuditorImportClosure(root,report);
 const {auditCurrentStep03}=await import(pathToFileURL(path.join(root,auditor)));
 const paths={capture:proof.evidenceRefs.scan.path,settled:proof.evidenceRefs.parsedSources.path,proof:proof.evidenceRefs.step01.path};
 const recomputed=auditCurrentStep03({captureBytes:refs.scan,settledBytes:refs.parsedSources,proofBytes:refs.step01,paths});
 validateProofBundle({run:binding.run,proof,audit:recomputed,refs});
 const start=json(fs.readFileSync(startOnce));
 need(start.run===binding.run&&start.tableSha256===report.tableSha256&&start.claimedBeforeProductStart===true,'PROOF_START_BINDING');
 return {root,base,binding,tableSha256:report.tableSha256,proof,proofBytes,proofSha256:sha256(proofBytes),guestPath:binding.guestRoot+'\\step03-current-scan-valid.json'};
}
export async function stageCurrentProof(root){
 const plan=await prepareCurrentProofTransfer(root),{binding,base,proof,proofBytes,proofSha256,guestPath}=plan,token=randomUUID();
 const broker=path.join(binding.session,'Invoke-GuestConnection.ps1');
 const call=(action,payload)=>{
  const r=spawnSync('pwsh',['-NoProfile','-File',broker,'-Action',action,'-PayloadJson',JSON.stringify(payload),'-TimeoutSeconds','90'],{encoding:'utf8',windowsHide:true,timeout:98000});
  need(r.status===0,'PROOF_BROKER_EXIT '+action);const reply=json(Buffer.from(r.stdout));
  need(reply.ok===true&&reply.data?.exitCode===0,'PROOF_BROKER_REFUSED '+action);return reply;
 };
 const once=path.join(base,'step03-proof-transfer.once.json');
 fs.writeFileSync(once,JSON.stringify({run:binding.run,workspaceId:proof.workspaceId,sha256:proofSha256,guestPath,claimedBeforeTransfer:true,tableSha256:plan.tableSha256})+'\n',{flag:'wx'});
 const host=path.join(binding.session,'outbox',token+'-step03-current-scan-valid.json'),temporary=binding.guestRoot+'\\proof-transfer-'+token+'.json';
 fs.writeFileSync(host,proofBytes,{flag:'wx'});call('stage-file',{hostPath:host,guestPath:temporary});
 const receiptPath=binding.guestRoot+'\\proof-transfer-'+token+'-receipt.json',q=value=>"'"+value.replaceAll("'","''")+"'";
 const script=["$ErrorActionPreference='Stop';if($env:COMPUTERNAME-cne'DESKTOP-NTBK127'){throw 'MACHINE'}",
  '$bytes=[IO.File]::ReadAllBytes('+q(temporary)+')',
  "if($bytes.Length-ne"+proofBytes.length+"-or(Get-FileHash -LiteralPath "+q(temporary)+" -Algorithm SHA256).Hash.ToLowerInvariant()-cne"+q(proofSha256)+"){throw 'CURRENT_PROOF_BYTES_DIFFERS'}",
  '$stream=[IO.File]::Open('+q(guestPath)+',[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}',
  '$record='+q(JSON.stringify({status:'PROOF_STAGED_AND_VERIFIED',run:binding.run,workspaceId:proof.workspaceId,guestPath,bytes:proofBytes.length,sha256:proofSha256,scanContainerSha256:proof.scanContainerSha256})),
  '$receipt=[Text.UTF8Encoding]::new($false).GetBytes($record);$out=[IO.File]::Open('+q(receiptPath)+',[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read);try{$out.Write($receipt,0,$receipt.Length);$out.Flush($true)}finally{$out.Dispose()}'
 ].join(';');
 call('run-guest',{arguments:['-NoProfile','-NonInteractive','-EncodedCommand',encodedCommand(script)],wait:true});
 const inbox=path.join(binding.session,'inbox',token+'-proof-transfer-receipt.json'),readback=path.join(binding.session,'inbox',token+'-proof-transfer-readback.json');
 call('fetch-file',{guestPath:receiptPath,hostPath:inbox});call('fetch-file',{guestPath,hostPath:readback});
 const result=json(fs.readFileSync(inbox)),actual=fs.readFileSync(readback);
 need(result.run===binding.run&&result.workspaceId===proof.workspaceId&&result.guestPath===guestPath&&result.sha256===proofSha256&&result.bytes===proofBytes.length&&actual.equals(proofBytes),'PROOF_REMOTE_READBACK_DIFFERS');
 fs.writeFileSync(path.join(base,'step03-proof-transfer-result.json'),JSON.stringify({...result,remoteReadbackSha256:sha256(actual),tableSha256:plan.tableSha256},null,2)+'\n',{flag:'wx'});
 return result;
}
if(process.argv[1]&&fs.existsSync(process.argv[1])&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))){
 const args=process.argv.slice(2);need(args.length===1,'USAGE: node stage-current-proof.mjs round-tool-root');
 console.log(JSON.stringify(await stageCurrentProof(args[0])));
}

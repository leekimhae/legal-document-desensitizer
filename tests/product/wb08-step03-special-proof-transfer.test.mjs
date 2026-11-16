import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {validateSpecialProofBundle,collectSpecialAuditorImportClosure,validateSpecialAuditorClosure,planSpecialProofRpc,executeSpecialProofRpc} from '../../tools/wb08/step03-special/stage-current-proof.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex'),run='step03-chain-20261116-01',uuid='00000000-0000-4000-8000-000000000001';
const child='C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\'+run+'\\step03-tools';
function fixture(){
 const refs={scan:Buffer.from('capture'),resolve:Buffer.from('capture'),parsedSources:Buffer.from('parsed'),step01:Buffer.from('step01')};
 const proof={run,status:'CURRENT_SCAN_VALID',valid:true,workspaceId:uuid,scanContainerSha256:'a'.repeat(64),sourceBindings:[{documentId:uuid,textSha256:'b'.repeat(64),textLength:4}],evidenceRefs:{workspaceId:uuid,...Object.fromEntries(Object.entries(refs).map(([key,bytes])=>[key,{path:key==='resolve'?'scan.json':key+'.json',sha256:sha(bytes)}]))}};
 const audit={run,mode:'strict-step03-special',status:'FACTS_ONLY',admissionAllowed:true,step3Pass:false,workspaceId:uuid,currentScanProof:proof};return {proof,audit,refs};
}
test('SPECIAL transfer refuses full-round proofs, multiple materials, changed audit or source bytes',()=>{
 assert.equal(validateSpecialProofBundle(fixture()).valid,true);
 for(const change of [f=>f.proof.run='full17-20261116-01',f=>f.audit.mode='strict-r16',f=>f.proof.sourceBindings.push({...f.proof.sourceBindings[0],documentId:uuid.replace(/1$/u,'2')}),f=>f.refs.scan=Buffer.from('changed'),f=>f.audit.step3Pass=true]){const f=fixture();change(f);assert.throws(()=>validateSpecialProofBundle(f),/SPECIAL_PROOF/);}
});
test('actual owning auditor closure must be covered by the identical pinned inventory before import',()=>{
 const root=fs.realpathSync('.'),entry=path.join(root,'tools/wb08/step03-special/audit.mjs'),rows=collectSpecialAuditorImportClosure(root,entry),report={table:{inventory:rows,auditorDependencies:rows}};
 assert.ok(rows.length>100);assert.equal(validateSpecialAuditorClosure(root,report,entry).files,rows.length);
 const missing=structuredClone(report);missing.table.auditorDependencies.pop();assert.throws(()=>validateSpecialAuditorClosure(root,missing,entry),/COVERAGE/);
 const changed=structuredClone(report);changed.table.inventory[0].sha256='0'.repeat(64);assert.throws(()=>validateSpecialAuditorClosure(root,changed,entry),/SHA256/);
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-proof-loader-'));try{const file=path.join(temp,'dynamic.mjs');fs.writeFileSync(file,"await import('./other.mjs');\n");assert.throws(()=>collectSpecialAuditorImportClosure(temp,file),/DYNAMIC_LOADER/);}finally{for(const name of fs.readdirSync(temp))fs.unlinkSync(path.join(temp,name));fs.rmdirSync(temp);}
});
function rpcPlan(){const {proof}=fixture(),bytes=Buffer.from(JSON.stringify(proof)+'\n');return planSpecialProofRpc({kind:'VERIFIED_SPECIAL_CURRENT_PROOF',proof,proofBytes:bytes,proofSha256:sha(bytes),guestPath:child+'\\step03-current-scan-valid.json',binding:{session:'C:\\MockBrokerSession'}},'00000000-0000-4000-8000-000000000099');}
test('proof RPC plan only writes an exclusive JSON fact and preserves original bytes for readback',()=>{
 const plan=rpcPlan();assert.deepEqual(plan.operations.map(op=>op.action),['stage-file','run-guest','fetch-file','fetch-file']);assert.equal((plan.script.match(/FileMode\]::CreateNew/gu)??[]).length,2);assert.doesNotMatch(plan.script,/InvokePattern|scan\.run|resolve\.run|Bypass|Start-Process/u);assert.match(plan.script,/Get-FileHash/u);assert.equal(plan.operations[3].payload.guestPath,child+'\\step03-current-scan-valid.json');
 const encoded=plan.operations[1].payload.arguments.at(-1);assert.equal(Buffer.from(encoded,'base64').toString('utf16le'),plan.script);assert.ok(encoded.length<7000);
});
test('mock data-only RPC verifies original bytes and stops on refusal or changed readback',async()=>{
 for(const mode of ['pass','changed-readback','refused']){
  const plan=rpcPlan(),memory=new Map(),calls=[];
  const execute=()=>executeSpecialProofRpc(plan,{writeFile:(file,bytes)=>{assert.equal(memory.has(file),false,'exclusive host staging');memory.set(file,bytes);},readFile:file=>memory.get(file),connect:async(action,payload)=>{calls.push(action);if(mode==='refused'&&action==='run-guest')return {ok:false,data:{exitCode:1}};if(action==='stage-file')assert.ok(memory.get(payload.hostPath).equals(plan.proofBytes));if(action==='fetch-file')memory.set(payload.hostPath,payload.hostPath===plan.receiptHost?Buffer.from(JSON.stringify(plan.record)):mode==='changed-readback'?Buffer.from('changed'):plan.proofBytes);return {ok:true,data:{exitCode:0}};}});
  if(mode==='pass'){const result=await execute();assert.equal(result.remoteReadbackSha256,sha(plan.proofBytes));assert.equal(result.automaticReplayAllowed,false);assert.equal(calls.length,4);}else{await assert.rejects(execute(),mode==='refused'?/RPC_REFUSED/:/READBACK_DIFFERS/);assert.equal(calls.length,mode==='refused'?2:4);}
 }
});
test('CLI source validates SHA closure before importing the auditor and claims once before any RPC',()=>{
 const text=fs.readFileSync('tools/wb08/step03-special/stage-current-proof.mjs','utf8');assert.match(text,/preflightTable\(root\)[\s\S]*validateSpecialAuditorClosure\(root,report,auditor\)[\s\S]*await import\(pathToFileURL\(auditor\)\)[\s\S]*auditSpecialStep03/u);assert.match(text,/writeFileSync\(once,[\s\S]*executeSpecialProofRpc\(plan/u);assert.doesNotMatch(text,/r4-host\/stage-current-proof/u);
});

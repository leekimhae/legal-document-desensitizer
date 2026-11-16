import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const sha=b=>createHash('sha256').update(b).digest('hex');
const load=()=>import('../../tools/wb08/r4-host/stage-current-proof.mjs');
function bundle(){
 const refs={scan:Buffer.from('actual capture fixture'),resolve:Buffer.from('actual capture fixture'),parsedSources:Buffer.from('settled fixture'),step01:Buffer.from('step01 fixture')};
 const workspaceId='00000000-0000-4000-8000-000000000001';
 const sourceBindings=Array.from({length:6},(_,i)=>({documentId:'00000000-0000-4000-8000-'+String(i+2).padStart(12,'0')}));
 const proof={run:'full16-fixture',status:'CURRENT_SCAN_VALID',valid:true,workspaceId,sourceBindings,scanContainerSha256:'a'.repeat(64),evidenceRefs:{workspaceId,...Object.fromEntries(Object.entries(refs).map(([key,bytes])=>[key,{path:'C:\\test\\'+(key==='resolve'?'scan':key)+'.json',sha256:sha(bytes)}]))}};
 const audit={status:'FACTS_ONLY',run:'full16-fixture',mode:'strict-r16',admissionAllowed:true,step3Pass:false,workspaceId,currentScanProof:proof};
 return {run:'full16-fixture',proof,audit,refs};
}
test('current scan transfer validates six sources and every saved raw evidence digest',async()=>{
 const {validateProofBundle}=await load(),b=bundle();assert.equal(validateProofBundle(b).workspaceId,b.proof.workspaceId);
 for(const key of Object.keys(b.refs)){const bad=bundle();bad.refs[key]=Buffer.from('changed');assert.throws(()=>validateProofBundle(bad),/PROOF_EVIDENCE_SHA256/);}
});
test('old-round, compatibility, wrong-workspace and fabricated proof do not qualify for transfer',async()=>{
 const {validateProofBundle}=await load();
 for(const mutate of [b=>b.proof.run='full15-old',b=>b.audit.mode='compatibility-audit',b=>b.audit.admissionAllowed=false,b=>b.proof.sourceBindings=b.proof.sourceBindings.slice(1),b=>b.audit.workspaceId='00000000-0000-4000-8000-000000000099',b=>b.audit.currentScanProof={...b.proof,scanContainerSha256:'b'.repeat(64)},b=>b.proof.evidenceRefs.resolve.path='C:\\different.json']){
  const b=bundle();mutate(b);assert.throws(()=>validateProofBundle(b));
 }
});
test('proof transfer binds the exact current-round guest root, artifact base and start once',async()=>{
 const {validateTransferBinding}=await load(),root=path.join(os.tmpdir(),'proof-binding-repo','.task-work','r16-preparation-hostfix02');
 const run='full16-20261116-01',base=path.resolve(root,'../../artifacts/WB-08/r4-full-candidate-20261113',run);
 const binding={run,round:16,base,startOnce:path.join(base,'r4-start.once.json'),guestRoot:'C:\\Users\\Public\\Documents\\WB08-Acceptance\\results\\'+run};
 assert.equal(validateTransferBinding(root,binding).base,base);
 for(const mutate of [b=>b.guestRoot=b.guestRoot.replace('full16-','full15-'),b=>b.guestRoot+='\\child',b=>b.base=path.join(base,'..','full15-20261116-01'),b=>b.startOnce=path.join(base,'..','r4-start.once.json'),b=>b.round=15]){
  const bad={...binding};mutate(bad);assert.throws(()=>validateTransferBinding(root,bad),/PROOF_TRANSFER_/);
 }
});
function dependencyFixture(t){
 const repo=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-proof-import-')),root=path.join(repo,'.task-work','r16-preparation-hostfix02');
 t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 const put=(file,text)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);};
 const entry=path.join(root,'r4-full16-review/audit-current-step03.mjs'),schema=path.join(repo,'.task-work/external/schema.ts');
 put(entry,"import {a} from './step03-guard.mjs'; import {schema} from '../../external/schema.ts'; throw Error('MUST_NOT_IMPORT');");
 put(path.join(root,'r4-full16-review/step03-guard.mjs'),'// Documentation mentions import() and require() only.\nexport const a=1;');
 put(schema,"import {x} from 'zod'; export const schema=x;");
 const packageRoot=path.join(repo,'node_modules/zod');
 put(path.join(packageRoot,'package.json'),JSON.stringify({name:'zod',type:'module',exports:{'.':{import:'./index.js',require:'./index.cjs'},'./package.json':'./package.json'}}));
 put(path.join(packageRoot,'index.js'),"export {x} from './value.js';");put(path.join(packageRoot,'value.js'),'export const x=1;');
 return {root,entry,schema,packageRoot,put};
}
test('prepare rejects an old guest root before looking for business evidence or importing the auditor',async t=>{
 const f=dependencyFixture(t),{prepareCurrentProofTransfer}=await load(),run='full16-20261116-01';
 const action=path.join(f.root,'inert.ps1');f.put(action,'# inert');
 const table={schemaVersion:1,executionScope:'ROUND_BOUND',run,round:16,sourceManifestSha256:'a'.repeat(64),inventory:[{file:'inert.ps1',bytes:7,sha256:sha('# inert'),classification:'OPERATIONAL_ENTRYPOINT',reason:'fixture'}],calls:[{id:'fixture',mode:'ui',label:'fixture',file:'inert.ps1',extras:[]}]};
 const tableBytes=Buffer.from(JSON.stringify(table));fs.writeFileSync(path.join(f.root,'call-table.json'),tableBytes);
 const base=path.resolve(f.root,'../../artifacts/WB-08/r4-full-candidate-20261113',run);
 fs.writeFileSync(path.join(f.root,'binding.json'),JSON.stringify({authorization:'ROUND_APPROVED',run,round:16,callTableSha256:sha(tableBytes),sourceManifestSha256:table.sourceManifestSha256,base,startOnce:path.join(base,'r4-start.once.json'),guestRoot:'C:\\Users\\Public\\Documents\\WB08-Acceptance\\results\\full15-20261116-01',session:'C:\\fixture-no-credentials',install:'C:\\fixture',bundle:'C:\\fixture'}));
 await assert.rejects(()=>prepareCurrentProofTransfer(f.root),/PROOF_TRANSFER_GUEST_ROOT/);
 assert.equal(fs.existsSync(base),false);
});
test('auditor static import closure pins external TS and the actual zod ESM files without importing them',async t=>{
 const f=dependencyFixture(t),{collectAuditorImportClosure,validateAuditorImportClosure}=await load();
 const rows=collectAuditorImportClosure(f.root),report={table:{inventory:rows.map(row=>({...row,classification:'AUDIT_DEPENDENCY'})),auditorDependencies:rows}};
 assert.equal(rows.length,6);assert.ok(rows.some(row=>row.file===fs.realpathSync(f.schema)));assert.ok(rows.some(row=>row.file===fs.realpathSync(path.join(f.packageRoot,'package.json'))));
 assert.equal(validateAuditorImportClosure(f.root,report).files,6);
});
test('an unlisted or changed transitive module and changed package exports fail before auditor import',async t=>{
 const f=dependencyFixture(t),{collectAuditorImportClosure,validateAuditorImportClosure}=await load(),rows=collectAuditorImportClosure(f.root);
 const report={table:{inventory:rows.map(row=>({...row,classification:'AUDIT_DEPENDENCY'})),auditorDependencies:rows}};
 report.table.auditorDependencies=rows.filter(row=>row.file!==fs.realpathSync(f.schema));assert.throws(()=>validateAuditorImportClosure(f.root,report),/AUDITOR_DEPENDENCY_/);
 report.table.auditorDependencies=rows;
 f.put(path.join(f.packageRoot,'value.js'),'export const x=2;');assert.throws(()=>validateAuditorImportClosure(f.root,report),/AUDITOR_DEPENDENCY_/);
 f.put(path.join(f.packageRoot,'value.js'),'export const x=1;');
 f.put(path.join(f.packageRoot,'package.json'),JSON.stringify({name:'zod',type:'module',exports:{'.':{import:'./unlisted.js'},'./package.json':'./package.json'}}));
 f.put(path.join(f.packageRoot,'unlisted.js'),'export const x=3;');assert.throws(()=>validateAuditorImportClosure(f.root,report),/AUDITOR_DEPENDENCY_/);
});
test('dynamic import and an unsupported bare package cannot silently leave the pinned closure',async t=>{
 const f=dependencyFixture(t),{collectAuditorImportClosure}=await load();
 f.put(f.schema,"export const x=()=>import('./unlisted.ts');");assert.throws(()=>collectAuditorImportClosure(f.root),/AUDITOR_DEPENDENCY_DYNAMIC_IMPORT/);
 f.put(f.schema,"import {x} from 'unlisted-package'; export const schema=x;");assert.throws(()=>collectAuditorImportClosure(f.root),/AUDITOR_DEPENDENCY_PACKAGE/);
});

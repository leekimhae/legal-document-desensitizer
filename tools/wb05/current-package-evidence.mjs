import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {strictPackagedEvidence} from './packaged-proof.mjs';
import {packagedSourcePaths} from './packaged-source-bindings.mjs';
import {selectedWB05Payload} from './packaged-payload.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const hashFile=path=>new Promise((done,fail)=>{const hash=createHash('sha256');createReadStream(path).on('data',b=>hash.update(b)).on('error',fail).on('end',()=>done(hash.digest('hex')));});
export async function verifyBindingTables(report,sourcePaths,packagePaths,digest){
 assert.deepEqual(Object.keys(report.sourceBindingsBefore).sort(),[...sourcePaths].sort(),'source binding coverage');
 assert.deepEqual(report.sourceBindingsAfter,report.sourceBindingsBefore,'source bindings changed during run');
 assert.deepEqual(Object.keys(report.packageBindings).sort(),[...packagePaths].sort(),'package binding coverage');
 for(const path of sourcePaths){assert.match(report.sourceBindingsBefore[path],/^[a-f0-9]{64}$/u);assert.equal(await digest(path),report.sourceBindingsBefore[path],'source drift: '+path);}
 for(const path of packagePaths){const row=report.packageBindings[path];assert.match(row.current,/^[a-f0-9]{64}$/u);
  assert.equal(row.packaged,row.current,'delivered payload: '+path);assert.equal(await digest(path),row.current,'package drift: '+path);}
 return true;
}
export async function verifyCurrentV2Package(repo=process.cwd()){
 const report=JSON.parse(await readFile(join(repo,'artifacts/WB-05/packaged-acceptance.json'),'utf8'));
 assert.equal(strictPackagedEvidence(report),true,'fresh actual v2 IPC/UI package acceptance required');
 const identity=JSON.parse(await readFile(join(repo,'package.json'),'utf8')),measured=report.phases.find(row=>row.name==='first').transcript.identity.package;
 assert.equal(measured.name,identity.name,'delivered application name drift');assert.equal(measured.version,identity.version,'delivered application version drift');
 assert.match(report.runId,/^[a-f0-9-]{36}$/u);
 const selected=selectedWB05Payload(repo);
 await verifyBindingTables(report,await packagedSourcePaths(repo),selected.map(row=>row.sourcePath),path=>hashFile(join(repo,path)));
 for(const row of selected)assert.equal(report.packageBindings[row.sourcePath].packagedPath,row.packagePath,'delivered path binding: '+row.sourcePath);
 assert.equal(report.archive.path,'releases/portable/legal-redactor-portable-full-wb05-candidate.zip');
 assert.equal(await hashFile(join(repo,report.archive.path)),report.archive.before,'current v2 archive drift');
 for(const phase of report.phases){
  const log=join(repo,`artifacts/WB-05/packaged-${phase.name}-${report.runId}.log`);
  assert.equal(resolve(phase.outputPath),resolve(log),'package output identity');
  assert.equal(await hashFile(log),phase.outputSha256,'package output digest');
  if(phase.name==='extract')continue;
  assert.deepEqual(JSON.parse(await readFile(join(repo,`artifacts/WB-05/packaged-${phase.name}-${report.runId}.json`),'utf8')),phase.transcript,'raw package phase differs');
  if(phase.name==='first')continue;
  assert.equal(phase.transcript.packageEntry.sha256,report.packageBindings['out/main/index.js'].packaged);
  const shot=phase.transcript.screenshot,expected=join(repo,`artifacts/WB-05/packaged-${phase.name}-${report.runId}.png`);
  assert.equal(resolve(shot.path),resolve(expected),'package screenshot identity');
  const bytes=await readFile(expected);assert.ok(bytes.length>4000);assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(sha(bytes),shot.sha256,'package screenshot digest');
 }
 return report;
}

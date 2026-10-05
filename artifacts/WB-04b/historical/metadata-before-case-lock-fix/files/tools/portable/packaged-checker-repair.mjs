import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve,relative,isAbsolute } from 'node:path';

export const checkerPath='tools/portable/packaged-release-ui-report.mjs';
export const repairSources=[checkerPath,'tools/portable/packaged-checker-repair.mjs','tools/portable/run-packaged-release-ui-closing.mjs'];
export const rawSha=bytes=>createHash('sha256').update(bytes).digest('hex');
export const sourceSha=(name,bytes)=>rawSha(/\.(?:ts|js|mjs|py|cs|json|html|css)$/iu.test(name)
  ?Buffer.from(bytes.toString('utf8').replace(/\r\n?/gu,'\n')):bytes);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function derivePackagedCheckerRepair(original,currentSources){
  assert.equal(original.status,'failed');assert.ok(original.failure?.startsWith('AssertionError [ERR_ASSERTION]: publication status was obtained without its actual UI control\n'));
  assert.deepEqual(original.phases.map(p=>p.name),['first','publish','restart']);
  assert.equal(new Set(original.phases.map(p=>p.pid)).size,3);
  for(const phase of original.phases){assert.equal(phase.exitCode,0);assert.equal(phase.signal,null);assert.equal(phase.timedOut,false);}
  assert.deepEqual(original.sourceHashes,original.sourceHashesAfter);
  assert.deepEqual(Object.keys(currentSources).sort(),Object.keys(original.sourceHashes).sort());
  const changed=Object.keys(currentSources).filter(name=>currentSources[name]!==original.sourceHashes[name]);
  assert.deepEqual(changed,[checkerPath],'only the signing-status checker may change');
  assert.equal(original.cleanup.nativeJournalCount,0);assert.equal(original.cleanup.caseLeaseCount,0);
  return {...structuredClone(original),status:'passed',failure:null,measurementSourceHashes:{...original.sourceHashes},
    sourceHashes:{...currentSources},sourceHashesAfter:{...currentSources}};
}
function owned(repo,name){const path=resolve(repo,name),rel=relative(repo,path);assert.ok(rel&&!isAbsolute(rel)&&!rel.startsWith('..'));return path;}
export async function verifyPackagedCheckerRepair(report,repo){
  const repair=report.checkerRepair;assert.equal(repair?.kind,'signing-status-control');
  const raw=await readFile(owned(repo,repair.originalReportPath));assert.equal(rawSha(raw),repair.originalReportSha256);
  const original=JSON.parse(raw),current={};
  for(const name of Object.keys(original.sourceHashes))current[name]=sourceSha(name,await readFile(owned(repo,name)));
  const expected=derivePackagedCheckerRepair(original,current);
  for(const key of ['runId','phases','fixture','archive','packageBindings','sensitiveBootstrap','measurementSourceHashes','sourceHashes','sourceHashesAfter'])
    assert.ok(same(report[key],expected[key]),`changed measurement or checker binding: ${key}`);
  const archived=await readFile(owned(repo,repair.archivedCheckerPath));assert.equal(rawSha(archived),repair.archivedCheckerSha256);
  assert.equal(sourceSha(checkerPath,archived),original.sourceHashes[checkerPath]);
  assert.deepEqual(Object.keys(repair.verificationSources).sort(),repairSources.toSorted());
  for(const [name,digest] of Object.entries(repair.verificationSources))assert.equal(rawSha(await readFile(owned(repo,name))),digest,`verification source drift: ${name}`);
  return original;
}
export async function verifyPackagedClosingRecords(report,repo,{pendingClosing=false}={}){
  const phases=pendingClosing?['preclosing']:['preclosing','closing'],pids=report.phases.map(p=>p.pid);
  for(const phase of phases){
    const record=report.checkerRepair[phase];assert.equal(record?.phase,phase);assert.equal(record.measurement,false);
    assert.equal(record.exitCode,0);assert.ok(Number.isInteger(record.pid)&&record.pid>0&&!pids.includes(record.pid));pids.push(record.pid);
    const raw=await readFile(owned(repo,record.outputPath));assert.equal(rawSha(raw),record.outputSha256);
    const lines=raw.toString('utf8').split(/\r?\n/u).filter(line=>line.startsWith('{"task":"WB-04b"'));assert.equal(lines.length,1);
    const verdict=JSON.parse(lines[0]);
    for(const [key,value] of Object.entries({phase,measurement:false,status:'passed',pid:record.pid,runId:report.runId,
      originalReportSha256:report.checkerRepair.originalReportSha256,bootstrapSha256:report.sensitiveBootstrap.sha256}))assert.equal(verdict[key],value);
  }
}

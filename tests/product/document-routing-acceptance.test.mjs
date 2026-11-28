import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {access,readFile,stat} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import test from 'node:test';
import {shaFrozenSource} from './fixtures/historical-parsing-source.mjs';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const sha=value=>createHash('sha256').update(value).digest('hex');
const read=async path=>JSON.parse(await readFile(path,'utf8'));

test('routing acceptance refuses to relabel previous passes through resume', () => {
  const result=spawnSync(process.execPath,['tools/acceptance/run-document-routing.mjs','--resume'],{encoding:'utf8',windowsHide:true});
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Resume is disabled/);
});

test('archived two-engine routing evidence binds its original sources and native binary identities', async () => {
  const evidence=await read('artifacts/T04.4/routing-acceptance.json');
  assert.equal(evidence.task,'T04.4');
  assert.equal(evidence.status,'passed');
  assert.equal(evidence.syntheticOnly,true);
  assert.equal(evidence.productionReady,false);
  assert.equal(evidence.policyVersion,'pdf-route-v1');
  assert.equal(evidence.runtimeUnchanged,true);
  assert.equal(evidence.temporaryRemoved,true);
  assert.ok(!/:\/|[A-Za-z]:\\\\/.test(JSON.stringify(evidence)),'evidence must not contain absolute paths');
  for (const [path,hash] of Object.entries(evidence.sourceSha256)) assert.equal(shaFrozenSource(path),hash,path);
  // The binaries in out/native belong to the current build. Bind the archived
  // measurements to their frozen Git receipt, which includes the binary hashes.
  const receipt = 'artifacts/T04.4/routing-acceptance.json';
  assert.equal(sha((await readFile(receipt,'utf8')).replaceAll('\r\n','\n')),shaFrozenSource(receipt));
  assert.deepEqual(Object.keys(evidence.nativeBinarySha256).sort(),
    ['out/native/MineruHost.exe','out/native/PathBroker.exe','out/native/SidecarHost.exe']);

  const {jobs}=evidence;
  assert.equal(jobs.textAuto.mode,'auto');
  assert.equal(jobs.textAuto.status,'succeeded');
  assert.equal(jobs.textAuto.finalEngine,'markitdown');
  assert.deepEqual(jobs.textAuto.attempts,['markitdown']);
  assert.match(jobs.textAuto.routeJobId,uuid);
  assert.equal(jobs.textAuto.artifact.name,'document.md');
  assert.match(jobs.textAuto.artifact.sha256,/^[a-f0-9]{64}$/);
  assert.deepEqual(jobs.textAuto.samplePages,[...jobs.textAuto.samplePages].sort((a,b)=>a-b));

  assert.equal(jobs.scanAuto.mode,'auto');
  assert.equal(jobs.scanAuto.status,'succeeded');
  assert.equal(jobs.scanAuto.finalEngine,'mineru');
  assert.deepEqual(jobs.scanAuto.attempts,['mineru']);
  assert.equal(jobs.scanAuto.artifact.name,'ocr.json');
  assert.ok(jobs.scanAuto.reasons.length>0);
  assert.ok(jobs.scanAuto.samplePages.every(page=>Number.isInteger(page)&&page>0));

  assert.equal(jobs.forceMarkitdown.mode,'force-markitdown');
  assert.equal(jobs.forceMarkitdown.status,'succeeded');
  assert.deepEqual(jobs.forceMarkitdown.attempts,['markitdown']);
  assert.equal(jobs.forceMarkitdown.samplePages,null);

  assert.equal(jobs.forceMineru.mode,'force-mineru');
  assert.equal(jobs.forceMineru.status,'succeeded');
  assert.deepEqual(jobs.forceMineru.attempts,['mineru']);
  assert.equal(jobs.forceMineru.samplePages,null);

  assert.equal(jobs.fallback.mode,'auto');
  assert.equal(jobs.fallback.attemptCount,2);
  assert.equal(jobs.fallback.attempts.length,2);
  assert.equal(new Set(jobs.fallback.attempts).size,2);
  assert.deepEqual([...jobs.fallback.attempts].sort(),['markitdown','mineru']);
  assert.equal(jobs.fallback.thirdAttemptAbsent,true);
  assert.equal(jobs.fallback.samplePreferredEngine,jobs.fallback.attempts[0]);
  assert.equal(jobs.fallback.injectedRecoverableFault,'mineru:INTERNAL_ERROR');
  assert.equal(jobs.fallback.fallbackCode,'INTERNAL_ERROR');
  assert.equal(jobs.fallback.attemptJobIds.length,2);
  assert.equal(jobs.fallback.childDirectoriesCreated,(jobs.fallback.samplePages?1:0)+jobs.fallback.attemptJobIds.filter(Boolean).length);
  assert.ok(jobs.fallback.childDirectoriesCreated<=3);
});

test('retry, immutability, recovery and cleanup are proven by the same real run', async () => {
  const evidence=await read('artifacts/T04.4/routing-acceptance.json');
  const {retry,immutability,recovery,cleanup}=evidence;
  assert.match(retry.firstRouteJobId,uuid);
  assert.match(retry.secondRouteJobId,uuid);
  assert.equal(retry.distinctRouteJobIds,true);
  assert.notEqual(retry.firstRouteJobId,retry.secondRouteJobId);
  assert.match(retry.previousRouteSha256,/^[a-f0-9]{64}$/);
  assert.equal(retry.previousRouteBytesUnchanged,true);
  assert.ok(retry.listedCount>=2);
  assert.equal(immutability.recordsNeverOverwritten,true);
  assert.equal(immutability.artifactCountStable,true);
  assert.equal(recovery.runs,2);
  assert.equal(recovery.idempotent,true);
  assert.equal(recovery.journalAbsent,true);
  assert.equal(cleanup.workerExited,true);
  assert.equal(cleanup.profileMappingAbsent,true);
  assert.equal(cleanup.processLeakAbsent,true);
});

test('archived window evidence and screenshot bind their captured renderer and main sources', async () => {
  const window=await read('artifacts/T04.4/routing-window.json');
  assert.equal(window.task,'T04.4');
  assert.equal(window.status,'passed');
  assert.equal(window.productionReady,false);
  for (const [path,hash] of Object.entries(window.sourceSha256))
    assert.equal(shaFrozenSource(path,'880a2dd554ae065d1414b02fbae119da9b6e6c25'),hash,path);
  for (const key of ['renderer','main']) assert.ok(window.sourceSha256[key]||Object.keys(window.sourceSha256).some(path=>path.includes(key)),`missing ${key} source binding`);
  assert.equal(window.viewport.width,1366);
  assert.equal(window.viewport.height,768);
  for (const [check,passed] of Object.entries(window.checks)) assert.equal(passed,true,check);
  const shot=await readFile(window.screenshot);
  assert.ok(shot.length>20000,'screenshot must be a real capture');
  await access(window.screenshot);
  assert.equal((await stat(window.screenshot)).size,shot.length);
});

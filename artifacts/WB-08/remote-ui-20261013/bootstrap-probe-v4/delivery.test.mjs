import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { readCentralDirectory, readEntry } from '../../../../tools/portable/zip-read.mjs';
const directory=fileURLToPath(new URL('.',import.meta.url));
test('v4 handoff binds exact assets and excludes runtime, target evidence and local fixtures',()=>{
 const archive=resolve(directory,'../WB08-bootstrap-probe-v4.zip');
 const files=['phase.py','AppContainerHarness.cs','deny-probe.py','runtime-manifest.json','target.json','asset-contract.json','runner.ps1','run-bootstrap.cmd','cleanup-existing.ps1','cleanup-existing.cmd','run-recovery-check.cmd','README.txt'];
 assert.deepEqual(readCentralDirectory(archive).map(e=>e.name).sort(),[...files].sort());
 for(const name of files){
  const entry=readEntry(archive,name);assert.equal(entry.crcAgrees,true);assert.equal(entry.sizeAgrees,true);
  assert.deepEqual(entry.data,readFileSync(join(directory,name)),name);
  if(name.endsWith('.cmd'))assert.doesNotMatch(entry.data.toString('utf8'),/(?<!\r)\n/);
 }
 const receipt=JSON.parse(readFileSync(resolve(directory,'../diagnostics/bootstrap-v4-handoff.json'),'utf8'));
 const bytes=readFileSync(archive);assert.equal(bytes.length,receipt.archive.bytes);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),receipt.archive.sha256);
 for(const flag of ['targetV4RunReceived','targetLegacyCleanupVerified','functionalAcceptance','distributionAllowed','productionReady'])assert.equal(receipt[flag],false);
 assert.equal(createHash('sha256').update(readFileSync(resolve(directory,'../WB08-bootstrap-probe.zip'))).digest('hex'),receipt.preservedV3ArchiveSha256);
});
test('the one-click handoff stops before a new probe when cleanup fails',()=>{
 const cmd=readFileSync(join(directory,'run-recovery-check.cmd'),'utf8');
 assert.match(cmd,/cleanup-existing\.ps1'[\s\S]*if errorlevel 1 goto finished[\s\S]*runner\.ps1'/);
 assert.equal((cmd.match(/runner\.ps1/g)||[]).length,1);
 assert.doesNotMatch(cmd,/taskkill|Stop-Process|Remove-Item|WindowStyle\s+Hidden/i);
 const runner=readFileSync(join(directory,'runner.ps1'),'utf8');
 for(const stage of ['HARNESS_COMPILE','HARNESS_REQUEST','HARNESS_RUN','HARNESS_RESULT'])assert.match(runner,new RegExp(`\\$wb08Stage = '${stage}'`));
 assert.match(runner,/failureMetadata = Convert-Wb08Failure/);
});

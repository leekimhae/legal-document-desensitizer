import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { readCentralDirectory, readEntry } from '../../../../tools/portable/zip-read.mjs';
const directory=fileURLToPath(new URL('.',import.meta.url));
test('v5 handoff binds twelve assets and retains v4 immutable with no local reports or runtime',()=>{
 const archive=resolve(directory,'../WB08-bootstrap-probe-v5.zip');
 const files=['phase.py','AppContainerHarness.cs','deny-probe.py','runtime-manifest.json','target.json','asset-contract.json','runner.ps1','run-bootstrap.cmd','cleanup-existing.ps1','cleanup-existing.cmd','run-recovery-check.cmd','README.txt'];
 assert.deepEqual(readCentralDirectory(archive).map(row=>row.name).sort(),[...files].sort());
 for(const name of files){const entry=readEntry(archive,name);assert.equal(entry.crcAgrees,true);assert.equal(entry.sizeAgrees,true);assert.deepEqual(entry.data,readFileSync(join(directory,name)),name);if(name.endsWith('.cmd'))assert.doesNotMatch(entry.data.toString('utf8'),/(?<!\r)\n/);}
 const receipt=JSON.parse(readFileSync(resolve(directory,'../diagnostics/bootstrap-v5-handoff.json'),'utf8'));const bytes=readFileSync(archive);
 assert.equal(bytes.length,receipt.archive.bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),receipt.archive.sha256);
 assert.equal(createHash('sha256').update(readFileSync(resolve(directory,'../WB08-bootstrap-probe-v4.zip'))).digest('hex'),receipt.preservedV4ArchiveSha256);
 for(const flag of ['targetV5RunReceived','targetA634CleanupVerified','functionalAcceptance','distributionAllowed','productionReady'])assert.equal(receipt[flag],false);
});
test('the v5 entry requires recovery before one probe and retains the new fixed target tuple',()=>{
 const cmd=readFileSync(join(directory,'run-recovery-check.cmd'),'utf8');assert.match(cmd,/cleanup-existing\.ps1'[\s\S]*if errorlevel 1 goto finished[\s\S]*runner\.ps1'/);
 const cleanup=readFileSync(join(directory,'cleanup-existing.ps1'),'utf8');assert.match(cleanup,/a6347d8d3a314ad1b5bc1db59d79908f/);assert.match(cleanup,/测试V4/);assert.doesNotMatch(cleanup,/75ed585c6b154765af207a4c275f8a97/);
 const runner=readFileSync(join(directory,'runner.ps1'),'utf8');assert.match(runner,/Get-Wb08Partial \$_ \$wb08ProfileName/);assert.match(runner,/status = 'incomplete'/);
 assert.doesNotMatch(cmd+cleanup,/Stop-Process|taskkill|CreateAppContainerProfile|Set-Acl/i);
});

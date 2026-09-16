import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
test('T03.2 native evidence binds real descendant termination and recovery to current host source',()=>{
 const e=JSON.parse(readFileSync(resolve('artifacts/T03.2/native-tree-acceptance.json'),'utf8'));
 assert.equal(e.schemaVersion,1);assert.equal(e.task,'T03.2');assert.equal(e.passed,true);assert.equal(e.probeOnly,true);
 assert.deepEqual(e.evidence.map(x=>x.mode),['terminate','parent-eof','host-kill','bad-header','bad-type']);
 for(const row of e.evidence){assert.equal(row.passed,true);assert.equal(row.pids.length,2);assert.notEqual(row.pids[0],row.pids[1]);for(const key of ['parentAndChildDead','journalAbsent','profileMappingAbsent','stdoutSecretAbsent','metadataDenied','listingDenied','ungrantedReadDenied'])assert.equal(row.checks[key],true,key);const crash=['parent-eof','host-kill'].includes(row.mode);assert.equal(row.checks.cleanupAcknowledged,!crash);assert.equal(row.checks.recoveredJobs,crash?1:0);if(row.mode.startsWith('bad-'))assert.ok(row.events.some(x=>x.event==='failed'&&x.code==='HOST_PROTOCOL'));}
 for(const path of ['desktop/native/SidecarHost.cs','tools/acceptance/run-sidecar-native-tree.mjs','tests/product/sidecar-native-acceptance-contract.test.mjs']){const hash=createHash('sha256').update(readFileSync(resolve(path),'utf8').replace(/\r\n/g,'\n')).digest('hex');assert.equal(e.sourceSha256[path],hash,`${path}: stale acceptance`);}
 for(const name of ['probe','integrity','binary'])assert.match(e.generatedSha256[name],/^[a-f0-9]{64}$/);
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {digest, planCollection, run, verifyClosure} from './local-tools/prepare.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const attempt = path.join(root,run);
const received = path.join(attempt,'received');
const read = file => JSON.parse(fs.readFileSync(file,'utf8'));
function unique(directory,prefix) {
  const names = fs.readdirSync(directory).filter(name=>name.startsWith(prefix));
  assert.equal(names.length,1,prefix);
  return path.join(directory,names[0]);
}

const binding = read(path.join(root,'deployment-binding.json'));
const closure = verifyClosure(path.join(attempt,'tools'));
const dispatch = read(path.join(attempt,'run-dispatch.claim.json'));
assert.equal(dispatch.run,run);
assert.equal(dispatch.manifestSha256,closure.manifestSha256);
assert.equal(binding.manifestSha256,closure.manifestSha256);
const dispatchReceipt = read(unique(attempt,'transport-run-'));
assert.equal(dispatchReceipt.ok,true);
assert.equal(dispatchReceipt.data.exitCode,0);

const originals = planCollection(read(unique(received,'return-inventory-')));
assert.equal(originals.available.length,8);
assert.deepEqual(originals.missing,['early-anchor.json','anchor.json','sample.json','sample.claim.json']);
for(const pin of originals.available) {
  const bytes = fs.readFileSync(path.join(received,pin.name));
  assert.equal(bytes.length,pin.bytes,pin.name);
  assert.equal(digest(bytes),pin.sha256,pin.name);
}
const resultSha256 = originals.available.find(row=>row.name==='result.json').sha256;
assert.equal(resultSha256,'4e032c560e29599b81e6b865252c0af16e2ad895c6a061881e2250b46fa6b183');
const result = read(path.join(received,'result.json'));
assert.equal(result.run,run);
assert.equal(result.status,'FAIL');
assert.equal(result.starts,1);
assert.equal(result.samples,0);
assert.equal(result.close.status,'UNKNOWN');
assert.equal(result.close.closeCalls,0);
assert.equal(result.close.forceUsed,false);
assert.deepEqual(result.close,read(path.join(received,'close-proof.json')));
assert.deepEqual(result.recorder,read(path.join(received,'recorder-report.json')));
assert.equal(result.recorder.cleanup.verified,true);
assert.equal(result.callerCleanup.verified,true);
for(const field of ['caseCreated','businessReplayed','fullR4PassClaimed','nextRoundAllowed','functionalAcceptance','formalAcceptance','distributionAllowed','productionReady']) {
  assert.equal(result[field],false,field);
}

const before = read(path.join(received,'before.json'));
const after = read(path.join(received,'after.json'));
assert.deepEqual(result.protection,{beforeVerified:true,afterVerified:true,oldDirectories:197,oldFiles:651,additionalRoots:28,flatEvidenceFiles:10});
assert.deepEqual(before.protection,after.protection);
assert.deepEqual(before.network,after.network);
assert.deepEqual(before.network,[{Name:'Ethernet0',Status:'Disconnected'}]);
assert.equal(after.protectionUnchanged,true);
assert.equal(after.output.directories.length,1);
assert.equal(after.output.files.length,0);
const host = read(path.join(root,'host-after.json'));
assert.equal(host.matches,true);
assert.deepEqual(host.counts,{roots:25,directories:578,files:7928,flatEvidence:109});

const records = result.recorder.records;
const ready = records.find(row=>row.kind==='READY');
const permit = records.find(row=>row.kind==='REFERENCE_PERMIT');
assert.equal(ready.atMs,492);
assert.equal(permit.atMs,751);
assert.equal(result.recorder.frameCount,7);
const cleanupFile = path.join(received,'completed-task-cleanup.json');
let taskUnregistered = false;
let xmlSha256 = null;
if(fs.existsSync(cleanupFile)) {
  const cleanup = read(cleanupFile);
  assert.equal(cleanup.status,'COMPLETED_TASK_REMOVED');
  assert.equal(cleanup.run,run);
  assert.equal(cleanup.task,dispatch.task);
  assert.equal(cleanup.remaining,false);
  assert.equal(cleanup.originalResultSha256,resultSha256);
  assert.equal(cleanup.originalCloseStatus,'UNKNOWN');
  assert.equal(cleanup.processExitVerified,false);
  assert.equal(cleanup.productStartsAdded,0);
  assert.equal(cleanup.uiaSamplesAdded,0);
  xmlSha256 = digest(fs.readFileSync(path.join(received,'task.xml')));
  assert.equal(xmlSha256,cleanup.xmlSha256);
  taskUnregistered = true;
}

const verification = {run,manifestSha256:closure.manifestSha256,resultSha256,status:result.status,starts:result.starts,
  samples:result.samples,originalsVerified:originals.available.length,missing:originals.missing,guestProtectionUnchanged:true,
  hostProtectionUnchanged:true,readyAtMs:ready.atMs,permitAtMs:permit.atMs,frameCount:result.recorder.frameCount,
  recorderFailure:result.recorder.failure,originalCloseStatus:result.close.status,samePidStartExitVerified:false,
  taskUnregistered,xmlSha256,utc:new Date().toISOString()};
const mode = process.argv[2];
assert.ok(mode===undefined||mode==='archive');
if(mode==='archive') fs.writeFileSync(path.join(root,'result-verification.json'),JSON.stringify(verification,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(verification));

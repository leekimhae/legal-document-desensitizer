import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('.',import.meta.url));
const capsule=path.join(root,'one-attempt-01');
const read=name=>JSON.parse(fs.readFileSync(path.join(capsule,name)));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

test('sealed 41 originals still match their raw pins and retained source files',()=>{
 const manifest=read('manifest.json');
 assert.equal(manifest.files.length,41);
 for(const pin of manifest.files){
  const bytes=fs.readFileSync(path.join(capsule,pin.relative));
  assert.equal(bytes.length,pin.bytes,pin.relative);
  assert.equal(sha(bytes),pin.rawSha256,pin.relative);
  assert.ok(bytes.equals(fs.readFileSync(pin.source)),pin.relative+' source changed');
 }
});

test('one claimed launch failed before import and top parse; failure is never relabelled',()=>{
 const marker=read('batch-attempt.json'),receipt=read('raw/ui-receipt.json');
 assert.equal(marker.attempt,1);
 assert.equal(marker.configSha,'82cfca8e6638714f3a3bdf0a7a3139b2a0ebb1dbcbccb1bbf954a0a6d4b441dc');
 assert.equal(receipt.requestCount,0);
 assert.equal(receipt.workspaceId,null);
 assert.equal(receipt.batchId,null);
 assert.deepEqual(receipt.importedDocuments,[]);
 assert.equal(read('raw/ui-events.json').filter(x=>x.kind==='ui-click'&&x.action==='parse-pending').length,0);
 assert.equal(read('raw/ipc.json').filter(x=>x.kind==='request'&&['route-batch','import-files'].includes(x.value?.action)).length,0);
 const result=read('raw/result.json');
 assert.equal(result.finished,false);assert.equal(result.unsafeClosure,true);
 assert.ok(result.faults.some(x=>x.code==='DRIVER_FAILURE'&&x.message==='UI_READY_MISSING'));
 assert.equal(read('outer/one-batch.exit.json').exit,4);
 assert.equal(read('raw/exit.json').exitCode,0);
 assert.equal(read('raw/completion.json').complete,false);
});

test('startup recovery events cannot be counted as real G tasks or cleanup timings',()=>{
 const capture=read('raw/capture.json'),quit=read('raw/at-product-quit.json');
 assert.equal(capture.events.length,24);assert.deepEqual(quit.capture.events,capture.events);
 const commands=capture.events.filter(e=>e.kind==='command-accepted');
 assert.equal(commands.length,3);
 assert.ok(commands.every(e=>e.packet.protocolVersion===1&&e.packet.type==='host.recover'));
 assert.equal(capture.events.filter(e=>e.kind==='stdout-frame'&&['prepared','exited','cleaned'].includes(e.packet?.event)).length,0);
 assert.deepEqual(read('raw/registrations.json').items,[]);
 const closed=capture.events.filter(e=>e.kind==='host-close');
 assert.equal(closed.length,3);
 assert.ok(closed.every(e=>e.packet.exitCode===0&&e.packet.signal===null));
});

test('missing screenshot and case-level postcheck remain explicit failures',()=>{
 const result=read('raw/result.json'),post=read('raw/postquit-checks.json');
 assert.equal(fs.existsSync(path.join(capsule,'raw/window.png')),false);
 assert.ok(result.faults.some(x=>x.code==='SCREENSHOT'&&x.message==='UnknownVizError'));
 assert.equal(post.workspaceId,null);assert.equal(post.checks.complete,false);
 assert.equal(post.error,'POSTCHECK_WORKSPACE_ID');
 assert.equal(read('raw/at-product-quit.json').productWindowClosed,true);
 const native=read('raw/native-postflight.json');
 assert.equal(native.complete,true);assert.equal(native.error,null);
 assert.ok(['','[]'].includes(native.raw));
});

test('cold audit and independent review keep G, full and both WB gates closed',()=>{
 const audit=read('cold-audit.json');
 assert.equal(audit.fileClosure.complete,false);assert.equal(audit.corePredicateObserved,false);
 assert.equal(audit.evaluation.coverage.preparedJobs,0);
 assert.deepEqual(audit.evaluation.measurements,[]);
 for(const key of ['GPassed','full','WB08','WB09'])assert.equal(audit[key],false,key);
 assert.equal(audit.independentReview,false);
 const manifest=read('manifest.json'),review=manifest.files.find(x=>x.relative==='independent-review.md');
 assert.ok(review);assert.equal(sha(fs.readFileSync(path.join(capsule,review.relative))),review.rawSha256);
});

test('delivery ZIP retains verified exact members and its unchanged SHA',()=>{
 const report=JSON.parse(fs.readFileSync(path.join(root,'one-attempt-zip-verification.json')));
 const bytes=fs.readFileSync(report.zip);
 assert.equal(bytes.length,90854);assert.equal(report.members,46);
 assert.equal(report.allMembersRawVerified,true);
 assert.equal(sha(bytes),'a6cd0213f885d0e85022b652de1bff2312797378bba56a47fa13973e79c33ea4');
 assert.equal(report.actualBatchRequests,0);assert.equal(report.G,false);
});

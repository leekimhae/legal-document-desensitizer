import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
const root=fileURLToPath(new URL('../..',import.meta.url));
const base=resolve(root,'artifacts/WB-08/r4-full-candidate-20261113/full11-20261115-01');
const json=name=>JSON.parse(readFileSync(resolve(base,name),'utf8').replace(/^\uFEFF/u,''));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

test('attempt11 is normal deployed Paddle UI in the fresh requested case and output',()=>{
 const result=json('r4-result.json'),start=json('bridge-start-product.json'),admission=json('preflight-binding.json');
 const archive=json('archive-critical-pins.json'),once=json('attempt11-start.once.json');
 assert.equal(result.round,11);assert.equal(result.run,'full11-20261115-01');assert.equal(once.noAutomaticTwelfth,true);
 assert.equal(result.candidate.packageSha256,archive.packageSha256);assert.equal(once.packageSha256,archive.packageSha256);
 assert.equal(result.candidate.install,'C:\\PaddleCandidate-05\\CaseRedactor-Paddle');
 assert.equal(start.elevated,false);assert.equal(start.session,1);assert.equal(start.identity,'DESKTOP-NTBK127\\小李');
 assert.equal(start.output[0].intent.parameters,'/d /c start-portable.cmd');
 assert.equal(result.candidate.entry,start.output[0].intent.entry);
 assert.equal(admission.outputWasAbsent,true);
 assert.match(result.publishRoot,/Desktop\\WB08虚拟机输出-R4-20261113-第11次\\正例\\02_Agent脱敏材料$/u);
 assert.equal(json('step01-materials.json').workspace.workspaceId,result.workspaceId);
 for(const row of json('step01-materials.json').materials){assert.equal(row.status,'PASS');assert.equal(row.sourceSha256,row.storedSha256);}
});

test('all six actual routes pass and the one Paddle scan has verified native exit and cleanup',()=>{
 const result=json('r4-result.json'),audit=json('step02-audit/step02-audit.json'),native=json('native-originals/native-summary.json');
 assert.equal(audit.status,'PASS');assert.equal(audit.workspaceId,result.workspaceId);assert.equal(audit.materialCount,6);
 assert.equal(audit.orientation.status,'PASS');assert.equal(audit.originalsVerified,16);
 for(const material of audit.materials){assert.equal(material.status,'succeeded');assert.equal(material.content.status,'PASS');assert.equal(material.attempts.length,1);}
 const scan=audit.materials.find(row=>row.name.startsWith('06-'));
 assert.equal(scan.attempts[0].engineVersion,'paddleocr-3.7.0');assert.equal(scan.content.pages.length,2);
 assert.equal(scan.content.pages.reduce((total,page)=>total+page.blocks,0),14);
 assert.equal(scan.attempts[0].jobId,native.sources[0].jobId);
 assert.ok(native.sources[0].exits.some(row=>row.pid===10808&&row.exitCode===0&&row.terminalState==='result'));
 for(const phase of ['native-cleanup','cleaned','host-close'])assert.ok(native.sources[0].cleanup.some(row=>row.phase===phase&&row.outcome==='passed'));
 assert.equal(native.streamsVerified,12);assert.deepEqual(native.errors,[]);
 const navigation=json('bridge-parse-six-once.json').output[0];
 assert.ok(navigation.leftAt&&navigation.returnedAt);assert.equal(navigation.error,null);
 assert.equal(navigation.statusAfterReturn,'正在批量解析；切换页面后任务仍会继续。');
});

test('actual step3 business error stops recognition and all subsequent business steps',()=>{
 const result=json('r4-result.json'),receipt=json('bridge-load-policy.json');
 assert.equal(receipt.success,true);assert.equal(receipt.remoteSha256,receipt.expectedRemoteSha256);
 const errors=receipt.output[0].errors;
 assert.equal(errors.length,1);assert.match(errors[0],/SENSITIVE_REVIEW_INPUT_INVALID/u);
 assert.ok(receipt.output[0].rows.some(row=>row.type==='Text'&&row.name.includes(errors[0])));
 assert.equal(result.firstFailure.originalMessage,errors[0]);assert.equal(result.firstFailure.recognitionSubmitted,false);
 assert.deepEqual(result.steps.map(row=>row.status),['PASS','PASS','FAIL',...Array(7).fill('UNKNOWN')]);
 const allowed=new Set(['step03-first-error-screenshot','capture-step03-failure','preserve-first-failure','close-after-step3-failure','postcheck-failure-closeout','freeze-after-stop']);
 for(const name of readdirSync(base).filter(name=>/^bridge-.*\.json$/u.test(name))){
  const row=json(name);if(Date.parse(row.started)>Date.parse(receipt.finished))assert.ok(allowed.has(name.slice(7,-5)),name);
 }
 assert.ok(!readdirSync(base).some(name=>/^(?:input|bridge)-run-recognition/u.test(name)));
 assert.equal(result.r4Attempt12Started,false);assert.equal(result.productCodeModifiedDuringR4,false);
 const close=json('bridge-close-after-step3-failure.json').output[0];
 assert.equal(close.status,'CLOSED');assert.equal(close.normalCloseRequested,true);assert.equal(close.forceUsed,false);
 assert.equal(close.r4Step09Executed,false);assert.deepEqual(close.remaining,[]);
});

test('frozen old evidence remains intact and incomplete postcheck coverage stays UNKNOWN',()=>{
 const protection=json('protection-and-snapshot.json'),post=json('postcheck-final.raw.json'),host=json('protected-host-evidence-after.json');
 assert.equal(protection.pass,true);assert.equal(protection.directories.length,43);
 assert.ok(protection.directories.every(row=>row.idMatch&&row.sddlMatch));
 assert.equal(protection.oldPinnedFiles.length,4);assert.ok(protection.oldPinnedFiles.every(row=>row.match));
 assert.equal(protection.network.find(row=>row.Name==='Ethernet0').Status,'Disconnected');assert.deepEqual(protection.remaining,[]);
 assert.equal(host.pass,true);assert.equal(host.files.length,53);
 for(const row of host.files){const bytes=readFileSync(resolve(root,row.path));assert.equal(bytes.length,row.bytes);assert.equal(hash(bytes),row.sha256);}
 assert.equal(post.status,'UNKNOWN');assert.equal(post.negativeBindingStatus,'UNKNOWN');assert.equal(post.knownJobCoverage,'UNKNOWN');
 assert.equal(post.mutationsPerformed,false);assert.deepEqual(post.observedFailures,[]);
 const manifest=json('r4-attempt11-evidence-20261115.zip.manifest.json'),zip=readFileSync(resolve(base,'r4-attempt11-evidence-20261115.zip'));
 assert.equal(zip.length,manifest.bytes);assert.equal(hash(zip),manifest.sha256);
 assert.equal(json('archive-verification.json').newCaseSnapshotFilesVerified,31);
});

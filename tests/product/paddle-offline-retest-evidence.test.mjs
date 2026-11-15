import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const root=fileURLToPath(new URL('../..',import.meta.url));
const base=resolve(root,'artifacts/WB-08/paddle-replacement-20261115/vm-retest-20261115-05');
const sha='05c716c9ce78286203c763a1576e9051943a933e33be238f71181ec74750c147';
const text=path=>readFileSync(resolve(base,path),'utf8').replace(/^\uFEFF/u,'');
const json=path=>JSON.parse(text(path));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const guest='guest-final-evidence/';

test('new offline package agrees with guest full-SHA and ordinary fresh deployment',()=>{
 const archive=json('archive-verification.log'),pre=json('preflight.json');
 const delivery=json('delivery-package.json'),deploy=json(guest+'deployment-status.json');
 for(const value of [archive.packageSha256,pre.packageSha256,delivery.sha256,deploy.packageSha256])assert.equal(value,sha);
 assert.equal(pre.packageBytes,553916301);assert.equal(delivery.bytes,pre.packageBytes);
 assert.equal(pre.freshInstall,true);assert.equal(pre.freshTest,true);
 assert.equal(deploy.install,'C:\\PaddleCandidate-05\\CaseRedactor-Paddle');
 assert.equal(deploy.status,'READY');assert.equal(deploy.details.entriesVerified,20740);
 assert.equal(deploy.details.selfCheckExitCode,0);assert.equal(archive.payloadsVerified,20740);
 for(const phase of ['deploy','single-parent','single-child','six-parent','six-child']){
  const token=json(guest+phase+'-token.json');
  assert.equal(token.tokenElevation,false);assert.equal(token.tokenIntegrityRid,8192);assert.equal(token.sessionId,1);
 }
});

test('same SHA single precedes six and all actual reference text checks pass',()=>{
 const single=json('single-report.json'),six=json('six-final-report.json'),post=json('final-postcheck.json');
 for(const [report,count] of [[single,1],[six,6]]){
  assert.equal(report.status,'PASS');assert.equal(report.phase,count===1?'single':'six');
  assert.equal(report.packageSha256,sha);assert.equal(report.scope,'production import/parse only; not R4');
  assert.equal(report.imported.documents.length,count);assert.equal(report.items.length,count);
  assert.equal(report.batch.items.length,count);assert.equal(report.networkProof.connectedAdapters,0);
  assert.equal(report.networkProof.httpReachable,false);
  for(const item of report.items)assert.equal(item.textCheck.pass,true,item.name);
  assert.ok(report.batch.items.every(item=>item.state==='succeeded'&&item.route.attempts.length===1));
  const scan=report.items.at(-1);
  assert.equal(scan.textCheck.exact,true);assert.equal(scan.textCheck.characters,141);
  assert.equal(scan.pages.length,2);assert.equal(scan.blocks.length,14);
  assert.deepEqual(scan.textCheck.actual,scan.textCheck.expected);
  assert.ok(Object.values(scan.textCheck.fields).every(Boolean));
  assert.equal(scan.attempts[0].engineVersion,'paddleocr-3.7.0');
 }
 assert.ok(Date.parse(single.completed)<Date.parse(json(guest+'six-launch.json').utc));
 assert.notEqual(single.workspace.workspaceId,six.workspace.workspaceId);
 assert.ok(six.items.slice(0,5).every(item=>item.attempts[0].engine==='markitdown'&&item.attempts[0].engineVersion==='0.1.7'));
 assert.equal(digest(readFileSync(resolve(base,'single-report.json'))),post.singleReportSha256);
 assert.equal(digest(readFileSync(resolve(base,'six-final-report.json'))),post.sixReportSha256);
 assert.equal(json('six-report.json').status,'RUNNING','the earlier snapshot stays unmodified');
});

test('actual socket and native cleanup evidence preserve the unknown single Electron exit code',()=>{
 for(const [folder,workspace,job] of [
  ['single-originals','1f75caa5-4499-435b-b2eb-7eff2dc984ed','3a540bd1-acb9-4a39-be0d-50b13de95ee8'],
  ['six-final-originals','c6a5c943-02de-4b84-b746-73230aaf6c63','bc2b3956-1cd9-46be-8f12-ed4d9c3c31e1'],
 ]){
  const prefix=folder+'/phase/workspaces/';
  const events=text(prefix+'.mineru-diagnostics/'+workspace+'/'+job+'.jsonl').trim().split(/\r?\n/u).map(JSON.parse);
  assert.ok(events.some(event=>event.phase==='exited'&&event.exitCode===0&&event.outcome==='passed'));
  for(const phase of ['native-cleanup','cleaned','host-close'])assert.ok(events.some(event=>event.phase===phase&&event.outcome==='passed'));
  const probe=text(prefix+'.mineru-runtime.logs/'+job+'.stderr.log').split(/\r?\n/u).find(line=>line.startsWith('{"event":"paddle-network-probe"'));
  assert.deepEqual(JSON.parse(probe),{event:'paddle-network-probe',attempt:'tcp-connect',outcome:'offline-unreachable',errno:10065,winerror:10065});
 }
 assert.equal(json(guest+'single-process.json').exitCode,null);
 assert.equal(json(guest+'single-dispatch-error.json').error,'PROCESS_EXIT_');
 assert.equal(json('single-exit-event-check.json').matchingExitEvents.length,0);
 const probe=json('exit-observation-redirect.json');
 assert.equal(probe.ocrExecuted,false);assert.equal(probe.oldSingleReexecuted,false);
 for(const expected of [0,7]){
  assert.equal(probe.cases.find(row=>!row.retainedHandle&&row.expected===expected).firstExitCode,null);
  assert.equal(probe.cases.find(row=>row.retainedHandle&&row.expected===expected).firstExitCode,expected);
 }
 assert.equal(json(guest+'six-process.json').exitCode,0);
});

test('old identities and pinned evidence remain intact with disconnected NIC and no new processes',()=>{
 const pre=json('preflight.json'),post=json('final-postcheck.json');
 assert.equal(post.pass,true);assert.equal(pre.directories.length,40);assert.equal(post.directories.length,40);
 for(const row of post.directories){
  const before=pre.directories.find(item=>item.path===row.path);assert.ok(before);
  assert.equal(row.id,before.id);assert.equal(row.sddl,before.sddl);
 }
 assert.equal(post.preservedEvidence.length,4);assert.ok(post.preservedEvidence.every(row=>row.match&&row.actualSha256===row.expectedSha256));
 assert.equal(post.remaining.length,0);assert.equal(post.oldPidRemaining.length,0);
 assert.equal(post.r4Attempt11StartedByTask,false);assert.equal(post.singleElectronExactExitCode,null);
 assert.equal(post.network.find(row=>row.Name==='Ethernet0').Status,'Disconnected');
 const r10=json('host-r10-evidence-postcheck.json');assert.equal(r10.pass,true);assert.equal(r10.files.length,53);
 for(const row of r10.files){const bytes=readFileSync(resolve(root,row.path));assert.equal(bytes.length,row.bytes);assert.equal(digest(bytes),row.sha256);}
});

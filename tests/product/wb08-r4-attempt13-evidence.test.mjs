import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

// Immutable evidence only. This regression never loads a product, tool script,
// VM connection, model, or business action. Required closeout evidence must exist.
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const root=path.join(repo,'artifacts/WB-08/r4-full-candidate-20261113/full13-20261115-01');
const bytes=name=>fs.readFileSync(path.join(root,name));
const read=name=>JSON.parse(bytes(name).toString('utf8').replace(/^\uFEFF/,''));
const digest=value=>createHash('sha256').update(value).digest('hex');
const relative=value=>value.replaceAll('\\','/');

test('R13 preserves the real execution-policy first error and leaves unexecuted business unknown',()=>{
 const result=read('r4-result.json'),raw=read('bridge-step03-read-on02.json'),error=read('first-error.json');
 assert.equal(result.run,'full13-20261115-01');assert.equal(result.round,13);assert.equal(result.status,'FAIL');
 assert.equal(result.firstFailureStep,3);assert.equal(result.firstFailureClass,'TOOL_EXECUTION_POLICY');
 assert.deepEqual(result.steps.map(step=>step.step),Array.from({length:10},(_,i)=>i+1));
 assert.deepEqual(result.steps.map(step=>step.status),['PASS','PASS','FAIL',...Array(7).fill('UNKNOWN')]);
 assert.ok(result.steps.slice(3).every(step=>step.executed===false));
 assert.equal(raw.success,false);assert.equal(raw.identity,'DESKTOP-NTBK127\\小李');assert.equal(raw.elevated,false);
 assert.match(raw.error,/verify-dependencies\.ps1/);
 assert.match(raw.error,/禁止运行脚本|running scripts is disabled|execution polic/iu);
 assert.equal(error.actualError,raw.error);
 assert.equal(raw.expectedRemoteSha256,raw.remoteSha256);
 assert.equal(digest(bytes('tool-preparation/checked-entries/read-view.ps1')),raw.remoteSha256);
 for(const key of ['policyReadExecuted','sensitiveScanSubmitted','entered03','resolveExecuted','laterStepsExecuted','round14Started'])
   assert.equal(result.business[key],false,key);
 assert.equal(result.business.productCodeModified,false);
 assert.equal(read('attempt13-start.once.json').noAutomaticRound14,true);
});

test('all 21 dependency bytes passed before launch but that observation never claims entry execution',()=>{
 const remote=read('tool-preparation/remote-stage-03/remote-21-dependency-check.json');
 const manifest=read('tool-preparation/step03-transfer/manifest.json');
 assert.equal(remote.run,'full13-20261115-01');assert.equal(remote.status,'REMOTE_21_DEPENDENCIES_PASS');
 assert.equal(remote.manifestSha256,digest(bytes('tool-preparation/step03-transfer/manifest.json')));
 assert.equal(manifest.files.length,21);assert.equal(remote.checks.length,1);
 const check=remote.checks[0];assert.equal(check.status,'DEPENDENCIES_PASS');assert.equal(check.filesChecked,21);
 for(const key of ['missing','mismatches','parseErrors'])assert.deepEqual(check[key],[],key);
 assert.equal(check.loadedToolScripts,0);assert.equal(check.businessStarted,false);
 assert.equal(remote.loadedBusinessScripts,0);assert.equal(remote.productStarted,false);assert.equal(remote.businessStarted,false);
 const gate=bytes('tool-preparation/step03-transfer/invoke-checked-step03.ps1').toString('utf8');
 const checked=bytes('tool-preparation/checked-entries/read-view.ps1').toString('utf8');
 assert.ok(checked.includes(digest(bytes('tool-preparation/step03-transfer/invoke-checked-step03.ps1'))));
 assert.match(checked,/-EntryFile 'read-view\.ps1'/u);
 const direct=gate.indexOf('$verified=@(& $checker '),entry=gate.indexOf('[IO.File]::ReadAllText($entry)');
 assert.ok(direct>=0&&entry>direct,'failed original gate must retain direct checker invocation before entry execution');
 assert.equal(read('bridge-step03-read-on02.json').success,false);
});

test('steps 1 and 2 remain supported by the actual six sources, parsed originals and one native exit/cleanup',()=>{
 const imported=read('step01-materials.json'),settled=read('bridge-observe-parsing-03.json').output[0];
 const audit=read('step02-content-audit/step02-audit.json'),native=read('native-originals/native-summary.json');
 const ids=imported.materials.map(material=>material.materialId).sort();
 assert.equal(imported.status,'PASS');assert.equal(ids.length,6);assert.equal(new Set(ids).size,6);
 assert.ok(imported.materials.every(material=>material.status==='PASS'&&material.sourceSha256===material.storedSha256));
 assert.equal(settled.workspaceId,imported.workspace.workspaceId);assert.equal(settled.routeCount,6);assert.deepEqual(settled.errors,[]);
 assert.deepEqual(settled.materials.map(material=>material.materialId).sort(),ids);
 for(const material of settled.materials){assert.equal(material.routes.length,1);assert.equal(material.routes[0].status,'succeeded');assert.equal(material.routes[0].resultVerified,true);}
 assert.equal(audit.status,'PASS');assert.equal(audit.workspaceId,imported.workspace.workspaceId);assert.equal(audit.materialCount,6);assert.equal(audit.originalsVerified,16);
 assert.equal(audit.orientation.status,'PASS');assert.equal(audit.orientation.pages.length,2);assert.ok(audit.orientation.pages.every(page=>page.status==='PASS'));
 assert.equal(native.workspaceId,imported.workspace.workspaceId);assert.equal(native.sources.length,1);assert.deepEqual(native.errors,[]);
 const successfulOcrJobs=settled.materials.flatMap(material=>material.routes.flatMap(route=>route.attempts.filter(attempt=>attempt.engine==='mineru'&&attempt.status==='succeeded').map(attempt=>attempt.jobId)));
 assert.deepEqual(native.sources.map(source=>source.jobId).sort(),successfulOcrJobs.sort());
 const worker=native.sources[0];assert.equal(worker.exits.length,1);
 assert.ok(Number.isInteger(worker.exits[0].pid)&&worker.exits[0].pid>0);assert.equal(worker.exits[0].exitCode,0);assert.equal(worker.exits[0].terminalState,'result');
 for(const phase of ['native-cleanup','cleaned','host-close'])assert.ok(worker.cleanup.some(event=>event.phase===phase&&event.outcome==='passed'),phase);
 assert.equal(settled.navigation.status,'NOT_EXECUTED');assert.equal(settled.navigation.reason,'USER_ORDER_SCAN_BEFORE_03');assert.equal(settled.navigation.remainedOnPage,'02');
});

test('preserved guest tools are present while no sensitive intent, commit or later input is fabricated',()=>{
 const manifest=read('guest-evidence-manifest.json'),names=manifest.files.map(row=>relative(row.path));
 for(const name of ['review-ui.ps1','round-bindings.ps1','verify-dependencies.ps1','invoke-checked-step03.ps1','read-view.ps1','manifest.json'])
   assert.ok(names.includes(name),name);
 assert.ok(!names.some(name=>/step03-(?:recognition|initial-groups|policy-read)\.intent\.json$/u.test(name)));
 const snapshot=read('protection-and-snapshot.json').newCaseSnapshot.files;
 assert.ok(!snapshot.some(row=>/state-v2\/(?:policy|scan|resolve)\/(?:objects|successors)\//u.test(relative(row.relativePath))));
 for(const name of ['.idempotency.v2.jsonl','.idempotency.append.v2.jsonl']){
   const row=snapshot.find(item=>relative(item.relativePath)==='04_审计与恢复/state-v2/'+name);
   assert.ok(row,name);assert.equal(row.bytes,0);assert.equal(row.sha256,digest(Buffer.alloc(0)));
 }
 const files=fs.readdirSync(root);
 assert.ok(!files.some(name=>/^input-(?:step03-run-scan|step03-load-policy|load-review|generate-groups)/u.test(name)));
 assert.ok(!files.some(name=>name.startsWith('attempt14-start')));
});

test('normal close preserves the new case, old directory identities and all protected host bytes without claiming step9',()=>{
 const closed=read('bridge-close-after-first-error.json').output[0],protection=read('protection-and-snapshot.json');
 const before=read('protected-host-evidence-before.json'),after=read('protected-host-evidence-after.json'),prepared=read('preparation-result.json');
 assert.equal(closed.status,'CLOSED');assert.equal(closed.normalCloseRequested,true);assert.equal(closed.forceUsed,false);assert.deepEqual(closed.remaining,[]);assert.equal(closed.r4Step09Executed,false);
 assert.equal(protection.pass,true);assert.equal(protection.directories.length,prepared.frozenDirectories);assert.ok(protection.directories.every(row=>row.idMatch&&row.sddlMatch));
 assert.equal(protection.oldPinnedFiles.length,4);assert.ok(protection.oldPinnedFiles.every(row=>row.match));
 assert.equal(protection.network.find(row=>row.Name==='Ethernet0').Status,'Disconnected');assert.equal(protection.network.filter(row=>row.Status==='Up').length,0);
 assert.equal(protection.newCaseSnapshot.sourceFilesNotRemoved,true);assert.equal(protection.newCaseSnapshot.files.length,31);assert.ok(protection.newCaseSnapshot.files.every(row=>row.sourceStable));
 assert.equal(before.files.length,prepared.protectedHostFiles);assert.equal(after.files.length,before.files.length);assert.equal(after.pass,true);
 for(const row of before.files){const actual=fs.readFileSync(path.resolve(repo,row.path));assert.equal(actual.length,row.bytes,row.path);assert.equal(digest(actual),row.sha256,row.path);}
 assert.equal(read('postcheck-final.json').status,'UNKNOWN');
});

test('the final returned archive matches its original manifest and complete independent member verification',()=>{
 const manifest=read('guest-evidence-manifest.json'),verified=read('archive-verification.json');
 assert.equal(manifest.run,'full13-20261115-01');
 const name=path.win32.basename(manifest.path);assert.match(name,/^r4-attempt13-evidence-20261115(?:-\d+)?\.zip$/u);
 const archive=bytes(name);assert.equal(archive.length,manifest.bytes);assert.equal(digest(archive),manifest.sha256);
 assert.equal(verified.status,'PASS');assert.equal(verified.members,manifest.files.length);assert.equal(verified.newCaseSnapshotFiles,31);
 assert.equal(verified.allMemberSha256,'PASS');assert.equal(verified.crc,'PASS');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const root=path.join(repo,'artifacts/WB-08/r4-full-candidate-20261113/full12-20261115-01');
const read=n=>JSON.parse(fs.readFileSync(path.join(root,n),'utf8').replace(/^\uFEFF/,''));
const digest=b=>createHash('sha256').update(b).digest('hex');

test('R12 reports all ten steps and stops at a tool error without claiming unexecuted business',()=>{
 const result=read('r4-result.json'),raw=read('bridge-step03-read-on02.json'),error=read('first-error.json');
 assert.equal(result.round,12);assert.equal(result.status,'FAIL');assert.equal(result.firstFailureClass,'TOOL_WORKFLOW_ERROR');
 assert.deepEqual(result.steps.map(s=>s.status),['PASS','PASS','FAIL',...Array(7).fill('UNKNOWN')]);
 assert.equal(raw.success,false);assert.match(raw.error,/round-bindings\.ps1/);assert.equal(error.actualError,raw.error);
 for(const key of ['policyReadExecuted','sensitiveScanSubmitted','entered03','resolveExecuted','laterStepsExecuted','round13Started'])assert.equal(result.business[key],false,key);
 assert.equal(result.business.productCodeModified,false);
});

test('step2 pass is supported by actual six route/source bindings and native exit plus cleanup',()=>{
 const imported=read('step01-materials.json'),settled=read('bridge-observe-parsing-04.json').output[0],audit=read('step02-content-audit/step02-audit.json'),native=read('native-originals/native-summary.json');
 assert.equal(imported.status,'PASS');assert.equal(imported.materials.length,6);
 assert.equal(new Set(imported.materials.map(m=>m.materialId)).size,6);
 assert.ok(imported.materials.every(m=>m.status==='PASS'&&m.sourceSha256===m.storedSha256));
 assert.equal(settled.workspaceId,imported.workspace.workspaceId);assert.equal(settled.routeCount,6);assert.deepEqual(settled.errors,[]);
 for(const material of settled.materials){assert.equal(material.routes.length,1);assert.equal(material.routes[0].status,'succeeded');assert.equal(material.routes[0].resultVerified,true);}
 assert.equal(audit.status,'PASS');assert.equal(audit.materialCount,6);assert.equal(audit.originalsVerified,16);assert.equal(audit.orientation.status,'PASS');
 assert.equal(native.workspaceId,imported.workspace.workspaceId);assert.equal(native.sources.length,1);
 assert.deepEqual(native.sources[0].exits.map(e=>[e.pid,e.exitCode,e.terminalState]),[[3136,0,'result']]);
 for(const phase of ['native-cleanup','cleaned','host-close'])assert.ok(native.sources[0].cleanup.some(e=>e.phase===phase&&e.outcome==='passed'));
 assert.equal(settled.navigation.status,'NOT_EXECUTED');assert.equal(settled.navigation.reason,'USER_ORDER_SCAN_BEFORE_03');
});

test('preserved guest manifest proves the missing tool dependency and no sensitive write/navigation replay',()=>{
 const manifest=read('guest-evidence-manifest.json'),names=manifest.files.map(row=>row.path),snapshot=read('protection-and-snapshot.json').newCaseSnapshot.files;
 assert.ok(names.includes('review-ui.ps1'));assert.ok(!names.includes('round-bindings.ps1'));
 assert.ok(!names.some(n=>/step03-(?:recognition|policy-read)\.intent/u.test(n)));
 assert.ok(!snapshot.some(row=>/state-v2\/(?:scan|resolve)\/(?:objects|successors)\//u.test(row.relativePath)));
 const artifactFiles=fs.readdirSync(root);
 assert.ok(!artifactFiles.some(n=>/^input-(?:step03-run-scan|step03-load-policy|load-review|generate-groups)/u.test(n)));
});

test('normal close and protection remain limited to this new case while old evidence bytes stay equal',()=>{
 const closed=read('bridge-close-after-first-error.json').output[0],protection=read('protection-and-snapshot.json'),before=read('protected-host-evidence-before.json'),after=read('protected-host-evidence-after.json');
 assert.equal(closed.before.pid,10128);assert.equal(closed.status,'CLOSED');assert.equal(closed.forceUsed,false);assert.equal(closed.remaining.length,0);assert.equal(closed.r4Step09Executed,false);
 assert.equal(protection.pass,true);assert.equal(protection.directories.length,49);assert.ok(protection.directories.every(r=>r.idMatch&&r.sddlMatch));
 assert.equal(protection.oldPinnedFiles.length,4);assert.ok(protection.oldPinnedFiles.every(r=>r.match));
 assert.equal(protection.network.find(r=>r.Name==='Ethernet0').Status,'Disconnected');assert.equal(protection.network.filter(r=>r.Status==='Up').length,0);
 assert.equal(protection.newCaseSnapshot.sourceFilesNotRemoved,true);assert.equal(protection.newCaseSnapshot.files.length,31);
 assert.equal(before.files.length,376);assert.equal(after.files.length,376);assert.equal(after.pass,true);
 for(const row of before.files){const bytes=fs.readFileSync(path.resolve(repo,row.path));assert.equal(bytes.length,row.bytes);assert.equal(digest(bytes),row.sha256);}
 assert.equal(read('postcheck-final.json').status,'UNKNOWN');
});

test('returned evidence zip and separate tool snapshot match pinned manifests and verified case copy',()=>{
 const manifest=read('guest-evidence-manifest.json'),verified=read('archive-verification.json');
 const zip=fs.readFileSync(path.join(root,'r4-attempt12-evidence-20261115-02.zip'));
 assert.equal(zip.length,manifest.bytes);assert.equal(digest(zip),manifest.sha256);
 assert.equal(verified.status,'PASS');assert.equal(verified.members,173);assert.equal(verified.newCaseSnapshotFiles,31);assert.equal(verified.allMemberSha256,'PASS');assert.equal(verified.crc,'PASS');assert.equal(verified.failedArchivePreservedBytes,0);
 const tools=fs.readFileSync(path.join(root,'tool-preparation/R12-stopped-tools-and-tests.zip'));
 assert.equal(tools.length,190259);assert.equal(digest(tools),'0aca953044ba6486a83950f5a659319885b2f65b558b078dce15870d6e1de8e3');
 assert.equal(read('bridge-package-stopped-evidence.json').success,false);
 assert.equal(read('bridge-package-stopped-evidence-recovery.json').success,true);
});

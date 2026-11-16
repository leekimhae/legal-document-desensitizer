import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

// Frozen evidence only: no VM, product, model, business action or tool script.
const base=fileURLToPath(new URL('../../artifacts/WB-08/r4-full-candidate-20261113/full14-20261116-01/',import.meta.url));
const bytes=name=>fs.readFileSync(path.join(base,name));
const read=name=>JSON.parse(bytes(name).toString('utf8').replace(/^\uFEFF/u,''));
const sha=value=>createHash('sha256').update(value).digest('hex');

test('R14 records the control-state first error and leaves all later business unknown',()=>{
 const r=read('r4-result.json'),raw=read('bridge-step03-load-policy.json');
 assert.equal(r.run,'full14-20261116-01');assert.equal(r.round,14);assert.equal(r.status,'FAIL');
 assert.equal(r.firstFailureStep,3);assert.equal(r.firstFailureClass,'TOOL_FLOW_CONTROL_STATE');
 assert.deepEqual(r.steps.map(s=>s.status),['PASS','PASS','FAIL',...Array(7).fill('UNKNOWN')]);
 assert.ok(r.steps.slice(3).every(s=>!s.executed));assert.equal(raw.success,false);
 assert.equal(raw.error,'R14_FLOW_ERROR_CONTROL_STATE 运行本案识别');assert.equal(r.firstError.error,raw.error);
 assert.equal(raw.identity,'DESKTOP-NTBK127\\小李');assert.equal(raw.elevated,false);assert.equal(raw.session,1);
 assert.equal(raw.remoteSha256,raw.expectedRemoteSha256);
 assert.equal(sha(bytes('tool-preparation/checked-entries/load-policy.ps1')),raw.remoteSha256);
 for(const key of ['sensitiveScanSubmitted','entered03','resolveExecuted','reviewSnapshotValidated','laterStepsExecuted','businessRetried','round15Started','productCodeModified'])assert.equal(r.business[key],false,key);
 assert.equal(r.formalGatesPromoted,false);assert.equal(r.round15Allowed,false);
 assert.equal(read('attempt14-start.once.json').maximumBusinessStarts,1);assert.equal(read('attempt14-start.once.json').nextRoundAllowed,false);
});

test('the new pinned checker ran successfully before the actual policy control visibility failure',()=>{
 const manifest=read('tool-preparation/step03-transfer/manifest.json'),remote=read('tool-preparation/remote-stage-01/remote-21-dependency-check.json');
 assert.equal(remote.status,'REMOTE_21_DEPENDENCIES_PASS');assert.equal(remote.run,'full14-20261116-01');
 assert.equal(remote.manifestSha256,sha(bytes('tool-preparation/step03-transfer/manifest.json')));
 assert.equal(manifest.files.length,21);assert.equal(remote.checks[0].filesChecked,21);assert.equal(remote.loadedBusinessScripts,0);
 assert.equal(manifest.files.find(f=>f.name==='invoke-checked-step03.ps1').sha256,'2b3a76ae58180aaee33b1366de2b4776dd579d0cc1af08455135a8d770282c6a');
 assert.equal(read('bridge-step03-read-on02.json').success,true);
 const control=read('step03-control-audit.json');assert.equal(control.choiceCount,12);assert.deepEqual(control.choiceStateCounts,{On:12});
 assert.equal(control.runControl.name,'运行本案识别');assert.equal(control.runControl.enabled,true);assert.equal(control.runControl.offscreen,true);assert.deepEqual(control.productErrors,[]);
 const row=read('guest-evidence-manifest.json').files.find(f=>f.path===control.policyAfterEntry);assert.equal(row.sha256,control.policyAfterSha256);
});

test('R14 six actual inputs and 16 originals support scan text geometry direction and the natural native exit',()=>{
 const imported=read('step01-materials.json'),settled=read('bridge-observe-parsing-04.json').output[0],content=read('step02-content-audit/step02-audit.json'),native=read('native-lifecycle-audit.json');
 assert.equal(imported.workspace.workspaceId,'2eb5842e-6038-4ab4-9e29-1066d6477dcc');assert.equal(imported.receiptCount,1);assert.equal(imported.materials.length,6);
 for(const m of imported.materials){assert.equal(m.status,'PASS');assert.equal(m.sourceSha256,m.storedSha256);assert.equal(m.sourceBytes,m.storedBytes);}
 assert.equal(settled.page02,true);assert.deepEqual(settled.errors,[]);assert.equal(settled.routeCount,6);
 assert.deepEqual(settled.materials.map(m=>m.materialId).sort(),imported.materials.map(m=>m.materialId).sort());
 for(const m of settled.materials){assert.equal(m.routes.length,1);assert.equal(m.routes[0].status,'succeeded');assert.equal(m.routes[0].attempts.length,1);assert.equal(m.routes[0].resultVerified,true);}
 assert.equal(content.status,'PASS');assert.equal(content.workspaceId,imported.workspace.workspaceId);assert.equal(content.orientation.status,'PASS');assert.equal(Object.keys(content.originals).length,16);
 const scan=content.materials.find(m=>m.name.startsWith('06-'));assert.equal(scan.content.pages.length,2);assert.equal(scan.content.pages.reduce((n,p)=>n+p.blocks,0),14);
 for(const p of scan.content.pages){assert.equal(p.rotation,0);assert.ok(p.groundTruthChecks.every(c=>c.found));}
 assert.equal(native.status,'PASS');assert.equal(native.workspaceId,imported.workspace.workspaceId);assert.equal(native.worker.pid,508);assert.equal(native.worker.exitCode,0);assert.equal(native.worker.terminalState,'result');assert.equal(native.streamsVerified,12);
 assert.equal(native.scanRoute.attempts.length,1);assert.equal(native.scanRoute.attempts[0].engineVersion,'paddleocr-3.7.0');
 for(const phase of ['native-cleanup','cleaned','host-close'])assert.ok(native.lifecycle.some(row=>row.phase===phase&&row.outcome==='passed'));
});

test('closed case evidence proves no sensitive submission or resolve was performed after the first error',()=>{
 const audit=read('step03-control-audit.json');assert.deepEqual(audit.sensitiveIntentEntries,[]);assert.deepEqual(audit.scanOrResolveContainerEntries,[]);
 assert.equal(audit.sensitiveLedgers.length,2);assert.ok(audit.sensitiveLedgers.every(r=>r.bytes===0));assert.equal(audit.entered03,false);
 const files=read('guest-evidence-manifest.json').files;
 for(const name of ['step03-recognition.intent.json','step03-initial-groups.intent.json','step03-review-data-read.intent.json'])assert.ok(!files.some(f=>f.path===name));
 assert.ok(!files.some(f=>f.path.startsWith('new-case-after-normal-close/')&&/\/state-v2\/(scan|resolve)\/.*\/container\.json$/u.test(f.path)));
});

test('normal close and bounded preservation leave 64 old directories four pins and 2333 host originals unchanged',()=>{
 const closed=read('normal-close.json'),protection=read('protection-and-snapshot.json'),before=read('protected-host-evidence-before.json'),after=read('protected-host-evidence-after.json');
 assert.equal(closed.before.pid,3428);assert.equal(closed.normalCloseRequested,true);assert.equal(closed.forceUsed,false);assert.equal(closed.status,'CLOSED');assert.deepEqual(closed.remaining,[]);
 assert.equal(protection.pass,true);assert.equal(protection.directories.length,64);assert.ok(protection.directories.every(d=>d.idMatch&&d.sddlMatch));assert.equal(protection.oldPinnedFiles.length,4);assert.ok(protection.oldPinnedFiles.every(f=>f.match));
 assert.equal(protection.newCaseSnapshot.files.length,31);assert.equal(protection.newCaseSnapshot.sourceFilesNotRemoved,true);assert.equal(protection.newCaseSnapshot.rawRecoveredMappingCopied,false);assert.ok(protection.networkAfterCopy.every(n=>n.Status==='Disconnected'));
 assert.equal(before.files.length,2333);assert.equal(after.filesChecked,before.files.length);assert.equal(after.unchanged,true);assert.deepEqual(after.differences,[]);
 const post=read('postcheck-final.json');assert.equal(post.run,'full14-20261116-01');assert.equal(post.status,'UNKNOWN');assert.deepEqual(post.observedFailures,[]);assert.ok(post.unknown.length>0);assert.equal(post.mutationsPerformed,false);
});

test('the actual CRC-checked archive binds all members and the 31 copied files without recovered plaintext',()=>{
 const proof=read('archive-verification.json'),manifest=read('guest-evidence-manifest.json');
 assert.equal(proof.status,'PASS');assert.equal(proof.members,249);assert.equal(proof.crc,'PASS');assert.equal(proof.allMemberSha256,'PASS');assert.equal(proof.snapshotFiles,31);assert.equal(proof.naturalCloseVerified,true);
 assert.equal(sha(bytes('r4-attempt14-evidence-20261116.zip')),proof.archiveSha256);assert.equal(proof.archiveSha256,manifest.sha256);assert.equal(manifest.files.length,proof.members);
 assert.equal(proof.recoveredMappingPlaintextInArchive,false);assert.equal(proof.sourceFilesNotRemoved,true);assert.equal(proof.businessRetried,false);
});

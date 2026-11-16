import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

// Immutable acceptance records only; never invokes the bridge, VM or product.
const base=fileURLToPath(new URL('../../artifacts/WB-08/r4-full-candidate-20261113/full15-20261116-01/',import.meta.url));
const bytes=name=>fs.readFileSync(path.join(base,name));
const read=name=>JSON.parse(bytes(name).toString('utf8').replace(/^\uFEFF/u,''));
const sha=value=>createHash('sha256').update(value).digest('hex');

test('R15 stops at the host create-dispatch error and preserves nine unknown steps',()=>{
 const result=read('r4-result.json'),error=read('first-error.json');
 assert.equal(result.run,'full15-20261116-01');assert.equal(result.round,15);assert.equal(result.status,'FAIL');
 assert.equal(result.firstFailureStep,1);assert.equal(result.firstFailureClass,'TOOL_FLOW_HOST_STAGED_NAME_COLLISION');
 assert.deepEqual(result.steps.map(s=>s.status),['FAIL',...Array(9).fill('UNKNOWN')]);
 assert.ok(result.steps.every(s=>s.businessEntryExecuted===false));
 assert.equal(error.code,'STAGED_NAME_COLLISION');assert.equal(error.command[3],'create-positive');
 assert.equal(error.command.at(-1).split('/').at(-1),'action-create-positive.ps1');
 assert.match(bytes('first-error-runtime.stderr.txt').toString('utf8'),/STAGED_NAME_COLLISION action-create-positive\.ps1/u);
 assert.equal(error.guardBeforeAnyGuestCall,true);assert.equal(error.retryOrRelabelPerformed,false);
 assert.equal(error.productStartCount,1);assert.equal(error.nextRoundStarted,false);
 assert.equal(read('r4-start.once.json').maxProductStart,1);assert.equal(read('r4-start.once.json').nextRoundAllowed,false);
 for(const name of ['input-create-positive.json','bridge-create-positive.json','positive-case.json','step01-materials.json'])assert.equal(fs.existsSync(path.join(base,name)),false,name);
 assert.equal(result.productStarted,true);assert.equal(result.workspaceId,null);assert.equal(result.formalGatesPromoted,false);
});

test('the frozen tool source matches the rejected dispatcher and all 195 source snapshots',()=>{
 const manifest=read('tool-preparation/prepared-tools-manifest.json');assert.equal(manifest.files,195);assert.equal(manifest.rows.length,195);
 for(const row of manifest.rows){const actual=bytes(path.join('tool-preparation',row.snapshot));assert.equal(actual.length,row.bytes);assert.equal(sha(actual),row.sha256,row.snapshot);}
 assert.equal(sha(bytes('tool-preparation/prepared-tools-snapshot/r4-full15/bridge.mjs')),read('first-error.json').sourceSha256);
 const remote=read('tool-preparation/remote-stage-01/remote-21-dependency-check.json'),deps=read('tool-preparation/step03-transfer/manifest.json');
 assert.equal(remote.status,'REMOTE_21_DEPENDENCIES_PASS');assert.equal(remote.run,'full15-20261116-01');assert.equal(remote.manifestSha256,sha(bytes('tool-preparation/step03-transfer/manifest.json')));
 assert.equal(deps.files.length,21);assert.equal(deps.entrypoints.length,15);assert.equal(remote.checks[0].filesChecked,21);assert.equal(remote.existingPreparationFilesVerified,35);assert.equal(remote.alreadyIdentical21Members.length,4);assert.equal(remote.loadedBusinessScripts,0);
 assert.equal(read('tool-preparation/validation-summary.json').runBindingAndCurrentAuditTests,40);
});

test('R15 normally closes only its observed PID and true process start, without completing step9',()=>{
 const started=read('bridge-read-initial-ready-01.json').output[0].product;
 const closed=read('bridge-close-before-case-failure.json');assert.equal(closed.success,true);assert.equal(closed.identity,'DESKTOP-NTBK127\\小李');assert.equal(closed.elevated,false);assert.equal(closed.session,1);
 const c=closed.output[0];assert.equal(c.before.pid,5804);assert.equal(c.before.pid,started.mainPid);assert.equal(c.before.startedUtc,started.startedUtc);assert.equal(c.before.path,started.exe);
 assert.equal(c.normalCloseRequested,true);assert.equal(c.forceUsed,false);assert.equal(c.status,'CLOSED');assert.deepEqual(c.remaining,[]);
 assert.equal(c.caseNotCreated,true);assert.equal(c.workspaceId,null);assert.equal(c.round16Started,false);
 assert.equal(read('r4-result.json').steps[8].status,'UNKNOWN');
});

test('old host evidence remains unchanged after the failed round',()=>{
 const before=read('protected-host-evidence-before.json'),after=read('protected-host-evidence-after.json');
 assert.equal(before.files.length,3358);assert.equal(after.filesChecked,before.files.length);assert.equal(after.unchanged,true);assert.deepEqual(after.differences,[]);
 const ordinary=read('preflight-connection/ordinary-context.json');assert.equal(ordinary.success,true);assert.equal(ordinary.context.elevated,false);assert.equal(ordinary.context.session,1);assert.equal(ordinary.context.effectivePolicy,'Restricted');assert.equal(ordinary.context.processPolicy,null);
 assert.equal(read('preflight-binding.json').frozenDirectoryCount,76);assert.equal(read('preflight-connection/frozen-directories-annex.json').frozenDirectories.length,5);
});

test('the copied archive and postcheck prove no new case or business evidence was fabricated',()=>{
 const result=read('r4-result.json'),verified=read(result.closeout.verification),manifest=read(result.closeout.manifest),report=read(result.closeout.report);
 assert.equal(verified.status,'PASS');assert.equal(sha(bytes(result.closeout.archive)),verified.archiveSha256);assert.equal(manifest.sha256,verified.archiveSha256);
 assert.equal(report.caseNotCreated,true);assert.equal(report.workspaceId,null);assert.equal(report.step01Fabricated,false);assert.equal(report.workspaceUUIDSetUnchanged,true);
 assert.equal(report.outputFiles,0);assert.equal(report.publishDirectories,0);assert.equal(report.directories.length,81);assert.ok(report.directories.every(d=>d.idMatch&&d.sddlMatch));
 assert.equal(report.oldPinnedFiles.length,4);assert.ok(report.oldPinnedFiles.every(f=>f.match));assert.equal(report.protectedEvidenceFiles.length,7);assert.ok(report.protectedEvidenceFiles.every(f=>f.match));
 assert.equal(report.preservedCases.length,2);assert.deepEqual(report.preservedCases.map(c=>c.expectedFiles).sort((a,b)=>a-b),[13,31]);assert.ok(report.preservedCases.every(c=>c.pass));
 assert.equal(report.sourceFilesNotMoved,true);assert.equal(report.oldCasesNotCopied,true);assert.equal(report.caseContentCopied,false);assert.equal(report.round16Started,false);
 assert.ok(report.network.every(n=>n.Status==='Disconnected'));assert.ok(report.networkAfter.every(n=>n.Status==='Disconnected'));
 assert.equal(report.contextUnchanged,true);for(const context of [report.contextBefore,report.contextAfter]){assert.equal(context.identity,'DESKTOP-NTBK127\\小李');assert.equal(context.elevated,false);assert.equal(context.session,1);assert.equal(context.apartment,'STA');assert.equal(context.effectivePolicy,'Restricted');assert.equal(context.processPolicy,null);assert.equal(context.policyList.length,5);assert.ok(context.policyList.every(p=>p.policy==='Undefined'));}
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'../../../../..');
const read=p=>readFileSync(resolve(root,p),'utf8'),hash=b=>createHash('sha256').update(b).digest('hex');
const receipt=JSON.parse(readFileSync(resolve(here,'receipt.json')));

test('process screenshot preserves exact received bytes and PNG dimensions',()=>{
 const b=readFileSync(resolve(here,receipt.screenshot.file));
 assert.equal(b.length,107372);assert.equal(hash(b),'7faccd75a5a0285918b8b72bc06f5358d379e0c66914182b51cdbaf799c6d2dc');
 assert.equal(hash(b),receipt.screenshot.sha256);assert.equal(b.readUInt32BE(16),645);assert.equal(b.readUInt32BE(20),176);
});
test('both processes and zero CPU are observed in the Electron group without inventing PIDs or window visibility',()=>{
 assert.equal(receipt.userStatement,'好像都有');assert.equal(receipt.observed.expandedApplicationGroup,'Electron (7)');
 for(const k of ['pathBrokerExeVisibleInGroup','secretPromptExeVisibleInGroup'])assert.equal(receipt.observed[k],true,k);
 for(const k of ['pathBrokerCpuShownPercent','secretPromptCpuShownPercent'])assert.equal(receipt.observed[k],0,k);
 for(const k of ['pidColumnVisible','nativePromptWindowVisibleInScreenshot','workspaceIdentityVisibleInScreenshot','publishedReleaseIdVisibleInScreenshot'])assert.equal(receipt.observed[k],false,k);
 for(const [k,v] of Object.entries(receipt.claims))assert.equal(v,['targetPromptProcessPresenceUiObserved','targetBrokerProcessPresenceUiObserved'].includes(k),k);
 assert.match(receipt.context.promptWindowNotSeenEvidence,/prior recovery screenshot plus direct user reports/);
});
test('new screenshot corrects the historical search conclusion and limited fix remains unverified',()=>{
 const prior=JSON.parse(read('artifacts/WB-08/remote-ui-20261013/diagnostics/mapping-create-busy-no-prompt-ui-20261016/receipt.json'));
 assert.equal(prior.taskManagerUserReport.secretPromptPresentAtQuery,false);
 assert.ok(prior.userAnswers.some(x=>x.answer===receipt.correction.priorUserReport));
 assert.equal(receipt.correction.priorReportPreserved,true);assert.equal(receipt.correction.newScreenshotCorrectsPriorSearchConclusion,true);
 const probe=JSON.parse(read('artifacts/WB-08/prompt-visibility-probe-20261016/result.json'));
 assert.equal(probe.visibilityContrastObserved,true);assert.equal(probe.hypothesisSupported,false);
 assert.equal(receipt.developerVisibilityProbe.targetRootCauseProven,false);
 assert.match(receipt.limitedFix.authorizedScope,/windowsHide:false/);assert.match(receipt.limitedFix.authorizedScope,/real native-window visibility regression/);
 assert.equal(receipt.limitedFix.implementationInProgressInExistingWorktree,true);
 for(const k of ['fixSuccessVerified','newPackageBuilt','targetRetestPassed'])assert.equal(receipt.limitedFix[k],false,k);
});
test('process screenshot remains an immutable checkpoint while later work advances',()=>{
 const o=JSON.parse(read('artifacts/WB-08/remote-ui-20261013/observed-run.json')).mappingBootstrapTargetRetest20261016;
 const checkpoint=o.checkpoints.find(x=>x.id==='mapping-prompt-processes-ui');
 assert.equal(checkpoint.checkpointAtObservation,receipt.nextCheckpoint);assert.equal(receipt.currentRoundCompleted,false);
 assert.equal(o.secretPromptPresentInElectronGroupUiObserved,true);assert.equal(o.pathBrokerPresentInElectronGroupUiObserved,true);
 for(const id of ['installer-applied-ui','mapping-missing-ready-ui','mapping-create-busy-no-prompt-ui','prompt-absent-in-details-user-report','mapping-prompt-processes-ui'])assert.ok(o.checkpoints.some(x=>x.id===id),id);
 const h=read('docs/verification/WB-08-本轮恢复复验交接-20261016.md');
 for(const text of ['mapping-prompt-processes-ui-20261016/receipt.json','mapping-create-busy-no-prompt-ui-20261016/receipt.json','prompt-visibility-probe-20261016/result.json'])assert.ok(h.includes(text),text);
 for(const k of ['currentRoundCompleted','productCodeChangedByThisObservation','cleanEnvironmentVerified','offlineVerified','functionalAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09HandoffReady'])assert.equal(receipt[k],false,k);
});
test('all 25 inherited byte states and both deleted ZIPs remain unchanged in the evidence checkout',()=>{
 const prior=JSON.parse(read('artifacts/WB-08/remote-ui-20261013/diagnostics/mapping-bootstrap-applied-ui-20261016/preexisting-state.json'));
 assert.equal(prior.entries.length,25);assert.equal(prior.entries.filter(x=>x.missing&&x.path.endsWith('.zip')).length,2);
 for(const p of prior.entries){const f=resolve(root,p.path);if(p.missing)assert.equal(existsSync(f),false,p.path);else assert.equal(hash(readFileSync(f)),p.sha256,p.path);}
 assert.equal(spawnSync('git',['diff','--quiet','HEAD','--','desktop','contracts','tools','tests'],{cwd:root,windowsHide:true}).status,0);
});

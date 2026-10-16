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

test('busy screenshot preserves exact received bytes and dimensions',()=>{
 const b=readFileSync(resolve(here,receipt.screenshot.file));
 assert.equal(b.length,430995);assert.equal(hash(b),'19dd23b641ac1f8d953dfe73bce100a5410c37e683b6ace4855e7e25e011cc1a');
 assert.equal(hash(b),receipt.screenshot.sha256);assert.equal(b.readUInt32BE(16),1920);assert.equal(b.readUInt32BE(20),1080);
});
test('observed disabled controls and user answers do not become mapping success or an invented duration',()=>{
 assert.equal(receipt.observed.mappingStateLabel,'尚未创建');assert.equal(receipt.observed.mappingAndRecoveryActionButtonsAppearDisabled,true);
 assert.equal(receipt.observed.successMessageVisible,false);assert.equal(receipt.observed.errorMessageVisible,false);
 assert.deepEqual(receipt.userAnswers.map(x=>x.answer),['一直没有出现口令窗口','超过3分钟Alt+Tab也没有','任务管理器“详细信息”没有 SecretPrompt.exe']);
 assert.match(receipt.durationEvidence,/only the direct user report of more than three minutes/);
 for(const k of ['secretPromptPresentAtQuery','pathBrokerPresenceKnown','processScreenshotReceived','pidAndCpuReceived','promptNeverStartedProven','promptAlreadyExitedProven'])assert.equal(receipt.taskManagerUserReport[k],false,k);
 const prior=JSON.parse(read('artifacts/WB-08/remote-ui-20261013/diagnostics/mapping-missing-ready-ui-20261016/receipt.json'));
 assert.equal(receipt.context.expectedWorkspaceId,prior.observed.workspaceId);
 for(const [k,v] of Object.entries(receipt.claims))assert.equal(v,k==='createAttemptUiPendingObserved',k);
});
test('source review remains bounded and next step preserves the pending target operation',()=>{
 const review=JSON.parse(readFileSync(resolve(here,'source-review.json')));
 assert.equal(review.readOnly,true);assert.equal(review.targetRootCauseProven,false);assert.equal(review.targetRuntimeStageProven,false);
 assert.equal(review.encryptionJobStartBeforePrompts,false);assert.equal(receipt.nextCheckpoint,'AWAITING_PREPROMPT_DIAGNOSTIC');
 assert.equal(review.targetProcessEvidenceReceived,true);assert.equal(review.targetPromptNeverStartedProven,false);assert.equal(review.targetPromptAlreadyExitedProven,false);
 const probe=JSON.parse(read('artifacts/WB-08/prompt-visibility-probe-20261016/result.json'));
 assert.equal(probe.trials.find(x=>x.windowsHide===true).observer.windows[0].visibleBefore,false);
 assert.equal(probe.trials.find(x=>x.windowsHide===false).observer.windows[0].visibleBefore,true);
 assert.equal(probe.visibilityContrastObserved,true);assert.equal(probe.hypothesisSupported,false);
 for(const r of [receipt.developerVisibilityProbe,review.developerVisibilityProbe]){assert.equal(r.visibilityContrastObserved,true);assert.equal(r.strictHypothesisSupported,false);assert.equal(r.targetHangAssociationEstablished,false);}
 for(const text of ['Keep the application open','pre-prompt diagnostic plan','never started or already exited','Do not end processes','click create again','standalone prompt'])assert.ok(receipt.nextStep.includes(text),text);
 for(const k of ['currentRoundCompleted','productCodeChanged','cleanEnvironmentVerified','offlineVerified','functionalAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09HandoffReady'])assert.equal(receipt[k],false,k);
});
test('historical busy and absent-search checkpoints remain immutable after later process evidence',()=>{
 const o=JSON.parse(read('artifacts/WB-08/remote-ui-20261013/observed-run.json')).mappingBootstrapTargetRetest20261016;
 const absentCheckpoint=o.checkpoints.find(x=>x.id==='prompt-absent-in-details-user-report');
 assert.equal(absentCheckpoint.checkpointAtObservation,receipt.nextCheckpoint);
 assert.equal(o.currentRoundCompleted,false);assert.equal(o.targetRootCauseProven,false);
 for(const id of ['installer-applied-ui','mapping-missing-ready-ui','mapping-create-busy-no-prompt-ui','prompt-absent-in-details-user-report'])assert.ok(o.checkpoints.some(x=>x.id===id),id);
 const h=read('docs/verification/WB-08-本轮恢复复验交接-20261016.md');
 for(const text of ['mapping-create-busy-no-prompt-ui-20261016/receipt.json','mapping-missing-ready-ui-20261016/receipt.json','mapping-bootstrap-applied-ui-20261016/receipt.json','prompt-visibility-probe-20261016/result.json',receipt.context.expectedWorkspaceId])assert.ok(h.includes(text),text);
 const historical=JSON.parse(read('artifacts/WB-08/remote-ui-20261013/diagnostics/mapping-missing-ready-ui-20261016/receipt.json'));
 assert.equal(historical.observed.createButtonAppearsEnabled,true);assert.equal(historical.currentRoundCompleted,false);
});
test('all 25 inherited byte states and deleted ZIPs remain preserved without product changes',()=>{
 const prior=JSON.parse(read('artifacts/WB-08/remote-ui-20261013/diagnostics/mapping-bootstrap-applied-ui-20261016/preexisting-state.json'));
 assert.equal(prior.entries.length,25);assert.equal(prior.entries.filter(x=>x.missing&&x.path.endsWith('.zip')).length,2);
 for(const p of prior.entries){const f=resolve(root,p.path);if(p.missing)assert.equal(existsSync(f),false,p.path);else assert.equal(hash(readFileSync(f)),p.sha256,p.path);}
 assert.equal(spawnSync('git',['diff','--quiet','HEAD','--','desktop','contracts','tools','tests'],{cwd:root,windowsHide:true}).status,0);
});

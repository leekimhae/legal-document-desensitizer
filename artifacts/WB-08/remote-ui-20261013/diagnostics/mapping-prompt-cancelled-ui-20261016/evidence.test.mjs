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

test('cancelled recovery screenshot preserves exact bytes and dimensions',()=>{
 const b=readFileSync(resolve(here,receipt.screenshot.file));
 assert.equal(b.length,418800);assert.equal(hash(b),'bd78a8f9034ea6f3c563bae1dae6bcd76dae4ba775098277d9d3a4b6457ce3f1');
 assert.equal(hash(b),receipt.screenshot.sha256);assert.equal(b.readUInt32BE(16),1920);assert.equal(b.readUInt32BE(20),1080);
});
test('reported normal cancel and recovered controls do not become fresh mapping verification',()=>{
 assert.equal(receipt.userReportedToolResult.result,'CANCELLED_OWNED_PROMPT');assert.equal(receipt.userReportedToolResult.exitCode,0);
 assert.equal(receipt.userReportedToolResult.rawToolReportOrConsoleScreenshotReceived,false);
 assert.equal(receipt.observed.mappingReadAndCreateButtonsAppearEnabled,true);assert.equal(receipt.observed.auditReadAndIntegrityButtonsAppearEnabled,true);
 assert.equal(receipt.observed.errorCode,'SENSITIVE_VAULT_KEY_UNAVAILABLE');assert.equal(receipt.observed.mappingStateLabel,'尚未创建');
 for(const k of ['mappingStateIsFreshlyReadAfterCancelProven','workspaceIdentityVisibleInScreenshot','publishedReleaseIdVisibleInScreenshot'])assert.equal(receipt.observed[k],false,k);
 for(const [k,v] of Object.entries(receipt.claims))assert.equal(v,['normalCancelToolSuccessUserReported','controlsRecoveredUiObserved','errorConsistentWithNormalCancel'].includes(k),k);
});
test('local regression secret-input scope is explicit and package facts remain pending at this event',()=>{
 const summary=JSON.parse(read('artifacts/WB-08/prompt-cancel-tool-20261016/handoff-status.json'));
 const regression=summary.productFix.localRegression;
 assert.equal(regression.visibilityProbeSecretInputPerformed,false);assert.equal(regression.syntheticPassphraseInputInContractTests,true);
 assert.equal(regression.visibilityProbeSecretChannelBytes,0);assert.equal(Object.hasOwn(regression,'secretInputPerformed'),false);
 assert.equal(receipt.packageAtObservation.capturedNativeError,1175);assert.equal(receipt.packageAtObservation.narrowRetryPassed,9);
 assert.equal(receipt.packageAtObservation.final19Plus9MatrixState,'RUNNING');assert.equal(receipt.packageAtObservation.zipCreated,false);
 assert.equal(receipt.packageAtObservation.targetInstalled,false);assert.match(receipt.nextStep,/closed normally using its X button/);assert.match(receipt.nextStep,/Do not retry creation/);
 const delivery=JSON.parse(read('artifacts/WB-08/prompt-visibility-fix-20261016/delivery.json'));
 assert.equal(delivery.patchReadyForTargetRetest,true);assert.equal(delivery.zip.members,15);
 assert.equal(delivery.verification.finalExactRetrySuite.passed,29);assert.equal(delivery.verification.finalExactRetrySuite.exitCode,0);
 const ready=JSON.parse(read('artifacts/WB-08/remote-ui-20261013/observed-run.json')).mappingBootstrapTargetRetest20261016.checkpoints.find(x=>x.id==='prompt-visibility-patch-ready-local');
 assert.equal(ready.zipSha256,delivery.zip.sha256);assert.equal(ready.zipBytes,delivery.zip.bytes);assert.equal(ready.targetInstalledAtObservation,false);
 assert.equal(summary.incrementalRepairPackage.zip.sha256,delivery.zip.sha256);assert.equal(summary.incrementalRepairPackage.final19Plus10Matrix.passed,29);
});
test('cancel result is immutable checkpoint history and round acceptance remains pending',()=>{
 const o=JSON.parse(read('artifacts/WB-08/remote-ui-20261013/observed-run.json')).mappingBootstrapTargetRetest20261016;
 const checkpoint=o.checkpoints.find(x=>x.id==='mapping-prompt-cancelled-ui');assert.equal(checkpoint.checkpointAtObservation,receipt.nextCheckpoint);
 for(const id of ['installer-applied-ui','mapping-missing-ready-ui','mapping-create-busy-no-prompt-ui','prompt-absent-in-details-user-report','mapping-prompt-processes-ui','owned-prompt-cancel-tool-ready'])assert.ok(o.checkpoints.some(x=>x.id===id),id);
 const h=read('docs/verification/WB-08-本轮恢复复验交接-20261016.md');
 for(const text of ['mapping-prompt-cancelled-ui-20261016/receipt.json','mapping-prompt-processes-ui-20261016/receipt.json','mapping-create-busy-no-prompt-ui-20261016/receipt.json'])assert.ok(h.includes(text),text);
 for(const k of ['currentRoundCompleted','productCodeChangedByThisObservation','functionalAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09HandoffReady'])assert.equal(receipt[k],false,k);
});
test('all inherited states and both deleted ZIPs remain preserved without new product changes',()=>{
 const prior=JSON.parse(read('artifacts/WB-08/remote-ui-20261013/diagnostics/mapping-bootstrap-applied-ui-20261016/preexisting-state.json'));
 assert.equal(prior.entries.length,25);assert.equal(prior.entries.filter(x=>x.missing&&x.path.endsWith('.zip')).length,2);
 for(const p of prior.entries){const f=resolve(root,p.path);if(p.missing)assert.equal(existsSync(f),false,p.path);else assert.equal(hash(readFileSync(f)),p.sha256,p.path);}
 assert.equal(spawnSync('git',['diff','--quiet','HEAD','--','desktop','contracts','tools','tests'],{cwd:root,windowsHide:true}).status,0);
});

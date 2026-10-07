import assert from 'node:assert/strict';
import test from 'node:test';
import {packagedReleaseOutcome} from '../../tools/portable/packaged-release-ipc-report.mjs';
import {historical,recordedHistoricalBindings,verifyCurrentV2Package} from './fixtures/wb05-historical-contract.mjs';
test('historical v1 delivered IPC journey retains the exact accepted publication and restarted isolated reading receipt',()=>{
 const report=historical('artifacts/WB-04/packaged-release-ui.json'),result=packagedReleaseOutcome(report);assert.equal(result.ok,true,result.message);
 recordedHistoricalBindings(report.sourceHashes);
 for(const path of ['out/main/index.js','out/preload/index.js','out/native/SidecarHost.exe','out/native/PathBroker.exe','out/native/MineruHost.exe',
  'python-core/desensitizer_core/sidecar_worker.py','python-core/desensitizer_core/publish/atomic_release.py','python-core/desensitizer_core/publish/agent_access.py'])assert.ok(report.packageBindings[path]);
 for(const row of Object.values(report.packageBindings)){assert.match(row.current,/^[a-f0-9]{64}$/u);assert.equal(row.packaged,row.current);}
 for(const phase of report.phases.slice(1))assert.equal(phase.transcript.packageEntry.sha256,report.packageBindings['out/main/index.js'].packaged);
});
test('WB05 current v2 IPC package independently binds the complete current payload, raw evidence and real controls',async()=>{await verifyCurrentV2Package();});

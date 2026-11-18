import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {assertAuthorization,assertMeasurement,buildTaskSpec,run,task,toolNames} from '../../tools/wb08/p2-baseline-measurement/transport.mjs';

test('the task binds only the new ordinary-session baseline entry and a pinned manifest', () => {
  const spec=buildTaskSpec('a'.repeat(64),'b'.repeat(64));
  assert.ok(spec.dispatch.includes(task));
  assert.match(spec.dispatch, /-LogonType Interactive -RunLevel Limited/u);
  assert.match(spec.argument, /^-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand /u);
  assert.ok(spec.bootstrap.includes("-ManifestSha256 '" + 'a'.repeat(64) + "'"));
  assert.ok(spec.bootstrap.includes('b'.repeat(64)));
  assert.doesNotMatch(spec.dispatch, /ExecutionPolicy|p2-readiness-diag|Start-Process|start-portable/u);
  assert.equal(toolNames.length,8);
  assert.ok(!toolNames.includes('runner.ps1'));
  const parser="$t=$null;$e=$null;$txt=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()));$null=[Management.Automation.Language.Parser]::ParseInput($txt,[ref]$t,[ref]$e);if($e.Count){exit 1}";
  for(const code of [spec.bootstrap,spec.dispatch]){
    const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(parser,'utf16le').toString('base64')],{
      input:Buffer.from(code).toString('base64'),encoding:'utf8',windowsHide:true,timeout:10000,
    });
    assert.equal(r.status,0,String(r.error??'')+r.stderr);
  }
});

test('authorization refuses an extra measurement, a permit, and a replacement manifest', () => {
  const manifestSha256='a'.repeat(64);
  const auth={run,maxMeasurements:1,permitAllowed:false,productStartsAllowed:0,uiaSamplesAllowed:0,
    manifestSha256,priorResultSha256:'c8fa020f1799c7a06c9b7e2527e7503ec7cd9084bf96788b52214c9be7f8bd74'};
  assert.doesNotThrow(()=>assertAuthorization(auth,manifestSha256));
  assert.throws(()=>assertAuthorization(auth,'b'.repeat(64)));
  assert.throws(()=>assertAuthorization({...auth,maxMeasurements:2},manifestSha256));
  assert.throws(()=>assertAuthorization({...auth,permitAllowed:true},manifestSha256));
});

function fixture() {
  return {schemaVersion:1,kind:'WB08_P2_BASELINE_MEASUREMENT_RESULT',run,status:'OBSERVED',scope:'DUAL_BASELINE_ONLY',
    productStarts:0,uiaSamples:0,permits:0,measurements:1,maxMeasurements:1,nextP2Allowed:false,nextStageAllowed:false,
    context:{identity:'DESKTOP-NTBK127\\小李',session:1,elevated:false,psVersion:'5.1.1.1',apartment:'STA',
      effectivePolicy:'Restricted',processPolicy:null,
      scopes:['CurrentUser','LocalMachine','MachinePolicy','Process','UserPolicy'].map(scope=>({scope,policy:'Undefined'}))},
    network:[{name:'Ethernet0',status:'Disconnected'}],
    measurement:{calls:{warmup:1,initialize:1,stop:1},initialized:{status:'READY',frameCount:2},stopped:{frameCount:2},
      observation:{firstRowAudit:{passed:true},secondEntry:{snapshotEntered:true}}}};
}

test('result validation allows first-terminal failures but refuses extra frames, source rows or launch', () => {
  assert.doesNotThrow(()=>assertMeasurement(fixture()));
  for(const changes of [{permits:1},{productStarts:1},{uiaSamples:1},{measurements:2},{nextStageAllowed:true}]){
    assert.throws(()=>assertMeasurement({...fixture(),...changes}));
  }
  const t=fixture();t.context.elevated=true;assert.throws(()=>assertMeasurement(t));
  const third=fixture();third.measurement.stopped.frameCount=3;assert.throws(()=>assertMeasurement(third));
  const refresh=fixture();refresh.measurement.calls.refresh=1;assert.throws(()=>assertMeasurement(refresh));
  assert.throws(()=>assertMeasurement({...fixture(),resultDetail:{rows:[{name:'PRIVATE'}]}}));
  const blocked=fixture();blocked.status='BLOCKED';blocked.measurement.initialized={status:'BLOCKED',frameCount:1};
  blocked.measurement.stopped.frameCount=1;blocked.measurement.observation.secondEntry.snapshotEntered=false;
  assert.doesNotThrow(()=>assertMeasurement(blocked));
});

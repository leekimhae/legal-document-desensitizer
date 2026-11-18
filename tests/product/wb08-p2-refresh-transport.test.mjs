import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {assertAuthorization,assertMeasurement,buildTaskSpec,run,task,toolNames} from '../../tools/wb08/p2-refresh-measurement/transport.mjs';

test('the once-only refresh task binds ordinary identity, original policy and a pinned UTF-8 entry', () => {
  const spec=buildTaskSpec('a'.repeat(64),'b'.repeat(64));
  assert.ok(spec.dispatch.includes(task));
  assert.match(spec.dispatch, /-LogonType Interactive -RunLevel Limited/u);
  assert.match(spec.argument, /^-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand /u);
  assert.ok(spec.bootstrap.includes("-ManifestSha256 '" + 'a'.repeat(64) + "'"));
  assert.ok(spec.bootstrap.includes('b'.repeat(64)));
  assert.doesNotMatch(spec.dispatch, /ExecutionPolicy|p2-readiness-diag|Start-Process|start-portable/u);
  assert.equal(toolNames.length,8);
  const parser="$t=$null;$e=$null;$txt=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()));$null=[Management.Automation.Language.Parser]::ParseInput($txt,[ref]$t,[ref]$e);if($e.Count){exit 1}";
  for(const code of [spec.bootstrap,spec.dispatch]){
    const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(parser,'utf16le').toString('base64')],{
      input:Buffer.from(code).toString('base64'),encoding:'utf8',windowsHide:true,timeout:10000,
    });
    assert.equal(r.status,0,String(r.error??'')+r.stderr);
  }
});

test('manifest authorization refuses another refresh, permit, or a self-consistent replacement closure', () => {
  const manifestSha256='a'.repeat(64);
  const auth={run,maxRefreshes:1,permitAllowed:false,productStartsAllowed:0,uiaSamplesAllowed:0,
    manifestSha256,priorResultSha256:'d95422006ef5f2794cb415dac14e105c4a816b61e5d6db530e4e7a1376654150'};
  assert.doesNotThrow(()=>assertAuthorization(auth,manifestSha256));
  assert.throws(()=>assertAuthorization(auth,'b'.repeat(64)));
  assert.throws(()=>assertAuthorization({...auth,maxRefreshes:2},manifestSha256));
  assert.throws(()=>assertAuthorization({...auth,permitAllowed:true},manifestSha256));
});

function fixture() {
  return {schemaVersion:1,kind:'WB08_P2_REFRESH_MEASUREMENT_RESULT',run,status:'OBSERVED',scope:'READY_REFRESH_ONLY',
    productStarts:0,uiaSamples:0,permits:0,measurements:1,maxMeasurements:1,nextP2Allowed:false,nextStageAllowed:false,
    branch:'NO_QUEUE_PERIODIC_TAIL',original07Branch:'UNKNOWN',
    context:{identity:'DESKTOP-NTBK127\\小李',session:1,elevated:false,psVersion:'5.1.1.1',apartment:'STA',
      effectivePolicy:'Restricted',processPolicy:null,
      scopes:['CurrentUser','LocalMachine','MachinePolicy','Process','UserPolicy'].map(scope=>({scope,policy:'Undefined'}))},
    network:[{name:'Ethernet0',status:'Disconnected'}],
    measurement:{calls:{warmup:1,initialize:1,startupReport:1,refresh:1,stop:1},
      startup:{status:'READY',frameCount:2},refreshed:{status:'READY',frameCount:3}}};
}

test('a single refresh result may capture a rejection, but no permit, launch or repeat', () => {
  assert.doesNotThrow(()=>assertMeasurement(fixture()));
  for(const changes of [{permits:1},{productStarts:1},{uiaSamples:1},{measurements:2},{nextStageAllowed:true}]){
    assert.throws(()=>assertMeasurement({...fixture(),...changes}));
  }
  const t=fixture();t.context.elevated=true;assert.throws(()=>assertMeasurement(t));
  const bad=fixture();bad.measurement.refreshed.frameCount=4;assert.throws(()=>assertMeasurement(bad));
  assert.throws(()=>assertMeasurement({...fixture(),resultDetail:{commandLine:'PRIVATE'}}));
  const blocked=fixture();blocked.status='BLOCKED';blocked.measurement.refreshed.status='BLOCKED';
  assert.doesNotThrow(()=>assertMeasurement(blocked));
  const noRefresh=fixture();noRefresh.status='BLOCKED';noRefresh.measurement.calls.refresh=0;
  noRefresh.measurement.startup.status='BLOCKED';noRefresh.measurement.refreshed=null;
  assert.doesNotThrow(()=>assertMeasurement(noRefresh));
  const unavailable={...fixture(),measurements:0,status:'BLOCKED',measurement:null,context:null,network:null};
  assert.doesNotThrow(()=>assertMeasurement(unavailable));
});

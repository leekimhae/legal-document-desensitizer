import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {assertAuthorization,buildTaskSpec,assertMeasurement,run,task} from '../../tools/wb08/p2-metadata-timing/transport.mjs';

const attempt = (index, totalMs) => {
  const status = totalMs>100 ? 'METADATA_TIMEOUT' : 'OK';
  return {index,status,
    sample:{pid:20+index,startedUtc:'2026-11-18T02:00:00.000Z',session:1},
    cleanup:{verified:true,exitConfirmed:true},
    timingResult:{scope:'READ_P2_NATIVE_METADATA_ONLY',status,
      calls:{nativeReader:1,query:1,owner:1,window:1},
      timing:{totalMs,queryMs:30,ownerMs:28,windowMs:5,otherMs:totalMs-63}}};
};
const result = (...attempts) => ({
  schemaVersion:1,kind:'WB08_P2_METADATA_TIMING_RESULT',run,attempts,
  status:attempts.at(-1)?.status??'BLOCKED',
  limitReached:attempts.length===3&&attempts.at(-1).status==='METADATA_TIMEOUT',
  context:{identity:'DESKTOP-NTBK127\\小李',session:1,elevated:false,psVersion:'5.1.1.1',apartment:'STA',
    effectivePolicy:'Restricted',processPolicy:null,
    scopes:['CurrentUser','LocalMachine','MachinePolicy','Process','UserPolicy'].map(scope=>({scope,policy:'Undefined'}))},
  network:[{name:'Ethernet0',status:'Disconnected'}],
  productStarts:0,uiaSamples:0,
});

test('the ordinary task text binds the independent identity, UTF-8 launcher and manifest pin', () => {
  const spec = buildTaskSpec('a'.repeat(64),'b'.repeat(64));
  assert.ok(spec.dispatch.includes(task));
  assert.match(spec.dispatch, /-LogonType Interactive -RunLevel Limited/u);
  assert.match(spec.argument, /^-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand /u);
  assert.ok(spec.bootstrap.includes("-ManifestSha256 '" + 'a'.repeat(64) + "'"));
  assert.ok(spec.bootstrap.includes('b'.repeat(64)));
  assert.doesNotMatch(spec.dispatch, /ExecutionPolicy|p2-readiness-diag|Start-Process|start-portable/u);
  const parser = "$t=$null;$e=$null;$txt=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()));$null=[Management.Automation.Language.Parser]::ParseInput($txt,[ref]$t,[ref]$e);if($e.Count){exit 1}";
  for (const code of [spec.bootstrap,spec.dispatch]) {
    const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(parser,'utf16le').toString('base64')],{
      input:Buffer.from(code).toString('base64'),encoding:'utf8',windowsHide:true,timeout:10000,
    });
    assert.equal(r.status,0,String(r.error??'')+r.stderr);
  }
});

test('host validates no retry after success, exactly 100/101 ms, and three exhausted attempts', () => {
  assert.doesNotThrow(()=>assertMeasurement(result(attempt(1,101),attempt(2,100))));
  assert.doesNotThrow(()=>assertMeasurement(result(attempt(1,101),attempt(2,102),attempt(3,103))));
  assert.throws(()=>assertMeasurement(result(attempt(1,100),attempt(2,101))));
  assert.throws(()=>assertMeasurement(result(attempt(1,101),attempt(2,101),attempt(3,101),attempt(4,101))));
});

test('host rejects unclosed samples, duplicate identity, field totals and inconsistent originals', () => {
  const valid=result(attempt(1,108),attempt(2,100));
  for(const alter of [
    r=>{r.attempts[0].cleanup.exitConfirmed=false;},
    r=>{r.attempts[1].sample=r.attempts[0].sample;},
    r=>{r.attempts[0].timingResult.timing.ownerMs++;},
    r=>{r.attempts[0].timingResult.calls.owner++;},
    r=>{r.productStarts=1;},
    r=>{r.uiaSamples=1;},
    r=>{r.status='BLOCKED';},
    r=>{r.context.elevated=true;},
    r=>{r.network[0].status='Up';},
  ]) {
    const r=structuredClone(valid);
    alter(r);
    assert.throws(()=>assertMeasurement(r));
  }
  assert.throws(()=>assertMeasurement(valid,()=>attempt(1,109)));
});

test('authorization binds manifest bytes even if replacement members are self-consistent', () => {
  const auth={run,maxAttempts:3,allowOnlyMetadataTimeoutRetry:true,productStartsAllowed:0,uiaSamplesAllowed:0,
    priorCloseSource:'USER_MESSAGE_THIS_TURN',manifestSha256:'a'.repeat(64),
    priorResultSha256:'73dc4a012e48649253447ebfb0a42f6121e8378cb0f04d955b81b105341d1f71'};
  assert.doesNotThrow(()=>assertAuthorization(auth,'a'.repeat(64)));
  assert.throws(()=>assertAuthorization(auth,'b'.repeat(64)));
  assert.throws(()=>assertAuthorization({...auth,maxAttempts:4},'a'.repeat(64)));
  assert.throws(()=>assertAuthorization({...auth,priorCloseSource:'INFERRED'},'a'.repeat(64)));
});

import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import test from 'node:test';
import {assertAuthorization, assertMeasurement, buildTaskSpec, guestRoot, run, task, toolNames} from '../../tools/wb08/p2-getowner-measurement/transport.mjs';

const manifest = 'a'.repeat(64);
const probe = 'b'.repeat(64);
const auth = {run,maxMeasurements:1,maxSpecimens:1,maxCimQueries:1,maxGetOwnerCalls:2,
  permitAllowed:false,productStartsAllowed:0,uiaSamplesAllowed:0,manifestSha256:manifest,
  priorResultSha256:'4e032c560e29599b81e6b865252c0af16e2ad895c6a061881e2250b46fa6b183'};

test('one new GetOwner task binds the ordinary identity and only the three pinned measurement sources',()=>{
  assert.deepEqual(toolNames,['probe.ps1','timing.ps1','query-pin.cs']);
  const spec=buildTaskSpec(manifest,probe);
  assert.ok(spec.dispatch.includes(guestRoot) && spec.dispatch.includes(task));
  assert.ok(spec.bootstrap.includes(manifest) && spec.bootstrap.includes(probe));
  assert.match(spec.dispatch,/DESKTOP-NTBK127\\小李.*LogonType Interactive -RunLevel Limited/u);
  assert.doesNotMatch(spec.dispatch,/p2-readiness-diag|Set-ExecutionPolicy|Stop-Process|Bypass/u);
  assert.equal([...spec.dispatch.matchAll(/\bStart-ScheduledTask\b/gu)].length,1);
  assert.throws(()=>buildTaskSpec('bad',probe));
  const code=`$ErrorActionPreference='Stop';[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);$rows=[Console]::In.ReadToEnd()|ConvertFrom-Json;foreach($line in $rows){$t=$null;$e=$null;$null=[Management.Automation.Language.Parser]::ParseInput($line,[ref]$t,[ref]$e);if($e.Count){throw 'PARSE'}};if($PSVersionTable.PSVersion.Major-ne5-or$PSVersionTable.PSVersion.Minor-ne1){throw 'WRONG_VERSION'}`;
  const child=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],
    {input:JSON.stringify([spec.bootstrap,spec.dispatch]),encoding:'utf8',windowsHide:true,timeout:15000});
  assert.equal(child.status,0,child.stderr||child.error?.message);
});

test('the authorization binds one CMD, one CIM query, a living/exited pair and zero product or UIA',()=>{
  assert.doesNotThrow(()=>assertAuthorization(auth,manifest));
  for(const [key,bad] of Object.entries({run:'p2-readiness-diag-20261119-09',maxMeasurements:2,maxSpecimens:2,maxCimQueries:2,
    maxGetOwnerCalls:3,permitAllowed:true,productStartsAllowed:1,uiaSamplesAllowed:1,manifestSha256:probe,priorResultSha256:probe})) {
    assert.throws(()=>assertAuthorization({...auth,[key]:bad},manifest),key);
  }
});

test('result validation requires one pinned birth and proven life/exit states, with no raw values',()=>{
  const alive={checked:true,exited:false}, exited={checked:true,exited:true};
  const pinned={pid:42,startedUtc:'2026-11-18T16:50:01.0000000Z'};
  const result={schemaVersion:1,kind:'WB08_P2_GETOWNER_MEASUREMENT_RESULT',run,scope:'SAME_CMD_GETOWNER_PAIR',status:'OBSERVED',
    measurements:1,maxMeasurements:1,productStarts:0,uiaSamples:0,permits:0,nextP2Allowed:false,nextStageAllowed:false,
    context:{identity:'DESKTOP-NTBK127\\小李',session:1,elevated:false,psVersion:'5.1.1',apartment:'STA',effectivePolicy:'Restricted',
      processPolicy:null,scopes:['CurrentUser','LocalMachine','MachinePolicy','Process','UserPolicy'].map(scope=>({scope,policy:'Undefined'}))},
    network:[{name:'Ethernet0',status:'Disconnected'}],owner:null,
    cleanup:{verified:true,processExitConfirmed:true,pinExitConfirmed:true,pinReleased:true,wrapperDisposed:true},
    measurement:{sample:{...pinned,session:1,pinSource:'OPEN_PROCESS_QUERY_LIMITED_SYNCHRONIZE'},sampleStarts:1,coreAttempts:1,
      observation:{status:'OBSERVED',calls:{query:1,ownerActive:1,requestExit:1,ownerExited:1,checkLive:4},
        identity:{...pinned,queryPidMatched:true,queryBirthMatched:true},active:{before:alive,after:alive},exited:{before:exited,after:exited}}}};
  assert.doesNotThrow(()=>assertMeasurement(result));
  for(const mutate of [r=>r.measurement.observation.calls.query++,r=>r.measurement.observation.calls.ownerExited++,r=>r.measurement.observation.identity.queryBirthMatched=false,
    r=>r.measurement.observation.active.before.exited=true,r=>r.measurement.observation.exited.after.checked=false,r=>r.measurement.raw={errorData:{private:'sentinel'}},
    r=>r.cleanup.verified=false,r=>r.network[0].status='Up']) {
    const invalid=structuredClone(result);
    mutate(invalid);
    assert.throws(()=>assertMeasurement(invalid));
  }
});

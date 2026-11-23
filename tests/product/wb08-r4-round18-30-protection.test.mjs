import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { auditFetchedProtection, assertProtectionAudit } from '../../artifacts/WB-08/r4-round18-20261123-30/protection.mjs';
import { run } from '../../artifacts/WB-08/r4-round18-20261123-30/plan.mjs';

const prior = new URL('../../artifacts/WB-08/r4-round18-20261123-29/state/main/', import.meta.url);
const windows = process.platform === 'win32';
const quote = text => "'" + text.replaceAll("'", "''") + "'";
const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const read = file => JSON.parse(readFileSync(new URL(file, prior), 'utf8'));
const write = (dir, leaf, value) => writeFileSync(join(dir, leaf + '.json'), JSON.stringify(value));
const attributed = {status:'ATTRIBUTED_STARTUP_REGION_INPUT_CLEANUP',rawUnchanged:false,
  routeRecordsPassed:true,removedDirectories:1,removedFiles:3};
const startup = (scope, exitProof, phases) => ({
  run:scope,pid:exitProof.pid,startedUtc:exitProof.startedUtc,
  lastWriteUtc:new Date(Date.parse(exitProof.startedUtc)+12_000).toISOString(),
  capturedUtc:new Date(Date.parse(exitProof.exitUtc)-1_000).toISOString(),
  routeRecords:phases.filter(row=>row.phase==='route-records').map(({phase,outcome,code})=>({phase,outcome,code})),
});

function usingScratch(work) {
  const parent = realpathSync(tmpdir());
  const dir = mkdtempSync(join(parent, 'wb08-r430-protection-'));
  try { work(dir); }
  finally {
    assert.equal(dirname(realpathSync(dir)), parent);
    rmSync(dir, {recursive:true,force:true});
  }
}

test('PowerShell 5.1 recognizes only the archived R4-29 region-input deletion and keeps both raw snapshots', {skip:!windows},()=>{
  usingScratch(dir=>{
    for(const leaf of ['before','after','guest-before','guest-after','result']){
      copyFileSync(fileURLToPath(new URL(leaf+'.json',prior)),join(dir,leaf+'.json'));
    }
    const historical = read('result.json');
    assert.equal(historical.protectionUnchanged,false);
    const phases = read('administrative-readback.json').workspaceRecovery.value;
    const receipt = startup(historical.run,historical.closes[0].exitProof,phases);
    write(dir,'startup-workspace-recovery',{startup:receipt});
    const audit = auditFetchedProtection(dir,historical.run);
    assert.equal(audit.host,'MATCH');
    assert.deepEqual(audit.guest,attributed);
    for(const leaf of ['before','after','guest-before','guest-after','result']){
      assert.equal(audit.hashes[leaf],sha(fileURLToPath(new URL(leaf+'.json',prior))));
    }
    assert.notEqual(audit.hashes['guest-before'],audit.hashes['guest-after']);
    assert.throws(()=>assertProtectionAudit(historical,audit),/R18_GUEST_PROTECTION_AUDIT_DISAGREES/u);
    assert.doesNotThrow(()=>assertProtectionAudit({...historical,protection:attributed},audit));
    write(dir,'startup-workspace-recovery',{startup:null});
    assert.equal(auditFetchedProtection(dir,historical.run).guest.status,'MISMATCH');
  });
});

test('PowerShell 5.1 rejects other changes and stale startup logs, even with the expected deletion', {skip:!windows},()=>{
  const root = String.raw`C:\Cases\existing`;
  const parent = win32.join(root,'02_解析中间产物','aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee');
  const region = win32.join(parent,'region-input');
  const dirPin = path=>({path,id:'id',sddl:'receiver'});
  const filePin = path=>({path,bytes:1,sha256:'a'.repeat(64)});
  const original = win32.join(root,'01_案卷原件','example.txt');
  const before={directories:[],files:[],installPins:[filePin('install')],additionalRoots:[],flatEvidenceFiles:[],
    existingCases:[{root,directories:[root,parent,region].map(dirPin),files:[
      original,...['one.png','two.png','index.json'].map(name=>win32.join(region,name)),
    ].map(filePin)}],releaseSnapshotAlgorithm:'same',existingReleases:[]};
  const after=structuredClone(before);
  after.existingCases[0].directories.pop();
  after.existingCases[0].files.splice(1);
  const exitProof={pid:50,startedUtc:'2026-11-23T11:00:00Z',exitUtc:'2026-11-23T11:30:00Z'};
  const result={run,closes:[{exitProof}],protectionUnchanged:false,protection:attributed};
  const receipt=startup(run,exitProof,[{phase:'route-records',outcome:'passed',code:null}]);

  usingScratch(dir=>{
    write(dir,'before',{});write(dir,'after',{});write(dir,'result',result);
    function compare({old=before,current=after,recovery=receipt}={}){
      write(dir,'guest-before',old);write(dir,'guest-after',current);
      write(dir,'startup-workspace-recovery',{startup:recovery});
      return auditFetchedProtection(dir);
    }
    assert.deepEqual(compare().guest,attributed);
    assert.equal(compare({current:before,recovery:null}).guest.status,'MATCH');
    const failures = [
      ['outside file added', value=>value.existingCases[0].files.push(filePin(win32.join(root,'new.txt')))],
      ['outside file removed', value=>value.existingCases[0].files.pop()],
      ['outside bytes changed', value=>{value.existingCases[0].files[0].bytes=2;}],
      ['outside directory removed', value=>value.existingCases[0].directories.pop()],
      ['outside ACL changed', value=>{value.existingCases[0].directories[0].sddl='other';}],
      ['other protected area', value=>value.installPins.pop()],
      ['case root changed', value=>{value.existingCases[0].root+='-different';}],
      ['orphaned survivor', value=>value.existingCases[0].files.push(filePin(win32.join(region,'one.png')))],
    ];
    for(const [reason,change] of failures){
      const current=structuredClone(after);change(current);
      const audit=compare({current});
      assert.equal(audit.guest.status,'MISMATCH',reason);
      assert.throws(()=>assertProtectionAudit(result,audit),/R18_GUEST_PROTECTION_CHANGED/u);
    }
    const nested=structuredClone(before);
    nested.existingCases[0].files.push(filePin(win32.join(region,'nested','extra.txt')));
    assert.equal(compare({old:nested}).guest.status,'MISMATCH');
    const wrongDirectory=structuredClone(before);
    wrongDirectory.existingCases[0].directories[2].path=win32.join(parent,'region-output');
    assert.equal(compare({old:wrongDirectory}).guest.status,'MISMATCH');
    for(const recovery of [
      null,{...receipt,pid:51},{...receipt,run:'different'},
      {...receipt,lastWriteUtc:'2026-11-23T10:59:00Z'},
      {...receipt,capturedUtc:'2026-11-23T11:31:00Z'},
      {...receipt,routeRecords:[]},{...receipt,routeRecords:[...receipt.routeRecords,...receipt.routeRecords]},
      {...receipt,routeRecords:[{phase:'route-records',outcome:'passed'}]},
      {...receipt,routeRecords:[{phase:'route-records',outcome:'failed',code:'OFFLINE_TEST'}]},
    ])assert.equal(compare({recovery}).guest.status,'MISMATCH');
    write(dir,'after',{unexpected:true});
    const changedHost=compare();
    assert.deepEqual(changedHost.guest,attributed);
    assert.throws(()=>assertProtectionAudit(result,changedHost),/R18_HOST_PROTECTION_CHANGED/u);
  });
});

test('the real runner reads the first launch workspace-recovery log and refuses stale or ambiguous logs', {skip:!windows},()=>{
  const source = fileURLToPath(new URL(
    '../../artifacts/WB-08/r4-round18-20261123-30/src/runner.ps1',import.meta.url));
  const context = fileURLToPath(new URL(
    '../../artifacts/WB-08/r4-round18-20261123-30/payload/runner/context-source.ps1',import.meta.url));
  usingScratch(dir=>{
    const script = [
      "$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'",
      "if($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1){throw 'POWERSHELL_51_REQUIRED'}",
      '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
      '$env:APPDATA='+quote(dir),
      '$config=@{run='+quote(run)+'}',
      'function Get-Functions($File,[string[]]$Names){',
      ' $ast=[scriptblock]::Create([IO.File]::ReadAllText($File,[Text.Encoding]::UTF8)).Ast',
      ' foreach($name in $Names){',
      '  $fn=$ast.Find({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq $name},$false)',
      '  $fn.Extent.Text',
      ' }',
      '}',
      ". ([scriptblock]::Create((Get-Functions "+quote(context)+" @('Assert-P3Plain','Read-P3Json')) -join [Environment]::NewLine))",
      ". ([scriptblock]::Create((Get-Functions "+quote(source)+" 'Read-StartupWorkspaceRecovery')))",
      "$firstDirectory=Join-Path $env:APPDATA '法律文书脱敏助手'",
      "$secondDirectory=Join-Path $env:APPDATA 'legal-document-desensitizer'",
      "$null=New-Item -ItemType Directory -Path $firstDirectory,$secondDirectory",
      "$firstFile=Join-Path $firstDirectory 'workspace-recovery.json'",
      "$secondFile=Join-Path $secondDirectory 'workspace-recovery.json'",
      "$anchor=@{mainPid=31;startedUtc=[DateTime]::UtcNow.AddMinutes(-10).ToString('o')}",
      "$raw='[{\"phase\":\"route-records\",\"elapsedMs\":1000,\"outcome\":\"passed\",\"code\":null}]'",
      '[IO.File]::WriteAllText($firstFile,$raw)',
      '$fresh=Read-StartupWorkspaceRecovery $anchor',
      '[IO.File]::WriteAllText($secondFile,$raw)',
      '$ambiguous=Read-StartupWorkspaceRecovery $anchor',
      '[IO.File]::SetLastWriteTimeUtc($firstFile,[DateTime]::UtcNow.AddHours(-1))',
      '[IO.File]::SetLastWriteTimeUtc($secondFile,[DateTime]::UtcNow.AddHours(-1))',
      '$stale=Read-StartupWorkspaceRecovery $anchor',
      '@{fresh=$fresh;ambiguous=$ambiguous;stale=$stale}|ConvertTo-Json -Depth 10 -Compress',
    ].join('\n');
    const result=JSON.parse(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
      Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:15_000}));
    assert.equal(result.fresh.run,run);
    assert.equal(result.fresh.pid,31);
    assert.deepEqual(result.fresh.routeRecords,[{phase:'route-records',outcome:'passed',code:null}]);
    assert.equal(result.ambiguous,null);
    assert.equal(result.stale,null);
  });
});

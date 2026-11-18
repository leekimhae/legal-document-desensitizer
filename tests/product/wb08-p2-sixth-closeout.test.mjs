import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const source=path.resolve('artifacts/WB-08/p2-sixth-20261118/closeout.mjs');
const original=JSON.parse(fs.readFileSync('artifacts/WB-08/p2-sixth-20261118/p2-readiness-diag-20261118-06/received/result.json','utf8'));
const confirmation={run:'p2-readiness-diag-20261118-06',source:'USER_MESSAGE_THIS_TURN',normalClosed:true,recordedUtc:'2026-11-18T01:32:00.000Z'};
async function api(){assert.ok(fs.existsSync(source),'ADMINISTRATIVE_CLOSEOUT_NOT_IMPLEMENTED');return import(pathToFileURL(source));}
test('completed task metadata can be removed after explicit user normal-close confirmation without promoting the original UNKNOWN',async()=>{
 const m=await api();assert.doesNotThrow(()=>m.assertAdministrativeCloseout(original,confirmation));assert.equal(original.close.status,'UNKNOWN');
 assert.throws(()=>m.assertAdministrativeCloseout(original,{...confirmation,normalClosed:false}),/P2_ADMIN_CLOSEOUT/u);
 assert.throws(()=>m.assertAdministrativeCloseout(original,{...confirmation,source:'INFERRED'}),/P2_ADMIN_CLOSEOUT/u);
 assert.throws(()=>m.assertAdministrativeCloseout(original,{...confirmation,run:'p2-readiness-diag-20261117-05'}),/P2_ADMIN_CLOSEOUT/u);
});
test('administrative closeout rejects different runs starts samples errors and unverified resources',async()=>{
 const m=await api();
 for(const change of [r=>{r.run=r.run.replace(/06$/u,'05');},r=>{r.starts=0;},r=>{r.samples=1;},r=>{r.error.code='OTHER';},r=>{r.recorder.cleanup.verified=false;},r=>{r.callerCleanup.verified=false;},r=>{r.recorder.stopped=false;},r=>{r.recorder.cleanup.remaining.push({pid:1});},r=>{r.callerCleanup.wrapperRemainingCount=1;},r=>{r.close.closeCalls=1;},r=>{r.close.remaining[0].ProcessId=1;}]){const r=structuredClone(original);change(r);assert.throws(()=>m.assertAdministrativeCloseout(r,confirmation),/P2_ADMIN_CLOSEOUT/u);}
});
test('generated closeout parses on PS5.1 and contains only pinned task metadata actions without process or UIA queries',async()=>{
 const m=await api(),script=m.buildAdministrativeScript({result:original,confirmation,resultSha:'a'.repeat(64),manifestSha:'b'.repeat(64),argumentSha:'c'.repeat(64)});
 const parser=`$ErrorActionPreference='Stop';$s=[Text.UTF8Encoding]::new($false,$true).GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()));$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput($s,[ref]$t,[ref]$e);[ordered]@{version=$PSVersionTable.PSVersion.ToString();errors=$e.Count;forbidden=@($a.FindAll({param($n)$n-is[Management.Automation.Language.CommandAst]-and$n.GetCommandName()-in@('Start-Process','Get-Process','Get-CimInstance','Register-ScheduledTask','Start-ScheduledTask','Stop-Process','Get-NetAdapter','Set-ExecutionPolicy','Read-R17InitialSample')},$true)).Count}|ConvertTo-Json -Compress`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(parser,'utf16le').toString('base64')],{input:Buffer.from(script,'utf8').toString('base64'),encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(r.status,0,r.stderr+r.stdout);const report=JSON.parse(r.stdout.replace(/^\uFEFF/u,''));assert.match(report.version,/^5\.1\./u);assert.equal(report.errors,0);assert.equal(report.forbidden,0);
 assert.match(script,/originalCloseStatus='UNKNOWN'/u);assert.match(script,/processExitVerified=\$false/u);assert.ok(script.includes('a'.repeat(64))&&script.includes('b'.repeat(64)));
});

import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {auditFrozenDirectories,runCli} from './audit-r10-freeze.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
function fixture(count=27){
 const baseline={utc:'2026-11-15T03:13:21.3726528Z',directories:Array.from({length:count},(_,i)=>({path:`C:\\synthetic\\old-${i}`,id:`12345678:${i.toString(16).padStart(16,'0')}`,sddl:'O:SYG:SYD:AI(A;OICI;FA;;;SY)'}))};
 const baselineBytes=Buffer.from(JSON.stringify(baseline));
 const postcheck={run:'full10-20261115-01',status:'UNKNOWN',mutationsPerformed:false,sources:[{path:'C:\\synthetic\\run\\frozen-directories-before.json',sha256:sha(baselineBytes)}],oldFrozenDirectories:{status:count===22?'PASS':'UNKNOWN',baselineUtc:baseline.utc,baselineCount:count,checkedOnlyInitialPaths:true,rows:baseline.directories.map(b=>({path:b.path,idBefore:b.id,idAfter:b.id,identitySame:true,sddlBefore:b.sddl,sddlAfter:b.sddl,sddlSame:true,status:'PASS'}))}};
 return {baseline,postcheck,baselineSha256:sha(baselineBytes),baselineBytes};
}
test('27 initial paths pass only the identity/SDDL check while original formal UNKNOWN stays unchanged',()=>{
 const f=fixture(),before=structuredClone(f.postcheck),r=auditFrozenDirectories(f);assert.equal(r.status,'PASS');assert.equal(r.initialDirectoryCount,27);assert.equal(r.checkedDirectoryCount,27);assert.equal(r.rows.length,27);assert(r.rows.every(row=>row.status==='PASS'));assert.equal(r.originalFrozenSummary.status,'UNKNOWN');assert.equal(r.originalFrozenSummary.explanation.code,'LEGACY_FIXED_22_COUNT');assert.equal(r.originalPostcheckStatus,'UNKNOWN');assert.equal(r.formalAcceptance,'NOT_REEVALUATED');assert.equal(r.vmAccessed,false);assert.equal(r.businessExecuted,false);assert.deepEqual(f.postcheck,before);
});
test('count is the actual baseline size, never a fixed quota',()=>{for(const n of [1,22,27,35]){const r=auditFrozenDirectories(fixture(n));assert.equal(r.status,'PASS');assert.equal(r.initialDirectoryCount,n);}});
test('empty, duplicate, malformed or nonabsolute initial paths cannot produce PASS',()=>{
 for(const mutate of [f=>{f.baseline.directories=[]},f=>f.baseline.directories.push({...f.baseline.directories[0],path:f.baseline.directories[0].path.toUpperCase()}),f=>{f.baseline.directories[0].path='relative'},f=>{f.baseline.directories[0].id=''},f=>{f.baseline.directories[0].sddl=null}]){const f=fixture();mutate(f);assert.equal(auditFrozenDirectories(f).status,'UNKNOWN');}
});
test('missing, extra or repeated observed paths cannot pass by retaining the same total count',()=>{
 for(const mutate of [f=>f.postcheck.oldFrozenDirectories.rows.pop(),f=>f.postcheck.oldFrozenDirectories.rows.push({...f.postcheck.oldFrozenDirectories.rows[0]}),f=>{f.postcheck.oldFrozenDirectories.rows[26]={...f.postcheck.oldFrozenDirectories.rows[0]};},f=>{f.postcheck.oldFrozenDirectories.rows[0].path='C:\\synthetic\\outside';}]){const f=fixture();mutate(f);assert.equal(auditFrozenDirectories(f).status,'UNKNOWN');}
});
test('identity or SDDL differences fail even when stored booleans falsely claim equality',()=>{
 for(const field of ['idAfter','sddlAfter']){const f=fixture();f.postcheck.oldFrozenDirectories.rows[0][field]=field==='idAfter'?'87654321:ffffffffffffffff':'O:BAG:BAD:AI(A;OICI;FA;;;BA)';const r=auditFrozenDirectories(f);assert.equal(r.status,'FAIL');assert.equal(r.rows[0].status,'FAIL');}
});
test('a row observed UNKNOWN, wrong baseline binding, or wrong run cannot be promoted to PASS',()=>{
 for(const mutate of [f=>{f.postcheck.oldFrozenDirectories.rows[0].status='UNKNOWN';},f=>{f.postcheck.oldFrozenDirectories.rows[0].idBefore='wrong';},f=>{f.postcheck.sources[0].sha256='0'.repeat(64);},f=>{f.postcheck.oldFrozenDirectories.baselineCount=22;},f=>{f.postcheck.run='full09-20261114-01';}]){const f=fixture();mutate(f);assert.equal(auditFrozenDirectories(f).status,'UNKNOWN');}
});
test('offline CLI hashes inputs, preserves original raw files, and refuses overwrite',()=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-freeze-audit-'));const f=fixture(),b=path.join(folder,'frozen-directories-before.json'),p=path.join(folder,'postcheck-final.json'),out=path.join(folder,'addendum.json');fs.writeFileSync(b,f.baselineBytes);fs.writeFileSync(p,JSON.stringify(f.postcheck));const bh=sha(fs.readFileSync(b)),ph=sha(fs.readFileSync(p));
 const r=runCli([b,p,out]);assert.equal(r.status,'PASS');assert.equal(r.inputs.length,2);assert.equal(r.inputs[0].sha256,bh);assert.equal(r.inputs[1].sha256,ph);assert.equal(sha(fs.readFileSync(b)),bh);assert.equal(sha(fs.readFileSync(p)),ph);assert.throws(()=>runCli([b,p,out]),/EEXIST/);assert.throws(()=>runCli([b,p,b]),/OUTPUT_IS_INPUT/);
});
test('the corrected PowerShell aggregation alone uses actual baseline and unique counts',()=>{
 const helper=path.resolve('.task-work/r10-control/postcheck.ps1'),source=fs.readFileSync(helper,'utf8');
 assert(!/\$rows\.Count -ne 22|old22Status|Old22 baseline/u.test(source));assert(source.includes('INVALID_INITIAL_FROZEN_ENTRY'));
 const aggregate=source.split(/\r?\n/u).find(line=>line.includes('$report.oldFrozenDirectories=[ordered]@{status=$(if('));assert(aggregate);
 const cases=[{count:1,unique:1,statuses:['PASS']},{count:27,unique:27,statuses:Array(27).fill('PASS')},{count:35,unique:35,statuses:Array(35).fill('PASS')},{count:27,unique:26,statuses:Array(27).fill('PASS')},{count:27,unique:27,statuses:Array(26).fill('PASS')},{count:27,unique:27,statuses:[...Array(26).fill('PASS'),'UNKNOWN']},{count:27,unique:27,statuses:[...Array(26).fill('PASS'),'FAIL']}];
 const q=value=>"'"+value.replaceAll("'","''")+"'";
 const code=`$ErrorActionPreference='Stop';$errors=$null;$null=[Management.Automation.Language.Parser]::ParseFile(${q(helper)},[ref]$null,[ref]$errors);if($errors){throw ($errors|Out-String)};$cases=${q(JSON.stringify(cases))}|ConvertFrom-Json;$results=@(foreach($case in $cases){$expectedInitialCount=$case.count;$initialPaths=New-Object 'Collections.Generic.HashSet[string]';for($i=0;$i -lt $case.unique;$i++){[void]$initialPaths.Add([string]$i)};$rows=@($case.statuses|ForEach-Object {[pscustomobject]@{status=$_}});$before=@{utc='fixture'};$report=@{};${aggregate};$report.oldFrozenDirectories.status});$results|ConvertTo-Json -Compress`;
 const result=spawnSync('pwsh',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true});
 assert.equal(result.status,0,result.stdout+'\n'+result.stderr);assert.deepEqual(JSON.parse(result.stdout.replace(/^\uFEFF/u,'')),['PASS','PASS','PASS','UNKNOWN','UNKNOWN','UNKNOWN','FAIL']);
});

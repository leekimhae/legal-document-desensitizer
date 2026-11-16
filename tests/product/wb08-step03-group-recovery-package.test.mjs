import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {prepareGroupRecovery,validateRecoveryFacts} from '../../tools/wb08/step03-special/prepare-group-recovery.mjs';
import {preflightTable,prepare} from '../../tools/wb08/r4-host/planning.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url));
test('recovery only prepares the preserved INVOKED read and submits grouping once, with unchanged fixed02 dependencies',async t=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'special-group-recovery-'));t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
 const result=prepareGroupRecovery({repo,workRoot:path.join(temp,'root'),artifactRoot:path.join(temp,'artifact')});
 const report=preflightTable(result.workRoot);assert.equal(report.calls,4);assert.equal(report.stagedCalls,2);
 assert.deepEqual(report.table.calls.filter(r=>r.mode==='ui').map(r=>r.id),['chain-prepare-groups-recovery','chain-generate-groups-recovery']);
 for(const row of report.table.calls.filter(r=>r.mode==='ui')){assert.equal(row.extras.length,2);assert.doesNotThrow(()=>prepare(result.workRoot,[row.mode,row.label,row.file,...row.extras]));}
 for(const label of ['start-product','chain-load-review','chain-run-recognition-once','chain-load-policy','chain-generate-groups-once'])assert.throws(()=>prepare(result.workRoot,['ui',label,'checked/generate-groups-once.ps1']),/CALL_NOT_LISTED/u);
 assert.equal(result.originalFixed02TableSha256,'03a617665c8fdabbdc8e243107987910c4fed944c7b92c2a382f574014fa39b9');
 assert.equal(result.originalReadIntentSha256,'f53f2e4b1fcf69eae47243026d9de8bae58859da141a2932b6e5921575907410');
 for(const file of ['prepare-groups-only.ps1','generate-groups-once.ps1']){const code=fs.readFileSync(path.join(result.workRoot,'recovery',file),'utf8');assert.ok(code.includes('425dab8e552215975f1fed755817a9797e41da6a8e64f2fffcf80f765065c52b'));assert.match(code,/FIXED02_DEPENDENCIES_REQUIRED/u);assert.match(code,/SPECIAL_RECOVERY_ATTACHMENT_CHANGED/u);assert.match(code,/special-group-preparation-recovery\.ps1/u);}
 const helper=fs.readFileSync(path.join(result.workRoot,'attachments/special-group-preparation-recovery.ps1'),'utf8');assert.match(helper,/preparedBy='group-preparation.ps1'/u);assert.match(helper,/GROUP_PREPARATION_OR_SUBMISSION_EXISTS_OBSERVE_ONLY/u);
 const gate=await import(pathToFileURL(path.join(result.workRoot,'special-binding.mjs')));const b={...JSON.parse(fs.readFileSync(path.join(result.workRoot,'binding.json'))),authorization:'SPECIAL_APPROVED'};fs.writeFileSync(path.join(result.workRoot,'binding.json'),JSON.stringify(b));assert.doesNotThrow(()=>gate.assertSpecialStartup(result.workRoot,report,gate.readSpecialBinding(result.workRoot,report),{id:'chain-prepare-groups-recovery'}));
 const ps="$ErrorActionPreference='Stop';$errors=@();Get-ChildItem -LiteralPath $env:WB08_RECOVERY_TEST_ROOT -File -Recurse -Filter '*.ps1'|ForEach-Object{$t=$null;$e=$null;$null=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($_.FullName),[ref]$t,[ref]$e);$errors+=@($e)};if($errors.Count){throw ($errors|Out-String)};'PS51_PARSE_PASS'";
 const parsed=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',ps],{env:{...process.env,WB08_RECOVERY_TEST_ROOT:path.join(result.workRoot,'recovery')},encoding:'utf8',windowsHide:true});assert.equal(parsed.status,0,parsed.stderr);assert.match(parsed.stdout,/PS51_PARSE_PASS/u);
});
test('binding cannot manufacture an INVOKED read or change the preserved intent bytes',()=>{
 const base=path.join(repo,'artifacts/WB-08/step03-chain-20261116/check-01');const input={bindingBytes:fs.readFileSync(path.join(base,'step03-group-recovery-binding.json')),receiptBytes:fs.readFileSync(path.join(base,'bridge-chain-load-review.json')),intentBytes:fs.readFileSync(path.join(base,'step03-review-data-read.intent.json'))};
 assert.doesNotThrow(()=>validateRecoveryFacts(input));assert.throws(()=>validateRecoveryFacts({...input,intentBytes:Buffer.from(input.intentBytes+' ')}),/RECOVERY_INTENT_SHA/u);
 const receipt=JSON.parse(input.receiptBytes);receipt.output[0].readIntent.status='BLOCKED';assert.throws(()=>validateRecoveryFacts({...input,receiptBytes:Buffer.from(JSON.stringify(receipt))}),/RECOVERY_RECEIPT_SHA/u);
});

import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {win32} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {prepareDeployment} from '../../artifacts/WB-08/r4-round18-20261123-31/build.mjs';
import {criteria,nativePromptInstructions,waitForOperatorEvidence,withinBudget} from '../../artifacts/WB-08/r4-round18-20261123-31/checks.mjs';
import {assertCurrentRunnerScripts,verifyRunnerEntry} from '../../artifacts/WB-08/r4-round18-20261123-31/entry-check.mjs';
import {quote,taskCommand} from '../../artifacts/WB-08/r4-round18-20261123-31/local-tools/common.mjs';
import {budgets,priorWitnessIds,requestBudgetMs,steps,timing} from '../../artifacts/WB-08/r4-round18-20261123-31/plan.mjs';

const root=new URL('../../artifacts/WB-08/r4-round18-20261123-31/',import.meta.url);
const prior=new URL('../r4-round18-20261123-30/',root);
const raw=(file,base=root)=>readFileSync(new URL(file,base));
const read=(file,base)=>JSON.parse(raw(file,base));
const hash=data=>createHash('sha256').update(data).digest('hex');
const pin=data=>({bytes:data.length,sha256:hash(data)});
const portSha='2e00039a5c4b9b270174566d01945634e5bbe3170632d81acd6effd6d8b21e03';
const scanSha='b5d6b2c4bc61950080effe98cd9b85dbe0e154f7d989e8ac875aaa4feb5296ba';

function runPowerShell(source){
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
    Buffer.from("$ErrorActionPreference='Stop'\n"+source,'utf16le').toString('base64')],
    {encoding:'utf8',windowsHide:true,timeout:15000});
  assert.equal(result.status,0,result.error?.message??result.stderr);
  return JSON.parse(result.stdout);
}

test('R4-31 locks Candidate 09, preserves every automated checkpoint and omits the six already-verified pauses',()=>{
  const manifest=read('manifest.json'),previous=read('manifest.json',prior);
  const config=read('payload/runner/runner-config.json');
  assert.deepEqual([manifest.run,manifest.task,manifest.networkTask,manifest.install],[
    'r4-round18-20261123-31','WB08-R4-ROUND18-20261123-31','WB08-R4-ROUND18-NETWORK-20261123-31','C:\\PaddleCandidate-09\\CaseRedactor-Paddle']);
  assert.equal(hash(raw('manifest.json')),raw('manifest.sha256').toString().trim());
  assert.equal(manifest.candidate.payloadManifestSha256,portSha);
  assert.deepEqual(manifest.candidate,previous.candidate);
  assert.equal(config.installPins.length,15);
  assert.deepEqual(config.installPins,read('payload/runner/runner-config.json',prior).installPins);
  assert.deepEqual(config.steps,manifest.businessSteps);
  assert.equal(manifest.businessSteps.length,108);
  assert.equal(new Set(manifest.businessSteps.map(step=>step.id)).size,108);
  assert.deepEqual(manifest.businessSteps,previous.businessSteps);
  assert.ok(priorWitnessIds.every(id=>!manifest.businessSteps.some(step=>step.id===id)));
  assert.deepEqual(manifest.businessSteps.filter(step=>step.witness).map(step=>step.id),[
    'publication-evidence','b07-revoked-ui','b07-expired-ui','v2-review-evidence','b07-v1-before-switch-ui',
    'b07-superseded-ui','b07-v2-read-ui','b07-server-audit','vault-created','vault-verified',
    'recovery-evidence','reopen-evidence','closeout-evidence',
  ]);
  for(const [action,gate] of [
    ['step08-create','vault-created'],['step08-verify','vault-verified'],
    ['step08-recover','recovery-evidence'],['step09-mapping-verify','reopen-evidence'],
  ]){
    const position=steps.findIndex(step=>step.id===action);
    assert.equal(steps[position+1].id,gate);
    assert.match(nativePromptInstructions[gate],/本机口令窗/u);
  }
  assert.notEqual(manifest.guestRoot,previous.guestRoot);
  assert.notEqual(manifest.outputRoot,previous.outputRoot);
  assert.deepEqual([manifest.scanFixture.sha256,manifest.scanFixture.pages],[scanSha,2]);
  assert.ok(read('inputs/truth/ocr-policy.json').allowedSourceSha256.includes(scanSha));
  assert.deepEqual(manifest.admission,previous.admission);
});

test('R4-31 protects R4-30 and pins the six new guest closeout records',()=>{
  const manifest=read('manifest.json'),previous=read('manifest.json',prior);
  const config=read('payload/runner/runner-config.json');
  const archived=read('execution-verification.json',prior);
  assert.equal(Object.keys(archived.evidence).length,1002);
  assert.deepEqual(manifest.archive.run30,{
    commit:'1d8c06bd73aa4990e95cb7fb0db74dfb77b2210f',evidenceBindings:1002,remaining:false,networkRemaining:false,
    starts:1,closeStatus:'CLOSED',xmlSha256:archived.main.xmlSha256,networkXmlSha256:archived.network.xmlSha256,
    guestProtection:'ATTRIBUTED_STARTUP_REGION_INPUT_CLEANUP',protectionComparisonSha256:archived.protection.comparisonSha256,
    verificationSha256:hash(raw('execution-verification.json',prior)),
  });
  assert.deepEqual(manifest.archive.run27,previous.archive.run27);
  assert.deepEqual(manifest.archive.run27.priorCoverage.operatorWitnesses.map(row=>row.id),priorWitnessIds);
  for(const path of [previous.guestRoot,previous.networkRoot,previous.outputRoot]){
    assert.ok(config.protection.additionalRoots.includes(path));
    assert.ok(!config.protectedAbsentRoots.includes(path));
  }
  for(const [key,branch,leaves] of [
    ['guestRoot','main',['result.json','task.xml','cleanup.json']],
    ['networkRoot','network',['network-result.json','task.xml','cleanup.json']],
  ])for(const leaf of leaves){
    const path=win32.join(previous[key],leaf);
    assert.deepEqual(config.protection.files.find(row=>row.path===path),{path,...pin(raw('state/'+branch+'/'+leaf,prior))});
  }
  assert.equal(manifest.protection.host.roots,previous.protection.host.roots+1);
  assert.ok(manifest.protection.host.files>=previous.protection.host.files+1002);
  assert.equal(manifest.protection.guest.additionalRoots,previous.protection.guest.additionalRoots+3);
  assert.equal(manifest.protection.guest.protectionPaths,previous.protection.guest.protectionPaths+9);
});

test('the deployment rebuilds identically and both preparation preflights prove zero VM or transport actions',async()=>{
  const locked=read('manifest.json'), receipt=read('local-preflight.json');
  const actual=await prepareDeployment();
  assert.deepEqual(actual.manifest,locked);
  assert.deepEqual(actual.runnerEntry,receipt.runnerEntry);
  assert.equal(actual.manifestSha256,receipt.manifestSha256);
  assert.equal(receipt.main.manifestSha256,actual.manifestSha256);
  assert.equal(receipt.network.manifestSha256,actual.manifestSha256);
  assert.deepEqual(receipt.main.timing,locked.timing);
  assert.deepEqual([actual.vmActions,receipt.vmActions,receipt.main.vmActions,receipt.network.vmActions,
    receipt.transportFactoryOrBrokerCalls,receipt.authorizationPresent,receipt.statePresent],[0,0,0,0,0,false,false]);
});

test('R4-31 reuses the strict startup protection audit and live-window binding, including B09 reopen',()=>{
  const rebind=bytes=>Buffer.from(bytes.toString('utf8').replaceAll('20261123-30','20261123-31'));
  for(const leaf of ['runner.ps1','protection-compare.ps1','review-ui.ps1','later-ui.ps1','step09-open-positive.ps1']){
    const name='payload/runner/'+leaf;
    assert.deepEqual(raw(name),rebind(raw(name,prior)),leaf);
  }
  assert.deepEqual(raw('protection.mjs'),raw('protection.mjs',prior));
});

test('every operator checkpoint shares the 30-minute deadline without consuming its automatic response budget',async()=>{
  const manifest=read('manifest.json'),previous=read('manifest.json',prior);
  const witnesses=steps.filter(step=>step.witness);
  assert.equal(witnesses.length,13);
  assert.deepEqual(witnesses.map(step=>step.id).sort(),Object.keys(criteria).sort());
  assert.deepEqual(manifest.budgets,previous.budgets);
  assert.deepEqual(manifest.timing,timing);
  assert.equal(timing.operatorEvidenceMs,1_800_000);
  async function waitAt(readyAt,interval){
    let elapsed=0;
    const ready=waitForOperatorEvidence(()=>elapsed>=readyAt,{
      now:()=>elapsed,pause:async ms=>{elapsed+=ms;},interval,
    });
    await ready;
    return elapsed;
  }
  assert.equal(await waitAt(17*60_000,2000),17*60_000);
  assert.equal(await waitAt(1_799_999,1_799_999),1_799_999);
  await assert.rejects(waitAt(1_800_000,1_799_999),/R18_OPERATOR_EVIDENCE_TIMEOUT/u);
});

test('all B06–B09 engine actions leave two minutes after the full 600-second guest wait',async()=>{
  const config=read('payload/runner/runner-config.json');
  assert.equal(timing.guestEngineControlMs,600_000);
  assert.equal(config.timing.guestEngineControlMs,600_000);
  assert.equal(timing.engineResponseGraceMs,120_000);
  assert.match(raw('driver.mjs').toString(),/const budget=requestBudgetMs\(step\);[\s\S]*obtain\('response-'\+seq\+'\.json',remaining\)[\s\S]*budgetMs:budget/u);
  for(const step of steps.filter(x=>/^step0[6-9]-/u.test(x.id))){
    const guestWait=step.id==='step07-v2-plan'?1_200_000:600_000;
    const budgetMs=requestBudgetMs(step);
    assert.equal(budgetMs,guestWait+120_000,step.id);
    let elapsed=0;
    const received=await withinBudget(step.id,async remaining=>{
      assert.equal(remaining,budgetMs);
      elapsed+=guestWait+1;
      return {report:{status:'INVOKED'}};
    },{budgetMs,now:()=>elapsed});
    assert.deepEqual(received.report,{status:'INVOKED'});
  }
});

test('PowerShell executes the locked request and acknowledgement wait arguments for every step',
  {skip:process.platform!=='win32'},()=>{
  const runnerDirectory=fileURLToPath(new URL('payload/runner/',root));
  const actual=runPowerShell(String.raw`
$runnerDirectory=${quote(runnerDirectory)}
$config=[IO.File]::ReadAllText((Join-Path $runnerDirectory 'runner-config.json'))|ConvertFrom-Json
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText((Join-Path $runnerDirectory 'runner.ps1')),[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'R18_TIMING_PARSE'}
$helper=@($ast.FindAll({
  param($node)
  $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -ceq 'Get-AcknowledgementWaitMs'
},$true))
$calls=@($ast.FindAll({
  param($node)
  $node -is [Management.Automation.Language.CommandAst] -and $node.GetCommandName() -ceq 'Await-Decision'
},$true))
if($helper.Count -ne 1 -or $calls.Count -ne 2){throw 'R18_TIMING_SHAPE'}
. ([scriptblock]::Create($helper[0].Extent.Text))
$request=[scriptblock]::Create($calls[0].Extent.Text)
$ack=[scriptblock]::Create($calls[1].Extent.Text)
function Await-Decision($name,$budget){@{name=$name;budget=$budget}}
$sequence=1
$records=@(foreach($stage in $config.steps){
  @{id=$stage.id;request=(& $request);ack=(& $ack)}
})
$records | ConvertTo-Json -Depth 6 -Compress
`);
  assert.equal(actual.length,108);
  for(const [index,record] of actual.entries()){
    const step=steps[index];
    assert.equal(record.id,step.id);
    assert.deepEqual(record.request,{name:'request-1.json',budget:360_000});
    const pause=step.witness?1_800_000:(budgets[step.budget]??0);
    assert.deepEqual(record.ack,{name:'ack-1.json',budget:900_000+pause});
  }
});

test('the generated main task covers the interactive plan and the offline precheck keeps its own limit',
  {skip:process.platform!=='win32'},()=>{
  const manifest=read('manifest.json');
  const main=taskCommand(manifest.task,manifest.guestRoot,'runner.ps1',manifest.files['payload/runner/runner.ps1'].sha256,
    ' -Root '+quote(manifest.guestRoot)+' -ConfigSha '+quote(manifest.configSha));
  const offline=taskCommand(manifest.networkTask,manifest.networkRoot,'probe.ps1',manifest.files['payload/network/probe.ps1'].sha256);
  assert.deepEqual(manifest.bindings,{net:hash(offline.script),main:hash(main.script)});
  const taskHours=runPowerShell(String.raw`
function Read-ExecutionLimit([string]$TaskScript){
  $tokens=$null;$errors=$null
  $ast=[Management.Automation.Language.Parser]::ParseInput($TaskScript,[ref]$tokens,[ref]$errors)
  if($errors.Count){throw 'R18_TASK_SETTINGS_PARSE'}
  $setting=@($ast.EndBlock.Statements|Where-Object {$_.Extent.Text -like '$s=New-ScheduledTaskSettingsSet*'})
  if($setting.Count -ne 1){throw 'R18_TASK_SETTINGS_SHAPE'}
  # Only construct the local settings object. Never execute registration or start commands.
  . ([scriptblock]::Create($setting[0].Extent.Text))
  [Xml.XmlConvert]::ToTimeSpan($s.ExecutionTimeLimit).TotalHours
}
@{main=(Read-ExecutionLimit ${quote(main.script)});network=(Read-ExecutionLimit ${quote(offline.script)})}|ConvertTo-Json -Compress
`);
  assert.deepEqual(taskHours,{main:72,network:5});
  const booked=steps.reduce((total,step)=>total+requestBudgetMs(step)+360_000+900_000+
    (step.witness?1_800_000:(budgets[step.budget]??0)),3_600_000);
  assert.equal(timing.plannedMainMs,230_010_000);
  assert.equal(timing.plannedMainMs,booked);
  assert.ok(taskHours.main*3_600_000>booked);
});

test('all 135 locked scripts are in R4-31 scope, with the checked PS5.1 entry and parser',
  {skip:process.platform!=='win32'},()=>{
  const manifest=read('manifest.json');
  for(const [name,expected] of Object.entries(manifest.files))assert.deepEqual(pin(raw(name)),expected,name);
  const scripts=Object.keys(manifest.files).filter(name=>name.startsWith('src/')||name.startsWith('payload/runner/')).map(name=>[name,raw(name)]);
  assert.equal(assertCurrentRunnerScripts(scripts,manifest.run),135);
  assert.throws(()=>assertCurrentRunnerScripts([['src/runner.ps1',raw('src/runner.ps1',prior)]],manifest.run),/R18_STALE_RUN_SCOPE/u);
  const directory=fileURLToPath(new URL('payload/runner/',root));
  assert.deepEqual(verifyRunnerEntry(directory,manifest),{
    runnerConfig:'PASS',wrongConfigSha:'CONFIG_SHA',wrongGuestRoot:'RUN_SCOPE',runConfig:'PASS',
  });
  const src=fileURLToPath(new URL('src/',root));
  const network=fileURLToPath(new URL('payload/network/',root));
  const ps=String.raw`$ErrorActionPreference='Stop'
    if($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1){throw 'POWERSHELL_51_REQUIRED'}
    foreach($file in (Get-ChildItem -LiteralPath ${quote(directory)},${quote(src)},${quote(network)} -Filter '*.ps1' -File)){
      $tokens=$null;$errors=$null
      $null=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($file.FullName,[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors)
      if($errors.Count){throw ($file.Name+' '+$errors[0].Message)}
    }
    'PASS'`;
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(ps,'utf16le').toString('base64')],
    {encoding:'utf8',windowsHide:true,timeout:15000});
  assert.equal(result.status,0,result.error?.message??result.stderr);
  assert.equal(result.stdout.trim(),'PASS');
});

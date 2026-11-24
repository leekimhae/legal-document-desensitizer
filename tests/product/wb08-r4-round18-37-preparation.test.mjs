import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {win32} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {pin, sha} from '../../artifacts/WB-08/r4-round18-20261124-37/assemble.mjs';
import {prepareDeployment} from '../../artifacts/WB-08/r4-round18-20261124-37/build.mjs';
import {assertCurrentRunnerScripts, verifyRunnerEntry} from '../../artifacts/WB-08/r4-round18-20261124-37/entry-check.mjs';
import {lock36, priorReleaseWitnessIds, priorWitnessIds, requestBudgetMs, steps, timing} from '../../artifacts/WB-08/r4-round18-20261124-37/plan.mjs';

const root = new URL('../../artifacts/WB-08/r4-round18-20261124-37/', import.meta.url);
const prior = new URL('../r4-round18-20261124-36/', root);
const raw = (name, base = root) => readFileSync(new URL(name, base));
const read = (name, base) => JSON.parse(raw(name, base));
const rebind = value => value.replaceAll('20261124-36', '20261124-37');
const configLeaf = 'payload/runner/runner-config.json';

test('R4-37 pins the opener and preserves the other R4-36 scripts and candidate bytes', () => {
  const manifest=read('manifest.json');
  const previous=read('manifest.json',prior);
  assert.deepEqual(Object.keys(manifest.files).sort(),Object.keys(previous.files).sort());
  const changed=new Set(['assemble.mjs','build.mjs','driver.mjs','plan.mjs',configLeaf,
    'payload/runner/later-ui.ps1','payload/runner/fault.ps1']);
  for(const [name,expected] of Object.entries(manifest.files)){
    const bytes=raw(name);
    assert.deepEqual(pin(bytes),expected,name);
    if(changed.has(name))continue;
    const old=raw(name,prior);
    assert.ok(bytes.equals(/\.(?:mjs|ps1|json)$/u.test(name)?Buffer.from(rebind(old.toString('utf8'))):old),name);
  }
  const body=base=>raw('payload/runner/later-ui.ps1',base).toString('utf8').replaceAll('\r\n','\n');
  const before='function Open-R18PositiveCase';
  const end='function Confirm-R18V2PublishDialog';
  assert.equal(body(root).split('function Read-R18ReopenControls')[0],rebind(body(prior).split(before)[0]));
  assert.equal(body(root).slice(body(root).indexOf(end)),rebind(body(prior).slice(body(prior).indexOf(end))));
  assert.deepEqual(manifest.candidate,previous.candidate);
  assert.equal(manifest.install,'C:\\PaddleCandidate-09\\CaseRedactor-Paddle');
  assert.equal(manifest.candidate.payloadManifestSha256,'2e00039a5c4b9b270174566d01945634e5bbe3170632d81acd6effd6d8b21e03');
  assert.equal(read(configLeaf).installPins.length,15);
  const material='b5d6b2c4bc61950080effe98cd9b85dbe0e154f7d989e8ac875aaa4feb5296ba';
  assert.deepEqual([manifest.scanFixture.sha256,manifest.scanFixture.pages],[material,2]);
  assert.ok(read('inputs/truth/ocr-policy.json').allowedSourceSha256.includes(material));
  assert.deepEqual(manifest.admission,previous.admission);
});

test('R4-37 runs V1 automatically and schedules exactly five B08–B09 live confirmations',()=>{
  const manifest=read('manifest.json');
  const previous=read('manifest.json',prior);
  const configuration=read(configLeaf);
  assert.deepEqual(steps,previous.businessSteps.filter(step=>!priorReleaseWitnessIds.includes(step.id)&&!step.id.startsWith('step07-')));
  assert.deepEqual(configuration.steps,steps);
  assert.equal(steps.length,96);
  const ids=steps.map(step=>step.id);
  assert.deepEqual(ids.slice(ids.indexOf('step06-sign-status'),ids.indexOf('vault-created')),
    ['step06-sign-status','close-before-recovery','start-recovery','open-recovery','step08-recovery-tab','step08-status','step08-create']);
  assert.deepEqual(steps.filter(step=>step.witness).map(step=>step.id),
    ['vault-created','vault-verified','recovery-evidence','reopen-evidence','closeout-evidence']);
  assert.deepEqual(manifest.archive.run27.priorCoverage.operatorWitnesses.map(row=>row.id),priorWitnessIds);
  for(const id of [...priorWitnessIds,...priorReleaseWitnessIds])assert.ok(!ids.includes(id),id);
  assert.deepEqual(timing,{...previous.timing,plannedMainMs:timing.plannedMainMs});
  assert.deepEqual([timing.guestEngineControlMs,timing.operatorEvidenceMs,timing.operatorEvidenceMs+timing.guestAckGraceMs,
    timing.mainExecutionLimitHours],[600_000,1_800_000,2_700_000,72]);
  assert.equal(requestBudgetMs({id:'step06-publish'}),720_000);
  assert.equal(requestBudgetMs({id:'step05-readiness'}),1_320_000);
});

test('R4-37 binds all 1,548 prior evidence files and preserves B07 backend uncertainty',()=>{
  const manifest=read('manifest.json');
  const previous=read('manifest.json',prior);
  const archived=read('execution-verification.json',prior);
  const {run36,...inherited}=manifest.archive;
  assert.deepEqual(inherited,previous.archive);
  assert.deepEqual([run36.commit,run36.evidenceBindings,run36.verificationSha256,run36.remaining,run36.networkRemaining],
    [lock36,1548,sha(raw('execution-verification.json',prior)),false,false]);
  assert.deepEqual(run36.priorCoverage,{workspaceId:archived.workspaceId,b06:'PASS',b07:archived.b07,
    operatorWitnesses:priorReleaseWitnessIds.map(id=>({id,sha256:sha(raw('state/operator/'+id+'.json',prior))})),
    v1FilesSha256:sha(raw('state/main/publication-v1-verified-pins.json',prior))});
  assert.equal(run36.priorCoverage.b07.status,'BACKEND_UNVERIFIED');
  assert.equal(run36.priorCoverage.b07.ui,'VERIFIED');
  assert.doesNotMatch(raw('driver.mjs').toString('utf8'),/evaluateB07\(/u);
  assert.match(raw('driver.mjs').toString('utf8'),/status:'B07_BACKEND_UNVERIFIED'/u);
  const config=read(configLeaf);
  const old=read(configLeaf,prior);
  assert.deepEqual(config.protection.additionalRoots,[...old.protection.additionalRoots,previous.guestRoot,previous.outputRoot,manifest.networkRoot]);
  const files=[];
  for(const [base,branch,names] of [[previous.guestRoot,'main',['result.json','task.xml','cleanup.json',
    'startup-workspace-recovery.json','administrative-readback.json','final-readback.json','publication-v1-verified-pins.json']],
  [previous.networkRoot,'network',['network-result.json','task.xml','cleanup.json']]])
    for(const name of names)files.push({path:win32.join(base,name),...pin(raw('state/'+branch+'/'+name,prior))});
  assert.deepEqual(config.protection.files,[...old.protection.files,...files]);
  assert.ok(manifest.protection.host.files>=previous.protection.host.files+1548);
});

test('R4-37 rebuilds the locked manifest with two zero-action local preflights',async()=>{
  const receipt=read('local-preflight.json');
  const checked=await prepareDeployment();
  assert.deepEqual(checked.manifest,read('manifest.json'));
  assert.equal(checked.manifestSha256,raw('manifest.sha256').toString().trim());
  assert.deepEqual(checked.runnerEntry,receipt.runnerEntry);
  assert.deepEqual([checked.manifestSha256,receipt.network.manifestSha256,receipt.main.manifestSha256],
    Array(3).fill(receipt.manifestSha256));
  assert.deepEqual([checked.vmActions,receipt.vmActions,receipt.network.vmActions,receipt.main.vmActions,
    receipt.transportFactoryOrBrokerCalls],[0,0,0,0,0]);
  assert.deepEqual([receipt.authorizationPresent,receipt.statePresent],[false,false]);
});

test('R4-37 binds 135 scripts and runs real PowerShell 5.1 entry and 130 syntax checks',
  {skip:process.platform!=='win32'},()=>{
    const manifest=read('manifest.json');
    const names=Object.keys(manifest.files).filter(name=>/^(?:src|payload\/runner)\//u.test(name));
    assert.equal(assertCurrentRunnerScripts(names.map(name=>[name,raw(name)]),manifest.run),135);
    assert.throws(()=>assertCurrentRunnerScripts([['src/runner.ps1',raw('src/runner.ps1',prior)]],manifest.run),/R18_STALE_RUN_SCOPE/u);
    assert.deepEqual(verifyRunnerEntry(fileURLToPath(new URL('payload/runner/',root)),manifest),
      {runnerConfig:'PASS',wrongConfigSha:'CONFIG_SHA',wrongGuestRoot:'RUN_SCOPE',runConfig:'PASS'});
    const quoted=name=>"'"+fileURLToPath(new URL(name,root)).replaceAll("'","''")+"'";
    const source=[
      "$ErrorActionPreference='Stop'",
      "if($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1){throw 'POWERSHELL_51_REQUIRED'}",
      '$files=@(Get-ChildItem -LiteralPath '+['src/','payload/runner/','payload/network/'].map(quoted).join(',')+" -Filter '*.ps1' -File)",
      "if($files.Count -ne 130){throw 'POWERSHELL_FILE_COUNT'}",
      'foreach($file in $files){',
      '  $tokens=$null;$errors=$null',
      '  $null=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($file.FullName,[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors)',
      "  if($errors.Count){throw ($file.Name+' '+$errors[0].Message)}",'}',"'PASS'",
    ].join('\n');
    const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(source,'utf16le').toString('base64')],
      {encoding:'utf8',windowsHide:true,timeout:15_000});
    assert.equal(result.status,0,result.error?.message ?? result.stderr);
    assert.equal(result.stdout.trim(),'PASS');
  });

import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {win32} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {prepareDeployment} from '../../artifacts/WB-08/r4-round18-20261122-20/build.mjs';
import {assertCurrentRunnerScripts,verifyRunnerEntry} from '../../artifacts/WB-08/r4-round18-20261122-20/entry-check.mjs';

const root=new URL('../../artifacts/WB-08/r4-round18-20261122-20/',import.meta.url);
const prior=new URL('../r4-round18-20261122-19/',root);
const raw=(file,base=root)=>readFileSync(new URL(file,base));
const read=(file,base)=>JSON.parse(raw(file,base));
const hash=data=>createHash('sha256').update(data).digest('hex');
const pin=data=>({bytes:data.length,sha256:hash(data)});
const portSha='2e00039a5c4b9b270174566d01945634e5bbe3170632d81acd6effd6d8b21e03';
const scanSha='b5d6b2c4bc61950080effe98cd9b85dbe0e154f7d989e8ac875aaa4feb5296ba';

test('R4-20 locks Candidate 09 and keeps all 113 checkpoint identities with the approved two-page OCR material',()=>{
  const manifest=read('manifest.json'),previous=read('manifest.json',prior);
  const config=read('payload/runner/runner-config.json');
  assert.deepEqual([manifest.run,manifest.task,manifest.networkTask,manifest.install],[
    'r4-round18-20261122-20','WB08-R4-ROUND18-20261122-20','WB08-R4-ROUND18-NETWORK-20261122-20','C:\\PaddleCandidate-09\\CaseRedactor-Paddle']);
  assert.equal(hash(raw('manifest.json')),raw('manifest.sha256').toString().trim());
  assert.equal(manifest.candidate.payloadManifestSha256,portSha);
  assert.deepEqual(manifest.candidate,previous.candidate);
  assert.equal(config.installPins.length,15);
  assert.deepEqual(config.installPins,read('payload/runner/runner-config.json',prior).installPins);
  assert.deepEqual(config.steps,manifest.businessSteps);
  assert.equal(manifest.businessSteps.length,113);
  assert.equal(new Set(manifest.businessSteps.map(step=>step.id)).size,113);
  const sorted=rows=>[...rows].sort((a,b)=>a.id.localeCompare(b.id,'en'));
  assert.deepEqual(sorted(manifest.businessSteps),sorted(previous.businessSteps));
  assert.deepEqual([manifest.scanFixture.sha256,manifest.scanFixture.pages],[scanSha,2]);
  assert.ok(read('inputs/truth/ocr-policy.json').allowedSourceSha256.includes(scanSha));
  assert.deepEqual(manifest.admission,previous.admission);
});

test('R4-20 protects R4-19 and pins the six new guest closeout records',()=>{
  const manifest=read('manifest.json'),previous=read('manifest.json',prior);
  const config=read('payload/runner/runner-config.json');
  const archived=read('execution-verification.json',prior);
  assert.equal(Object.keys(archived.evidence).length,700);
  assert.deepEqual(manifest.archive.run19,{
    commit:'55e65c146cff352c7da2648b7a5f60305c0bccc2',evidenceBindings:700,remaining:false,networkRemaining:false,
    starts:1,closeStatus:'CLOSED',xmlSha256:archived.main.xmlSha256,networkXmlSha256:archived.network.xmlSha256,
  });
  assert.deepEqual(manifest.archive.run18,previous.archive.run18);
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
  assert.ok(manifest.protection.host.files>=previous.protection.host.files+700);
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
  assert.deepEqual([actual.vmActions,receipt.vmActions,receipt.main.vmActions,receipt.network.vmActions,
    receipt.transportFactoryOrBrokerCalls,receipt.authorizationPresent,receipt.statePresent],[0,0,0,0,0,false,false]);
});

test('all 134 locked scripts are in R4-20 scope, with the checked PS5.1 entry and parser',
  {skip:process.platform!=='win32'},()=>{
  const manifest=read('manifest.json');
  for(const [name,expected] of Object.entries(manifest.files))assert.deepEqual(pin(raw(name)),expected,name);
  const scripts=Object.keys(manifest.files).filter(name=>name.startsWith('src/')||name.startsWith('payload/runner/')).map(name=>[name,raw(name)]);
  assert.equal(assertCurrentRunnerScripts(scripts,manifest.run),134);
  assert.throws(()=>assertCurrentRunnerScripts([['src/runner.ps1',raw('src/runner.ps1',prior)]],manifest.run),/R18_STALE_RUN_SCOPE/u);
  const directory=fileURLToPath(new URL('payload/runner/',root));
  assert.deepEqual(verifyRunnerEntry(directory,manifest),{
    runnerConfig:'PASS',wrongConfigSha:'CONFIG_SHA',wrongGuestRoot:'RUN_SCOPE',runConfig:'PASS',
  });
  const ps=String.raw`$ErrorActionPreference='Stop'
    foreach($file in (Get-ChildItem -LiteralPath '${directory.replaceAll("'","''")}' -Filter '*.ps1' -File)){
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

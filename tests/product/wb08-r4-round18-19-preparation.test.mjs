import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync,existsSync,mkdtempSync,readFileSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,posix,sep,win32} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {prepareDeployment} from '../../artifacts/WB-08/r4-round18-20261122-19/build.mjs';
import {assertCurrentRunnerScripts,verifyRunnerEntry} from '../../artifacts/WB-08/r4-round18-20261122-19/entry-check.mjs';
import {assertOcrAdmission} from '../../artifacts/WB-08/r4-round18-20261122-19/scan-fixture.mjs';
import {assertScanOrganization,criteria,reviewCaptureStages,verifySettledScan} from '../../artifacts/WB-08/r4-round18-20261122-19/checks.mjs';
import {indexedZip} from '../../tools/paddle/zip-payload.mjs';

const root=new URL('../../artifacts/WB-08/r4-round18-20261122-19/',import.meta.url);
const prior='../r4-round18-20261122-18/';
const repo=new URL('../../../',root);
const allowedScan='b5d6b2c4bc61950080effe98cd9b85dbe0e154f7d989e8ac875aaa4feb5296ba';
const bytes=name=>readFileSync(new URL(name,root));
const source=name=>bytes(name).toString('utf8');
const json=name=>JSON.parse(source(name));
const sha=data=>createHash('sha256').update(data).digest('hex');

test('Material 06 matches the approved business PDF and the unchanged Candidate 09 portable allowlist',()=>{
  const manifest=json('manifest.json'), fixture=manifest.scanFixture;
  const index=json('payload/runner/版本与素材清单.json').materials;
  assert.equal(index.length,7);
  assert.deepEqual(index.filter(row=>row.path!==fixture.path),
    json(prior+'payload/runner/版本与素材清单.json').materials.filter(row=>row.path!==fixture.path));
  const expected={bytes:42675,sha256:allowedScan};
  assert.deepEqual(manifest.files['payload/runner/'+fixture.path],expected);
  assert.deepEqual(index.find(row=>row.path===fixture.path),{role:'positive',path:fixture.path,...expected});
  const original=bytes('../final-closeout-20261112/'+fixture.path);
  assert.deepEqual(bytes('inputs/'+fixture.path),original);
  assert.deepEqual(bytes('payload/runner/'+fixture.path),original);
  const zip=indexedZip(fileURLToPath(new URL(manifest.candidate.archive,repo)));
  try{
    const portable=zip.read('CaseRedactor-Paddle/便携清单.json');
    const policy=zip.read('CaseRedactor-Paddle/'+fixture.policyPath);
    assert.equal(portable.sha256,'2e00039a5c4b9b270174566d01945634e5bbe3170632d81acd6effd6d8b21e03');
    assert.equal(policy.sha256,fixture.policySha256);
    assert.deepEqual(bytes('inputs/truth/ocr-policy.json'),policy.data);
    const actual=JSON.parse(policy.data);
    assert.equal(actual.allowedSourceSha256.length,4);
    assertOcrAdmission(actual,allowedScan);
    assert.throws(()=>assertOcrAdmission(actual,json('../r4-round18-20261122-16/inputs/truth/scan.json').pdfSha256),/R18_SCAN_NOT_ALLOWLISTED/u);
  }finally{zip.close();}
});

const python=fileURLToPath(new URL('.runtime/python/python.exe',repo));
test('PDFium independently checks all four allowlist matches, and Material 06 embeds the exact two truth rasters',
  {skip:!existsSync(python)&&'requires the existing local imaging runtime'},()=>{
    const fixture=json('manifest.json').scanFixture, truth=json('inputs/truth/scan.json');
    const sources=[
      ['tests/fixtures/T04.3/synthetic-scan.pdf',2],['tests/fixtures/T04.3/rotated-cropped.pdf',1],
      ['tests/fixtures/WB-04/synthetic-small-scan.pdf',2],
      ['artifacts/WB-08/r4-round18-20261122-19/inputs/'+fixture.path,2],
    ];
    assert.deepEqual([fixture.pages,fixture.imagePages,fixture.textPages],[2,2,0]);
    assert.deepEqual([truth.pdfSha256,truth.pagesWithText,truth.sourceLabel],[allowedScan,0,'WB08-FINAL-20261112']);
    assert.deepEqual(truth.pages.map(row=>[row.sensitive,row.category,row.box]),
      Array.from({length:2},()=>['澄帆公司','organization',[128,133,224,155]]));
    assert.ok(truth.pages[0].lines.includes('金额：208元')&&truth.pages[1].lines.includes('编号：FINAL-SCAN-02'));
    for(const row of truth.pages)assert.equal(sha(bytes('inputs/'+row.image)),row.sha256);
    const observed=sources.map(([file,pageCount],i)=>{
      const params=[fileURLToPath(new URL('src/materials.py',root)),fileURLToPath(new URL(file,repo))];
      if(i===3)params.push(...truth.pages.map(row=>fileURLToPath(new URL('inputs/'+row.image,root))));
      const result=JSON.parse(execFileSync(python,['-X','utf8',...params]));
      assert.equal(result.pageCount,pageCount);
      assert.deepEqual(result.pages,Array.from({length:pageCount},()=>({textChars:0,images:1,objects:1})));
      return result.sha256;
    });
    assert.deepEqual(observed,json('inputs/truth/ocr-policy.json').allowedSourceSha256);
  });

test('the settled gate accepts both source-bound OCR pages and refuses drift in source, bytes or recognized text',()=>{
  const manifest=json('manifest.json'), fixture=manifest.scanFixture;
  const document=JSON.parse(readFileSync(new URL('artifacts/WB-08/paddle-replacement-20261115/vm-retest-20261115-05/'+
    'single-originals/phase/06-全新两页扫描-合成.pdf/ocr.json',repo)));
  const materialId='test-material-06',jobId='test-ocr-job',workspaceId='test-workspace';
  const proof={workspace:{workspaceId},materials:[{name:posix.basename(fixture.path),materialId,
    sourceSha256:allowedScan,storedSha256:allowedScan}]};
  function evaluate(doc){
    const raw=Buffer.from(JSON.stringify(doc)), artifact={output:'ocr.json',sha256:sha(raw),bytes:raw.length,jobId};
    const scan={kind:'ocr.json',base64:raw.toString('base64'),materialId,jobId,stable:true,...artifact};
    const report={materials:[{materialId,routes:[{sourceMatches:true,resultVerified:true,status:'succeeded',finalEngine:'mineru',artifact}]}]};
    return {settled:{run:manifest.run,workspaceId,complete:true,sources:[scan]},report,artifact};
  }
  const {settled,report,artifact}=evaluate(document);
  assert.deepEqual(verifySettledScan(settled,proof,report,fixture),{materialId,sourceSha256:allowedScan,
    artifactSha256:artifact.sha256,pages:2,organizationMentions:2});
  assert.throws(()=>verifySettledScan(settled,proof,report,{...fixture,sha256:'0'.repeat(64)}),/R18_OCR_IMPORT_SHA/u);
  const drift={...settled,sources:[{...settled.sources[0],base64:Buffer.from('{}').toString('base64')}]};
  assert.throws(()=>verifySettledScan(drift,proof,report,fixture),/R18_OCR_ARTIFACT_DRIFT/u);
  const badText=structuredClone(document);
  const amount=badText.blocks.find(row=>row.text.includes('208'));
  amount.text=amount.text.replace('208','218');
  const bad=evaluate(badText);
  assert.throws(()=>verifySettledScan(bad.settled,proof,bad.report,fixture),/R18_OCR_PAGE_TEXT/u);
});

test('resolved scan organizations must have two grouped mentions and one consistent token',()=>{
  const fixture=json('manifest.json').scanFixture;
  const organization={text:'澄帆公司',mentions:2,entityIds:['group'],tokens:['token']};
  assert.doesNotThrow(()=>assertScanOrganization({organizations:[organization]},fixture));
  assert.throws(()=>assertScanOrganization({organizations:[]},fixture),/R18_OCR_ORGANIZATION_REQUIRED/u);
  assert.throws(()=>assertScanOrganization({organizations:[{...organization,entityIds:['one','two']}]},fixture),
    /R18_OCR_ORGANIZATION_GROUP/u);
});

test('R4-19 locks the same Candidate 09 and all 113 R4-18 checkpoints',()=>{
  const manifest=json('manifest.json'), previous=json(prior+'manifest.json');
  const config=json('payload/runner/runner-config.json');
  assert.deepEqual([manifest.run,manifest.task,manifest.networkTask,manifest.outputRoot],[
    'r4-round18-20261122-19','WB08-R4-ROUND18-20261122-19','WB08-R4-ROUND18-NETWORK-20261122-19',
    'C:\\Users\\小李\\Desktop\\WB08-R4-Round18-20261122-19',
  ]);
  assert.equal(manifestSha(),source('manifest.sha256').trim());
  assert.deepEqual(manifest.candidate,previous.candidate);
  assert.equal(manifest.install,'C:\\PaddleCandidate-09\\CaseRedactor-Paddle');
  assert.equal(config.installPins.length,15);
  assert.deepEqual(config.installPins,json(prior+'payload/runner/runner-config.json').installPins);
  assert.deepEqual(manifest.businessSteps,previous.businessSteps);
  assert.equal(manifest.businessSteps.length,113);
  assert.equal(manifest.businessSteps.filter(s=>s.id.startsWith('b07-')&&s.witness).length,6);
  assert.deepEqual(manifest.budgets,previous.budgets);
  assert.deepEqual(manifest.releaseProtection,previous.releaseProtection);
});
const manifestSha=()=>sha(bytes('manifest.json'));

test('the stage table has a unique receipt scope and matches all shipped commands and witness schemas',()=>{
  const steps=json('manifest.json').businessSteps;
  assert.deepEqual(json('payload/runner/runner-config.json').steps,steps);
  assert.equal(new Set(steps.map(step=>step.id)).size,113);
  const witnesses=steps.filter(step=>step.witness).map(step=>step.id).sort();
  assert.deepEqual(witnesses,Object.keys(criteria).sort());
  for(const {id,entry,witness} of steps){
    assert.match(id,/^[a-z0-9]+(?:-[a-z0-9]+)*$/u);
    if(witness||['start','reopen','start-negative','start-recovery'].includes(id)||id.startsWith('close-'))continue;
    assert.match(entry,/^[a-z0-9]+(?:-[a-z0-9]+)*$/u);
    assert.ok(bytes('payload/runner/'+entry+'.ps1').length,id);
  }
  assert.deepEqual(steps.filter(step=>step.entry==='capture-review').map(step=>step.id),reviewCaptureStages);
  assert.match(source('payload/runner/runner.ps1'),/\('response-'\+\$sequence\+'\.json'\).*run=\$config\.run;id=\$stage\.id;seq=\$sequence;report=\$report/u);
  assert.match(source('payload/runner/run-postcheck.ps1'),/-OutputPath \(Join-Path \$RunDir 'postcheck-final\.raw\.json'\)/u);
  assert.match(source('driver.mjs'),/remote\('postcheck-final\.raw\.json'\);assert\.equal\(sha\(raw\),r\.report\.sha256\)/u);
});

test('R4-19 freezes the R4-18 output and both task roots and inherits ACL recovery pins',()=>{
  const manifest=json('manifest.json'), previous=json(prior+'manifest.json');
  const config=json('payload/runner/runner-config.json');
  for(const key of ['guestRoot','networkRoot','outputRoot']){
    assert(config.protection.additionalRoots.includes(previous[key]));
    assert(!config.protectedAbsentRoots.includes(previous[key]));
  }
  for(const [branch,key,names] of [
    ['main','guestRoot',['result.json','task.xml','cleanup.json']],
    ['network','networkRoot',['network-result.json','task.xml','cleanup.json']],
  ]){
    for(const name of names){
      const local=bytes(prior+'state/'+branch+'/'+name), path=win32.join(previous[key],name);
      assert.deepEqual(config.protection.files.find(p=>p.path===path),{path,bytes:local.length,sha256:sha(local)});
    }
  }
  assert.deepEqual(manifest.archive.repair09,previous.archive.repair09);
  assert.deepEqual(manifest.archive.run16,previous.archive.run16);
  assert.deepEqual(manifest.archive.run17,previous.archive.run17);
  assert.equal(manifest.protection.host.roots,previous.protection.host.roots+1);
  assert.equal(manifest.protection.guest.additionalRoots,previous.protection.guest.additionalRoots+3);
  assert.equal(manifest.protection.guest.protectionPaths,previous.protection.guest.protectionPaths+9);
});

test('R4-19 rebuilds its manifest from 515 sealed R4-18 evidence files and its local preflight uses no transport',async()=>{
  const manifest=json('manifest.json'), receipt=json('local-preflight.json');
  const run18=manifest.archive.run18;
  assert.deepEqual([run18.commit,run18.evidenceBindings,run18.closeStatus,run18.remaining,run18.networkRemaining],
    ['a8d44a2e5c64f83e18a7677552029521c1e16a99',515,'CLOSED',false,false]);
  const newer=await prepareDeployment();
  assert.deepEqual(newer.manifest,manifest);
  assert.deepEqual(newer.runnerEntry,receipt.runnerEntry);
  assert.equal(receipt.manifestSha256,manifestSha());
  assert.equal(receipt.main.manifestSha256,receipt.manifestSha256);
  assert.equal(receipt.network.manifestSha256,receipt.manifestSha256);
  assert.deepEqual([newer.vmActions,receipt.vmActions,receipt.main.vmActions,receipt.network.vmActions,
    receipt.transportFactoryOrBrokerCalls,receipt.authorizationPresent,receipt.statePresent],[0,0,0,0,0,false,false]);
});

test('R4-19 pins and carries over the scrolled navigation, verified B01 and fast-snapshot sources',()=>{
  const manifest=json('manifest.json');
  const config=json('payload/runner/runner-config.json');
  for(const [name,pin] of Object.entries(manifest.files)){
    const data=bytes(name);
    assert.deepEqual(pin,{bytes:data.length,sha256:sha(data)},name);
  }
  for(const row of config.files){
    assert.deepEqual(manifest.files['payload/runner/'+row.name],{bytes:row.bytes,sha256:row.sha256});
  }
  assert.equal(manifest.configSha,sha(bytes('payload/runner/runner-config.json')));
  for(const name of ['release-tree.cs','workspace-observe.ps1','create-dialog.ps1','pre-create.ps1','step10-create-negative.ps1',
    'multi-import.ps1','import-six.ps1','native-dialog.cs','native-path.ps1']){
    assert.deepEqual(bytes('payload/runner/'+name),bytes(prior+'payload/runner/'+name),name);
  }
  for(const name of ['parse-ui.ps1','step02-activate.ps1','step02-observe.ps1']){
    assert.deepEqual(bytes('payload/runner/'+name),bytes('src/'+name),name);
    assert.deepEqual(bytes('payload/runner/'+name),bytes(prior+'payload/runner/'+name),name);
  }
  const runner=source('payload/runner/runner.ps1');
  assert.match(runner,/Load-Source 'parse-ui\.ps1'/u);
  assert.match(runner,/elseif\(\$stage\.id -cin \$parseStages\)\{\s+\$fault=Get-R18ParseStepFault/u);
  assert.match(source('payload/runner/step02-observe.ps1'),/Read-StepJson[^\n]+step02-navigation\.json/u);
  assert.doesNotMatch(source('payload/runner/step02-observe.ps1'),/Invoke-StepElement|Get-R18Main|Get-R18Tree/u);
  const parseUi=source('payload/runner/parse-ui.ps1');
  assert.match(parseUi,/Set-R18ParseActionPosition \$button[\s\S]*-RequireFocus[\s\S]*Save-StepEvidence 'step02-activation-intent\.json'[\s\S]*Invoke-R18ParsePattern \$pattern/u);
  assert.match(parseUi,/\$fault\.liveSignalDiagnostics=\$Progress\.liveSignalDiagnostics/u);
  assert.match(parseUi,/\$fault\.pageWaitDiagnostics=\$Progress\.pageWaitDiagnostics/u);
  assert.match(source('payload/runner/step02-observe.ps1'),/Assert-R18ParseView[^\n]+-AllowOffscreenBinding/u);
});

test('every shipped script uses only the R4-19 runtime scope',()=>{
  const manifest=json('manifest.json');
  const scripts=Object.keys(manifest.files)
    .filter(name=>name.startsWith('src/')||name.startsWith('payload/runner/'))
    .map(name=>[name,bytes(name)]);
  assert.equal(assertCurrentRunnerScripts(scripts,manifest.run),134);
  for(const [name,code] of [
    ['src/runner.ps1',source(prior+'src/runner.ps1')],
    ['payload/runner/helpers/late.ps1',"$run='r4-round18-20261122-18'"],
    ['payload/runner/helpers/task.py','TASK = "WB08-R4-ROUND18-NETWORK-20261122-18"'],
    ['src/materials.py','FIXTURE_ORIGIN = "r4-round18-20261122-18"'],
  ]){
    assert.throws(()=>assertCurrentRunnerScripts([[name,Buffer.from(code)]],manifest.run),/R18_STALE_RUN_SCOPE/u);
  }
});

test('real PowerShell entry accepts R4-19 and rejects stale runner bytes against the locked configs',
  {skip:process.platform!=='win32'},t=>{
    const manifest=json('manifest.json');
    const directory=fileURLToPath(new URL('payload/runner/',root));
    assert.deepEqual(bytes('src/runner.ps1'),bytes('payload/runner/runner.ps1'));
    assert.match(source('payload/runner/runner.ps1'),/\$config\.run -cne 'r4-round18-20261122-19'/u);
    assert.equal(sha(bytes('payload/runner/runner-config.json')),manifest.configSha);
    assert.equal(json('payload/runner/run-config.json').run,manifest.run);
    assert.deepEqual(verifyRunnerEntry(directory,manifest),{
      runnerConfig:'PASS',wrongConfigSha:'CONFIG_SHA',wrongGuestRoot:'RUN_SCOPE',runConfig:'PASS',
    });
    const prefix=join(realpathSync(tmpdir()),'wb08-r4-19-entry-');
    const scratch=mkdtempSync(prefix);
    t.after(()=>{
      const resolved=realpathSync(scratch);
      assert(resolved===scratch&&resolved.startsWith(prefix)&&!resolved.slice(prefix.length).includes(sep));
      rmSync(resolved,{recursive:true,force:true});
    });
    for(const leaf of ['runner-config.json','run-config.json','run-context.ps1']){
      copyFileSync(join(directory,leaf),join(scratch,leaf));
    }
    copyFileSync(fileURLToPath(new URL(prior+'payload/runner/runner.ps1',root)),join(scratch,'runner.ps1'));
    assert.throws(()=>verifyRunnerEntry(scratch,manifest),/R18_LOCAL_ENTRY_EXPECTED_PASS_GOT_RUN_SCOPE/u);
  });

test('R4-19 PowerShell 5.1 parser accepts the payload and native dependencies compile',
  {skip:process.platform!=='win32'},()=>{
    const runner=fileURLToPath(new URL('payload/runner/',root)).replaceAll("'","''");
    const script=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
      foreach($file in (Get-ChildItem -LiteralPath '${runner}' -Filter '*.ps1' -File)){
        $tokens=$null;$errors=$null
        $null=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($file.FullName,[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors)
        if(@($errors).Count){throw ($file.Name+' '+$errors[0].Message)}
      }
      Add-Type -Path @('query-pin.cs','window-metadata.cs','release-tree.cs','native-dialog.cs' |
        ForEach-Object {Join-Path '${runner}' $_})
      'PASS'`;
    const output=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
      Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true});
    assert.match(output,/PASS/u);
  });

import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync,mkdtempSync,readFileSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep,win32} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {prepareDeployment} from '../../artifacts/WB-08/r4-round18-20261122-16/build.mjs';
import {assertCurrentRunnerScripts,verifyRunnerEntry} from '../../artifacts/WB-08/r4-round18-20261122-16/entry-check.mjs';

const root=new URL('../../artifacts/WB-08/r4-round18-20261122-16/',import.meta.url);
const prior='../r4-round18-20261122-15/';
const bytes=name=>readFileSync(new URL(name,root));
const source=name=>bytes(name).toString('utf8');
const json=name=>JSON.parse(source(name));
const sha=data=>createHash('sha256').update(data).digest('hex');

test('R4-16 locks the same Candidate 09 and all 113 R4-15 checkpoints',()=>{
  const manifest=json('manifest.json'), previous=json(prior+'manifest.json');
  const config=json('payload/runner/runner-config.json');
  assert.deepEqual([manifest.run,manifest.task,manifest.networkTask,manifest.outputRoot],[
    'r4-round18-20261122-16','WB08-R4-ROUND18-20261122-16','WB08-R4-ROUND18-NETWORK-20261122-16',
    'C:\\Users\\小李\\Desktop\\WB08-R4-Round18-20261122-16',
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

test('R4-16 freezes the R4-15 output and both task roots, and locks exact ACL recovery receipts',()=>{
  const manifest=json('manifest.json'), previous=json(prior+'manifest.json');
  const repair='../paddle-20261122-09-acl-repair/';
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
  const repairState=json(repair+'repair.json'), recovered=json(repair+'recover.json'), clean=json(repair+'cleanup.json');
  assert.deepEqual([repairState.beforeOwner,repairState.afterOwner],['BUILTIN\\Administrators','DESKTOP-NTBK127\\小李']);
  assert.equal(repairState.parentBeforeOwner,repairState.parentAfterOwner);
  const installed={manifestSha256:manifest.candidate.payloadManifestSha256,pins:manifest.candidate.pins};
  for(const receipt of [repairState,recovered]){
    assert.deepEqual(receipt.before,installed);
    assert.deepEqual(receipt.after,installed);
  }
  assert.equal(recovered.writeDac.length,16);
  assert.ok(recovered.writeDac.every(x=>x.owner===repairState.afterOwner&&x.win32===0));
  assert.deepEqual([recovered.entry.request.installRoot,recovered.native.jobs,recovered.journalsRemaining],[manifest.install,1,0]);
  assert.deepEqual([clean.remaining,clean.candidateProcesses,clean.relatedTasks,clean.forceUsed],[false,0,0,false]);
  for(const name of ['repair.json','recover.json','cleanup.json','task.xml']){
    const local=bytes(repair+name);
    const path='C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\candidate09-acl-repair-20261122-01\\'+name;
    assert.deepEqual(config.protection.files.find(p=>p.path===path),{path,bytes:local.length,sha256:sha(local)});
    assert.deepEqual(manifest.archive.repair09.receipts[name],{bytes:local.length,sha256:sha(local)});
  }
  assert.equal(manifest.protection.host.roots,previous.protection.host.roots+2);
});

test('R4-16 rebuilds its manifest from sealed R4-15 evidence and its local preflight uses no transport',async()=>{
  const manifest=json('manifest.json'), receipt=json('local-preflight.json');
  const run15=manifest.archive.run15;
  assert.deepEqual([run15.commit,run15.evidenceBindings,run15.closeStatus,run15.remaining,run15.networkRemaining],
    ['48609603887643b2dc2e03f204ffeada71d3b86a',256,'CLOSED',false,false]);
  const newer=await prepareDeployment();
  assert.deepEqual(newer.manifest,manifest);
  assert.deepEqual(newer.runnerEntry,receipt.runnerEntry);
  assert.equal(receipt.manifestSha256,manifestSha());
  assert.equal(receipt.main.manifestSha256,receipt.manifestSha256);
  assert.equal(receipt.network.manifestSha256,receipt.manifestSha256);
  assert.deepEqual([newer.vmActions,receipt.vmActions,receipt.main.vmActions,receipt.network.vmActions,
    receipt.transportFactoryOrBrokerCalls,receipt.authorizationPresent,receipt.statePresent],[0,0,0,0,0,false,false]);
});

test('R4-16 pins and carries over the scrolled navigation, verified B01 and fast-snapshot sources',()=>{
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

test('every shipped script uses only the R4-16 runtime scope',()=>{
  const manifest=json('manifest.json');
  const scripts=Object.keys(manifest.files)
    .filter(name=>name.startsWith('src/')||name.startsWith('payload/runner/'))
    .map(name=>[name,bytes(name)]);
  assert.equal(assertCurrentRunnerScripts(scripts,manifest.run),134);
  for(const [name,code] of [
    ['src/runner.ps1',source(prior+'src/runner.ps1')],
    ['payload/runner/helpers/late.ps1',"$run='r4-round18-20261122-15'"],
    ['payload/runner/helpers/task.py','TASK = "WB08-R4-ROUND18-NETWORK-20261122-15"'],
    ['src/materials.py','FIXTURE_ORIGIN = "r4-round18-20261122-15"'],
  ]){
    assert.throws(()=>assertCurrentRunnerScripts([[name,Buffer.from(code)]],manifest.run),/R18_STALE_RUN_SCOPE/u);
  }
});

test('real PowerShell entry accepts R4-16 and rejects stale runner bytes against the locked configs',
  {skip:process.platform!=='win32'},t=>{
    const manifest=json('manifest.json');
    const directory=fileURLToPath(new URL('payload/runner/',root));
    assert.deepEqual(bytes('src/runner.ps1'),bytes('payload/runner/runner.ps1'));
    assert.match(source('payload/runner/runner.ps1'),/\$config\.run -cne 'r4-round18-20261122-16'/u);
    assert.equal(sha(bytes('payload/runner/runner-config.json')),manifest.configSha);
    assert.equal(json('payload/runner/run-config.json').run,manifest.run);
    assert.deepEqual(verifyRunnerEntry(directory,manifest),{
      runnerConfig:'PASS',wrongConfigSha:'CONFIG_SHA',wrongGuestRoot:'RUN_SCOPE',runConfig:'PASS',
    });
    const prefix=join(realpathSync(tmpdir()),'wb08-r4-16-entry-');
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

test('R4-16 PowerShell 5.1 parser accepts the payload and native dependencies compile',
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

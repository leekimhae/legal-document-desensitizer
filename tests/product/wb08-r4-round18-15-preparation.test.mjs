import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync,mkdtempSync,readFileSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep,win32} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {prepareDeployment} from '../../artifacts/WB-08/r4-round18-20261122-15/build.mjs';
import {assertCurrentRunnerScripts,verifyRunnerEntry} from '../../artifacts/WB-08/r4-round18-20261122-15/entry-check.mjs';

const root=new URL('../../artifacts/WB-08/r4-round18-20261122-15/',import.meta.url);
const prior='../r4-round18-20261122-14/';
const bytes=name=>readFileSync(new URL(name,root));
const source=name=>bytes(name).toString('utf8');
const json=name=>JSON.parse(source(name));
const sha=data=>createHash('sha256').update(data).digest('hex');

test('R4-15 locks Candidate 09 and preserves the complete R4-14 plan and operator-led B07',()=>{
  const manifest=json('manifest.json');
  const previous=json(prior+'manifest.json');
  const candidate=json('../paddle-20261122-09/candidate.json');
  const config=json('payload/runner/runner-config.json');
  const runConfig=json('payload/runner/run-config.json');
  assert.equal(source('manifest.sha256').trim(),sha(bytes('manifest.json')));
  assert.deepEqual([manifest.run,manifest.task,manifest.networkTask,manifest.install],
    ['r4-round18-20261122-15','WB08-R4-ROUND18-20261122-15','WB08-R4-ROUND18-NETWORK-20261122-15',candidate.install]);
  assert.equal(manifest.outputRoot,'C:\\Users\\小李\\Desktop\\WB08-R4-Round18-20261122-15');
  assert.deepEqual(manifest.candidate,candidate);
  assert.equal(candidate.pins.length,15);
  assert.deepEqual(config.installPins,candidate.pins.map(p=>({...p,path:win32.join(candidate.install,p.path)})));
  assert.equal(runConfig.status,'PINNED_CANDIDATE_09');
  for(const [name,digest] of Object.entries(runConfig.digests))assert.equal(digest,candidate.pins.find(p=>p.path===name).sha256);
  assert.deepEqual(manifest.businessSteps,previous.businessSteps);
  assert.equal(manifest.businessSteps.length,113);
  assert.equal(manifest.businessSteps.filter(s=>s.id.startsWith('b07-')&&s.witness).length,6);
  assert.deepEqual(manifest.budgets,previous.budgets);
  assert.match(source('payload/network/probe.ps1'),/Get-P2CandidateSnapshot 'C:\\PaddleCandidate-09\\CaseRedactor-Paddle'/);
});

test('R4-15 protects the R4-14 case, both task roots, earlier release pins and Candidate 09 deployment receipts',()=>{
  const manifest=json('manifest.json'), previous=json(prior+'manifest.json');
  const config=json('payload/runner/runner-config.json'), oldConfig=json(prior+'payload/runner/runner-config.json');
  for(const key of ['guestRoot','networkRoot','outputRoot']){
    assert(config.protection.additionalRoots.includes(previous[key]));
    assert(!config.protectedAbsentRoots.includes(previous[key]));
  }
  assert.deepEqual(config.protectedAbsentRoots,oldConfig.protectedAbsentRoots);
  for(const pin of oldConfig.installPins)assert(config.protection.files.some(p=>JSON.stringify(p)===JSON.stringify(pin)));
  for(const [branch,key,files] of [
    ['main','guestRoot',['result.json','task.xml','cleanup.json']],
    ['network','networkRoot',['network-result.json','task.xml','cleanup.json']],
  ]){
    for(const name of files){
      const data=bytes(prior+'state/'+branch+'/'+name), path=win32.join(previous[key],name);
      assert.deepEqual(config.protection.files.find(p=>p.path===path),{path,sha256:sha(data),bytes:data.length});
    }
  }
  for(const name of ['preflight-verified.json','verified.json']){
    const data=bytes('../paddle-20261122-09/guest-deployment/'+name);
    const path='C:\\Users\\Public\\Documents\\WB08-Acceptance\\paddle-20261122-09-deployment\\'+name;
    assert.deepEqual(config.protection.files.find(p=>p.path===path),{path,sha256:sha(data),bytes:data.length});
  }
  assert.deepEqual(manifest.releaseProtection.manifestPins.slice(0,-1),previous.releaseProtection.manifestPins);
  assert.equal(manifest.releaseProtection.manifestPins.at(-1).path,win32.join(manifest.install,'便携清单.json'));
  assert.equal(manifest.releaseProtection.manifestPins.at(-1).sha256,manifest.candidate.payloadManifestSha256);
  assert.equal(manifest.protection.host.roots,previous.protection.host.roots+3);
});

test('R4-15 can rederive audited closeout, input pins and the zero-VM preparation receipt',async()=>{
  const manifest=json('manifest.json'), preflight=json('local-preflight.json');
  const built=await prepareDeployment();
  assert.deepEqual(built.manifest,manifest);
  assert.equal(built.vmActions,0);
  assert.deepEqual(built.runnerEntry,preflight.runnerEntry);
  assert.deepEqual(preflight.closeout,manifest.archive);
  const {run14,deployment09}=manifest.archive;
  assert.deepEqual([run14.commit,run14.remaining,run14.networkRemaining,run14.starts,run14.closeStatus,run14.evidenceBindings],
    ['e9cca95488674714f963636bb31f3260735b9a20',false,false,1,'UNKNOWN',315]);
  assert.equal(deployment09.commit,'7c39a53b52871afbdb3faec0aba5d3a2724ac810');
  assert.equal(deployment09.receipt.sha256,sha(bytes('../paddle-20261122-09/guest-deployment/verified.json')));
  assert.equal(manifest.archive.frozenR17,sha(bytes('../../../tools/wb08/r4-round17/initial-readiness.ps1')));
  for(const mode of ['network','main'])assert.equal(preflight[mode].manifestSha256,built.manifestSha256);
  assert.deepEqual([preflight.vmActions,preflight.network.vmActions,preflight.main.vmActions,
    preflight.transportFactoryOrBrokerCalls,preflight.authorizationPresent,preflight.statePresent],[0,0,0,0,false,false]);
});

test('R4-15 pins and carries over the scrolled navigation, verified B01 and fast-snapshot sources',()=>{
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

test('every shipped script uses only the R4-15 runtime scope',()=>{
  const manifest=json('manifest.json');
  const scripts=Object.keys(manifest.files)
    .filter(name=>name.startsWith('src/')||name.startsWith('payload/runner/'))
    .map(name=>[name,bytes(name)]);
  assert.equal(assertCurrentRunnerScripts(scripts,manifest.run),134);
  for(const [name,code] of [
    ['src/runner.ps1',source(prior+'src/runner.ps1')],
    ['payload/runner/helpers/late.ps1',"$run='r4-round18-20261122-14'"],
    ['payload/runner/helpers/task.py','TASK = "WB08-R4-ROUND18-NETWORK-20261122-14"'],
    ['src/materials.py','FIXTURE_ORIGIN = "r4-round18-20261122-14"'],
  ]){
    assert.throws(()=>assertCurrentRunnerScripts([[name,Buffer.from(code)]],manifest.run),/R18_STALE_RUN_SCOPE/u);
  }
});

test('real PowerShell entry accepts R4-15 and rejects stale runner bytes against the locked configs',
  {skip:process.platform!=='win32'},t=>{
    const manifest=json('manifest.json');
    const directory=fileURLToPath(new URL('payload/runner/',root));
    assert.deepEqual(bytes('src/runner.ps1'),bytes('payload/runner/runner.ps1'));
    assert.match(source('payload/runner/runner.ps1'),/\$config\.run -cne 'r4-round18-20261122-15'/u);
    assert.equal(sha(bytes('payload/runner/runner-config.json')),manifest.configSha);
    assert.equal(json('payload/runner/run-config.json').run,manifest.run);
    assert.deepEqual(verifyRunnerEntry(directory,manifest),{
      runnerConfig:'PASS',wrongConfigSha:'CONFIG_SHA',wrongGuestRoot:'RUN_SCOPE',runConfig:'PASS',
    });
    const prefix=join(realpathSync(tmpdir()),'wb08-r4-15-entry-');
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

test('R4-15 PowerShell 5.1 parser accepts the payload and native dependencies compile',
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

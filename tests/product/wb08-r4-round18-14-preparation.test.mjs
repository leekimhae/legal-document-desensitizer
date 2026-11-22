import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync,mkdtempSync,readFileSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {prepareDeployment} from '../../artifacts/WB-08/r4-round18-20261122-14/build.mjs';
import {assertCurrentRunnerScripts,verifyRunnerEntry} from '../../artifacts/WB-08/r4-round18-20261122-14/entry-check.mjs';

const root=new URL('../../artifacts/WB-08/r4-round18-20261122-14/',import.meta.url);
const prior='../r4-round18-20261122-13/';
const bytes=name=>readFileSync(new URL(name,root));
const source=name=>bytes(name).toString('utf8');
const json=name=>JSON.parse(source(name));
const sha=data=>createHash('sha256').update(data).digest('hex');

test('R4-14 preserves the candidate, 113 checkpoints and prior outputs, and audits all local bindings',async()=>{
  const manifest=json('manifest.json');
  const previous=json(prior+'manifest.json');
  const config=json('payload/runner/runner-config.json');
  const preflight=json('local-preflight.json');
  assert.equal(source('manifest.sha256').trim(),sha(bytes('manifest.json')));
  assert.equal(preflight.manifestSha256,sha(bytes('manifest.json')));
  assert.deepEqual([manifest.run,manifest.task,manifest.networkTask],[
    'r4-round18-20261122-14','WB08-R4-ROUND18-20261122-14','WB08-R4-ROUND18-NETWORK-20261122-14',
  ]);
  assert.equal(manifest.outputRoot,'C:\\Users\\小李\\Desktop\\WB08-R4-Round18-20261122-14');
  assert.deepEqual(manifest.candidate,previous.candidate);
  assert.equal(manifest.candidate.pins.length,15);
  assert.deepEqual(manifest.businessSteps,previous.businessSteps);
  assert.equal(manifest.businessSteps.length,113);
  assert(manifest.businessSteps.some(step=>step.id==='b07-server-audit'&&step.witness));
  assert.deepEqual(manifest.budgets,previous.budgets);
  assert.deepEqual(manifest.releaseProtection,previous.releaseProtection);
  for(const name of ['guestRoot','networkRoot']){
    assert(config.protection.additionalRoots.includes(previous[name]));
    assert(!config.protectedAbsentRoots.includes(previous[name]));
  }
  assert(config.protectedAbsentRoots.includes(previous.outputRoot));
  assert(!config.protection.additionalRoots.includes(previous.outputRoot));
  for(const [branch,guestRoot,names] of [
    ['main',previous.guestRoot,['administrative-wait-readback.json','administrative-readback.json','task.xml','cleanup.json']],
    ['network',previous.networkRoot,['network-result.json','task.xml','cleanup.json']],
  ]){
    for(const name of names){
      const data=bytes(prior+'state/'+branch+'/'+name);
      const pin=config.protection.files.find(row=>row.path===guestRoot+'\\'+name);
      assert.deepEqual(pin,{path:guestRoot+'\\'+name,bytes:data.length,sha256:sha(data)});
    }
  }
  assert.deepEqual(manifest.protection.guest,{additionalRoots:122,protectionPaths:1066,flatEvidenceFiles:10,absentPaths:4});
  assert.equal(manifest.protection.host.roots,previous.protection.host.roots+1);
  const built=await prepareDeployment();
  assert.deepEqual(built.manifest,manifest);
  assert.equal(built.vmActions,0);
  assert.deepEqual(built.runnerEntry,preflight.runnerEntry);
  assert.deepEqual(preflight.closeout,manifest.archive);
  const run13=manifest.archive.run13;
  assert.equal(run13.commit,'daff94c67391491fa828edb1ccaa6247e0c01f6a');
  assert.deepEqual([run13.remaining,run13.networkRemaining,run13.starts,run13.closeStatus,run13.evidenceBindings],
    [false,false,0,'NOT_STARTED',195]);
  assert.equal(manifest.archive.verdict,'PASS');
  assert.equal(manifest.archive.frozenR17,sha(bytes('../../../tools/wb08/r4-round17/initial-readiness.ps1')));
  assert.deepEqual([preflight.vmActions,preflight.network.vmActions,preflight.main.vmActions,
    preflight.transportFactoryOrBrokerCalls],[0,0,0,0]);
  assert.equal(preflight.authorizationPresent,false);
  assert.equal(preflight.statePresent,false);
});

test('R4-14 pins and carries over the scrolled navigation, verified B01 and fast-snapshot sources',()=>{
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

test('every shipped script uses only the R4-14 runtime scope',()=>{
  const manifest=json('manifest.json');
  const scripts=Object.keys(manifest.files)
    .filter(name=>name.startsWith('src/')||name.startsWith('payload/runner/'))
    .map(name=>[name,bytes(name)]);
  assert.equal(assertCurrentRunnerScripts(scripts,manifest.run),134);
  for(const [name,code] of [
    ['src/runner.ps1',source(prior+'src/runner.ps1')],
    ['payload/runner/helpers/late.ps1',"$run='r4-round18-20261122-13'"],
    ['payload/runner/helpers/task.py','TASK = "WB08-R4-ROUND18-NETWORK-20261122-13"'],
    ['src/materials.py','FIXTURE_ORIGIN = "r4-round18-20261122-13"'],
  ]){
    assert.throws(()=>assertCurrentRunnerScripts([[name,Buffer.from(code)]],manifest.run),/R18_STALE_RUN_SCOPE/u);
  }
});

test('real PowerShell entry accepts R4-14 and rejects stale runner bytes against the locked configs',
  {skip:process.platform!=='win32'},t=>{
    const manifest=json('manifest.json');
    const directory=fileURLToPath(new URL('payload/runner/',root));
    assert.deepEqual(bytes('src/runner.ps1'),bytes('payload/runner/runner.ps1'));
    assert.match(source('payload/runner/runner.ps1'),/\$config\.run -cne 'r4-round18-20261122-14'/u);
    assert.equal(sha(bytes('payload/runner/runner-config.json')),manifest.configSha);
    assert.equal(json('payload/runner/run-config.json').run,manifest.run);
    assert.deepEqual(verifyRunnerEntry(directory,manifest),{
      runnerConfig:'PASS',wrongConfigSha:'CONFIG_SHA',wrongGuestRoot:'RUN_SCOPE',runConfig:'PASS',
    });
    const prefix=join(realpathSync(tmpdir()),'wb08-r4-14-entry-');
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

test('R4-14 PowerShell 5.1 parser accepts the payload and native dependencies compile',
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

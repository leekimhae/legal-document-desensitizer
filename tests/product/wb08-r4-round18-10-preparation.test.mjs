import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {auditCloseout} from '../../artifacts/WB-08/r4-round18-20261122-10/build.mjs';

const root=new URL('../../artifacts/WB-08/r4-round18-20261122-10/',import.meta.url);
const bytes=name=>readFileSync(new URL(name,root));
const source=name=>bytes(name).toString('utf8');
const json=name=>JSON.parse(source(name));
const sha=data=>createHash('sha256').update(data).digest('hex');

test('R4-10 locks Candidate 08, keeps 113 checkpoints and audits the protected R4-09 closeout locally',()=>{
  const manifest=json('manifest.json');
  const previous=json('../r4-round18-20261121-09/manifest.json');
  const config=json('payload/runner/runner-config.json');
  const preflight=json('local-preflight.json');
  assert.equal(source('manifest.sha256').trim(),sha(bytes('manifest.json')));
  assert.equal(preflight.manifestSha256,sha(bytes('manifest.json')));
  assert.deepEqual([manifest.run,manifest.task,manifest.networkTask],[
    'r4-round18-20261122-10','WB08-R4-ROUND18-20261122-10','WB08-R4-ROUND18-NETWORK-20261122-10',
  ]);
  assert.equal(manifest.outputRoot,'C:\\Users\\小李\\Desktop\\WB08-R4-Round18-20261122-10');
  assert.deepEqual(manifest.candidate,previous.candidate);
  assert.equal(manifest.candidate.pins.length,15);
  assert.deepEqual(manifest.businessSteps,previous.businessSteps);
  assert.equal(manifest.businessSteps.length,113);
  assert(manifest.businessSteps.some(stage=>stage.id==='b07-server-audit'&&stage.witness));
  assert.deepEqual(manifest.budgets,previous.budgets);
  assert.deepEqual(manifest.releaseProtection,previous.releaseProtection);
  for(const name of ['guestRoot','networkRoot','outputRoot']){
    assert(config.protection.additionalRoots.includes(previous[name]));
    assert(!config.protectedAbsentRoots.includes(previous[name]));
  }
  for(const name of ['task.xml','cleanup.json','result.json']){
    const pin=config.protection.files.find(row=>row.path===previous.guestRoot+'\\'+name);
    assert.equal(pin.sha256,sha(bytes('../r4-round18-20261121-09/state/main/'+name)));
  }
  assert.deepEqual(manifest.protection.guest,{additionalRoots:111,protectionPaths:1035,flatEvidenceFiles:10,absentPaths:3});
  assert.equal(manifest.protection.host.roots,previous.protection.host.roots+1);
  assert.deepEqual(auditCloseout(),manifest.archive);
  assert.deepEqual(preflight.closeout,manifest.archive);
  assert.equal(manifest.archive.run09.commit,'7163c4014e93cf909829980f55fd3a063ac6c1d4');
  assert.deepEqual([manifest.archive.run09.remaining,manifest.archive.run09.networkRemaining],[false,false]);
  assert.equal(manifest.archive.run09.evidenceBindings,215);
  assert.equal(manifest.archive.verdict,'PASS');
  assert.equal(manifest.archive.frozenR17,sha(bytes('../../../tools/wb08/r4-round17/initial-readiness.ps1')));
  assert.deepEqual([preflight.vmActions,preflight.network.vmActions,preflight.main.vmActions,
    preflight.transportFactoryOrBrokerCalls],[0,0,0,0]);
  assert.equal(preflight.authorizationPresent,false);
  assert.equal(preflight.statePresent,false);
  for(const name of ['authorization.json','state']) assert(!existsSync(new URL(name,root)));
});

test('each packaged picker waits after confirmation and both create scripts observe only the bound product',()=>{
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
  for(const stable of ['release-tree.cs','multi-import.ps1','native-path.ps1']){
    assert.deepEqual(bytes('payload/runner/'+stable),bytes('../r4-round18-20261121-09/payload/runner/'+stable));
  }
  const runner=source('payload/runner/runner.ps1');
  assert.match(runner,/Load-Source 'workspace-observe\.ps1'/u);
  assert.match(runner,/\$fault\.phase -cne 'dialog-close'/u);
  const dialog=source('payload/runner/create-dialog.ps1');
  assert.match(dialog,/\$Button\.Confirm\(\)[\s\S]*\$Progress\.phase='dialog-close'\s+Wait-R18PickerClosed \$Picker/u);
  const native=source('payload/runner/native-dialog.cs');
  assert.match(native,/IsOwnedDialogClosed[\s\S]*IsWindow\(dialogHandle\)[\s\S]*GwOwner/u);
  assert.match(native,/PostOwnedDialogCancel[\s\S]*PostMessageW\(dialogHandle, WmCommand, new IntPtr\(IdCancel\)/u);
  for(const name of ['pre-create','step10-create-negative']){
    const script=source('payload/runner/'+name+'.ps1');
    assert.match(script,/Invoke-R18PickerConfirm \$picker \$button \$createProgress\s+\$case = Wait-R18NewWorkspace/u,name);
    assert.doesNotMatch(script,/Get-StepProcess|Get-R18Main|Find-StepCase|Get-R18Tree/u,name);
  }
  for(const name of ['import-six','step10-import-negative','later-ui']){
    assert.match(source('payload/runner/'+name+'.ps1'),/Invoke-R18PickerConfirm \$picker \$confirm \$pickerStepProgress/u);
  }
});

test('R4-10 scripts parse and native dependencies compile on PowerShell 5.1',{skip:process.platform!=='win32'},()=>{
  const runner=fileURLToPath(new URL('payload/runner/',root)).replaceAll("'","''");
  const script=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
    foreach($file in (Get-ChildItem -LiteralPath '${runner}' -Filter '*.ps1' -File)){
      $tokens=$null;$errors=$null
      $null=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($file.FullName,[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors)
      if(@($errors).Count){throw ($file.Name+' '+$errors[0].Message)}
    }
    Add-Type -Path @('query-pin.cs','window-metadata.cs','release-tree.cs','native-dialog.cs' |
      ForEach-Object {Join-Path '${runner}' $_})
    'PASS'
  `;
  const result=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
    Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true});
  assert.match(result,/PASS/u);
});

import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {auditCloseout} from '../../artifacts/WB-08/r4-round18-20261121-09/build.mjs';

const root=new URL('../../artifacts/WB-08/r4-round18-20261121-09/',import.meta.url);
const bytes=name=>readFileSync(new URL(name,root));
const json=name=>JSON.parse(bytes(name).toString('utf8'));
const source=name=>bytes(name).toString('utf8');
const sha=data=>createHash('sha256').update(data).digest('hex');

test('R4-09 pins the candidate and R17, incorporates the R4-08 guest roots and audits both cleanups',()=>{
  const manifest=json('manifest.json');
  const previous=json('../r4-round18-20261121-08/manifest.json');
  const config=json('payload/runner/runner-config.json');
  const preflight=json('local-preflight.json');
  assert.equal(source('manifest.sha256').trim(),sha(bytes('manifest.json')));
  assert.equal(preflight.manifestSha256,sha(bytes('manifest.json')));
  assert.deepEqual([manifest.run,manifest.task,manifest.networkTask],[
    'r4-round18-20261121-09','WB08-R4-ROUND18-20261121-09','WB08-R4-ROUND18-NETWORK-20261121-09',
  ]);
  assert.equal(manifest.outputRoot,'C:\\Users\\小李\\Desktop\\WB08-R4-Round18-20261121-09');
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
  for(const name of ['task.xml','cleanup.json','administrative-readback.json']){
    const pin=config.protection.files.find(row=>row.path===previous.guestRoot+'\\'+name);
    assert.equal(pin.sha256,sha(bytes('../r4-round18-20261121-08/state/main/'+name)));
  }
  assert.deepEqual(manifest.protection.guest,{additionalRoots:108,protectionPaths:1029,flatEvidenceFiles:10,absentPaths:3});
  assert.equal(manifest.protection.host.roots,previous.protection.host.roots+1);
  assert.deepEqual(auditCloseout(),manifest.archive);
  assert.deepEqual(preflight.closeout,manifest.archive);
  assert.equal(manifest.archive.run08.commit,'fa0b2da2199ad8bfe208f4588d6fa7e166e20c91');
  assert.deepEqual([manifest.archive.run08.remaining,manifest.archive.run08.networkRemaining],[false,false]);
  assert.equal(manifest.archive.run08.evidenceBindings,226);
  assert.equal(manifest.archive.verdict,'PASS');
  assert.equal(manifest.archive.frozenR17,sha(bytes('../../../tools/wb08/r4-round17/initial-readiness.ps1')));
  assert.deepEqual([preflight.vmActions,preflight.network.vmActions,preflight.main.vmActions,
    preflight.transportFactoryOrBrokerCalls],[0,0,0,0]);
  assert.equal(preflight.authorizationPresent,false);
  assert.equal(preflight.statePresent,false);
});

test('the R4-09 closure binds the new stages and retains receipt verification, cancellation and reopen',()=>{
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
  assert.equal(sha(bytes('payload/runner/release-tree.cs')),sha(bytes('../r4-round18-20261121-08/payload/runner/release-tree.cs')));
  const runner=source('payload/runner/runner.ps1');
  for(const name of ['multi-import.ps1','picker-fault.ps1']) assert(runner.includes("Load-Source '"+name+"'"));
  assert.match(runner,/Get-R18PickerStepFault \$_ \$stage\.id \$pickerStepProgress/u);
  assert.match(runner,/Invoke-R18CreateCancellation \$pickerProgress\.binding/u);
  const positive=source('payload/runner/import-six.ps1');
  assert.match(positive,/Set-R18MultiImportSelection[\s\S]*Save-StepEvidence 'import-intent\.json'[\s\S]*Invoke-R18PickerConfirm/u);
  assert.doesNotMatch(positive,/SelectionItemPattern|SendKeys|Clipboard|FocusedElement/u);
  const negative=source('payload/runner/step10-import-negative.ps1');
  assert.match(negative,/Set-R18BoundImportText[\s\S]*Save-StepEvidence 'negative-import-intent\.json'[\s\S]*Invoke-R18PickerConfirm/u);
  assert.doesNotMatch(negative,/\$confirm\.Current\.Name/u);
  assert.match(source('payload/runner/later-ui.ps1'),/Set-R18NativePath \$picker \$scope\.caseRoot \$pickerStepProgress/u);
  assert.match(source('payload/runner/verify-six.ps1'),/step01-materials\.json/u);
  assert.match(source('payload/runner/verify-six.ps1'),/storedSha256/u);
  assert.match(source('payload/runner/native-dialog.cs'),/IdCancel[\s\S]*EnumWindows[\s\S]*PostMessageW\(control, BmClick/u);
});

test('the R4-09 package parses and its native helpers compile on PowerShell 5.1',
  {skip:process.platform!=='win32'},()=>{
  const runner=fileURLToPath(new URL('payload/runner/',root)).replaceAll("'","''");
  const ps=`
    $ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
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
    Buffer.from(ps,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true});
  assert.match(result,/PASS/u);
});

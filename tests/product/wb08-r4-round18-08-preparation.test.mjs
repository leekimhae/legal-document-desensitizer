import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {auditCloseout} from '../../artifacts/WB-08/r4-round18-20261121-08/build.mjs';

const dir=new URL('../../artifacts/WB-08/r4-round18-20261121-08/',import.meta.url);
const bytes=name=>readFileSync(new URL(name,dir));
const source=name=>bytes(name).toString('utf8');
const read=name=>JSON.parse(source(name));
const sha=data=>createHash('sha256').update(data).digest('hex');

test('R4-08 locks the previous closeout, the frozen tool and both local-only preflights',()=>{
  const proof=read('local-preflight.json');
  const manifest=read('manifest.json');
  const run07=read('../r4-round18-20261121-07/manifest.json');
  const config=read('payload/runner/runner-config.json');
  const digest=sha(bytes('manifest.json'));
  assert.equal(proof.manifestSha256,digest);
  assert.equal(source('manifest.sha256').trim(),digest);
  assert.deepEqual([manifest.run,manifest.task,manifest.networkTask],[
    'r4-round18-20261121-08','WB08-R4-ROUND18-20261121-08','WB08-R4-ROUND18-NETWORK-20261121-08']);
  assert.equal(manifest.outputRoot,'C:\\Users\\小李\\Desktop\\WB08-R4-Round18-20261121-08');
  assert.deepEqual(manifest.candidate,run07.candidate);
  assert.equal(manifest.candidate.pins.length,15);
  assert.equal(manifest.releaseProtection.algorithm,'WB08-RELEASE-TREE-METADATA-V1');
  assert.equal(manifest.releaseProtection.manifestPins.length,6);
  assert.deepEqual(manifest.budgets,run07.budgets);
  assert.deepEqual(manifest.businessSteps,run07.businessSteps);
  assert.equal(manifest.businessSteps.length,113);
  assert(manifest.businessSteps.some(step=>step.id==='b07-server-audit' && step.witness));
  for(const name of ['outputRoot','networkRoot','guestRoot']){
    assert(config.protection.additionalRoots.includes(run07[name]));
    assert(!config.protectedAbsentRoots.includes(run07[name]));
  }
  assert.deepEqual(manifest.protection.guest,{additionalRoots:105,protectionPaths:1023,flatEvidenceFiles:10,absentPaths:3});
  assert.equal(manifest.protection.host.roots,run07.protection.host.roots+1);
  assert.deepEqual(proof.closeout,manifest.archive);
  assert.deepEqual(auditCloseout(),manifest.archive);
  assert.equal(manifest.archive.frozenR17,sha(bytes('../../../tools/wb08/r4-round17/initial-readiness.ps1')));
  assert.equal(manifest.archive.verdict,'PASS');
  assert.equal(manifest.archive.run07.commit,'b9ee8c0e779ff9df086c09b8e30e0e260d2a3076');
  assert.deepEqual([manifest.archive.run07.remaining,manifest.archive.run07.networkRemaining],
    [false,false]);
  assert.equal(manifest.archive.run07.evidenceBindings,211);
  assert.deepEqual([proof.vmActions,proof.network.vmActions,proof.main.vmActions,proof.transportFactoryOrBrokerCalls],[0,0,0,0]);
  assert.equal(proof.authorizationPresent,false);
  assert.equal(proof.statePresent,false);
});

test('all create, import and reopen picker calls use the same scoped helper and digest closure',()=>{
  const manifest=read('manifest.json');
  const config=read('payload/runner/runner-config.json');
  for(const [name,pin] of Object.entries(manifest.files)){
    const data=bytes(name);
    assert.deepEqual(pin,{bytes:data.length,sha256:sha(data)},name);
  }
  for(const row of config.files){
    assert.deepEqual(manifest.files['payload/runner/'+row.name],{bytes:row.bytes,sha256:row.sha256});
  }
  assert.equal(manifest.configSha,sha(bytes('payload/runner/runner-config.json')));
  for(const name of ['pre-create.ps1','step10-create-negative.ps1','later-ui.ps1','step10-import-negative.ps1']){
    const script=source('payload/runner/'+name);
    assert.match(script,/Set-R18NativePath \$picker/u,name);
    assert.match(script,/Invoke-R18PickerConfirm \$picker \$(?:button|confirm)/u,name);
  }
  const multi=source('payload/runner/import-six.ps1');
  assert.match(multi,/Read-R18NativePathPattern \$picker/u);
  assert.match(multi,/Get-R18PickerButtonCaption \$confirm/u);
  assert.match(multi,/Invoke-R18PickerConfirm \$picker \$confirm/u);
  assert.match(multi,/SIX_NATIVE_SELECTION_READBACK_FAILED/u);
  const helper=source('payload/runner/native-dialog.cs');
  for(const binding of ['FindOwnedDialogs','GetDlgCtrlID','GetParent','EsReadOnly','EsPassword',
    'SendMessageTimeoutW','BmClick','IdCancel','R18_NATIVE_DIALOG_CHANGED']){
    assert(helper.includes(binding),binding);
  }
  assert.equal(sha(bytes('payload/runner/release-tree.cs')),sha(bytes('../r4-round18-20261121-07/payload/runner/release-tree.cs')));
});

test('the R4-08 PowerShell payload parses and the native helpers compile together in PS 5.1',
  {skip:process.platform!=='win32'},()=>{
  const runner=fileURLToPath(new URL('payload/runner/',dir)).replaceAll("'","''");
  const ps=`
    $ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
    foreach($file in (Get-ChildItem -LiteralPath '`+runner+`' -Filter '*.ps1' -File)){
      $tokens=$null;$errors=$null
      $null=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($file.FullName,[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors)
      if(@($errors).Count){throw ($file.Name+' '+$errors[0].Message)}
    }
    Add-Type -Path @('query-pin.cs','window-metadata.cs','release-tree.cs','native-dialog.cs' |
      ForEach-Object {Join-Path '`+runner+`' $_})
    'PASS'
  `;
  const result=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
    Buffer.from(ps,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true});
  assert.match(result,/PASS/u);
});

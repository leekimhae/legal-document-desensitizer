import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const scripts=path.resolve('tools/wb08/r4-step03/scripts'),q=v=>"'"+v.replaceAll("'","''")+"'";
function fixture(t,{mode='warmup',entry='load-review.ps1',waitSeconds=30}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-group-prep-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const run=path.join(root,'run');fs.mkdirSync(run);const fixtureSource=`
Add-Type -AssemblyName UIAutomationClient;Add-Type -AssemblyName UIAutomationTypes
$script:mode=${q(mode)};$script:Views=0;$script:ReadCalls=0;$script:Navigation=0;$script:Position=0
$script:Scope=[pscustomobject]@{workspaceId='00000000-0000-4000-8000-000000000001';product=[pscustomobject]@{mainPid=6100;identity='DESKTOP-NTBK127\\小李'}}
function Assert-R12ActiveCase {$script:Scope}
function Get-R12Scope {$script:Scope}
function Assert-R12ViewScope($v,$s){if($v.workspaceId-cne$s.workspaceId){throw 'SCOPE_DIFFERS'}}
function Assert-R12CurrentScanProof($p,$s,$h){if($script:mode-eq'proof-error'){throw 'ACTUAL_SCAN_PROOF_CHANGED'};if($p.workspaceId-cne$s.workspaceId-or$h-cne('a'*64)){throw 'PROOF_DIFFERS'}}
function Read-R12ActiveResource([string]$r){if($r-eq'resolve'){throw 'NO_ACTIVE_RESOLVE'};[pscustomobject]@{sha256=('a'*64)}}
function Save-R12GuardEvidence([string]$p,$data){$p}
function Get-R12View {
 $script:Views++;$enabled=($script:mode-ne'never-ready'-and($script:mode-ne'warmup'-or$script:Views-ge3));$busy=(!$enabled)
 [pscustomobject]@{workspaceId=$script:Scope.workspaceId;errors=@('initial snapshot SENSITIVE_REVIEW_INPUT_INVALID');rows=@([pscustomobject]@{type='Button';name='读取本案复核数据';enabled=$enabled;offscreen=$false},[pscustomobject]@{type='Button';name='生成初始跨文件分组';enabled=$enabled;offscreen=$false},[pscustomobject]@{type='Text';name='识别已有结果，尚无可读取的分组回执。'},$(if($busy){[pscustomobject]@{type='Text';name='正在处理复核操作'}}))}
}
function Get-R12ViewUntil([scriptblock]$p,[int]$Seconds=35){$v=Get-R12View;return $v}
function Invoke-R12Page {$script:Navigation++;[pscustomobject]@{status='INVOKED'}}
function Invoke-R12Button {$script:ReadCalls++;$intent=[ordered]@{utc='2026-11-16T12:32:55Z';actionId='step03-review-data-read';control='读取本案复核数据';workspaceId=$script:Scope.workspaceId};[IO.File]::WriteAllText((Join-Path $RunDir 'step03-review-data-read.intent.json'),($intent|ConvertTo-Json));[pscustomobject]@{status='INVOKED';submitted=$true;canInvoke=$true;actionId=$intent.actionId;control=$intent.control;workspaceId=$intent.workspaceId;intent=$intent}}
function Resolve-R4VisibleButton([string]$p,[scriptblock]$FindTarget,[int]$MaxAttempts=2){$script:Position++;$ready=$script:mode-ne'never-ready'-and$script:Views-ge3;[pscustomobject]@{canInvoke=$ready;diagnostic=@{reason=$(if($ready){'READY'}else{'TARGET_DISABLED_OR_UNAVAILABLE'});snapshot=@{main=@{processId=6100};target=@{processId=6100}}}}}
function Get-R12Area {}
`;
 fs.writeFileSync(path.join(run,'review-ui.ps1'),fixtureSource);for(const name of ['step03-assertions.ps1','round-bindings.ps1'])fs.writeFileSync(path.join(run,name),'# definitions already mocked');
 const helper=path.join(scripts,'group-preparation.ps1');if(fs.existsSync(helper))fs.copyFileSync(helper,path.join(run,'group-preparation.ps1'));
 fs.writeFileSync(path.join(run,'step03-current-scan-valid.json'),JSON.stringify({workspaceId:'00000000-0000-4000-8000-000000000001'}));
 if(entry==='prepare-groups-only.ps1'){
  const sha=b=>createHash('sha256').update(b).digest('hex'),workspaceId='00000000-0000-4000-8000-000000000001',intent={utc:'2026-11-16T12:32:55Z',actionId:'step03-review-data-read',control:'读取本案复核数据',workspaceId};
  const submission={status:'INVOKED',submitted:true,canInvoke:true,actionId:intent.actionId,control:intent.control,workspaceId,intent};
  const receipt={success:true,identity:'DESKTOP-NTBK127\\小李',elevated:false,session:1,expectedRemoteSha256:'b'.repeat(64),remoteSha256:'b'.repeat(64),output:[{status:'BLOCKED',phase:'group-preparation',workspaceId,target:'生成初始跨文件分组',submitted:false,readIntent:submission}]};
  if(mode==='intent-only'){submission.status='SUBMISSION_UNKNOWN';submission.submitted=null;}
  if(mode==='wrong-phase')receipt.output[0].phase='read-review-data';
  if(mode==='wrong-workspace')receipt.output[0].workspaceId='00000000-0000-4000-8000-000000000099';
  const intentBytes=Buffer.from(JSON.stringify(intent)),receiptBytes=Buffer.from(JSON.stringify(receipt)),intentPath=path.join(run,'step03-review-data-read.intent.json'),receiptPath=path.join(run,'bridge-original-load-review.json');fs.writeFileSync(intentPath,intentBytes);fs.writeFileSync(receiptPath,receiptBytes);
  const binding={kind:'R4_GROUP_PREPARATION_RECOVERY',workspaceId,readReceipt:{path:receiptPath,sha256:sha(receiptBytes)},readIntent:{path:intentPath,sha256:sha(intentBytes)}};
  if(mode==='bad-receipt-sha')binding.readReceipt.sha256='0'.repeat(64);
  fs.writeFileSync(path.join(run,'step03-group-recovery-binding.json'),JSON.stringify(binding));
  if(mode==='existing-prep')fs.writeFileSync(path.join(run,'step03-group-preparation.json'),'preserve-existing');
  if(mode==='existing-group-intent')fs.writeFileSync(path.join(run,'step03-initial-groups.intent.json'),'preserve-existing');
  if(mode==='existing-resolve'){const objects=path.join(root,'CaseRedactor/workspaces',workspaceId,'04_审计与恢复/state-v2/resolve/objects');fs.mkdirSync(objects,{recursive:true});fs.writeFileSync(path.join(objects,'orphan.json'),'{}');}
 }
 const args=entry==='prepare-groups-only.ps1'?' -MaxWaitSeconds '+waitSeconds:'';
 const script=`$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$RunDir=${q(run)};$env:LOCALAPPDATA=${q(root)};$result=$null;$failure=$null;try{$result=& ([scriptblock]::Create([IO.File]::ReadAllText(${q(path.join(scripts,entry))},[Text.Encoding]::UTF8)))${args}}catch{$failure=$_.Exception.Message};[ordered]@{result=$result;failure=$failure;readCalls=$script:ReadCalls;navigation=$script:Navigation;positionCalls=$script:Position;views=$script:Views;prepExists=[IO.File]::Exists((Join-Path $RunDir 'step03-group-preparation.json'));prepText=$(if([IO.File]::Exists((Join-Path $RunDir 'step03-group-preparation.json'))){[IO.File]::ReadAllText((Join-Path $RunDir 'step03-group-preparation.json'))});groupIntent=[IO.File]::Exists((Join-Path $RunDir 'step03-initial-groups.intent.json'))}|ConvertTo-Json -Depth 16`;
 const child=spawnSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:40000});assert.equal(child.status,0,child.stderr);return JSON.parse(child.stdout);
}
test('read Invoke followed by a temporarily disabled group waits for true readiness before positioning',t=>{
 const r=fixture(t);assert.equal(r.failure,null);assert.equal(r.result.status,'GROUP_PREPARATION_VIEW_ONLY');assert.equal(r.readCalls,1);assert.equal(r.navigation,1);assert.equal(r.prepExists,true);assert.equal(r.groupIntent,false);assert.ok(r.views>=3);assert.ok(r.positionCalls>=2);
});
test('recovery creates an honest preparation from the proven Invoke without re-reading, navigation or grouping',t=>{
 const r=fixture(t,{entry:'prepare-groups-only.ps1'});assert.equal(r.failure,null);assert.equal(r.result.status,'GROUP_PREPARATION_VIEW_ONLY');assert.equal(r.readCalls,0);assert.equal(r.navigation,0);assert.equal(r.groupIntent,false);assert.ok(r.positionCalls>=2);const prepared=JSON.parse(r.prepText);assert.equal(prepared.source,'prepare-groups-only.ps1');assert.equal(prepared.schemaVersion,2);assert.equal(prepared.readSubmission.status,'INVOKED');assert.match(prepared.recovery.readReceiptSha256,/^[a-f0-9]{64}$/u);
});
for(const mode of ['intent-only','wrong-phase','wrong-workspace','bad-receipt-sha','existing-resolve','existing-group-intent','proof-error'])test(`recovery rejects ${mode} before any new Invoke, navigation or preparation`,t=>{
 const r=fixture(t,{entry:'prepare-groups-only.ps1',mode});assert.ok(r.failure);assert.equal(r.readCalls,0);assert.equal(r.navigation,0);assert.equal(r.prepExists,false);if(mode==='proof-error')assert.match(r.failure,/ACTUAL_SCAN_PROOF_CHANGED/u);
});
test('existing preparation is preserved and an unready bounded observation remains BLOCKED',t=>{
 const existing=fixture(t,{entry:'prepare-groups-only.ps1',mode:'existing-prep'});assert.ok(existing.failure);assert.equal(existing.prepText,'preserve-existing');
 const r=fixture(t,{entry:'prepare-groups-only.ps1',mode:'never-ready',waitSeconds:0});assert.equal(r.failure,null);assert.equal(r.result.status,'BLOCKED');assert.equal(r.prepExists,false);assert.equal(r.readCalls,0);assert.equal(r.navigation,0);assert.equal(r.groupIntent,false);assert.equal(r.positionCalls,0);
});

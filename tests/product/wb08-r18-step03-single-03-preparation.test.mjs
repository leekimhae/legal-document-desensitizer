import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import {auditCloseout,makeBindings,prepareDeployment} from '../../artifacts/WB-08/r18-step03-single-20261120-03/build.mjs';
import {assertAuthorization,bytes,digest,enc,guestRoot,install,networkRoot,networkTask,outputRoot,quote,read,root,run,task}
  from '../../artifacts/WB-08/r18-step03-single-20261120-03/local-tools/common.mjs';
import {driverAction} from '../../artifacts/WB-08/r18-step03-single-20261120-03/local-tools/driver.mjs';
import {networkAction} from '../../artifacts/WB-08/r18-step03-single-20261120-03/local-tools/network.mjs';
import {inspectR18Sources,verifyR18Package} from '../../artifacts/WB-08/r18-step03-single-20261120-03/local-tools/prepare-step03.mjs';
import {snapshotTrees} from '../../artifacts/WB-08/p3-readiness-verify-20261120/local-tools/prepare.mjs';

const old=path.resolve(root,'..','r18-step03-single-20261120-02');
const manifest=read(path.join(root,'manifest.json'));
const local=read(path.join(root,'local-preflight.json'));
const lock=bytes(path.join(root,'manifest.sha256')).toString('utf8').trim();
const configPath=path.join(root,'payload/runner/runner-config.json');
const config=read(configPath);
const originalOutput='C:\\Users\\小李\\Desktop\\WB08-R18-Step03Single-20261120-01';
const approval=path.join(root,'authorization.json');
const runtime=()=>({approval:digest(bytes(approval)),state:snapshotTrees([path.join(root,'state')])});

test('03 local audit reproduces the lock and pins all completed 02 evidence and frozen R17',async()=>{
  const preparation='50246de586e1aee15f5a8aa5ccf9657fd7ba1f13';
  const scope='artifacts/WB-08/r18-step03-single-20261120-03/';
  const runtimePaths=['authorization.json','state',run].map(name=>scope+name);
  assert.equal(execFileSync('git',['ls-tree','-r','--name-only',preparation,'--',...runtimePaths],{encoding:'utf8'}),'');
  const original=runtime();
  const checked=await prepareDeployment();
  assert.deepEqual(checked.manifest,manifest);
  assert.deepEqual([checked.manifestSha256,checked.vmActions,checked.parser.files],
    [lock,0,54]);
  assert.deepEqual([local.manifestSha256,local.vmActions,local.parser.files],[lock,0,54]);
  assert.equal(digest(bytes(path.join(root,'manifest.json'))),lock);
  const closeout=auditCloseout();
  assert.deepEqual(closeout,{
    commit:'7e560f666f16cea55bf7829256ecbb25dc2f44ea',files:137,
    sha256:'38453d09a0db8f3c775ab30775679907a32b54ae1fa0c232e1bc1fcbcf5f0e2a',
    remaining:false,originalCloseStatus:'NOT_STARTED',
    xmlSha256:'b2a734f4543760dcf2616fb2008c83fbfa44d22234bc86be39c619419f0dc18d',
    frozenR17Sha256:'6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850',
  });
  assert.deepEqual(runtime(),original);
});

test('the approved 06 install and existing 01 output are bound in the 03 protection baseline',()=>{
  const prior=read(path.join(old,'payload/runner/runner-config.json'));
  const bound=read(path.join(old,'candidate-install-verification.json'));
  assert.deepEqual(manifest.candidate,read(path.join(old,'candidate.json')));
  assert.deepEqual([manifest.candidate.id,install,bound.portableManifest.sha256,bound.boundFiles.length],
    ['paddle-20261120-06','C:\\PaddleCandidate-06\\CaseRedactor-Paddle','300a43543ca6ac907ecf332d731abc0db1b09f5709ebbab335bb4e939d019429',15]);
  assert.deepEqual(config.installPins,bound.boundFiles.map(row=>({...row,path:path.win32.join(install,row.path)})));
  assert.deepEqual(config.protection.directories,prior.protection.directories);
  assert.deepEqual(config.protection.files,prior.protection.files);
  assert.deepEqual(config.protection.additionalRoots,[...prior.protection.additionalRoots,prior.guestRoot,networkRoot,originalOutput]);
  assert.deepEqual(config.protectedAbsentRoots,[prior.protectedAbsentRoots[0]]);
  assert.deepEqual(manifest.guestProtection,{additionalRoots:68,protectionPaths:932,flatEvidenceFiles:10,absentPaths:1});
  assert.deepEqual([manifest.hostProtection.roots,manifest.hostProtection.directories,manifest.hostProtection.files,manifest.hostProtection.flatEvidenceFiles],
    [45,693,9564,109]);
  assert.deepEqual([manifest.preCreateBudgetMs,manifest.maxStarts,manifest.fullR4Allowed,manifest.ocrAllowed],[30000,1,false,false]);
});

test('PowerShell admits the existing old output into recursive protection and still rejects the retained absent path',()=>{
  const runner=path.join(root,'payload/runner/runner.ps1');
  const core=path.join(root,'payload/runner/context-source.ps1');
  const script=String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$config=[IO.File]::ReadAllText(${quote(configPath)},[Text.Encoding]::UTF8)|ConvertFrom-Json
function Read-Function([string]$File,[string]$Name) {
    $tokens=$null;$errors=$null
    $source=[IO.File]::ReadAllText($File,[Text.Encoding]::UTF8)
    $ast=[Management.Automation.Language.Parser]::ParseInput($source,$File,[ref]$tokens,[ref]$errors)
    if ($errors.Count) { throw ($errors.Message -join ' | ') }
    $matches=@($ast.FindAll({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq $Name},$true))
    if ($matches.Count -ne 1) { throw 'FUNCTION_COUNT' }
    [scriptblock]::Create($matches[0].Extent.Text)
}
. (Read-Function ${quote(runner)} 'Get-R18Protection')
. (Read-Function ${quote(core)} 'Get-P3Protection')
$old=${quote(originalOutput)}
$absentExists=$false
function Test-Path([string]$LiteralPath) { ($LiteralPath -ceq $old) -or $absentExists }
function Assert-P3FlatEvidencePins($value) {}
function Initialize-P3DirectoryId {}
function Get-P3DirectoryPin($p) { $config.protection.directories | Where-Object path -CEQ $p }
function Normalize-P3DirectoryId($p) { $p }
function Assert-P3FilePins($pins) { $pins }
function Get-P3TreePins($Directory) { @{root=$Directory} }
$first=Get-R18Protection
$absentExists=$true
$fault=$null
try { $null=Get-R18Protection } catch { $fault=$_.Exception.Message }
@{oldProtected=[bool]($first.additionalRoots | Where-Object root -CEQ $old);trees=$first.additionalRoots.Count;fault=$fault}|ConvertTo-Json -Compress
`;
  const output=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',enc(script)],
    {encoding:'utf8',windowsHide:true,timeout:15000});
  assert.equal(output.status,0,output.stderr);
  assert.deepEqual(JSON.parse(output.stdout),{oldProtected:true,trees:68,fault:'R18_PRIOR_ABSENCE_CHANGED'});
});

test('03 checked bootstrap and chain bind the distinct run, task and output identities',()=>{
  const {main,net}=makeBindings();
  assert.deepEqual([run,task,networkTask],['r18-step03-single-20261120-03','WB08-R18-STEP03-SINGLE-20261120-03',
    'WB08-R18-STEP03-SINGLE-NETWORK-20261120-03']);
  assert.deepEqual([main.taskName,main.root,net.taskName,net.root],[task,guestRoot,networkTask,networkRoot]);
  assert.equal(outputRoot,'C:\\Users\\小李\\Desktop\\WB08-R18-Step03Single-20261120-03');
  const basic=verifyR18Package(path.join(root,'payload/basic'),manifest.basic.tableSha256);
  assert.equal(basic.table.manifestSha256,manifest.basic.manifestSha256);
  const chain=JSON.parse(inspectR18Sources().chain.get('special-config.json').bytes);
  assert.deepEqual([chain.run,chain.install,chain.outputRoot,chain.installPins],[run,install,outputRoot,manifest.candidate.pins]);
});

test('both 03 preflights do zero transport work and only the exact new authorization can pass the gate',async()=>{
  const noTransport=()=>assert.fail('guest transport accessed');
  const original=runtime();
  for(const action of [networkAction,driverAction]) {
    const proof=await action('preflight',{broker:noTransport,transportFactory:noTransport});
    assert.deepEqual([proof.run,proof.manifestSha256,proof.vmActions],[run,lock,0]);
  }
  assert.throws(()=>assertAuthorization(path.join(root,'unprovided-authorization.json'),lock),/ENOENT/u);
  assert.throws(()=>assertAuthorization(path.join(old,'authorization.json'),lock),/R18_EXPLICIT_APPROVAL_REQUIRED/u);
  assert.doesNotThrow(()=>assertAuthorization(approval,lock));
  assert.deepEqual(runtime(),original);
});

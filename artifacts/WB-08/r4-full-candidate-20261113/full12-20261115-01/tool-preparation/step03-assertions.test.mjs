import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {spawnSync} from 'node:child_process';import {resolve} from 'node:path';
const helper=resolve('.task-work/r4-full12-review/step03-assertions.ps1');readFileSync(helper);
function run(body){const script="$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);. ([scriptblock]::Create([IO.File]::ReadAllText('"+helper.replaceAll("'","''")+"')));"+String.raw`
$id='11111111-1111-4111-8111-111111111111';$scope=[pscustomobject]@{workspaceId=$id;materials=@(1..6|ForEach-Object{[pscustomobject]@{materialId=('d'+$_)}})};
$view=[pscustomobject]@{workspaceId=$id;errors=@();rows=@([pscustomobject]@{type='Button';name='读取类别与本案识别状态';enabled=$true;offscreen=$false},[pscustomobject]@{type='Button';name='运行本案识别';enabled=$true;offscreen=$false},[pscustomobject]@{type='Button';name='保存类别选择';enabled=$false;offscreen=$false})};
$choices=@(1..12|ForEach-Object{[pscustomobject]@{label=('c'+$_);state='On';enabled=$true}});
try{`+body+`;Write-Output '{"ok":true}';exit 0}catch{[ordered]@{ok=$false;error=$_.Exception.Message}|ConvertTo-Json -Compress;exit 7}`;
 const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true});
 assert.ok([0,7].includes(result.status),result.stderr);return JSON.parse(result.stdout.replace(/^\uFEFF/,''));}
test('actual runtime assertions accept unique visible 02 policy controls and all 12 saved choices',()=>assert.equal(run('$null=Assert-R12UniqueButton $view $scope "读取类别与本案识别状态" $true;Assert-R12PolicyState $view $scope $choices').ok,true));
test('missing policy button is a tool failure and cannot become policy-read success',()=>assert.match(run('$view.rows=@($view.rows|Where-Object name -cne "读取类别与本案识别状态");$null=Assert-R12UniqueButton $view $scope "读取类别与本案识别状态" $true').error,/CONTROL_COUNT/));
test('disabled or offscreen controls cannot be invoked',()=>{for(const change of ['$view.rows[0].enabled=$false','$view.rows[0].offscreen=$true'])assert.match(run(change+';$null=Assert-R12UniqueButton $view $scope "读取类别与本案识别状态" $true').error,/CONTROL_STATE/);});
test('another case, product error, unsaved choices, or duplicate buttons fail closed',()=>{
 for(const body of ['$view.workspaceId="other"','$view.errors=@("ACTUAL_CODE")','$choices[0].state="Off"','$view.rows+=@($view.rows[1])'])assert.equal(run(body+';Assert-R12PolicyState $view $scope $choices').ok,false);
});
test('scan proof must bind this run/case, six independent text sources and current active container',()=>{
 const setup='$proof=[pscustomobject]@{run="full12-20261115-01";status="CURRENT_SCAN_VALID";valid=$true;workspaceId=$id;scanContainerSha256=("a"*64);sourceBindings=@(1..6|ForEach-Object{[pscustomobject]@{documentId=("d"+$_);textSha256=("b"*64);textLength=5}})};';
 assert.equal(run(setup+';Assert-R12CurrentScanProof $proof $scope ("a"*64)').ok,true);
 for(const change of ['$proof.run="full11-20261115-01"','$proof.workspaceId="other"','$proof.sourceBindings[0].documentId="old"','$proof.scanContainerSha256=("c"*64)'])assert.equal(run(setup+change+';Assert-R12CurrentScanProof $proof $scope ("a"*64)').ok,false);
});

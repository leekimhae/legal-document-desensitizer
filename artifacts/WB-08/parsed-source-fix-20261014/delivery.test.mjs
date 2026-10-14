import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,copyFileSync,rmSync,existsSync} from 'node:fs';
import {resolve,dirname,relative,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'../../..'),bundle=resolve(here,'repair-bundle');
const json=p=>JSON.parse(readFileSync(p,'utf8')),sha=b=>createHash('sha256').update(b).digest('hex');
const contract=json(resolve(bundle,'repair-contract.json')),handoff=json(resolve(here,'repair-handoff.json'));
test('user handoff identifies this exact candidate and retains unexecuted target acceptance gates',()=>{
 for(const flag of ['actualTargetRun','functionalAcceptance','cleanEnvironmentVerified','offlineAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09Ready'])assert.equal(handoff[flag],false);
 const document=readFileSync(resolve(root,'docs/verification/WB-08-验收.md'),'utf8');
 assert.ok(document.includes(handoff.zip.path)&&document.includes(handoff.zip.sha256)&&document.includes(contract.productSourceCommit));
 assert.ok(document.includes('T普通入口复验未执行'));
 for(const path of ['README.md','docs/verification/WB-08-验收.md','docs/WorkBuddy交付收口任务书.md','docs/产品设计与分阶段任务书.md'])assert.ok(readFileSync(resolve(root,path),'utf8').includes('distributionAllowed=false'));
 const guide=readFileSync(resolve(bundle,'README.txt'),'utf8');assert.ok(guide.includes('T 验收电脑')&&guide.includes('保留旧验收案件')&&guide.includes('所有功能/分发/生产门禁为 false'));
 const attrs=spawnSync('git',['check-attr','text','--',resolve(bundle,'README.txt')],{cwd:root,encoding:'utf8'});assert.equal(attrs.status,0);assert.match(attrs.stdout,/: text: unset/);
});
test('real candidate binds committed source, exact payload and unchanged other runtime manifest rows',()=>{
 const build=json(resolve(here,'payload-build.json'));
 for(const pin of build.productSourceFiles){const source=readFileSync(resolve(root,pin.path));assert.equal(sha(source),pin.sha256);
  const committed=spawnSync('git',['show',contract.productSourceCommit+':'+pin.path],{cwd:root});assert.equal(committed.status,0);
  assert.equal(committed.stdout.toString().replaceAll('\r\n','\n'),source.toString().replaceAll('\r\n','\n'));}
 for(const row of contract.entries){const bytes=readFileSync(resolve(bundle,'payload',row.path));assert.equal(bytes.length,row.next.bytes);assert.equal(sha(bytes),row.next.sha256);}
 const old=json(resolve(root,'artifacts/WB-08/inherited-quiet-20261013/repair-bundle/payload/便携清单.json'));
 const raw=readFileSync(resolve(bundle,'payload/便携清单.json')),next=JSON.parse(raw);
 const paths=new Set(contract.entries.filter(e=>e.path.startsWith('out/main/')).map(e=>e.path));
 assert.deepEqual(next.entries.filter(e=>!paths.has(e.path)),old.entries.filter(e=>!paths.has(e.path)));
 assert.equal(next.declaredBytes,next.entries.reduce((n,e)=>n+e.bytes,0)+raw.length);
 assert.equal(next.declaredEntries,next.entries.length+1);
 for(const flag of ['functionalAcceptance','distributionAllowed','productionReady'])assert.equal(contract[flag],false);
 assert.equal(handoff.productSourceCommit,contract.productSourceCommit);
 assert.equal(sha(readFileSync(resolve(bundle,'repair-contract.json'))),handoff.contract.sha256);
 for(const row of handoff.assets){const body=readFileSync(resolve(bundle,row.path));assert.equal(body.length,row.bytes);assert.equal(sha(body),row.sha256);}
 const zip=readFileSync(resolve(here,handoff.zip.path));assert.equal(zip.length,handoff.zip.bytes);assert.equal(sha(zip),handoff.zip.sha256);assert.equal(handoff.zip.members,9);
});
test('real three-identical-file identity still distinguishes original candidate and both partial updates',t=>{
 const owned=mkdtempSync(resolve(here,'owned-contract-state-')),target=resolve(owned,'target');mkdirSync(target);
 const within=relative(here,owned);assert.ok(within&&!within.startsWith('..')&&!isAbsolute(within));
 t.after(()=>{assert.equal(dirname(owned),here);rmSync(owned,{recursive:true});assert.equal(existsSync(owned),false);t.diagnostic('ownedRealContractStateFixtureRemoved=true; noTargetInstallAccountCimNativeModelGUI=true');});
 for(const row of contract.entries){const source=row.path==='便携清单.json'?resolve(root,'artifacts/WB-08/inherited-quiet-20261013/repair-bundle/payload',row.path):resolve(here,'baseline',row.path);
  const dest=resolve(target,row.path);mkdirSync(dirname(dest),{recursive:true});copyFileSync(source,dest);}
 const script=String.raw`$ErrorActionPreference='Stop'
. ([scriptblock]::Create((Get-Content -LiteralPath $env:WB08_REAL_APPLIER -Raw -Encoding UTF8))) -DefinitionsOnly
$contract=Get-Content -LiteralPath $env:WB08_REAL_CONTRACT -Raw -Encoding UTF8|ConvertFrom-Json
Assert-RepairContract $contract $false
if((Get-RepairState $env:WB08_REAL_TARGET $contract.entries)-cne'original'){throw 'EXPECTED_ORIGINAL'}
$window='out/main/chunks/window-Bsmbn-rA.js';$manifest='便携清单.json'
[IO.File]::Copy((Join-Path $env:WB08_REAL_PAYLOAD $window),(Join-Path $env:WB08_REAL_TARGET $window),$true)
try{Get-RepairState $env:WB08_REAL_TARGET $contract.entries;throw 'EXPECTED_MIXED'}catch{if($_.Exception.Message-cne'STATE_MIXED'){throw}}
[IO.File]::Copy((Join-Path $env:WB08_REAL_PAYLOAD $manifest),(Join-Path $env:WB08_REAL_TARGET $manifest),$true)
if((Get-RepairState $env:WB08_REAL_TARGET $contract.entries)-cne'candidate'){throw 'EXPECTED_CANDIDATE'}
[IO.File]::Copy((Join-Path $env:WB08_REAL_BASELINE $window),(Join-Path $env:WB08_REAL_TARGET $window),$true)
try{Get-RepairState $env:WB08_REAL_TARGET $contract.entries;throw 'EXPECTED_MIXED'}catch{if($_.Exception.Message-cne'STATE_MIXED'){throw}}
Write-Output 'realContractPinsAndFourStatesPassed=true'
`;
 const ps=resolve(owned,'check.ps1');writeFileSync(ps,script);
 const command=String.raw`& ([scriptblock]::Create((Get-Content -LiteralPath $env:WB08_REAL_CHECK -Raw -Encoding UTF8)))`;
 const run=spawnSync('powershell.exe',['-NoLogo','-NoProfile','-Command',command],{encoding:'utf8',env:{...process.env,
  WB08_REAL_APPLIER:resolve(bundle,'apply-repair.ps1'),WB08_REAL_CONTRACT:resolve(bundle,'repair-contract.json'),
  WB08_REAL_TARGET:target,WB08_REAL_PAYLOAD:resolve(bundle,'payload'),WB08_REAL_BASELINE:resolve(here,'baseline'),WB08_REAL_CHECK:ps}});
 assert.equal(run.status,0,run.stdout+run.stderr);assert.match(run.stdout,/realContractPinsAndFourStatesPassed=true/);
});

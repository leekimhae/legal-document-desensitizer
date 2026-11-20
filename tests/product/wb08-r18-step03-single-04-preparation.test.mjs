import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {indexedZip} from '../../tools/paddle/zip-payload.mjs';
import {archiveRelative, validateSelfCheck, verifyCandidate}
  from '../../artifacts/WB-08/r18-step03-single-20261120-04/build-candidate.mjs';
import {auditCloseout, makeBindings, prepareDeployment} from '../../artifacts/WB-08/r18-step03-single-20261120-04/build.mjs';
import {assertAuthorization, bytes, digest, enc, guestRoot, install, networkRoot, networkTask, outputRoot, quote,
  read, root, run, task} from '../../artifacts/WB-08/r18-step03-single-20261120-04/local-tools/common.mjs';
import {driverAction, verifyLiveChain} from '../../artifacts/WB-08/r18-step03-single-20261120-04/local-tools/driver.mjs';
import {networkAction} from '../../artifacts/WB-08/r18-step03-single-20261120-04/local-tools/network.mjs';
import {prepareR18Step03, readR18Auditors, verifyR18Package}
  from '../../artifacts/WB-08/r18-step03-single-20261120-04/local-tools/prepare-step03.mjs';

const file = name => path.join(root,name);
const manifest = read(file('manifest.json'));
const candidate = read(file('candidate.json'));
const config = read(file('payload/runner/runner-config.json'));
const lock = bytes(file('manifest.sha256')).toString('utf8').trim();
const preflight = read(file('local-preflight.json'));
const prior = path.resolve(root,'../r18-step03-single-20261120-03');
const oldCandidate = read(path.join(prior,'candidate.json'));
const noDispatchState = () => ['authorization.json','state/network','state/main',run].every(name=>!fs.existsSync(file(name)));

function temporary(t) {
  const parent=fs.realpathSync(os.tmpdir());
  const root=fs.mkdtempSync(path.join(parent,'wb08-r18-04-test-'));
  t.after(()=>{
    const actual=fs.realpathSync(root);
    assert(path.dirname(actual)===parent && path.basename(actual).startsWith('wb08-r18-04-test-'));
    fs.rmSync(actual,{recursive:true});
  });
  return root;
}

function portableManifest(archive) {
  const zip=indexedZip(archive);
  try { return JSON.parse(zip.read('CaseRedactor-Paddle/便携清单.json').data); }
  finally { zip.close(); }
}

test('candidate 07 ZIP closes every member and self-check uses the standalone packaged runtimes',()=>{
  assert.deepEqual(verifyCandidate(archiveRelative),candidate);
  assert.deepEqual([candidate.productCommit,candidate.id,candidate.install,candidate.entries,
    candidate.verifiedMembers,candidate.pins.length,candidate.vmActions],
  ['8d601c022416f5e8bcd476afe53ed47c819bbbbe','paddle-20261120-07',install,20741,20740,15,0]);
  assert.deepEqual(manifest.candidate,candidate);
  const selfCheck=validateSelfCheck(read(file('candidate-self-check.json')),candidate);
  assert.deepEqual(selfCheck.portableManifest,manifest.portableManifest);
  assert.equal(selfCheck.previousArchiveSha256,oldCandidate.sha256);
  const reused=name=>portableManifest(name).entries.filter(row=>
    Object.keys(candidate.runtimeFiles).some(prefix=>row.path.startsWith(prefix)));
  assert.deepEqual(reused(archiveRelative),reused(oldCandidate.archive));
  for(const name of ['build-candidate.mjs','candidate.json','candidate-self-check.json']) {
    assert.equal(manifest.files.find(row=>row.name===name).sha256,digest(bytes(file(name))));
  }
});

test('04 audit binds the complete 03 archive, two unregistered tasks, and frozen R17',()=>{
  const closeout=auditCloseout();
  assert.deepEqual(closeout,manifest.closeout);
  assert.deepEqual(preflight.closeout,closeout);
  assert.deepEqual([closeout.commit,closeout.files,closeout.remaining,closeout.originalCloseStatus],
    ['15e0079123c12d4731bca72c077631af991d181d',155,false,'CLOSED']);
  assert.equal(closeout.frozenR17Sha256,'6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850');
  assert.equal(closeout.xmlSha256,digest(bytes(path.join(prior,'state/main/received/task.xml'))));
  assert.equal(closeout.networkXmlSha256,digest(bytes(path.join(prior,'state/network/task.xml'))));
});

test('04 protection inherits old roots, pins both portable manifests and watches the 03 output state',()=>{
  const old=read(path.join(prior,'payload/runner/runner-config.json'));
  const oldInstall=read(path.resolve(prior,'../r18-step03-single-20261120-02/candidate-install-verification.json'));
  assert.deepEqual(config.protection.directories,old.protection.directories);
  assert.deepEqual(config.protection.additionalRoots,[...old.protection.additionalRoots,old.guestRoot,networkRoot]);
  assert.deepEqual(config.protectedAbsentRoots,old.protectedAbsentRoots);
  assert.deepEqual(config.protectedOptionalRoots,[old.outputRoot]);
  assert.deepEqual(config.installPins,candidate.pins.map(row=>({...row,path:path.win32.join(install,row.path)})));
  assert.deepEqual(config.protection.files,[...old.protection.files,...old.installPins,
    ...[[old.install,oldInstall.portableManifest],[install,manifest.portableManifest]]
      .map(([directory,record])=>({...record,path:path.win32.join(directory,record.path)}))]);
  assert.deepEqual(manifest.guestProtection,{additionalRoots:70,protectionPaths:952,flatEvidenceFiles:10,absentPaths:1,optionalRoots:1});
  assert.deepEqual([manifest.hostProtection.roots,manifest.hostProtection.directories,manifest.hostProtection.files,
    manifest.hostProtection.flatEvidenceFiles],[46,708,9719,109]);
});

test('PowerShell records absence and recursive presence for the 03 output and propagates a read failure',t=>{
  const scratch=temporary(t);
  const missing=path.join(scratch,'absent');
  const present=path.join(scratch,'present');
  const denied=path.join(scratch,'denied');
  fs.mkdirSync(present);
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',enc(
    "$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);\n"+
    '$tokens=$null;$errors=$null;$source=[IO.File]::ReadAllText('+quote(file('payload/runner/runner.ps1'))+',[Text.Encoding]::UTF8);\n'+
    '$ast=[Management.Automation.Language.Parser]::ParseInput($source,[ref]$tokens,[ref]$errors);if($errors.Count){throw "PARSE"};\n'+
    "$guard=$ast.Find({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq 'Get-R18Protection'},$true);\n"+
    '. ([scriptblock]::Create($guard.Extent.Text));\n'+
    "function Get-P3Protection($ignored) { [ordered]@{additionalRoots=@('BOUND')} }\n"+
    "function Get-P3TreePins($path) { if(!(Microsoft.PowerShell.Management\\Get-Item -LiteralPath $path -Force).PSIsContainer){throw 'R18_TEST_TREE'};@{root=$path;directories=@($path);files=@()} }\n"+
    'function Get-Item($LiteralPath,[switch]$Force) {if($LiteralPath -ceq '+quote(denied)+'){throw [UnauthorizedAccessException]::new()};Microsoft.PowerShell.Management\\Get-Item -LiteralPath $LiteralPath -Force -ErrorAction Stop}\n'+
    '$config=@{protectedAbsentRoots=@();protectedOptionalRoots=@('+quote(missing)+','+quote(present)+')};\n'+
    '$receipt=Get-R18Protection;$config.protectedOptionalRoots=@('+quote(denied)+');\n'+
    "try {$null=Get-R18Protection;$blocked=$false} catch [UnauthorizedAccessException] {$blocked=$true};\n"+
    '@{receipt=$receipt;blocked=$blocked}|ConvertTo-Json -Depth 12 -Compress')],
  {encoding:'utf8',windowsHide:true,timeout:12000});
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout),{receipt:{additionalRoots:['BOUND'],optionalRoots:[
    {path:missing,present:false,tree:null},{path:present,present:true,tree:{root:present,directories:[present],files:[]}},
  ]},blocked:true});
});

test('04 binds the fresh identities and the exact updated readiness script with unchanged limits',()=>{
  const {main,net}=makeBindings();
  assert.deepEqual([run,task,networkTask,install,outputRoot],['r18-step03-single-20261120-04','WB08-R18-STEP03-SINGLE-20261120-04',
    'WB08-R18-STEP03-SINGLE-NETWORK-20261120-04','C:\\PaddleCandidate-07\\CaseRedactor-Paddle',
    'C:\\Users\\小李\\Desktop\\WB08-R18-Step03Single-20261120-04']);
  assert.deepEqual([main.taskName,main.root,net.taskName,net.root],[task,guestRoot,networkTask,networkRoot]);
  assert.deepEqual(manifest.taskArguments,{main:digest(main.argument),network:digest(net.argument)});
  assert.deepEqual([manifest.preCreateBudgetMs,manifest.maxStarts,manifest.fullR4Allowed,manifest.ocrAllowed],[30000,1,false,false]);
  assert.deepEqual([config.preCreateBudgetMs,config.maxStarts,config.fullR4Allowed,config.ocrAllowed],[30000,1,false,false]);
  const basic=verifyR18Package(file('payload/basic'),manifest.basic.tableSha256);
  assert.equal(basic.table.manifestSha256,manifest.basic.manifestSha256);
  const name='readiness-poll.ps1';
  const canonical='tools/wb08/r4-round18/'+name;
  assert.equal(manifest.sources.find(row=>row.file===canonical).sha256,digest(bytes(canonical)));
  const poll=bytes(file('payload/basic/transfer/'+name));
  assert.deepEqual(poll,bytes(canonical));
  assert.match(poll.toString('utf8'),/ElementNotAvailableException[\s\S]*-2147220991/u);
  assert.notDeepEqual(poll,bytes(path.join(prior,'payload/basic/transfer/'+name)));
});

test('04 audit and both drivers reproduce the lock with zero transport and no authorization',async()=>{
  assert(noDispatchState());
  const installEvidence=['state/install/request.json','state/install/bridge-readback.json'].map(name=>digest(bytes(file(name))));
  const audited=await prepareDeployment();
  assert.deepEqual(audited.manifest,manifest);
  assert.equal(lock,digest(bytes(file('manifest.json'))));
  assert.deepEqual([audited.manifestSha256,audited.vmActions,audited.parser.files],[lock,0,54]);
  assert.deepEqual([preflight.manifestSha256,preflight.vmActions,preflight.parser.files],[lock,0,54]);
  const forbidden=()=>assert.fail('transport accessed from local preflight');
  for(const [action,expectedTask] of [[networkAction,networkTask],[driverAction,task]]) {
    const receipt=await action('preflight',{broker:forbidden,transportFactory:forbidden});
    assert.deepEqual([receipt.run,receipt.task,receipt.manifestSha256,receipt.vmActions],[run,expectedTask,lock,0]);
  }
  assert.throws(()=>assertAuthorization(file('authorization.json'),lock),/ENOENT/u);
  assert.throws(()=>assertAuthorization(path.join(prior,'authorization.json'),lock),/R18_EXPLICIT_APPROVAL_REQUIRED/u);
  assert(noDispatchState());
  assert.deepEqual(['state/install/request.json','state/install/bridge-readback.json'].map(name=>digest(bytes(file(name)))),installEvidence);
});

test('04 builds the checked chain on its pinned live product and validates replayed scan, resolve and snapshot',async t=>{
  const scratch=temporary(t);
  const fixtures=path.resolve('artifacts/WB-08/step03-chain-20261116/check-01');
  const rebind=name=>bytes(path.join(fixtures,name)).toString('utf8')
    .replaceAll('step03-chain-20261116-01',run)
    .replaceAll('WB08-Step03Chain-20261116-01','WB08-R18-Step03Single-20261120-04')
    .replaceAll('PaddleCandidate-05','PaddleCandidate-07');
  const factsRoot=path.join(scratch,'facts');
  fs.mkdirSync(factsRoot);
  for(const name of ['product-bound.json','product-launch.intent.json','step01-materials.json','parse-proof.json']){
    fs.writeFileSync(path.join(factsRoot,name),rebind(name.replace('.intent','-intent')));
  }
  const proof=bytes(path.join(factsRoot,'step01-materials.json'));
  const settled=JSON.parse(rebind('chain-settled-originals.json'));
  Object.assign(settled.binding,{bytes:proof.length,sha256:digest(proof),base64:proof.toString('base64')});
  const settledBytes=Buffer.from(JSON.stringify(settled));
  const chainRoot=path.join(scratch,'chain');
  const chain=await prepareR18Step03(chainRoot,{phase:'chain',factsRoot});
  assert.equal(chain.vmActions,0);
  verifyLiveChain(chainRoot,chain,manifest.chainTemplate);
  const audit=await readR18Auditors(chainRoot,chain.tableSha256);
  const inputs=name=>({settledBytes,captureBytes:Buffer.from(rebind(name))});
  const scan=audit.scan(inputs('chain-current-capture.json'));
  const resolve=audit.resolve(inputs('chain-after-groups-capture.json'));
  const snapshot=audit.snapshot(inputs('chain-final-capture.json'));
  assert.equal(scan.run,run);
  assert.equal(scan.valid,true);
  assert.equal(resolve.status,'CURRENT_RESOLVE_VALID');
  assert.equal(snapshot.step3Pass,true);
  assert.equal(snapshot.completion.valid,true);
  assert.throws(()=>audit.resolve(inputs('chain-current-capture.json')),/R18_CURRENT_RESOLVE_AUDIT_FAILED/u);
});

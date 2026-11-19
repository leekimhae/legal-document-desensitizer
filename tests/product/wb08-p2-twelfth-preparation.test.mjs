import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {auditInputs} from '../../artifacts/WB-08/p2-twelfth-20261119/build.mjs';
import * as prepare from '../../artifacts/WB-08/p2-twelfth-20261119/local-tools/prepare.mjs';
import * as network from '../../artifacts/WB-08/p2-twelfth-20261119/local-tools/network.mjs';

const root = path.resolve('artifacts/WB-08/p2-twelfth-20261119');
const local = path.join(root, 'local-tools');
const eleventh = path.resolve('artifacts/WB-08/p2-eleventh-20261119');
const eleventhRun = path.join(eleventh, 'p2-readiness-diag-20261119-11');
const eleventhTools = path.join(eleventhRun, 'tools');
const tenthTools = path.resolve('artifacts/WB-08/p2-tenth-20261119/p2-readiness-diag-20261119-10/tools');
const recorderTools = path.resolve('tools/wb08/p2-recorder');
const run = 'p2-readiness-diag-20261119-12';
const taskName = 'WB08-P2-READINESS-DIAG-20261119-12';
const guestBase = String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks`;
const guestRoot = path.win32.join(guestBase, run);
const outputRoot = String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261119-12`;
const networkRoot = path.win32.join(guestBase, 'p2-twelfth-network-precheck-20261119-12');
const networkTask = 'WB08-P2-TWELFTH-NETWORK-20261119-12';
const manifestSha256 = 'f48f348047619757d7edcc05c129d4f9736c26d945749e41ccbd3a84cfbe3db3';
const eleventhManifestSha256 = 'b393ae68fdff4af04ac2d5de5d394343df5d5032f954c20bd1d1c6a1923b99e0';
const eleventhArchiveSha256 = '8dad5b579a1fe142c5b838bc7795083d914e4b40c2bf3dc4ee8f6cc45278b03e';
const p1Sha256 = '6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850';
const recorderSha256 = '13aa309991b4214f90a3a45acd000244b77e2bb00e81890471ddf6f961604b3a';
const runnerSha256 = 'b9ef4069bfa0bbba628be4973fb0d108edfac4250faf25c5c2503af2447baa9e';
const providerSha256 = 'ab7c764286a11e2cc43e77d66c0af50c974a50d25d727e47a66404cd52d9cffb';
const queryPinSha256 = 'ce49c4bd0ff4562dea04bb1e9c368a252430b8260ba8135e172d44d9ef2a5ca0';
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const node = args => spawnSync(process.execPath, args, {encoding:'utf8',timeout:15000,windowsHide:true});

test('input audit pins a fresh manifest without writing deployment or network artifacts', () => {
  const before = fs.readdirSync(root);
  for (const name of [run,'network-prerequisite','deployment-binding.json','authorization.json']) {
    assert.ok(!before.includes(name), name);
  }
  const result = node([path.join(root, 'build.mjs'), 'audit-inputs']);
  assert.equal(result.status, 0, result.stderr || String(result.error));
  assert.deepEqual(JSON.parse(result.stdout), {run,sources:13,protectedRoots:40,protectionPaths:893,flatEvidenceFiles:10,
    p1Sha256,recorderSha256,runnerSha256,providerSha256,queryPinSha256,manifestSha256,eleventhManifestSha256,
    eleventhArchiveSha256,vmActions:0});
  assert.notEqual(manifestSha256, eleventhManifestSha256);
  assert.deepEqual(fs.readdirSync(root), before);
});

test('fresh identities preserve protection scope, ordered roots and flat evidence pins', () => {
  const prior = read(path.join(eleventhTools, 'config.json'));
  const {config} = auditInputs();
  assert.deepEqual([prepare.run,prepare.guestRoot,prepare.outputRoot], [run,guestRoot,outputRoot]);
  assert.deepEqual([config.run,config.guestRoot,config.outputRoot,config.account,config.session,config.budget],
    [run,guestRoot,outputRoot,prior.account,prior.session,{maxStarts:1,maxSamples:1}]);
  assert.deepEqual([network.run,network.guestRoot,network.task], [run,networkRoot,networkTask]);
  assert.deepEqual(prepare.protectedRoots, [...prior.protection.additionalRoots,prior.guestRoot,prior.outputRoot,networkRoot]);
  assert.deepEqual(config.protection, {...prior.protection,additionalRoots:prepare.protectedRoots});
  assert.deepEqual(config.installPins, prior.installPins);
  assert.deepEqual(prepare.flatEvidencePaths, prior.protection.flatEvidenceFiles.map(pin => pin.path));

  const diagnose = fs.readFileSync(path.join(local,'diagnose.ps1'),'utf8');
  const roots = diagnose.match(/function Get-P2TwelfthAdditionalRoots \{[\s\S]*?(?=\nfunction )/u)[0];
  assert.deepEqual(Array.from(roots.matchAll(/'(C:\\[^']+)'/gu), match => match[1]), prepare.protectedRoots);
  const scope = diagnose.match(/function Assert-P2Config\([\s\S]*?(?=\nfunction )/u)[0];
  for (const identity of [run,guestRoot,outputRoot]) assert.ok(scope.includes("'" + identity + "'"), identity);
  assert.match(diagnose, /additionalRoots=40;flatEvidenceFiles=10/u);
});

test('manifest binds reviewed patch bytes and the unchanged archived inputs, and rejects reuse', () => {
  const {config,sources,manifestSha256: auditedSha} = auditInputs();
  const {manifestBytes} = prepare.diagnosticInputs({config,sources});
  const manifest = JSON.parse(manifestBytes);
  const previousManifest = read(path.join(eleventhTools,'manifest.json'));
  assert.equal(manifest.run,run);
  assert.equal(prepare.digest(manifestBytes),auditedSha);
  assert.equal(auditedSha,manifestSha256);
  assert.equal(manifest.files.length,14);
  const patched = {'recorder.ps1':recorderSha256,'runner.ps1':runnerSha256,'provider.ps1':providerSha256,'query-pin.cs':queryPinSha256};
  for (const [name,sha256] of Object.entries(patched)) {
    assert.equal(sources.find(row => row.name === name).source, path.join(recorderTools,name));
    assert.equal(manifest.files.find(row => row.name === name).sha256, sha256);
  }
  for (const name of ['readiness.ps1','entry.ps1','native-entry.ps1','process-snapshot.cs','window-metadata.cs']) {
    assert.equal(sources.find(row => row.name === name).source, path.join(eleventhTools,name));
    assert.deepEqual(manifest.files.find(row => row.name === name), previousManifest.files.find(row => row.name === name));
  }
  assert.equal(manifest.files.find(row => row.name === 'readiness.ps1').sha256, p1Sha256);
  assert.throws(() => prepare.verifyClosure(eleventhTools), /P2_MANIFEST/u);
  assert.throws(() => prepare.diagnosticInputs({config:read(path.join(eleventhTools,'config.json')),sources}), /P2_SCOPE/u);
  assert.throws(() => prepare.diagnosticInputs({config:{...config,guestRoot:prepare.protectedRoots.at(-3)},sources}), /P2_SCOPE/u);
  for (const name of Object.keys(patched)) {
    const oldTools = ['recorder.ps1','runner.ps1'].includes(name) ? tenthTools : eleventhTools;
    const stale = sources.map(row => row.name === name ? {...row,source:path.join(oldTools,name)} : row);
    assert.throws(() => prepare.diagnosticInputs({config,sources:stale}), {message:'P2_INPUT_PIN ' + name});
  }
});

test('input audit detects changes to eleventh closeout originals in a temporary copy', t => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(),'wb08-p2-twelfth-audit-'));
  t.after(() => fs.rmSync(scratch,{recursive:true,force:true}));
  const archiveCopy = path.join(scratch,path.basename(eleventh));
  const packageCopy = path.join(scratch,path.basename(root));
  fs.cpSync(eleventh,archiveCopy,{recursive:true});
  fs.cpSync(root,packageCopy,{recursive:true});
  const received = path.join(path.basename(eleventhRun),'received');
  for (const [name,error] of [
    ['manual-close-confirmation.json',/P2_ELEVENTH_CLOSEOUT_PIN .*manual-close-confirmation\.json/u],
    [path.join(received,'task.xml'),/P2_ELEVENTH_CLOSEOUT_PIN .*task\.xml/u],
    [path.join(received,'completed-task-cleanup.json'),/P2_ELEVENTH_CLOSEOUT_PIN .*completed-task-cleanup\.json/u],
    [path.join(received,'result.json'),/P2_ELEVENTH_ARCHIVE_PIN/u],
  ]) {
    const file = path.join(archiveCopy,name);
    const original = fs.readFileSync(file);
    try {
      fs.appendFileSync(file,'\n');
      const result = node([path.join(packageCopy,'build.mjs'),'audit-inputs']);
      assert.equal(result.status,1,result.stderr || String(result.error));
      assert.match(result.stderr,error);
      assert.ok(!fs.existsSync(path.join(packageCopy,run)));
    } finally {
      fs.writeFileSync(file,original);
    }
  }
});

test('Node and Windows PowerShell 5.1 parse the package and generated commands locally', () => {
  for (const folder of [root,local]) for (const file of fs.readdirSync(folder).filter(name => name.endsWith('.mjs'))) {
    const result = node(['--check',path.join(folder,file)]);
    assert.equal(result.status,0,result.stderr || String(result.error));
  }
  const {config,sources} = auditInputs();
  const diagnoseSha256 = prepare.digest(fs.readFileSync(path.join(local,'diagnose.ps1')));
  const task = prepare.taskCommand(config,manifestSha256,diagnoseSha256);
  assert.equal(task.taskName,taskName);
  assert.ok(task.bootstrap.includes(guestRoot));
  assert.ok(task.bootstrap.includes(manifestSha256));
  const probe = network.createNetworkPrecheck().probeSource('a'.repeat(64));
  for (const identity of [run,networkRoot,guestRoot,outputRoot]) assert.ok(probe.includes(identity),identity);
  const scripts = sources.filter(row => row.name.endsWith('.ps1')).map(({name,source}) => ({name,text:fs.readFileSync(source,'utf8')}));
  scripts.push({name:'bootstrap',text:task.bootstrap},{name:'dispatch',text:task.script},{name:'cleanup',text:prepare.cleanupCommand(config,task)},
    {name:'network-probe',text:probe},{name:'network-cleanup',text:prepare.rootTaskCleanupScript(networkTask,'a'.repeat(64),networkRoot)},
    {name:'network-context',text:fs.readFileSync('tools/wb08/p2-readiness/diagnose.ps1','utf8')});
  const parse = `$ErrorActionPreference='Stop';[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);if($PSVersionTable.PSVersion.ToString() -notlike '5.1.*'){throw 'Windows PowerShell 5.1 required'};foreach($row in ([Console]::In.ReadToEnd()|ConvertFrom-Json)){$tokens=$null;$errors=$null;$null=[Management.Automation.Language.Parser]::ParseInput($row.text,[ref]$tokens,[ref]$errors);if($errors.Count){throw ($row.name+': '+($errors -join '; '))}}`;
  const result = spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(parse,'utf16le').toString('base64')],
    {input:JSON.stringify(scripts),encoding:'utf8',timeout:15000,windowsHide:true});
  assert.equal(result.status,0,result.stderr || String(result.error));
});

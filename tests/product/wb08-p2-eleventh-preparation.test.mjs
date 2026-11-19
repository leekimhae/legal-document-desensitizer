import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {mirrorArchivedBuild} from './fixtures/wb08-p2-archived-build.mjs';

const root = path.resolve('artifacts/WB-08/p2-eleventh-20261119');
const tenth = path.resolve('artifacts/WB-08/p2-tenth-20261119');
const snapshot = path.resolve('artifacts/WB-08/p2-snapshot-measurement-20261119-03');
const oldTools = path.resolve('artifacts/WB-08/p2-tenth-20261119/p2-readiness-diag-20261119-10/tools');
const local = path.join(root, 'local-tools');
const run = 'p2-readiness-diag-20261119-11';
const guestBase = String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks`;
const guestRoot = path.win32.join(guestBase, run);
const outputRoot = String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261119-11`;
const networkRoot = path.win32.join(guestBase, 'p2-eleventh-network-precheck-20261119-11');
const p1Sha256 = '6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850';
const recorderSha256 = '13aa309991b4214f90a3a45acd000244b77e2bb00e81890471ddf6f961604b3a';
const runnerSha256 = 'b9ef4069bfa0bbba628be4973fb0d108edfac4250faf25c5c2503af2447baa9e';
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const node = args => spawnSync(process.execPath, args, {encoding:'utf8',timeout:15000,windowsHide:true});
const fixture = t => mirrorArchivedBuild(t, root, run, [tenth,snapshot], ['recorder.ps1','runner.ps1']);

test('input audit derives a fresh binding without creating a deployment', t => {
  const {mirror,script} = fixture(t);
  const before = fs.readdirSync(mirror);
  const result = node([script, 'audit-inputs']);
  assert.equal(result.status, 0, result.stderr);
  const {manifestSha256, tenthManifestSha256, ...audit} = JSON.parse(result.stdout);
  assert.deepEqual(audit, {run,sources:13,protectedRoots:37,protectionPaths:890,flatEvidenceFiles:10,
    p1Sha256,recorderSha256,runnerSha256,vmActions:0});
  assert.match(manifestSha256, /^[a-f0-9]{64}$/u);
  assert.notEqual(manifestSha256, tenthManifestSha256);
  assert.deepEqual(fs.readdirSync(mirror), before);
});

test('fresh identities and ordered guest protection roots agree across scripts', async () => {
  const prepare = await import('../../artifacts/WB-08/p2-eleventh-20261119/local-tools/prepare.mjs');
  const network = await import('../../artifacts/WB-08/p2-eleventh-20261119/local-tools/network.mjs');
  const prior = read(path.join(oldTools, 'config.json'));
  assert.deepEqual([prepare.run,prepare.guestRoot,prepare.outputRoot], [run,guestRoot,outputRoot]);
  assert.deepEqual([network.run,network.guestRoot,network.task], [run,networkRoot,'WB08-P2-ELEVENTH-NETWORK-20261119-11']);
  assert.deepEqual(prepare.protectedRoots, [...prior.protection.additionalRoots,prior.guestRoot,prior.outputRoot,
    path.win32.join(guestBase,'p2-snapshot-measurement-20261119-02'),
    path.win32.join(guestBase,'p2-snapshot-measurement-20261119-03'),networkRoot]);
  assert.deepEqual(prepare.flatEvidencePaths, prior.protection.flatEvidenceFiles.map(pin => pin.path));
  const diagnose = fs.readFileSync(path.join(local,'diagnose.ps1'),'utf8');
  const roots = diagnose.match(/function Get-P2EleventhAdditionalRoots \{[\s\S]*?(?=\nfunction )/u)[0];
  assert.deepEqual(Array.from(roots.matchAll(/'(C:\\[^']+)'/gu), match => match[1]),prepare.protectedRoots);
});

test('manifest rejects reused roots, manifests and old recorder inputs; scripts parse without executing', async t => {
  const prepare = await import('../../artifacts/WB-08/p2-eleventh-20261119/local-tools/prepare.mjs');
  const network = await import('../../artifacts/WB-08/p2-eleventh-20261119/local-tools/network.mjs');
  const {config,sources,manifestSha256} = (await fixture(t).load()).auditInputs();
  assert.throws(() => prepare.verifyClosure(oldTools), /P2_MANIFEST/u);
  assert.throws(() => prepare.writeDiagnostic({root:oldTools,config,sources}), /P2_ROOT_COLLISION/u);
  const closure = prepare.diagnosticInputs({config,sources});
  assert.equal(prepare.digest(closure.manifestBytes),manifestSha256);
  const manifest = JSON.parse(closure.manifestBytes);
  for (const [name,sha256] of Object.entries({'readiness.ps1':p1Sha256,'recorder.ps1':recorderSha256,'runner.ps1':runnerSha256})) {
    assert.equal(manifest.files.find(row => row.name === name).sha256,sha256);
  }
  const oldRecorder = sources.map(row => row.name === 'recorder.ps1' ? {...row,source:path.join(oldTools,row.name)} : row);
  assert.throws(() => prepare.diagnosticInputs({config,sources:oldRecorder}), /P2_INPUT_PIN recorder.ps1/u);
  for (const folder of [root,local]) for (const file of fs.readdirSync(folder).filter(name => name.endsWith('.mjs'))) {
    const result = node(['--check',path.join(folder,file)]);
    assert.equal(result.status,0,result.stderr);
  }
  const scripts = sources.filter(row => row.name.endsWith('.ps1')).map(({name,source}) => ({name,text:fs.readFileSync(source,'utf8')}));
  const task = prepare.taskCommand(config,manifestSha256,manifest.files.find(row => row.name === 'diagnose.ps1').sha256);
  assert.equal(task.taskName,'WB08-P2-READINESS-DIAG-20261119-11');
  scripts.push({name:'bootstrap',text:task.bootstrap},{name:'dispatch',text:task.script},{name:'cleanup',text:prepare.cleanupCommand(config,task)},
    {name:'network-probe',text:network.createNetworkPrecheck().probeSource('a'.repeat(64))},
    {name:'network-context',text:fs.readFileSync('tools/wb08/p2-readiness/diagnose.ps1','utf8')});
  const parse = `$ErrorActionPreference='Stop';[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);if($PSVersionTable.PSVersion.ToString() -notlike '5.1.*'){throw 'Windows PowerShell 5.1 required'};foreach($row in ([Console]::In.ReadToEnd()|ConvertFrom-Json)){$tokens=$null;$errors=$null;$null=[Management.Automation.Language.Parser]::ParseInput($row.text,[ref]$tokens,[ref]$errors);if($errors.Count){throw ($row.name+': '+($errors -join '; '))}}`;
  const result = spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(parse,'utf16le').toString('base64')],
    {input:JSON.stringify(scripts),encoding:'utf8',timeout:15000,windowsHide:true});
  assert.equal(result.status,0,result.stderr || String(result.error));
});

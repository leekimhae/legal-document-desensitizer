import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync, spawnSync} from 'node:child_process';
import {mirrorArchivedBuild} from './fixtures/wb08-p2-archived-build.mjs';
import * as prepare from '../../artifacts/WB-08/p2-seventeenth-20261120/local-tools/prepare.mjs';
import * as network from '../../artifacts/WB-08/p2-seventeenth-20261120/local-tools/network.mjs';

const artifactRoot = path.resolve('artifacts/WB-08');
const root = path.join(artifactRoot, 'p2-seventeenth-20261120');
const previous = path.join(artifactRoot, 'p2-sixteenth-20261120');
const previousRun = 'p2-readiness-diag-20261120-16';
const previousTools = path.join(previous, previousRun, 'tools');
const run = 'p2-readiness-diag-20261120-17';
const task = 'WB08-P2-READINESS-DIAG-20261120-17';
const guestBase = String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks`;
const guestRoot = path.win32.join(guestBase, run);
const outputRoot = String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261120-17`;
const networkRoot = path.win32.join(guestBase, 'p2-seventeenth-network-precheck-20261120-17');
const networkTask = 'WB08-P2-SEVENTEENTH-NETWORK-20261120-17';
const recorderCommit = '08962c32a8dc457abe09ecb20329088dc4eee368';
const manifestSha256 = 'e24dc553c3915294fd9916bfe8f830c4e56443248a139dfd115b4c5998f6bcea';
const p1Sha256 = '6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850';
const sourcePins = {
  'recorder.ps1':'f619ec9c1b5443cf9b2aa2d6ad95ee937e6d3f1f45023eedf10b1771e5573d8e',
  'runner.ps1':'40e7fe69ffc85a98edf3aa9bee47b4e44e653f692a7df29a59ac0b386fdbb9dc',
  'provider.ps1':'8a73e055694344bb890bd5680404103454c92a2c4200df4665a12f83320a1bbe',
  'query-pin.cs':'040b9a2b25cb45360db46aac83a2b124b7018e6f308ea11fe65c6e0a4ee34830',
  'native-entry.ps1':'9f60f7e7933618f779a78417b2e3d86902a13ed2b9ccd8881f132320c6d319bb',
};
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const node = args => spawnSync(process.execPath, args, {encoding:'utf8', timeout:15000, windowsHide:true});

function fixture(t) {
  const copy = mirrorArchivedBuild(t, root, run, [previous], []);
  for (const name of Object.keys(sourcePins)) {
    const bytes = execFileSync('git', ['cat-file', 'blob', `${recorderCommit}:tools/wb08/p2-recorder/${name}`],
      {windowsHide:true});
    fs.writeFileSync(path.join(copy.recorderTools, name), bytes);
  }
  return copy;
}

test('the prepared audit binds the local closure without staging or dispatching it', t => {
  const actual = prepare.snapshotTrees([root]);
  const {mirror, script} = fixture(t);
  const before = prepare.snapshotTrees([mirror]);
  const files = before.files.map(row => path.relative(mirror, row.path).split(path.sep).join('/')).sort();
  assert.deepEqual(files, ['build.mjs', 'local-tools/diagnose.ps1', 'local-tools/driver.mjs',
    'local-tools/network.mjs', 'local-tools/prepare.mjs', 'local-tools/transport.mjs']);
  assert.deepEqual(actual.files.map(row => path.relative(root, row.path).split(path.sep).join('/')).sort(), files);
  const result = node([script, 'audit-inputs']);
  assert.equal(result.status, 0, result.stderr || String(result.error));
  assert.deepEqual(JSON.parse(result.stdout), {
    run, sources:13, protectedRoots:58, protectionPaths:911, flatEvidenceFiles:10, p1Sha256,
    recorderSha256:sourcePins['recorder.ps1'], runnerSha256:sourcePins['runner.ps1'],
    providerSha256:sourcePins['provider.ps1'], queryPinSha256:sourcePins['query-pin.cs'],
    nativeEntrySha256:sourcePins['native-entry.ps1'], recorderCommit, manifestSha256,
    sixteenthManifestSha256:'84d1d5d3c681d1c9d9713e670361d4fac374b0b79883b03f501cb780d78d7bb7',
    sixteenthArchiveFiles:102,
    sixteenthArchiveSha256:'032787fe2772b9ce4a84c1aaf39f93466a0325f13814290729b453bf21d3150c',
    vmActions:0,
  });
  const denied = node([script, 'build']);
  assert.notEqual(denied.status, 0);
  assert.match(denied.stderr, /ENOENT[^\n]*authorization\.json/u);
  assert.deepEqual(prepare.snapshotTrees([mirror]), before);
  assert.deepEqual(prepare.snapshotTrees([root]), actual);
});

test('the new scope appends three roots and retains the offline session and one-shot budget', async t => {
  const {auditInputs} = await fixture(t).load();
  const {config, sources} = auditInputs();
  const prior = read(path.join(previousTools, 'config.json'));
  const roots = [...prior.protection.additionalRoots, prior.guestRoot, prior.outputRoot, networkRoot];
  assert.equal(prior.protection.additionalRoots.length, 55);
  assert.equal(new Set(roots).size, 58);
  assert.deepEqual(prepare.protectedRoots, roots);
  assert.deepEqual(config, {...prior, run, guestRoot, outputRoot,
    protection:{...prior.protection, additionalRoots:roots}});
  assert.deepEqual(config.budget, {maxStarts:1, maxSamples:1});
  assert.equal(config.protection.flatEvidenceFiles.length, 10);
  assert.deepEqual(config.recorder, {pollMs:20, maxGapMs:100, maxCallMs:100, maxCaptureMs:1500,
    maxFrames:50, maxPins:32, maxRecords:200});
  assert.deepEqual([network.run, network.guestRoot, network.task], [run, networkRoot, networkTask]);
  for (const drift of [{run:previousRun}, {guestRoot:prior.guestRoot},
    {outputRoot:prior.outputRoot}, {recorder:{...config.recorder,maxGapMs:101}}]) {
    assert.throws(() => prepare.diagnosticInputs({config:{...config,...drift}, sources}), /P2_SCOPE/u);
  }
});

test('the fourteen-member manifest binds the window refresh commit and frozen P1', async t => {
  const copy = fixture(t);
  const {auditInputs} = await copy.load();
  const {config, sources, manifestSha256:auditedSha} = auditInputs();
  const {manifestBytes} = prepare.diagnosticInputs({config, sources});
  const manifest = JSON.parse(manifestBytes);
  const previousManifest = read(path.join(previousTools, 'manifest.json'));
  assert.equal(prepare.recorderCommit, recorderCommit);
  assert.equal(manifest.run, run);
  assert.equal(auditedSha, manifestSha256);
  assert.equal(prepare.digest(manifestBytes), manifestSha256);
  assert.equal(manifest.files.length, 14);
  const byName = new Map(manifest.files.map(row => [row.name,row]));
  const previousByName = new Map(previousManifest.files.map(row => [row.name,row]));
  for (const [name, sha256] of Object.entries(sourcePins)) {
    const file = path.join(copy.recorderTools, name);
    const original = fs.readFileSync(file);
    assert.equal(sources.find(row => row.name === name).source, file);
    assert.equal(prepare.digest(original), sha256);
    assert.equal(byName.get(name).sha256, sha256);
    if (name === 'recorder.ps1' || name === 'query-pin.cs') {
      assert.notEqual(byName.get(name).sha256, previousByName.get(name).sha256);
    } else {
      assert.deepEqual(byName.get(name), previousByName.get(name));
    }
    fs.appendFileSync(file, '\n');
    assert.throws(auditInputs, {message:'P2_INPUT_PIN ' + name});
    fs.writeFileSync(file, original);
  }
  for (const name of ['readiness.ps1', 'entry.ps1', 'process-snapshot.cs', 'window-metadata.cs']) {
    const inherited = sources.find(row => row.name === name).source;
    assert.equal(inherited, path.join(copy.artifactRoot, path.basename(previous), previousRun, 'tools', name));
    assert.deepEqual(byName.get(name), previousByName.get(name));
    if (name !== 'readiness.ps1') {
      const frozen = execFileSync('git', ['cat-file', 'blob', `${recorderCommit}:tools/wb08/p2-recorder/${name}`],
        {windowsHide:true});
      assert.deepEqual(fs.readFileSync(inherited), frozen);
    }
  }
  assert.equal(byName.get('readiness.ps1').sha256, p1Sha256);
});

test('the audit rejects closeout edits, other archival edits and additional files', async t => {
  const copy = fixture(t);
  const {auditInputs} = await copy.load();
  const archive = path.join(copy.artifactRoot, path.basename(previous));
  const pinned = ['manual-close-confirmation.json', ...['task.xml','completed-task-cleanup.json','result.json',
    'close-proof.json'].map(name => `${previousRun}/received/${name}`), `${previousRun}/tools/manifest.json`];
  for (const name of [...pinned, 'authorization.json']) {
    const file = path.join(archive, name);
    const original = fs.readFileSync(file);
    fs.appendFileSync(file, '\n');
    assert.throws(auditInputs, pinned.includes(name) ? /P2_SIXTEENTH_CLOSEOUT_PIN/u : /P2_SIXTEENTH_ARCHIVE_PIN/u);
    fs.writeFileSync(file, original);
  }
  fs.writeFileSync(path.join(archive, 'extra.json'), '{}');
  assert.throws(auditInputs, /P2_SIXTEENTH_ARCHIVE_COUNT/u);
});

test('the P1 sample hook and PID projection retain the sixteenth diagnostic logic', () => {
  const sampleSource = (dir, ordinal) => {
    const source = fs.readFileSync(path.join(dir, 'local-tools', 'diagnose.ps1'), 'utf8');
    const start = source.indexOf('function New-P2' + ordinal + 'PidDiagnostics(');
    const end = source.indexOf('function Assert-P2Manifest(');
    assert.ok(start >= 0 && end > start);
    return source.slice(start, end);
  };
  const frozenLogic = sampleSource(previous, 'Sixteenth').replaceAll('Sixteenth', 'Seventeenth').replaceAll(previousRun, run);
  assert.deepEqual(sampleSource(root, 'Seventeenth'), frozenLogic);
});

test('Windows PowerShell parses the prepared tools and the guest validates the same 58 roots', async t => {
  const {auditInputs} = await fixture(t).load();
  const {config, sources} = auditInputs();
  for (const file of ['build.mjs', ...fs.readdirSync(path.join(root, 'local-tools'))
    .filter(name => name.endsWith('.mjs')).map(name => path.join('local-tools', name))]) {
    const result = node(['--check', path.join(root, file)]);
    assert.equal(result.status, 0, result.stderr || String(result.error));
  }
  const diagnose = sources.find(row => row.name === 'diagnose.ps1').source;
  const command = prepare.taskCommand(config, manifestSha256, prepare.digest(fs.readFileSync(diagnose)));
  assert.equal(command.taskName, task);
  assert.ok(command.bootstrap.includes(guestRoot) && command.bootstrap.includes(manifestSha256));
  const probe = network.createNetworkPrecheck().probeSource('a'.repeat(64));
  for (const value of [run, networkRoot, guestRoot, outputRoot]) assert.ok(probe.includes(value), value);
  const scripts = sources.filter(row => row.name.endsWith('.ps1')).map(({name,source}) =>
    ({name, text:fs.readFileSync(source, 'utf8')}));
  scripts.push({name:'bootstrap',text:command.bootstrap}, {name:'dispatch',text:command.script},
    {name:'cleanup',text:prepare.cleanupCommand(config, command)}, {name:'network-probe',text:probe},
    {name:'network-cleanup',text:prepare.rootTaskCleanupScript(networkTask, 'a'.repeat(64), networkRoot)});
  const parse = String.raw`
$ErrorActionPreference='Stop'
[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true)
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
if($PSVersionTable.PSVersion.ToString() -notlike '5.1.*'){throw 'Windows PowerShell 5.1 required'}
foreach($row in ([Console]::In.ReadToEnd()|ConvertFrom-Json)){
 $tokens=$null;$errors=$null
 $ast=[Management.Automation.Language.Parser]::ParseInput($row.text,[ref]$tokens,[ref]$errors)
 if($errors.Count){throw ($row.name+': '+($errors -join '; '))}
 if($row.name-ceq'diagnose.ps1'){
  $roots=$ast.Find({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]-and$n.Name-ceq'Get-P2SeventeenthAdditionalRoots'},$true)
  . ([scriptblock]::Create($roots.Extent.Text))
 }
}
@{roots=@(Get-P2SeventeenthAdditionalRoots)}|ConvertTo-Json
`;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand',
    Buffer.from(parse, 'utf16le').toString('base64')], {
    input:JSON.stringify(scripts), encoding:'utf8', timeout:15000, windowsHide:true,
  });
  assert.equal(result.status, 0, result.stderr || String(result.error));
  assert.deepEqual(JSON.parse(result.stdout.replace(/^\uFEFF/u, '')).roots, config.protection.additionalRoots);
});

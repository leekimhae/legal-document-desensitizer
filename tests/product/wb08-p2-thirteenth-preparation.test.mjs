import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync, spawnSync} from 'node:child_process';
import {mirrorArchivedBuild} from './fixtures/wb08-p2-archived-build.mjs';
import * as prepare from '../../artifacts/WB-08/p2-thirteenth-20261119/local-tools/prepare.mjs';
import * as network from '../../artifacts/WB-08/p2-thirteenth-20261119/local-tools/network.mjs';

const artifactRoot = path.resolve('artifacts/WB-08');
const root = path.join(artifactRoot, 'p2-thirteenth-20261119');
const local = path.join(root, 'local-tools');
const twelfth = path.join(artifactRoot, 'p2-twelfth-20261119');
const twelfthRun = 'p2-readiness-diag-20261119-12';
const twelfthTools = path.join(twelfth, twelfthRun, 'tools');
const exits = ['01', '02', '03'].map(id => 'p2-exit-measurement-20261119-' + id);
const exitPaths = ['received/result.json', 'received/measurement.claim.json', 'received/cleanup.json',
  'received/task.xml', 'tools/manifest.json'];
const run = 'p2-readiness-diag-20261119-13';
const task = 'WB08-P2-READINESS-DIAG-20261119-13';
const guestBase = 'C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks';
const guestRoot = path.win32.join(guestBase, run);
const outputRoot = 'C:\\Users\\小李\\Desktop\\WB08只读诊断-P2-20261119-13';
const networkRoot = path.win32.join(guestBase, 'p2-thirteenth-network-precheck-20261119-13');
const networkTask = 'WB08-P2-THIRTEENTH-NETWORK-20261119-13';
const recorderCommit = '4b2848b05a83c6e992fabaae12911f0b9d4ef3bb';
const manifestSha256 = '555586a4eada171d30b23a177b1f51a7c5326d6a807af7f46659fd4e126ef7ba';
const p1Sha256 = '6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850';
const patched = {
  'recorder.ps1': 'd56304b5a3d2f58da61ed158ded2b45a92f50c8bbe62945eddf2749328cdf924',
  'runner.ps1': 'b9ef4069bfa0bbba628be4973fb0d108edfac4250faf25c5c2503af2447baa9e',
  'provider.ps1': 'c195f08736de2bed65e1aff017e3c749caf7a0ed78ed9293c4349b82d1ad2430',
  'query-pin.cs': 'f4bbfa076e673c4b8ad2ebb83daef19b9ac722c760da36107ae0f7659adacd10',
};
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const node = args => spawnSync(process.execPath, args, {encoding:'utf8', timeout:15000, windowsHide:true});
const reviewedBlob = name => execFileSync('git', ['cat-file', 'blob',
  recorderCommit + ':tools/wb08/p2-recorder/' + name], {windowsHide:true});

function fixture(t) {
  const copy = mirrorArchivedBuild(t, root, run, [twelfth, ...exits.map(name => path.join(artifactRoot, name))], []);
  for (const name of Object.keys(patched)) {
    fs.writeFileSync(path.join(copy.recorderTools, name), reviewedBlob(name));
  }
  return copy;
}

test('local audit binds the thirteenth manifest and archives without creating a deployment', () => {
  const directory = prepare.snapshotTrees([root]);
  assert.deepEqual(directory.files.map(row => path.relative(root, row.path).split(path.sep).join('/')).sort(),
    ['build.mjs', 'local-tools/diagnose.ps1', 'local-tools/driver.mjs', 'local-tools/network.mjs',
      'local-tools/prepare.mjs', 'local-tools/transport.mjs']);
  assert.deepEqual(directory.directories.map(row => path.relative(root, row.path)).sort(), ['', 'local-tools']);
  const result = node([path.join(root, 'build.mjs'), 'audit-inputs']);
  assert.equal(result.status, 0, result.stderr || String(result.error));
  assert.deepEqual(JSON.parse(result.stdout), {
    run, sources:13, protectedRoots:46, protectionPaths:899, flatEvidenceFiles:10,
    p1Sha256, recorderSha256:patched['recorder.ps1'], runnerSha256:patched['runner.ps1'],
    providerSha256:patched['provider.ps1'], queryPinSha256:patched['query-pin.cs'],
    recorderCommit, manifestSha256,
    twelfthManifestSha256:'f48f348047619757d7edcc05c129d4f9736c26d945749e41ccbd3a84cfbe3db3',
    twelfthArchiveFiles:105,
    twelfthArchiveSha256:'de34adf4e921dfc56a2ac86af1afe026870518b24cbf3016630df1ab8863c40e',
    exitManifestSha256:{
      '01':'e94720ad8b2e058a30c721ff34598c8e1dee395c532820c63eaf57ef3781ef94',
      '02':'3ca530a7a4b757f451b4d6789c25c84de95a98d8340be81adc14a4238df93905',
      '03':'3de93df88cd4c71b415b45b62c7b4d095b36ea71a1ce9a77a2debf1db8a093e2',
    },
    vmActions:0,
  });
  assert.deepEqual(prepare.snapshotTrees([root]), directory);
});

test('the thirteenth identity preserves the prior scope and adds six protected roots in order', async t => {
  const prior = read(path.join(twelfthTools, 'config.json'));
  const {auditInputs} = await fixture(t).load();
  const {config} = auditInputs();
  const protectedRoots = [...prior.protection.additionalRoots, prior.guestRoot, prior.outputRoot,
    ...exits.map(name => path.win32.join(guestBase, name)), networkRoot];
  assert.equal(prior.protection.additionalRoots.length, 40);
  assert.equal(new Set(protectedRoots).size, 46);
  assert.deepEqual([prepare.run, prepare.guestRoot, prepare.outputRoot], [run, guestRoot, outputRoot]);
  assert.deepEqual([network.run, network.guestRoot, network.task], [run, networkRoot, networkTask]);
  assert.deepEqual(prepare.protectedRoots, protectedRoots);
  assert.deepEqual(config, {...prior, run, guestRoot, outputRoot,
    protection:{...prior.protection, additionalRoots:protectedRoots}});
  assert.deepEqual(config.budget, {maxStarts:1, maxSamples:1});
  assert.deepEqual(config.recorder, {pollMs:20, maxGapMs:100, maxCallMs:100, maxCaptureMs:1500,
    maxFrames:50, maxPins:32, maxRecords:200});
  assert.deepEqual(prepare.flatEvidencePaths, prior.protection.flatEvidenceFiles.map(pin => pin.path));

  const diagnose = fs.readFileSync(path.join(local, 'diagnose.ps1'), 'utf8');
  const roots = diagnose.match(/function Get-P2ThirteenthAdditionalRoots \{[\s\S]*?(?=\nfunction )/u)[0];
  assert.deepEqual(Array.from(roots.matchAll(/'(C:\\[^']+)'/gu), match => match[1]), protectedRoots);
  const scope = diagnose.match(/function Assert-P2Config\([\s\S]*?(?=\nfunction )/u)[0];
  for (const value of [run, guestRoot, outputRoot]) assert.ok(scope.includes("'" + value + "'"), value);
  assert.match(diagnose, /additionalRoots=46;flatEvidenceFiles=10/u);
});

test('the manifest binds the reviewed Git blobs and all five unchanged archived tools', async t => {
  const copy = fixture(t);
  const {auditInputs} = await copy.load();
  const {config, sources, manifestSha256:auditedSha} = auditInputs();
  const {manifestBytes} = prepare.diagnosticInputs({config, sources});
  const manifest = JSON.parse(manifestBytes);
  const previousManifest = read(path.join(twelfthTools, 'manifest.json'));
  assert.equal(manifest.run, run);
  assert.equal(prepare.digest(manifestBytes), manifestSha256);
  assert.equal(auditedSha, manifestSha256);
  assert.equal(manifest.files.length, 14);
  for (const [name, sha256] of Object.entries(patched)) {
    const pinnedFile = sources.find(row => row.name === name).source;
    assert.equal(pinnedFile, path.join(copy.recorderTools, name));
    const bytes = fs.readFileSync(pinnedFile);
    assert.equal(prepare.digest(bytes), sha256);
    assert.deepEqual(fs.readFileSync(path.join('tools/wb08/p2-recorder', name)), bytes);
    assert.equal(manifest.files.find(row => row.name === name).sha256, sha256);
    fs.appendFileSync(pinnedFile, '\n');
    assert.throws(auditInputs, {message:'P2_INPUT_PIN ' + name});
    fs.writeFileSync(pinnedFile, bytes);
  }
  for (const name of ['readiness.ps1', 'entry.ps1', 'native-entry.ps1', 'process-snapshot.cs', 'window-metadata.cs']) {
    assert.equal(sources.find(row => row.name === name).source,
      path.join(copy.artifactRoot, path.basename(twelfth), twelfthRun, 'tools', name));
    assert.deepEqual(manifest.files.find(row => row.name === name), previousManifest.files.find(row => row.name === name));
  }
  assert.equal(manifest.files.find(row => row.name === 'readiness.ps1').sha256, p1Sha256);
  assert.throws(() => prepare.verifyClosure(twelfthTools), /P2_MANIFEST/u);
  assert.throws(() => prepare.diagnosticInputs({config:read(path.join(twelfthTools, 'config.json')), sources}), /P2_SCOPE/u);
  assert.throws(() => prepare.diagnosticInputs({config:{...config, guestRoot:prepare.protectedRoots.at(-6)}, sources}), /P2_SCOPE/u);
  assert.throws(() => prepare.diagnosticInputs({config:{...config,recorder:{...config.recorder,maxGapMs:101}}, sources}), /P2_SCOPE/u);
});

test('the audit rejects changes to any pinned closeout member or EXIT original', async t => {
  const copy = fixture(t);
  const {auditInputs} = await copy.load();
  const earlier = path.join(copy.artifactRoot, path.basename(twelfth));
  const closeout = ['manual-close-confirmation.json', twelfthRun + '/received/task.xml',
    twelfthRun + '/received/completed-task-cleanup.json', twelfthRun + '/tools/manifest.json'];
  const cases = [
    ...closeout.map(name => [path.join(earlier, name), 'P2_TWELFTH_CLOSEOUT_PIN ' + name]),
    [path.join(earlier, twelfthRun, 'received/result.json'), 'P2_TWELFTH_ARCHIVE_PIN'],
    ...exits.flatMap(runName => exitPaths.map(name => [path.join(copy.artifactRoot, runName, name),
      'P2_EXIT_ARCHIVE_PIN ' + runName + '/' + name])),
  ];
  for (const [file, message] of cases) {
    const bytes = fs.readFileSync(file);
    try {
      fs.appendFileSync(file, '\n');
      assert.throws(auditInputs, error => error.message.split('\n')[0] === message);
    } finally {
      fs.writeFileSync(file, bytes);
    }
  }
  fs.writeFileSync(path.join(earlier, 'unexpected.json'), '{}', {flag:'wx'});
  assert.throws(auditInputs, /^AssertionError.*P2_TWELFTH_ARCHIVE_COUNT/u);
  assert.deepEqual(fs.readdirSync(copy.mirror), ['build.mjs', 'local-tools']);
});

test('Node and Windows PowerShell 5.1 parse the local tools and prospective commands', async t => {
  for (const folder of [root, local]) {
    for (const file of fs.readdirSync(folder).filter(name => name.endsWith('.mjs'))) {
      const result = node(['--check', path.join(folder, file)]);
      assert.equal(result.status, 0, result.stderr || String(result.error));
    }
  }
  const {auditInputs} = await fixture(t).load();
  const {config, sources} = auditInputs();
  const diagnoseSha = prepare.digest(fs.readFileSync(path.join(local, 'diagnose.ps1')));
  const command = prepare.taskCommand(config, manifestSha256, diagnoseSha);
  assert.equal(command.taskName, task);
  assert.ok(command.bootstrap.includes(guestRoot));
  assert.ok(command.bootstrap.includes(manifestSha256));
  const probe = network.createNetworkPrecheck().probeSource('a'.repeat(64));
  for (const value of [run, networkRoot, guestRoot, outputRoot]) assert.ok(probe.includes(value), value);
  const scripts = sources.filter(row => row.name.endsWith('.ps1')).map(({name,source}) =>
    ({name, text:fs.readFileSync(source, 'utf8')}));
  scripts.push({name:'bootstrap', text:command.bootstrap}, {name:'dispatch', text:command.script},
    {name:'cleanup', text:prepare.cleanupCommand(config, command)}, {name:'network-probe', text:probe},
    {name:'network-cleanup', text:prepare.rootTaskCleanupScript(networkTask, 'a'.repeat(64), networkRoot)},
    {name:'network-context', text:fs.readFileSync('tools/wb08/p2-readiness/diagnose.ps1', 'utf8')});
  const parse = "$ErrorActionPreference='Stop';[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);if($PSVersionTable.PSVersion.ToString() -notlike '5.1.*'){throw 'Windows PowerShell 5.1 required'};foreach($row in ([Console]::In.ReadToEnd()|ConvertFrom-Json)){$tokens=$null;$errors=$null;$null=[Management.Automation.Language.Parser]::ParseInput($row.text,[ref]$tokens,[ref]$errors);if($errors.Count){throw ($row.name+': '+($errors -join '; '))}}";
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand',
    Buffer.from(parse, 'utf16le').toString('base64')], {
    input:JSON.stringify(scripts), encoding:'utf8', timeout:15000, windowsHide:true,
  });
  assert.equal(result.status, 0, result.stderr || String(result.error));
});

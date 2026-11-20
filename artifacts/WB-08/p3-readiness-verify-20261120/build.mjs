import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  run, guestRoot, outputRoot, protectedRoots, required, p3Commit, sourceBytePins,
  assertDispatchProof, diagnosticInputs, digest, snapshotTrees, taskCommand, writeDiagnostic,
} from './local-tools/prepare.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const previous = path.resolve(root, '../p2-seventeenth-20261120');
const previousRun = 'p2-readiness-diag-20261120-17';
const previousTools = path.join(previous, previousRun, 'tools');
const closeoutCommit = '56872016399fa7c87d3616e4a51491459da42507';
const closeoutFiles = 102;
const closeoutSha256 = '56f91e565c3d842c4eff9807092e3562826bab9067ac8e6e9c067512fc401788';
const closeoutPins = {
  'manual-close-confirmation.json': 'cea06b0a041d4cd4c12c71fdc99cd9f95bf54b65f1b8cb857ebfcc801b1a6746',
  [previousRun + '/received/task.xml']: 'e5eabd517507c3f15056e4d278d9ef6e2fb057d96c3fb017bdc1735eff2a78c8',
  [previousRun + '/received/completed-task-cleanup.json']: '18b9ecfac7f1b86fff2ccb24f1eef8d59be2b32c8878d3a8241338754d2ad6f2',
  [previousRun + '/received/result.json']: '9f61f1cd0bfa6c21eb934a851818ee3cf0ae81587735edd49d69ac9073464ea0',
  [previousRun + '/received/close-proof.json']: '27e1e11d6533b625bdac34be0944a2f0150ec9ddc81e45c0400b37702ef08d61',
  [previousRun + '/tools/manifest.json']: 'e24dc553c3915294fd9916bfe8f830c4e56443248a139dfd115b4c5998f6bcea',
};
const repo = path.resolve(root, '../../..');
const localTools = new Set(['diagnose.ps1','driver.mjs','prepare.mjs','transport.mjs']);
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));

export function auditInputs() {
  const archive = new Map(snapshotTrees([previous]).files.map(row =>
    [path.relative(previous, row.path).split(path.sep).join('/'), row.sha256]));
  for (const [name, sha256] of Object.entries(closeoutPins)) {
    assert.equal(archive.get(name), sha256, 'P3_CLOSEOUT_PIN ' + name);
  }
  assert.equal(archive.size, closeoutFiles, 'P3_CLOSEOUT_COUNT');
  const rows = [...archive.keys()].sort().map(name => [name, archive.get(name)]);
  assert.equal(digest(JSON.stringify(rows)), closeoutSha256, 'P3_CLOSEOUT_ARCHIVE_PIN');

  const config = read(path.join(previousTools, 'config.json'));
  assert.equal(config.run, previousRun);
  assert.equal(config.protection.additionalRoots.length, 58);
  const networkRoot = path.win32.join(path.win32.dirname(guestRoot), 'p3-verify-network-precheck-20261120-01');
  assert.deepEqual(protectedRoots, [...config.protection.additionalRoots, config.guestRoot, config.outputRoot, networkRoot]);
  Object.assign(config, {kind:'WB08_P3_READINESS_VERIFICATION', run, guestRoot, outputRoot});
  delete config.recorder;
  config.protection.additionalRoots = [...protectedRoots];
  const p1 = path.join(repo, 'tools/wb08/r4-round17/initial-readiness.ps1');
  assert.equal(digest(fs.readFileSync(p1)), sourceBytePins['readiness.ps1'], 'P3_FROZEN_P1_DRIFT');
  const p3 = path.join(repo, 'tools/wb08/r4-round18/initial-readiness-p3.ps1');
  const sources = required.filter(name => name !== 'config.json').map(name => ({
    name, source: localTools.has(name) ? path.join(root, 'local-tools', name) :
      name === 'initial-readiness-p3.ps1' ? p3 : path.join(previousTools, name),
  }));
  const {manifestBytes} = diagnosticInputs({config, sources});
  const manifestSha256 = digest(manifestBytes);
  const protectionPaths = config.protection.directories.length + config.protection.files.length +
    config.installPins.length + protectedRoots.length;
  return {config, sources, manifest:JSON.parse(manifestBytes), manifestSha256, protectionPaths};
}

function main(mode) {
  assert.ok(['audit-inputs','build'].includes(mode), 'P3_BUILD_MODE');
  const {config, sources, manifest, manifestSha256, protectionPaths} = auditInputs();
  if (mode === 'audit-inputs') {
    console.log(JSON.stringify({run, sources:sources.length, protectedRoots:protectedRoots.length, protectionPaths,
      flatEvidenceFiles:config.protection.flatEvidenceFiles.length, p3Commit, sourceBytePins,
      closeoutCommit, closeoutFiles, closeoutSha256, manifestSha256, vmActions:0}));
    return;
  }
  const authorization = read(path.join(root, 'authorization.json'));
  const networkDir = path.join(root, 'network-prerequisite');
  const networkBytes = fs.readFileSync(path.join(networkDir, 'network-result.json'));
  const networkSha256 = digest(networkBytes);
  const cleanup = read(path.join(networkDir, 'cleanup.json'));
  const xmlSha256 = digest(fs.readFileSync(path.join(networkDir, 'task.xml')));
  const report = {kind:'WB08_P3_HOST_PREFLIGHT',run,files:manifest.files.length,manifestSha256,vmActions:0};
  const deployment = {...report, guestRoot, outputRoot, protectionPaths, flatEvidenceFiles:10, p3Commit, networkSha256,
    sourcePins: sources.map(({name,source}) => ({
      name, source:path.relative(repo, source), sha256:manifest.files.find(row => row.name === name).sha256,
    }))};
  const task = taskCommand(config, manifestSha256, manifest.files.find(row => row.name === 'diagnose.ps1').sha256);
  assertDispatchProof({authorization,deployment,network:JSON.parse(networkBytes),networkSha256,cleanup,xmlSha256,manifest},
    config,report,task,'stage');
  const target = path.join(root, run);
  const binding = path.join(root, 'deployment-binding.json');
  assert.ok(!fs.existsSync(target) && !fs.existsSync(binding), 'P3_BUILD_COLLISION');
  assert.deepEqual(writeDiagnostic({root:path.join(target,'tools'),config,sources}), report);
  fs.writeFileSync(binding, JSON.stringify(deployment,null,2) + '\n', {flag:'wx'});
  console.log(JSON.stringify(report));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv[2]);

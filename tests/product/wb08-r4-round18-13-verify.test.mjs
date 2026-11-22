import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {assertAuthorization} from '../../artifacts/WB-08/r4-round18-20261122-13/local-tools/common.mjs';
import {validateOfflineResult} from '../../artifacts/WB-08/r4-round18-20261122-13/local-tools/network.mjs';
import {readCentralDirectory, readEntry} from '../../tools/portable/zip-read.mjs';

const base = new URL('../../artifacts/WB-08/r4-round18-20261122-13/', import.meta.url);
const file = name => new URL(name, base);
const bytes = name => readFileSync(file(name));
const json = name => JSON.parse(bytes(name));
const sha = data => createHash('sha256').update(data).digest('hex');
const main = name => json('state/main/' + name);
const network = name => json('state/network/' + name);
const summary = json('execution-verification.json');
const manifest = json('manifest.json');
const wait = main('administrative-wait-readback.json');
const archived = main('administrative-readback.json');
const zip = fileURLToPath(file('state/main/guest-evidence-packet.zip'));

function listFiles(folder) {
  return readdirSync(file(folder + '/'), {withFileTypes: true}).flatMap(entry => {
    const name = folder + '/' + entry.name;
    if (entry.isDirectory()) return listFiles(name);
    assert(entry.isFile(), name);
    return name;
  });
}

test('the approved manifest binds one offline precheck and one main task dispatch', () => {
  const manifestSha256 = sha(bytes('manifest.json'));
  assert.equal(manifestSha256, '5864960938d08683997389721aa3c8becb49e85d0d30a2424551df72bfa33c3c');
  assert.equal(summary.manifestSha256, manifestSha256);
  assertAuthorization(file('authorization.json'), manifestSha256);
  assert.deepEqual(summary.bridge, json('state/bridge-ready.json'));
  assert.equal(summary.bridge.state, 'READY');
  assert(Date.parse(summary.bridge.checkedAt) < Date.parse(wait.lastRunUtc));
  assert(Date.parse(wait.lastRunUtc) < Date.parse(summary.bridge.expiresAt));
  assert.equal(main('verified.json').manifestSha256, manifestSha256);
  assert.equal(manifest.businessSteps.length, 113);
  const offline = network('network-result.json');
  validateOfflineResult(offline);
  assert.equal(summary.network.status, 'R18_OFFLINE_CONTEXT_PASS');
  for (const [branch, task, claim] of [
    ['network', manifest.networkTask, 'dispatch.claim.json'],
    ['main', manifest.task, 'dispatch.claim'],
  ]) {
    assert.equal(summary[branch].dispatches, 1);
    assert.deepEqual(json(`state/${branch}/${claim}`), {run: manifest.run, task, manifestSha256});
    assert.equal(summary[branch].remaining, false);
  }
  assert.equal(readEntry(zip, 'task-dispatch.claim').bytes, 0);
});

test('the original locked runner guard reproduces RUN_SCOPE with the exact R4-13 configuration',
  {skip: process.platform !== 'win32'}, () => {
    const config = 'payload/runner/runner-config.json';
    const runner = 'payload/runner/runner.ps1';
    const proof = main('entry-scope-local-proof.json');
    assert.deepEqual(summary.entry, {...proof, guestErrorTranscriptPresent: false});
    assert.equal(proof.runnerSha256, sha(bytes(runner)));
    assert.equal(proof.runnerSha256, manifest.files[runner].sha256);
    assert.equal(proof.configSha256, sha(bytes(config)));
    assert.equal(proof.configSha256, manifest.configSha);
    assert.deepEqual([proof.configRun, proof.guardRun, proof.guardLine, proof.fault, proof.vmActions],
      [manifest.run, 'r4-round18-20261122-12', 7, 'RUN_SCOPE', 0]);
    const quote = value => "'" + value.replaceAll("'", "''") + "'";
    const code = `
      $ErrorActionPreference='Stop'
      $ProgressPreference='SilentlyContinue'
      Import-Module (Join-Path $PSHOME 'Modules/Microsoft.PowerShell.Utility/Microsoft.PowerShell.Utility.psd1')
      $configPath=${quote(fileURLToPath(file(config)))}
      $ConfigSha=${quote(manifest.configSha)}
      $Root=${quote(manifest.guestRoot)}
      $config=[IO.File]::ReadAllText($configPath)|ConvertFrom-Json
      if($Root -cne $config.guestRoot){throw 'ROOT_DIFFERS'}
      $source=[IO.File]::ReadAllText(${quote(fileURLToPath(file(runner)))},[Text.Encoding]::UTF8)
      $tokens=$null;$errors=$null
      $ast=[Management.Automation.Language.Parser]::ParseInput($source,[ref]$tokens,[ref]$errors)
      if(@($errors).Count){throw 'AST_ERRORS'}
      foreach($code in 'CONFIG_SHA','RUN_SCOPE'){
        $guard=@($ast.EndBlock.Statements|Where-Object {
          $_ -is [Management.Automation.Language.IfStatementAst] -and $_.Extent.Text.Contains("throw '" + $code + "'")
        })
        if($guard.Count -ne 1){throw 'GUARD_MISSING'}
        try{& ([scriptblock]::Create($guard[0].Extent.Text))}catch{
          if($code -cne 'RUN_SCOPE'){throw}
          $_.Exception.Message
        }
      }
    `;
    const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand',
      Buffer.from(code, 'utf16le').toString('base64')], {encoding: 'utf8', windowsHide: true});
    if (result.error) throw result.error;
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), 'RUN_SCOPE');
  });

test('scheduler exit occurred before any product start, output creation or business checkpoint', () => {
  assert.equal(summary.overall, 'STOPPED_AT_MAIN_ENTRY_SCOPE_MISMATCH');
  assert.deepEqual([wait.task, wait.state, wait.lastTaskResult], [manifest.task, 'Ready', 1]);
  assert.deepEqual(wait.files, {
    'task-dispatch.claim': true, 'before.json': false, 'ready.json': false,
    'result.json': false, 'launch-start': false, 'stop.json': false,
  });
  assert.deepEqual(archived.tasks, [
    {name: manifest.task, remaining: true, state: 'Ready', lastRunUtc: wait.lastRunUtc, lastTaskResult: 1},
    {name: manifest.networkTask, remaining: false},
  ]);
  assert.equal(archived.guestRootPresent, true);
  assert.equal(archived.outputRootPresent, false);
  assert.deepEqual(archived.launchDirectories, []);
  assert.deepEqual(summary.completed, []);
  assert.deepEqual(Object.values(summary.checkpoints), Array(9).fill('NOT_RUN'));
  assert.deepEqual([summary.main.productStarts, summary.main.operatorRequests, summary.main.terminalReceiptPresent], [0, 0, false]);
  const members = readCentralDirectory(zip).map(row => row.name);
  assert(members.every(name => name === 'task-dispatch.claim' || /^lookup-ready\.json-\d+\.json$/u.test(name)));
  for (const name of members.filter(name => name.startsWith('lookup-'))) {
    assert.equal(readEntry(zip, name).data.toString(), 'WAIT');
  }
  assert(!existsSync(file('state/operator/')));
});

test('administrative cleanup removed the exact stopped task without product close or force', () => {
  const close = main('administrative-closeout.json');
  assert.deepEqual([close.task, close.networkTask], [manifest.task, manifest.networkTask]);
  assert.deepEqual([close.closeStatus, close.closeCalls, close.productStarts, close.candidateProcesses,
    close.forceUsed, close.remaining, close.networkRemaining, close.lastTaskResult],
    ['NOT_STARTED', 0, 0, 0, false, false, false, 1]);
  assert.equal(summary.main.closeStatus, close.closeStatus);
  assert.equal(summary.main.forceUsed, close.forceUsed);
  assert.match(close.guardedCommandSha256, /^[a-f0-9]{64}$/u);
  for (const [branch, task] of [['main', manifest.task], ['network', manifest.networkTask]]) {
    const taskXml = bytes(`state/${branch}/task.xml`);
    assert(taskXml.toString('utf8').includes('<URI>\\' + task + '</URI>'));
    assert.deepEqual(json(`state/${branch}/cleanup.json`), {task, remaining: false, forceUsed: false, xmlSha256: sha(taskXml)});
  }
});

test('host protection, flat evidence, stale recovery provenance and all archival pins verify', () => {
  const hostBefore = bytes('state/main/before.json');
  assert(hostBefore.equals(bytes('state/main/after.json')));
  assert.deepEqual(summary.snapshot, {guestBeforePresent: false, guestAfterPresent: false});
  assert.deepEqual(summary.protection, {host: 'MATCH', guest: 'UNOBSERVED', flatEvidence: 'MATCH', hostSha256: sha(hostBefore)});
  assert.deepEqual(archived.flatEvidence, network('network-result.json').flatEvidenceFiles);
  const recovery = archived.recovery.find(row => row.key === 'productName');
  const startup = bytes('state/main/workspace-recovery.json');
  assert(startup.equals(Buffer.from(recovery.base64, 'base64')));
  assert(startup.equals(bytes('../r4-round18-20261122-12/state/main/workspace-recovery.json')));
  assert(Date.parse(recovery.updatedUtc) < Date.parse(wait.lastRunUtc));
  assert.deepEqual(summary.workspaceRecovery, {
    sha256: sha(startup), origin: 'r4-round18-20261122-12', updatedUtc: recovery.updatedUtc, startupMs: null,
  });
  const packet = main('guest-evidence-packet.json');
  assert.equal(packet.allCrcVerified, true);
  assert.equal(packet.sha256, sha(bytes('state/main/guest-evidence-packet.zip')));
  assert.equal(summary.guestPacket.members, 7);
  assert.deepEqual(readCentralDirectory(zip).map(row => row.name).sort(), Object.keys(packet.members).sort());
  for (const row of archived.files) {
    const entry = readEntry(zip, row.name);
    assert(entry.crcAgrees && entry.sizeAgrees, row.name);
    assert.deepEqual(packet.members[row.name], {bytes: entry.bytes, sha256: entry.sha256});
    assert.deepEqual(packet.members[row.name], {bytes: row.bytes, sha256: row.sha256});
  }
  const expected = ['authorization.json', 'manifest.json', ...listFiles('state')].sort();
  assert.equal(expected.length, 195);
  assert.deepEqual(Object.keys(summary.evidence).sort(), expected);
  for (const [name, digest] of Object.entries(summary.evidence)) assert.equal(sha(bytes(name)), digest, name);
});

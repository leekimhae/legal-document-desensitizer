import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { SCOPE, validateQaManifest } from '../../tools/wb08/vm-native-preflight/policy.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const quote = value => "'" + value.replaceAll("'", "''") + "'";

test('one exact five-file JSON byte sequence passes both PS scheduler and JS Main; historical four-file schema refuses it', async () => {
  // Fixed schema is deliberate: deriving this list from either implementation
  // would conceal the cross-language contract regression this test protects.
  const names = ['main.mjs', 'policy.mjs', 'lifecycle.mjs', 'token-proof.ps1', 'run-limited.ps1'];
  const files = Object.fromEntries(names.map(name => [name, sha(readFileSync(resolve('tools/wb08/vm-native-preflight', name)))]));
  const id = '11111111-1111-4111-8111-111111111111';
  const manifest = { schemaVersion: 1, task: SCOPE.task, scope: 'r4-component', runId: id,
    sourceCommit: 'b'.repeat(40), reviewed: true, softwareManifestSha256: SCOPE.softwareManifestSha256, files };
  const bytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  const digest = sha(bytes), root = SCOPE.guestRoot + '\\tools\\native-preflight-r4\\' + id;
  const js = validateQaManifest(JSON.parse(bytes.toString('utf8')));
  const wrapper = resolve('tools/wb08/vm-native-preflight/run-limited.ps1');
  const script = `$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);
    . ([scriptblock]::Create([IO.File]::ReadAllText(${quote(wrapper)})));
    $raw=[Convert]::FromBase64String('${bytes.toString('base64')}');
    $plan=New-R4SchedulerPlan -ManifestBytes $raw -QaManifestPath ${quote(root + '\\qa-manifest.json')} -QaManifestSha256 '${digest}' -ScriptRoot ${quote(root)};
    [ordered]@{runId=$plan.runId;scope=$plan.scope;task=$plan.task;sha256=$plan.qaManifestSha256;
      files=$plan.files;root=$plan.sourceRoot}|ConvertTo-Json -Depth 5 -Compress`;
  // Define and call only the pure plan function: no task registration, Windows
  // identity query, real guest path IO, Electron, Native Host, or VM operation.
  const peer = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { windowsHide: true, encoding: 'utf8', timeout: 30_000 });
  assert.equal(peer.status, 0, peer.stderr || peer.stdout);
  assert.equal(peer.stderr.trim(), '');
  const ps = JSON.parse(peer.stdout.trim().replace(/^\uFEFF/u, ''));
  assert.equal(ps.sha256, digest);
  assert.equal(ps.runId, js.runId); assert.equal(ps.scope, js.scope); assert.equal(ps.task, js.task);
  assert.equal(ps.root, root); assert.deepEqual(ps.files, js.files);
  assert.equal(Object.keys(ps.files).length, 5);
  assert.equal(ps.files['run-limited.ps1'], files['run-limited.ps1']);

  // In-memory historical regression only; production source is never edited.
  const current = readFileSync(resolve('tools/wb08/vm-native-preflight/policy.mjs'), 'utf8');
  const historical = current.replace("'token-proof.ps1', 'run-limited.ps1'", "'token-proof.ps1'");
  assert.notEqual(historical, current, 'Historical schema construction must change exactly the expected source list');
  const fourFilePolicy = await import('data:text/javascript;base64,' + Buffer.from(historical).toString('base64'));
  assert.equal(fourFilePolicy.OWN_FILES.length, 4);
  assert.throws(() => fourFilePolicy.validateQaManifest(JSON.parse(bytes.toString('utf8'))), /UNEXPECTED_KEYS/u);
});

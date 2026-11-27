import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { win32 } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { networkPrograms, zipSha256, productCommit } from '../../tools/wb08/c03/candidate.mjs';
import { verifyEvidencePack } from '../../tools/wb08/c03/verify-evidence-pack.mjs';

const root = new URL('../../artifacts/WB-08/c03-guest-evidence-20261127/', import.meta.url);
const read = name => JSON.parse(readFileSync(new URL(name, root), 'utf8').replace(/^\uFEFF/u, ''));
const manifest = read('manifest.json');
const receipt = name => read(name + '.json');

test('C03 guest manifest pins every listed receipt to its original bytes', () => {
  assert.equal(manifest.originalRequirementMet, false);
  assert.equal(manifest.chineseInstallation, 'KNOWN_LIMITATION_ORIGINAL_REQUIREMENT_UNMET');
  assert.equal(new Set(manifest.files.map(file => file.path)).size, manifest.files.length);
  for (const file of manifest.files) {
    const bytes = readFileSync(new URL(file.path, root));
    assert.equal(bytes.length, file.bytes, file.path);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256, file.path);
  }
  const candidate = receipt('candidate');
  assert.equal(candidate.productCommit, productCommit);
  assert.equal(candidate.zipSha256, zipSha256);
  assert.equal(candidate.zipBytes, 553912983);
  assert.equal(candidate.pins.length, 15);
  assert.deepEqual(candidate.networkPrograms.map(pin => pin.path), networkPrograms);
});

test('C03 ordinary session and original Python uninstall evidence are preserved', () => {
  const env = receipt('environment');
  assert.equal(env.machine, manifest.machine);
  assert.equal(env.execution.account, 'DESKTOP-NTBK127\\小李');
  assert.equal(env.execution.integrityRid, 8192);
  assert.equal(env.execution.elevated, false);
  assert.equal(receipt('inventory-result').session, 1);
  assert.equal(env.development.status, 'DEVELOPMENT_DEPENDENCIES_OBSERVED');
  assert.ok(env.development.installed.some(row => /Python 3\.10\.11 \(64-bit\)/iu.test(row.name)));
  assert.equal(env.paths.installRoot, manifest.installRoot);
  assert.equal(env.paths.runRoot, manifest.runRoot);
});

test('C03 direct socket receipts bind actual errors to the three pinned executables', () => {
  const actual = receipt('actual-network');
  assert.equal(actual.runId, manifest.runId);
  assert.equal(actual.programs.length, 7);
  for (const path of networkPrograms) {
    const row = actual.programs.find(program => program.processPath === win32.join(manifest.installRoot, path));
    assert.ok(row, path);
    if (path.startsWith('out/native/')) {
      assert.equal(row.boundary, 'NATIVE_NO_DIRECT_SEND_TESTED');
      assert.equal(row.status, 'NETWORK_UNVERIFIED');
      continue;
    }
    const tag = path.includes('paddleocr') ? 'paddleocr' : path.includes('electron') ? 'electron' : 'markitdown';
    const raw = receipt('socket-' + tag);
    const reply = JSON.parse(raw.stdout);
    assert.equal(raw.exitCode, 0);
    assert.equal(raw.processId, reply.processId);
    assert.equal(raw.session, 1);
    assert.equal(reply.processPath.toLowerCase(), row.processPath.toLowerCase());
    assert.deepEqual(reply.endpoint, { protocol: 'TCP', host: '192.0.2.1', port: 443 });
    assert.equal(row.code, reply.code);
    assert.equal(row.observedAtUtc, reply.observedAtUtc);
    assert.equal(row.status, 'NETWORK_UNVERIFIED');
    assert.equal(reply.code, tag === 'electron' ? 'EHOSTUNREACH' : 'WSAEHOSTUNREACH');
    assert.equal(reply.errno, tag === 'electron' ? -4073 : 10065);
    if (tag !== 'electron') assert.equal(reply.winerror, 10065);
  }
});

test('C03 both stores show the seven owned rules and the active enforcement limitation', () => {
  const group = 'WB08-C03-C09-' + manifest.runId.replaceAll('-', '');
  const description = 'WB08 C03 Candidate 09 ' + receipt('c03-firewall-receipt').nonce;
  const pins = receipt('candidate').networkPrograms;
  assert.equal(receipt('inspect').configuration.status, 'RULES_ABSENT');
  const before = receipt('readback-before');
  const after = receipt('readback-after');
  for (const report of [receipt('apply'), before, after]) {
    assert.equal(report.plan.group, group);
    assert.equal(report.plan.runId, manifest.runId);
    assert.equal(report.exitCode, 1);
    assert.equal(report.configuration.status, 'UNVERIFIED');
    assert.match(report.error, /^C03_ACTIVE_ENFORCEMENT:/u);
    for (const [store, rows] of Object.entries(report.configuration.stores)) {
      assert.equal(rows.length, 7);
      for (const pin of pins) {
        const path = win32.join(manifest.installRoot, pin.path);
        const matches = rows.filter(row => row.Filters.application.Program.toLowerCase() === path.toLowerCase());
        assert.equal(matches.length, 1);
        const [rule] = matches;
        assert.deepEqual([rule.Group, rule.Description, rule.Direction, rule.Action, rule.Enabled],
          [group, description, 'Outbound', 'Block', 'True']);
        if (store === 'ActiveStore') assert.equal(rule.enforcement, 'ProfileInactive Enforced');
      }
    }
  }
  for (const row of receipt('actual-network').programs.filter(program => program.rawRef)) {
    const t = Date.parse(row.observedAtUtc);
    assert.ok(Date.parse(before.observedAtUtc) <= t && t <= Date.parse(after.observedAtUtc));
  }
  assert.equal(receipt('absence').configuration.status, 'RULES_ABSENT');
  for (const report of [receipt('restore'), receipt('absence')]) {
    assert.equal(report.exitCode, 0);
    assert.deepEqual(report.configuration.stores, { PersistentStore: [], ActiveStore: [] });
  }
});

test('C03 retains all six window targets and verifies the observed physical bounds', () => {
  const dpi = receipt('dpi-matrix');
  assert.deepEqual(dpi.original, dpi.final);
  assert.equal(dpi.restored, true);
  assert.equal(dpi.observations[0].scale, 125);
  assert.equal(dpi.observations[0].status, 'TARGET_OBSERVED');
  assert.equal(dpi.observations[1].scale, 125);
  assert.equal(dpi.observations[1].status, 'TARGET_OR_RESTORE_OPTION_UNAVAILABLE');
  const final = receipt('display-final-display');
  assert.deepEqual([final.width, final.height, final.scale], dpi.original.slice(0, 3));
  assert.deepEqual(manifest.matrix.map(cell => [cell.scale, cell.size]),
    [125, 150].flatMap(scale => ['960x640', '1366x768', '1920x1080'].map(size => [scale, size])));
  for (const cell of manifest.matrix) {
    const display = receipt(cell.displayRef);
    const [width, height] = cell.size.split('x').map(Number);
    assert.equal(display.session, 1);
    assert.equal(display.runId, manifest.runId);
    assert.ok(Math.ceil(width * cell.scale / 100) > display.width || Math.ceil(height * cell.scale / 100) > display.height);
    assert.equal(cell.status, 'INSUFFICIENT_EVIDENCE');
    assert.equal(cell.reason, 'PHYSICAL_SCREEN_TOO_SMALL');
    assert.equal(cell.uiRef, undefined);
  }
});

test('C03 protected trees, archive bytes, scheduled tasks and final process state match', () => {
  assert.deepEqual(receipt('host-before'), receipt('host-after'));
  const before = receipt('guest-before').data;
  const after = receipt('guest-after').data;
  for (const key of ['zip', 'archives', 'cases', 'releases', 'handoffs']) assert.deepEqual(after[key], before[key], key);
  assert.equal(after.archives.length, 3);
  assert.equal(after.cases.length, 49);
  assert.equal(after.releases.length, 7);
  assert.equal(after.handoffs.length, 6);
  assert.equal(after.zip.sha256, zipSha256);
  const pre = receipt('before-state').data;
  const post = receipt('after-state').data;
  assert.ok(pre.freeBytes >= 3 * 1024 ** 3);
  assert.equal(post.remaining, false);
  assert.equal(post.candidateProcessCount, 0);
  assert.equal(post.historicalTasks.length, 19);
  assert.deepEqual(post.historicalTasks, pre.historicalTasks);
  assert.ok(post.historicalTasks.every(task => task.state === 'Ready'));
  assert.equal(receipt('bridge-cleanup').remaining, false);
  assert.equal(receipt('absence').configuration.status, 'RULES_ABSENT');
  assert.equal(receipt('restore').configuration.status, 'RESTORED_BOTH_STORES');
});

test('C03 formal pack verifier reproduces the archived rejection for missing evidence', async () => {
  const result = await verifyEvidencePack(fileURLToPath(new URL('manifest.json', root)));
  assert.deepEqual(result, read('verification/summary.json'));
  assert.equal(result.status, 'REJECTED');
  assert.equal(result.accepted, false);
  assert.deepEqual(result.errors, ['MISSING_ROLE']);
  assert.equal(read('verification/cli.json').exitCode, 1);
});

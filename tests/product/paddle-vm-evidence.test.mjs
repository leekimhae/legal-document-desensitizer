import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../..', import.meta.url));
const evidence = resolve(root, 'artifacts/WB-08/paddle-replacement-20261115/vm-transfer-20261115');
const read = path => readFileSync(resolve(evidence, path), 'utf8').replace(/^\uFEFF/, '');
const json = path => JSON.parse(read(path));
const guest = 'guest-evidence-final/';

test('host build, transmitted ZIP, guest SHA and deployed payload counts agree', () => {
  const built = json('built.json'), host = json('host-package-verification.json');
  const received = json(`${guest}package-preflight.json`), deployed = json(`${guest}deployment-status.json`);
  const archive = json('archive-verification.json');
  assert.equal(host.bytes, 553915345);
  assert.equal(host.bytes, built.packageBytes);
  assert.equal(received.packageBytes, host.bytes);
  for (const sha of [built.packageSha256, received.packageSha256, deployed.packageSha256, archive.packageSha256]) {
    assert.equal(sha, host.sha256);
  }
  assert.equal(deployed.status, 'READY');
  assert.equal(deployed.details.entriesVerified, archive.payloadsVerified);
  assert.equal(archive.payloadsVerified, 20740);
  const line = read(`${guest}single-originals/self-check.stdout.log`).split('\n')[0];
  const check = JSON.parse(line.slice(line.indexOf('{')));
  assert.equal(check.conclusion, 'PORTABLE-SELF-CHECK-OK');
  assert.equal(check.counts.verifiedEntries, 20740);
  assert.equal(check.counts.missingEntries + check.counts.mismatchedEntries, 0);
  assert.equal(json('stage-retry.stdout.json').data.exitCode, 0);
});

test('offline single first failure stays failed, with no six-item or R4 success implied', () => {
  const report = json(`${guest}single-originals/report.json`);
  const route = json(`${guest}single-originals/route.json`);
  const final = json(`${guest}final-postcheck.json`);
  assert.equal(report.phase, 'single');
  assert.equal(report.status, 'FAIL');
  assert.equal(report.scope, 'production import/parse only; not R4');
  assert.equal(report.networkProof.connectedAdapters, 0);
  assert.equal(report.networkProof.httpReachable, false);
  assert.equal(report.networkProof.adapters[0].Status, 'Disconnected');
  assert.equal(report.imported.documents.length, 1);
  assert.equal(route.sourceSha256, report.imported.documents[0].sha256);
  assert.equal(route.status, 'failed');
  assert.equal(route.errorCode, 'ISOLATION_REQUIRED');
  assert.equal(route.attempts.length, 1);
  assert.equal(route.attempts[0].engineVersion, 'paddleocr-3.7.0');
  const records = read(`${guest}single-originals/native.jsonl`).trim().split(/\r?\n/).map(JSON.parse);
  assert.ok(records.some(r => r.phase === 'worker-progress' && r.count === 10));
  assert.ok(!records.some(r => r.phase === 'worker-progress' && r.count === 40));
  assert.ok(records.some(r => r.phase === 'exited' && r.pid === 1436 && r.exitCode === 2));
  for (const phase of ['native-cleanup', 'cleaned', 'host-close']) {
    assert.ok(records.some(r => r.phase === phase && r.outcome === 'passed'));
  }
  assert.equal(final.sixStarted, false);
  assert.equal(final.remaining.length, 2, 'retained test processes must remain disclosed');
  assert.equal(final.remaining.find(p => p.ProcessId === 7792).ParentProcessId, 3984);
  const token = json(`${guest}single-child-token.json`);
  assert.equal(token.targetPid, 3984);
  assert.equal(token.tokenElevation, false);
  assert.equal(token.tokenIntegrityRid, 8192);
});

test('31 old directory identities and 53 R10 evidence byte hashes stay unchanged', () => {
  const before = json(`${guest}old-directories-before.json`);
  const after = json(`${guest}old-directories-after.json`);
  assert.equal(before.directories.length, 31);
  assert.equal(after.pass, true);
  assert.equal(after.directories.length, before.directories.length);
  for (const item of after.directories) {
    const prior = before.directories.find(p => p.path === item.path);
    assert.ok(prior);
    assert.equal(item.id, prior.id);
    assert.equal(item.sddl, prior.sddl);
  }
  const originals = json('host-r10-evidence-before.json');
  const measured = json('host-r10-evidence-after.json');
  assert.equal(originals.length, 53);
  assert.equal(measured.pass, true);
  assert.equal(measured.files.length, originals.length);
  for (const prior of originals) {
    assert.ok(prior.path.replaceAll('\\', '/').startsWith('artifacts/WB-08/r4-full-candidate-20261113/full10-20261115-01/'));
    const bytes = readFileSync(resolve(root, prior.path));
    assert.equal(bytes.length, prior.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), prior.sha256);
  }
});

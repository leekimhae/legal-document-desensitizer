import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const receipt = JSON.parse(readFileSync(new URL('./receipt.json', import.meta.url), 'utf8'));
test('three signing screenshots retain their original bytes and dimensions', () => {
  assert.equal(receipt.assets.length, 3);
  for (const asset of receipt.assets) {
    const raw = readFileSync(fileURLToPath(new URL(asset.path, import.meta.url)));
    assert.equal(raw.length, asset.bytes);
    assert.equal(createHash('sha256').update(raw).digest('hex'), asset.sha256);
    assert.equal(raw.readUInt32BE(16), asset.width);
    assert.equal(raw.readUInt32BE(20), asset.height);
  }
});
test('blocked signature remains separate from published UI and raw target cause', () => {
  assert.equal(receipt.signingUi.errorCode, 'SENSITIVE_SIGN_REPORT_BLOCKED');
  assert.equal(receipt.signingUi.reviewer, 'WB08-reviewer');
  assert.equal(receipt.signingUi.releaseId, '17bfe905-f281-42bd-8c3a-c7badd2115ec');
  assert.match(receipt.signingUi.manifestSha256, /^[a-f0-9]{64}$/);
  assert.match(receipt.signingUi.safetyReportDigest, /^[a-f0-9]{64}$/);
  assert.equal(receipt.signingUi.reportDigestIsFileByteHash, false);
  assert.equal(receipt.rawTargetReportReceived, false);
  assert.equal(receipt.rawTargetCauseConfirmed, false);
  assert.equal(receipt.successfulSignatureVerified, false);
  for (const flag of Object.values(receipt.gates)) assert.equal(flag, false);
});
test('local DOCX replay is a candidate explanation rather than target evidence', () => {
  const log = readFileSync(new URL('./local-probe.log', import.meta.url), 'utf8');
  const replay = JSON.parse(log.trim().split(/\r?\n/).findLast(line => line.startsWith('{')));
  assert.equal(replay.converged, true);
  assert.equal(replay.refusedReferenceCount, 1);
  assert.deepEqual(replay.findingKinds, ['external-link']);
  assert.equal(replay.signatureReportGate, receipt.signingUi.errorCode);
  assert.equal(replay.targetReportReceived, false);
  assert.equal(replay.targetCauseConfirmed, false);
  assert.equal(replay.productModified, false);
});
test('exact PowerShell locator reads a fixture configuration and selects its bound publication folder', () => {
  const base = realpathSync(fileURLToPath(new URL('./', import.meta.url)));
  const fixture = mkdtempSync(join(base, 'locator-fixture-'));
  const root = join(fixture, 'CaseRedactor/workspaces', receipt.workspaceId);
  const config = join(root, '00_任务配置');
  const publication = join(fixture, 'publication');
  const expected = join(publication, 'versions', receipt.signingUi.releaseId);
  try {
    mkdirSync(join(config, 'versions'), { recursive: true });
    mkdirSync(expected, { recursive: true });
    writeFileSync(join(config, 'current.json'), JSON.stringify({ revision: 7 }));
    writeFileSync(join(config, 'versions/00000007.json'), JSON.stringify({ publishRoot: publication }));
    const guide = readFileSync(new URL('./next-step.md', import.meta.url), 'utf8');
    const command = guide.match(/```powershell\r?\n([\s\S]*?)\r?\n```/)[1];
    const prefix = '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)\n'
      + 'function Invoke-Item { param([string]$LiteralPath) Write-Output $LiteralPath }\n';
    const result = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', prefix + command],
      { env: { ...process.env, LOCALAPPDATA: fixture }, encoding: 'utf8', timeout: 15000 });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), expected);
  } finally {
    const resolved = realpathSync(fixture);
    assert.ok(resolved.startsWith(base + sep) && basename(resolved).startsWith('locator-fixture-'));
    rmSync(resolved, { recursive: true, force: false });
  }
});

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const ROOT = resolve(import.meta.dirname, '../..');
const READINESS = JSON.parse(readFileSync(resolve(ROOT, 'contracts/acceptance/wb08-candidate10-wp06-readiness.json'), 'utf8'));

test('Candidate 10 direct WB07 ZIP audit is bound to 5d13edfe..., has 7/7 notices, 1 unique PDFium, and 0 runtime cobble/mammoth', () => {
  const auditPath = resolve(ROOT, 'contracts/acceptance/wb07-candidate10-license-audit.json');
  assert.ok(existsSync(auditPath), 'wb07-candidate10-license-audit.json must exist');
  const audit = JSON.parse(readFileSync(auditPath, 'utf8'));

  assert.equal(audit.candidate.zipSha256, READINESS.candidate.zipSha256);
  assert.equal(audit.candidate.manifestSha256, READINESS.candidate.manifestSha256);
  assert.equal(audit.requiredNoticesCount, 7);
  assert.deepEqual(audit.uniquePdfiumSha256, ['42d87f68957d745ce9377dfb1d8d63691e19082a7ec29ff421d22779d3142b29']);
  const runtimeCobbleMammoth = audit.cobbleOrMammothEntries.filter(
    (e) => e.role === 'runtime' && !e.path.includes('cryptography/cobblestone') && !e.path.includes('bindings/_rust/cobblestone'),
  );
  assert.deepEqual(runtimeCobbleMammoth, []);
  assert.equal(audit.legalCounselSignOff, 'APPROVED');
  assert.equal(audit.signOff.signedBy, '李金海Kimhae');
  assert.equal(audit.signOff.date, '2026-11-27');
  assert.equal(audit.signOff.releaseDecision, 'APPROVED_FOR_EXTERNAL_RELEASE');
  assert.equal(audit.signOff.holdLifted, true);
});

test('MarkItDown SBOM and vulnerability-review match D1 33-package runtime-lock with zero mammoth/cobble', () => {
  const lock = JSON.parse(readFileSync(resolve(ROOT, 'references/markitdown/runtime-lock.json'), 'utf8'));
  const sbom = JSON.parse(readFileSync(resolve(ROOT, 'references/markitdown/sbom.cdx.json'), 'utf8'));
  const vuln = JSON.parse(readFileSync(resolve(ROOT, 'references/markitdown/vulnerability-review.json'), 'utf8'));

  assert.equal(lock.artifacts.length, 33);
  assert.equal(sbom.components.length, 33);
  assert.equal(vuln.packages.length, 33);
  for (const name of ['mammoth', 'cobble']) {
    assert.equal(sbom.components.some((c) => c.name === name), false, `SBOM must not list ${name}`);
    assert.equal(vuln.packages.some((p) => p.name === name), false, `vulnerability-review must not list ${name}`);
  }
});

test('WB09 Legal Counsel Sign-Off Packet exists and covers all 7 sign-off items for Candidate 10', () => {
  const packetPath = resolve(ROOT, 'docs/verification/WB09-候选10法务终签交付包-20261127.md');
  assert.ok(existsSync(packetPath), 'Legal counsel sign-off packet must exist');
  const text = readFileSync(packetPath, 'utf8');
  assert.match(text, /5d13edfe9fc1789c9bc58056e2fa23a5e5d4ea429a954f49a9c4ab77f447b6d6/);
  assert.match(text, /APPROVED FOR EXTERNAL RELEASE/);
  assert.match(text, /李金海Kimhae/);
  assert.match(text, /\[x\] 解除 HOLD，批准候选 10 对外发布/);
  assert.match(text, /PP-OCRv6_small_det/);
  assert.match(text, /msvcp140-\*\.dll/);
  assert.match(text, /OpenSSL 1\.1\.1/);
});

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const ROOT = resolve(import.meta.dirname, '../..');
const G2_DIR = resolve(ROOT, 'artifacts/WB-08/c04-candidate10-20261127-g2');
const READINESS = JSON.parse(readFileSync(resolve(ROOT, 'contracts/acceptance/wb08-candidate10-wp06-readiness.json'), 'utf8'));

test('Candidate 10 WP-06 Formal G (g2) authorization, once-lock, and receipt are present and bound to 5d13edfe...', () => {
  const authPath = resolve(G2_DIR, 'g-authorization.json');
  const oncePath = resolve(G2_DIR, 'g.once.json');
  const receiptPath = resolve(G2_DIR, 'execution/receipt.json');
  const eventsPath = resolve(G2_DIR, 'execution/events.jsonl');
  for (const p of [authPath, oncePath, receiptPath, eventsPath]) {
    assert.ok(existsSync(p), `Missing Formal G artifact: ${p}`);
  }

  const auth = JSON.parse(readFileSync(authPath, 'utf8'));
  const once = JSON.parse(readFileSync(oncePath, 'utf8'));
  const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));

  assert.equal(auth.gAllowed, true);
  assert.equal(auth.fullAllowed, false, 'Formal full must remain closed until separate user approval');
  assert.equal(auth.candidate.zipSha256, READINESS.candidate.zipSha256);
  assert.equal(auth.candidate.manifestSha256, READINESS.candidate.manifestSha256);

  assert.equal(once.generationId, 'c04-candidate10-20261127-g2');
  assert.deepEqual(once.starts, { init: 1, g: 1, full: 0 });

  assert.equal(receipt.status, 'FORMAL_G_PASSED');
  assert.equal(receipt.generationId, 'c04-candidate10-20261127-g2');
  assert.equal(receipt.installRoot, 'C:\\WB08C10\\中文安装\\CaseRedactor-Paddle');
  assert.equal(receipt.candidate.zipSha256, READINESS.candidate.zipSha256);
  assert.deepEqual(receipt.starts, { init: 1, g: 1, full: 0 });
  assert.ok(receipt.totalWallMs > 0 && receipt.totalWallMs <= receipt.limits.outerTimeoutMs);
});

test('Candidate 10 WP-06 Formal G (g2) proves OCR init (productionReady=true), all 4 formats, natural overlap, and zero lingering ACLs', () => {
  const receipt = JSON.parse(readFileSync(resolve(G2_DIR, 'execution/receipt.json'), 'utf8'));

  // OCR init
  assert.equal(receipt.mineru.exitCode, 0);
  assert.equal(receipt.mineru.result.engine, 'mineru');
  assert.equal(receipt.mineru.result.state, 'ready');
  assert.equal(receipt.mineru.result.productionReady, true);
  assert.equal(receipt.mineru.exitedFrame.exitCode, 0);
  assert.equal(receipt.mineru.exitedFrame.stderrBytes, 0);
  assert.equal(receipt.mineru.exitedFrame.treeReaped, true);
  assert.equal(receipt.mineru.cleanedFrame.runtimeAclRemoved, true);
  assert.equal(receipt.mineru.cleanedFrame.profileDeleted, true);
  assert.ok(receipt.mineru.workMs <= receipt.limits.ocrInitializeMs);
  assert.ok(receipt.mineru.cleanupMs <= receipt.limits.cleanupMs);

  // 4 ordinary formats
  assert.equal(receipt.ordinary.length, 4);
  const expectedFormats = ['ordinary-txt', 'ordinary-docx', 'ordinary-html', 'ordinary-pdf'];
  assert.deepEqual(receipt.ordinary.map((o) => o.role), expectedFormats);
  const sids = new Set([receipt.mineru.sid]);
  for (const job of receipt.ordinary) {
    assert.equal(job.exitCode, 0, `${job.role} host exitCode`);
    assert.equal(job.result?.output, 'document.md', `${job.role} output`);
    assert.ok(job.result?.bytes > 0, `${job.role} output bytes`);
    assert.equal(job.exitedFrame.exitCode, 0, `${job.role} worker exitCode`);
    assert.equal(job.exitedFrame.stderrBytes, 0, `${job.role} stderrBytes`);
    assert.equal(job.exitedFrame.treeReaped, true, `${job.role} treeReaped`);
    assert.equal(job.cleanedFrame.runtimeAclRemoved, true, `${job.role} runtimeAclRemoved`);
    assert.equal(job.cleanedFrame.profileDeleted, true, `${job.role} profileDeleted`);
    assert.ok(job.workMs <= receipt.limits.ordinaryConvertMs, `${job.role} workMs`);
    assert.ok(job.cleanupMs <= receipt.limits.cleanupMs, `${job.role} cleanupMs`);
    assert.ok(job.sid && !sids.has(job.sid), `${job.role} distinct AppContainer SID`);
    sids.add(job.sid);
  }
  assert.equal(sids.size, 5, '5 distinct AppContainer SIDs');

  // Natural overlap & clean teardown
  assert.equal(receipt.hasNaturalOverlapWithDistinctSids, true);
  assert.ok(receipt.overlaps.some((o) => o.overlapMs > 0 && o.distinctSid));
  assert.deepEqual(receipt.preAcl, { markitdown: 0, paddle: 0 });
  assert.deepEqual(receipt.postAcl, { markitdown: 0, paddle: 0 });
  assert.equal(receipt.recover.sidecar.exitCode, 0);
  assert.equal(receipt.recover.sidecar.frames[0].jobs, 0);
  assert.equal(receipt.recover.mineru.exitCode, 0);
  assert.equal(receipt.recover.mineru.frames[0].jobs, 0);
  assert.deepEqual(receipt.checks, {
    allOrdinaryPassed: true,
    mineruPassed: true,
    hasOverlap: true,
    cleanAfter: true,
    withinOuterTimeout: true,
  });
});

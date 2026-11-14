import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import test from 'node:test';

const root = new URL('../../artifacts/WB-08/r4-full-candidate-20261113/', import.meta.url);
const raw = p => readFileSync(new URL(p, root));
const json = p => JSON.parse(raw(p));
const summary = json('business-attempt-04-failure/diagnosis.json');

test('actual x64 guest files distinguish system runtimes from pinned bundled Torch dependencies', () => {
  const inv = json(summary.actualVmInventory);
  assert.equal(inv.machine, 'DESKTOP-NTBK127'); assert.equal(inv.is64BitProcess, true);
  assert.ok(inv.files.every(row => row.present)); assert.equal(inv.files.length, 6);
  assert.ok(inv.files.slice(0, 3).every(row => row.fileVersion === '14.36.32532.0'));
  assert.ok(inv.files.slice(4).every(row => row.fileVersion === '14.42.34438.0'));
  assert.equal(inv.files[3].sha256, '7871e7c40fb907c75ab8a26e8fd243d58c2664965b9a768adad348dc5b090f86');
});

test('ordinary limited-token Torch import locates the loader failure without consuming a business attempt', () => {
  const p = summary.ordinaryTokenControl, dir = p.slice(0, p.lastIndexOf('/') + 1), t = json(p);
  assert.equal(t.stage, 'import-torch'); assert.equal(t.boundDlls, 9);
  assert.deepEqual(t.token, { elevated: false, appContainer: false });
  assert.deepEqual(t.error, { kind: 'OSError', errno: 22, winerror: 1114, allowlistedLoaderDll: 'c10.dll' });
  for (const k of ['torchImported', 'modelRequested', 'ocrRequested', 'caseRequested']) assert.equal(t[k], false);
  const scheduler = json(dir + 'scheduler.json');
  assert.equal(scheduler.taskAbsent, true); assert.equal(scheduler.businessAttemptConsumed, false);
  assert.equal(json(dir + 'worker.json').exitCode, 2); assert.equal(raw(dir + 'stderr.bin').length, 0);
  assert.equal(createHash('sha256').update(raw(dir + 'r4_torch_import.py')).digest('hex'), json(dir + 'invocation.json').scriptSha256);
});

test('the same signed prerequisite is staged on the guest without changing system state or gate results', () => {
  const g = json(summary.packageReceipt), h = json('vc-prerequisite-review-20261114/host-receipt.json');
  assert.equal(g.sha256, h.sha256); assert.equal(g.bytes, 18863624);
  assert.equal(g.version, h.fileVersion); assert.equal(g.signatureStatus, 'Valid'); assert.equal(h.signatureStatus, 'Valid');
  assert.match(g.signer, /^CN=Microsoft Corporation,/u);
  assert.equal(g.installerExecuted, false); assert.equal(g.systemRuntimeChanged, false);
  assert.equal(summary.remaining, 1); assert.equal(summary.functionalAcceptance, false);
});

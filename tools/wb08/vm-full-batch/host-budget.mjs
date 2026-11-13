import assert from 'node:assert/strict';
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { SCOPE, UUID, sha256, parseJsonDocument, validateRunManifest, validateHostBudgetReceipt } from './policy.mjs';

// This module runs on the physical host. It never creates or consumes a guest marker.
export function plannedReceiptBytes(manifest) {
  assert.match(manifest.runId ?? '', UUID, 'RUN_ID');
  assert.equal(manifest.task, SCOPE.task, 'RUN_TASK');
  assert.equal(manifest.candidateZipSha256, SCOPE.candidateZipSha256, 'CANDIDATE_ZIP_SHA');
  assert.equal(manifest.scanSha256, SCOPE.scanSha256, 'SCAN_SHA');
  return Buffer.from(JSON.stringify({ schemaVersion: 1, task: SCOPE.task, runId: manifest.runId,
    candidateZipSha256: manifest.candidateZipSha256, scanSha256: manifest.scanSha256,
    consumedBeforeLaunch: true }, null, 2) + '\n');
}

function plainDirectory(path, allowMissingLeaf = false) {
  const absolute = resolve(path);
  let cursor = absolute;
  for (;;) {
    let stat;
    try { stat = lstatSync(cursor); }
    catch (error) {
      if (error.code !== 'ENOENT' || !allowMissingLeaf || cursor !== absolute) throw error;
    }
    if (stat) {
      assert.ok(!stat.isSymbolicLink(), 'HOST_BUDGET_REPARSE_OR_SYMLINK');
      assert.ok(stat.isDirectory(), 'HOST_BUDGET_DIRECTORY_REQUIRED');
    }
    const parent = dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return absolute;
}

function exclusiveDurableFile(path, bytes, collisionCode) {
  let handle;
  try { handle = openSync(path, 'wx', 0o600); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error(collisionCode, { cause: error });
    throw error;
  }
  try { writeFileSync(handle, bytes); fsyncSync(handle); }
  finally { closeSync(handle); }
}

export async function consumeAndSubmit({ manifestBytes, expectedManifestSha256, approval,
  ledgerRoot, receiptDirectory, hostMachine = process.env.COMPUTERNAME, seal, submit }) {
  assert.ok(typeof hostMachine === 'string' && hostMachine.length > 0
    && hostMachine.toUpperCase() !== SCOPE.identity.split('\\')[0].toUpperCase(), 'HOST_BUDGET_AUTHORITY_MUST_BE_OUTSIDE_VM');
  assert.equal(sha256(manifestBytes), expectedManifestSha256, 'APPROVED_MANIFEST_BYTES_CHANGED');
  const manifest = validateRunManifest(parseJsonDocument(manifestBytes));
  assert.equal(approval?.runId, manifest.runId, 'EXACT_RUN_APPROVAL_REQUIRED');
  assert.equal(approval?.manifestSha256, expectedManifestSha256, 'EXACT_MANIFEST_APPROVAL_REQUIRED');
  assert.equal(typeof seal, 'function', 'HOST_EVIDENCE_SEAL_REQUIRED');
  assert.equal(typeof submit, 'function', 'ONE_SUBMISSION_PORT_REQUIRED');
  const receiptBytes = plannedReceiptBytes(manifest), receiptSha256 = sha256(receiptBytes);
  validateHostBudgetReceipt(parseJsonDocument(receiptBytes), manifest);
  assert.equal(receiptSha256, manifest.hostBudgetReceiptSha256, 'PLANNED_RECEIPT_SHA_MISMATCH');
  const directory = plainDirectory(ledgerRoot, true);
  const outbox = plainDirectory(receiptDirectory);
  const ledgerPath = join(directory, `scan-${SCOPE.scanSha256}.once.json`);
  const receiptPath = join(outbox, `host-budget-${manifest.runId}.json`);
  if (existsSync(ledgerPath)) throw new Error('BUDGET_ALREADY_CONSUMED');
  assert.ok(!existsSync(receiptPath), 'HOST_RECEIPT_COLLISION_PRESERVED');
  if (!existsSync(directory)) mkdirSync(directory);
  plainDirectory(directory);
  const ledgerBytes = Buffer.from(JSON.stringify({ schemaVersion: 1, authority: 'OUTSIDE_VM_HOST',
    hostMachine, manifestSha256: expectedManifestSha256, receiptSha256,
    receipt: parseJsonDocument(receiptBytes) }, null, 2) + '\n');
  exclusiveDurableFile(ledgerPath, ledgerBytes, 'BUDGET_ALREADY_CONSUMED');
  // A partial write or any later failure remains consumed. There is deliberately no rollback/retry path.
  exclusiveDurableFile(receiptPath, receiptBytes, 'HOST_RECEIPT_COLLISION_PRESERVED');
  const state = { runId: manifest.runId, manifestSha256: expectedManifestSha256, ledgerPath,
    ledgerSha256: sha256(ledgerBytes), receiptPath, receiptSha256, consumed: true };
  const sealed = await seal(Object.freeze({ ...state }));
  assert.match(sealed?.commit ?? '', /^[a-f0-9]{40}$/u, 'LOCAL_EVIDENCE_COMMIT_REQUIRED');
  assert.equal(sealed.receiptSha256, receiptSha256, 'SEALED_RECEIPT_SHA_MISMATCH');
  assert.equal(sealed.ledgerSha256, state.ledgerSha256, 'SEALED_LEDGER_SHA_MISMATCH');
  assert.equal(sha256(readFileSync(ledgerPath)), state.ledgerSha256, 'CONSUMED_LEDGER_CHANGED');
  assert.equal(sha256(readFileSync(receiptPath)), receiptSha256, 'SEALED_RECEIPT_CHANGED');
  const result = await submit(Object.freeze({ ...state, sealedCommit: sealed.commit }));
  assert.equal(result?.accepted, true, 'SUBMISSION_NOT_ACCEPTED');
  return { ...state, sealedCommit: sealed.commit, submitted: true, result };
}

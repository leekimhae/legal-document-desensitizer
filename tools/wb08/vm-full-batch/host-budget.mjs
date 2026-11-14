import assert from 'node:assert/strict';
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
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
    consumedBeforeLaunch: true,
    ...(manifest.attemptLimit === 5 ? { attemptLimit: 5, attemptNumber: manifest.attemptNumber } : {}) }, null, 2) + '\n');
}

function ledgerName(attemptNumber = 1) {
  return `scan-${SCOPE.scanSha256}${attemptNumber === 1 ? '' : `.attempt-${String(attemptNumber).padStart(2, '0')}`}.once.json`;
}

function readPlainLedger(path) {
  const stat = lstatSync(path);
  assert.ok(stat.isFile() && !stat.isSymbolicLink(), 'PLAIN_HOST_LEDGER_REQUIRED');
  return readFileSync(path);
}

// Every ordinal belongs to the scan, never to a new UUID. The original single
// debit is the externally approved anchor and is never rewritten or upgraded.
function predecessorChain(directory, manifest, approval, hostMachine) {
  assert.equal(approval.attemptLimit, 5, 'FIVE_ATTEMPT_APPROVAL_REQUIRED');
  assert.match(approval.legacyLedgerSha256 ?? '', /^[a-f0-9]{64}$/u, 'LEGACY_LEDGER_SHA_REQUIRED');
  assert.match(approval.previousLedgerSha256 ?? '', /^[a-f0-9]{64}$/u, 'PREVIOUS_LEDGER_SHA_REQUIRED');
  const rows = [], runIds = new Set([manifest.runId]);
  for (let number = 1; number < manifest.attemptNumber; number++) {
    const path = join(directory, ledgerName(number));
    assert.ok(existsSync(path), 'PREVIOUS_HOST_LEDGER_REQUIRED');
    const bytes = readPlainLedger(path), digest = sha256(bytes), ledger = parseJsonDocument(bytes);
    assert.equal(ledger.schemaVersion, 1, 'HOST_LEDGER_SCHEMA');
    assert.equal(ledger.authority, 'OUTSIDE_VM_HOST', 'HOST_LEDGER_AUTHORITY');
    assert.equal(ledger.hostMachine, hostMachine, 'HOST_LEDGER_MACHINE');
    assert.match(ledger.manifestSha256 ?? '', /^[a-f0-9]{64}$/u, 'HOST_LEDGER_MANIFEST_SHA');
    const prior = ledger.receipt;
    assert.match(prior?.runId ?? '', UUID, 'HOST_LEDGER_RUN');
    assert.ok(!runIds.has(prior.runId), 'HOST_LEDGER_DUPLICATE_RUN'); runIds.add(prior.runId);
    if (number === 1) {
      assert.equal(digest, approval.legacyLedgerSha256, 'LEGACY_LEDGER_CHANGED');
      for (const key of ['attemptLimit', 'attemptNumber', 'legacyLedgerSha256', 'previousLedgerSha256']) {
        assert.equal(ledger[key], undefined, 'LEGACY_LEDGER_MUST_REMAIN_SINGLE');
      }
    } else {
      assert.equal(ledger.attemptLimit, 5, 'HOST_LEDGER_ATTEMPT_LIMIT');
      assert.equal(ledger.attemptNumber, number, 'HOST_LEDGER_ATTEMPT_NUMBER');
      assert.equal(ledger.legacyLedgerSha256, approval.legacyLedgerSha256, 'HOST_LEDGER_LEGACY_CHAIN');
      assert.equal(ledger.previousLedgerSha256, rows.at(-1).sha256, 'HOST_LEDGER_PREVIOUS_CHAIN');
    }
    const expected = { runId: prior.runId, candidateZipSha256: manifest.candidateZipSha256,
      scanSha256: manifest.scanSha256, ...(number === 1 ? {} : { attemptLimit: 5, attemptNumber: number }) };
    validateHostBudgetReceipt(prior, expected);
    assert.equal(ledger.receiptSha256, sha256(plannedReceiptBytes({ ...expected, task: SCOPE.task })), 'HOST_LEDGER_RECEIPT_SHA');
    rows.push({ path, sha256: digest });
  }
  assert.equal(rows.at(-1).sha256, approval.previousLedgerSha256, 'APPROVED_PREVIOUS_LEDGER_CHANGED');
  return rows;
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
  const fiveAttempts = manifest.attemptLimit === 5;
  assert.equal(approval?.runId, manifest.runId, 'EXACT_RUN_APPROVAL_REQUIRED');
  assert.equal(approval?.manifestSha256, expectedManifestSha256, 'EXACT_MANIFEST_APPROVAL_REQUIRED');
  assert.equal(typeof seal, 'function', 'HOST_EVIDENCE_SEAL_REQUIRED');
  assert.equal(typeof submit, 'function', 'ONE_SUBMISSION_PORT_REQUIRED');
  const receiptBytes = plannedReceiptBytes(manifest), receiptSha256 = sha256(receiptBytes);
  validateHostBudgetReceipt(parseJsonDocument(receiptBytes), manifest);
  assert.equal(receiptSha256, manifest.hostBudgetReceiptSha256, 'PLANNED_RECEIPT_SHA_MISMATCH');
  const directory = plainDirectory(ledgerRoot, true);
  const outbox = plainDirectory(receiptDirectory);
  const ledgerPath = join(directory, ledgerName(fiveAttempts ? manifest.attemptNumber : 1));
  const receiptPath = join(outbox, `host-budget-${manifest.runId}.json`);
  if (existsSync(ledgerPath)) throw new Error('BUDGET_ALREADY_CONSUMED');
  if (existsSync(directory)) {
    for (const name of readdirSync(directory).filter(name => name.startsWith(`scan-${SCOPE.scanSha256}.attempt-`))) {
      const number = [2, 3, 4, 5].find(n => name === ledgerName(n));
      assert.ok(fiveAttempts && number && number < manifest.attemptNumber, 'BUDGET_ALREADY_CONSUMED_OR_OUT_OF_ORDER');
    }
  }
  const predecessors = fiveAttempts ? predecessorChain(directory, manifest, approval, hostMachine) : [];
  if (!fiveAttempts) {
    assert.equal(approval.attemptLimit, undefined, 'LEGACY_APPROVAL_CANNOT_EXTEND_BUDGET');
    assert.equal(approval.legacyLedgerSha256, undefined, 'LEGACY_APPROVAL_CANNOT_EXTEND_BUDGET');
    assert.equal(approval.previousLedgerSha256, undefined, 'LEGACY_APPROVAL_CANNOT_EXTEND_BUDGET');
  }
  assert.ok(!existsSync(receiptPath), 'HOST_RECEIPT_COLLISION_PRESERVED');
  if (!existsSync(directory)) mkdirSync(directory);
  plainDirectory(directory);
  const ledgerBytes = Buffer.from(JSON.stringify({ schemaVersion: 1, authority: 'OUTSIDE_VM_HOST',
    hostMachine, manifestSha256: expectedManifestSha256, receiptSha256,
    receipt: parseJsonDocument(receiptBytes), ...(fiveAttempts ? { attemptLimit: 5, attemptNumber: manifest.attemptNumber,
      legacyLedgerSha256: approval.legacyLedgerSha256, previousLedgerSha256: predecessors.at(-1).sha256 } : {}) }, null, 2) + '\n');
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
  for (const row of predecessors) assert.equal(sha256(readPlainLedger(row.path)), row.sha256, 'PREVIOUS_HOST_LEDGER_CHANGED');
  const result = await submit(Object.freeze({ ...state, sealedCommit: sealed.commit }));
  assert.equal(result?.accepted, true, 'SUBMISSION_NOT_ACCEPTED');
  return { ...state, sealedCommit: sealed.commit, submitted: true, result };
}

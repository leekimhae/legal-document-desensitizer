// Fixed physical-host gate and local evidence seal. No CLI and no automatic
// budget consumption, queue write, guest request, launch or approval creation.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCOPE, UUID, sha256, parseJsonDocument, validateRunManifest } from './policy.mjs';

const REPOSITORY = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const ARCHIVE = 'artifacts/WB-08/r4-full-candidate-20261113/business-run';
const FILES = ['run-manifest.json', 'approval.json', 'user-approval-source.txt', 'admission-review.json', 'host-ledger.json', 'host-receipt.json'];
export const HOST = Object.freeze({ machine: 'LEE', identity: 'LEE\\29628',
  sid: 'S-1-5-21-236398971-2336516974-3509494105-1001', manufacturer: 'ASUS', board: 'PRIME Z790-P D4',
  ledgerRoot: 'C:\\VMs\\WB08-Acceptance-20261113\\guest-connection-session-20261113\\host-budget' });
export function assertPhysicalHost(facts) {
  for (const key of ['machine', 'identity', 'sid', 'manufacturer', 'board']) assert.equal(facts?.[key], HOST[key], 'PHYSICAL_HOST_' + key);
  return true;
}
export function assertHostBudgetPath(path) {
  assert.equal(path, HOST.ledgerRoot, 'EXACT_PHYSICAL_LEDGER_ROOT_REQUIRED');
  assert.ok(/^[A-Z]:\\/u.test(path) && !path.startsWith('\\\\') && win32.normalize(path) === path, 'LOCAL_CANONICAL_PATH_REQUIRED');
  return path;
}
function plainAncestors(path) {
  let cursor = resolve(path);
  for (;;) {
    const stat = lstatSync(cursor);
    assert.ok(stat.isDirectory() && !stat.isSymbolicLink(), 'PLAIN_DIRECTORY_ANCESTORS_REQUIRED');
    const parent = dirname(cursor); if (parent === cursor) return; cursor = parent;
  }
}
/** Internal mkdir ordering primitive; io exists only for a no-mutation fixture. */
export function ensurePlainDescendants(root, local, io = { lstatSync, mkdirSync }) {
  let current = resolve(root);
  for (const part of local.split('/')) {
    assert.ok(part && part !== '.' && part !== '..' && !/[\\:]/u.test(part), 'LOCAL_DIRECTORY_PART');
    current = join(current, part);
    let stat;
    try { stat = io.lstatSync(current); }
    catch (error) { if (error.code !== 'ENOENT') throw error; io.mkdirSync(current); stat = io.lstatSync(current); }
    assert.ok(stat.isDirectory() && !stat.isSymbolicLink(), 'PLAIN_DIRECTORY_REQUIRED');
  }
  return current;
}
export function validateApprovalBinding({ runId, manifestSha256, manifest, approval, review, userBytes }) {
  assert.match(runId ?? '', UUID); assert.match(manifestSha256 ?? '', /^[a-f0-9]{64}$/u);
  for (const record of [approval, review]) {
    assert.equal(record?.schemaVersion, 1, 'APPROVAL_OR_REVIEW_SCHEMA');
    assert.equal(record.runId, runId, 'EXACT_APPROVED_RUN_REQUIRED');
    assert.equal(record.manifestSha256, manifestSha256, 'EXACT_REVIEWED_MANIFEST_REQUIRED');
  }
  assert.equal(review.reviewed, true, 'MANIFEST_REVIEW_REQUIRED'); assert.equal(review.blockingFindings, 0, 'REVIEW_HAS_BLOCKERS');
  if (manifest?.attemptLimit === 5) {
    assert.equal(manifest.runId, runId, 'EXACT_APPROVAL_MANIFEST_RUN');
    assert.ok(Number.isSafeInteger(manifest.attemptNumber) && manifest.attemptNumber >= 2 && manifest.attemptNumber <= 5, 'APPROVAL_ATTEMPT_NUMBER');
    assert.equal(approval.decision, 'APPROVE_UP_TO_FIVE_IMPORT_PARSE', 'NEW_FIVE_ATTEMPT_APPROVAL_REQUIRED');
    assert.equal(approval.attemptLimit, 5, 'APPROVAL_FIVE_ATTEMPT_LIMIT');
    assert.match(approval.legacyLedgerSha256 ?? '', /^[a-f0-9]{64}$/u, 'APPROVAL_LEGACY_LEDGER_SHA');
    assert.match(approval.previousLedgerSha256 ?? '', /^[a-f0-9]{64}$/u, 'APPROVAL_PREVIOUS_LEDGER_SHA');
    if (manifest.attemptNumber === 2) assert.equal(approval.previousLedgerSha256, approval.legacyLedgerSha256, 'APPROVAL_SECOND_ATTEMPT_ANCHOR');
  } else {
    assert.equal(manifest?.attemptLimit, undefined, 'APPROVAL_MANIFEST_MODE');
    assert.equal(manifest?.attemptNumber, undefined, 'APPROVAL_MANIFEST_MODE');
    assert.equal(approval.decision, 'APPROVE_SINGLE_IMPORT_PARSE', 'NEW_SINGLE_RUN_APPROVAL_REQUIRED');
    assert.equal(approval.attemptLimit, undefined, 'LEGACY_APPROVAL_CANNOT_EXTEND_BUDGET');
    assert.equal(approval.legacyLedgerSha256, undefined, 'LEGACY_APPROVAL_CANNOT_EXTEND_BUDGET');
    assert.equal(approval.previousLedgerSha256, undefined, 'LEGACY_APPROVAL_CANNOT_EXTEND_BUDGET');
  }
  assert.equal(approval.origin, 'NEW_EXPLICIT_USER_APPROVAL', 'USER_ORIGIN_REQUIRED');
  assert.ok(typeof approval.sourceReference === 'string' && approval.sourceReference.trim().length > 0, 'USER_SOURCE_REFERENCE_REQUIRED');
  assert.ok(Buffer.isBuffer(userBytes) && userBytes.length > 0 && userBytes.length <= 1024 * 1024, 'USER_APPROVAL_ORIGINAL_BYTES_REQUIRED');
  assert.equal(sha256(userBytes), approval.sourceEvidenceSha256, 'USER_SOURCE_SHA_REQUIRED');
  // Bytes/reference preserve provenance; software cannot infer human intent.
  // Root must independently verify this is a genuine NEW user approval.
  return true;
}
export function readPhysicalHostFacts() {
  assert.equal(process.platform, 'win32', 'WINDOWS_PHYSICAL_HOST_REQUIRED');
  const script = `$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$id=[Security.Principal.WindowsIdentity]::GetCurrent();$key=[Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('HARDWARE\\DESCRIPTION\\System\\BIOS',$false);try{[ordered]@{machine=[Environment]::MachineName;identity=$id.Name;sid=$id.User.Value;manufacturer=$key.GetValue('SystemManufacturer');board=$key.GetValue('BaseBoardProduct')}|ConvertTo-Json -Compress}finally{if($key){$key.Dispose()};$id.Dispose()}`;
  const path = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
  const result = spawnSync(path, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { windowsHide: true, encoding: 'utf8', timeout: 30000, maxBuffer: 65536 });
  assert.equal(result.status, 0, 'HOST_FACTS_PROCESS_FAILED'); assert.equal(result.stderr, '', 'HOST_FACTS_STDERR');
  const facts = parseJsonDocument(result.stdout); assertPhysicalHost(facts); return facts;
}
function durableNew(path, bytes) {
  const fd = openSync(path, 'wx');
  try { writeFileSync(fd, bytes); fsyncSync(fd); } finally { closeSync(fd); }
}
/** Internal real-Git seal primitive; fixture tests use a separate tiny repo. */
export async function sealOwnedEvidence({ repository, runId, files }) {
  assert.match(runId ?? '', UUID, 'RUN_ID');
  assert.deepEqual(Object.keys(files).sort(), [...FILES].sort(), 'EXACT_OWNED_EVIDENCE_FILES');
  const originals = Object.fromEntries(FILES.map(name => { assert.ok(Buffer.isBuffer(files[name])); return [name, Buffer.from(files[name])]; }));
  const root = resolve(repository), parent = join(root, ARCHIVE), archive = join(parent, runId);
  plainAncestors(root); assert.ok(!existsSync(archive), 'ARCHIVE_ALREADY_EXISTS');
  ensurePlainDescendants(root, ARCHIVE); plainAncestors(parent);
  mkdirSync(archive); plainAncestors(archive);
  const paths = FILES.map(name => relative(root, join(archive, name)).replaceAll('\\', '/'));
  const git = args => execFileSync('git', ['-C', root, ...args], { maxBuffer: 16 * 1024 * 1024 });
  for (const [index, name] of FILES.entries()) {
    // Git must preserve approved source bytes, including CRLF/BOM. The fixed
    // production parent already has a tracked '* -text' attributes rule.
    assert.match(git(['check-attr', 'text', '--', paths[index]]).toString(), /: text: unset\s*$/u, 'RAW_GIT_ATTRIBUTES_REQUIRED');
    durableNew(join(archive, name), originals[name]);
  }
  git(['add', '--', ...paths]);
  git(['commit', '--only', '-m', 'Seal one consumed WB08 host run ' + runId, '--', ...paths]);
  const commit = git(['rev-parse', 'HEAD']).toString().trim(); assert.match(commit, /^[a-f0-9]{40}$/u);
  const blobs = FILES.map((name, index) => {
    const bytes = git(['show', commit + ':' + paths[index]]), expected = sha256(originals[name]);
    assert.equal(sha256(bytes), expected, 'COMMITTED_BLOB_DRIFT');
    assert.equal(sha256(readFileSync(join(archive, name))), expected, 'ARCHIVE_WORKTREE_DRIFT');
    return { path: paths[index], bytes: bytes.length, sha256: expected };
  });
  return { commit, blobs, ledgerSha256: sha256(originals['host-ledger.json']), receiptSha256: sha256(originals['host-receipt.json']) };
}
/** Prepare exact fixed ports for consumeAndSubmit; preparation consumes nothing.
 * There is deliberately no submission implementation until the separately
 * reviewed GUI wrapper/claim/ack transport is available and approved. */
export function prepareFixedHostIntegration({ manifestBytes, manifestSha256, approvalBytes, approvalSha256,
  userBytes, reviewBytes, reviewSha256 }) {
  const copies = Object.fromEntries(Object.entries({ manifestBytes, approvalBytes, userBytes, reviewBytes })
    .map(([key, value]) => [key, Buffer.from(value)]));
  assert.equal(sha256(copies.manifestBytes), manifestSha256, 'MANIFEST_SOURCE_SHA');
  assert.equal(sha256(copies.approvalBytes), approvalSha256, 'APPROVAL_SOURCE_SHA');
  assert.equal(sha256(copies.reviewBytes), reviewSha256, 'REVIEW_SOURCE_SHA');
  const manifest = validateRunManifest(parseJsonDocument(copies.manifestBytes));
  const approval = parseJsonDocument(copies.approvalBytes);
  validateApprovalBinding({ runId: manifest.runId, manifestSha256, manifest,
    approval, review: parseJsonDocument(copies.reviewBytes), userBytes: copies.userBytes });
  const facts = readPhysicalHostFacts(); assertHostBudgetPath(HOST.ledgerRoot); plainAncestors(HOST.ledgerRoot);
  return { manifestBytes: copies.manifestBytes, expectedManifestSha256: manifestSha256,
    approval: { runId: manifest.runId, manifestSha256,
      ...(manifest.attemptLimit === 5 ? { attemptLimit: 5, legacyLedgerSha256: approval.legacyLedgerSha256,
        previousLedgerSha256: approval.previousLedgerSha256 } : {}) },
    ledgerRoot: HOST.ledgerRoot, receiptDirectory: HOST.ledgerRoot,
    hostMachine: facts.machine,
    seal: state => {
      assert.equal(state.runId, manifest.runId); assert.equal(state.manifestSha256, manifestSha256);
      const suffix = manifest.attemptLimit === 5 ? `.attempt-${String(manifest.attemptNumber).padStart(2, '0')}` : '';
      assert.equal(state.ledgerPath, join(HOST.ledgerRoot, `scan-${SCOPE.scanSha256}${suffix}.once.json`));
      assert.equal(state.receiptPath, join(HOST.ledgerRoot, `host-budget-${manifest.runId}.json`));
      plainAncestors(HOST.ledgerRoot);
      const ledger = readFileSync(state.ledgerPath), receipt = readFileSync(state.receiptPath);
      assert.equal(sha256(ledger), state.ledgerSha256); assert.equal(sha256(receipt), state.receiptSha256);
      return sealOwnedEvidence({ repository: REPOSITORY, runId: manifest.runId, files: {
        'run-manifest.json': copies.manifestBytes, 'approval.json': copies.approvalBytes,
        'user-approval-source.txt': copies.userBytes, 'admission-review.json': copies.reviewBytes,
        'host-ledger.json': ledger, 'host-receipt.json': receipt } });
    } };
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const url = new URL('../../tools/wb08/vm-full-batch/host-adapter.mjs', import.meta.url);
const sha = value => createHash('sha256').update(value).digest('hex');
const facts = { machine: 'LEE', identity: 'LEE\\29628', sid: 'S-1-5-21-236398971-2336516974-3509494105-1001',
  manufacturer: 'ASUS', board: 'PRIME Z790-P D4' };
test('only the recorded physical LEE account and board satisfy host authority', async () => {
  const api = await import(url); assert.equal(api.assertPhysicalHost(facts), true);
  for (const key of Object.keys(facts)) assert.throws(() => api.assertPhysicalHost({ ...facts, [key]: 'OTHER' }));
  assert.throws(() => api.assertPhysicalHost({ ...facts, machine: 'DESKTOP-NTBK127' }));
  assert.throws(() => api.assertPhysicalHost({ ...facts, manufacturer: 'VMware, Inc.' }));
});
test('approval must bind the exact reviewed manifest and original new user approval evidence', async () => {
  const { validateApprovalBinding } = await import(url);
  const manifestSha256 = 'a'.repeat(64), runId = '00000000-0000-4000-8000-000000000081';
  const userBytes = Buffer.from('Fixture only: explicit approval of this manifest.');
  const review = { schemaVersion: 1, runId, manifestSha256, reviewed: true, blockingFindings: 0 };
  const approval = { schemaVersion: 1, runId, manifestSha256, decision: 'APPROVE_SINGLE_IMPORT_PARSE',
    origin: 'NEW_EXPLICIT_USER_APPROVAL', sourceEvidenceSha256: sha(userBytes), sourceReference: 'fixture-only-message' };
  assert.equal(validateApprovalBinding({ runId, manifestSha256, approval, review, userBytes }), true);
  for (const change of [a => { a.origin = 'TOOL'; }, a => { a.manifestSha256 = 'b'.repeat(64); },
    a => { a.runId = 'wrong'; }, a => { a.decision = 'RETRY'; }, a => { a.sourceEvidenceSha256 = 'f'.repeat(64); },
    a => { delete a.sourceReference; }]) {
    const bad = structuredClone(approval); change(bad);
    assert.throws(() => validateApprovalBinding({ runId, manifestSha256, approval: bad, review, userBytes }));
  }
  assert.throws(() => validateApprovalBinding({ runId, manifestSha256, approval, review: { ...review, reviewed: false }, userBytes }));
  assert.throws(() => validateApprovalBinding({ runId, manifestSha256, approval, review, userBytes: Buffer.alloc(0) }));
});
test('host archive paths reject traversal, UNC, aliases and arbitrary ledger roots', async () => {
  const { assertHostBudgetPath } = await import(url);
  const good = 'C:\\VMs\\WB08-Acceptance-20261113\\guest-connection-session-20261113\\host-budget';
  assert.equal(assertHostBudgetPath(good), good);
  for (const bad of ['\\\\server\\share\\host-budget', 'C:host-budget', good+'\\..', good+'-other', '\\\\?\\'+good]) {
    assert.throws(() => assertHostBudgetPath(bad));
  }
});

test('five-attempt approval preserves original user provenance and cannot upgrade a legacy manifest', async () => {
  const { validateApprovalBinding } = await import(url);
  const runId = '00000000-0000-4000-8000-000000000082', manifestSha256 = 'a'.repeat(64);
  const manifest = { runId, attemptLimit: 5, attemptNumber: 2 };
  const userBytes = Buffer.from('Fixture only: continue within five total attempts.');
  const review = { schemaVersion: 1, runId, manifestSha256, reviewed: true, blockingFindings: 0 };
  const approval = { schemaVersion: 1, runId, manifestSha256, decision: 'APPROVE_UP_TO_FIVE_IMPORT_PARSE',
    origin: 'NEW_EXPLICIT_USER_APPROVAL', sourceReference: 'fixture message', sourceEvidenceSha256: sha(userBytes),
    attemptLimit: 5, legacyLedgerSha256: 'b'.repeat(64), previousLedgerSha256: 'b'.repeat(64) };
  const input = { runId, manifestSha256, manifest, approval, review, userBytes };
  assert.equal(validateApprovalBinding(input), true);
  for (const patch of [{ attemptLimit: 1 }, { legacyLedgerSha256: undefined }, { previousLedgerSha256: undefined },
    { previousLedgerSha256: 'c'.repeat(64) }, { origin: 'TOOL' },
    { sourceEvidenceSha256: 'f'.repeat(64) }, { decision: 'APPROVE_SINGLE_IMPORT_PARSE' }, { runId: 'wrong' }]) {
    assert.throws(() => validateApprovalBinding({ ...input, approval: { ...approval, ...patch } }));
  }
  for (const bad of [undefined, { runId }, { ...manifest, attemptNumber: 6 }, { ...manifest, runId: 'wrong' }]) {
    assert.throws(() => validateApprovalBinding({ ...input, manifest: bad }));
  }
  assert.throws(() => validateApprovalBinding({ ...input, manifest: { runId },
    approval: { ...approval, decision: 'APPROVE_SINGLE_IMPORT_PARSE' } }));
});
test('seal commits only owned original bytes and independently hashes every git blob', async () => {
  const { sealOwnedEvidence } = await import(url);
  const parent = resolve('.task-work'); mkdirSync(parent, { recursive: true });
  const repository = mkdtempSync(join(parent, 'wb08-host-seal-'));
  const git = args => execFileSync('git', ['-C', repository, ...args], { encoding: 'utf8' }).trim();
  git(['init', '--quiet']); git(['config', 'user.name', 'WB08 fixture']); git(['config', 'user.email', 'fixture@invalid.test']);
  writeFileSync(join(repository, '.gitattributes'), '* -text\n');
  writeFileSync(join(repository, 'unrelated.txt'), 'preserve other staged evidence'); git(['add', 'unrelated.txt']);
  const runId = '00000000-0000-4000-8000-000000000081';
  const files = { 'run-manifest.json': Buffer.from('{"fixture":true}\n'), 'approval.json': Buffer.from('{}\n'),
    'user-approval-source.txt': Buffer.from('fixture only\r\n'), 'admission-review.json': Buffer.from('{}\n'),
    'host-ledger.json': Buffer.from('{"consumed":true}\n'), 'host-receipt.json': Buffer.from('{}\n') };
  const result = await sealOwnedEvidence({ repository, runId, files });
  assert.match(result.commit, /^[a-f0-9]{40}$/u); assert.equal(result.blobs.length, 6);
  assert.deepEqual(git(['show', '--format=', '--name-only', result.commit]).split('\n').filter(Boolean).sort(), result.blobs.map(x => x.path).sort());
  assert.match(git(['diff', '--cached', '--name-only']), /unrelated\.txt/u);
  for (const row of result.blobs) {
    const bytes = execFileSync('git', ['-C', repository, 'show', result.commit+':'+row.path]);
    assert.equal(sha(bytes), row.sha256); assert.deepEqual(bytes, files[row.path.split('/').at(-1)]);
    assert.equal(sha(readFileSync(join(repository,row.path))), row.sha256);
  }
  await assert.rejects(sealOwnedEvidence({ repository, runId, files }), /ARCHIVE_ALREADY_EXISTS/u);
  assert.equal(existsSync(join(repository, 'artifacts/WB-08/r4-full-candidate-20261113/business-run', runId)), true);
});
test('seal refuses unknown file names and traversal without touching its proposed archive', async () => {
  const { sealOwnedEvidence } = await import(url);
  const parent = resolve('.task-work'); mkdirSync(parent, { recursive: true });
  const repository = mkdtempSync(join(parent, 'wb08-host-invalid-'));
  await assert.rejects(sealOwnedEvidence({ repository, runId: '../foreign', files: {} }));
  await assert.rejects(sealOwnedEvidence({ repository, runId: '00000000-0000-4000-8000-000000000081', files: { 'EXTRA': Buffer.alloc(0) } }));
  assert.equal(existsSync(join(repository,'artifacts')), false);
});
test('a redirected archive ancestor is rejected before any directories are created in its destination', async () => {
  const { ensurePlainDescendants } = await import(url);
  const mutations = [], root = resolve('.task-work/fake-plain-root');
  const io = { lstatSync: path => ({ isDirectory: () => true, isSymbolicLink: () => path === join(root, 'artifacts') }),
    mkdirSync: path => { mutations.push(path); } };
  assert.throws(() => ensurePlainDescendants(root, 'artifacts/WB-08/final', io), /PLAIN_DIRECTORY_REQUIRED/u);
  assert.deepEqual(mutations, [], 'Checking a reparse ancestor cannot itself create foreign directories');
});
test('actual read-only PS5 host facts match the fixed LEE authority', { skip: process.platform !== 'win32' || process.env.COMPUTERNAME !== 'LEE' }, async () => {
  const { readPhysicalHostFacts, assertPhysicalHost } = await import(url);
  assert.equal(assertPhysicalHost(readPhysicalHostFacts()), true);
});

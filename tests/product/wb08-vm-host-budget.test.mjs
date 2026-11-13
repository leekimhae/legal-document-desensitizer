import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { SCOPE, OWN_FILES, MATERIALS } from '../../tools/wb08/vm-full-batch/policy.mjs';

const moduleUrl = new URL('../../tools/wb08/vm-full-batch/host-budget.mjs', import.meta.url);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
async function component() {
  assert.ok(existsSync(moduleUrl), 'Missing host budget consumer');
  return import(moduleUrl);
}
function fixture(t, runId = uuid(81)) {
  const parent = resolve(tmpdir());
  const root = mkdtempSync(join(parent, 'wb08-host-budget-'));
  t.after(() => {
    const child = relative(parent, resolve(root));
    assert.ok(child.startsWith('wb08-host-budget-') && !child.includes('..'));
    rmSync(root, { recursive: true, force: true });
  });
  const receipt = { schemaVersion: 1, task: SCOPE.task, runId,
    candidateZipSha256: SCOPE.candidateZipSha256, scanSha256: SCOPE.scanSha256, consumedBeforeLaunch: true };
  const receiptBytes = Buffer.from(JSON.stringify(receipt, null, 2) + '\n');
  const manifest = { schemaVersion: 1, task: SCOPE.task, runId, sourceCommit: SCOPE.sourceCommit,
    candidateZipSha256: SCOPE.candidateZipSha256, softwareManifestSha256: SCOPE.softwareManifestSha256,
    scanSha256: SCOPE.scanSha256, attemptBudget: 1, phase: 'import-parse-only',
    inputs: MATERIALS.map(row => ({ ...row })),
    hostBudgetReceiptPath: 'C:\\proof\\host-budget.json', hostBudgetReceiptSha256: digest(receiptBytes),
    deadlines: { startupMs: 1000, actionMs: 1000, positiveBatchMs: 10000, negativeBatchMs: 10000, shutdownMs: 1000 },
    driverFiles: Object.fromEntries(OWN_FILES.map(name => [name, 'a'.repeat(64)])),
    prerequisites: { selfcheck: { path: 'C:\\proof\\selfcheck.json', sha256: 'a'.repeat(64) },
      network: { path: 'C:\\proof\\network.json', sha256: 'b'.repeat(64), declaredStatus: 'NETWORK_UNVERIFIED' } } };
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
  const ledgerRoot = join(root, 'ledger'), receiptDirectory = join(root, 'outbox');
  mkdirSync(receiptDirectory);
  const input = { manifestBytes, expectedManifestSha256: digest(manifestBytes), ledgerRoot, receiptDirectory,
    hostMachine: 'TEST-HOST', approval: { runId, manifestSha256: digest(manifestBytes) } };
  return { root, receipt, receiptBytes, input };
}
const goodSeal = async state => ({ commit: '1'.repeat(40), receiptSha256: state.receiptSha256, ledgerSha256: state.ledgerSha256 });

test('unapproved or changed manifest never consumes a host budget or submits', async t => {
  const { consumeAndSubmit } = await component();
  for (const mutate of [x => delete x.approval, x => x.approval.runId = uuid(82),
    x => x.approval.manifestSha256 = 'f'.repeat(64), x => x.expectedManifestSha256 = 'f'.repeat(64)]) {
    const { input } = fixture(t); mutate(input);
    await assert.rejects(consumeAndSubmit({ ...input, seal: goodSeal, submit: async () => assert.fail('unapproved submit') }));
    assert.equal(existsSync(input.ledgerRoot), false);
  }
});

test('approved launch durably consumes before seal and submits only the sealed receipt', async t => {
  const { consumeAndSubmit } = await component();
  const { input, receipt } = fixture(t); const order = [];
  const result = await consumeAndSubmit({ ...input,
    seal: async state => {
      order.push('seal');
      const ledger = JSON.parse(readFileSync(state.ledgerPath, 'utf8'));
      assert.deepEqual(ledger.receipt, receipt);
      assert.equal(ledger.manifestSha256, input.expectedManifestSha256);
      assert.deepEqual(JSON.parse(readFileSync(state.receiptPath, 'utf8')), receipt);
      return goodSeal(state);
    },
    submit: async state => { order.push('submit'); assert.equal(state.sealedCommit, '1'.repeat(40)); return { accepted: true }; },
  });
  assert.deepEqual(order, ['seal', 'submit']);
  assert.equal(result.consumed, true);
  assert.equal(result.submitted, true);
});

test('a consumed scan cannot launch again even with a different run ID', async t => {
  const { consumeAndSubmit } = await component();
  const first = fixture(t), second = fixture(t, uuid(82));
  await consumeAndSubmit({ ...first.input, seal: goodSeal, submit: async () => ({ accepted: true }) });
  await assert.rejects(consumeAndSubmit({ ...second.input, ledgerRoot: first.input.ledgerRoot,
    seal: goodSeal, submit: async () => assert.fail('replayed scan') }), /BUDGET_ALREADY_CONSUMED/u);
});

test('seal or submission failure preserves the consumed marker instead of retrying', async t => {
  const { consumeAndSubmit } = await component();
  for (const stage of ['seal', 'submit']) {
    const { input } = fixture(t);
    await assert.rejects(consumeAndSubmit({ ...input,
      seal: stage === 'seal' ? async () => { throw new Error('SEAL_FAILED'); } : goodSeal,
      submit: async () => { throw new Error('SUBMISSION_FAILED'); },
    }));
    assert.ok(existsSync(join(input.ledgerRoot, `scan-${SCOPE.scanSha256}.once.json`)));
    await assert.rejects(consumeAndSubmit({ ...input, seal: goodSeal, submit: async () => assert.fail('retry') }), /BUDGET_ALREADY_CONSUMED/u);
  }
});

test('a resolved transport rejection is not a successful submission and cannot replenish the budget', async t => {
  const { consumeAndSubmit } = await component();
  for (const reply of [{ accepted: false }, { ok: false }, null]) {
    const { input } = fixture(t);
    await assert.rejects(consumeAndSubmit({ ...input, seal: goodSeal, submit: async () => reply }), /SUBMISSION_NOT_ACCEPTED/u);
    assert.ok(existsSync(join(input.ledgerRoot, `scan-${SCOPE.scanSha256}.once.json`)));
  }
});

test('an unbound seal or receipt tampering never submits and keeps the reservation', async t => {
  const { consumeAndSubmit } = await component();
  for (const mode of ['wrong-digest', 'tamper']) {
    const { input } = fixture(t);
    await assert.rejects(consumeAndSubmit({ ...input,
      seal: async state => {
        if (mode === 'tamper') writeFileSync(state.receiptPath, '{}\n');
        return { commit: '1'.repeat(40), receiptSha256: mode === 'wrong-digest' ? 'f'.repeat(64) : state.receiptSha256, ledgerSha256: state.ledgerSha256 };
      }, submit: async () => assert.fail('unsealed submit'),
    }));
    assert.ok(existsSync(join(input.ledgerRoot, `scan-${SCOPE.scanSha256}.once.json`)));
  }
});

test('a redirected ledger parent cannot move the budget into a rollbackable location', async t => {
  const { consumeAndSubmit } = await component();
  const { root, input } = fixture(t), real = join(root, 'real'); mkdirSync(real);
  const alias = join(root, 'alias'); symlinkSync(real, alias, 'junction');
  await assert.rejects(consumeAndSubmit({ ...input, ledgerRoot: join(alias, 'ledger'),
    seal: goodSeal, submit: async () => assert.fail('alias submit') }), /REPARSE|SYMLINK/u);
  assert.equal(existsSync(join(real, 'ledger')), false);
});

test('the guest machine cannot impersonate the outside-VM budget authority', async t => {
  const { consumeAndSubmit } = await component();
  const { input } = fixture(t);
  await assert.rejects(consumeAndSubmit({ ...input, hostMachine: SCOPE.identity.split('\\')[0],
    seal: goodSeal, submit: async () => assert.fail('guest budget authority') }), /OUTSIDE_VM/u);
  assert.equal(existsSync(input.ledgerRoot), false);
});

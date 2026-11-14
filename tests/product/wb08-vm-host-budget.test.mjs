import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { SCOPE, OWN_FILES, MATERIALS, PREREQUISITES } from '../../tools/wb08/vm-full-batch/policy.mjs';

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
    prerequisites: { ...structuredClone(PREREQUISITES),
      network: { path: 'C:\\proof\\network.json', sha256: 'b'.repeat(64), declaredStatus: 'NETWORK_UNVERIFIED' } } };
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
  const ledgerRoot = join(root, 'ledger'), receiptDirectory = join(root, 'outbox');
  mkdirSync(receiptDirectory);
  const input = { manifestBytes, expectedManifestSha256: digest(manifestBytes), ledgerRoot, receiptDirectory,
    hostMachine: 'TEST-HOST', approval: { runId, manifestSha256: digest(manifestBytes) } };
  return { root, receipt, receiptBytes, input };
}
const goodSeal = async state => ({ commit: '1'.repeat(40), receiptSha256: state.receiptSha256, ledgerSha256: state.ledgerSha256 });
const ledgerName = n => `scan-${SCOPE.scanSha256}${n === 1 ? '' : `.attempt-${String(n).padStart(2, '0')}`}.once.json`;
function retestInput(first, attemptNumber, runId = uuid(100 + attemptNumber)) {
  const manifest = { ...JSON.parse(first.manifestBytes), runId, attemptLimit: 5, attemptNumber };
  const receipt = { schemaVersion: 1, task: SCOPE.task, runId,
    candidateZipSha256: SCOPE.candidateZipSha256, scanSha256: SCOPE.scanSha256,
    consumedBeforeLaunch: true, attemptLimit: 5, attemptNumber };
  manifest.hostBudgetReceiptSha256 = digest(Buffer.from(JSON.stringify(receipt, null, 2) + '\n'));
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
  return { ...first, manifestBytes, expectedManifestSha256: digest(manifestBytes),
    approval: { runId, manifestSha256: digest(manifestBytes), attemptLimit: 5,
      legacyLedgerSha256: digest(readFileSync(join(first.ledgerRoot, ledgerName(1)))),
      previousLedgerSha256: existsSync(join(first.ledgerRoot, ledgerName(attemptNumber - 1)))
        ? digest(readFileSync(join(first.ledgerRoot, ledgerName(attemptNumber - 1)))) : 'f'.repeat(64) } };
}
async function consumedFixture(t) {
  const { consumeAndSubmit } = await component(), { input } = fixture(t);
  await consumeAndSubmit({ ...input, seal: goodSeal, submit: async () => ({ accepted: true }) });
  return input;
}

test('five-attempt receipts bind limit and ordinal while legacy bytes remain identical', async t => {
  const { plannedReceiptBytes } = await component(), first = await consumedFixture(t);
  const input = retestInput(first, 2), manifest = JSON.parse(input.manifestBytes);
  assert.equal(digest(plannedReceiptBytes(manifest)), manifest.hostBudgetReceiptSha256);
  const legacy = fixture(t);
  assert.deepEqual(plannedReceiptBytes(JSON.parse(legacy.input.manifestBytes)), legacy.receiptBytes);
});

test('five total attempts include the immutable legacy debit and new UUIDs cannot replenish them', async t => {
  const { consumeAndSubmit } = await component(), first = await consumedFixture(t);
  const original = readFileSync(join(first.ledgerRoot, ledgerName(1))); let previousSha = digest(original);
  for (let n = 2; n <= 5; n++) {
    const input = retestInput(first, n);
    const result = await consumeAndSubmit({ ...input, seal: goodSeal, submit: async () => ({ accepted: true }) });
    assert.equal(result.ledgerPath, join(first.ledgerRoot, ledgerName(n)));
    const ledger = JSON.parse(readFileSync(result.ledgerPath));
    assert.equal(ledger.attemptLimit, 5); assert.equal(ledger.attemptNumber, n);
    assert.equal(ledger.legacyLedgerSha256, digest(original));
    assert.equal(ledger.previousLedgerSha256, previousSha); previousSha = result.ledgerSha256;
    assert.deepEqual(readFileSync(join(first.ledgerRoot, ledgerName(1))), original);
  }
  for (const n of [2, 5, 6]) {
    await assert.rejects(consumeAndSubmit({ ...retestInput(first, n, uuid(200 + n)), seal: goodSeal,
      submit: async () => assert.fail('sixth debit or replay') }));
  }
  assert.equal(readdirSync(first.ledgerRoot).length, 5);
});

test('five-attempt mode requires explicit extension and an exact immutable legacy anchor', async t => {
  const { consumeAndSubmit } = await component();
  for (const mutation of [x => delete x.approval.attemptLimit, x => x.approval.attemptLimit = 6,
    x => delete x.approval.legacyLedgerSha256, x => x.approval.legacyLedgerSha256 = 'f'.repeat(64),
    x => delete x.approval.previousLedgerSha256, x => x.approval.previousLedgerSha256 = 'f'.repeat(64)]) {
    const first = await consumedFixture(t), input = retestInput(first, 2); mutation(input);
    await assert.rejects(consumeAndSubmit({ ...input, seal: goodSeal, submit: async () => assert.fail('unapproved extension') }));
    assert.equal(existsSync(join(first.ledgerRoot, ledgerName(2))), false);
  }
});

test('concurrent fixture contenders reserve the same ordinal only once', async t => {
  const { consumeAndSubmit } = await component(), first = await consumedFixture(t); let submits = 0;
  const results = await Promise.allSettled([uuid(102), uuid(202)].map(runId => consumeAndSubmit({
    ...retestInput(first, 2, runId), seal: async state => { await new Promise(resolve => setImmediate(resolve)); return goodSeal(state); },
    submit: async () => { submits++; return { accepted: true }; } })));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(results.filter(r => r.status === 'rejected').length, 1); assert.equal(submits, 1);
  assert.equal(readdirSync(first.ledgerRoot).length, 2);
});

test('separate host fixture processes cannot double consume a fixed ordinal', async t => {
  const first = await consumedFixture(t), execute = promisify(execFile);
  const script = `const { consumeAndSubmit } = await import(${JSON.stringify(moduleUrl.href)});
    const input = JSON.parse(process.argv[1]); input.manifestBytes = Buffer.from(input.manifestBytes, 'base64');
    try { await consumeAndSubmit({ ...input,
      seal: async state => ({ commit: '1'.repeat(40), ledgerSha256: state.ledgerSha256, receiptSha256: state.receiptSha256 }),
      submit: async () => ({ accepted: true }) }); process.stdout.write('CONSUMED'); }
    catch (error) { if (!/BUDGET_ALREADY_CONSUMED/.test(error.message)) throw error; process.stdout.write('REFUSED'); }`;
  const outcomes = await Promise.all([uuid(402), uuid(502)].map(runId => {
    const input = retestInput(first, 2, runId);
    return execute(process.execPath, ['--input-type=module', '-e', script,
      JSON.stringify({ ...input, manifestBytes: input.manifestBytes.toString('base64') })], { windowsHide: true, timeout: 15000 });
  }));
  assert.deepEqual(outcomes.map(row => row.stdout).sort(), ['CONSUMED', 'REFUSED']);
  assert.equal(readdirSync(first.ledgerRoot).length, 2);
});

test('failed seal and failed submission permanently consume their numbered slot', async t => {
  const { consumeAndSubmit } = await component();
  for (const stage of ['seal', 'submit']) {
    const first = await consumedFixture(t), input = retestInput(first, 2);
    await assert.rejects(consumeAndSubmit({ ...input,
      seal: stage === 'seal' ? async () => { throw Error('fixture seal'); } : goodSeal,
      submit: async () => { throw Error('fixture submit'); } }));
    assert.equal(existsSync(join(first.ledgerRoot, ledgerName(2))), true);
    await assert.rejects(consumeAndSubmit({ ...retestInput(first, 2, uuid(302)), seal: goodSeal, submit: async () => assert.fail('slot retry') }));
    await consumeAndSubmit({ ...retestInput(first, 3), seal: goodSeal, submit: async () => ({ accepted: true }) });
  }
});

test('gaps, duplicate runs, ledger drift and foreign ledger identities cannot extend the budget', async t => {
  const { consumeAndSubmit } = await component();
  const mutations = [ledger => ledger.hostMachine = 'FOREIGN', ledger => ledger.authority = 'GUEST',
    ledger => ledger.receipt.scanSha256 = 'f'.repeat(64), ledger => ledger.receipt.candidateZipSha256 = 'f'.repeat(64),
    ledger => ledger.attemptNumber = 4, ledger => ledger.attemptLimit = 6,
    ledger => ledger.previousLedgerSha256 = 'f'.repeat(64), ledger => ledger.legacyLedgerSha256 = 'f'.repeat(64),
    ledger => ledger.receiptSha256 = 'f'.repeat(64), ledger => ledger.manifestSha256 = 'bad'];
  for (const mutate of mutations) {
    const first = await consumedFixture(t);
    const second = await consumeAndSubmit({ ...retestInput(first, 2), seal: goodSeal, submit: async () => ({ accepted: true }) });
    const ledger = JSON.parse(readFileSync(second.ledgerPath)); mutate(ledger); writeFileSync(second.ledgerPath, JSON.stringify(ledger));
    await assert.rejects(consumeAndSubmit({ ...retestInput(first, 3), seal: goodSeal, submit: async () => assert.fail('bad predecessor') }));
    assert.equal(existsSync(join(first.ledgerRoot, ledgerName(3))), false);
  }
  const first = await consumedFixture(t);
  for (const input of [retestInput(first, 3), retestInput(first, 2, uuid(81))]) {
    await assert.rejects(consumeAndSubmit({ ...input, seal: goodSeal, submit: async () => assert.fail('gap or reused run') }));
  }
});

test('predecessor mutation during sealing rejects submission and preserves the new debit', async t => {
  const { consumeAndSubmit } = await component(), first = await consumedFixture(t);
  await assert.rejects(consumeAndSubmit({ ...retestInput(first, 2), seal: async state => {
    writeFileSync(join(first.ledgerRoot, ledgerName(1)), '{}\n'); return goodSeal(state);
  }, submit: async () => assert.fail('changed chain') }));
  assert.equal(existsSync(join(first.ledgerRoot, ledgerName(2))), true);
});

test('missing legacy and tampered older chain records cannot be bypassed with a fresh run', async t => {
  const { consumeAndSubmit } = await component();
  const first = await consumedFixture(t), secondInput = retestInput(first, 2);
  unlinkSync(join(first.ledgerRoot, ledgerName(1)));
  await assert.rejects(consumeAndSubmit({ ...secondInput, seal: goodSeal, submit: async () => assert.fail('missing legacy') }), /PREVIOUS_HOST_LEDGER_REQUIRED/u);
  const chain = await consumedFixture(t);
  for (const number of [2, 3]) await consumeAndSubmit({ ...retestInput(chain, number), seal: goodSeal, submit: async () => ({ accepted: true }) });
  const secondPath = join(chain.ledgerRoot, ledgerName(2)), ledger = JSON.parse(readFileSync(secondPath));
  ledger.manifestSha256 = 'f'.repeat(64); writeFileSync(secondPath, JSON.stringify(ledger, null, 2) + '\n');
  await assert.rejects(consumeAndSubmit({ ...retestInput(chain, 4), seal: goodSeal, submit: async () => assert.fail('drifted history') }), /HOST_LEDGER_PREVIOUS_CHAIN/u);
  unlinkSync(secondPath);
  await assert.rejects(consumeAndSubmit({ ...retestInput(chain, 4), seal: goodSeal, submit: async () => assert.fail('missing debit') }), /PREVIOUS_HOST_LEDGER_REQUIRED/u);
  assert.equal(existsSync(join(chain.ledgerRoot, ledgerName(4))), false);
});

test('the sealed predecessor approval anchor detects self-consistent changes to the latest ledger', async t => {
  const { consumeAndSubmit } = await component();
  for (const mutate of [ledger => ledger.manifestSha256 = 'f'.repeat(64), ledger => ledger.extra = true]) {
    const first = await consumedFixture(t);
    const second = await consumeAndSubmit({ ...retestInput(first, 2), seal: goodSeal, submit: async () => ({ accepted: true }) });
    const input = retestInput(first, 3), ledger = JSON.parse(readFileSync(second.ledgerPath));
    mutate(ledger); writeFileSync(second.ledgerPath, JSON.stringify(ledger, null, 2) + '\n');
    await assert.rejects(consumeAndSubmit({ ...input, seal: goodSeal, submit: async () => assert.fail('unapproved predecessor bytes') }), /APPROVED_PREVIOUS_LEDGER_CHANGED/u);
    assert.equal(existsSync(join(first.ledgerRoot, ledgerName(3))), false);
  }
});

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

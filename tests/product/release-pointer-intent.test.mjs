import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { openReleasePointerIntent, pointerBytes, settleReleasePointerRecovery }
  from '../../desktop/electron/release/release-pointer-intent.ts';
import { publicationLogPaths } from '../../desktop/electron/paths/publisher-paths.ts';
import { ledgerPath } from '../../desktop/electron/case/commit-store.ts';
import { parseLedger } from '../../desktop/electron/case/idempotency-ledger.ts';
import { releaseIntentFixture } from './helpers/release-intent-fixture.mjs';
import { createCaseController } from '../../desktop/electron/case/case-controller.ts';
import { CaseSessionRegistry } from '../../desktop/electron/case/session-registry.ts';

const request = () => ({ protocolVersion: 1, requestId: randomUUID(),
  action: 'release.publish', workspaceId: 'case-a', releaseId: randomUUID(),
  planDigest: 'a'.repeat(64), expectedPreviewDigest: 'b'.repeat(64),
  reviewer: '律师', clientToken: randomUUID() });
const current = input => ({ releaseId: input.releaseId, manifestSha256: 'c'.repeat(64) });
const open = (f, input) => openReleasePointerIntent(f.broker, f.store, input);
const start = (intent, input) => intent.begin({ current: current(input), reached: [] }, 'd'.repeat(64));

test('pointer encoding is canonical raw v1 and a lost response replays after restart', async t => {
  const f = await releaseIntentFixture(t), input = request();
  const intent = await open(f, input);
  await start(intent, input);
  await writeFile(join(f.publishRoot, 'current.json'), pointerBytes(current(input)));
  const restarted = await open(f, { ...input, requestId: randomUUID() });
  assert.deepEqual(restarted.replay, { current: current(input), reached: [] });
  const rows = parseLedger(await readFile(ledgerPath(f.caseRoot), 'utf8'));
  assert.equal(rows.ok, true);
  assert.deepEqual(rows.rows.map(r => r.state), ['pending', 'committed']);
  assert.equal(rows.rows[1].artifactDigest, f.sha(pointerBytes(current(input))));
  assert.equal(JSON.parse(pointerBytes(current(input))).schemaVersion, 1);
});

test('not-applied intent is abandoned; candidate or pending legacy journal blocks new writer', async t => {
  const f = await releaseIntentFixture(t), input = request();
  await start(await open(f, input), input);
  const retry = await open(f, { ...input, requestId: randomUUID() });
  assert.equal(retry.resume.inputDigest, 'd'.repeat(64));
  await start(retry, input);
  await mkdir(join(f.publishRoot, 'versions', input.releaseId));
  const before = await readFile(ledgerPath(f.caseRoot));
  await assert.rejects(open(f, request()), { code: 'IDEMPOTENCY_INDETERMINATE' });
  assert.deepEqual(await readFile(ledgerPath(f.caseRoot)), before);
  await settleReleasePointerRecovery(f.broker, f.store, input.workspaceId, false);
  assert.equal((await open(f, request())).replay, null);
  await assert.rejects(open(f, input), { code: 'IDEMPOTENCY_ABANDONED' });
  const logs = await publicationLogPaths(f.publishRoot);
  await writeFile(logs.journal, JSON.stringify({ schemaVersion: 1,
    releaseVersion: 'atomic-release-v1', state: 'committed',
    releaseId: input.releaseId, staging: null }));
  await assert.rejects(open(f, request()), { code: 'IDEMPOTENCY_INDETERMINATE' });
});

test('token mismatch, truncated ledger and out-of-band pointer drift refuse without writing', async t => {
  const f = await releaseIntentFixture(t), input = request();
  const intent = await open(f, input);
  await start(intent, input);
  await writeFile(join(f.publishRoot, 'current.json'), pointerBytes(current(input)));
  await intent.complete({ current: current(input), reached: [] });
  const before = await readFile(ledgerPath(f.caseRoot));
  await assert.rejects(open(f, { ...input, reviewer: '另一人' }), { code: 'IDEMPOTENCY_TOKEN_REUSED' });
  assert.deepEqual(await readFile(ledgerPath(f.caseRoot)), before);
  await writeFile(join(f.publishRoot, 'current.json'), pointerBytes(current(request())));
  await assert.rejects(open(f, input), { code: 'IDEMPOTENCY_DIVERGENCE' });
  await writeFile(ledgerPath(f.caseRoot), before.subarray(0, before.length - 1));
  await assert.rejects(open(f, input), { code: 'IDEMPOTENCY_LEDGER_INVALID' });
});

test('a fabricated scope cannot bypass the actual case-controller lock', async () => {
  const session = new CaseSessionRegistry();
  await session.settle('case-a');
  const controller = createCaseController({ session,
    store: { businessContext: async () => ({ caseRoot: 'unused' }) },
    installRoot: '.', recoveryRoot: '.', scanTimeoutMs: 1000 });
  const forged = { workspaceId: 'case-a', signal: new AbortController().signal, broker: {} };
  let entered = false;
  await assert.rejects(controller.withPublicationLock({ workspaceId: 'case-a',
    releaseId: randomUUID(), expectedContextDigest: 'a'.repeat(64) },
    async () => { entered = true; throw Error('writer'); }, async () => null,
    undefined, forged), { code: 'FORBIDDEN' });
  await assert.rejects(controller.withReleasePlanSnapshot({ workspaceId: 'case-a', releaseId: randomUUID() },
    async () => { entered = true; }, undefined, forged), { code: 'FORBIDDEN' });
  assert.equal(entered, false);
});

test('guarded legacy adoption preserves earlier replay, including response/settlement loss', async t => {
  const f = await releaseIntentFixture(t), published = request();
  const first = await open(f, published);
  await start(first, published);
  await writeFile(join(f.publishRoot, 'current.json'), pointerBytes(current(published)));
  await first.complete({ current: current(published), reached: [] });
  const target = current(request());
  const adopted = { protocolVersion: 1, requestId: randomUUID(), action: 'release.recover',
    workspaceId: published.workspaceId, adopt: true, releaseId: target.releaseId,
    expectedPreviewDigest: published.expectedPreviewDigest, clientToken: randomUUID() };
  const adoption = await open(f, adopted);
  await adoption.begin({ pointerRepaired: true, current: target, actions: [], unreferenced: [] }, 'e'.repeat(64));
  await writeFile(join(f.publishRoot, 'current.json'), pointerBytes(target));
  // Simulate loss after the switch, before the actual recover receipt/terminal.
  await assert.rejects(open(f, { ...adopted, requestId: randomUUID() }),
    { code: 'IDEMPOTENCY_RESULT_UNAVAILABLE' });
  const replay = await open(f, { ...published, requestId: randomUUID() });
  assert.deepEqual(replay.replay, { current: current(published), reached: [] });
  const rows = parseLedger(await readFile(ledgerPath(f.caseRoot), 'utf8')).rows;
  assert.equal(rows.filter(row => row.action === 'release.recover' && row.state === 'committed').length, 1);
  assert.equal(rows.at(-1).stableDigest, null, 'unknown recovery actions are not fabricated');
});

test('intent refuses pointer drift after admission and before writing its pending row', async t => {
  const f = await releaseIntentFixture(t), input = request();
  const intent = await open(f, input);
  await writeFile(join(f.publishRoot, 'current.json'), pointerBytes(current(request())));
  await assert.rejects(start(intent, input), { code: 'IDEMPOTENCY_DIVERGENCE' });
  await assert.rejects(readFile(ledgerPath(f.caseRoot)), { code: 'ENOENT' });
});

test('adoption pending row must use the independently observed H6 pointer baseline', async t => {
  const f = await releaseIntentFixture(t), published = request();
  await writeFile(join(f.publishRoot, 'current.json'), pointerBytes(current(published)));
  const adopted = { protocolVersion: 1, requestId: randomUUID(), action: 'release.recover',
    workspaceId: published.workspaceId, adopt: true, releaseId: randomUUID(),
    expectedPreviewDigest: published.expectedPreviewDigest, clientToken: randomUUID() };
  const intent = await open(f, adopted);
  await assert.rejects(intent.begin({ pointerRepaired: true,
    current: { releaseId: adopted.releaseId, manifestSha256: 'e'.repeat(64) },
    actions: [], unreferenced: [] }, 'd'.repeat(64), null), { code: 'IDEMPOTENCY_DIVERGENCE' });
  await assert.rejects(readFile(ledgerPath(f.caseRoot)), { code: 'ENOENT' });
});

test('successful adoption stores its actual first receipt and does not duplicate a linked pointer edge', async t => {
  const f = await releaseIntentFixture(t), published = request(), pending = request();
  pending.workspaceId = published.workspaceId;
  const first = await open(f, published);
  await start(first, published);
  await writeFile(join(f.publishRoot, 'current.json'), pointerBytes(current(published)));
  await first.complete({ current: current(published), reached: [] });
  await start(await open(f, pending), pending);
  await mkdir(join(f.publishRoot, 'versions', pending.releaseId));
  const adopted = { protocolVersion: 1, requestId: randomUUID(), action: 'release.recover',
    workspaceId: pending.workspaceId, adopt: true, releaseId: pending.releaseId,
    expectedPreviewDigest: pending.expectedPreviewDigest, clientToken: randomUUID() };
  const intent = await open(f, adopted);
  const receipt = { pointerRepaired: true, current: current(pending),
    actions: [`repaired-pointer:${pending.releaseId}`], unreferenced: [published.releaseId] };
  await intent.begin({ ...receipt, actions: [], unreferenced: [] }, 'e'.repeat(64));
  await writeFile(join(f.publishRoot, 'current.json'), pointerBytes(current(pending)));
  await intent.complete(receipt);
  await settleReleasePointerRecovery(f.broker, f.store, pending.workspaceId, true);
  assert.deepEqual((await open(f, { ...adopted, requestId: randomUUID() })).replay, receipt);
  assert.deepEqual((await open(f, published)).replay, { current: current(published), reached: [] });
  assert.deepEqual((await open(f, pending)).replay, { current: current(pending), reached: [] });
  const rows = parseLedger(await readFile(ledgerPath(f.caseRoot), 'utf8')).rows;
  assert.equal(rows.find(row => row.action === 'release.publish' && row.token === pending.clientToken &&
    row.state === 'committed').acceptedResult.pointerEdge, false);
});

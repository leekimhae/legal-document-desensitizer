import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// WB-03.  A case request is answered only for the case the session is on.
//
// Why this file exists.  The window board's review step creates its case through the
// interface, and `installWorkspaceIpc` moves the session onto it as part of that action -
// the product's own rule, and correct.  The board then asked `policy.get` with an envelope
// naming the case it had created at startup, and the case channel answered
// `WORKSPACE_CONFLICT` ("清单版本已变化，请重新打开工作区。") - which does not say "wrong
// case", so the reading sent the reader after a version that had not changed.
//
// So the two halves are measured here, without Electron and without an engine: what moves
// the session, and what the channel does when the envelope and the session disagree.  The
// third direction the report named - that preparing materials changes the manifest version -
// is measured too, because it is the one the message suggests and it is not the answer.

const storeUrl = new URL('../../desktop/electron/workspace/workspace-store.ts', import.meta.url);
const registryUrl = new URL('../../desktop/electron/case/session-registry.ts', import.meta.url);
const channelUrl = new URL('../../desktop/electron/case/register.ts', import.meta.url);
const root = fileURLToPath(new URL('../..', import.meta.url));

async function fixture(t) {
  const base = await mkdtemp(join(tmpdir(), 'wb03-envelope-'));
  t.after(async () => {
    const child = relative(resolve(tmpdir()), resolve(base));
    assert.ok(!isAbsolute(child) && child.startsWith('wb03-envelope-') && !child.includes('..'));
    await rm(base, { recursive: true, force: true });
  });
  const { WorkspaceStore } = await import(storeUrl);
  const { CaseSessionRegistry } = await import(registryUrl);
  const { nativeCaseChannel } = await import(channelUrl);
  const internal = join(base, '内部');
  await mkdir(internal);
  const store = new WorkspaceStore(internal, '0.1.0');
  // Two cases: the one the board opens at startup, and the one the interface creates later.
  const publishA = join(base, '成果甲'); const publishB = join(base, '成果乙');
  await mkdir(publishA); await mkdir(publishB);
  const first = await store.createV2(publishA, '启动时的案件');
  const created = await store.createV2(publishB, '界面创建的案件');
  assert.equal(first.storageFormat, 'activation-v2');
  assert.equal(created.storageFormat, 'activation-v2');
  const session = new CaseSessionRegistry();
  const channel = nativeCaseChannel(store, {
    installRoot: root, recoveryRoot: join(base, 'recovery'), scanTimeoutMs: 180_000,
    collectSecret: async () => null,
  }, session);
  return { base, internal, store, session, channel, first: first.workspaceId, created: created.workspaceId };
}

const ask = (channel, action, workspaceId) =>
  channel.controller.handle({ protocolVersion: 1, requestId: randomUUID(), workspaceId, action }, () => true);

test('the session moves by settling, and the channel answers for the case it is on', async (t) => {
  const { session, channel, first, created } = await fixture(t);
  assert.equal(session.snapshot().workspaceId, null, 'a fresh registry is on no case');

  // Settling is what `installWorkspaceIpc` does after a successful create or open.
  await session.settle(first);
  assert.equal(session.snapshot().workspaceId, first);
  const onFirst = await ask(channel, 'policy.get', first);
  assert.equal(onFirst.ok, true, JSON.stringify(onFirst));

  // The reported reading: the envelope names a case the session is not on.
  const stale = await ask(channel, 'policy.get', created);
  assert.equal(stale.ok, false);
  assert.equal(stale.error.code, 'WORKSPACE_CONFLICT');
  assert.equal(stale.error.message, '清单版本已变化，请重新打开工作区。');

  // After the create the interface performs, the same request is the one that passes -
  // and the envelope carrying the *previous* case is now the one that conflicts.
  await session.settle(created);
  assert.equal((await ask(channel, 'policy.get', created)).ok, true);
  const previous = await ask(channel, 'policy.get', first);
  assert.equal(previous.ok, false);
  assert.equal(previous.error.code, 'WORKSPACE_CONFLICT');
});

test('preparing materials does not change the manifest version', async (t) => {
  const { store, session, channel, first } = await fixture(t);
  await session.settle(first);
  const manifestPath = join(store.internalRoot, first, '00_任务配置', 'current.json');
  const before = await readFile(manifestPath, 'utf8');
  const answerBefore = await ask(channel, 'policy.get', first);
  assert.equal(answerBefore.ok, true);

  // The same write `prepareMaterial` makes in the board: an import receipt in the case's
  // own configuration directory, written straight to disk.
  const batchId = randomUUID();
  await mkdir(join(store.internalRoot, first, '00_任务配置', 'imports'), { recursive: true });
  await writeFile(join(store.internalRoot, first, '00_任务配置', 'imports', `${batchId}.json`),
    JSON.stringify({ schemaVersion: 1, workspaceId: first, batchId, sequence: 1 }));

  const after = await readFile(manifestPath, 'utf8');
  assert.equal(after, before,
    'material preparation must not touch the manifest: if it did, a version check would be the answer to the report');
  const answerAfter = await ask(channel, 'policy.get', first);
  assert.equal(answerAfter.ok, true, JSON.stringify(answerAfter));
  assert.deepEqual(answerAfter.result, answerBefore.result,
    'and the answer is the same before and after the receipt lands, so the version did not move');
});

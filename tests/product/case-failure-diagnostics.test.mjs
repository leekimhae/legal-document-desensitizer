import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// WB-03.  The record a refused case request leaves behind.
//
// Why this file exists.  `scan.run` on the case the interface created answered
// `INVALID_RESPONSE`, and that one code can come from Main's handling, from Main's own
// out-bound check, or from the client bridge - so "the reply said INVALID_RESPONSE" does not
// say which layer spoke.  The controller now records the original, and these checks are what
// make that record usable: that it appears, that its fields are a closed set with a locating
// value in them, that nothing from the case travels into it, that it is bounded, and that a
// recorder that fails leaves the answer exactly as it was.
//
// Not covered here: the client bridge's own check, which is a different file and is observed
// by correlating the requestId with what Main recorded - not by whether a log appeared.

const storeUrl = new URL('../../desktop/electron/workspace/workspace-store.ts', import.meta.url);
const registryUrl = new URL('../../desktop/electron/case/session-registry.ts', import.meta.url);
const channelUrl = new URL('../../desktop/electron/case/register.ts', import.meta.url);
const controllerUrl = new URL('../../desktop/electron/case/case-controller.ts', import.meta.url);
const root = fileURLToPath(new URL('../..', import.meta.url));

/** A request that parses and is refused inside the handler: a scan naming a material that
 *  does not exist.  No engine is reached, so the reading is about the channel, not a job.
 *
 *  `timeoutMs` is **required** by the request schema (not optional, as its name suggests),
 *  and a request that fails to parse is refused before the handler - which is why an earlier
 *  version of this fixture produced no record at all and read as "the record is broken". */
const scanRequest = (workspaceId) => ({ protocolVersion: 1, requestId: randomUUID(), workspaceId,
  action: 'scan.run', clientToken: randomUUID(), policyDigest: 'f'.repeat(64), materialIds: [randomUUID()],
  timeoutMs: 180_000 });

async function fixture(t) {
  const base = await mkdtemp(join(tmpdir(), 'wb03-diagnostics-'));
  t.after(async () => {
    const child = relative(resolve(tmpdir()), resolve(base));
    assert.ok(!isAbsolute(child) && child.startsWith('wb03-diagnostics-') && !child.includes('..'));
    await rm(base, { recursive: true, force: true });
  });
  const { WorkspaceStore } = await import(storeUrl);
  const { CaseSessionRegistry } = await import(registryUrl);
  const { nativeCaseChannel } = await import(channelUrl);
  const controller = await import(controllerUrl);
  const internal = join(base, '内部');
  await mkdir(internal);
  const store = new WorkspaceStore(internal, '0.1.0');
  const parent = join(base, '成果');
  await mkdir(parent);
  const caseLabel = '记录用合成案件';
  const created = await store.createV2(parent, caseLabel);
  assert.equal(created.storageFormat, 'activation-v2');
  const session = new CaseSessionRegistry();
  await session.settle(created.workspaceId);
  const channel = nativeCaseChannel(store, {
    installRoot: root, recoveryRoot: join(base, 'recovery'), scanTimeoutMs: 180_000,
    collectSecret: async () => null,
  }, session);
  return { channel, controller, workspaceId: created.workspaceId, caseLabel };
}

test('a refusal inside the handler leaves a record that names the request and the call site', async (t) => {
  const { channel, controller, workspaceId } = await fixture(t);
  const request = scanRequest(workspaceId);
  const refused = await channel.controller.handle(request, () => true);
  assert.equal(refused.ok, false, JSON.stringify(refused));

  // One request leaves more than one record now (it arrives, then it is refused), so the reading
  // this check is about is the record of the refusal itself.
  const records = controller.readCaseFailureDiagnostics()
    .filter((row) => row.requestId === request.requestId && row.kind === 'thrown');
  assert.equal(records.length, 1, 'exactly one record for this request, or the correlation is ambiguous');
  const [record] = records;
  assert.deepEqual(Object.keys(record).sort(),
    ['action', 'at', 'code', 'kind', 'name', 'path', 'requestId', 'seq', 'workspaceId'],
    'a closed set of fields: name, code, call site, and the case it was about - and no message, '
    + 'which can carry case text');
  assert.equal(record.action, 'scan.run');
  assert.equal(record.kind, 'thrown');
  assert.equal(record.workspaceId, workspaceId,
    'the record must name the case the request was about; without it a scenario that reads two '
    + 'cases in turn cannot attribute what it saw');
  assert.ok(record.code === null || typeof record.code === 'string');
  assert.equal(record.path, null, 'a thrown error has no field path; that belongs to the out-bound check');
  assert.match(String(record.at), /\.ts:\d+:\d+/u, 'the call site has to be a file:line, or it names nothing');
});

test('nothing from the case travels into the record', async (t) => {
  const { channel, controller, workspaceId, caseLabel } = await fixture(t);
  const request = scanRequest(workspaceId);
  await channel.controller.handle(request, () => true);
  const printed = JSON.stringify(controller.readCaseFailureDiagnostics());
  for (const forbidden of [caseLabel, '张甲', '材料', 'passphrase', 'salt', request.clientToken])
    assert.doesNotMatch(printed, new RegExp(forbidden, 'u'),
      `${JSON.stringify(forbidden)} reached the diagnostics record: a record is not a second copy of the case`);
});

test('the record is bounded: the last thirty-two survive', async (t) => {
  const { channel, controller, workspaceId } = await fixture(t);
  for (let index = 0; index < 40; index += 1) await channel.controller.handle(scanRequest(workspaceId), () => true);
  const records = controller.readCaseFailureDiagnostics();
  assert.equal(records.length, 32, `expected the bound to hold, saw ${records.length}`);
  // The newest is kept: an earlier request's record is the one that should have been dropped.
  const newest = records[records.length - 1];
  assert.equal(newest.action, 'scan.run');
});

test('a recorder that fails does not change the answer it was observing', async (t) => {
  const { channel, controller, workspaceId } = await fixture(t);
  const plain = await channel.controller.handle(scanRequest(workspaceId), () => true);
  assert.equal(plain.ok, false);

  const before = controller.readCaseFailureDiagnostics().length;
  controller.setFailureRecorderForTest(() => { throw new Error('recorder is broken'); });
  try {
    const observed = await channel.controller.handle(scanRequest(workspaceId), () => true);
    assert.deepEqual({ ok: observed.ok, code: observed.error?.code },
      { ok: plain.ok, code: plain.error?.code },
      'recording is an observation: a broken recorder must leave the refusal exactly as it was');
    assert.equal(controller.readCaseFailureDiagnostics().length, before,
      'and it must not have recorded anything either');
  } finally {
    controller.setFailureRecorderForTest();
  }
  const restored = scanRequest(workspaceId);
  const after = await channel.controller.handle(restored, () => true);
  assert.equal(after.ok, false);
  // Asserted on content, not on the count: the record is bounded at 32, so a shared array
  // saturated by an earlier check cannot grow - a count-based assertion would have read the
  // bound as "the recorder was not restored".
  assert.equal(controller.readCaseFailureDiagnostics().at(-1).requestId, restored.requestId,
    'the seam restores the real recorder: the newest record belongs to this request');
});

test('a record carries a number that never repeats, so a lost one can be seen', async (t) => {
  const { channel, controller, workspaceId } = await fixture(t);
  for (let index = 0; index < 3; index += 1) await channel.controller.handle(scanRequest(workspaceId), () => true);
  const records = controller.readCaseFailureDiagnostics();
  assert.ok(records.length >= 3);
  const numbers = records.map((row) => row.seq);
  assert.deepEqual(numbers, [...numbers].sort((a, b) => a - b), 'the numbers must not go backwards');
  assert.equal(new Set(numbers).size, numbers.length, 'and must not repeat');
  assert.equal(typeof controller.readCaseFailureDiagnosticsDropped(), 'number',
    'how much the bound dropped has to be readable, or "nothing was lost" is not checkable');
});

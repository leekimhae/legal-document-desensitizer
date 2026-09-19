// WB-02 step 3.  The three write actions, driven through the real controller.
//
// What this test is for: `case-engine-integration.test.mjs` proves the *host*
// carries a secret and a request correctly, and `case-idempotency.test.mjs`
// proves the ledger and the container behave.  Neither one drives
// `case-controller.ts` itself, so nothing yet showed that a request arriving at
// the channel's front door actually reaches the engine and comes back as a
// container on disk.  That is the join this file covers:
//
//   `handle()` -> task record -> `runCaseJob` -> real `SidecarHost.exe`
//             -> real `sidecar_worker.py` -> engine -> `commitReplace` -> disk
//
// Everything is real except the two things that cannot be: the window (there is
// none) and the passphrase dialog (`collectSecret` is injected, which is exactly
// the seam the controller declares for this).  The case is assembled on disk in
// the layout the store makes - a real `WorkspaceStore`, a real import receipt,
// real material files - because `caseDocuments` reads the receipt and verifies
// each file's size and digest before letting the engine see it.
//
// Read the container back to check the product: the file at the action's
// committed path must be the 10-field container, its payload must be the
// action's own shape - the receipt for `scan.run` and `resolve.run`, the
// 12-field envelope for the seal - and neither the passphrase nor any raw frame
// may appear in it.
//
// `policy.set` is a pure Main-side write, so it runs to completion here and its
// container is checked in full.  `scan.run` and the two actions after it do not
// yet: the engine's module grant covers the case's material files and its
// output directory, but `_case_inputs` opens the *case root* through the input
// identity, and nothing grants the root itself - so the worker cannot open it
// and the job comes back `INTERNAL_ERROR`.  That is a product gap in
// `engine-session.ts`'s grant, not a missing check here, and the case below
// states it as the measured outcome instead of being skipped: a skipped test
// reads as "nothing is wrong".  Writing is no longer a reason to open the root:
// the worker publishes onto the job's own output surface, and the container at
// `03_实体与映射/mapping.json` is Main's.
//
// The grant is deliberately *not* widened from this file.  `PathGrantService` is
// shared and already accepted (`path-grants.test.mjs` is green); adding a
// case-root resource to the module role changes what `inputIds` means, what the
// `.path-lease.json` journal records, and what `read()` addresses.  Widening a
// shared validator so a new test goes green is the one thing that must not
// happen here.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, chmod, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

import { createCaseController } from '../../desktop/electron/case/case-controller.ts';
import { commitContainerSchema, verifyContainer } from '../../desktop/electron/case/commit-container.ts';
import { canonicalJson } from '../../desktop/electron/case/commit-container.ts';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { CaseSessionRegistry } from '../../desktop/electron/case/session-registry.ts';
import { sensitiveCategoryCatalog, sensitivePolicySchema,
  SENSITIVE_POLICY_VERSION } from '../../desktop/shared/sensitive-contract.ts';

const root = process.cwd();
const host = join(root, 'out', 'native', 'SidecarHost.exe');
const PASSPHRASE = 'synthetic-passphrase-not-a-real-one';
/** The scan/resolve digests the controller compares are `sha256(canonical(...))`,
 *  not `sha256(JSON.stringify(..., sortedKeys))`: one canonicalisation of an
 *  object is the product's, and a test that sorted only the top level would
 *  disagree with it on any nested object. */
const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const digestOf = (value) => sha256(Buffer.from(canonicalJson(value), 'utf8'));

/** The policy in force on a case that has never had one: every category the
 *  catalogue advertises, which is what the controller derives when there is no
 *  committed `policy.set`.  `policy.set` refuses a write whose
 *  `expectedPolicyDigest` is not this, so the first write has to name the digest
 *  it is replacing rather than an empty string. */
const defaultPolicy = () => sensitivePolicySchema.parse({
  policyVersion: catalogue.policyVersion,
  enabled: catalogue.categories.map((entry) => entry.id),
});
const catalogue = sensitiveCategoryCatalog;

/** `icacls <path> /grant *<sid>:(OI)(CI)(M)` - a recursive Modify.
 *
 *  This is deliberately *not* what the app's path service applies, and the name
 *  says so.  The service grants each material a file-level `read`, the job's own
 *  output directory, and the case root an `anchor` that reaches nothing under it
 *  (design §5.3.1).  Pointing this at a case root would hand the job the whole
 *  tree and make a passing test say nothing about the grants the product issues.
 *  It is kept for the one path the product does not grant at all: the recovery
 *  root, which the host itself needs. */
function grantRecoveryRoot(path, sid) {
  const done = spawnSync('icacls', [path, '/grant', `*${sid}:(OI)(CI)(M)`], { encoding: 'utf8' });
  assert.equal(done.status, 0, `icacls failed: ${done.stderr}`);
}

/** The DACL entries `icacls` reports that name this container SID, one per line.
 *  Read back from the file system rather than remembered from what we asked for:
 *  the question "did the grant go away" is about the disk, not about the call. */
function aclEntries(path, sid) {
  const done = spawnSync('icacls', [path], { encoding: 'utf8' });
  assert.equal(done.status, 0, `icacls failed: ${done.stderr}`);
  return done.stdout.split(/\r?\n/).filter((line) => line.includes(sid));
}

const framed = (text) => {
  const body = Buffer.from(text, 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32BE(body.length);
  return Buffer.concat([header, body]);
};

function decodeFrames(buffer) {
  const out = [];
  let at = 0;
  while (at + 4 <= buffer.length) {
    const size = buffer.readUInt32BE(at);
    if (at + 4 + size > buffer.length) break;
    out.push(JSON.parse(buffer.subarray(at + 4, at + 4 + size).toString('utf8')));
    at += 4 + size;
  }
  return out;
}

/** Boot the host the way the supervisor does and read the container SID. */
function prepareSid(jobId, installRoot, recoveryRoot) {
  const child = spawnSync(host, [], {
    encoding: 'buffer', timeout: 60_000,
    input: framed(JSON.stringify({ protocolVersion: 1, type: 'host.prepare', jobId, installRoot, recoveryRoot })),
  });
  if (child.error) throw child.error;
  const events = decodeFrames(child.stdout ?? Buffer.alloc(0));
  const prepared = events.find((event) => event.event === 'prepared');
  if (!prepared) throw Error(`no prepared event: ${JSON.stringify(events)}`);
  return prepared.sid;
}

/** Assemble a case on disk in the layout the store makes. */
async function makeCase(label) {
  const base = await mkdtemp(join(tmpdir(), 'wb02-controller-'));
  const internalRoot = join(base, 'internal');
  const publishParent = join(base, 'publish');
  await mkdir(internalRoot, { recursive: true });
  await mkdir(publishParent, { recursive: true });
  const store = new WorkspaceStore(internalRoot, '1.0.0');
  const summary = await store.create(publishParent, label);
  const { caseRoot } = await store.importContext(summary.workspaceId);

  // One imported plain-text material, recorded the way `importSelected` would:
  // the receipt's `bytes` and `sha256` are checked against the file on every
  // read, so they have to be the real readings of the real file.  `extension`
  // carries the dot - it is the suffix appended to the material id on disk.
  const batchId = randomUUID();
  const materialId = randomUUID();
  const text = '张甲 同意向 李乙 支付人民币 100000 元。联系电话 13800000000。\n';
  const bytes = Buffer.from(text, 'utf8');
  const materialDir = join(caseRoot, '01_原始材料', batchId);
  await mkdir(materialDir, { recursive: true });
  const materialPath = join(materialDir, `${materialId}.txt`);
  await writeFile(materialPath, bytes);
  // The imported copy is read-only once promoted - `copySource` chmods it 0o444
  // and `verifyStoredFile` refuses a stored file that is still writable.  A
  // fixture that left it writable would be asserting against a case the app
  // cannot actually produce.
  await chmod(materialPath, 0o444);
  const stamp = new Date().toISOString();
  const receipt = {
    schemaVersion: 1, workspaceId: summary.workspaceId, batchId, sequence: 1,
    importedAt: stamp, appVersion: '1.0.0',
    files: [{
      materialId, name: '材料.txt', bytes: bytes.length, sha256: sha256(bytes),
      extension: '.txt', importedAt: stamp,
      sourcePath: 'C:\\source\\材料.txt', selectionRoot: 'C:\\source', relativeSource: '材料.txt',
      sourceSha256: sha256(bytes), mime: 'text/plain',
      sourceIdentity: { device: '1', inode: '1', mtimeNs: '1', ctimeNs: '1' },
    }],
    rejected: [],
  };
  const importDir = join(caseRoot, '00_任务配置', 'imports');
  await mkdir(importDir, { recursive: true });
  await writeFile(join(importDir, `${batchId}.json`), JSON.stringify(receipt));

  return { base, store, workspaceId: summary.workspaceId, caseRoot, materialId };
}

/** The controller, wired the way `main.ts` wires it.  The session has to be
 *  *moved* onto the case, not merely constructed: `handle` refuses an envelope
 *  whose `workspaceId` is not the live one, and `switchTo` is the only door that
 *  sets it.  Going through the real state machine here also means the test drives
 *  the same permission gate the app does. */
async function makeController(caseInfo, collectSecret) {
  const session = new CaseSessionRegistry();
  const outcome = await session.switchTo(caseInfo.workspaceId, {
    prepare: async (next) => { await caseInfo.store.importContext(next); },
  });
  assert.equal(outcome.ok, true, `the session refused to open the case: ${JSON.stringify(outcome)}`);
  return createCaseController({
    store: caseInfo.store, session, installRoot: root,
    recoveryRoot: join(caseInfo.base, 'recovery'), scanTimeoutMs: 180_000,
    collectSecret,
  });
}

const send = (controller, request) => controller.handle(request, () => true);

const scanRequest = (info, extra = {}) => ({
  protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId,
  action: 'scan.run', clientToken: randomUUID(), policyDigest: '',
  materialIds: [info.materialId], timeoutMs: 180_000, ...extra,
});

test('policy.set commits a container through the real controller', {
  timeout: 300_000,
}, async () => {
  const info = await makeCase('策略案件');
  const controller = await makeController(info, undefined);

  // The first write replaces the catalogue's default policy, so that is the
  // digest it has to name - and it is derived from the catalogue here, not
  // hardcoded, so a catalogue change moves this fixture with it.
  const policy = {
    protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId,
    action: 'policy.set', clientToken: randomUUID(),
    expectedPolicyDigest: digestOf(defaultPolicy()),
    policy: { policyVersion: SENSITIVE_POLICY_VERSION, enabled: ['name', 'phone'] },
  };
  const policyResponse = await send(controller, policy);
  assert.equal(policyResponse.ok, true, `policy.set refused: ${JSON.stringify(policyResponse)}`);
  const policyDigest = policyResponse.result.policyDigest;
  assert.equal(typeof policyDigest, 'string');

  // What landed on disk is the container, not a bare receipt.
  const policyFile = join(info.caseRoot, '00_任务配置', 'policy.commit.json');
  assert.ok(existsSync(policyFile), 'policy.set wrote no committed container');
  const policyRaw = await readFile(policyFile);
  const policyCheck = verifyContainer(policyRaw);
  assert.equal(policyCheck.ok, true, `the policy container does not verify: ${JSON.stringify(policyCheck)}`);
  const policyContainer = commitContainerSchema.parse(JSON.parse(policyRaw.toString('utf8')));
  assert.equal(policyContainer.action, 'policy.set');
  assert.deepEqual(Object.keys(policyContainer).sort(), [
    'action', 'containerSha256', 'inputDigest', 'operationId', 'payload', 'preStateDigest',
    'requestDigest', 'resultPayload', 'schemaVersion', 'stableDigest',
  ], 'the container is not the pinned 10 fields');
  // A container that described its own file would carry one of these; it must
  // not, because that digest would depend on itself.
  for (const key of ['artifactBytes', 'artifactDigest', 'fileBytes', 'fileDigest', 'bytes', 'sha256'])
    assert.equal(key in policyContainer, false, `the container describes its own file: ${key}`);
  assert.equal(policyContainer.resultPayload.policyDigest, policyDigest);

  // A replay of the same token reads the first result back rather than redoing
  // the write: the revision is the same number, not one more.
  const replay = await send(controller, { ...policy, requestId: randomUUID() });
  assert.equal(replay.ok, true);
  assert.equal(replay.result.revision, policyResponse.result.revision);
  assert.equal(replay.result.policyDigest, policyDigest);
});

test('a replayed policy.set returns the first result, and the gates around it still hold', {
  timeout: 180_000,
}, async () => {
  const info = await makeCase('重放案件');
  const controller = await makeController(info, undefined);
  const policyFile = join(info.caseRoot, '00_任务配置', 'policy.commit.json');
  const ledgerFile = join(info.caseRoot, '04_审计与恢复', '.idempotency.jsonl');
  const ledgerLines = async () => (await readFile(ledgerFile, 'utf8')).trim().split('\n').filter(Boolean).length;

  const token = randomUUID();
  const first = {
    protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId,
    action: 'policy.set', clientToken: token,
    expectedPolicyDigest: digestOf(defaultPolicy()),
    policy: { policyVersion: SENSITIVE_POLICY_VERSION, enabled: ['name', 'phone'] },
  };
  const written = await send(controller, first);
  assert.equal(written.ok, true, `policy.set refused: ${JSON.stringify(written)}`);
  const bytesAfterFirst = await readFile(policyFile);
  const linesAfterFirst = await ledgerLines();

  // (1) The same token with a fresh `requestId`: `requestId` is a per-delivery
  //     field, not part of the intent, so this is the same request arriving
  //     twice rather than a second one.  R1/R6 say it gets the first result.
  const replayed = await send(controller, { ...first, requestId: randomUUID() });
  assert.equal(replayed.ok, true, `the replay was refused: ${JSON.stringify(replayed)}`);
  // Read back rather than recomputed: a second application would have made this
  // revision 2.  The number is the reading that separates the two.
  assert.equal(replayed.result.revision, written.result.revision);
  assert.equal(replayed.result.policyDigest, written.result.policyDigest);
  // And nothing was written for it - not the product, not one ledger line.  "The
  // retry came back" and "the retry did nothing" are different claims and both
  // are made here.
  assert.equal(Buffer.compare(await readFile(policyFile), bytesAfterFirst), 0,
    'the replay rewrote the product');
  assert.equal(await ledgerLines(), linesAfterFirst, 'the replay appended to the ledger');

  // (2) The same token carrying a *different* business request.  One token is one
  //     intent; a second intent behind it is refused rather than answered with
  //     the first intent's result.
  const reused = await send(controller, { ...first, requestId: randomUUID(),
    policy: { policyVersion: SENSITIVE_POLICY_VERSION, enabled: ['name'] } });
  assert.equal(reused.ok, false,
    `the same token was allowed a different request: ${JSON.stringify(reused)}`);
  assert.equal(reused.error.code, 'IDEMPOTENCY_TOKEN_REUSED');

  // (3) A *new* token naming a policy that has since moved on.  This is the
  //     comparison the fix moved: it guards a new intent and must still refuse
  //     one - the replay in (1) passes it only because a replay never reaches it.
  const stale = await send(controller, { ...first, requestId: randomUUID(), clientToken: randomUUID() });
  assert.equal(stale.ok, false,
    `a new intent with a stale digest was accepted: ${JSON.stringify(stale)}`);
  assert.equal(stale.error.code, 'SENSITIVE_POLICY_STALE');
  // A refusal that wrote nothing: no second pending line for an attempt that was
  // never made, and the product of the first write left where it was.
  assert.equal(Buffer.compare(await readFile(policyFile), bytesAfterFirst), 0,
    'the stale refusal rewrote the product');
  assert.equal(await ledgerLines(), linesAfterFirst, 'the stale refusal appended to the ledger');

  // (4) A new intent naming the policy now in force is admitted.  Without this,
  //     (3) would also pass for an implementation that refused every new write.
  const fresh = await send(controller, { ...first, requestId: randomUUID(), clientToken: randomUUID(),
    expectedPolicyDigest: written.result.policyDigest });
  assert.equal(fresh.ok, true, `the next revision was refused: ${JSON.stringify(fresh)}`);
  assert.equal(fresh.result.revision, written.result.revision + 1);

  // (5) The identity and session gates stand in front of the replay, not behind
  //     it: a dead channel cannot borrow a token to read a result out, and an
  //     envelope naming another case is refused before the token is even read.
  const deadChannel = await controller.handle({ ...first, requestId: randomUUID() }, () => false);
  assert.equal(deadChannel.ok, false);
  assert.equal(deadChannel.error.code, 'FORBIDDEN');
  const otherCase = await send(controller, { ...first, requestId: randomUUID(),
    workspaceId: `${info.workspaceId}-other` });
  assert.equal(otherCase.ok, false);
  assert.equal(otherCase.error.code, 'WORKSPACE_CONFLICT');
});

// The concurrency half of the same claim, at the controller rather than at the
// ledger: two deliveries of one token that overlap in time must still produce one
// write.  `requestId` differs so the dispatcher's `seen` set cannot be what makes
// this pass; the case lock and the ledger have to be.
//
// The lock is a refusal, not a queue - the loser of the race comes back `BUSY`,
// named, rather than waiting to be answered from the ledger.  So the assertion is
// on the invariant that holds under either ordering: whichever delivery reaches
// the lock second writes nothing, and the case ends up with one attempt on disk.
test('two overlapping deliveries of one token leave one attempt on disk', {
  timeout: 180_000,
}, async () => {
  const info = await makeCase('并发重放案件');
  const controller = await makeController(info, undefined);
  const policyFile = join(info.caseRoot, '00_任务配置', 'policy.commit.json');
  const ledgerFile = join(info.caseRoot, '04_审计与恢复', '.idempotency.jsonl');

  const token = randomUUID();
  const envelope = {
    protocolVersion: 1, workspaceId: info.workspaceId, action: 'policy.set', clientToken: token,
    expectedPolicyDigest: digestOf(defaultPolicy()),
    policy: { policyVersion: SENSITIVE_POLICY_VERSION, enabled: ['name', 'phone'] },
  };
  const outcomes = await Promise.all([
    send(controller, { ...envelope, requestId: randomUUID() }),
    send(controller, { ...envelope, requestId: randomUUID() }),
  ]);
  const accepted = outcomes.filter((outcome) => outcome.ok);
  assert.ok(accepted.length >= 1, `both deliveries were refused: ${JSON.stringify(outcomes)}`);
  // A delivery that did not get through is refused by name, and only by these two
  // names: "the case is being written" or "this token's attempt is not settled".
  // A bare failure here would be the outcome the lock exists to prevent.
  for (const refusal of outcomes.filter((outcome) => !outcome.ok))
    assert.ok(['BUSY', 'DUPLICATE_IN_FLIGHT'].includes(refusal.error.code),
      `a delivery lost the race for another reason: ${JSON.stringify(refusal)}`);
  for (const outcome of accepted) {
    assert.equal(outcome.result.revision, 1, 'an overlapping delivery advanced the revision');
    assert.equal(outcome.result.policyDigest, accepted[0].result.policyDigest);
  }
  // One attempt on disk: a `pending` and the `committed` that settled it, sharing
  // one `operationId`.  Two attempts would show as four lines, or as two pairs.
  const lines = (await readFile(ledgerFile, 'utf8')).trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
  assert.deepEqual(lines.map((row) => row.state), ['pending', 'committed'],
    'the overlapping pair left more than one attempt in the ledger');
  assert.equal(lines[0].operationId, lines[1].operationId);
  const container = commitContainerSchema.parse(JSON.parse(await readFile(policyFile, 'utf8')));
  assert.equal(container.resultPayload.revision, 1);

  // And the same token, delivered once more now that nothing is running, is a
  // replay: it gets the attempt that was written rather than adding a second.
  const after = await send(controller, { ...envelope, requestId: randomUUID() });
  assert.equal(after.ok, true, `the settling replay was refused: ${JSON.stringify(after)}`);
  assert.equal(after.result.revision, 1);
  assert.equal((await readFile(ledgerFile, 'utf8')).trim().split('\n').filter(Boolean).length, 2,
    'the settling replay appended to the ledger');
});

test('a scan reaches the engine on the grants the product issues, and the lease leaves nothing behind', {
  skip: process.platform !== 'win32' || !existsSync(host),
  timeout: 900_000,
}, async () => {
  const info = await makeCase('扫描案件');
  const recoveryRoot = join(info.base, 'recovery');
  await mkdir(recoveryRoot, { recursive: true });
  const sid = prepareSid(randomUUID(), root, recoveryRoot);
  grantRecoveryRoot(recoveryRoot, sid);

  const controller = await makeController(info, undefined);
  const policyResponse = await send(controller, {
    protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId,
    action: 'policy.set', clientToken: randomUUID(),
    expectedPolicyDigest: digestOf(defaultPolicy()),
    policy: { policyVersion: SENSITIVE_POLICY_VERSION, enabled: ['name', 'phone'] },
  });
  assert.equal(policyResponse.ok, true);
  const policyDigest = policyResponse.result.policyDigest;

  // This cell used to record the gap: the worker opens the case root through the
  // input identity, the module grant covered only the materials and the job's
  // output directory, and the host turned the worker's non-zero exit into
  // `INTERNAL_ERROR`.  The grant now names the case root - as an `anchor`, which
  // reaches nothing under it (design §5.3.1) - so reaching the engine is the
  // reading.  Nothing here grants the case root by hand: if the product's own
  // grant stops covering it, this fails instead of passing on a fixture's work.
  const scanResponse = await send(controller, scanRequest(info, { policyDigest }));
  assert.equal(scanResponse.ok, true, `scan.run refused: ${JSON.stringify(scanResponse)}`);
  assert.ok(existsSync(join(info.caseRoot, '04_审计与恢复', 'scan', 'receipt.commit.json')),
    'scan.run reached the engine but wrote no committed container');

  // And the reach goes away with the job.  A container SID left on the case root
  // after the work is a grant outliving the reason it was issued, and the next job
  // would meet it as a pre-existing ACE.
  assert.deepEqual(aclEntries(info.caseRoot, sid), [],
    'the case root still carries the container SID after the job ended');
});

test('the three write actions reach the engine and commit a container', {
  skip: process.platform !== 'win32' || !existsSync(host),
  timeout: 900_000,
}, async () => {
  const info = await makeCase('测试案件');
  const recoveryRoot = join(info.base, 'recovery');
  await mkdir(recoveryRoot, { recursive: true });
  const sid = prepareSid(randomUUID(), root, recoveryRoot);
  // The recovery root is the one path the host needs and the grant service never
  // issues, so it is granted here.  The case root is deliberately *not* granted:
  // if this test hands the job the case tree, a success says nothing about the
  // grants the product issues.  Before this was true, the recursive Modify here
  // also made `applyAcl` fail on the first material, because a file that has
  // inherited the SID is a file that already carries the SID's ACE.
  grantRecoveryRoot(recoveryRoot, sid);

  const collected = [];
  const controller = await makeController(info, async () => {
    const secret = Buffer.from(PASSPHRASE, 'utf8');
    collected.push(secret);
    return secret;
  });

  // --- policy.set: the local write, and the digest the scan will carry ------
  // The first write replaces the catalogue's default policy, so that is the
  // digest it has to name - and it is derived from the catalogue here, not
  // hardcoded, so a catalogue change moves this fixture with it.
  const policy = {
    protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId,
    action: 'policy.set', clientToken: randomUUID(),
    expectedPolicyDigest: digestOf(defaultPolicy()),
    policy: { policyVersion: SENSITIVE_POLICY_VERSION, enabled: ['name', 'phone'] },
  };
  const policyResponse = await send(controller, policy);
  assert.equal(policyResponse.ok, true, `policy.set refused: ${JSON.stringify(policyResponse)}`);
  const policyDigest = policyResponse.result.policyDigest;
  assert.equal(typeof policyDigest, 'string');

  // What landed on disk is the container, not a bare receipt.
  const policyFile = join(info.caseRoot, '00_任务配置', 'policy.commit.json');
  assert.ok(existsSync(policyFile), 'policy.set wrote no committed container');
  const policyRaw = await readFile(policyFile);
  const policyCheck = verifyContainer(policyRaw);
  assert.equal(policyCheck.ok, true, `the policy container does not verify: ${JSON.stringify(policyCheck)}`);
  const policyContainer = commitContainerSchema.parse(JSON.parse(policyRaw.toString('utf8')));
  assert.equal(policyContainer.action, 'policy.set');
  assert.deepEqual(Object.keys(policyContainer).sort(), [
    'action', 'containerSha256', 'inputDigest', 'operationId', 'payload', 'preStateDigest',
    'requestDigest', 'resultPayload', 'schemaVersion', 'stableDigest',
  ], 'the container is not the pinned 10 fields');
  // A container that described its own file would carry one of these; it must
  // not, because that digest would depend on itself.
  for (const key of ['artifactBytes', 'artifactDigest', 'fileBytes', 'fileDigest', 'bytes', 'sha256'])
    assert.equal(key in policyContainer, false, `the container describes its own file: ${key}`);
  assert.equal(policyContainer.resultPayload.policyDigest, policyDigest);

  // --- scan.run -----------------------------------------------------------
  const scanResponse = await send(controller, scanRequest(info, { policyDigest }));
  assert.equal(scanResponse.ok, true, `scan.run refused: ${JSON.stringify(scanResponse)}`);
  const scanFile = join(info.caseRoot, '04_审计与恢复', 'scan', 'receipt.commit.json');
  assert.ok(existsSync(scanFile), 'scan.run wrote no committed container');
  const scanContainer = commitContainerSchema.parse(JSON.parse(await readFile(scanFile, 'utf8')));
  assert.equal(scanContainer.action, 'scan.run');
  assert.ok(scanContainer.containerSha256.length === 64);
  // The container carries the policy the run actually used, which is what makes
  // `scan.receipt`'s `stale` a comparison rather than a remembered value.
  assert.equal(scanContainer.resultPayload.policyDigest, policyDigest);
  assert.equal(scanContainer.payload.policyVersion, SENSITIVE_POLICY_VERSION);

  // --- resolve.run: the read-before-write gate ------------------------------
  // The sibling of the policy staleness probe above, and until now the one
  // reachable refusal of the eight actions with **no test at all**:
  // `handleResolveRun` refuses a resolve assembled against a scan that is not the
  // committed one, because the two products would then disagree about the same
  // case with nothing saying which is which.  The digest is well-formed but not
  // the committed one - a malformed digest would be refused by the request schema
  // and this would pass for the wrong reason.
  const resolveFileProbe = join(info.caseRoot, '04_审计与恢复', 'resolve', 'receipt.commit.json');
  assert.equal(existsSync(resolveFileProbe), false, 'this probe is not the first resolve');
  const staleResolve = await send(controller, {
    protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId,
    action: 'resolve.run', clientToken: randomUUID(), scanReceiptDigest: `${'0'.repeat(63)}1`,
  });
  assert.equal(staleResolve.ok, false,
    `a resolve against a scan that is not the committed one was accepted: ${JSON.stringify(staleResolve)}`);
  assert.equal(staleResolve.error.code, 'SENSITIVE_SCAN_STALE');
  assert.equal(existsSync(resolveFileProbe), false, 'the stale refusal wrote a product');

  // --- resolve.run --------------------------------------------------------
  // The digest the resolve gate compares is over the *receipt payload*, and the
  // controller computes it with the product's own canonical walk.
  const scanReceiptDigest = digestOf(scanContainer.payload);
  const resolveResponse = await send(controller, {
    protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId,
    action: 'resolve.run', clientToken: randomUUID(), scanReceiptDigest,
  });
  assert.equal(resolveResponse.ok, true, `resolve.run refused: ${JSON.stringify(resolveResponse)}`);
  const resolveFile = join(info.caseRoot, '04_审计与恢复', 'resolve', 'receipt.commit.json');
  assert.ok(existsSync(resolveFile), 'resolve.run wrote no committed container');
  const resolveContainer = commitContainerSchema.parse(JSON.parse(await readFile(resolveFile, 'utf8')));
  assert.equal(resolveContainer.action, 'resolve.run');

  // --- vault.seal: the one action that takes a secret -----------------------
  const resolutionDigest = digestOf(resolveContainer.payload);
  const sealResponse = await send(controller, {
    protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId,
    action: 'vault.seal', clientToken: randomUUID(), resolutionDigest,
  });
  assert.equal(collected.length, 1, 'the passphrase was collected once, not at all or twice');
  // The controller wipes the buffer it was handed, on every exit path.
  assert.ok(collected[0].every((byte) => byte === 0), 'the collected passphrase was not wiped');
  assert.equal(sealResponse.ok, true, `vault.seal refused: ${JSON.stringify(sealResponse)}`);

  const mappingFile = join(info.caseRoot, '03_实体与映射', 'mapping.json');
  assert.ok(existsSync(mappingFile), 'vault.seal wrote no product');
  const raw = await readFile(mappingFile);
  assert.equal(raw.includes(Buffer.from(PASSPHRASE, 'utf8')), false,
    'the passphrase reached the seal product');
  assert.equal(raw.includes(Buffer.from('SEN1', 'utf8')), false,
    'a raw secret frame reached the seal product');
  // The seal product is the container too, and its payload is the 12-field
  // envelope - never the passphrase, never a second copy of the ciphertext in
  // the receipt.
  const sealContainer = commitContainerSchema.parse(JSON.parse(raw.toString('utf8')));
  assert.equal(sealContainer.action, 'vault.seal');
  assert.equal(Object.keys(sealContainer.payload).length, 12,
    'the inner envelope is not the pinned 12 fields');
  // The seal is the one action whose worker receives fd 3, and the envelope it
  // returns is the *bare* one: the container around it is Main's, so the file on
  // disk is the container and the payload inside is the envelope.  A passphrase
  // that never left the process is the claim; these two are its evidence.
  assert.equal(JSON.stringify(sealContainer).includes(PASSPHRASE), false, 'the passphrase is in the container');

  // Nothing about the passphrase may be in any committed container or in the
  // ledger, which is the privacy claim the whole fd-3 / secret-frame design is
  // for.
  for (const file of [policyFile, scanFile, resolveFile]) {
    const text = await readFile(file, 'utf8');
    assert.equal(text.includes(PASSPHRASE), false, `the passphrase reached ${file}`);
    assert.equal(text.includes('SEN1'), false, `a raw frame reached ${file}`);
  }
  const ledger = join(info.caseRoot, '04_审计与恢复', '.idempotency.jsonl');
  if (existsSync(ledger)) {
    const text = await readFile(ledger, 'utf8');
    assert.equal(text.includes(PASSPHRASE), false, 'the passphrase reached the ledger');
    for (const line of text.trim().split('\n').filter(Boolean))
      assert.doesNotThrow(() => JSON.parse(line), 'a ledger line is not JSON');
  }
});

test('a seal refused before the salt step writes no record', {
  timeout: 120_000,
}, async () => {
  const info = await makeCase('无解析案件');
  const controller = await makeController(info, async () => Buffer.from(PASSPHRASE, 'utf8'));
  // The seal's first gate is the resolution it is sealing, and there is none.  The
  // salt file is created *after* that gate and after the passphrase exists, so a
  // refusal here must leave the case exactly as it found it: no salt for a seal
  // that never happened, and no prompt for a passphrase nobody is going to use.
  const response = await send(controller, {
    protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId,
    action: 'vault.seal', clientToken: randomUUID(), resolutionDigest: 'f'.repeat(64),
  });
  assert.equal(response.ok, false);
  assert.equal(response.error.code, 'SENSITIVE_RESOLUTION_STALE');
  assert.equal(existsSync(join(info.caseRoot, '03_实体与映射', 'vault-passphrase.json')), false,
    'a refused seal created the salt record');
});

test('a write action with no collector is refused by name, and writes nothing', {
  skip: process.platform !== 'win32' || !existsSync(host),
  timeout: 300_000,
}, async () => {
  const info = await makeCase('无采集器案件');
  const controller = await makeController(info, undefined);
  const response = await send(controller, {
    protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId,
    action: 'vault.seal', clientToken: randomUUID(), resolutionDigest: 'f'.repeat(64),
  });
  assert.equal(response.ok, false);
  // "No collector is wired" and "the lawyer cancelled" are the same refusal from
  // the caller's side, and both are named: the alternative is deriving a key
  // from an empty secret.
  assert.equal(response.error.code, 'SENSITIVE_VAULT_KEY_UNAVAILABLE');
  assert.equal(existsSync(join(info.caseRoot, '03_实体与映射', 'mapping.json')), false,
    'a refused seal still wrote a product');
  assert.equal(existsSync(join(info.caseRoot, '03_实体与映射', 'vault-passphrase.json')), false,
    'a refused seal still wrote the salt record it would have derived from');
});

test('the channel refuses a malformed request without touching the engine', {
  timeout: 120_000,
}, async () => {
  const info = await makeCase('畸形请求案件');
  const controller = await makeController(info, undefined);
  const response = await send(controller, { protocolVersion: 1, requestId: randomUUID(),
    workspaceId: info.workspaceId, action: 'scan.run' });
  assert.equal(response.ok, false);
  assert.equal(response.error.code, 'INVALID_REQUEST');
});

// A case the session is not on is refused before the engine is reached: the
// check is `WORKSPACE_CONFLICT`, and it is the difference between "the lawyer
// switched case" and "this request is about another one".
test('a request for a case the session is not on is refused', {
  timeout: 120_000,
}, async () => {
  const info = await makeCase('会话案件');
  const other = await makeCase('其他案件');
  const controller = await makeController(info, undefined);
  const response = await send(controller, scanRequest(other, { policyDigest: 'a'.repeat(64) }));
  assert.equal(response.ok, false);
  assert.equal(response.error.code, 'WORKSPACE_CONFLICT');
});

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
// container is checked in full.  `scan.run` and the actions after it do too.  The
// paragraph that used to stand here said they did not - that the engine's module
// grant covered the material files and the output directory but nothing granted
// the *case root* the worker opens, so the job came back `INTERNAL_ERROR`.  That
// stopped being true and the claim is retired rather than left standing: the tests
// below assert `ok: true` and a committed container, and a green run of them is
// the reading that retired it.  Nothing here widens a grant to get there.
//
// The grant is deliberately *not* widened from this file.  `PathGrantService` is
// shared and already accepted (`path-grants.test.mjs` is green); adding a
// case-root resource to the module role changes what `inputIds` means, what the
// `.path-lease.json` journal records, and what `read()` addresses.  Widening a
// shared validator so a new test goes green is the one thing that must not
// happen here.

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { commitContainerSchema, verifyContainer } from '../../desktop/electron/case/commit-container.ts';
import { SENSITIVE_POLICY_VERSION } from '../../desktop/shared/sensitive-contract.ts';
// The harness - a real case, a real controller, the real host - is shared with
// `decision-regroup.test.mjs`.  It lives in the fixture because a second copy of
// "how a case is built" is a second answer to what a case is.
import { PASSPHRASE, aclEntries, defaultPolicy, digestOf, grantRecoveryRoot, host,
  makeCase, makeController, prepareSid, root, scanRequest, send } from './fixtures/case-engine-chain.mjs';

// ---- the harness is imported ----------------------------------------------
// Everything from here to the first test used to live in this file.  It moved to
// `fixtures/case-engine-chain.mjs` when `decision-regroup.test.mjs` needed the
// same case, controller and host: the fixture states what is real (the host, the
// worker, the engine, the store, the locks) and what cannot be (the window, and
// the passphrase dialog, which is the `collectSecret` seam the controller
// declares).  Nothing about it changed in the move.


// ---- end of the imported harness ------------------------------------------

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

// WB-03.  `resolve.decide`: the lawyer's own partition, run through the engine and
// committed as the case's resolution.  The same slot as `resolve.run` (§4.9.1 - a
// re-grouping changes the resolution the case is under, so there is one), a
// different action in the ledger, and two refusals that only exist on this path.
test('resolve.decide reaches the engine with the lawyer’s own partition', {
  skip: process.platform !== 'win32' || !existsSync(host),
  timeout: 900_000,
}, async () => {
  // Material the engine actually reports two *names* in.  Anchored names, because
  // an unanchored Chinese name is not a finding at all: the probe over the
  // engine's own resolution layer (`.runtime/probe/wb03-name-mentions.py`) reads
  // the default fixture text as one phone mention and no names, so a case built
  // on it could not have a `name` grouping to decide about.
  const info = await makeCase('重分组案件', { text: '原告张三，到庭。被告李四，到庭。\n' });
  const recoveryRoot = join(info.base, 'recovery');
  await mkdir(recoveryRoot, { recursive: true });
  const sid = prepareSid(randomUUID(), root, recoveryRoot);
  grantRecoveryRoot(recoveryRoot, sid);
  // A collector is wired because `vault.seal` refuses `SENSITIVE_VAULT_KEY_UNAVAILABLE`
  // *before* its body when there is none - so without one the last reading in this
  // test would be about the missing prompt rather than about the staleness gate.  The
  // assertion at the end is that the prompt was never reached: that gate sits inside
  // the body, ahead of `collectSecret()`.
  const collected = [];
  const controller = await makeController(info, async () => {
    const secret = Buffer.from(PASSPHRASE, 'utf8');
    collected.push(secret);
    return secret;
  });

  // `name` is the case's one *ambiguous* category (the engine's own list), and the
  // material carries two names - so this case can express a re-grouping at all.
  const policy = { protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId,
    action: 'policy.set', clientToken: randomUUID(),
    expectedPolicyDigest: digestOf(defaultPolicy()),
    policy: { policyVersion: SENSITIVE_POLICY_VERSION, enabled: ['name', 'phone'] } };
  const policyResponse = await send(controller, policy);
  assert.equal(policyResponse.ok, true, `policy.set refused: ${JSON.stringify(policyResponse)}`);

  const scan = await send(controller, scanRequest(info, { policyDigest: policyResponse.result.policyDigest }));
  assert.equal(scan.ok, true, `scan.run refused: ${JSON.stringify(scan)}`);
  const scanContainer = commitContainerSchema.parse(
    JSON.parse(await readFile(join(info.caseRoot, '04_审计与恢复', 'scan', 'receipt.commit.json'), 'utf8')));

  const resolveFile = join(info.caseRoot, '04_审计与恢复', 'resolve', 'receipt.commit.json');
  assert.equal(existsSync(resolveFile), false, 'this case has not resolved yet');
  const resolved = await send(controller, {
    protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId,
    action: 'resolve.run', clientToken: randomUUID(), scanReceiptDigest: digestOf(scanContainer.payload),
  });
  assert.equal(resolved.ok, true, `resolve.run refused: ${JSON.stringify(resolved)}`);
  const before = resolved.result;
  const beforeContainer = commitContainerSchema.parse(JSON.parse(await readFile(resolveFile, 'utf8')));
  assert.equal(beforeContainer.action, 'resolve.run');
  const beforeDigest = digestOf(beforeContainer.payload);
  const firstRead = await send(controller, { protocolVersion: 1, requestId: randomUUID(),
    workspaceId: info.workspaceId, action: 'resolve.receipt' });
  assert.equal(firstRead.ok, true, JSON.stringify(firstRead));
  assert.deepEqual(firstRead.result, before, 'the read must return the committed grouping without recomputing it');

  // The mentions the decision will be about, read off the receipt the engine just
  // produced rather than composed here: an id this fixture invented would be
  // refused by `decideSensitiveDecisions`, and the test would report its own
  // mistake as a product refusal.
  const names = before.documents.flatMap((document) => document.findings)
    .filter((finding) => finding.categoryId === 'name');
  assert.ok(names.length >= 2, `the case must have two names to re-group, saw ${JSON.stringify(names)}`);

  // A decision naming a mention this case does not have is refused **before the
  // engine** - the digest is the current one, so the refusal cannot be the
  // staleness gate, and the resolution on disk is untouched.
  const ghost = await send(controller, {
    protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId,
    action: 'resolve.decide', clientToken: randomUUID(),
    decisions: [{ kind: 'partition', clusters: [['ghost:999999']] }],
    expectedResolutionDigest: beforeDigest,
  });
  assert.equal(ghost.ok, false, `a decision naming a stranger was accepted: ${JSON.stringify(ghost)}`);
  assert.equal(ghost.error.code, 'SENSITIVE_RESOLUTION_DECISION_UNKNOWN');
  assert.equal(commitContainerSchema.parse(JSON.parse(await readFile(resolveFile, 'utf8'))).action, 'resolve.run',
    'the refused decide overwrote the resolution it was refused against');

  // The decision: the same two names, merged into one entity.  A merge rather
  // than a split because the engine's own default already separates them, so only
  // the merge can show that the decision was followed rather than echoed.
  const decided = await send(controller, {
    protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId,
    action: 'resolve.decide', clientToken: randomUUID(),
    decisions: [{ kind: 'partition', clusters: [names.map((finding) => finding.mentionId)] }],
    expectedResolutionDigest: beforeDigest,
  });
  assert.equal(decided.ok, true, `resolve.decide refused: ${JSON.stringify(decided)}`);
  const after = decided.result;
  const afterContainer = commitContainerSchema.parse(JSON.parse(await readFile(resolveFile, 'utf8')));
  // The same slot, and the container says which of the two actions wrote it.
  assert.equal(afterContainer.action, 'resolve.decide');
  assert.notEqual(digestOf(afterContainer.payload), beforeDigest,
    'the case is supposed to be under a different resolution now');
  const restarted = await makeController(info, undefined);
  const restored = await send(restarted, { protocolVersion: 1, requestId: randomUUID(),
    workspaceId: info.workspaceId, action: 'resolve.receipt' });
  assert.equal(restored.ok, true, JSON.stringify(restored));
  assert.deepEqual(restored.result, after,
    'a process restart must read the lawyer decision, not rerun and overwrite the old grouping');
  const wrongCase = await send(restarted, { protocolVersion: 1, requestId: randomUUID(),
    workspaceId: 'other-case', action: 'resolve.receipt' });
  assert.equal(wrongCase.ok, false);
  assert.equal(wrongCase.error.code, 'WORKSPACE_CONFLICT');

  const entityOf = (receipt, mentionId) => receipt.documents.flatMap((document) => document.findings)
    .find((finding) => finding.mentionId === mentionId).entityId;
  const [first, second] = names;
  assert.notEqual(entityOf(before, first.mentionId), entityOf(before, second.mentionId),
    'the fixture did not start from two entities, so a merge would prove nothing');
  assert.equal(entityOf(after, first.mentionId), entityOf(after, second.mentionId),
    'the decision was accepted but the grouping did not follow it');
  // The receipt echoes the decision it honoured, so what was asked and what came
  // of it cannot disagree.
  assert.deepEqual(after.decisions.map((echo) => echo.categoryId), ['name']);
  assert.deepEqual([...after.decisions[0].mentionIds].sort(),
    names.map((finding) => finding.mentionId).sort(), 'the echo names the mentions it was given');

  // §4.9.1's third reading, on the real path: the superseded resolution no longer
  // seals anything.  The refusal is the staleness gate and not the missing collector
  // (one is wired), and the prompt is never reached - which is the second reading.
  const seal = await send(controller, {
    protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId,
    action: 'vault.seal', clientToken: randomUUID(), resolutionDigest: beforeDigest,
  });
  assert.equal(seal.ok, false, `a seal against the superseded resolution was accepted: ${JSON.stringify(seal)}`);
  assert.equal(seal.error.code, 'SENSITIVE_RESOLUTION_STALE');
  assert.equal(collected.length, 0, 'a stale seal asked the lawyer for a passphrase it was never going to use');
  assert.equal(existsSync(join(info.caseRoot, '03_实体与映射', 'mapping.json')), false,
    'the stale refusal still wrote a seal product');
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

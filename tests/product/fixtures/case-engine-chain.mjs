// The harness for driving a request through the **real** controller into the
// **real** engine: a case assembled the way the store makes one, a controller
// wired the way `main.ts` wires it, and the two seams that cannot be real in a
// test (the window, which does not exist here, and the passphrase dialog, which
// is `collectSecret`).
//
// It lives here rather than in each test file because two files now need it -
// `case-controller-chain.test.mjs` (the three write actions) and
// `decision-regroup.test.mjs` (a decision that does not survive a re-grouping) -
// and a second copy of "how a case is built" is a second answer to what a case
// is.  The two would drift exactly when it mattered: when one of them was
// updated for a layout change and the other was not.
//
// What is real, and deliberately so: `handle()` -> task record -> `runCaseJob` ->
// `SidecarHost.exe` -> `sidecar_worker.py` -> the engine -> `commitReplace` ->
// disk.  A fixture receipt is *not* enough for these two files, because both are
// about what the engine answers.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, chmod, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after } from 'node:test';
import { createOwnedTestRoot } from '../../../tools/regression/owned-test-temp.mjs';
import { recoverCaseEngineTestJobs } from './case-engine-recovery.mjs';

import { createCaseController } from '../../../desktop/electron/case/case-controller.ts';
import { canonicalJson } from '../../../desktop/electron/case/commit-container.ts';
import { CaseSessionRegistry } from '../../../desktop/electron/case/session-registry.ts';
import { WorkspaceStore } from '../../../desktop/electron/workspace/workspace-store.ts';
import { sensitiveCategoryCatalog, sensitivePolicySchema } from '../../../desktop/shared/sensitive-contract.ts';

export const root = process.cwd();
export const host = join(root, 'out', 'native', 'SidecarHost.exe');
export const PASSPHRASE = 'synthetic-passphrase-not-a-real-one';
const fixtureCleanups = new Set();
after(async () => {
  const errors = [];
  for (const cleanup of fixtureCleanups) try { await cleanup(); } catch (error) { errors.push(error); }
  if (errors.length) throw new AggregateError(errors, 'case fixture cleanup failed; roots preserved');
}, { timeout: 1_800_000 });

/** The scan/resolve digests the controller compares are `sha256(canonical(...))`,
 *  not `sha256(JSON.stringify(..., sortedKeys))`: one canonicalisation of an
 *  object is the product's, and a test that sorted only the top level would
 *  disagree with it on any nested object. */
export const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
export const digestOf = (value) => sha256(Buffer.from(canonicalJson(value), 'utf8'));

export const catalogue = sensitiveCategoryCatalog;

/** The policy in force on a case that has never had one: every category the
 *  catalogue advertises, which is what the controller derives when there is no
 *  committed `policy.set`.  `policy.set` refuses a write whose
 *  `expectedPolicyDigest` is not this, so the first write has to name the digest
 *  it is replacing rather than an empty string. */
export const defaultPolicy = () => sensitivePolicySchema.parse({
  policyVersion: catalogue.policyVersion,
  enabled: catalogue.categories.map((entry) => entry.id),
});

/** `icacls <path> /grant *<sid>:(OI)(CI)(M)` - a recursive Modify.
 *
 *  This is deliberately *not* what the app's path service applies, and the name
 *  says so.  The service grants each material a file-level `read`, the job's own
 *  output directory, and the case root an `anchor` that reaches nothing under it
 *  (design §5.3.1).  Pointing this at a case root would hand the job the whole
 *  tree and make a passing test say nothing about the grants the product issues.
 *  It is kept for the one path the product does not grant at all: the recovery
 *  root, which the host itself needs. */
export function grantRecoveryRoot(path, sid) {
  const done = spawnSync('icacls', [path, '/grant', `*${sid}:(OI)(CI)(M)`], { encoding: 'utf8' });
  assert.equal(done.status, 0, `icacls failed: ${done.stderr}`);
}

/** The DACL entries `icacls` reports that name this container SID, one per line.
 *  Read back from the file system rather than remembered from what we asked for:
 *  the question "did the grant go away" is about the disk, not about the call. */
export function aclEntries(path, sid) {
  const done = spawnSync('icacls', [path], { encoding: 'utf8' });
  assert.equal(done.status, 0, `icacls failed: ${done.stderr}`);
  return done.stdout.split(/\r?\n/).filter((line) => line.includes(sid));
}

export const framed = (text) => {
  const body = Buffer.from(text, 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32BE(body.length);
  return Buffer.concat([header, body]);
};

export function decodeFrames(buffer) {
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
export function prepareSid(jobId, installRoot, recoveryRoot) {
  const child = spawnSync(host, [], {
    encoding: 'buffer', timeout: 120_000,
    input: framed(JSON.stringify({ protocolVersion: 1, type: 'host.prepare', jobId, installRoot, recoveryRoot })),
  });
  if (child.error) throw child.error;
  const events = decodeFrames(child.stdout ?? Buffer.alloc(0));
  const prepared = events.find((event) => event.event === 'prepared');
  if (!prepared) throw Error(`no prepared event: ${JSON.stringify(events)}`);
  return prepared.sid;
}

/** Assemble a case on disk in the layout the store makes, with one imported
 *  plain-text material recorded the way `importSelected` would: the receipt's
 *  `bytes` and `sha256` are checked against the file on every read, so they have
 *  to be the real readings of the real file.  `extension` carries the dot - it is
 *  the suffix appended to the material id on disk.
 *
 *  `text` is a parameter because a case that means to exercise the review family
 *  needs material that family can be *about*, and what the scanner reports is not
 *  guessable from the text: a probe over the engine's own resolution layer
 *  (`.runtime/probe/wb03-name-mentions.py`) reads the default text as **one phone
 *  mention and nothing else** - Chinese names are only reported when an anchor
 *  word carries them (原告/被告/证人/审判长) or an ID sits beside them.  The
 *  default is kept exactly as it was so the tests that came first are unmoved. */
export async function makeCase(label, { text: materialText, extension = '.txt', sourceBytes, storageVersion = 1, materialId: fixedMaterialId } = {}) {
  const owned = await createOwnedTestRoot('wb02-controller-');
  const base = owned.path;
  let store;
  const cleanup = async () => {
    recoverCaseEngineTestJobs(root, join(base, 'recovery'));
    if (store) await store.recover();
    await owned.remove({ recursive: true });
    fixtureCleanups.delete(cleanup);
  };
  fixtureCleanups.add(cleanup);
  const internalRoot = join(base, 'internal');
  const publishParent = join(base, 'publish');
  await mkdir(internalRoot, { recursive: true });
  await mkdir(publishParent, { recursive: true });
  store = new WorkspaceStore(internalRoot, '1.0.0');
  const summary = await (storageVersion === 2 ? store.createV2(publishParent, label) : store.create(publishParent, label));
  const { caseRoot } = await (storageVersion === 2 ? store.storageContext(summary.workspaceId) : store.importContext(summary.workspaceId));

  const batchId = randomUUID();
  const materialId = fixedMaterialId ?? randomUUID();
  const text = materialText ?? '张甲 同意向 李乙 支付人民币 100000 元。联系电话 13800000000。\n';
  const bytes = sourceBytes ?? Buffer.from(text, 'utf8');
  const materialDir = join(caseRoot, '01_原始材料', batchId);
  await mkdir(materialDir, { recursive: true });
  const materialPath = join(materialDir, `${materialId}${extension}`);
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
      materialId, name: `材料${extension}`, bytes: bytes.length, sha256: sha256(bytes),
      extension, importedAt: stamp,
      sourcePath: `C:\\source\\材料${extension}`, selectionRoot: 'C:\\source', relativeSource: `材料${extension}`,
      sourceSha256: sha256(bytes), mime: extension === '.pdf' ? 'application/pdf' : 'text/plain',
      sourceIdentity: { device: '1', inode: '1', mtimeNs: '1', ctimeNs: '1' },
    }],
    rejected: [],
  };
  const importDir = join(caseRoot, '00_任务配置', 'imports');
  await mkdir(importDir, { recursive: true });
  await writeFile(join(importDir, `${batchId}.json`), JSON.stringify(receipt));

  return { base, store, workspaceId: summary.workspaceId, caseRoot, materialId, cleanup };
}

/** The controller, wired the way `main.ts` wires it.  The session has to be
 *  *moved* onto the case, not merely constructed: `handle` refuses an envelope
 *  whose `workspaceId` is not the live one, and `switchTo` is the only door that
 *  sets it.  Going through the real state machine here also means the tests drive
 *  the same permission gate the app does. */
export async function makeController(caseInfo, collectSecret) {
  const session = new CaseSessionRegistry();
  const outcome = await session.switchTo(caseInfo.workspaceId, {
    prepare: async (next) => { await caseInfo.store.open(next); },
  });
  assert.equal(outcome.ok, true, `the session refused to open the case: ${JSON.stringify(outcome)}`);
  return createCaseController({
    store: caseInfo.store, session, installRoot: root,
    recoveryRoot: join(caseInfo.base, 'recovery'), scanTimeoutMs: 180_000,
    collectSecret,
  });
}

export const send = (controller, request) => controller.handle(request, () => true);

export const scanRequest = (info, extra = {}) => ({
  protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId,
  action: 'scan.run', clientToken: randomUUID(), policyDigest: '',
  materialIds: [info.materialId], timeoutMs: 180_000, ...extra,
});

/** `vault.seal`'s request, and the caller's own token so a test can re-send it. */
export const sealRequest = (info, resolutionDigest, clientToken = randomUUID()) => ({
  protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId,
  action: 'vault.seal', clientToken, resolutionDigest,
});

export const resolveRunRequest = (info, scanReceiptDigest, clientToken = randomUUID()) => ({
  protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId,
  action: 'resolve.run', clientToken, scanReceiptDigest,
});

export const resolveDecideRequest = (info, decisions, expectedResolutionDigest, clientToken = randomUUID()) => ({
  protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId,
  action: 'resolve.decide', clientToken, decisions, expectedResolutionDigest,
});

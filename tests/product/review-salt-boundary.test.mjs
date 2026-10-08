// WB-03.  The review salt's boundaries: where the value may appear, what carries
// only its fingerprint, and what a backup does and does not restore.
//
// The salt is **not** a secret - §3.4.5's rule for the vault's salt applies
// unchanged ("a salt may be written down; the key is the secret") - so nothing
// here scrubs anything.  What is fixed here is *where the value may be*:
//
//   * no shape the renderer, the Agent or the publication reads carries the value;
//     they carry the fingerprint, which is `sha256` of the salt and cannot be run
//     backwards into it, so the value is not reconstructible from what they hand
//     out;
//   * on a case that has been through a full review cycle the value occurs in
//     exactly **one** file on the whole restore unit - the record - and in no part
//     of the audit section, the publication section, the mapping section or the
//     parse products;
//   * a review cycle leaves `01_原始材料`, `02_解析中间产物`, `03_实体与映射` and
//     `05_发布暂存` byte for byte, which is §4.9.4's first two columns taken on the
//     real thing rather than on a claim;
//   * a restore that copies the case replays its decisions identically - possible
//     only if the salt travelled with the backup and no per-machine state is
//     involved - and the two asymmetric restores are answered as they should be:
//     a trail without its salt is refused and creates nothing, a salt without a
//     trail is a case nobody has decided in, and the first write **keeps** that
//     salt rather than drawing a new one.
//   * the salt is in **no grant** a job is given, while the mapping passphrase record
//     is the one extra read a seal may be granted.  This one is a **source reading** -
//     the code that builds the grant - and its runtime equivalent (a real job's lease
//     journal, or the ACL on the case root) is **not taken**.  The test says so itself,
//     because "the source says so" and "the disk says so" are two readings.
//
// Every "cannot be seen" reading has a control beside it.  A probe that walks a
// tree and reports no needle has to show that it *can* find one, or "not there"
// and "not looking" are the same reading - which is the failure this file exists
// to avoid making about itself.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createOwnedTestRoot } from '../../tools/regression/owned-test-temp.mjs';

import { ensureReviewSalt, readReviewSalt } from '../../desktop/electron/case/review-salt.ts';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { decisionTrailDigest } from '../../desktop/shared/decision-contract.ts';
import { call, exists, makeReviewCase, makeReviewController, refusal, repoRoot, saltFile } from './fixtures/review-channel-case.mjs';

const AUDIT = '04_审计与恢复';
const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const at = (root, rel) => join(root, ...rel.split('/'));

/** Every entry under `root`, directories included, as `/`-separated relative
 *  paths.  Directories are walked rather than filtered out because a restore has
 *  to recreate the empty ones too - `plainDirectory` refuses a case whose section
 *  directories are missing, so a copy that dropped them would make every later
 *  reading about the restore a reading about the copy. */
async function walkEntries(root, prefix = '') {
  const out = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push({ rel, directory: true }, ...await walkEntries(join(root, entry.name), rel));
    else out.push({ rel, directory: false });
  }
  return out;
}

/** Every file under `root`, as `/`-separated relative paths, sorted. */
const walkFiles = async (root) => (await walkEntries(root))
  .filter((entry) => !entry.directory).map((entry) => entry.rel).sort();

/** The files whose **bytes** contain the needle.  Bytes rather than a decoded
 *  string, because the reading being taken is "these bytes are on the disk"; and
 *  the needle is required to be long enough to be distinguishing, since a short
 *  one is a substring of any hex digest that happens to be lying around. */
async function scanFor(root, needle) {
  assert.ok(needle.length >= 32, `the needle must be distinguishing, saw ${needle.length} characters`);
  const bytes = Buffer.from(needle, 'utf8');
  const hits = [];
  for (const rel of await walkFiles(root)) {
    if ((await readFile(at(root, rel))).includes(bytes)) hits.push(rel);
  }
  return hits;
}

/** A fold over each file's name and digest, so two trees are compared without
 *  either of them being shipped.  `skip` drops whole sections by their name. */
async function treeDigest(root, { skip = [] } = {}) {
  const hash = createHash('sha256');
  const files = (await walkFiles(root)).filter((rel) => !skip.some((section) => rel.startsWith(`${section}/`)));
  for (const rel of files) hash.update(`${sha256(await readFile(at(root, rel)))}\t${rel}\n`);
  return { digest: hash.digest('hex'), files: files.length };
}

/** A restore, performed the way a restore is: every byte read and written out
 *  again.  A recursive copy helper is deliberately not used - this channel does
 *  not run one - and writing the files out one at a time is what makes the
 *  byte-for-byte comparison afterwards mean something. */
async function copyTree(source, target) {
  for (const entry of await walkEntries(source)) {
    const to = at(target, entry.rel);
    if (entry.directory) { await mkdir(to, { recursive: true }); continue; }
    await mkdir(dirname(to), { recursive: true });
    await writeFile(to, await readFile(at(source, entry.rel)));
  }
  return treeDigest(target);
}

/** The same case at another root: what a restore onto another machine is. */
const infoAt = (info, base) => ({ ...info, base,
  store: new WorkspaceStore(join(base, 'internal'), '1.0.0'),
  caseRoot: join(base, 'internal', info.workspaceId) });

const viewOf = async (info, controller) => {
  const listed = await call(info, controller, 'review.list');
  assert.equal(listed.ok, true, JSON.stringify(listed));
  return listed.result;
};

const decisionRequest = (info, view, extra = {}) => ({ clientToken: randomUUID(), kind: 'keep',
  rowId: view.rows[0].rowId, actor: '刘律师', expectedDecisionDigest: decisionTrailDigest({ records: [] }),
  ...extra });

/** One decision and one batch: the two writes the review era has, and the cycle
 *  every boundary here is measured across. */
async function fullCycle(info, controller) {
  const view = await viewOf(info, controller);
  const decided = await call(info, controller, 'review.decide', decisionRequest(info, view));
  assert.equal(decided.ok, true, JSON.stringify(decided));
  const documents = [...new Set(view.rows.map((row) => row.documentId))].sort();
  const plan = await call(info, controller, 'batch.plan', { kind: 'replace', method: 'confirm',
    axis: 'document', values: [documents[0]], token: null });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  const applied = await call(info, controller, 'batch.apply', { kind: 'replace', method: 'confirm',
    axis: 'document', values: [documents[0]], token: null, scopeDigest: plan.result.scopeDigest,
    actor: '刘律师', expectedDecisionDigest: decisionTrailDigest(decided.result), clientToken: randomUUID() });
  assert.equal(applied.ok, true, JSON.stringify(applied));
  return { view, decided, applied };
}

test('no shape the renderer, the Agent or the publication reads carries the value', async () => {
  const contracts = await walkFiles(join(repoRoot, 'contracts'));
  const naming = async (field) => {
    const hits = [];
    for (const rel of contracts) {
      if ((await readFile(at(join(repoRoot, 'contracts'), rel), 'utf8')).includes(`"${field}"`)) hits.push(rel);
    }
    return hits.sort();
  };

  // The control comes first: if the walk could not see a field name at all, the
  // reading below would be an empty set for the wrong reason.
  const fingerprint = await naming('saltFingerprint');
  assert.ok(fingerprint.length >= 3, `the walk must be able to see the fingerprint: ${fingerprint.join(', ')}`);
  for (const rel of ['review/decision-v1.json', 'review/batch-v1.json', 'ipc/case-response-v1.json'])
    assert.ok(fingerprint.includes(rel), `${rel} must carry the fingerprint, saw ${fingerprint.join(', ')}`);

  const value = await naming('saltHex');
  const outsideTheOtherSalt = value.filter((rel) => !rel.startsWith('sensitive/'));
  assert.deepEqual(outsideTheOtherSalt, [],
    `no review, publication, agent or renderer shape may carry the value: ${outsideTheOtherSalt.join(', ')}`);
  // Named rather than left as a remainder: the one shape on the repository that
  // has a `saltHex` field is the mapping passphrase record's, which is a
  // *different* salt on a different path with a different version.
  assert.deepEqual(value, ['sensitive/passphrase-kdf-v1.json'], `saw ${value.join(', ')}`);
});

test('a full review cycle leaves the value in exactly one file, and the fingerprint in the trail', async () => {
  const info = await makeReviewCase('边界值一处');
  const controller = await makeReviewController(info);
  await fullCycle(info, controller);

  const read = await readReviewSalt(info.caseRoot);
  assert.equal(read.kind, 'ok', `the cycle must have created the record: ${JSON.stringify(read)}`);
  const { saltHex, saltSha256 } = read.record;
  // Spelled **literally**, `/`-separated the way the walk reports it, and not
  // taken from `REVIEW_SALT_RELATIVE`.  An expectation imported from the product
  // moves with the product: relocating the record into `04_审计与恢复` - the thing
  // this section exists to prevent - would move the expectation with it and the
  // check would report nothing.  The literal is what makes the address a reading.
  const recordPath = `internal/${info.workspaceId}/00_任务配置/review-salt.json`;

  const inValue = await scanFor(info.base, saltHex);
  assert.deepEqual(inValue, [recordPath],
    `the value must be in the record and nowhere else: ${inValue.join(', ')}`);

  // The control: the fingerprint *is* readable on the case, in the trail header,
  // so "the probe found nothing" cannot be a probe that finds nothing.
  const header = `internal/${info.workspaceId}/${AUDIT}/decision-v2-header.json`;
  const inFingerprint = await scanFor(info.base, saltSha256);
  assert.ok(inFingerprint.includes(header), `the header must carry the fingerprint: ${inFingerprint.join(', ')}`);
  assert.equal(inFingerprint.includes(recordPath), true, 'and the record is where the fingerprint is spelled too');

  // A record names the values it settles by digest, never by the value.
  const records = (await readdir(join(info.caseRoot, AUDIT))).filter((name) => name.startsWith('decision-v2-0'));
  assert.ok(records.length >= 1, 'the cycle must have written a record');
  const text = await readFile(join(info.caseRoot, AUDIT, records[0]), 'utf8');
  assert.match(text, /"valueDigest":"[0-9a-f]{64}"/, 'a record names values by digest');
  const valueInRecords = (await Promise.all(records.map((name) => readFile(join(info.caseRoot, AUDIT, name), 'utf8'))))
    .filter((each) => each.includes(saltHex));
  assert.deepEqual(valueInRecords, [], 'and never by the value the salt produces');
});

test('a review cycle does not touch the sections a publication copies', async () => {
  const info = await makeReviewCase('边界发布面');
  const controller = await makeReviewController(info);
  const written = ['00_任务配置', AUDIT];

  const before = await treeDigest(info.caseRoot, { skip: written });
  const auditBefore = await treeDigest(join(info.caseRoot, AUDIT));
  // A comparison between two empty trees would pass for the wrong reason.
  assert.ok(before.files >= 2, `the fixture must have sections to protect, saw ${before.files} files`);

  await fullCycle(info, controller);

  const after = await treeDigest(info.caseRoot, { skip: written });
  const auditAfter = await treeDigest(join(info.caseRoot, AUDIT));
  assert.deepEqual(after, before, 'the materials, the parse products, the mapping and the staging are byte for byte');
  assert.notEqual(auditAfter.digest, auditBefore.digest, 'and the audit section is where the cycle wrote');
});

test('no action the renderer or the Agent may call hands back the value', async () => {
  const info = await makeReviewCase('边界可读面');
  const controller = await makeReviewController(info);
  await fullCycle(info, controller);
  const read = await readReviewSalt(info.caseRoot);
  assert.equal(read.kind, 'ok');
  const { saltHex, saltSha256 } = read.record;

  const reads = ['review.list', 'review.preview', 'decisions.state',
    'policy.catalog', 'policy.get', 'task.status', 'scan.receipt'];
  const accepted = [];
  const rest = [];
  for (const action of reads) {
    const response = await call(info, controller, action);
    if (response.ok) accepted.push(action); else rest.push(`${action} → ${refusal(response)}`);
  }
  // Skipping a neighbour's refusal is fine; skipping one of these three is not,
  // because they are the reads this boundary is about.
  for (const action of ['review.list', 'review.preview', 'decisions.state'])
    assert.ok(accepted.includes(action), `${action} must answer on this case: ${rest.join(', ')}`);

  for (const action of accepted) {
    const response = await call(info, controller, action);
    assert.equal(JSON.stringify(response).includes(saltHex), false, `${action} must not hand back the value`);
  }
  // The control: one of them does hand back the fingerprint, so the scan above is
  // reading a payload that carries salt-derived material.
  const state = await call(info, controller, 'decisions.state');
  assert.equal(state.ok, true);
  assert.equal(JSON.stringify(state).includes(saltSha256), true, 'the state carries the fingerprint');
});

test('a restore that copies the case replays its decisions, so the salt travelled with it', async t => {
  const info = await makeReviewCase('边界备份');
  const controller = await makeReviewController(info);
  await fullCycle(info, controller);
  const before = await call(info, controller, 'decisions.state');
  assert.equal(before.ok, true, JSON.stringify(before));
  const original = await readFile(saltFile(info));

  const restoredRoot = await createOwnedTestRoot('wb03-restore-');
  const restoreBase = restoredRoot.path;
  t.after(async () => {
    await restoredRoot.remove({ recursive: true });
    assert.equal(await exists(restoreBase), false, 'restored workspace must not remain');
  });
  const copied = await copyTree(info.base, restoreBase);
  const restored = infoAt(info, restoreBase);
  assert.deepEqual(await readFile(saltFile(restored)), original, 'the record travelled byte for byte');
  assert.ok(copied.files >= 2, `a restore of nothing would prove nothing, saw ${copied.files} files`);

  const fresh = await makeReviewController(restored);
  const after = await call(restored, fresh, 'decisions.state');
  assert.equal(after.ok, true, `the restored case must replay: ${JSON.stringify(after)}`);
  assert.deepEqual(after.result, before.result,
    'every field of the state is the same, which is only possible under the same salt');
  assert.equal(after.result.saltFingerprint, (await readReviewSalt(restored.caseRoot)).record.saltSha256);
});

test('a restored trail without its salt is refused, and nothing is created to cover for it', async () => {
  const info = await makeReviewCase('边界有迹无盐');
  const controller = await makeReviewController(info);
  const view = await viewOf(info, controller);
  assert.equal((await call(info, controller, 'review.decide', decisionRequest(info, view))).ok, true);
  await rm(saltFile(info));

  const restarted = await makeReviewController(info);
  assert.equal(refusal(await call(info, restarted, 'decisions.state')), 'SENSITIVE_DECISION_JOURNAL_TAMPERED',
    'a trail whose binding cannot be checked is not reported as an empty case');
  assert.equal(refusal(await call(info, restarted, 'review.decide', decisionRequest(info, view))),
    'SENSITIVE_DECISION_JOURNAL_TAMPERED', 'and it is refused before anything is written');
  assert.equal(await exists(saltFile(info)), false, 'no fresh salt was drawn to make the trail readable again');
  const trail = (await readdir(join(info.caseRoot, AUDIT))).filter((name) => name.startsWith('decision-')).sort();
  assert.equal(trail.length, 2, `the evidence stays where it was: ${trail.join(', ')}`);
});

test('the review salt is in no grant a job is given, and the passphrase record is', async () => {
  // **A source reading, and labelled as one.**  There is no enumerable per-action
  // grant table to query at runtime, so what is read here is the code that *builds*
  // the grant (`engine-session.ts`'s `grantModule` call) and the two path services
  // that would have to name a resource for it to be reachable.  The runtime
  // equivalent - the lease journal of a real job, or the ACL applied to the case root
  // - is **not taken**, and it needs a real job to take: named here rather than
  // implied, because "the source says so" and "the disk says so" are two readings.
  const engineSession = await readFile(join(repoRoot, 'desktop', 'electron', 'case', 'engine-session.ts'), 'utf8');
  const pathServices = await Promise.all(['path-grant-service.ts', 'path-recovery.ts']
    .map(async (name) => await readFile(join(repoRoot, 'desktop', 'electron', 'paths', name), 'utf8')));

  // The control first: the file must be the one where grants are built from a named
  // record path, or "the review salt is not there" would be a statement about a file
  // that names nothing at all.
  assert.match(engineSession, /SALT_FILE_RELATIVE/,
    'the grant construction must be reachable in this file: it is where a record path is named');
  assert.match(engineSession, /const extraReads = request\.action === 'vault\.seal'/,
    'and the one extra read a job may be granted is gated on the seal action');

  // What a module grant covers, from the code: the case's imported material ids (read
  // from the same receipt the engine's documents come from) and one output directory
  // under `02_解析中间产物`.  Neither is the configuration section the review salt
  // lives in, and the only named extra read is the *passphrase* record.
  assert.equal(engineSession.includes('REVIEW_SALT'), false,
    'the review salt is not named anywhere in the engine session');
  assert.equal(engineSession.includes('review-salt'), false,
    'nor by its file name: `SALT_FILE_RELATIVE` is the mapping passphrase record, a different record');
  for (const source of pathServices)
    assert.equal(source.includes('review-salt') || source.includes('REVIEW_SALT'), false,
      'and neither path service can name a resource the grant does not');
});

test('a salt without a trail is a case nobody decided in, and the first write keeps that salt', async () => {
  const info = await makeReviewCase('边界有盐无迹');
  const ensured = await ensureReviewSalt(info.caseRoot, { hasTrail: false });
  assert.equal(ensured.kind, 'ok', JSON.stringify(ensured));
  assert.equal(ensured.created, true);
  const kept = await readFile(saltFile(info));

  const controller = await makeReviewController(info);
  const state = await call(info, controller, 'decisions.state');
  assert.equal(state.ok, true, JSON.stringify(state));
  assert.deepEqual(state.result.records, [], 'a salt alone does not imply that anything was decided');
  assert.equal(state.result.saltFingerprint, ensured.record.saltSha256);

  const view = await viewOf(info, controller);
  const decided = await call(info, controller, 'review.decide', decisionRequest(info, view));
  assert.equal(decided.ok, true, JSON.stringify(decided));
  assert.deepEqual(await readFile(saltFile(info)), kept, 'the record was kept, not drawn again');
  const header = JSON.parse(await readFile(join(info.caseRoot, AUDIT, 'decision-v2-header.json'), 'utf8'));
  assert.equal(header.saltFingerprint, ensured.record.saltSha256,
    'and the trail the write made is bound to the salt that was already there');
});

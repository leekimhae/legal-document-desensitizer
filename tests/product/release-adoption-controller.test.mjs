import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createReleaseAdoptionController }
  from '../../desktop/electron/release/release-adoption-controller.ts';

import { releaseIntentFixture } from './helpers/release-intent-fixture.mjs';
import { openReleasePointerIntent, pointerBytes } from '../../desktop/electron/release/release-pointer-intent.ts';

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const releaseId = randomUUID();
const previewDigest = 'a'.repeat(64);
const report = Buffer.from('{"safe":true}\n');
const provenance = { sourcePlanDigest: 'b'.repeat(64),
  indexDigest: 'c'.repeat(64), reportDigest: sha(report) };
const entries = [
  { path: 'safety-report.json', byteSize: report.length, digest: sha(report) },
  { path: '案件材料索引.md', byteSize: 2, digest: sha(Buffer.from('#\n')) },
];
const manifest = { schemaVersion: 1, releaseVersion: 'atomic-release-v1', releaseId,
  entries, counts: { entryCount: 2, byteCount: report.length + 2 },
  contentDigest: sha(JSON.stringify(entries.map((entry) => ({
    byteSize: entry.byteSize, digest: entry.digest, path: entry.path })))), provenance };
const manifestBytes = Buffer.from(JSON.stringify(manifest));
const before = Buffer.from('{"schemaVersion":1,"releaseId":null,"manifestSha256":null}\n');
const after = pointerBytes({ releaseId, manifestSha256: sha(manifestBytes) });
const input = { protocolVersion: 1, requestId: randomUUID(), action: 'release.recover',
  workspaceId: 'case-a', adopt: true, releaseId, expectedPreviewDigest: previewDigest,
  clientToken: randomUUID() };

const snapshot = () => ({ readiness: { ready: true, blockers: [], previewDigest },
  safeText: { releaseId, contextDigest: 'd'.repeat(64), reportDigest: provenance.reportDigest,
    files: [{ name: 'documents/doc.md', bytes: 3 },
      { name: 'safety-report.json', bytes: report.length }] }, safePages: [] });

async function fixture(t, changes = {}) {
  const disk = await releaseIntentFixture(t);
  await writeFile(join(disk.publishRoot, 'current.json'), before);
  const observedBefore = changes.prepareBefore ? await changes.prepareBefore(disk) : before;
  const calls = [];
  const pointer = [observedBefore, observedBefore, after];
  const controller = createReleaseAdoptionController({
    store: disk.store,
    planJob: async () => ({ releaseId, ...provenance, candidateContentDigest: manifest.contentDigest, manifestDigest: sha(manifestBytes),
      materialByteSizes: [3], reportBytes: report.length, indexBytes: 2 }),
    readFacts: async () => ({ unclaimed: [releaseId], manifestBytes, reportBytes: report }),
    readPointer: async () => pointer.shift(),
    recoverJob: async (job) => {
      calls.push(job);
      await writeFile(join(disk.publishRoot, 'current.json'), after);
      return { pointerRepaired: true, current: { releaseId,
        manifestSha256: sha(manifestBytes) },
      actions: [`repaired-pointer:${releaseId}`], unreferenced: [] };
    }, ...changes,
    caseController: { withReleasePointerScope: async (workspaceId, operation) => await operation({ broker: disk.broker, workspaceId, signal: new AbortController().signal }),
      withReleasePlanSnapshot: async (_input, callback, beforeReadiness) => {
        await beforeReadiness?.(disk.broker);
        return await callback(snapshot(), new AbortController().signal);
      }, ...changes.caseController },
  });
  return { controller, calls };
}

test('adoption recomputes plan and observes the pointer after named recovery', async (t) => {
  const { controller, calls } = await fixture(t);
  const result = await controller.adopt(input, new AbortController().signal);
  assert.equal(result.ok, true);
  assert.equal(result.result.current.releaseId, releaseId);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].releaseId, releaseId);
  assert.equal(calls[0].expectedPointerSha256, sha(before));
  assert.equal(calls[0].expectedManifestSha256, sha(manifestBytes));
  const replay = await controller.adopt({ ...input, requestId: randomUUID() }, new AbortController().signal);
  assert.deepEqual(replay.result, result.result);
  assert.equal(calls.length, 1, 'replay does not rerun readiness or recovery');
  assert.equal(controller.wasApplied(result), true);
  assert.equal(controller.wasApplied(replay), false, 'replay preserves current grants');
});

test('pointer changes during H1 readiness cannot become the adoption baseline', async (t) => {
  let current = before, writes = 0;
  const drifted = Buffer.from(JSON.stringify({ schemaVersion: 1, releaseId: randomUUID(),
    manifestSha256: 'f'.repeat(64) }) + '\n');
  const { controller } = await fixture(t, {
    readPointer: async () => current,
    caseController: { withReleasePlanSnapshot: async (_input, callback, beforeReadiness) => {
      await beforeReadiness?.();
      current = drifted; // Another writer changes the pointer while H1 is recomputed.
      return await callback(snapshot(), new AbortController().signal);
    } },
    recoverJob: async () => {
      writes++; current = after;
      return { pointerRepaired: true, current: { releaseId, manifestSha256: sha(manifestBytes) },
        actions: [`repaired-pointer:${releaseId}`], unreferenced: [] };
    },
  });
  await assert.rejects(controller.adopt(input, new AbortController().signal),
    (error) => error.code === 'SENSITIVE_PUBLISH_POINTER_DRIFT');
  assert.equal(writes, 0); assert.deepEqual(current, drifted);
});

test('an adapter that omits or repeats the H1 baseline hook fails closed', async (t) => {
  for (const repeats of [0, 2]) {
    const { controller, calls } = await fixture(t, { caseController: {
      withReleasePlanSnapshot: async (_input, callback, beforeReadiness) => {
        for (let i = 0; i < repeats; i++) await beforeReadiness();
        return await callback(snapshot(), new AbortController().signal);
      },
    } });
    await assert.rejects(controller.adopt(input, new AbortController().signal),
      (error) => error.code === 'ISOLATION_REQUIRED');
    assert.deepEqual(calls, []);
  }
});

test('changed plan and pointer refuse before any recovery job', async (t) => {
  const changedPlan = await fixture(t, { planJob: async () => ({ releaseId, ...provenance,
    sourcePlanDigest: 'e'.repeat(64), candidateContentDigest: manifest.contentDigest, manifestDigest: sha(manifestBytes), materialByteSizes: [3],
    reportBytes: report.length, indexBytes: 2 }) });
  await assert.rejects(changedPlan.controller.adopt(input, new AbortController().signal),
    (error) => error.code === 'SENSITIVE_RELEASE_PLAN_STALE');
  assert.equal(changedPlan.calls.length, 0);

  const pointer = [before, Buffer.from(before.toString() + '\n')];
  const drift = await fixture(t, { readPointer: async () => pointer.shift() });
  await assert.rejects(drift.controller.adopt(input, new AbortController().signal),
    (error) => error.code === 'SENSITIVE_PUBLISH_POINTER_DRIFT');
  assert.equal(drift.calls.length, 0);
});

test('every stale or unprovable candidate refuses before the pointer writer', async (t) => {
  const cases = [
    ['readiness blocked by stale image', {
      caseController: { withReleasePlanSnapshot: async () => {
        throw Object.assign(Error('IMAGE_STALE'), {
          code: 'SENSITIVE_RELEASE_PLAN_STALE', blockers: ['IMAGE_STALE'],
        });
      } },
    }, 'SENSITIVE_RELEASE_PLAN_STALE'],
    ['changed policy or decision', { planJob: async () => ({ releaseId,
      ...provenance, sourcePlanDigest: 'e'.repeat(64), candidateContentDigest: manifest.contentDigest, manifestDigest: sha(manifestBytes), materialByteSizes: [3],
      reportBytes: report.length, indexBytes: 2 }) }, 'SENSITIVE_RELEASE_PLAN_STALE'],
    ['changed safety report', { readFacts: async () => ({
      unclaimed: [releaseId], manifestBytes, reportBytes: Buffer.from('changed'),
    }) }, 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT'],
    ['candidate absent', { readFacts: async () => ({
      unclaimed: [], manifestBytes, reportBytes: report,
    }) }, 'SENSITIVE_PUBLISH_NO_VERSION'],
    ['unprovable source digest', { readFacts: async () => ({
      unclaimed: [releaseId], manifestBytes: Buffer.from(JSON.stringify({
        ...manifest, provenance: { ...provenance, sourcePlanDigest: null },
      })), reportBytes: report,
    }) }, 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT'],
    ['pointer changed at write', { readPointer: (() => {
      const values = [before, Buffer.from(before.toString() + '\n')];
      return async () => values.shift();
    })() }, 'SENSITIVE_PUBLISH_POINTER_DRIFT'],
  ];
  for (const [name, changes, code] of cases) {
    const { controller, calls } = await fixture(t, changes);
    await assert.rejects(controller.adopt(input, new AbortController().signal),
      (error) => error.code === code, name);
    assert.equal(calls.length, 0, `${name}: pointer writer was reached`);
  }
});

test('rewritten candidate content refuses with pointer and candidate files unchanged', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'wb04a-adoption-rewrite-'));
  t.after(async () => { await rm(root, { recursive: true, force: true }); });
  for (const [name, body] of [['safety-report.json', Buffer.from('{"safe":false}\n')],
    ['案件材料索引.md', Buffer.from('!\n')]]) {
    const candidate = join(root, randomUUID());
    await mkdir(candidate);
    const pointer = join(candidate, 'current.json');
    const changedEntries = entries.map((entry) => entry.path === name
      ? { ...entry, byteSize: body.length, digest: sha(body) } : entry);
    const changed = { ...manifest, entries: changedEntries,
      counts: { entryCount: changedEntries.length,
        byteCount: changedEntries.reduce((sum, entry) => sum + entry.byteSize, 0) },
      contentDigest: sha(JSON.stringify(changedEntries.map((entry) => ({
        byteSize: entry.byteSize, digest: entry.digest, path: entry.path })))),
    };
    await writeFile(pointer, before);
    await writeFile(join(candidate, 'manifest.json'), JSON.stringify(changed));
    await writeFile(join(candidate, 'safety-report.json'), name === 'safety-report.json' ? body : report);
    await writeFile(join(candidate, '案件材料索引.md'), name === '案件材料索引.md' ? body : '#\n');
    const snapshot = async () => await Promise.all((await readdir(candidate)).sort()
      .map(async (file) => [file, sha(await readFile(join(candidate, file)))]));
    const initial = await snapshot();
    let writerCalls = 0;
    const { controller } = await fixture(t, {
      readFacts: async () => ({ unclaimed: [releaseId],
        manifestBytes: await readFile(join(candidate, 'manifest.json')),
        reportBytes: await readFile(join(candidate, 'safety-report.json')) }),
      readPointer: async () => await readFile(pointer),
      recoverJob: async () => { writerCalls++; throw Error('pointer writer reached'); },
    });
    await assert.rejects(controller.adopt(input, new AbortController().signal),
      (error) => error.code === 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT', name);
    assert.equal(writerCalls, 0, name);
    assert.deepEqual(await readFile(pointer), before, name);
    assert.deepEqual(await snapshot(), initial, name);
  }
});

test('guarded adoption carries old independently observed durable history before replacing current',async t=>{
  const oldId=randomUUID(), oldCurrent={releaseId:oldId,manifestSha256:'f'.repeat(64)};
  const oldPointer=pointerBytes(oldCurrent);
  const {controller,calls}=await fixture(t, {prepareBefore:async disk=>{
    const publication={protocolVersion:1,requestId:randomUUID(),workspaceId:'case-a',
      action:'release.publish',releaseId:oldId,planDigest:'a'.repeat(64),
      expectedPreviewDigest:previewDigest,reviewer:'lawyer-1',clientToken:randomUUID()};
    const pending=await openReleasePointerIntent(disk.broker,disk.store,publication);
    await pending.begin({current:oldCurrent,reached:[]},'d'.repeat(64));
    await writeFile(join(disk.publishRoot,'current.json'),oldPointer);
    return oldPointer;
  }});
  const response=await controller.adopt({...input,clientToken:randomUUID()},new AbortController().signal);
  assert.equal(response.ok,true);
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].publishedWitness,{...oldCurrent,
    expectedPointerSha256:sha(oldPointer),previousReleaseId:null});
  assert.equal(calls[0].expectedPointerSha256,sha(oldPointer));
  assert.equal(calls[0].releaseId,releaseId,'history witness never replaces lawyer-selected target');
});

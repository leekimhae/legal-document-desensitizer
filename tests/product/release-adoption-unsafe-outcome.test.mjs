import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { releaseIntentFixture } from './helpers/release-intent-fixture.mjs';
import { pointerBytes } from '../../desktop/electron/release/release-pointer-intent.ts';
import { PathError } from '../../desktop/electron/paths/native-broker.ts';
import { SidecarError } from '../../desktop/electron/sidecar/supervisor.ts';
import { runPublicationInLock } from '../../desktop/electron/release/publication-lock.ts';
import { cleanupReleasePlanJob, ReleasePlanCleanupError }
  from '../../desktop/electron/release/plan-job-cleanup.ts';

// The real outer controller and named error mapper execute unchanged. All its
// imports are real except two Native disk readers, whose inputs stay in memory.
// The real adoption controller, lock/finally and cleanup helper still execute.
const controllerUrl = new URL('../../desktop/electron/release/release-controller.ts', import.meta.url);
const source = await readFile(controllerUrl, 'utf8');
const tree = ts.createSourceFile('release-controller.ts', source, ts.ScriptTarget.Latest, true);
const imported = new Map();
for (const statement of tree.statements) {
  if (!ts.isImportDeclaration(statement) || statement.importClause?.isTypeOnly) continue;
  const names = statement.importClause?.namedBindings;
  if (!names || !ts.isNamedImports(names)) continue;
  const runtimeNames = names.elements.filter(item => !item.isTypeOnly);
  if (!runtimeNames.length) continue;
  const module = await import(new URL(statement.moduleSpecifier.text, controllerUrl).href);
  for (const item of runtimeNames) imported.set(item.name.text, module[(item.propertyName ?? item.name).text]);
}
const declarations = ['namedFailure', 'createReleaseController'].map(name => {
  const declaration = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.ok(declaration, `production ${name} exists`);
  return declaration.getText(tree).replace(/^export\s+/u, '');
});
const code = ts.transpileModule(declarations.join('\n'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText;
const names = [...imported.keys()];
const instantiate = new Function(...names, code + '\nreturn createReleaseController;');

const sha = value => createHash('sha256').update(value).digest('hex');
const previewDigest = 'a'.repeat(64), contextDigest = 'b'.repeat(64);
const renderDigest = 'c'.repeat(64), sourcePlanDigest = 'd'.repeat(64);
const JOB = '11111111-2222-4333-8444-555555555555';

async function fixture(t, { postReadCode = null, recoverThrows = false, cleanupFails = false,
  preReadAt = null, preReadCode = 'PATH_CHANGED' } = {}) {
  const workspaceId = randomUUID(), releaseId = randomUUID(), oldRelease = randomUUID();
  const disk = await releaseIntentFixture(t);
  const caseRoot = disk.caseRoot;
  const packagePath = join(caseRoot, '02_解析中间产物', JOB, 'publish-safe-text');
  const report = Buffer.from('{"safe":true}\n'), document = Buffer.from('abc'), index = Buffer.from('#\n');
  const provenance = { sourcePlanDigest, indexDigest: sha(index), reportDigest: sha(report) };
  const entries = [['documents/doc.md', document], ['safety-report.json', report], ['案件材料索引.md', index]]
    .map(([path, bytes]) => ({ path, byteSize: bytes.length, digest: sha(bytes) }));
  const manifest = { schemaVersion: 1, releaseVersion: 'atomic-release-v1', releaseId,
    entries, counts: { entryCount: entries.length, byteCount: document.length + report.length + index.length },
    contentDigest: sha(JSON.stringify(entries.map(entry => ({ byteSize: entry.byteSize, digest: entry.digest, path: entry.path })))),
    provenance };
  const manifestBytes = Buffer.from(JSON.stringify(manifest));
  const current = { releaseId, manifestSha256: sha(manifestBytes) };
  const oldPointer = Buffer.from(JSON.stringify({ schemaVersion: 1, releaseId: oldRelease,
    manifestSha256: 'e'.repeat(64) }) + '\n');
  const newPointer = pointerBytes(current);
  let pointer = oldPointer;
  await writeFile(join(disk.publishRoot, 'current.json'), oldPointer);
  const facts = { pointerReads: 0, recoverWrites: 0, cleanupCalls: 0, removalAttempts: 0,
    cleanupError: null };
  const broker = {
    ...disk.broker,
    async inspect(path, check) {
      if (path === join(caseRoot, '02_解析中间产物', JOB) || path === packagePath)
        return { directory: true, identity: 'job-id' };
      return await disk.broker.inspect(path, check);
    },
    async remove() {
      facts.removalAttempts++;
      if (cleanupFails) throw new PathError('PATH_DENIED');
    },
  };
  const safeText = { releaseId, contextDigest, reportDigest: provenance.reportDigest,
    packagePath, jobIdentity: 'job-id', files: [
      { name: 'documents/doc.md', bytes: document.length },
      { name: 'safety-report.json', bytes: report.length },
    ] };
  const ready = { ready: true, blockers: [], contextDigest: 'f'.repeat(64), previewDigest, renderDigest };
  const caseController = {
    withReleasePointerScope: async (workspaceId, operation) => await operation({ broker, workspaceId, signal: new AbortController().signal }),
    async withReleasePlanSnapshot(_input, callback, beforeReadiness) {
      return await runPublicationInLock({
        withLock: async inside => await inside(broker), beforeReadinessInLock: beforeReadiness,
        verifyPreviewWitnessInLock: async () => ({ expectedPreviewDigest: previewDigest }),
        readinessInLock: async () => ready,
        prepareInLock: async () => ({ safeText, manifest: { renderDigest } }),
        bindPagesInLock: async () => [], beforePublishInLock: async () => {},
        cleanupPreparedInLock: async (sameBroker, prepared) => {
          facts.cleanupCalls++;
          try { await cleanupReleasePlanJob(sameBroker, caseRoot, prepared.safeText); }
          catch (error) { facts.cleanupError = error; throw error; }
        },
      }, async snapshot => await callback({ ...snapshot, finalContextDigest: contextDigest },
        new AbortController().signal));
    },
  };
  const memoryReaders = {
    readAdoptionFacts: async (_deps, observedWorkspace, observedRelease) => {
      assert.equal(observedWorkspace, workspaceId); assert.equal(observedRelease, releaseId);
      return { unclaimed: [releaseId], manifestBytes, reportBytes: report };
    },
    readAdoptionPointer: async (_store, observedWorkspace) => {
      assert.equal(observedWorkspace, workspaceId);
      facts.pointerReads++;
      if (facts.pointerReads === preReadAt) throw new PathError(preReadCode);
      if (facts.recoverWrites && postReadCode) throw new PathError(postReadCode);
      return pointer;
    },
  };
  const createController = instantiate(...names.map(name => memoryReaders[name] ?? imported.get(name)));
  const controller = createController({ store: disk.store, installRoot: '.', recoveryRoot: '.', caseController,
    session: { snapshot: () => ({ state: 'open', workspaceId, generation: 1 }), sameEpoch: () => true },
    planJob: async () => ({ releaseId, ...provenance, candidateContentDigest: manifest.contentDigest, manifestDigest: sha(manifestBytes),
      materialByteSizes: [document.length], reportBytes: report.length, indexBytes: index.length }),
    recoverJob: async () => {
      facts.recoverWrites++; pointer = newPointer;
      await writeFile(join(disk.publishRoot, 'current.json'), newPointer);
      if (recoverThrows) throw new SidecarError('INVALID_RESPONSE');
      return { pointerRepaired: true, current, actions: [`repaired-pointer:${releaseId}`], unreferenced: [] };
    },
    accessIssue: async () => current,
  });
  const request = () => ({ protocolVersion: 1, requestId: randomUUID(), workspaceId,
    action: 'release.recover', adopt: true, releaseId, expectedPreviewDigest: previewDigest,
    clientToken: randomUUID() });
  const grant = () => controller.handle({ protocolVersion: 1, requestId: randomUUID(), workspaceId,
    action: 'access.grant', ttlMs: 10_000, clientToken: randomUUID() }, () => true);
  return { controller, facts, request, grant, pointerIsTarget: () => pointer.equals(newPointer) };
}

async function reading(f) {
  const response = await f.controller.handle(f.request(), () => true);
  const reclaim = await f.controller.reclaim();
  const subsequent = await f.grant();
  return { ok: response.ok, code: response.ok ? null : response.error.code, reclaim,
    subsequent: subsequent.ok ? 'accepted' : subsequent.error.code,
    recoverWrites: f.facts.recoverWrites };
}

test('a proven adoption with successful cleanup remains usable', async (t) => {
  const f = await fixture(t);
  assert.deepEqual(await reading(f), { ok: true, code: null, reclaim: true,
    subsequent: 'accepted', recoverWrites: 1 });
  assert.equal(f.pointerIsTarget(), true);
  assert.equal(f.facts.cleanupCalls, 1);
});

for (const recoverThrows of [false, true]) {
  for (const postReadCode of ['PATH_CHANGED', 'PATH_IO']) {
    test(`post-write ${postReadCode} after recover ${recoverThrows ? 'throws' : 'returns'} closes the actual outer session`, async (t) => {
      const f = await fixture(t, { recoverThrows, postReadCode });
      const result = await reading(f);
      assert.equal(f.pointerIsTarget(), true, 'the refusal follows a real in-memory pointer change');
      assert.equal(f.facts.cleanupCalls, 1);
      assert.deepEqual(result, { ok: false, code: 'ISOLATION_REQUIRED', reclaim: false,
        subsequent: 'ISOLATION_REQUIRED', recoverWrites: 1 });
    });
  }
}

test('the real snapshot finally cleanup error closes the actual outer session', async (t) => {
  const f = await fixture(t, { cleanupFails: true });
  const result = await reading(f);
  assert.equal(f.pointerIsTarget(), true);
  assert.equal(f.facts.removalAttempts, 1);
  assert.ok(f.facts.cleanupError instanceof ReleasePlanCleanupError);
  assert.equal(f.facts.cleanupError.code, 'ISOLATION_REQUIRED');
  assert.deepEqual(result, { ok: false, code: 'ISOLATION_REQUIRED', reclaim: false,
    subsequent: 'ISOLATION_REQUIRED', recoverWrites: 1 });
});

for (const preReadAt of [1, 2]) {
  for (const preReadCode of ['PATH_CHANGED', 'PATH_IO']) {
    test(`pre-write ${preReadCode} at pointer reading ${preReadAt} remains ordinary without a writer`, async (t) => {
      const f = await fixture(t, { preReadAt, preReadCode });
      assert.deepEqual(await reading(f), { ok: false, code: preReadCode, reclaim: true,
        subsequent: 'accepted', recoverWrites: 0 });
      assert.equal(f.pointerIsTarget(), false);
    });
  }
}

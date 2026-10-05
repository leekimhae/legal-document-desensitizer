import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { CaseSessionRegistry } from '../../desktop/electron/case/session-registry.ts';
import { releaseIntentFixture } from './helpers/release-intent-fixture.mjs';
import { seedSyntheticAgentRelease } from '../../tools/acceptance/synthetic-agent-release.mjs';

// Replace only the expensive Sidecar inspector. The real controller, signing
// reader, discard path and Native case lock remain composed together.
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite'))('esbuild');
const hook = `__wb04bStatusLock_${randomUUID().replaceAll('-', '')}`;
const bundle = resolve('out/main', `.status-lock-regression-${randomUUID()}.mjs`);
const header = /export async function runReleaseStatusJob\(deps: ReleaseStatusEngineDeps,\r?\n  workspaceId: string, signal: AbortSignal\) \{/g;
await build({ entryPoints: ['desktop/electron/release/release-controller.ts'],
  outfile: bundle, bundle: true, platform: 'node', format: 'esm', packages: 'external',
  logLevel: 'silent', plugins: [{ name: 'replace-sidecar-inspector-only', setup(api) {
    api.onLoad({ filter: /release-engine-session\.ts$/ }, async args => {
      const source = await readFile(args.path, 'utf8');
      assert.equal([...source.matchAll(header)].length, 1);
      return { loader: 'ts', contents: source.replace(header,
        `$&\n  return globalThis[${JSON.stringify(hook)}](workspaceId, signal);`) };
    });
  } }] });
const { createReleaseController } = await import(pathToFileURL(bundle).href);
test.after(async () => { delete globalThis[hook]; await rm(bundle, { force: true }); });

async function fixture(t) {
  const disk = await releaseIntentFixture(t);
  const workspaceId = randomUUID(), releaseId = randomUUID();
  const directory = join(disk.publishRoot, 'versions', releaseId);
  const seed = await seedSyntheticAgentRelease(directory, releaseId);
  const manifest = JSON.parse(seed.manifest);
  manifest.provenance.reportDigest = 'd'.repeat(64);
  const manifestBytes = Buffer.from(JSON.stringify(manifest) + '\n');
  await writeFile(join(directory, 'manifest.json'), manifestBytes);
  const current = { releaseId, manifestSha256: disk.sha(manifestBytes) };
  const pointer = Buffer.from(JSON.stringify({ schemaVersion: 1, ...current }) + '\n');
  await writeFile(join(disk.publishRoot, 'current.json'), pointer);
  let reads = 0, recoveries = 0;
  globalThis[hook] = async (id, signal) => {
    assert.equal(id, workspaceId); assert.equal(signal.aborted, false); reads++;
    return { current, versions: [releaseId], unclaimed: [], issues: [] };
  };
  const session = new CaseSessionRegistry(); await session.settle(workspaceId);
  const controller = createReleaseController({ store: disk.store, session,
    installRoot: process.cwd(), recoveryRoot: join(disk.root, 'recovery'),
    caseController: {}, recoverJob: async input => {
      assert.equal(input.adopt, false); recoveries++;
      return { pointerRepaired: false, current, actions: ['nothing-to-do'], unreferenced: [] };
    } });
  t.after(() => controller.reclaim());
  const request = action => ({ protocolVersion: 1, requestId: randomUUID(), workspaceId,
    action, ...(action === 'release.recover' ? { adopt: false,
      expectedPreviewDigest: null, clientToken: randomUUID() } : {}) });
  return { ...disk, directory, current, pointer, manifestBytes, controller, request,
    reads: () => reads, recoveries: () => recoveries };
}

test('discard of an existing publication completes under the actual Native case lock', async t => {
  const f = await fixture(t);
  const answer = await f.controller.handle(f.request('release.recover'), () => true);
  assert.equal(answer.ok, true, JSON.stringify(answer.error));
  assert.equal(f.recoveries(), 1); assert.equal(f.reads(), 2);
  assert.deepEqual(await readFile(join(f.publishRoot, 'current.json')), f.pointer);
  assert.deepEqual(await readFile(join(f.directory, 'manifest.json')), f.manifestBytes);
});

test('external status still returns the verified signing binding', async t => {
  const f = await fixture(t);
  const answer = await f.controller.handle(f.request('release.status'), () => true);
  assert.equal(answer.ok, true, JSON.stringify(answer.error));
  assert.deepEqual(answer.result.signing, { ...f.current, safetyReportDigest: 'd'.repeat(64) });
  assert.equal(f.reads(), 1); assert.equal(f.recoveries(), 0);
});

test('external status refuses a manifest changed after the engine observation', async t => {
  const f = await fixture(t);
  await writeFile(join(f.directory, 'manifest.json'), Buffer.concat([f.manifestBytes, Buffer.from(' ')]));
  const answer = await f.controller.handle(f.request('release.status'), () => true);
  assert.equal(answer.ok, false);
  assert.equal(answer.error.code, 'SENSITIVE_SIGN_MANIFEST_INVALID');
  assert.equal(f.recoveries(), 0);
});

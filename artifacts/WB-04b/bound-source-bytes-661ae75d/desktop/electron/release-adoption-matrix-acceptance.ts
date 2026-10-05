// Acceptance fixture mutations stay inside one owned synthetic case. Every
// adoption request still runs the production H1-H6, IPC and isolated workers.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { app, type BrowserWindow } from 'electron';
import { createMainWindow } from './window.ts';
import { nativeCaseChannel } from './case/register.ts';
import { CaseSessionRegistry } from './case/session-registry.ts';
import { nativeReleaseChannel } from './release/register.ts';
import { NativeHostTransport } from './sidecar/host-transport.ts';
import { WorkspaceStore } from './workspace/workspace-store.ts';
import { createWorkspaceController } from './workspace/workspace-controller.ts';
import { publicationLogPaths } from './paths/publisher-paths.ts';
import { decisionTrailDigest, sensitiveDecisionViewSchema } from '../shared/decision-contract.ts';
import { sensitiveReviewViewSchema } from '../shared/review-contract.ts';
import { reviewContextDigest } from '../shared/review-context.ts';
import { releasePlanViewSchema, releasePublishedSchema, releaseRecoverViewSchema,
  releaseStatusViewSchema } from '../shared/release-actions-contract.ts';

const repo = resolve('.'), root = process.env.WB04A_MATRIX_ROOT ?? '';
const runId = process.env.WB04A_MATRIX_RUN_ID ?? '';
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
type Answer = { ok: boolean; result?: Record<string, unknown>;
  error?: { code: string; blockers?: string[] }; workspace?: { workspaceId: string } };
type Saved = { workspaceId: string; caseRoot: string; publishRoot: string; previewDigest: string };
type MatrixRow = { id: string; response: Answer; mutation: { changedFiles: number };
  candidate: { present: boolean; before: string; after: string };
  pointer: { before: string; after: string; externalWrites: number; external?: string };
  nativeJournalCount: number };

async function files(base: string): Promise<Map<string, Buffer>> {
  const result = new Map<string, Buffer>();
  const visit = async (path: string): Promise<void> => {
    const info = await lstat(path);
    assert.equal(info.isSymbolicLink(), false, 'matrix fixture contains a reparse path');
    if (info.isDirectory()) for (const name of (await readdir(path)).sort()) await visit(join(path, name));
    else { assert.ok(info.isFile()); assert.ok(result.size < 20_000);
      result.set(relative(base, path), await readFile(path)); }
  };
  await visit(base); return result;
}
const inventory = (values: Map<string, Buffer>) => sha(Buffer.from(JSON.stringify(
  [...values].map(([path, bytes]) => [path, sha(bytes)]).sort(([a], [b]) => a.localeCompare(b)))));
async function restore(base: string, original: Map<string, Buffer>) {
  // Never erase a recovery journal to restore the fixture.
  assert.equal(existsSync(join(base, '04_审计与恢复/.path-lease.json')), false);
  const current = await files(base);
  for (const [path] of current) if (!original.has(path)) await rm(join(base, path));
  for (const [path, bytes] of original) if (!current.get(path)?.equals(bytes)) {
    await mkdir(dirname(join(base, path)), { recursive: true }); await writeFile(join(base, path), bytes);
  }
  // Product case layout includes empty directories: retain them. Extra native
  // output directories carry no bytes and are checked by the worker cleanup.
}
async function ask(window: BrowserWindow, bridge: 'caseActions' | 'caseRelease',
  workspaceId: string, action: string, extra: object = {}): Promise<Answer> {
  const read = ['policy.get', 'review.list', 'decisions.state', 'release.plan', 'release.status'].includes(action);
  for (let attempt = 0; attempt < (read ? 4 : 1); attempt++) {
    const input = { protocolVersion: 1, requestId: randomUUID(), workspaceId, action, ...extra };
    console.log(`matrix request ${action} attempt ${attempt + 1}`);
    const answer = await window.webContents.executeJavaScript(
      `window.${bridge}.request(${JSON.stringify(input)})`, true) as Answer;
    console.log(`matrix answer ${action} ${answer.ok ? 'OK' : answer.error?.code}`);
    if (answer.ok || !read || answer.error?.code !== 'BUSY' || attempt === 3) return answer;
    await new Promise((done) => setTimeout(done, 500));
  }
  throw Error('unreachable request retry');
}
async function ok(window: BrowserWindow, workspaceId: string, action: string, extra: object = {}) {
  const answer = await ask(window, 'caseActions', workspaceId, action, extra);
  assert.equal(answer.ok, true, JSON.stringify(answer.error)); return answer.result!;
}

async function run() {
  assert.match(relative(repo, root).replaceAll('\\', '/'), /^\.wb04a-release-[A-Za-z0-9]+$/u);
  assert.match(runId, /^[a-f0-9-]{36}$/u);
  const saved = JSON.parse(await readFile(join(root, 'saved.json'), 'utf8')) as Saved;
  const store = new WorkspaceStore(join(root, 'internal'), '1.0.0');
  const roots = { installRoot: repo, recoveryRoot: join(root, 'recovery') };
  const session = new CaseSessionRegistry();
  const channel = nativeCaseChannel(store, { ...roots, scanTimeoutMs: 60_000 }, session);
  const release = nativeReleaseChannel(store, channel, roots);
  const window = createMainWindow({ preloadPath: join(repo, 'out/preload/index.js'),
    rendererPath: join(repo, 'out/renderer/index.html'), show: true,
    workspaceStore: store, caseChannel: channel, releaseChannel: release,
    workspaceController: createWorkspaceController(store, async () => saved.caseRoot) });
  const loaded = new Promise<void>((done) => window.webContents.once('did-finish-load', done));
  const rows: Record<string, unknown>[] = [];
  let positive: Record<string, unknown> | null = null;
  let pointerInjection: { path: string; bytes: Buffer; writes: number } | null = null;
  const originalEmit = NativeHostTransport.prototype.emit;
  NativeHostTransport.prototype.emit = function(event: string | symbol, ...args: unknown[]): boolean {
    const frame = args[0] as { type?: string; result?: { operation?: string } } | undefined;
    if (event === 'message' && frame?.type === 'result' && frame.result?.operation === 'plan'
      && pointerInjection && pointerInjection.writes === 0) {
      writeFileSync(pointerInjection.path, pointerInjection.bytes); pointerInjection.writes++;
    }
    return originalEmit.call(this, event, ...args);
  };
  try {
    await loaded;
    assert.equal(await window.webContents.executeJavaScript(`typeof window.caseRelease?.request === 'function'
      && typeof require === 'undefined' && typeof process === 'undefined'`), true);
    const opened = await window.webContents.executeJavaScript(`window.caseWorkspace.request(${JSON.stringify({
      protocolVersion: 1, requestId: randomUUID(), action: 'open' })})`) as Answer;
    assert.equal(opened.ok, true); assert.equal(opened.workspace?.workspaceId, saved.workspaceId);
    await ok(window, saved.workspaceId, 'review.confirm-preview', {
      expectedPreviewDigest: saved.previewDigest, clientToken: randomUUID() });
    const pointerPath = join(saved.publishRoot, 'current.json');
    const originalPointer = await readFile(pointerPath);
    const planned = await ask(window, 'caseRelease', saved.workspaceId, 'release.plan', {
      expectedPreviewDigest: saved.previewDigest });
    assert.equal(planned.ok, true, JSON.stringify(planned.error));
    const plan = releasePlanViewSchema.parse(planned.result);
    assert.ok(plan.publishable && plan.releaseId && plan.planDigest);
    const published = await ask(window, 'caseRelease', saved.workspaceId, 'release.publish', {
      releaseId: plan.releaseId, planDigest: plan.planDigest, expectedPreviewDigest: saved.previewDigest,
      reviewer: 'matrix-lawyer', clientToken: randomUUID() });
    assert.equal(published.ok, true, JSON.stringify(published.error));
    const initial = releasePublishedSchema.parse(published.result);
    const releaseId = initial.current.releaseId, version = join(saved.publishRoot, 'versions', releaseId);
    const logs = await publicationLogPaths(saved.publishRoot);
    // Controlled interruption fixture: retain the real sealed version, remove
    // only this fixture's completed-publication metadata and restore unpublished.
    await writeFile(pointerPath, originalPointer);
    await rm(logs.ledger, { force: true }); await rm(logs.journal, { force: true });
    const unclaimed = await ask(window, 'caseRelease', saved.workspaceId, 'release.status');
    assert.equal(unclaimed.ok, true, JSON.stringify(unclaimed.error));
    assert.deepEqual(releaseStatusViewSchema.parse(unclaimed.result).unclaimed, [releaseId]);
    const caseBaseline = await files(saved.caseRoot), versionBaseline = await files(version);
    const restorePublication = async () => {
      const current = await files(version);
      for (const [path, bytes] of versionBaseline) if (!current.get(path)?.equals(bytes)) await writeFile(join(version, path), bytes);
      await writeFile(pointerPath, originalPointer);
    };
    for (const id of ['decision', 'policy', 'safe-image', 'report', 'manifest', 'provenance', 'pointer']) {
      await restore(saved.caseRoot, caseBaseline); await restorePublication();
      let changedFiles = 1;
      let imageMoved: { from: string; to: string } | null = null;
      if (id === 'decision') {
        const review = sensitiveReviewViewSchema.parse(await ok(window, saved.workspaceId, 'review.list'));
        assert.ok(review.rows.length);
        const decisions = sensitiveDecisionViewSchema.parse(await ok(window, saved.workspaceId, 'decisions.state'));
        await ok(window, saved.workspaceId, 'review.decide', { kind: 'keep', rowId: review.rows[0].rowId,
          actor: 'matrix-lawyer', expectedDecisionDigest: decisionTrailDigest(decisions),
          reviewContextDigest: await reviewContextDigest(review), clientToken: randomUUID() });
      } else if (id === 'policy') {
        const current = await ok(window, saved.workspaceId, 'policy.get');
        const policy = current.policy as { policyVersion: string; enabled: string[] };
        assert.ok(policy.enabled.length > 1);
        await ok(window, saved.workspaceId, 'policy.set', { expectedPolicyDigest: current.policyDigest,
          policy: { ...policy, enabled: policy.enabled.slice(1) }, clientToken: randomUUID() });
      } else if (id === 'safe-image') {
        const page = [...caseBaseline.keys()].find((path) => path.replaceAll('\\', '/').startsWith('05_发布暂存/regions/pages/') && path.endsWith('.png'));
        assert.ok(page); imageMoved = { from: join(saved.caseRoot, page), to: join(root, 'moved-safe-image.png') };
        await rename(imageMoved.from, imageMoved.to);
      } else if (id === 'report') await writeFile(join(version, 'safety-report.json'), '{"tampered":true}\n');
      else if (id === 'manifest') await writeFile(join(version, 'manifest.json'), '{}\n');
      else if (id === 'provenance') {
        const manifest = JSON.parse(await readFile(join(version, 'manifest.json'), 'utf8'));
        manifest.provenance.sourcePlanDigest = null;
        await writeFile(join(version, 'manifest.json'), JSON.stringify(manifest) + '\n');
      } else pointerInjection = { path: pointerPath,
        bytes: Buffer.concat([originalPointer, Buffer.from('\n')]), writes: 0 };
      const changed = await files(saved.caseRoot);
      if (id === 'decision' || id === 'policy') changedFiles = [...new Set([...caseBaseline.keys(), ...changed.keys()])]
        .filter((path) => !caseBaseline.get(path)?.equals(changed.get(path) ?? Buffer.alloc(0))).length;
      const candidateBefore = inventory(await files(version)), pointerBefore = sha(await readFile(pointerPath));
      const response = await ask(window, 'caseRelease', saved.workspaceId, 'release.recover', {
        adopt: true, releaseId, expectedPreviewDigest: saved.previewDigest, clientToken: randomUUID() });
      const row: MatrixRow = { id, response, mutation: { changedFiles },
        candidate: { present: existsSync(version), before: candidateBefore, after: inventory(await files(version)) },
        pointer: { before: pointerBefore, after: sha(await readFile(pointerPath)),
          externalWrites: pointerInjection?.writes ?? 0,
          ...(pointerInjection ? { external: sha(pointerInjection.bytes) } : {}) },
        nativeJournalCount: (await readdir(roots.recoveryRoot)).length };
      rows.push(row); console.log(JSON.stringify(row));
      pointerInjection = null;
      if (imageMoved) await rename(imageMoved.to, imageMoved.from);
      assert.equal(response.ok, false, `${id}: unexpectedly adopted`);
      assert.equal(row.candidate.before, row.candidate.after, `${id}: candidate mutated`);
    }
    await restore(saved.caseRoot, caseBaseline); await restorePublication();
    const adopted = await ask(window, 'caseRelease', saved.workspaceId, 'release.recover', {
      adopt: true, releaseId, expectedPreviewDigest: saved.previewDigest, clientToken: randomUUID() });
    assert.equal(adopted.ok, true, JSON.stringify(adopted.error));
    const recovered = releaseRecoverViewSchema.parse(adopted.result);
    const status = await ask(window, 'caseRelease', saved.workspaceId, 'release.status');
    assert.equal(status.ok, true, JSON.stringify(status.error));
    positive = { ...recovered, statusCurrentId: releaseStatusViewSchema.parse(status.result).current?.releaseId };
    const capture = await window.webContents.capturePage();
    const screenshot = join(repo, 'artifacts/WB-04', `adoption-matrix-${runId}.png`);
    await writeFile(screenshot, capture.toPNG());
    await writeFile(join(root, 'matrix-result.json'), JSON.stringify({ rows, positive, releaseId,
      screenshot: { path: screenshot, sha256: sha(capture.toPNG()) } }, null, 2) + '\n');
  } catch (error) {
    await writeFile(join(root, 'matrix-result.json'), JSON.stringify({ rows, positive,
      failure: error instanceof Error ? error.stack : String(error) }, null, 2) + '\n');
    throw error;
  } finally {
    NativeHostTransport.prototype.emit = originalEmit;
    await release.controller.reclaim(); await channel.controller.reclaim();
  }
}
app.whenReady().then(async () => { await run(); app.exit(0); }).catch((error: unknown) => {
  console.error(error); app.exit(1);
});

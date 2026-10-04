// Actual Renderer IPC and production controllers. Only the publisher's private
// runtime copy adds a scheduling pause; its business operations are unchanged.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { app, type BrowserWindow } from 'electron';
import { createMainWindow } from './window.ts';
import { nativeCaseChannel } from './case/register.ts';
import { CaseSessionRegistry } from './case/session-registry.ts';
import { nativeReleaseChannel } from './release/register.ts';
import { createReleaseController } from './release/release-controller.ts';
import { runReleasePublishJob } from './release/release-engine-session.ts';
import { publicationLogPaths } from './paths/publisher-paths.ts';
import { uuidSchema } from '../shared/ipc-contract.ts';
import { PUBLISH_LEDGER_KEYS, PUBLISH_LEDGER_ENTRY_KEYS, PUBLISH_LEDGER_KINDS }
  from '../shared/atomic-release-contract.ts';
import { NativeHostTransport } from './sidecar/host-transport.ts';
import { WorkspaceStore } from './workspace/workspace-store.ts';
import { createWorkspaceController } from './workspace/workspace-controller.ts';
import { releasePlanViewSchema, releaseStatusViewSchema } from '../shared/release-actions-contract.ts';

const repo = resolve('.'), root = process.env.WB04A_CANCEL_ROOT ?? '';
const index = Number(process.env.WB04A_CANCEL_INDEX), phase = process.env.WB04A_CANCEL_PHASE;
const runId = process.env.WB04A_CANCEL_RUN_ID ?? '';
const firstPublication = process.env.WB04A_CANCEL_SCENARIO === 'first';
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
type Answer = { ok: boolean; result?: Record<string, unknown>; error?: { code: string } };
async function ask(window: BrowserWindow, workspaceId: string, action: string, extra: object = {}) {
  const bridge = action.startsWith('review.') ? 'caseActions' : 'caseRelease';
  for (let attempt = 0; attempt < 4; attempt++) {
    console.log(`cancel matrix request ${action}`);
    const result = await window.webContents.executeJavaScript(`window.${bridge}.request(${JSON.stringify({
      protocolVersion: 1, requestId: randomUUID(), workspaceId, action, ...extra })})`, true) as Answer;
    console.log(`cancel matrix answer ${action} ${result.ok ? 'OK' : result.error?.code}`);
    if (result.ok || result.error?.code !== 'BUSY' || attempt === 3) return result;
    await new Promise((done) => setTimeout(done, 500));
  }
  throw Error('unreachable busy retry');
}
async function inventory(base: string): Promise<string> {
  const rows: string[] = [];
  const walk = async (path: string): Promise<void> => {
    const info = await lstat(path); assert.equal(info.isSymbolicLink(), false);
    const key = relative(base, path).replaceAll('\\', '/');
    assert.ok(rows.length < 30_000);
    if (info.isDirectory()) { rows.push(`d:${key}`); for (const name of (await readdir(path)).sort()) await walk(join(path, name)); }
    else { assert.ok(info.isFile()); rows.push(`f:${key}:${sha(await readFile(path))}`); }
  };
  await walk(base); return sha(Buffer.from(JSON.stringify(rows)));
}
async function run() {
  assert.match(relative(repo, root).replaceAll('\\', '/'), /^\.wb04a-release-[A-Za-z0-9]+$/u);
  assert.ok(Number.isInteger(index) && index >= 0 && index < 8);
  assert.ok(['seed', 'cancel', 'observe', 'discarded-restart'].includes(phase ?? ''));
  assert.match(runId, /^[a-f0-9-]{36}$/u);
  const saved = JSON.parse(await readFile(join(root, 'saved.json'), 'utf8')) as {
    workspaceId: string; caseRoot: string; publishRoot: string; previewDigest: string };
  const contract = JSON.parse(await readFile(join(root, 'engine-contract.json'), 'utf8')) as {
    checkpoints: string[]; stagingPrefix: string };
  assert.equal(contract.checkpoints.length, 8); const checkpoint = contract.checkpoints[index];
  const store = new WorkspaceStore(join(root, 'internal'), '1.0.0');
  const session = new CaseSessionRegistry(), roots = { installRoot: repo, recoveryRoot: join(root, 'recovery') };
  const channel = nativeCaseChannel(store, { ...roots, scanTimeoutMs: 60_000 }, session);
  const controller = phase === 'cancel' ? createReleaseController({ store, session,
    caseController: channel.controller, ...roots,
    publishJob: (input, signal) => runReleasePublishJob({ store, ...roots,
      installRoot: join(root, 'checkpoint-runtime') }, input, signal),
  }) : nativeReleaseChannel(store, channel, roots).controller;
  if (phase === 'cancel') session.join(() => controller.cancelActive(), () => controller.reclaim());
  const window = createMainWindow({ preloadPath: join(repo, 'out/preload/index.js'),
    rendererPath: join(repo, 'out/renderer/index.html'), show: true, workspaceStore: store,
    caseChannel: channel, releaseChannel: { session, controller },
    workspaceController: createWorkspaceController(store, async () => saved.caseRoot) });
  const resultPath = join(root, `${firstPublication ? 'first-publication' : 'cancel'}-${index}.json`);
  const originalSend = NativeHostTransport.prototype.send, originalEmit = NativeHostTransport.prototype.emit;
  const target: { jobId: string | null; triggered: number; stages: string[];
    events: Record<string, unknown>[] } = { jobId: null, triggered: 0, stages: [], events: [] };
  const hostEvents = new Map<string, Record<string, unknown>[]>();
  let nativeStarts = 0;
  NativeHostTransport.prototype.send = function(message: unknown): void {
    const frame = message as { type?: string; installRoot?: string; jobId?: string };
    if (frame.type === 'host.prepare') nativeStarts++;
    if (frame.type === 'host.prepare' && frame.installRoot === join(root, 'checkpoint-runtime'))
      target.jobId = frame.jobId ?? null;
    return originalSend.call(this, message);
  };
  NativeHostTransport.prototype.emit = function(event: string | symbol, ...args: unknown[]): boolean {
    const frame = args[0] as Record<string, unknown> | undefined;
    if (event === 'message' && frame?.type === 'host' && ['started', 'cleaned'].includes(String(frame.event)))
      console.log(`native job ${String(frame.event)}`);
    if (phase === 'seed' && event === 'message' && typeof frame?.jobId === 'string') {
      if (frame.type === 'host') {
        const events = hostEvents.get(frame.jobId) ?? []; events.push(frame); hostEvents.set(frame.jobId, events);
      }
      if (frame.type === 'progress' && contract.checkpoints.includes(String(frame.stage))) {
        assert.ok(target.jobId === null || target.jobId === frame.jobId);
        target.jobId = frame.jobId; target.events = hostEvents.get(frame.jobId) ?? [];
        target.stages.push(String(frame.stage));
      }
    }
    if (phase === 'cancel' && event === 'message' && target.jobId && frame?.jobId === target.jobId) {
      if (frame.type === 'host') target.events.push(frame);
      if (frame.type === 'progress' && contract.checkpoints.includes(String(frame.stage))) {
        target.stages.push(String(frame.stage));
        if (frame.stage === checkpoint && target.triggered === 0) {
          target.triggered++; controller.cancelActive(); console.log(`cancel at actual checkpoint ${checkpoint}`);
        }
      }
    }
    return originalEmit.call(this, event, ...args);
  };
  try {
    await new Promise<void>((done, fail) => {
      const timer = setTimeout(() => fail(Error('window load timeout')), 30_000);
      window.webContents.once('did-finish-load', () => { clearTimeout(timer); done(); });
    });
    const beforeRestart = phase === 'observe' || phase === 'discarded-restart'
      ? await inventory(dirname(saved.publishRoot)) : null;
    const opened = await window.webContents.executeJavaScript(`window.caseWorkspace.request(${JSON.stringify({
      protocolVersion: 1, requestId: randomUUID(), action: 'open' })})`) as Answer;
    assert.equal(opened.ok, true);
    const pointerPath = join(saved.publishRoot, 'current.json'), versionsPath = join(saved.publishRoot, 'versions');
    const versions = async () => Object.fromEntries(await Promise.all((await readdir(versionsPath)).sort()
      .map(async (id) => [id, await inventory(join(versionsPath, id))])));
    const publishedRelations = async () => {
      const { ledger } = await publicationLogPaths(saved.publishRoot);
      if (!existsSync(ledger)) return {};
      const history = JSON.parse(await readFile(ledger, 'utf8')) as {
        schemaVersion: number; releaseVersion: string; entries: {
          kind: string; releaseId: string; previousReleaseId: string | null; manifestDigest: string }[] };
      assert.deepEqual(Object.keys(history).sort(), [...PUBLISH_LEDGER_KEYS].sort());
      assert.equal(history.schemaVersion, 1); assert.equal(history.releaseVersion, 'atomic-release-v1');
      assert.ok(Array.isArray(history.entries));
      const relations: Record<string, { manifestSha256: string; previousReleaseId: string | null }> = {};
      for (const entry of history.entries) {
        assert.deepEqual(Object.keys(entry).sort(), [...PUBLISH_LEDGER_ENTRY_KEYS].sort());
        assert.ok((PUBLISH_LEDGER_KINDS as readonly string[]).includes(entry.kind));
        uuidSchema.parse(entry.releaseId);
        if (entry.previousReleaseId !== null) uuidSchema.parse(entry.previousReleaseId);
        assert.match(entry.manifestDigest, /^[a-f0-9]{64}$/u);
        if (entry.kind === 'published') {
          const relation = { manifestSha256: entry.manifestDigest, previousReleaseId: entry.previousReleaseId };
          if (relations[entry.releaseId]) assert.deepEqual(relations[entry.releaseId], relation);
          relations[entry.releaseId] = relation;
        }
      }
      return relations;
    };
    const facts = async () => ({ publishedRelations: await publishedRelations(), pointerSha256: sha(await readFile(pointerPath)),
      pointer: JSON.parse(await readFile(pointerPath, 'utf8')) as { releaseId: string | null },
      versions: await versions(), stagingCount: (await readdir(dirname(saved.publishRoot)))
        .filter((name) => name.startsWith(contract.stagingPrefix)).length,
      derivedPackageCount: (await readdir(join(saved.caseRoot, '02_解析中间产物')))
        .filter((name) => existsSync(join(saved.caseRoot, '02_解析中间产物', name, 'publish-safe-text'))).length,
      nativeJournalCount: existsSync(roots.recoveryRoot) ? (await readdir(roots.recoveryRoot)).length : 0,
      caseLeaseAbsent: !existsSync(join(saved.caseRoot, '04_审计与恢复/.path-lease.json')) });
    if (phase === 'seed' || phase === 'cancel') {
      let confirmed: Answer | null = null;
      if (phase === 'seed' || firstPublication) {
        confirmed = await ask(window, saved.workspaceId, 'review.confirm-preview', {
          expectedPreviewDigest: saved.previewDigest, clientToken: randomUUID() });
        assert.equal(confirmed.ok, true, JSON.stringify(confirmed.error));
      }
      const before = await facts();
      const planned = await ask(window, saved.workspaceId, 'release.plan', { expectedPreviewDigest: saved.previewDigest });
      assert.equal(planned.ok, true, JSON.stringify(planned.error));
      const plan = releasePlanViewSchema.parse(planned.result); assert.ok(plan.publishable);
      const response = await ask(window, saved.workspaceId, 'release.publish', {
        releaseId: plan.releaseId, planDigest: plan.planDigest, expectedPreviewDigest: saved.previewDigest,
        reviewer: 'checkpoint-lawyer', clientToken: randomUUID() });
      const after = await facts();
      if (phase === 'seed') {
        assert.equal(response.ok, true, JSON.stringify(response.error));
        const statusAnswer = await ask(window, saved.workspaceId, 'release.status');
        assert.equal(statusAnswer.ok, true, JSON.stringify(statusAnswer.error));
        const status = releaseStatusViewSchema.parse(statusAnswer.result);
        assert.equal(status.current?.releaseId, plan.releaseId);
        assert.equal(target.triggered, 0); assert.deepEqual(target.stages, contract.checkpoints);
        await writeFile(join(root, 'seed.json'), JSON.stringify({ runId, workspaceId: saved.workspaceId,
          pid: process.pid, confirmed, planned, response, statusAnswer, before, facts: await facts(), job: target }, null, 2) + '\n');
        return;
      }
      await writeFile(resultPath, JSON.stringify({ index, checkpoint, releaseId: plan.releaseId,
        workspaceId: saved.workspaceId, before, after, response, job: target, cancelPid: process.pid }, null, 2) + '\n');
      assert.equal(target.triggered, 1); assert.deepEqual(target.stages, contract.checkpoints.slice(0, index + 1));
    } else {
      const row = JSON.parse(await readFile(resultPath, 'utf8')) as Record<string, unknown>;
      const statusAnswer = await ask(window, saved.workspaceId, 'release.status');
      assert.equal(statusAnswer.ok, true, JSON.stringify(statusAnswer.error));
      const status = releaseStatusViewSchema.parse(statusAnswer.result);
      const afterRestart = await inventory(dirname(saved.publishRoot));
      if (phase === 'discarded-restart') {
        row.discardedRestart = { pid: process.pid, status, before: beforeRestart, after: afterRestart, facts: await facts() };
        assert.equal(beforeRestart, afterRestart, 'post-discard startup/status changed publication evidence');
        await writeFile(resultPath, JSON.stringify(row, null, 2) + '\n');
        return;
      }
      row.restart = { pid: process.pid, status, before: beforeRestart, after: afterRestart, facts: await facts() };
      assert.equal(beforeRestart, afterRestart, 'automatic startup/status changed publication evidence');
      if (index < 7) {
        const beforeBlocked = await inventory(dirname(saved.publishRoot)), beforeStarts = nativeStarts;
        const blocked = await ask(window, saved.workspaceId, 'release.publish', {
          releaseId: randomUUID(), planDigest: '0'.repeat(64), expectedPreviewDigest: saved.previewDigest,
          reviewer: 'new-intent-refused', clientToken: randomUUID() });
        assert.equal(blocked.ok, false, 'an unresolved publication admitted a new writer');
        assert.equal(blocked.error?.code, 'IDEMPOTENCY_INDETERMINATE');
        const afterBlocked = await inventory(dirname(saved.publishRoot));
        assert.equal(afterBlocked, beforeBlocked, 'blocked new intent changed publication evidence');
        assert.equal(nativeStarts, beforeStarts, 'blocked intent started another Sidecar job');
        row.interruptionGate = { code: blocked.error?.code, before: beforeBlocked,
          after: afterBlocked, nativeJobsStarted: nativeStarts - beforeStarts };
      }
      const preDiscard = await facts();
      const discarded = await ask(window, saved.workspaceId, 'release.recover', {
        adopt: false, expectedPreviewDigest: null, clientToken: randomUUID() });
      assert.equal(discarded.ok, true, JSON.stringify(discarded.error));
      row.discard = { response: discarded, before: preDiscard, after: await facts() };
      await writeFile(resultPath, JSON.stringify(row, null, 2) + '\n');
    }
  } finally {
    NativeHostTransport.prototype.send = originalSend; NativeHostTransport.prototype.emit = originalEmit;
    await controller.reclaim(); await channel.controller.reclaim();
  }
}
app.whenReady().then(async () => { await run(); app.exit(0); }).catch((error: unknown) => {
  console.error(error); app.exit(1);
});

// WB-04b compatibility entry: the frozen WB-04a entry retains its original four-field assertion.
// Acceptance only: every operation goes through the real trusted Renderer IPC.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { app, type BrowserWindow } from 'electron';
import { createMainWindow } from './window.ts';
import { nativeCaseChannel } from './case/register.ts';
import { CaseSessionRegistry } from './case/session-registry.ts';
import { nativeReleaseChannel } from './release/register.ts';
import { WorkspaceStore } from './workspace/workspace-store.ts';
import { createWorkspaceController } from './workspace/workspace-controller.ts';
import { releaseRequestSchema } from '../shared/release-contract.ts';

const repo = resolve(process.cwd());
const root = process.env.WB04A_DISCARD_ROOT ?? '';
const runId = process.env.WB04A_DISCARD_RUN_ID ?? '';
const phase = process.env.WB04A_DISCARD_PHASE ?? '';
const candidateId = '6c2e1b45-8d73-4e62-af94-2b3c4d5e6f70';
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
type Saved = { workspaceId: string; caseRoot: string; publishRoot: string };
type Answer = { ok: boolean; result?: Record<string, unknown>; error?: { code: string };
  workspace?: { workspaceId: string } };

async function execute(window: BrowserWindow, script: string, ms = 360_000): Promise<Answer> {
  return await Promise.race([window.webContents.executeJavaScript(script, true),
    delay(ms).then(() => { throw Error(`renderer request timed out: ${phase}`); })]) as Answer;
}
const release = (window: BrowserWindow, workspaceId: string, action = 'release.status', extra: object = {}) =>
  execute(window, `window.caseRelease.request(${JSON.stringify(releaseRequestSchema.parse({ protocolVersion: 1,
    requestId: randomUUID(), workspaceId, action, ...extra }))})`);
const workspace = (window: BrowserWindow, action: string, extra: object = {}) =>
  execute(window, `window.caseWorkspace.request(${JSON.stringify({ protocolVersion: 1,
    requestId: randomUUID(), action, ...extra })})`);

async function digestTree(parent: string) {
  const rows: string[] = [];
  async function walk(path: string) {
    for (const name of (await readdir(path)).sort()) {
      const file = join(path, name), info = await stat(file);
      const key = relative(parent, file).replaceAll('\\', '/');
      if (info.isDirectory()) { rows.push(`d:${key}`); await walk(file); }
      else { assert.ok(info.isFile()); rows.push(`f:${key}:${sha(await readFile(file))}`); }
    }
  }
  await walk(parent);
  return sha(Buffer.from(rows.join('\n')));
}

async function run() {
  assert.match(relative(repo, root).replaceAll('\\', '/'), /^\.wb04a-release-discard-[A-Za-z0-9]+$/u);
  assert.match(runId, /^[a-f0-9-]{36}$/u);
  assert.ok(['setup', 'pending', 'discard', 'restart'].includes(phase));
  const savedPath = join(root, 'saved.json');
  const saved: Saved | null = phase === 'setup' ? null : JSON.parse(await readFile(savedPath, 'utf8'));
  const beforeOpen = saved ? await digestTree(dirname(saved.publishRoot)) : null;
  const store = new WorkspaceStore(join(root, 'internal'), '1.0.0');
  const roots = { installRoot: repo, recoveryRoot: join(root, 'recovery') };
  const session = new CaseSessionRegistry();
  const channel = nativeCaseChannel(store, { ...roots, scanTimeoutMs: 60_000 }, session);
  const releaseChannel = nativeReleaseChannel(store, channel, roots);
  const window = createMainWindow({ preloadPath: join(repo, 'out/preload/index.js'),
    rendererPath: join(repo, 'out/renderer/index.html'), show: true,
    workspaceStore: store, caseChannel: channel, releaseChannel,
    workspaceController: createWorkspaceController(store, async (kind) => {
      if (kind === 'open') return saved?.caseRoot ?? '';
      const parent = join(root, 'publish', randomUUID()); await mkdir(parent, { recursive: true }); return parent;
    }) });
  const checks: Record<string, boolean> = {}, readings: Record<string, unknown> = {};
  try {
    await new Promise<void>((done, fail) => {
      const timer = setTimeout(() => fail(Error('window load timeout')), 30_000);
      window.webContents.once('did-finish-load', () => { clearTimeout(timer); done(); });
      window.webContents.once('did-fail-load', () => { clearTimeout(timer); fail(Error('window load failed')); });
    });
    assert.equal(await window.webContents.executeJavaScript(`typeof window.caseRelease?.request === 'function'
      && typeof window.caseWorkspace?.request === 'function' && typeof require === 'undefined' && typeof process === 'undefined'`), true);
    if (phase === 'setup') {
      const created = await workspace(window, 'create', { caseLabel: 'WB04a 首次发布中断丢弃' });
      assert.equal(created.ok, true, JSON.stringify(created.error));
      const workspaceId = created.workspace?.workspaceId ?? '';
      const { caseRoot, publishRoot } = await store.importContext(workspaceId);
      const status = await release(window, workspaceId);
      assert.equal(status.ok, true, JSON.stringify(status.error));
      assert.deepEqual(status.result, { current: null, versions: [], unclaimed: [], issues: [], signing: null });
      await writeFile(savedPath, JSON.stringify({ workspaceId, caseRoot, publishRoot }) + '\n');
      checks.workspaceCreatedThroughRenderer = true; checks.emptyStatusThroughSidecar = true;
    } else {
      assert.ok(saved);
      const opened = await workspace(window, 'open');
      assert.equal(opened.ok, true, JSON.stringify(opened.error));
      assert.equal(opened.workspace?.workspaceId, saved.workspaceId);
      checks.openedThroughRenderer = true;
      const status = await release(window, saved.workspaceId);
      assert.equal(status.ok, true, JSON.stringify(status.error));
      assert.equal(status.result?.current, null);
      assert.deepEqual(status.result?.versions, [candidateId]);
      assert.deepEqual(status.result?.unclaimed, [candidateId]);
      assert.equal(await digestTree(dirname(saved.publishRoot)), beforeOpen, 'opening or status silently cleared evidence');
      readings.status = status.result;
      if (phase === 'discard') {
        const pointerPath = join(saved.publishRoot, 'current.json');
        const pointer = await readFile(pointerPath), versions = await readdir(join(saved.publishRoot, 'versions'));
        const discarded = await release(window, saved.workspaceId, 'release.recover', {
          adopt: false, expectedPreviewDigest: null, clientToken: randomUUID() });
        assert.equal(discarded.ok, true, JSON.stringify(discarded.error));
        assert.equal(discarded.result?.pointerRepaired, false);
        assert.deepEqual(await readFile(pointerPath), pointer);
        assert.deepEqual(await readdir(join(saved.publishRoot, 'versions')), versions);
        assert.ok(existsSync(join(saved.publishRoot, 'versions', candidateId)));
        readings.discard = discarded.result;
        checks.discardThroughSidecar = true; checks.pointerUnchanged = true; checks.versionRetained = true;
      } else {
        checks.unpublishedCandidateVisible = true; checks.pendingEvidencePreserved = true;
      }
    }
    const verdict = { task: 'WB-04a', runId, phase, status: 'passed', checks };
    await writeFile(join(repo, 'artifacts/WB-04', `release-discard-${phase}-${runId}.json`),
      JSON.stringify({ ...verdict, capturedAt: new Date().toISOString(), pid: process.pid, readings }, null, 2) + '\n');
    console.log(JSON.stringify(verdict));
  } finally {
    assert.equal(await releaseChannel.controller.reclaim(), true);
    await store.recover();
    window.destroy();
  }
}
app.on('window-all-closed', () => {});
app.whenReady().then(run).then(() => app.exit(0)).catch((error: unknown) => { console.error(error); app.exit(1); });

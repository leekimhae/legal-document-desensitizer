import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';
import { DocumentRoutingService } from '../../desktop/electron/sidecar/document-routing-service.ts';
import { loadDismissedParsingMaterials, saveDismissedParsingMaterials } from '../../desktop/renderer/src/parsing-dismissed.ts';
import * as P from '../../tools/portable/profile.mjs';
import { qualityReport } from './fixtures/ocr-quality.mjs';

const ROOT = resolve(import.meta.dirname, '../..');

function makeRouter({ extension, mineruResult, mineruError, sidecarResult }) {
  const workspaceId = randomUUID();
  const materialId = randomUUID();
  const sha256 = 'a'.repeat(64);
  const calls = { samplePdf: 0, sidecarConvert: 0, mineruConvert: 0, mineruRecover: 0 };
  const committed = [];

  const router = new DocumentRoutingService({}, {
    records: {
      inputs: async () => [{ materialId, path: `C:\\case\\doc${extension}`, sha256, bytes: 1024 }],
      commit: async (record) => {
        committed.push(record);
        return {
          schemaVersion: record.schemaVersion,
          policyVersion: record.policyVersion,
          workspaceId: record.workspaceId,
          materialId: record.materialId,
          routeJobId: record.routeJobId,
          completedAt: record.completedAt,
          durationMs: record.durationMs,
          mode: record.mode,
          status: record.status,
          finalEngine: record.finalEngine,
          errorCode: record.errorCode,
          failureStage: record.failureStage,
          productionReady: record.productionReady,
          sample: record.sample,
          quality: record.quality ?? null,
          attempts: record.attempts,
        };
      },
      list: async () => [],
      recover: async () => {},
    },
    sidecar: {
      samplePdf: async () => { calls.samplePdf++; throw Error('MUST_NOT_SAMPLE_PDF_IN_DEFAULT_PADDLE_MODE'); },
      convert: async () => {
        calls.sidecarConvert++;
        return sidecarResult ?? { jobId: randomUUID(), materialId, output: 'document.md', sha256: 'b'.repeat(64), sourceSha256: sha256, bytes: 42 };
      },
      recover: async () => {},
      close: async () => {},
    },
    mineru: {
      convert: async () => {
        calls.mineruConvert++;
        if (mineruError) throw mineruError;
        return mineruResult ?? {
          jobId: randomUUID(),
          materialId,
          engine: 'mineru',
          state: 'ocr-complete',
          output: 'ocr.json',
          sha256: 'c'.repeat(64),
          sourceSha256: sha256,
          bytes: 512,
          pageCount: 1,
          productionReady: true,
          quality: qualityReport(1),
        };
      },
      recover: async () => { calls.mineruRecover++; },
      close: async () => {},
    },
  });

  return { router, workspaceId, materialId, calls, committed };
}

test('PDF default auto routing goes directly to PaddleOCR without MarkItDown sampling or fallback', async () => {
  const ok = makeRouter({ extension: '.pdf' });
  const summary = await ok.router.route({ workspaceId: ok.workspaceId, materialId: ok.materialId, mode: 'auto', timeoutMs: 30000 });
  assert.equal(summary.status, 'succeeded');
  assert.equal(summary.finalEngine, 'mineru');
  assert.equal(ok.calls.samplePdf, 0);
  assert.equal(ok.calls.sidecarConvert, 0);
  assert.equal(ok.calls.mineruConvert, 1);

  const err = Object.assign(new Error('INTERNAL_ERROR'), { code: 'INTERNAL_ERROR' });
  const fail = makeRouter({ extension: '.pdf', mineruError: err });
  const failed = await fail.router.route({ workspaceId: fail.workspaceId, materialId: fail.materialId, mode: 'auto', timeoutMs: 30000 });
  assert.equal(failed.status, 'failed');
  assert.equal(fail.calls.samplePdf, 0);
  assert.equal(fail.calls.sidecarConvert, 0, 'Must not fall back to MarkItDown on PDF auto failure');
  assert.equal(fail.calls.mineruConvert, 1);
});

for (const extension of ['.docx', '.txt', '.html', '.htm']) {
  test(extension + ' is converted by the Paddle service and never enters the retired converter', async () => {
    const job = makeRouter({ extension });
    const summary = await job.router.route({ workspaceId: job.workspaceId, materialId: job.materialId, mode: 'auto', timeoutMs: 30000 });
    assert.equal(summary.status, 'succeeded');
    assert.equal(summary.finalEngine, 'mineru');
    assert.equal(job.calls.mineruConvert, 1);
    assert.equal(job.calls.sidecarConvert, 0);
    assert.equal(job.calls.samplePdf, 0);
  });
}

test('new requests reject retired modes and the private case worker has no document conversion method', async () => {
  const job = makeRouter({ extension: '.docx' });
  await assert.rejects(job.router.route({ workspaceId: job.workspaceId, materialId: job.materialId, mode: 'force-markitdown' }), { code: 'INVALID_REQUEST' });
  const { sidecarRequestSchema } = await import('../../desktop/shared/sidecar-contract.ts');
  const frame = { protocolVersion: 1, type: 'request', caseId: job.workspaceId, jobId: randomUUID(), requestId: randomUUID(),
    timeoutMs: 3000, params: { inputPath: 'C:/case/src.pdf', outputPath: 'C:/case/pdf-sample.json', format: 'pdf',
      inputIdentity: '00000001:0000000000000001', outputDirectoryIdentity: '00000001:0000000000000002', sourceSha256: 'a'.repeat(64) } };
  for (const method of ['document.convert', 'document.pdf-sample'])
    assert.equal(sidecarRequestSchema.safeParse({ ...frame, method }).success, false);
});

test('full package selects Paddle and excludes the retired runtime and converter', () => {
  const roots = JSON.stringify(P.profileById('full').roots);
  assert.match(roots, /paddleocr-cpu/i);
  assert.doesNotMatch(roots, /markitdown|mammoth/i);
});

test('workspace cards and step footer share the same centered responsive width', () => {
  const css = readFileSync(resolve(ROOT, 'desktop/renderer/src/styles.css'), 'utf8');
  const match = css.match(/\.workspace\s*>\s*:is\(([^)]+)\)\s*\{([^}]+)\}/);
  assert.ok(match);
  for (const selector of ['.workspace-heading', '.workspace-tools', '.import-card', '.advanced-tools', '.stage-navigation.step-footer'])
    assert.ok(match[1].includes(selector), selector);
  assert.match(match[2], /max-width:\s*1080px/);
  assert.match(match[2], /margin-inline:\s*auto/);
});

test('Electron measures matching card and footer edges at wide and narrow widths', { timeout: 60_000 }, async t => {
  const { build } = await import('vite');
  const { default: electron } = await import('electron');
  const directory = await mkdtemp(resolve(tmpdir(), 'candidate11-footer-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  await build({ configFile: false, logLevel: 'error', esbuild: { jsx: 'automatic' },
    define: { 'process.env.NODE_ENV': '"production"' }, build: { outDir: directory, emptyOutDir: false,
      lib: { entry: resolve(ROOT, 'tests/product/fixtures/wb08-layout-browser.tsx'), name: 'Layout',
        formats: ['iife'], fileName: () => 'layout.js', cssFileName: 'layout' } } });
  await writeFile(resolve(directory, 'index.html'), '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="layout.css"><div id="root"></div><script src="layout.js"></script>');
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  await promisify(execFile)(electron, [resolve(ROOT, 'tests/product/fixtures/candidate11-footer.cjs'), directory],
    { env, windowsHide: true, timeout: 30_000 });
});

test('Dismissed failed parsing materials persist per workspace and RecognitionPanel exposes one-click removal & restore', () => {
  const store = new Map();
  const prev = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
    },
  });
  try {
    const ws = randomUUID();
    const m1 = randomUUID(), m2 = randomUUID();
    assert.equal(loadDismissedParsingMaterials(ws).size, 0);
    saveDismissedParsingMaterials(ws, new Set([m1, m2]));
    const loaded = loadDismissedParsingMaterials(ws);
    assert.equal(loaded.has(m1), true);
    assert.equal(loaded.has(m2), true);
    saveDismissedParsingMaterials(ws, new Set());
    assert.equal(loadDismissedParsingMaterials(ws).size, 0);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prev });
  }

  const ui = readFileSync(resolve(ROOT, 'desktop/renderer/src/RecognitionPanel.tsx'), 'utf8');
  assert.match(ui, /data-action="remove-failed-material"/);
  assert.match(ui, /data-action="remove-all-failed"/);
  assert.match(ui, /data-action="restore-dismissed"/);
  assert.doesNotMatch(ui, /强制 MarkItDown/);
  assert.doesNotMatch(ui, /data-advanced-parser/);
});

test('Native Win32 GUI EXE launcher PortableLauncher.exe is built and declared as 法律文书脱敏助手.exe at archive root', () => {
  const exe = resolve(ROOT, 'out/native/PortableLauncher.exe');
  assert.ok(existsSync(exe), 'out/native/PortableLauncher.exe must be built');
  const bytes = readFileSync(exe);
  assert.equal(bytes.subarray(0, 2).toString('ascii'), 'MZ');
  assert.ok(bytes.includes(Buffer.from('longPathAware')), 'PortableLauncher.exe must embed longPathAware manifest');
  assert.equal(P.LAUNCHER_EXE_NAME, '法律文书脱敏助手.exe');
  assert.ok(P.REQUIRED_ENTRIES.includes('法律文书脱敏助手.exe'));
});

test('Desktop UI aligns with Apple soft-cards showcase and removes verbose clutter', () => {
  const app = readFileSync(resolve(ROOT, 'desktop/renderer/src/App.tsx'), 'utf8');
  const imp = readFileSync(resolve(ROOT, 'desktop/renderer/src/ImportPanel.tsx'), 'utf8');
  const ws = readFileSync(resolve(ROOT, 'desktop/renderer/src/WorkspacePanel.tsx'), 'utf8');
  const css = readFileSync(resolve(ROOT, 'desktop/renderer/src/styles.css'), 'utf8');
  assert.match(app, /data-action="font-scale"/);
  assert.match(app, /data-action="toggle-fullscreen"/);
  assert.match(app, /data-step-footer/);
  assert.doesNotMatch(app, /浏览步骤不会执行材料处理/);
  assert.doesNotMatch(ws, /创建时选择发布父目录/);
  assert.match(imp, /className="intro-grid"/);
  assert.match(imp, /className="file-type"/);
  assert.match(css, /\.soft-cards-shell \.intro-grid/);
  assert.match(css, /\.soft-cards-shell \.case-choice:has\(input:checked\)/);
});

test('Startup recovery skips quiescent workspaces whose external publishRoot was deleted without blocking new cases', async (t) => {
  const { mkdtemp, mkdir, rm, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { WorkspaceStore } = await import('../../desktop/electron/workspace/workspace-store.ts');

  const root = await mkdtemp(join(tmpdir(), 'c11-missing-publish-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const internal = join(root, 'internal');
  const parent1 = join(root, 'publish-1');
  const parent2 = join(root, 'publish-2');
  await mkdir(internal);
  await mkdir(parent1);
  await mkdir(parent2);

  const store = new WorkspaceStore(internal, '0.1.0');
  store.activateProductStoragePolicy();
  const first = await store.create(parent1, '已删除旧案');

  // Simulate user deleting the desktop publish folder after a finished test.
  await rm(parent1, { recursive: true, force: true });

  // Startup recovery must succeed and allow creating a brand-new case.
  const recovered = await store.recover();
  assert.equal(recovered.recovered, 0);
  const second = await store.create(parent2, '新案件');
  assert.equal(second.caseLabel, '新案件');

  // Recreate a brand-new folder at the EXACT SAME PATH as the deleted old case and create a new case there.
  await mkdir(parent1);
  const reusedPathCase = await store.create(parent1, '同名新案');
  assert.equal(reusedPathCase.caseLabel, '同名新案');
  // Recovery and maintenance must still succeed (old quiescent case skipped due to rootIdentity mismatch).
  assert.equal((await store.recover()).recovered, 0);
  const visited = [];
  await store.forEachMaintenanceWorkspace(64, async (id) => { visited.push(id); });
  assert.ok(visited.includes(reusedPathCase.workspaceId));
  assert.ok(!visited.includes(first.workspaceId));

  // Explicitly opening the orphaned case must still strictly fail.
  await assert.rejects(store.open(first.workspaceId), { code: 'WORKSPACE_INVALID' });

  // If the orphaned case has an active crash journal, recovery must still fail strictly.
  await writeFile(join(internal, first.workspaceId, '04_审计与恢复', '.transaction.json'), '{"corrupt":true}');
  await assert.rejects(store.recover());
});

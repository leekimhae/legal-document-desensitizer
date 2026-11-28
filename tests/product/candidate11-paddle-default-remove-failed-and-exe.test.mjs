import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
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

test('DOCX default auto routing still uses built-in local converter and force-markitdown remains available for PDF', async () => {
  const docx = makeRouter({ extension: '.docx' });
  const docxRes = await docx.router.route({ workspaceId: docx.workspaceId, materialId: docx.materialId, mode: 'auto', timeoutMs: 30000 });
  assert.equal(docxRes.status, 'succeeded');
  assert.equal(docxRes.finalEngine, 'markitdown');
  assert.equal(docx.calls.mineruConvert, 0);
  assert.equal(docx.calls.sidecarConvert, 1);

  const forced = makeRouter({ extension: '.pdf' });
  const forcedRes = await forced.router.route({ workspaceId: forced.workspaceId, materialId: forced.materialId, mode: 'force-markitdown', timeoutMs: 30000 });
  assert.equal(forcedRes.status, 'succeeded');
  assert.equal(forcedRes.finalEngine, 'markitdown');
  assert.equal(forced.calls.sidecarConvert, 1);
  assert.equal(forced.calls.mineruConvert, 0);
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

test('Desktop UI aligns with Apple soft-cards showcase (topbar font/fullscreen tools, 2-col import grid, principle grid, step-footer)', () => {
  const app = readFileSync(resolve(ROOT, 'desktop/renderer/src/App.tsx'), 'utf8');
  const imp = readFileSync(resolve(ROOT, 'desktop/renderer/src/ImportPanel.tsx'), 'utf8');
  const rec = readFileSync(resolve(ROOT, 'desktop/renderer/src/RecognitionPanel.tsx'), 'utf8');
  const css = readFileSync(resolve(ROOT, 'desktop/renderer/src/styles.css'), 'utf8');
  assert.match(app, /data-action="font-scale"/);
  assert.match(app, /data-action="toggle-fullscreen"/);
  assert.match(app, /data-step-footer/);
  assert.match(imp, /className="intro-grid"/);
  assert.match(imp, /className="file-type"/);
  assert.match(rec, /className="principle-grid"/);
  assert.match(css, /\.soft-cards-shell \.intro-grid/);
  assert.match(css, /\.soft-cards-shell \.case-choice:has\(input:checked\)/);
});

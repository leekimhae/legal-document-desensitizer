import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { prepareCaseMaterial } from '../../desktop/electron/case/acceptance-material.ts';
import { stageSealedOcrRoute } from '../../desktop/electron/case/acceptance-ocr.ts';
import { RouteRecordStore } from '../../desktop/electron/sidecar/route-record-store.ts';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';

test('WB-03 window fixture is a sealed OCR source the product revalidates', {
  skip: process.platform !== 'win32',
}, async () => {
  const base = await mkdtemp(join(tmpdir(), 'wb03-ocr-fixture-'));
  try {
    await mkdir(join(base, 'internal'));
    await mkdir(join(base, 'publish'));
    const store = new WorkspaceStore(join(base, 'internal'), '1.0.0');
    const workspace = await store.create(join(base, 'publish'), 'OCR fixture');
    const { caseRoot } = await store.importContext(workspace.workspaceId);
    const materialId = await prepareCaseMaterial(caseRoot, workspace.workspaceId,
      await readFile('tests/fixtures/T03.4/text-short.pdf'), '1.0.0', '.pdf');
    const staged = await stageSealedOcrRoute(store, workspace.workspaceId, caseRoot, materialId);
    const source = await new RouteRecordStore(store).ocrSource(workspace.workspaceId, materialId);
    assert.equal(source.material.text, staged.text);
    assert.ok(source.material.pages[0].blocks.length > 0);
    assert.equal(source.material.pages[0].imageSha256, staged.pages[0].imageSha256);
    assert.equal(source.imageFiles[0].sha256, staged.pages[0].imageSha256);
    assert.equal(source.imageFiles[0].bytes, (await readFile(source.imageFiles[0].path)).length);
  } finally { await rm(base, { recursive: true, force: true }); }
});

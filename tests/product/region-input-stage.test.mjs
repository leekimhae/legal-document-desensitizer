import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { stageRegionInput, removeRegionInput, recoverRegionInputs } from '../../desktop/electron/case/region-input-stage.ts';

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

test('Main stages a sealed page and a >1 MiB fixed index, then removes all raw copies', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'wb03-region-stage-'));
  const source = join(root, 'source');
  const output = join(root, 'output');
  await mkdir(source);
  await mkdir(output);
  const broker = new NativePathBroker();
  t.after(async () => { await broker.close(); await rm(root, { recursive: true, force: true }); });
  const bytes = Buffer.from('synthetic image bytes');
  const sourcePath = join(source, 'page.png');
  await writeFile(sourcePath, bytes);
  const sourceInfo = await broker.inspect(sourcePath);
  const sourceRoot = await broker.inspect(source);
  const outputRoot = await broker.inspect(output);
  const payload = { sourceKind: 'ocr-verified',
    caseDocuments: [{ documentId: 'm1', text: 'synthetic', sourceKind: 'ocr', sourceSha256: sha(bytes),
      routeJobId: '727c969d-7b50-407c-967c-37b92b523467', jobId: 'd89c11eb-1300-4e66-b379-c9ed42907f0e' },
    ...['docx', 'txt', 'text-pdf'].map(documentId => ({ documentId, text: `text ${documentId}`,
      sourceKind: 'verified-text', sourceSha256: sha(documentId),
      routeJobId: '727c969d-7b50-407c-967c-37b92b523467', jobId: 'd89c11eb-1300-4e66-b379-c9ed42907f0e' }))],
    materials: [{ documentId: 'm1', text: 'synthetic', pages: [{ page: 1,
      width: 10, height: 10, channels: 3, imageSha256: sha(bytes), blocks: [] }] }],
    receipt: { padding: 'x'.repeat(1_300_000) }, decision: null, manualDraft: null };
  const sourceFiles = [{ documentId: 'm1', page: 1, path: sourcePath,
    anchor: source, anchorIdentity: sourceRoot.identity, identity: sourceInfo.identity,
    bytes: bytes.length, sha256: sha(bytes) }];
  const staged = await stageRegionInput(broker, output, outputRoot.identity, payload, sourceFiles);
  assert.ok(staged.indexBytes > 1_000_000);
  assert.deepEqual(Object.keys(staged).sort(), ['indexBytes', 'indexIdentity', 'indexSha256']);
  const stagedRoot = join(output, 'region-input');
  const index = JSON.parse(await readFile(join(stagedRoot, 'index.json'), 'utf8'));
  assert.equal(index.version, 'region-input-v2');
  assert.deepEqual(index.caseDocuments, payload.caseDocuments);
  assert.equal(index.materials.length, 1); assert.equal(index.pages.length, 1);
  assert.equal(index.pages[0].name, 'page-0001-0001.png');
  assert.equal(index.pages[0].sha256, sha(bytes));
  assert.deepEqual(await readFile(join(stagedRoot, index.pages[0].name)), bytes);
  await removeRegionInput(broker, output, outputRoot.identity, staged);
  await assert.rejects(readFile(join(stagedRoot, 'index.json')));
  await assert.rejects(readFile(join(stagedRoot, index.pages[0].name)));
});

test('failed source digest leaves no staged raw input', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'wb03-region-stage-bad-'));
  const source = join(root, 'source');
  const output = join(root, 'output');
  await mkdir(source);
  await mkdir(output);
  const broker = new NativePathBroker();
  t.after(async () => { await broker.close(); await rm(root, { recursive: true, force: true }); });
  const sourcePath = join(source, 'page.png');
  await writeFile(sourcePath, 'synthetic');
  const sourceInfo = await broker.inspect(sourcePath);
  const sourceRoot = await broker.inspect(source);
  const outputRoot = await broker.inspect(output);
  const payload = { sourceKind: 'ocr-verified', materials: [{ documentId: 'm1', text: 'x',
    pages: [{ page: 1, width: 10, height: 10, channels: 3,
      imageSha256: '0'.repeat(64), blocks: [] }] }], receipt: {}, decision: null,
  manualDraft: null, caseDocuments: [{ documentId: 'm1', text: 'x', sourceKind: 'ocr',
    sourceSha256: 'a'.repeat(64), routeJobId: '727c969d-7b50-407c-967c-37b92b523467',
    jobId: 'd89c11eb-1300-4e66-b379-c9ed42907f0e' }] };
  await assert.rejects(stageRegionInput(broker, output, outputRoot.identity, payload,
    [{ documentId: 'm1', page: 1, path: sourcePath, anchor: source,
      anchorIdentity: sourceRoot.identity, identity: sourceInfo.identity,
      bytes: 9, sha256: '0'.repeat(64) }]));
  await assert.rejects(readFile(join(output, 'region-input', 'index.json')));
});

test('stage rejects missing duplicate reordered and misclassified OCR sources before creating copies', async () => {
  const doc = (documentId, sourceKind = 'ocr') => ({ documentId, text: documentId, sourceKind,
    sourceSha256: 'a'.repeat(64), routeJobId: '727c969d-7b50-407c-967c-37b92b523467',
    jobId: 'd89c11eb-1300-4e66-b379-c9ed42907f0e' });
  const material = documentId => ({ documentId, text: documentId, pages: [{ page: 1,
    width: 10, height: 10, channels: 3, imageSha256: 'b'.repeat(64), blocks: [] }] });
  for (const caseDocuments of [undefined, [doc('a')], [doc('a'), doc('a')],
    [doc('b'), doc('a')], [doc('a'), doc('b', 'verified-text')],
    [{ ...doc('a'), text: 'changed' }, doc('b')], [{ ...doc('a'), jobId: null }, doc('b')]]) {
    let writes = 0;
    const broker = { mkdir: async () => { writes++; throw Error('unexpected write'); } };
    await assert.rejects(stageRegionInput(broker, 'unused', 'unused', {
      sourceKind: 'ocr-verified', caseDocuments, materials: [material('a'), material('b')],
      receipt: {}, decision: null, manualDraft: null,
    }, [{}, {}]), { code: 'SENSITIVE_REGION_SOURCE_UNAVAILABLE' });
    assert.equal(writes, 0);
  }
});

test('an older 1280-page staging directory remains recoverable', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'wb03-region-1280-'));
  const output = join(root, 'output');
  const staged = join(output, 'region-input');
  await mkdir(staged, { recursive: true });
  const broker = new NativePathBroker();
  t.after(async () => { await broker.close(); await rm(root, { recursive: true, force: true }); });
  for (let index = 0; index < 1280; index++)
    await writeFile(join(staged, `page-${String(index).padStart(4, '0')}.png`), 'x');
  await writeFile(join(staged, 'index.json'), '{}');
  const outputInfo = await broker.inspect(output);
  await removeRegionInput(broker, output, outputInfo.identity);
  await assert.rejects(readFile(join(staged, 'index.json')));
});

test('startup recovery removes only abandoned raw input below a checked case root', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'wb03-region-recover-'));
  const jobs = join(root, '02_解析中间产物');
  const job = join(jobs, '9acd3cb3-ae03-44c2-a868-199897b7a881');
  const raw = join(job, 'region-input');
  await mkdir(raw, { recursive: true });
  const safeOutput = join(job, 'region-output');
  await mkdir(safeOutput);
  await writeFile(join(raw, 'index.json'), '{}');
  await writeFile(join(raw, 'page-0001-0001.png'), 'synthetic');
  await writeFile(join(safeOutput, 'page-0001-0001.png'), 'safe');
  const broker = new NativePathBroker();
  t.after(async () => { await broker.close(); await rm(root, { recursive: true, force: true }); });
  assert.equal(await recoverRegionInputs(broker, root), 1);
  await assert.rejects(readFile(join(raw, 'index.json')));
  assert.equal((await readFile(join(safeOutput, 'page-0001-0001.png'))).toString(), 'safe');
  assert.equal(await recoverRegionInputs(broker, root), 0);
});

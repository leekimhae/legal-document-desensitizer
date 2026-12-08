import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { stageRegionProduct } from '../../desktop/electron/case/region-artifact-store.ts';
import { PublicationGenerationStore } from '../../desktop/electron/release/publication-generation-store.ts';
import { buildPublicationManifest } from '../../desktop/electron/release/publication-manifest.ts';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { readArtifact, restoreArtifactText, saveRestoredText } from '../../desktop/electron/restore/artifact.ts';
import { prepareWordFile, prepareWordText, renderWord, saveWord } from '../../desktop/electron/restore/word.ts';
import { artifactTextLimit, createArtifactRestoreBridge } from '../../desktop/shared/artifact-restore-contract.ts';
import { encodeFrame } from '../../desktop/electron/ipc/sidecar-codec.ts';
import { publishPrepareRequest, sidecarRequestSchema } from '../../desktop/shared/sidecar-contract.ts';
import { regionBoxPixelCount, regionCoveragePermille } from '../../desktop/shared/region-contract.ts';
import { parsePublicationOwnership } from '../../desktop/electron/release/publication-ownership.ts';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const MiB = 1024 * 1024;
const canonical = value => JSON.stringify(value, (_key, item) =>
  item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item);
async function temporary(t) {
  const root = await mkdtemp(join(tmpdir(), 'large-case-delivery-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test('step 05 reads and saves >1 MiB and creates editable Word that reopens', async t => {
  const root = await temporary(t), publish = join(root, '02_Agent脱敏材料'), project = resolve('.');
  const source = '合成记录【人名1】和正文。\n'.repeat(42_000);
  const input = join(root, 'input.md');
  await writeFile(input, source);
  const text = await readArtifact(input, project);
  assert.ok(Buffer.byteLength(text) > MiB);
  const pairs = [['【人名1】', '合成案例张三张三']];
  const { restoredText, count } = restoreArtifactText(text, pairs);
  assert.equal(count, 42_000);
  const output = join(root, 'restored.md');
  await saveRestoredText([publish], output, restoredText, () => {});
  assert.equal(await readFile(output, 'utf8'), restoredText);
  await assert.rejects(saveRestoredText([publish], output, restoredText, () => {}), { code: 'OUTPUT_EXISTS' });
  const model = await prepareWordText(text, 'md', project);
  const expected = restoreArtifactText(model.text, pairs).restoredText;
  const word = await renderWord(model, pairs, expected, project);
  const destination = join(root, 'restored.docx');
  await saveWord([publish], destination, word, () => {});
  assert.equal((await prepareWordFile(destination, project)).text, expected);
  assert.throws(() => restoreArtifactText('界'.repeat(Math.floor(artifactTextLimit / 3) + 1), []),
    { code: 'FILE_LIMIT' });
});

test('step 05 passes large text through the isolated editable Word writer', async () => {
  const project = resolve('.');
  const pairs = [['【人名1】', '合成案例张三张三']];
  const text = '合成记录【人名1】和正文。\n'.repeat(42_000);
  assert.ok(Buffer.byteLength(text) > MiB);
  const model = await prepareWordText(text, 'md', project);
  const restored = restoreArtifactText(model.text, pairs);
  assert.equal(restored.count, 42_000);
  const bytes = await renderWord(model, pairs, restored.restoredText, project);
  assert.equal(bytes.subarray(0, 4).toString('hex'), '504b0304');
});

test('step 05 shows the file limit at the IPC boundary for oversized pasted text', async () => {
  const restore = createArtifactRestoreBridge(() => assert.fail('oversized text reached Main'));
  const reply = await restore.request({ protocolVersion: 1, action: 'text', requestId: randomUUID(),
    workspaceId: randomUUID(), text: 'A'.repeat(artifactTextLimit + 1) });
  assert.equal(reply.ok, false);
  assert.equal(reply.error.code, 'FILE_LIMIT');
  assert.match(reply.error.message, /32 MiB/u);
});

test('publication prepare accepts 4,000 page references and large files', () => {
  const caseId = randomUUID(), doc = `documents/${randomUUID()}.md`, hash = sha('fixture');
  const identity = '12345678:1234567890abcdef';
  const safeText = { packagePath: `C:/job/02_解析中间产物/${randomUUID()}/publish-safe-text`,
    packageIdentity: identity, contextDigest: hash,
    files: [doc, 'safety-report.json'].map(name => ({ name, bytes: MiB + 1, identity, sha256: hash })) };
  const safePages = Array.from({ length: 4000 }, (_, i) => ({ sha256: sha(String(i)), bytes: MiB + 1, identity }));
  const frame = publishPrepareRequest.parse({ protocolVersion: 1, type: 'request', requestId: randomUUID(),
    jobId: randomUUID(), caseId, timeoutMs: 60_000, method: 'publish.prepare', params: {
      releaseId: randomUUID(), sourcePlanDigest: hash, indexDigest: hash, reportDigest: hash,
      publicationBinding: { workspaceId: caseId, epochId: randomUUID() }, safeText, safePages,
      candidate: { path: 'C:/private', identity, files: [doc, 'safety-report.json', '案件材料索引.md',
        ...safePages.map(page => `assets/${page.sha256}.png`)].map(name => ({ name, identity })) },
    } });
  assert.equal(frame.params.safePages.length, 4000);
});

test('step 04 activates and reopens 1,301 assets and a >1 MiB document through the native broker',
  { timeout: 240_000 }, async t => {
    const root = await temporary(t), internal = join(root, 'internal'), parent = join(root, 'external');
    await mkdir(internal);
    await mkdir(parent);
    const workspace = new WorkspaceStore(internal, '0.1.0');
    const created = await workspace.createV2(parent, '合成容量');
    const context = await workspace.storageContext(created.workspaceId);
    const sourceRoot = join(context.caseRoot, '05_发布暂存', randomUUID());
    await mkdir(sourceRoot);
    const { entries, document, body } = await writeLargeCandidate(sourceRoot);
    const broker = new NativePathBroker();
    try {
      const store = await PublicationGenerationStore.open(broker, context);
      const head = await store.resolveHead();
      const manifest = buildPublicationManifest({ workspaceId: context.workspaceId, epochId: head.epochId,
        releaseId: randomUUID(), entries,
        provenance: { sourcePlanDigest: sha('plan'), indexDigest: sha('index'), reportDigest: sha('report') } });
      const result = await store.commit(head.leaseId, { sourceRoot, manifest, operationId: randomUUID(),
        tokenDigest: sha('token'), requestDigest: sha('request') });
      assert.equal(result.sequence, 1);
      const reopened = await store.resolveHead();
      assert.equal(reopened.manifest.entries.length, 1304);
      assert.deepEqual(await store.read(reopened.leaseId, document), body);
      await store.releaseHead(reopened.leaseId);
    } finally {
      await broker.close();
    }
  });

test('Main compares every chunk of a render receipt larger than 1 MiB', async t => {
  const root = await temporary(t), job = join(root, 'region-output'), hash = sha('fixture');
  await mkdir(job);
  const materials = [], pages = [];
  for (let doc = 1; doc <= 3; doc++) {
    const documentId = randomUUID(), material = { documentId, pages: [] };
    materials.push(material);
    for (let page = 1; page <= 1000; page++) {
      const name = `page-${String(doc).padStart(4, '0')}-${String(page).padStart(4, '0')}.png`;
      await writeFile(join(job, name), '');
      material.pages.push({ page, width: 1, height: 1, imageSha256: hash, boxes: [] });
      pages.push({ name, page, documentId, bytes: 33, sha256: hash, boxCount: 0,
        boxPixelCount: 0, changedPixelCount: 0, filledPixelCount: 0, outsideChangedPixelCount: 0,
        inputPixelSha256: hash, outputPixelSha256: hash, reencoded: false });
    }
  }
  const bindings = { sourceDigest: hash, resolutionDigest: hash, decisionDigest: hash, manualDigest: hash };
  const plan = { finalRegionVersion: 'sensitive-final-regions-v1', resolutionVersion: 'sensitive-resolution-v1',
    ...bindings, contextDigest: sha(canonical(bindings)), fill: [0, 0, 0, 255],
    publishable: true, blockers: [], materials };
  plan.planDigest = sha(canonical(plan));
  const receipt = { planDigest: plan.planDigest, contextDigest: plan.contextDigest, pages };
  const bytes = Buffer.from(canonical(receipt));
  assert.ok(bytes.length > MiB);
  bytes[bytes.length - 1] ^= 1;
  await writeFile(join(job, 'receipt.json'), bytes);
  const chunks = [];
  const broker = {
    inspect: async path => ({ directory: path === job, identity: hash, bytes: bytes.length }),
    readChunk: async (path, offset, length, check) => {
      assert.equal(path, join(job, 'receipt.json'));
      assert.equal(check.identity, hash);
      assert.equal(check.anchor, job);
      chunks.push(offset);
      return bytes.subarray(offset, offset + length);
    },
  };
  await assert.rejects(stageRegionProduct(broker, root, randomUUID(), root, hash, plan, receipt),
    { code: 'SENSITIVE_REGION_OUTPUT_INVALID' });
  assert.deepEqual(chunks, [0, MiB]);
});

async function writeLargeCandidate(root) {
  const document = `documents/${randomUUID()}.md`;
  const body = Buffer.from('合成脱敏材料。\n'.repeat(60_000));
  const entries = [];
  async function add(path, bytes) {
    await writeFile(join(root, path), bytes);
    entries.push({ path, byteSize: bytes.length, digest: sha(bytes) });
  }
  await mkdir(join(root, 'documents'));
  await mkdir(join(root, 'assets'));
  await add(document, body);
  await add('safety-report.json', Buffer.from('{}'));
  await add('案件材料索引.md', Buffer.from('合成目录'));
  for (let index = 0; index < 1301; index++) {
    const bytes = Buffer.from(`synthetic page ${index}`);
    await add(`assets/${sha(bytes)}.png`, bytes);
  }
  return { entries, document, body };
}

test('recovery protocol conveys a large authenticated ciphertext without putting plaintext on the wire', () => {
  const hash = sha('ciphertext'), identity = '12345678:1234567890abcdef';
  const frame = sidecarRequestSchema.parse({ protocolVersion: 1, type: 'request', method: 'sensitive.recovery-session',
    requestId: randomUUID(), jobId: randomUUID(), caseId: randomUUID(), timeoutMs: 60_000,
    params: { envelopeBase64: 'YWFh'.repeat(300_000), saltRecordBase64: 'YQ==',
      inputDigest: hash, caseRootIdentity: identity, recoveryDirectoryIdentity: identity } });
  assert.ok(encodeFrame(frame).readUInt32BE(0) > MiB);
});

test('overlapping OCR boxes count union pixels once in regionCoveragePermille', () => {
  const boxes = [{ bbox: [0, 0, 100, 100] }, { bbox: [50, 0, 150, 100] }];
  assert.equal(regionBoxPixelCount(boxes), 15_000);
  assert.equal(regionCoveragePermille([{ pages: [{ width: 200, height: 100, boxes }] }]), 750);
});

test('publication ownership journal accepts more than 1,540 file rows', () => {
  const root = 'C:\\publish', identity = '12345678:1234567890abcdef', hash = sha('entry');
  const target = join(root, 'versions', randomUUID());
  const activationPath = join(root, 'activation-v2', 'successors', `next-${hash}.json`);
  const rows = [
    JSON.stringify({ kind: 'intent', target, rootIdentity: identity, activationPath,
      activationSha256: hash, manifestSha256: hash }),
    JSON.stringify({ kind: 'directory', path: target, identity }),
  ];
  for (let i = 0; i < 2000; i++) {
    rows.push(JSON.stringify({ kind: 'file', path: join(target, 'assets', `p-${i}.png`),
      identity, bytes: 16, sha256: hash }));
  }
  rows.push(JSON.stringify({ kind: 'file', path: join(target, 'manifest.json'), identity, bytes: 128, sha256: hash }));
  rows.push(JSON.stringify({ kind: 'activated', path: activationPath, sha256: hash, identity }));
  const parsed = parsePublicationOwnership(Buffer.from(`${rows.join('\n')}\n`), root, identity);
  assert.equal(parsed.files.length, 2001);
  assert.ok(parsed.activated);
});

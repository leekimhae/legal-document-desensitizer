import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { deflateSync } from 'node:zlib';
import ts from 'typescript';
import { RegionArtifactError, parseRegionManifest, textOnlyPageBinding,
  verifyRegionManifest } from '../../desktop/electron/case/region-artifact-store.ts';
import { EngineRefusal } from '../../desktop/electron/case/engine-session.ts';
import { PathError } from '../../desktop/electron/paths/native-broker.ts';
import { canonicalDecision } from '../../desktop/electron/review/decision-journal.ts';
import { readinessSourceProblem } from '../../desktop/electron/case/review-readiness.ts';
import { buildSensitivePreview } from '../../desktop/shared/preview-contract.ts';
import { deriveReadiness, readinessPreviewDigest,
  reviewReadinessSchema } from '../../desktop/shared/review-readiness-contract.ts';
import { previewClearedDocuments } from './fixtures/preview-case.mjs';

// Execute the private production boundary, with only persisted/engine inputs
// replaced. No Electron, Native process, existing case or copied readiness logic.
const source = await readFile(new URL('../../desktop/electron/case/case-controller.ts', import.meta.url), 'utf8');
const tree = ts.createSourceFile('case-controller.ts', source, ts.ScriptTarget.Latest, true);
const declarations = new Map();
function visit(node) {
  if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name)
    declarations.set(node.name.text, node);
  ts.forEachChild(node, visit);
}
visit(tree);
function executable(name) {
  const declaration = declarations.get(name);
  assert.ok(declaration, `production declaration ${name} exists`);
  const printed = declaration.getText(tree).replace(/^export\s+/u, '');
  return ts.transpileModule(printed, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
}
const CaseRefusal = new Function(executable('CaseRefusal') + '\nreturn CaseRefusal;')();
const dependencyNames = ['readPolicyInLock', 'readCommitted', 'verifyRegionManifest', 'parseRegionManifest',
  'CaseRefusal', 'RegionArtifactError', 'sha256', 'canonical', 'regionFinalInputInLock',
  'finalPlanInLock', 'buildSensitivePreview', 'readinessPreviewDigest', 'EngineRefusal',
  'readinessSourceProblem', 'deriveReadiness', 'textOnlyPageBinding'];
const createReadiness = new Function(...dependencyNames,
  executable('reviewReadinessInLock') + '\nreturn reviewReadinessInLock;');
const receipt = JSON.parse(await readFile(new URL('./fixtures/preview-cleared-receipt.json', import.meta.url), 'utf8'));
const WORKSPACE = '550e8400-e29b-41d4-a716-446655440000';
const OTHER_WORKSPACE = '550e8400-e29b-41d4-a716-446655440001';
const CASE_ROOT = 'C:\\wb04a-private-memory-case';
const sha = value => createHash('sha256').update(value).digest('hex');
const digest = value => sha(canonicalDecision(value));

// A complete 1x1 RGBA PNG, including valid chunk CRCs and compressed pixel data.
function pngChunk(type, data) {
  const content = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  let crc = 0xffffffff;
  for (const byte of content) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ crc >>> 1 : crc >>> 1;
  }
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4); checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([length, content, checksum]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(1, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), pngChunk('IHDR', ihdr),
  pngChunk('IDAT', deflateSync(Buffer.from([0, 0, 0, 0, 255]))), pngChunk('IEND', Buffer.alloc(0))]);

async function fixture({ render = true, image = 'valid', workspaceId = WORKSPACE,
  inputError = null, caseRoot = CASE_ROOT } = {}) {
  const plan = { planDigest: 'a'.repeat(64), contextDigest: 'b'.repeat(64), blockers: [], materials: [{documentId:'p1'}] };
  const caseDocuments = previewClearedDocuments.map((document, index) => ({ ...document,
    sourceKind: index === 0 ? 'ocr' : 'verified-text', sourceSha256: sha(document.text),
    routeJobId: `550e8400-e29b-41d4-a716-44665544${String(10 + index).padStart(4, '0')}`,
    jobId: `550e8400-e29b-41d4-a716-44665544${String(20 + index).padStart(4, '0')}` }));
  const payload = { sourceKind: 'ocr-verified', caseDocuments, receipt,
    materials: [{ ...previewClearedDocuments[0], pages: [{ page: 1, width: 1, height: 1,
      channels: 4, imageSha256: sha(png), blocks: [{ blockId: 'p0001-b0001',
        bbox: [0, 0, 1, 1], text: previewClearedDocuments[0].text }] }] }] };
  const page = { documentId: 'p1', page: 1, width: 1, height: 1,
    bytes: png.length, sha256: sha(png), sourceSha256: 'c'.repeat(64),
    boxCount: 0, boxPixelCount: 0, changedPixelCount: 0, filledPixelCount: 0,
    outsideChangedPixelCount: 0, inputPixelSha256: 'd'.repeat(64),
    outputPixelSha256: 'd'.repeat(64), reencoded: false };
  const body = { version: 'region-manifest-v1', workspaceId,
    planDigest: plan.planDigest, contextDigest: plan.contextDigest, pages: [page] };
  const manifest = { ...body, renderDigest: digest(body) };
  const pageRoot = join(caseRoot, '05_发布暂存', 'regions', 'pages');
  const pagePath = join(pageRoot, `${page.sha256}.png`);
  const directories = new Set([caseRoot, join(caseRoot, '05_发布暂存'),
    join(caseRoot, '05_发布暂存', 'regions'), pageRoot]);
  const identity = '00000001:0000000000000001';
  const broker = {
    async inspect(path) {
      if (directories.has(path)) return { identity, directory: true, readonly: false, bytes: 0 };
      assert.equal(path, pagePath, 'verifier reads only the manifest-bound PNG');
      if (image === 'missing') throw Object.assign(new Error('missing in memory'), { code: 'ENOENT' });
      return { identity, directory: false, readonly: false, bytes: png.length };
    },
    async readPrefix(path, length) { assert.equal(path, pagePath); return png.subarray(0, length); },
    async hash(path) { assert.equal(path, pagePath); return image === 'drift' ? 'e'.repeat(64) : sha(png); },
  };
  const calls = [], previewInputs = [];
  const inputs = {
    readPolicyInLock: async () => ({ fixture: 'current policy' }),
    readCommitted: async (_broker, _root, action) => {
      calls.push(action);
      if (action === 'region.render') return render ? { kind: 'ok', container: { payload: manifest } } : { kind: 'none' };
      assert.ok(['scan.run', 'resolve.run'].includes(action));
      return { kind: 'ok', container: { payload: { fixture: action } } };
    },
    verifyRegionManifest, parseRegionManifest, CaseRefusal, RegionArtifactError,
    sha256: sha, canonical: canonicalDecision,
    regionFinalInputInLock: async () => {
      calls.push('final-input');
      if (inputError) throw inputError;
      return { payload };
    },
    finalPlanInLock: async () => plan,
    buildSensitivePreview: (documents, resolution) => {
      previewInputs.push(documents);
      return buildSensitivePreview(documents, resolution);
    },
    readinessPreviewDigest, EngineRefusal, readinessSourceProblem, deriveReadiness, textOnlyPageBinding,
  };
  const readiness = createReadiness(...dependencyNames.map(name => inputs[name]));
  const expected = await readinessPreviewDigest(buildSensitivePreview(previewClearedDocuments, receipt), plan.contextDigest);
  return { broker, manifest, calls, caseRoot, pagePath, payload, previewInputs, expected,
    read: () => readiness(broker, caseRoot, WORKSPACE, expected) };
}

test('a physically verified current PNG yields the actual ready schema and render digest', async () => {
  const f = await fixture();
  const result = reviewReadinessSchema.parse(await f.read());
  assert.equal(result.ready, true);
  assert.deepEqual(result.blockers, []);
  assert.equal(result.renderDigest, f.manifest.renderDigest);
});

test('readiness previews the full verified cohort while image materials contain only the OCR source', async () => {
  const f = await fixture();
  const result = reviewReadinessSchema.parse(await f.read());
  assert.deepEqual(f.payload.materials.map(document => document.documentId), [previewClearedDocuments[0].documentId]);
  assert.deepEqual(f.payload.caseDocuments.map(document => document.sourceKind), ['ocr', 'verified-text', 'verified-text']);
  assert.deepEqual(f.previewInputs, [previewClearedDocuments], 'both verified-text sources must reach the real preview builder');
  assert.equal(result.previewDigest, f.expected, 'the readiness digest must cover the complete text cohort');
});

test('a missing current source blocks readiness before any full-cohort preview can be claimed', async () => {
  const f = await fixture({ inputError: new CaseRefusal('SENSITIVE_REGION_SOURCE_UNAVAILABLE') });
  const result = reviewReadinessSchema.parse(await f.read());
  assert.equal(result.ready, false);
  assert.deepEqual(result.blockers, ['OCR_SOURCE_CHANGED', 'PREVIEW_STALE', 'IMAGE_STALE']);
  assert.deepEqual(f.previewInputs, [], 'an unavailable source cannot produce a partial preview');
  assert.notEqual(result.previewDigest, f.expected);
  assert.equal(result.renderDigest, f.manifest.renderDigest, 'a verified old image remains a digest, never a current readiness claim');
});

test('no committed render is incomplete and cannot claim a render digest', async () => {
  const f = await fixture({ render: false });
  const result = reviewReadinessSchema.parse(await f.read());
  assert.equal(result.ready, false);
  assert.deepEqual(result.blockers, ['IMAGE_NOT_RENDERED']);
  assert.equal(result.renderDigest, null);
});

for (const image of ['missing', 'drift']) {
  test(`an existing manifest with a ${image} PNG becomes an image blocker without a render witness`, async () => {
    const f = await fixture({ image });
    await assert.rejects(verifyRegionManifest(f.broker, CASE_ROOT, f.manifest), error =>
      error instanceof RegionArtifactError && error.code === 'SENSITIVE_REGION_MANIFEST_TAMPERED');
    const result = reviewReadinessSchema.parse(await f.read());
    assert.equal(result.ready, false);
    assert.deepEqual(result.blockers, ['IMAGE_STALE']);
    assert.equal(result.renderDigest, null, 'an unverified stored image cannot supply a render witness');
  });
}

for (const [name, error] of [
  ['unknown input failure', new Error('private input failure')],
  ['isolation failure', new EngineRefusal('ISOLATION_REQUIRED')],
  ['path recovery failure', new PathError('PATH_RECOVERY')],
]) {
  test(`${name} continues to throw rather than becoming incomplete readiness`, async () => {
    const f = await fixture({ inputError: error });
    await assert.rejects(f.read(), actual => actual === error);
  });
}

test('a verified manifest from another workspace cannot become ready', async () => {
  const f = await fixture({ workspaceId: OTHER_WORKSPACE });
  await assert.rejects(f.read(), error => error instanceof CaseRefusal
    && error.code === 'SENSITIVE_REGION_MANIFEST_TAMPERED');
  assert.equal(f.calls.includes('final-input'), false, 'cross-workspace input is refused before the final plan');
});

for (const image of ['missing', 'drift']) {
  test(`a foreign-workspace manifest with a ${image} PNG remains a hard refusal`, async () => {
    const f = await fixture({ workspaceId: OTHER_WORKSPACE, image });
    await assert.rejects(f.read(), error => (error instanceof CaseRefusal || error instanceof RegionArtifactError)
      && error.code === 'SENSITIVE_REGION_MANIFEST_TAMPERED');
    assert.equal(f.calls.includes('final-input'), false, 'a damaged foreign image cannot enter final-plan readiness');
  });
}

function failBrokerAt(broker, operation, error, caseRoot = CASE_ROOT) {
  if (operation === 'root-inspect' || operation === 'page-inspect') {
    const inspect = broker.inspect;
    broker.inspect = async (path, ...args) => {
      if (operation === 'root-inspect' ? path === caseRoot : path.endsWith('.png')) throw error;
      return await inspect.call(broker, path, ...args);
    };
  } else {
    broker[operation] = async () => { throw error; };
  }
}

// ISOLATION_REQUIRED is not a NativePathBroker reply/PathError code. Its actual
// engine boundary is covered above; these are genuine typed broker refusals.
for (const [name, makeError] of [
  ['PATH_RECOVERY', () => new PathError('PATH_RECOVERY')],
  ['PATH_PROTOCOL', () => new PathError('PATH_PROTOCOL')],
  ['PATH_BUSY', () => new PathError('PATH_BUSY')],
  ['unknown Error', () => new Error('private broker failure')],
]) {
  for (const operation of ['root-inspect', 'page-inspect', 'readPrefix', 'hash']) {
    test(`the real manifest verifier preserves ${name} from ${operation}`, async () => {
      const f = await fixture();
      const error = makeError();
      failBrokerAt(f.broker, operation, error);
      await assert.rejects(verifyRegionManifest(f.broker, f.caseRoot, f.manifest), actual => actual === error);
    });

    test(`readiness cannot turn broker ${name} from ${operation} into an image blocker`, async () => {
      const f = await fixture();
      const error = makeError();
      failBrokerAt(f.broker, operation, error);
      await assert.rejects(f.read(), actual => actual === error);
    });
  }
}

for (const fileExists of [true, false]) {
  test(`PATH_IO with an owned PNG ${fileExists ? 'present preserves the original refusal' : 'truly absent yields IMAGE_STALE'}`, async t => {
    const caseRoot = await mkdtemp(join(tmpdir(), 'wb04a-review-readiness-private-'));
    t.after(async () => {
      assert.equal(dirname(resolve(caseRoot)), resolve(tmpdir()), 'cleanup remains inside the owned temporary root');
      await rm(caseRoot, { recursive: true, force: true });
    });
    const f = await fixture({ caseRoot });
    await mkdir(dirname(f.pagePath), { recursive: true });
    if (fileExists) await writeFile(f.pagePath, png);
    const error = new PathError('PATH_IO');
    failBrokerAt(f.broker, 'page-inspect', error, caseRoot);
    if (fileExists) {
      await assert.rejects(verifyRegionManifest(f.broker, caseRoot, f.manifest), actual => actual === error);
      await assert.rejects(f.read(), actual => actual === error);
    } else {
      await assert.rejects(verifyRegionManifest(f.broker, caseRoot, f.manifest), actual =>
        actual instanceof RegionArtifactError && actual.code === 'SENSITIVE_REGION_MANIFEST_TAMPERED');
      const result = reviewReadinessSchema.parse(await f.read());
      assert.equal(result.ready, false);
      assert.deepEqual(result.blockers, ['IMAGE_STALE']);
      assert.equal(result.renderDigest, null);
    }
  });
}

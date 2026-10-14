import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, mkdtemp, rm, lstat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join, resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

// Actual unmodified Main function; only imported-record lookup, the native
// broker boundary, and route-store boundary are mocked. No native executable,
// sidecar, model, GUI, build, or target-machine mutation is invoked.
const repo = process.cwd();
const archive = resolve(repo, 'artifacts/WB-08/remote-ui-20261013/diagnostics/ir-archive-review-20261014');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const fixture = await readFile(join(repo, 'artifacts/WB-08/preparation-20261011/fixtures/mixed/docx-structure.docx'));
assert.equal(hash(fixture), 'e068a5960ee1813d96a8d94e142efce1b4c779150b1b6081d43357843c614560');
const originalRoute = JSON.parse(await readFile(join(archive, 'members/8b466545-ff94-4004-82f0-79b530c3550c/route.json'), 'utf8'));
const markdown = await readFile(join(archive, 'members/5988f77c-fe59-4854-8ab5-51292b2ec576/document.md'));
assert.equal(originalRoute.status, 'succeeded');
assert.equal(originalRoute.finalEngine, 'markitdown');
assert.equal(originalRoute.sourceSha256, hash(fixture));
assert.equal(originalRoute.artifact.sha256, hash(markdown));
assert.equal(originalRoute.artifact.bytes, markdown.length);
const owned = await mkdtemp(join(archive, '.case-documents-probe-'));
assert.equal(dirname(resolve(owned)), archive);
assert.ok(!((await lstat(owned)).isSymbolicLink()));
let hooks;
let observation;
let caught;
try {
  const workspaceId = randomUUID(), materialId = randomUUID(), batchId = randomUUID();
  const routeJobId = randomUUID(), artifactJobId = randomUUID();
  const caseRoot = join(owned, 'internal', workspaceId);
  const sourcePath = join(caseRoot, '01_原始材料', batchId, `${materialId}.docx`);
  const mdPath = join(caseRoot, '02_解析中间产物', artifactJobId, 'document.md');
  const routePath = join(caseRoot, '02_解析中间产物', routeJobId, 'route.json');
  const importPath = join(caseRoot, '00_任务配置', 'imports', `${batchId}.json`);
  await mkdir(dirname(sourcePath), { recursive: true });
  await mkdir(dirname(mdPath), { recursive: true });
  await mkdir(dirname(routePath), { recursive: true });
  await mkdir(dirname(importPath), { recursive: true });
  await mkdir(join(owned, 'publish'));
  await writeFile(sourcePath, fixture, { flag: 'wx' });
  await writeFile(mdPath, markdown, { flag: 'wx' });
  const route = { ...originalRoute, workspaceId, materialId, routeJobId,
    attempts: originalRoute.attempts.map((attempt) => ({ ...attempt,
      jobId: attempt.jobId === originalRoute.artifact.jobId ? artifactJobId : attempt.jobId })),
    artifact: { ...originalRoute.artifact, jobId: artifactJobId } };
  await writeFile(routePath, JSON.stringify(route) + '\n', { flag: 'wx' });
  const now = new Date().toISOString();
  const receipt = { schemaVersion: 1, workspaceId, batchId, sequence: 1, importedAt: now,
    appVersion: '0.1.0', files: [{ materialId, name: 'docx-structure.docx', bytes: fixture.length,
      sha256: hash(fixture), extension: '.docx', importedAt: now, sourcePath,
      selectionRoot: dirname(sourcePath), relativeSource: `${materialId}.docx`,
      sourceSha256: hash(fixture), mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      sourceIdentity: { device: '1', inode: '1', mtimeNs: '1', ctimeNs: '1' } }], rejected: [] };
  await writeFile(importPath, JSON.stringify(receipt) + '\n', { flag: 'wx' });
  const { importReceiptSchema } = await import(pathToFileURL(join(repo, 'desktop/shared/import-contract.ts')).href);
  importReceiptSchema.parse(receipt);
  const { routeRecordSchema } = await import(pathToFileURL(join(repo, 'desktop/shared/routing-contract.ts')).href);
  routeRecordSchema.parse(route);
  const stateKey = 'wb08ActualCaseDocumentsMockBoundary';
  const calls = [];
  globalThis[stateKey] = { sourcePath, fixture, workspaceId, materialId, calls,
    records: [{ materialId, path: sourcePath, sha256: hash(fixture), bytes: fixture.length }] };
  const stateAccess = `globalThis[${JSON.stringify(stateKey)}]`;
  const brokerSource = `
    import { readFile } from 'node:fs/promises';
    const state = () => ${stateAccess};
    export class PathError extends Error { constructor(code) { super(code); this.code = code; } }
    export class NativePathBroker {
      constructor() { state().calls.push({ method: 'broker.constructor' }); }
      async inspect(path) {
        if (path !== state().sourcePath) throw new Error('Unexpected probe inspect');
        state().calls.push({ method: 'broker.inspect', path });
        return { identity: '00000001:0000000000000001', directory: false, readonly: true, bytes: state().fixture.length };
      }
      async read(path, check) {
        if (path !== state().sourcePath || check.identity !== '00000001:0000000000000001') throw new Error('Unexpected probe read');
        state().calls.push({ method: 'broker.read', path, check });
        return readFile(path);
      }
      async close() { state().calls.push({ method: 'broker.close' }); }
    }
    export async function withNativePaths(work) { const broker = new NativePathBroker(); try { return await work(broker); } finally { await broker.close(); } }
  `;
  const importSource = `export async function importedInputs(store, id) {
    const state = ${stateAccess};
    if (id !== state.workspaceId || store.probeStorage !== true) throw new Error('Unexpected probe storage');
    state.calls.push({ method: 'importedInputs', workspaceId: id });
    return state.records;
  }`;
  const routeSource = `export class RouteRecordStore {
    constructor(store) { const state = ${stateAccess}; state.calls.push({ method: 'routeStore.constructor' }); }
    async ocrSource() { throw new Error('DOCX probe unexpectedly requested OCR'); }
  }`;
  hooks = registerHooks({ load(url, context, nextLoad) {
    if (url.endsWith('/desktop/electron/paths/native-broker.ts'))
      return { format: 'module', source: brokerSource, shortCircuit: true };
    if (url.endsWith('/desktop/electron/import/import-store.ts'))
      return { format: 'module', source: importSource, shortCircuit: true };
    if (url.endsWith('/desktop/electron/sidecar/route-record-store.ts'))
      return { format: 'module', source: routeSource, shortCircuit: true };
    return nextLoad(url, context);
  } });
  const actualModule = await import(pathToFileURL(join(repo, 'desktop/electron/case/engine-session.ts')).href);
  assert.equal(typeof actualModule.caseDocuments, 'function');
  const result = await actualModule.caseDocuments({ probeStorage: true, internalRoot: join(owned, 'internal') }, workspaceId);
  assert.equal(result.length, 1);
  assert.equal(result[0].documentId, materialId);
  assert.equal(result[0].text, fixture.toString('utf8'));
  assert.notEqual(result[0].text, markdown.toString('utf8'));
  assert.equal(calls.filter((call) => call.method === 'broker.read').length, 1);
  assert.equal(calls.at(-1).method, 'broker.close');
  const source = await readFile(join(repo, 'desktop/electron/case/engine-session.ts'));
  observation = { schemaVersion: 1, task: 'WB-08', status: 'ACTUAL_CASE_DOCUMENTS_FUNCTION_WRONG_SOURCE_CONFIRMED_WITH_MOCK_BOUNDARIES',
    runtime: process.version, scope: { actualMainFunctionCalled: true,
      actualWorkspaceStoreCalled: false, nativePathBrokerCalled: false,
      importedLookupBoundaryMocked: true, storageBoundaryMocked: true, pathBrokerBoundaryMocked: true,
      routeStoreBoundaryMocked: true, allMockDefinitionsSavedInScript: true,
      copiedBufferExpressionOnly: false, sidecarExecuted: false, modelExecuted: false,
      realWindowExecuted: false, productFilesChanged: false, targetMachineExecuted: false },
    originalTargetArtifactBinding: { sourceSha256: hash(fixture), routeJobId: originalRoute.routeJobId,
      materialId: originalRoute.materialId, workspaceId: originalRoute.workspaceId,
      markdownSha256: hash(markdown), markdownBytes: markdown.length },
    ownedFixture: { root: owned, workspaceId, materialId, routeJobId, artifactJobId,
      importedMetadataSchemaValidated: true, successfulRouteSchemaValidated: true,
      sourcePath, markdownPath: mdPath, routePath, importPath },
    source: { path: 'desktop/electron/case/engine-session.ts', sha256: hash(source),
      entryPoint: 'caseDocuments' }, calls,
    returned: { documentCount: result.length, textChars: result[0].text.length,
      textUtf8Sha256: hash(Buffer.from(result[0].text, 'utf8')),
      equalsOriginalBytesUtf8Decoded: true, equalsSuccessfulMarkdown: false,
      replacementChars: [...result[0].text].filter((char) => char === '\ufffd').length,
      nulChars: [...result[0].text].filter((char) => char === '\0').length,
      missingBodyMarkers: ['合成案件', '事实', '重点', '费用'].filter((marker) => markdown.toString('utf8').includes(marker) && !result[0].text.includes(marker)) },
    cleanup: { brokerCloseCalled: true, ownedRootRemoved: false },
    interpretation: 'The actual unchanged caseDocuments function returned original DOCX bytes decoded as UTF-8 even though a schema-valid source-bound successful route and Markdown existed. Storage/native boundaries were mocked; this is not native, target-machine, or UI acceptance.',
    gates: { functionalAcceptance: false, formalAcceptance: false, distributionAllowed: false, productionReady: false } };
  delete globalThis[stateKey];
} catch (error) {
  caught = error;
} finally {
  hooks?.deregister();
  assert.equal(dirname(resolve(owned)), archive);
  await rm(owned, { recursive: true });
  if (observation) observation.cleanup.ownedRootRemoved = !existsSync(owned);
}
if (caught) throw caught;
assert.equal(observation.cleanup.ownedRootRemoved, true);
await writeFile(join(archive, 'case-documents-call-probe.json'), JSON.stringify(observation, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(observation, null, 2));

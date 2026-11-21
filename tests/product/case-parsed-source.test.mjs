import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { registerHooks } from 'node:module';
import { mkdir, mkdtemp, writeFile, readFile, rm, lstat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const stateKey = 'caseParsedSourceBoundaryFixture';
const state = () => globalThis[stateKey];
class ProbePathError extends Error { constructor(code) { super(code); this.code = code; } }
async function info(path) {
  const absolute = resolve(path), f = state();
  assert.ok(absolute === f.root || absolute.startsWith(f.root + sep));
  for (let current = absolute;; current = dirname(current)) {
    const value = await lstat(current);
    if (value.isSymbolicLink()) throw new ProbePathError('PATH_LINK');
    if (current === f.root) break;
  }
  const value = await lstat(absolute);
  return { identity: `${digest(absolute + ':' + value.ino).slice(0, 8)}:${digest(absolute + ':' + value.ino).slice(8, 24)}`,
    directory: value.isDirectory(), readonly: true, bytes: value.size };
}
async function check(path, supplied = {}) {
  const found = await info(path);
  if (supplied.identity && supplied.identity !== found.identity) throw new ProbePathError('PATH_CHANGED');
  if (supplied.anchor) {
    const anchor = await info(supplied.anchor);
    if (supplied.anchorIdentity && supplied.anchorIdentity !== anchor.identity) throw new ProbePathError('PATH_CHANGED');
    const offset = relative(resolve(supplied.anchor), resolve(path));
    if (offset.startsWith('..') || resolve(supplied.anchor, offset) !== resolve(path)) throw new ProbePathError('PATH_DENIED');
  }
  return found;
}
class ProbeBroker {
  async inspect(path, supplied) { state().calls.push({ op: 'inspect', path, supplied }); return check(path, supplied); }
  async read(path, supplied) {
    state().calls.push({ op: 'read', path, supplied }); await check(path, supplied);
    state().onRead?.(path);
    if (state().tamperRead === path) return state().tamperBytes;
    return readFile(path);
  }
  async readChunk(path, offset, bytes, supplied) {
    state().calls.push({ op: 'readChunk', path, supplied }); const value=await check(path, supplied);
    assert.ok(Number.isInteger(supplied.maxBytes)&&supplied.maxBytes>=value.bytes&&supplied.maxBytes<=33554432,
      'native read-chunk protocol requires bounded maxBytes');
    return (await readFile(path)).subarray(offset, offset + bytes);
  }
  async hash(path, supplied) { state().calls.push({ op: 'hash', path, supplied }); await check(path, supplied); return digest(await readFile(path)); }
  async close() { state().closes++; }
}
globalThis.caseParsedSourceBoundaryBroker = ProbeBroker;
globalThis.caseParsedSourceBoundaryPathError = ProbePathError;
const hooks = registerHooks({ load(url, context, next) {
  if (url.endsWith('/desktop/electron/paths/native-broker.ts')) return { format: 'module', shortCircuit: true,
    source: 'export const NativePathBroker=globalThis.caseParsedSourceBoundaryBroker; export const PathError=globalThis.caseParsedSourceBoundaryPathError; export async function withNativePaths(work){const b=new NativePathBroker();try{return await work(b);}finally{await b.close();}}' };
  if (url.endsWith('/desktop/electron/import/import-store.ts')) return { format: 'module', shortCircuit: true,
    source: `export async function importedInputs(store, id, selected) {
      const f = globalThis[${JSON.stringify(stateKey)}];
      if (store !== f.store) throw Error('workspace binding');
      return importedInputsInTransaction(f.caseRoot, id, selected);
    }
    export async function importedInputsInTransaction(caseRoot, id, selected) {
      const f = globalThis[${JSON.stringify(stateKey)}];
      if (id !== f.workspaceId || caseRoot !== f.caseRoot) throw Error('workspace binding');
      return selected ? f.inputs.filter(input => selected.has(input.materialId)) : f.inputs;
    }` };
  return next(url, context);
} });
const { caseDocuments, EngineRefusal } = await import(pathToFileURL(join(repo, 'desktop/electron/case/engine-session.ts')).href);
const { RouteRecordStore } = await import(pathToFileURL(join(repo, 'desktop/electron/sidecar/route-record-store.ts')).href);
const { routeRecordSchema } = await import(pathToFileURL(join(repo, 'desktop/shared/routing-contract.ts')).href);

async function fixture(t, extension = '.docx', markdown = Buffer.from('合成案件\n费用 100\n')) {
  const root = await mkdtemp(join(repo, '.case-parsed-source-'));
  const workspaceId = randomUUID(), materialId = randomUUID(), caseRoot = join(root, 'internal', workspaceId);
  const input = join(caseRoot, '01_原始材料', `${materialId}${extension}`);
  const parent = join(caseRoot, '02_解析中间产物');
  await mkdir(dirname(input), { recursive: true }); await mkdir(parent, { recursive: true });
  const original = extension === '.docx' ? await readFile(join(repo, 'tests/fixtures/T03.3/docx-structure.docx'))
    : extension === '.pdf' ? await readFile(join(repo, 'tests/fixtures/T03.4/text-chinese.pdf')) : Buffer.from('原始 UTF8 文本');
  await writeFile(input, original);
  const f = { root: resolve(root), caseRoot, workspaceId, materialId, input, parent, original, markdown,
    inputs: [{ materialId, path: input, sha256: digest(original), bytes: original.length }], calls: [], closes: 0 };
  f.store = { internalRoot: join(root, 'internal'), transaction: async (id, work) => {
    assert.equal(id, workspaceId); return work({ caseRoot }); } };
  globalThis[stateKey] = f;
  f.records = new RouteRecordStore(f.store);
  t.after(async () => {
    assert.equal(dirname(resolve(root)), resolve(repo));
    await rm(root, { recursive: true }); assert.equal(existsSync(root), false);
    t.diagnostic(`ownedFixtureRemoved=true; boundary=native-broker/import-lookup doubles; root=${root}`);
  });
  f.addSuccess = async (completedAt = '2026-10-14T03:27:11.608Z', body = markdown) => {
    const jobId = randomUUID(), routeJobId = randomUUID(), job = join(parent, jobId), routeDir = join(parent, routeJobId);
    await mkdir(job); await mkdir(routeDir); const path = join(job, 'document.md'); await writeFile(path, body);
    const record = { schemaVersion: 1, policyVersion: 'pdf-route-v1', workspaceId, materialId, routeJobId,
      sourceSha256: digest(original), mode: 'force-markitdown', sample: null,
      attempts: [{ engine: 'markitdown', engineVersion: '0.1.7', durationMs: 10, status: 'succeeded', jobId }],
      status: 'succeeded', finalEngine: 'markitdown', artifact: { jobId, output: 'document.md', sha256: digest(body), bytes: body.length },
      productionReady: false, completedAt, durationMs: 20 };
    routeRecordSchema.parse(record); await writeFile(join(routeDir, 'route.json'), JSON.stringify(record) + '\n');
    return { record, path, job, routeDir };
  };
  f.addFailure = async (status = 'failed', completedAt = '2026-10-14T04:27:11.608Z') => {
    const routeJobId = randomUUID(), routeDir = join(parent, routeJobId); await mkdir(routeDir);
    const record = { schemaVersion: 1, policyVersion: 'pdf-route-v1', workspaceId, materialId, routeJobId,
      sourceSha256: digest(original), mode: 'force-markitdown', sample: null,
      attempts: [{ engine: 'markitdown', engineVersion: '0.1.7', durationMs: 10, status: 'failed', jobId: null,
        errorCode: status === 'cancelled' ? 'CANCELLED' : 'INTERNAL_ERROR' }],
      status, finalEngine: null, errorCode: status === 'cancelled' ? 'CANCELLED' : 'INTERNAL_ERROR', failureStage: 'engine',
      productionReady: false, completedAt, durationMs: 20 };
    routeRecordSchema.parse(record); await writeFile(join(routeDir, 'route.json'), JSON.stringify(record) + '\n');
  };
  return f;
}
const refusal = (error) => error instanceof EngineRefusal && error.code === 'SENSITIVE_TEXT_INVALID';

test('late failed commit cannot land between route selection and Markdown body read', async (t) => {
  const f=await fixture(t),artifact=await f.addSuccess();let calls=0,depth=0,failedCommitted=false;
  const bodyReads=[];
  f.onRead=path=>{if(path===artifact.path)bodyReads.push({depth,failedCommitted});};
  f.store.transaction=async(id,work)=>{
    assert.equal(id,f.workspaceId);calls++;depth++;
    try{return await work({caseRoot:f.caseRoot});}
    finally{depth--;if(calls===1&&!failedCommitted){await f.addFailure();failedCommitted=true;}}
  };
  const result=await caseDocuments(f.store,f.workspaceId);
  assert.equal(result[0].text,f.markdown.toString('utf8'));
  assert.deepEqual(bodyReads,[{depth:1,failedCommitted:false}]);
  assert.equal(calls,1);
});
test('legacy TXT read stays in the route snapshot before a late failed commit', async (t) => {
  const f=await fixture(t,'.txt');let calls=0,depth=0,failedCommitted=false;const bodyReads=[];
  f.onRead=path=>{if(path===f.input)bodyReads.push({depth,failedCommitted});};
  f.store.transaction=async(id,work)=>{
    assert.equal(id,f.workspaceId);calls++;depth++;
    try{return await work({caseRoot:f.caseRoot});}
    finally{depth--;if(calls===1&&!failedCommitted){await f.addFailure();failedCommitted=true;}}
  };
  const result=await caseDocuments(f.store,f.workspaceId);
  assert.equal(result[0].text,f.original.toString('utf8'));
  assert.deepEqual(bodyReads,[{depth:1,failedCommitted:false}]);
  assert.equal(calls,1);
});

test('caseDocuments uses successful DOCX Markdown without reading its binary original', async (t) => {
  const f = await fixture(t); await f.addSuccess();
  const result = await caseDocuments(f.store, f.workspaceId);
  assert.deepEqual(result, [{ documentId: f.materialId, text: f.markdown.toString('utf8') }]);
  assert.equal(f.calls.filter((call) => call.op === 'read' && call.path === f.input).length, 0);
});
test('caseDocuments rejects non-TXT with no parsed route instead of scanning binary bytes', async (t) => {
  for (const extension of ['.docx', '.pdf', '.html']) {
    const f = await fixture(t, extension); await assert.rejects(caseDocuments(f.store, f.workspaceId), refusal);
    assert.equal(f.calls.filter((call) => call.op === 'read' && call.path === f.input).length, 0);
  }
});
test('latest failed or cancelled route blocks earlier success for DOCX and TXT', async (t) => {
  for (const extension of ['.docx', '.pdf', '.txt']) for (const status of ['failed', 'cancelled']) {
    const f = await fixture(t, extension); await f.addSuccess(); await f.addFailure(status);
    await assert.rejects(caseDocuments(f.store, f.workspaceId), refusal);
    assert.equal(f.calls.filter((call) => call.op === 'read' && call.path === f.input).length, 0);
  }
});
test('unrouted UTF8 TXT compatibility is strict and successful TXT route takes precedence', async (t) => {
  const f = await fixture(t, '.txt');
  assert.deepEqual(await caseDocuments(f.store, f.workspaceId), [{ documentId: f.materialId, text: f.original.toString('utf8') }]);
  const invalid = Buffer.from([0xff, 0xfe, 0x00]); await writeFile(f.input, invalid);
  f.inputs[0] = { ...f.inputs[0], sha256: digest(invalid), bytes: invalid.length };
  await assert.rejects(caseDocuments(f.store, f.workspaceId), refusal);
  await writeFile(f.input, f.original); f.inputs[0] = { ...f.inputs[0], sha256: digest(f.original), bytes: f.original.length };
  await f.addSuccess(); f.calls = [];
  assert.deepEqual(await caseDocuments(f.store, f.workspaceId), [{ documentId: f.materialId, text: f.markdown.toString('utf8') }]);
  assert.equal(f.calls.filter((call) => call.op === 'read' && call.path === f.input).length, 0);
});
test('parsedTextSource validates digest bytes directory members and UTF8 before exposing Markdown', async (t) => {
  for (const mutation of ['digest', 'bytes', 'extra-member', 'invalid-utf8', 'read-race']) {
    const f = await fixture(t); const body = mutation === 'invalid-utf8' ? Buffer.from([0xff]) : f.markdown;
    const artifact = await f.addSuccess(undefined, body);
    if (mutation === 'digest') await writeFile(artifact.path, Buffer.alloc(body.length, 65));
    if (mutation === 'bytes') await writeFile(artifact.path, Buffer.from('short'));
    if (mutation === 'extra-member') await writeFile(join(artifact.job, 'unexpected.txt'), 'unexpected');
    if (mutation === 'read-race') { f.tamperRead = artifact.path; f.tamperBytes = Buffer.alloc(body.length, 66); }
    await assert.rejects(f.records.parsedTextSource(f.workspaceId, f.materialId), (error) => error.code === 'INVALID_RESPONSE');
  }
});
test('parsedTextSource returns source-bound Markdown and supports bounded larger artifacts', async (t) => {
  const body = Buffer.from('a'.repeat(1048575) + '合成正文'); const f = await fixture(t, '.docx', body);
  const artifact = await f.addSuccess(); const result = await f.records.parsedTextSource(f.workspaceId, f.materialId);
  assert.equal(result.material.documentId, f.materialId); assert.equal(result.material.text, body.toString('utf8'));
  assert.equal(result.sourceSha256, digest(f.original)); assert.equal(result.routeJobId, artifact.record.routeJobId);
  assert.equal(result.jobId, artifact.record.artifact.jobId);
  assert.ok(f.calls.some((call) => call.op === 'readChunk' && call.path === artifact.path));
});

test('region input classification follows the verified parser receipt for DOCX TXT and text PDF', async (t) => {
  for (const extension of ['.docx', '.txt', '.pdf']) {
    const f = await fixture(t, extension); const artifact = await f.addSuccess();
    const result = await f.records.parsedTextSource(f.workspaceId, f.materialId);
    assert.equal(result.sourceKind, 'verified-text');
    assert.equal(result.routeJobId, artifact.record.routeJobId);
    assert.equal(result.jobId, artifact.record.artifact.jobId);
    assert.equal(result.material.text, f.markdown.toString('utf8'));
    assert.equal('imageFiles' in result, false);
  }
});

test('unrouted strict UTF8 TXT carries explicit text provenance without inventing a parser job', async (t) => {
  const f = await fixture(t, '.txt');
  const result = await f.records.parsedTextSource(f.workspaceId, f.materialId);
  assert.equal(result.sourceKind, 'verified-text');
  assert.equal(result.routeJobId, null); assert.equal(result.jobId, null);
  assert.equal(result.sourceSha256, digest(f.original));
});
test('parsedTextSource refuses changed source/material provenance and a cross-case route', async (t) => {
  for (const field of ['sourceSha256', 'materialId', 'workspaceId']) {
    const f = await fixture(t); const artifact = await f.addSuccess();
    const invalid = { ...artifact.record, [field]: field === 'sourceSha256' ? 'a'.repeat(64) : randomUUID() };
    await writeFile(join(artifact.routeDir, 'route.json'), JSON.stringify(invalid) + '\n');
    await assert.rejects(f.records.parsedTextSource(f.workspaceId, f.materialId), { code: 'INVALID_RESPONSE' });
  }
});
test('parsedTextSource delegates OCR and refuses null stale or differently-bound OCR replies', async (t) => {
  const f = await fixture(t, '.pdf'), routeJobId = randomUUID(), jobId = randomUUID();
  f.records.routesInContext = async () => [{ materialId: f.materialId, routeJobId, status: 'succeeded', finalEngine: 'mineru' }];
  const ocr = { sourceSha256: digest(f.original), jobId, routeJobId,
    material: { documentId: f.materialId, text: '已验证OCR正文', pages: [] }, imageFiles: [] };
  let called = 0;
  f.records.readOcrSourceAt = async () => { called++; return ocr; };
  assert.deepEqual(await f.records.parsedTextSource(f.workspaceId, f.materialId), { ...ocr, sourceKind: 'ocr' });
  assert.equal(called, 1); assert.equal(f.calls.filter((call) => call.op === 'read' && call.path === f.input).length, 0);
  for (const reply of [null, { ...ocr, routeJobId: randomUUID() }, { ...ocr, sourceSha256: 'a'.repeat(64) },
    { ...ocr, material: { ...ocr.material, documentId: randomUUID() } }]) {
    f.records.readOcrSourceAt = async () => reply;
    await assert.rejects(f.records.parsedTextSource(f.workspaceId, f.materialId), { code: 'INVALID_RESPONSE' });
  }
});
test('public OCR and parsed OCR readers select and read within one non-reentrant transaction', async (t) => {
  const f=await fixture(t,'.pdf'),routeJobId=randomUUID(),jobId=randomUUID();let depth=0,transactions=0;
  const ocr={sourceSha256:digest(f.original),jobId,routeJobId,
    material:{documentId:f.materialId,text:'已核OCR正文',pages:[]},imageFiles:[]};
  f.store.transaction=async(id,work)=>{assert.equal(id,f.workspaceId);assert.equal(depth,0,'no nested workspace transaction');
    transactions++;depth++;try{return await work({caseRoot:f.caseRoot});}finally{depth--;}};
  f.records.routesInContext=async()=>{assert.equal(depth,1);return [{materialId:f.materialId,routeJobId,status:'succeeded',finalEngine:'mineru'}];};
  f.records.readOcrSourceAt=async()=>{assert.equal(depth,1);return ocr;};
  assert.equal(await f.records.ocrSource(f.workspaceId,f.materialId),ocr);assert.equal(transactions,1);
  transactions=0;assert.deepEqual(await f.records.parsedTextSource(f.workspaceId,f.materialId),{...ocr,sourceKind:'ocr'});assert.equal(transactions,1);
});

test.after(() => { hooks.deregister(); delete globalThis[stateKey];
  delete globalThis.caseParsedSourceBoundaryBroker; delete globalThis.caseParsedSourceBoundaryPathError; });

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';

// Execute the unchanged Main function bodies, substituting only storage/engine
// boundaries. The native mixed-case test covers complete dispatch and sidecar.
const source = readFileSync('desktop/electron/case/case-controller.ts', 'utf8');
const handler = source.indexOf('  async function handleRegionPlan(');
const helper = source.indexOf('  async function regionSourceInput(');
const start = helper >= 0 ? helper : handler;
const end = source.indexOf('\n  async function regionFinalInputInLock', handler);
assert.ok(start >= 0 && end > start);
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const names = ['input', 'caseRootOf', 'withCaseLock', 'readCommitted', 'sensitiveResolutionReceiptSchema',
  'routes', 'SidecarError', 'CaseRefusal', 'sha256', 'canonical', 'runCaseJob', 'engineDeps', 'deps',
  'sensitiveRegionPlanSchema'];
const invoke = new AsyncFunction(...names, stripTypeScriptTypes(source.slice(start, end))
  + '\nreturn await handleRegionPlan(input);');
const sha256 = value => createHash('sha256').update(value).digest('hex');
class Refusal extends Error { constructor(code) { super(code); this.code = code; } }
class SourceError extends Error {}
const doc = (documentId, sourceKind) => ({ sourceKind, sourceSha256: sha256(documentId),
  jobId: 'd89c11eb-1300-4e66-b379-c9ed42907f0e', routeJobId: '727c969d-7b50-407c-967c-37b92b523467',
  material: { documentId, text: `text ${documentId}`, ...(sourceKind === 'ocr' ? { pages: [{ page: 1 }] } : {}) },
  ...(sourceKind === 'ocr' ? { imageFiles: [{ page: 1 }] } : {}) });
const all = [doc('scan', 'ocr'), doc('docx', 'verified-text'), doc('txt', 'verified-text'), doc('pdf', 'verified-text')];
async function run({ imported = all.map(d => ({ materialId: d.material.documentId })), mutate = d => d } = {}) {
  let staged;
  const routes = {
    inputs: async () => imported,
    parsedTextSource: async (_, id) => mutate(structuredClone(all.find(d => d.material.documentId === id))),
    ocrSource: async (_, id) => id === 'scan' ? all[0] : null,
  };
  const receipt = { documents: all.map(d => ({ documentId: d.material.documentId,
    textLength: d.material.text.length, textSha256: sha256(d.material.text) })) };
  const result = await invoke({ workspaceId: 'case' }, async () => 'root', async (_, work) => work({}),
    async () => ({ kind: 'ok', container: { payload: receipt } }), { parse: v => v }, routes,
    SourceError, Refusal, sha256, JSON.stringify, async (_, request) => { staged = request.regionStage; return { receipt: { ok: true } }; },
    () => ({}), {}, { parse: v => v });
  return { result, staged };
}
test('mixed Main region input retains four sources while projecting only the OCR page', async () => {
  const { staged } = await run();
  assert.deepEqual(staged.payload.caseDocuments.map(d => d.documentId), ['scan', 'docx', 'txt', 'pdf']);
  assert.deepEqual(staged.payload.caseDocuments.map(d => d.sourceKind), ['ocr', 'verified-text', 'verified-text', 'verified-text']);
  assert.deepEqual(staged.payload.materials.map(d => d.documentId), ['scan']);
  assert.deepEqual(staged.sources.map(d => d.documentId), ['scan']);
});
test('Main refuses an extra or missing current import instead of planning an incomplete old receipt', async () => {
  for (const imported of [all.slice(1).map(d => ({ materialId: d.material.documentId })),
    [...all.map(d => ({ materialId: d.material.documentId })), { materialId: 'fifth' }]])
    await assert.rejects(run({ imported }), { code: 'SENSITIVE_REGION_SOURCE_UNAVAILABLE' });
});
test('Main refuses failed missing changed or unknown text sources without treating them as non-OCR exclusions', async () => {
  for (const mutate of [d => d.material.documentId === 'docx' ? null : d,
    d => { if (d.material.documentId === 'docx') throw new SourceError(); return d; },
    d => d.material.documentId === 'docx' ? { ...d, material: { ...d.material, text: 'changed' } } : d,
    d => d.material.documentId === 'docx' ? { ...d, sourceKind: 'unknown' } : d])
    await assert.rejects(run({ mutate }), { code: 'SENSITIVE_REGION_SOURCE_UNAVAILABLE' });
});

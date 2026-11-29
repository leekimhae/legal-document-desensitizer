import test from 'node:test';
import assert from 'node:assert/strict';
import { sidecarRequestSchema, sidecarMessageSchema } from '../../desktop/shared/sidecar-contract.ts';

const id = '11111111-1111-4111-8111-111111111111';
const doc = '22222222-2222-4222-8222-222222222222';
const release = '33333333-3333-4333-8333-333333333333';
const digest = 'a'.repeat(64);
const relativePath = `documents/${doc}.md`;
const params = {
  filePath: `C:\\case\\02_Agent脱敏材料\\versions\\${release}\\documents\\${doc}.md`,
  fileIdentity: '00000001:0000000000000001', relativePath,
  sourceSha256: digest, sourceBytes: 30, releaseId: release,
};
const request = { protocolVersion:1, type:'request', requestId:id, jobId:id, caseId:id,
  method:'agent.read-material', params, timeoutMs:30000 };

test('agent worker request only admits one Main-bound version document', () => {
  assert.deepEqual(sidecarRequestSchema.parse(request),request);
  for (const [name, valid] of [['2026-11-29_23-06', true], ['2000-02-29_00-00', true],
    ['2026-11-29', true], ['02_aGeNT脱敏材料', true], ['2026-1-29', false],
    ['1900-02-29_00-00', false], ['2026-11-29_24-00', false], ['2026-11-29_23-60', false],
    ['2026-11-29.txt', false], ['private', false]]) {
    const filePath = params.filePath.replace('02_Agent脱敏材料', name);
    assert.equal(sidecarRequestSchema.safeParse({ ...request, params: { ...params, filePath } }).success, valid, name);
  }
  for (const patch of [{ relativePath:'current.json' },
    { relativePath:'../current.json' }, { relativePath:`documents/${doc}.png` },
    { fileIdentity:'bad' }, { sourceSha256:'bad' }, { sourceBytes:-1 },
    { releaseId:'bad' }, { extra:'private' }])
    assert.equal(sidecarRequestSchema.safeParse({ ...request, params:{...params,...patch} }).success,
      false, JSON.stringify(patch));
});

test('agent worker result carries the canonical material and its display provenance', () => {
  const result = { engine:'agent', state:'complete', operation:'read-material',
    material:{ documentId:doc, path:relativePath, digest, byteSize:30,
      heading:'安全标题', paragraphs:['安全正文'] }, headingOrigin:'markdown', productionReady:false };
  const frame = { protocolVersion:1, type:'result', requestId:id, jobId:id, caseId:id,
    sequence:1, result };
  assert.deepEqual(sidecarMessageSchema.parse(frame),frame);
  for (const patch of [{ rawMarkdown:'secret' }, { filePath:params.filePath },
    { operation:'read-published' }, { productionReady:true },
    { material:{...result.material,path:'current.json'} }])
    assert.equal(sidecarMessageSchema.safeParse({ ...frame, result:{...result,...patch} }).success,
      false, JSON.stringify(patch));
});

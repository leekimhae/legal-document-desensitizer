import assert from 'node:assert/strict';
import test from 'node:test';
import * as displayContracts from '../../desktop/shared/release-actions-contract.ts';
import { agentAccessMaterialSchema } from '../../desktop/shared/agent-access-contract.ts';
import { agentMaterialEngineResultSchema } from '../../desktop/shared/sidecar-contract.ts';

const material = { documentId:'11111111-1111-4111-8111-111111111111',
  path:'documents/11111111-1111-4111-8111-111111111111.md', digest:'a'.repeat(64),
  byteSize:20, heading:'同文', paragraphs:['同文'] };

test('display metadata distinguishes a real matching heading from a first-paragraph alias', () => {
  const schema = displayContracts.accessMaterialDisplaySchema;
  assert.ok(schema, 'controlled read needs a strict display envelope');
  for (const headingOrigin of ['markdown', 'first-paragraph']) {
    const view = { material, headingOrigin };
    assert.deepEqual(schema.parse(view), view);
    assert.deepEqual(displayContracts.accessReadResultSchema.parse(view), view);
  }
  const empty = { material:{ ...material, heading:null, paragraphs:[] }, headingOrigin:'none' };
  assert.deepEqual(schema.parse(empty), empty);
  assert.equal(schema.safeParse({ material:{ ...material, heading:'', paragraphs:[] },
    headingOrigin:'markdown' }).success, true, 'a literal # line remains a real heading');
  assert.equal(agentAccessMaterialSchema.safeParse({ ...material,
    headingOrigin:'markdown' }).success, false, 'canonical material vocabulary stays closed');
  assert.deepEqual(displayContracts.accessReadResultSchema.parse(material), material,
    'legacy read consumers retain the canonical material arm');
});

test('display envelopes refuse inconsistent origins, extra data and wrong material identities', () => {
  const schema = displayContracts.accessMaterialDisplaySchema;
  assert.ok(schema);
  for (const value of [
    { material, headingOrigin:'none' },
    { material, headingOrigin:'guessed' },
    { material },
    { material, headingOrigin:'first-paragraph', rawMarkdown:'private' },
    { material:{...material, heading:'different'}, headingOrigin:'first-paragraph' },
    { material:{...material, paragraphs:[]}, headingOrigin:'first-paragraph' },
    { material:{...material, heading:null, paragraphs:[]}, headingOrigin:'markdown' },
    { material:{...material, heading:'', paragraphs:['']}, headingOrigin:'first-paragraph' },
    { material:{...material, path:'current.json'}, headingOrigin:'markdown' },
  ]) assert.equal(schema.safeParse(value).success, false, JSON.stringify(value));
});

test('sidecar requires consistent provenance without accepting raw text or private paths', () => {
  const result = { engine:'agent', state:'complete', operation:'read-material', material,
    headingOrigin:'first-paragraph', productionReady:false };
  assert.deepEqual(agentMaterialEngineResultSchema.parse(result), result);
  for (const patch of [{ headingOrigin:'none' }, { headingOrigin:'invalid' },
    { rawMarkdown:'private' }, { filePath:'C:\\private' },
    { material:{...material, digest:'bad'} }, { productionReady:true }]) {
    assert.equal(agentMaterialEngineResultSchema.safeParse({...result,...patch}).success,
      false, JSON.stringify(patch));
  }
  const { headingOrigin: _origin, ...withoutOrigin } = result;
  assert.equal(agentMaterialEngineResultSchema.safeParse(withoutOrigin).success, false);
});

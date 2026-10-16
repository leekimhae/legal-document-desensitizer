import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { agentAccessMaterialSchema } from '../../desktop/shared/agent-access-contract.ts';
import { accessMaterialDisplaySchema } from '../../desktop/shared/release-actions-contract.ts';

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const material = { documentId:'11111111-1111-4111-8111-111111111111',
  path:'documents/11111111-1111-4111-8111-111111111111.md', digest:'a'.repeat(64),
  byteSize:20, heading:'同文', paragraphs:['同文'] };
const display = { material, headingOrigin:'first-paragraph' };

test('native IPC acceptance consumes the strict display envelope instead of the old row', async () => {
  const source = await readFile('desktop/electron/release-ipc-acceptance.ts', 'utf8');
  const start = source.indexOf('const material = ', source.indexOf('const materialAnswer ='));
  const block = source.slice(start, source.indexOf('assert.equal(material.path', start));
  const consume = new AsyncFunction('materialAnswer', 'agentAccessMaterialSchema',
    'accessMaterialDisplaySchema', `${block}\nreturn material;`);
  assert.deepEqual(await consume({ result:display }, agentAccessMaterialSchema, accessMaterialDisplaySchema), material);
  await assert.rejects(consume({ result:material }, agentAccessMaterialSchema, accessMaterialDisplaySchema));
});

for (const kind of ['ipc', 'ui']) test(`packaged ${kind} writer reads bound identities from the strict display envelope`, async () => {
  const source = await readFile(`tools/portable/journey/release-${kind}-main.mjs`, 'utf8');
  const begin = kind === 'ipc' ? " = await ask('caseRelease', 'access.read', { grantId: grant.grantId, path });"
    : " = (await response('read-access', 'access.read')).result;";
  const assignment = source.indexOf(begin);
  assert.ok(assignment > 0);
  const start = source.lastIndexOf('const ', assignment);
  const end = kind === 'ipc' ? source.indexOf('transcript.checks.isolatedMaterialRead = true;', assignment)
    : source.indexOf('\n    await until(', assignment);
  const consume = new AsyncFunction('ask', 'response', 'file', 'assert', 'path', 'transcript', 'grant',
    `${source.slice(start, end)}\nreturn material;`);
  const invoke = (result) => consume(async () => result, async () => ({ result }),
    { digest:material.digest, byteSize:material.byteSize }, assert, 'bound-path', {}, { grantId:'bound-grant' });
  assert.deepEqual(await invoke(display), material);
  for (const result of [material, { ...display, headingOrigin:'none' },
    { ...display, extra:'untrusted' }]) await assert.rejects(invoke(result));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const api = () => import('../../desktop/shared/activation-contract.ts');
const id = '11111111-1111-4111-8111-111111111111';
const hex = 'a'.repeat(64);
const record = () => ({ schemaVersion: 2, protocol: 'wb05-activation-v2', workspaceId: id, epochId: id,
  resourceKey: 'mapping', sequence: 1, predecessorDigest: hex, operationId: id,
  tokenDigest: hex, requestDigest: hex,
  object: { kind: 'container', generationId: id, bytes: 100, sha256: hex, containerAction: 'vault.seal' } });

test('WB05 v2 activation contract module exists', async () => {
  const a = await api(); assert.equal(typeof a.recordBytes, 'function');
});

test('WB05 v2 canonical byte spelling matches Python for Chinese, U+2028 and escapes', async () => {
  const a = await api();
  const value = { text: '中\u2028"\\\n', a: [0, true, null] };
  const bytes = Buffer.from(a.canonicalBytes(value));
  const result = spawnSync(join(process.cwd(), '.runtime/python/python.exe'), ['-X', 'utf8', '-B', '-c',
    'import json,sys;sys.stdout.buffer.write(json.dumps(json.load(sys.stdin),ensure_ascii=False,sort_keys=True,separators=(",",":")).encode("utf-8"))'],
  { input: JSON.stringify(value), windowsHide: true });
  assert.equal(result.status, 0, result.stderr.toString()); assert.deepEqual(bytes, result.stdout);
  assert.throws(() => a.canonicalBytes({ bad: Number.NaN }));
  assert.throws(() => a.canonicalBytes({ bad: 0.5 }));
  assert.throws(() => a.canonicalBytes({ bad: '\ud800' }));
});

test('WB05 v2 exact format and activation round-trip, aliases share one resource', async () => {
  const a = await api();
  const f = { schemaVersion: 2, protocol: 'wb05-activation-v2', workspaceId: id, epochId: id,
    rootRole: 'case', resourceKeys: ['policy', 'scan', 'resolve', 'mapping', 'region', 'preview-confirmation'] };
  assert.deepEqual(a.parseFormat(a.formatBytes(f)), f);
  assert.deepEqual(a.parseActivation(a.recordBytes(record())), record());
  assert.equal(a.actionResource('resolve.run'), 'resolve');
  assert.equal(a.actionResource('resolve.decide'), 'resolve');
  assert.equal(a.actionResource('vault.seal'), 'mapping');
  assert.throws(() => a.actionResource('../mapping'));
  assert.throws(() => a.formatBytes({ ...f, resourceKeys: ['mapping'] }));
  assert.throws(() => a.formatBytes({ ...f, extra: true }));
});

test('WB05 v2 rejects duplicate keys, noncanonical bytes and incorrect object/resource bindings', async () => {
  const a = await api(); const good = Buffer.from(a.recordBytes(record()));
  for (const bytes of [Buffer.concat([good, Buffer.from('\n')]), Buffer.from('\ufeff' + good),
    Buffer.from(good.toString().replace('"sequence":1', '"sequence":1,"sequence":1')),
    Buffer.from(JSON.stringify(record(), null, 2)), Buffer.alloc(4097, 32), Buffer.from([0xff])])
    assert.throws(() => a.parseActivation(bytes));
  for (const wrong of [{ sequence: 0 }, { sequence: 4097 }, { extra: true }, { predecessorDigest: hex.toUpperCase() },
    { resourceKey: 'policy' }, { object: { ...record().object, bytes: 1_048_577 } }])
    assert.throws(() => a.recordBytes({ ...record(), ...wrong }));
  const last = { ...record(), sequence: 4096 };
  assert.equal(a.parseActivation(a.recordBytes(last)).sequence, 4096);
});

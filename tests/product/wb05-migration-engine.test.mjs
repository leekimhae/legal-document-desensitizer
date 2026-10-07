import test from 'node:test';
import assert from 'node:assert/strict';

test('WB05 migration binary secret bundle is bounded, distinct from JSON, and copies owned buffers', async () => {
  const { migrationSecretBundle } = await import('../../desktop/electron/workspace/migration-engine.ts');
  const old = Buffer.from('synthetic-old'), next = Buffer.from('synthetic-new');
  const bundle = migrationSecretBundle(old, next);
  assert.equal(bundle.subarray(0, 4).toString(), 'MIG1');
  assert.equal(bundle.readUInt32BE(4), old.length);
  assert.deepEqual(bundle.subarray(8, 8 + old.length), old);
  assert.deepEqual(bundle.subarray(8 + old.length), next);
  bundle.fill(0); assert.equal(old.toString(), 'synthetic-old');
  assert.throws(() => migrationSecretBundle(Buffer.alloc(2048), Buffer.alloc(2048)), { code: 'RESOURCE_LIMIT' });
  assert.throws(() => migrationSecretBundle(Buffer.alloc(0), next), { code: 'SENSITIVE_MIGRATION_INVALID' });
});

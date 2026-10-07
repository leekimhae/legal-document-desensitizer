import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { MEMBERSHIP } from '../../tools/regression/categories.mjs';

test('WB05 final regression includes every current WB05 suite and authenticated migration worker', async () => {
  const claimed = new Set(Object.values(MEMBERSHIP).flat());
  const files = (await readdir('tests/product')).filter(name => /^wb05-.*\.test\.mjs$/u.test(name));
  assert.ok(files.length > 30);
  for (const name of files) assert.ok(claimed.has(`tests/product/${name}`), `missing current suite: ${name}`);
  for(const name of ['test_migration_v2.py','test_publication_v2.py','test_publish_prepare_v2.py','test_signature_v2.py'])
    assert.ok(claimed.has(`python-core/tests/${name}`));
});

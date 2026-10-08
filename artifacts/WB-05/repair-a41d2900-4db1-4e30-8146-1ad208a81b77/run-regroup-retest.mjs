import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runWithIsolatedTemp } from '../../../tools/regression/run-isolated-wb05-final.mjs';
import { testEnvironment } from '../../../tools/regression/test-process.mjs';
const evidence = dirname(fileURLToPath(import.meta.url));
const admitted = JSON.parse(await readFile(join(evidence, 'formal-after-stop.json')));
async function sources() {
  const result = {};
  for (const path of Object.keys(admitted.sourcesAfter).sort()) {
    const hash = createHash('sha256');
    for await (const bytes of createReadStream(path)) hash.update(bytes);
    result[path] = hash.digest('hex');
  }
  return result;
}
const before = await sources();
await writeFile(join(evidence, 'regroup-sources-before.json'), JSON.stringify(before, null, 2));
const receipt = await runWithIsolatedTemp({ command: process.execPath,
  args: ['--test', '--test-reporter=tap', 'tests/product/decision-regroup.test.mjs'],
  cwd: process.cwd(), env: testEnvironment(), receiptPath: join(evidence, 'regroup-isolated.json') });
const after = await sources();
await writeFile(join(evidence, 'regroup-sources-after.json'), JSON.stringify(after, null, 2));
assert.deepEqual(after, before, 'targeted source binding drifted');
assert.equal(receipt.exitCode, 0);
assert.equal(receipt.removed, true);
assert.equal(receipt.managedCacheRemoved, true);
console.log(JSON.stringify({ scope: 'targeted-regroup-retest-only', sourceCount: Object.keys(before).length,
  sourcesUnchanged: true, receipt }));

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runWithIsolatedTemp } from '../../../tools/regression/run-isolated-wb05-final.mjs';
import { testEnvironment } from '../../../tools/regression/test-process.mjs';
const evidence = 'artifacts/WB-05/repair-b63b142a-24cf-4f8b-b7ba-abe279d2f115';
const files = ['tests/product/case-engine-integration.test.mjs', 'tests/product/region-case-chain.test.mjs'];
const sources = [...files, 'tests/product/fixtures/case-engine-recovery.mjs', 'tests/product/fixtures/case-engine-chain.mjs',
  'tools/regression/owned-test-temp.mjs', 'tools/regression/run-isolated-wb05-final.mjs'];
const snapshot = async () => Object.fromEntries(await Promise.all(sources.map(async path =>
  [path, createHash('sha256').update(await readFile(path)).digest('hex')])));
const before = await snapshot();
await writeFile(join(evidence, 'long-chain-sources-before.json'), JSON.stringify(before, null, 2) + '\n');
for (const file of files) {
  console.log(JSON.stringify({ phase: 'target-start', file, at: new Date().toISOString() }));
  const result = await runWithIsolatedTemp({ command: process.execPath,
    args: ['--test', '--test-reporter=tap', file], cwd: process.cwd(), env: testEnvironment(),
    receiptPath: join(evidence, file.split('/').at(-1) + '.isolated.json') });
  if (!result.removed) console.log(JSON.stringify({ preservedEntries: await readdir(result.tempRoot) }));
  console.log(JSON.stringify({ phase: 'target-complete', file, ...result }));
  assert.deepEqual(await snapshot(), before, 'targeted test sources must stay unchanged during measurement');
  assert.equal(result.exitCode, 0, 'both the test and its exact owned temp cleanup must pass');
}
await writeFile(join(evidence, 'long-chain-sources-after.json'), JSON.stringify(await snapshot(), null, 2) + '\n');

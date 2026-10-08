import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
const dir = 'artifacts/WB-05/repair-b63b142a-24cf-4f8b-b7ba-abe279d2f115/';
const log = await readFile(dir + 'long-chain-retest.log');
const cut = log.indexOf(Buffer.from('{"phase":"target-start","file":"tests/product/region-case-chain.test.mjs"'));
assert.ok(cut > 0);
const fragment = log.subarray(0, cut), text = fragment.toString('utf8');
assert.match(text, /# tests 11\r?\n# suites 0\r?\n# pass 11\r?\n# fail 0/);
const isolated = JSON.parse(await readFile(dir + 'case-engine-integration.test.mjs.isolated.json', 'utf8'));
assert.equal(isolated.exitCode, 0); assert.equal(isolated.removed, true);
const before = JSON.parse(await readFile(dir + 'long-chain-sources-before.json', 'utf8'));
const after = Object.fromEntries(await Promise.all(Object.keys(before).map(async path =>
  [path, createHash('sha256').update(await readFile(path)).digest('hex')])));
assert.deepEqual(after, before);
await writeFile(dir + 'case-engine-after.log', fragment);
await writeFile(dir + 'case-engine-after.json', JSON.stringify({ scope: 'targeted-native-case-engine-and-owned-temp-cleanup',
  formalAcceptance: false, productionReady: false, isolated, sourcesBefore: before, sourcesAfter: after,
  logSha256: createHash('sha256').update(fragment).digest('hex'), tests: 11, pass: 11, fail: 0,
  snapshotAt: new Date().toISOString() }, null, 2) + '\n');

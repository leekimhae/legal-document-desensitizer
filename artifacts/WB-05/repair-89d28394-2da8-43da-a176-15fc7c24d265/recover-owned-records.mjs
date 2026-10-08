import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { recoverCaseEngineTestJobs } from '../../../tests/product/fixtures/case-engine-recovery.mjs';
const evidence = dirname(fileURLToPath(import.meta.url));
const formal = JSON.parse(await readFile('artifacts/WB-05/final-acceptance.json'));
assert.equal(formal.runId, '89d28394-2da8-43da-a176-15fc7c24d265');
assert.equal(formal.closed, false);
assert.deepEqual(formal.sourcesBefore, formal.sourcesAfter);
assert.deepEqual(formal.cleanup.nativeAfter, []);
for (const [from, to] of [['artifacts/WB-05/final-acceptance.json', 'formal-after-stop.json'],
  ['artifacts/T09.1/full-regression-acceptance.json', 'regression-after-stop.json'],
  ['artifacts/WB-05/isolated-final-launch.json', 'isolated-after-stop.json'],
  ['artifacts/WB-05/final-full-regression-' + formal.runId + '.log', 'regression-after-stop.log']]) {
  await copyFile(from, join(evidence, to));
}
const tempRoot = 'C:/Users/29628/AppData/Local/Temp/wb05-final-temp-JZDPBM';
const scopes = formal.cleanup.newOwnedRoots.map(name => {
  assert.match(name, /^wb02-controller-[A-Za-z0-9]+$/u);
  return join(tempRoot, name, 'recovery');
});
scopes.push(join(process.cwd(), '.runtime/case-engine-recovery/0dccb5ed-3810-481d-8ce6-eda44b8010a3'));
const pins = ['out/native/SidecarHost.exe', 'out/native/PathBroker.exe', 'tests/product/fixtures/case-engine-recovery.mjs'];
const hashes = async () => Object.fromEntries(await Promise.all(pins.map(async path =>
  [path, createHash('sha256').update(await readFile(path)).digest('hex')])));
const before = await hashes(), results = [];
for (const scope of scopes) {
  if (!existsSync(scope)) continue;
  assert.equal((await lstat(scope)).isSymbolicLink(), false);
  const names = (await readdir(scope)).filter(name => name.endsWith('.sidecar.json'));
  const backup = join(evidence, 'recovery-records', basename(dirname(scope)) === 'case-engine-recovery' ? basename(scope) : basename(dirname(scope)));
  await mkdir(backup, { recursive: true });
  const records = {};
  for (const name of names) {
    const bytes = await readFile(join(scope, name));
    await writeFile(join(backup, name), bytes);
    records[name] = createHash('sha256').update(bytes).digest('hex');
  }
  const recovered = recoverCaseEngineTestJobs(process.cwd(), scope);
  assert.equal(recovered, names.length);
  assert.equal((await readdir(scope)).filter(name => name.endsWith('.sidecar.json')).length, 0);
  results.push({ scope, recovered, records });
  await writeFile(join(evidence, 'recovery-summary.json'), JSON.stringify({ scope: 'owned-record-recovery-only', results, before }, null, 2));
}
const after = await hashes(); assert.deepEqual(after, before);
await writeFile(join(evidence, 'recovery-summary.json'), JSON.stringify({ scope: 'owned-record-recovery-only',
  results, before, after, sourcesUnchanged: true, unrelatedDirectoriesRemoved: false }, null, 2));
console.log(JSON.stringify({ recovered: results.reduce((sum, row) => sum + row.recovered, 0), sourcesUnchanged: true }));

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const source = resolve('tools/wb08/set-target-app-network.ps1');
const folder = resolve('artifacts/WB-08/app-network-setup-20261112/returned-failure-01/scratch');
const digest = () => createHash('sha256').update(readFileSync(source)).digest('hex');
const before = digest();
assert.equal(before, '344a76b68a7cef7e6089e0c04511a42b5def14296fb7c26649a046b61dfd98f3');
const results = [];
for (const engine of ['powershell.exe', 'pwsh.exe']) {
  const output = resolve(folder, `${engine}-ets-cim-readback.json`);
  const run = spawnSync(engine, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', resolve(folder, 'ets-cim-readback-repro.ps1'), '-SourcePath', source, '-OutputPath', output], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  assert.ifError(run.error);
  results.push({ engine, exit: run.status, stdout: run.stdout, stderr: run.stderr });
  if (run.status === 0) {
    const actual = JSON.parse(readFileSync(output, 'utf8'));
    assert.equal(actual.defaultAdapterMatchCount, 1);
    assert.equal(actual.nameRetained, false);
    assert.equal(actual.groupRetained, false);
    assert.equal(actual.profileRetained, false);
    assert.equal(actual.assertScopeSucceeded, false);
    console.log(JSON.stringify({ engine, exit: run.status, matchCount: actual.defaultAdapterMatchCount, retained: [actual.nameRetained, actual.groupRetained, actual.profileRetained], error: actual.error }));
  } else { console.log(JSON.stringify(results.at(-1))); process.exitCode = 1; }
}
assert.equal(digest(), before);
writeFileSync(resolve(folder, 'repro-run-results.json'), JSON.stringify({ sourceSha256: before, sourceUnchanged: true, results }, null, 2));

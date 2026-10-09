import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../..');
const previousPath = 'artifacts/WB-06/final-a7ea56d5-6360-44b0-8bf3-08ce510d7d6d';
let source = await readFile(join(repo, previousPath, 'run-frozen.mjs'), 'utf8');
function replaceOnce(before, after) {
  assert.equal(source.split(before).length, 2, `expected one occurrence: ${before}`);
  source = source.replace(before, after);
}
replaceOnce("const runId = 'a7ea56d5-6360-44b0-8bf3-08ce510d7d6d';", "const runId = 'a97a0b7d-d9ad-4e53-96d9-11ca5ca6c022';");
replaceOnce("scope: 'local-windows-synthetic-candidate'", "scope: 'local-windows-synthetic-candidate-resume'");
replaceOnce("for (const entry of await readdir(join(repo, 'out'), { withFileTypes: true })) if (entry.isFile() && /\\.exe$/i.test(entry.name)) payload.push(`out/${entry.name}`);",
  "for (const entry of await readdir(join(repo, 'out/native'), { withFileTypes: true })) if (entry.isFile() && /\\.exe$/i.test(entry.name)) payload.push(`out/native/${entry.name}`);");
const prefix = source.slice(0, source.indexOf("if (process.argv.includes('--preflight'))"));
assert.ok(prefix.endsWith('}\n'));
const checkpoint = `
const previous = join(repo, '${previousPath}');
const original = await json(join(previous, 'sources-before.json'));
const current = await snapshot();
await save('sources-at-interruption.json', current);
assert.equal(Object.keys(current).length, 1319);
assert.deepEqual(current, original, 'source drift since completed full');
const native = nativeProcesses(); assert.equal(native.length, 0);
const workspace = await workspaceDirectories();
const originalStatus = await json(join(previous, 'status.json'));
assert.deepEqual(workspace, originalStatus.cleanup.workspaceBefore);
const hashes = Object.fromEntries(await Promise.all(['status.json', 'test.log', 'test.isolated.json', 'full-regression-acceptance.json', 'full-regression.log', 'full-regression.isolated.json', 'sources-before.json'].map(async name => [name, sha(await readFile(join(previous, name)))])));
await save('interruption.json', {task:'WB-06',status:'interrupted',closed:false,productionReady:false,powerLossTested:false,observedAt:new Date().toISOString(),reason:'original orchestrator and native processes absent; product-test completion receipt unavailable',previousRun:'${previousPath}',base:command('git',['rev-parse','HEAD']).trim(),sourcesEqual:true,sourceCount:1319,originalRawSha256:hashes,native,workspaceEqual:true});
console.log(JSON.stringify({sourceCount:1319,sourcesEqual:true,native:0,workspaceEqual:true}));
`;
await writeFile(join(here, 'capture-interruption.mjs'), prefix + checkpoint);
const fullSpec = source.split('\n').find(line => line.includes("['full-regression', process.execPath,"));
assert.ok(fullSpec);
replaceOnce(fullSpec + '\n', '');
const completedGate = `  const completedRun = join(repo, '${previousPath}');
  const oldState = await json(join(completedRun, 'status.json'));
  const completedFull = oldState.steps.find(s => s.name === 'full-regression');
  assert.equal(state.base, 'b10e6efd7154d3b735a2c6d04d0869a93efa7c1e');
  assert.deepEqual(before, await json(join(completedRun, 'sources-before.json')));
  assert.equal(completedFull.exitCode, 0); assert.equal(completedFull.signal, null); assert.equal(completedFull.launchError, null);
  for (const [key,value] of Object.entries({exitCode:0,childExitCode:0,signal:null,failure:null,removed:true,managedCacheRemoved:true})) assert.equal(completedFull.isolated[key],value);
  const completedReport = await json(join(completedRun, 'full-regression-acceptance.json'));
  assert.equal(completedReport.status, 'passed'); assert.equal(completedReport.carriedFromPrevious.length, 0);
  assert.equal(completedReport.measurements.casesRead, 3490); assert.equal(completedReport.measurements.casesPassed, 3490);
  assert.equal(completedReport.measurements.filesMeasured, 414); assert.equal(completedReport.measurements.filesPending, 0);
  const fullBytes = await readFile(join(completedRun, 'full-regression-acceptance.json'));
  assert.equal(sha(fullBytes), sha(await readFile(join(repo, 'artifacts/T09.1/full-regression-acceptance.json'))));
  assert.equal(completedFull.logSha256, sha(await readFile(join(completedRun, 'full-regression.log'))));
  state.completedFullGate = {reference:'${previousPath}',reportSha256:sha(fullBytes),sameFrozenSource:true,originalStep:completedFull};
  await save('status.json',state);
`;
replaceOnce('  const specs = [', completedGate + '  const specs = [');
const evidenceGuard = `async function assertOriginalEvidence() {
  const anchor = await json(join(here, 'interruption.json'));
  for (const [name, expected] of Object.entries(anchor.originalRawSha256)) {
    assert.equal(sha(await readFile(join(repo, '${previousPath}', name))), expected, 'original evidence changed: ' + name);
  }
  return true;
}
`;
replaceOnce("const state = { task: 'WB-06'", evidenceGuard + "const state = { task: 'WB-06'");
replaceOnce('  before = await snapshot(); state.sourceCount', '  await assertOriginalEvidence();\n  before = await snapshot(); state.sourceCount');
replaceOnce('    const after = await snapshot();', '    state.originalEvidenceEqual = await assertOriginalEvidence();\n    const after = await snapshot();');
replaceOnce('    state.sourcesEqual = before !== undefined && JSON.stringify(before) === JSON.stringify(after);',
  "    state.sourcesEqual = before !== undefined && JSON.stringify(before) === JSON.stringify(after);\n    state.originalFrozenSourcesEqual = JSON.stringify(after) === JSON.stringify(await json(join(repo, '" + previousPath + "', 'sources-before.json')));\n    assert.equal(state.originalFrozenSourcesEqual, true);");
await writeFile(join(here, 'run-resumed.mjs'), source);
console.log('Prepared read-only interruption audit and five-gate continuation.');

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { decide } from './acceptance-decision.mjs';
const root = 'artifacts/WB-05/';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = async name => JSON.parse(await readFile(root + name, 'utf8'));
const native = await json('native-path-attacks-first.json');
const symlink = await json('native-path-attacks-selected.json');
const legacy = await json('legacy-seal-probe.json');
for (const [report, archived] of [[native, true], [symlink, false], [legacy, false]]) {
  assert.equal(report.sourceUnchanged, true);
  assert.deepEqual(report.before, report.after);
  for (const [path, digest] of Object.entries(report.before)) {
    const measuredPath = archived && path === root + 'native-path-attacks.mjs'
      ? root + 'native-path-attacks-first-source.mjs' : path;
    assert.equal(hash(await readFile(measuredPath)), digest, `source drift: ${measuredPath}`);
  }
}
const required = ['initial-focused', 'native-single-probe', 'native-focused', 'privacy-focused',
  'signature-snapshot', 'legacy-seal-probe', 'native-path-attacks-first', 'native-path-attacks-selected',
  'evidence-tests', 'navigation-first', 'navigation'];
const executions = [];
for (const name of required) {
  const bytes = await readFile(root + name + '.log');
  const exitCode = Number((await readFile(root + name + '.exit.txt', 'utf8')).trim());
  const text = bytes.toString('utf8');
  executions.push({ name, exitCode, logSha256: hash(bytes),
    tests: Number(text.match(/ℹ tests (\d+)/)?.[1] ?? text.match(/Ran (\d+) tests/)?.[1] ?? 0),
    pass: Number(text.match(/ℹ pass (\d+)/)?.[1] ?? 0),
    fail: Number(text.match(/ℹ fail (\d+)/)?.[1] ?? 0),
    scope: name === 'initial-focused' ? 'sandbox first attempt aborted; not accepted' : 'scoped measurement' });
}
assert.equal(executions.find(row => row.name === 'native-focused').exitCode, 0);
assert.equal(executions.find(row => row.name === 'native-focused').pass, 40);
assert.equal(executions.find(row => row.name === 'privacy-focused').pass, 23);
assert.equal(executions.find(row => row.name === 'signature-snapshot').tests, 9);
assert.equal(executions.find(row => row.name === 'evidence-tests').pass, 6);
assert.equal(executions.find(row => row.name === 'navigation').pass, 3);
const cleanup = await json('cleanup.json');
assert.equal(cleanup.absentAfterCleanup, true);
assert.equal(cleanup.nativeProcessCount, 0);
assert.equal(cleanup.journalCount, 0);
assert.equal(cleanup.leaseCount, 0);
const report = { ...decide({ native, symlink, legacy }), generatedAt: new Date().toISOString(),
  sourceHead: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  sourceBindingScope: 'attack probes bind their declared source and native executable before/after; scoped suites are not a frozen full regression',
  executions, cleanup, evidence: { nativeRunId: native.runId, symlinkRunId: symlink.runId, legacyRunId: legacy.runId } };
await writeFile(root + 'initial-acceptance.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ status: report.status, gates: report.gates, findings: report.findings, sourceBindingsVerified: true }));

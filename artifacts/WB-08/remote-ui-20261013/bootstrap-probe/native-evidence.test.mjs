import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const directory = fileURLToPath(new URL('.', import.meta.url));
const parse = (bytes) => JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
test('actual local bootstrap result is byte-bound, distinct from target acceptance and has scoped cleanup', () => {
  const receipt = parse(readFileSync(join(directory, '../diagnostics/bootstrap-local-validation.json')));
  const bound = {};
  for (const name of ['report', 'intent']) {
    const bytes = readFileSync(join(directory, '../diagnostics', receipt[name].path));
    assert.equal(bytes.length, receipt[name].bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), receipt[name].sha256);
    bound[name] = parse(bytes);
  }
  assert.equal(createHash('sha256').update(readFileSync(join(directory, 'runner.ps1'))).digest('hex'), receipt.runnerSha256);
  const result = bound.report;
  assert.equal(result.localSynthetic, true); assert.equal(result.status, 'bootstrap-passed');
  assert.equal(result.phase.phase, 14); assert.equal(result.phase.ok, true); assert.equal(result.phase.error, 'none');
  assert.equal(result.harness.selfCheckExitCode, 0); assert.equal(result.harness.denyProbeExitCode, 13);
  assert.equal(result.harness.denyProbeDenied, true); assert.equal(result.harness.capabilitiesGranted, 0);
  assert.equal(result.harness.profileDeleted, true); assert.equal(result.harness.aclRestored, true);
  assert.equal(result.ownedProcessCount, 0); assert.equal(result.ownedRootRemoved, true); assert.equal(result.cleanupVerified, true);
  assert.equal(existsSync(result.ownedRoot), false); assert.equal(bound.intent.cleanupVerified, true);
  assert.equal(bound.intent.runId, result.runId); assert.equal(bound.intent.status, 'finished');
  assert.equal(result.copiedFiles.length, 35);
  for (const key of ['productImported', 'caseAccessed', 'originalRuntimeAclChanged', 'functionalAcceptance',
    'cleanEnvironmentVerified', 'distributionAllowed', 'productionReady']) assert.equal(result[key], false);
});

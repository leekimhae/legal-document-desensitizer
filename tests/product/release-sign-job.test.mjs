import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { withCaseLock } from '../../desktop/electron/case/commit-store.ts';
import { seedSyntheticAgentRelease } from '../../tools/acceptance/synthetic-agent-release.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
async function fixture(t) {
  assert.equal(existsSync('desktop/electron/release/release-sign-job.ts'), true);
  const job = await import('../../desktop/electron/release/release-sign-job.ts');
  const root = await mkdtemp(join(tmpdir(), 'wb04b-sign-job-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const publishRoot = join(root, 'publication'), releaseId = randomUUID();
  await mkdir(join(root, '04_审计与恢复'));
  const directory = join(publishRoot, 'versions', releaseId);
  const code = `import sys,json
sys.path.insert(0,'python-core/tests')
from test_sensitive_signature import _report
print(json.dumps(_report(release_id='${releaseId}'),ensure_ascii=False))`;
  const report = JSON.parse(execFileSync('.runtime/python/python.exe', ['-X', 'utf8', '-B',
    '-c', code], { encoding: 'utf8', windowsHide: true }));
  const reportBytes = Buffer.from(JSON.stringify(report));
  const documentId = randomUUID(), materialPath = `documents/${documentId}.md`;
  const seed = await seedSyntheticAgentRelease(directory, releaseId,
    { [materialPath]: '# 合成正文\n', 'safety-report.json': reportBytes });
  const manifest = JSON.parse(seed.manifest); manifest.provenance.reportDigest = report.reportDigest;
  const manifestBytes = Buffer.from(JSON.stringify(manifest));
  await writeFile(join(directory, 'manifest.json'), manifestBytes);
  const current = { releaseId, manifestSha256: sha(manifestBytes) };
  await writeFile(join(publishRoot, 'current.json'), JSON.stringify({ schemaVersion: 1, ...current }));
  const packagePath = join(root, 'safe-package'); await mkdir(packagePath);
  await writeFile(join(packagePath, 'safety-report.json'), reportBytes);
  let calls = 0;
  let beforeCalculate = async () => {};
  let snapshotChange = value => value;
  const deps = { store: { importContext: async () => ({ caseRoot: root, publishRoot }) },
    installRoot: process.cwd(), recoveryRoot: join(root, 'recovery'),
    caseController: {
      withReleasePointerScope: async (workspaceId, operation) =>
        withCaseLock(root, broker => operation({ broker, workspaceId, signal: new AbortController().signal })),
      withReleasePlanSnapshot: async (_input, operation, _before, scope) => {
        const packageInfo = await scope.broker.inspect(packagePath);
        const reportInfo = await scope.broker.inspect(join(packagePath, 'safety-report.json'));
        const snapshot = { finalContextDigest: 'f'.repeat(64), safeText: {
          releaseId, reportDigest: report.reportDigest, packagePath, packageIdentity: packageInfo.identity,
          files: [{ name: 'safety-report.json', bytes: reportBytes.length,
            sha256: sha(reportBytes), identity: reportInfo.identity }] } };
        return operation(snapshotChange(snapshot), new AbortController().signal);
      },
    },
    calculationJob: async (_deps, _workspaceId, params) => {
      calls++;
      const calculate = `import sys,json
sys.path.insert(0,'python-core')
from desensitizer_core.sidecar_worker import case_signature
print(json.dumps(case_signature({'params':json.load(sys.stdin)})['receipt'],ensure_ascii=False))`;
      const result = JSON.parse(execFileSync('.runtime/python/python.exe', ['-X', 'utf8', '-B',
        '-c', calculate], { input: JSON.stringify(params), encoding: 'utf8', windowsHide: true }));
      await beforeCalculate();
      return result;
    },
  };
  const input = { protocolVersion: 1, action: 'release.sign', workspaceId: randomUUID(),
    requestId: randomUUID(), clientToken: randomUUID(), ...current,
    safetyReportDigest: report.reportDigest, reviewer: 'lawyer-001' };
  return { job, deps, input, root, directory, materialPath, current,
    calls: () => calls, beforeCalculate: callback => { beforeCalculate = callback; },
    snapshotChange: callback => { snapshotChange = callback; } };
}
test('Main signs native-read facts and replay performs no second engine calculation', async t => {
  const f = await fixture(t);
  const result = await f.job.runReleaseSignJob(f.deps, f.input, new AbortController().signal);
  assert.equal(result.releaseId, f.input.releaseId);
  const replay = await f.job.runReleaseSignJob(f.deps, { ...f.input, requestId: randomUUID() },
    new AbortController().signal);
  assert.deepEqual(replay, result);
  assert.equal(f.calls(), 1);
  assert.equal((await readFile(join(f.root, '04_审计与恢复/release-signatures.jsonl'), 'utf8')).split('\n').length, 2);
  assert.deepEqual(await f.job.readPublishedSigningBinding(f.deps.store, f.input.workspaceId, f.current),
    { ...f.current, safetyReportDigest: f.input.safetyReportDigest });
});
test('changed current report/readiness is refused before calculation or signing', async t => {
  const f = await fixture(t);
  f.snapshotChange(snapshot => ({ ...snapshot,
    safeText: { ...snapshot.safeText, reportDigest: 'd'.repeat(64) } }));
  await assert.rejects(f.job.runReleaseSignJob(f.deps, f.input, new AbortController().signal),
    error => error.code === 'SENSITIVE_SIGN_REPORT_DRIFT');
  assert.equal(f.calls(), 0);
  assert.equal(existsSync(join(f.root, '04_审计与恢复/release-signatures.jsonl')), false);
});
test('material changed while engine calculates is refused before append', async t => {
  const f = await fixture(t);
  f.beforeCalculate(() => writeFile(join(f.directory, f.materialPath), '# 漂移\n'));
  await assert.rejects(f.job.runReleaseSignJob(f.deps, f.input, new AbortController().signal),
    error => error.code === 'SENSITIVE_SIGN_MATERIAL_MISMATCH');
  assert.equal(existsSync(join(f.root, '04_审计与恢复/release-signatures.jsonl')), false);
});

test('Main commits the actual AppContainer engine line and replays without another host', async t => {
  const f = await fixture(t);
  const { runSignatureCalculation } = await import('../../desktop/electron/release/release-sign-engine-session.ts');
  const stages = [];
  f.deps.calculationJob = (deps, workspaceId, params, signal) =>
    runSignatureCalculation({ ...deps, onStage: (stage, percent) => {
      stages.push(stage);
      process.stdout.write(`sign-stage ${new Date().toISOString()} ${stage} ${percent ?? ''}\n`);
    } }, workspaceId, params, signal);
  const result = await f.job.runReleaseSignJob(f.deps, f.input, new AbortController().signal);
  assert.equal(result.releaseId, f.input.releaseId);
  assert.ok(stages.includes('started'));
  assert.equal(stages.at(-1), 'cleaned');
  const count = stages.length;
  const replay = await f.job.runReleaseSignJob(f.deps, { ...f.input, requestId: randomUUID() },
    new AbortController().signal);
  assert.deepEqual(replay, result);
  assert.equal(stages.length, count);
  const line = JSON.parse(await readFile(join(f.root, '04_审计与恢复/release-signatures.jsonl'), 'utf8'));
  assert.equal(line.manifestDigest, f.input.manifestSha256);
  assert.equal(line.reportDigest, f.input.safetyReportDigest);
  const { readdir } = await import('node:fs/promises');
  assert.deepEqual(await readdir(f.deps.recoveryRoot), []);
});

test('first signature of a legacy case records Main-bound v4, not the installed detector v5', async t => {
  const f = await fixture(t);
  f.snapshotChange(snapshot => ({ ...snapshot, recognitionVersion: 'sensitive-rules-v4' }));
  const { runSignatureCalculation } = await import('../../desktop/electron/release/release-sign-engine-session.ts');
  f.deps.calculationJob = runSignatureCalculation;
  await f.job.runReleaseSignJob(f.deps, f.input, new AbortController().signal);
  const line = JSON.parse(await readFile(join(f.root, '04_审计与恢复/release-signatures.jsonl'), 'utf8'));
  assert.equal(line.ruleSetVersion, 'sensitive-rules-v4');
});

test('a valid calculation made under the wrong known generation cannot be appended', async t => {
  const f = await fixture(t);
  f.snapshotChange(snapshot => ({ ...snapshot, recognitionVersion: 'sensitive-rules-v4' }));
  const calculate = f.deps.calculationJob;
  f.deps.calculationJob = (deps, workspaceId, { recognitionVersion: _omitted, ...params }, signal) =>
    calculate(deps, workspaceId, params, signal);
  await assert.rejects(f.job.runReleaseSignJob(f.deps, f.input, new AbortController().signal), error => error.code === 'INVALID_RESPONSE');
  assert.equal(existsSync(join(f.root, '04_审计与恢复/release-signatures.jsonl')), false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { finalContentModel, verifyFinalContentEvidence } from './final-content-dashboard.mjs';

const actual = JSON.parse(await readFile(new URL('final-content-boundary-0ef809b1-7f93-49c7-ab06-2dc78cba3ccf.json', import.meta.url)));
const base = () => ({ counts: { passed: 12, failed: 0, blocked: 0, pending: 1 }, closed: false,
  tasks: [...Array.from({ length: 12 }, (_, i) => ({ id: `accepted-${i}`, status: 'passed' })),
    { id: 'all-new-io-entry-attacks-and-runtime-private-content', status: 'pending' }],
  repairProgress: {}, evidence: {} });
const sha = data => createHash('sha256').update(data).digest('hex');

test('confirmed late writes make the remaining gate failed while all previous passed cards stay passed', () => {
  const original = base(); const model = finalContentModel(original, actual, new Date().toISOString());
  assert.deepEqual(model.counts, { passed: 12, failed: 1, blocked: 0, pending: 0 });
  assert.equal(model.closed, false);
  assert.equal(original.tasks[12].status, 'pending');
  assert.match(model.tasks[12].measurement, /WB05-11/u);
  assert.match(model.tasks[12].measurement, /WB05-12/u);
});

test('diagnostic errors, absent actors, missing controls or cleanup cannot become product failure verdicts', () => {
  for (const corrupt of [r => { r.status = 'error'; }, r => { r.diagnosticError = {}; },
    r => { r.rows[0].passed = false; }, r => { r.rows[1].attackCreated = false; },
    r => { r.rows[1].changedOldContentOverwritten = false; }, r => { r.rows[3].changedContentPromoted = false; },
    r => { r.rows[3].outsideUnchanged = false; }, r => { r.rows.pop(); },
    r => { r.cleanupAbsent = false; }, r => { r.sourceUnchanged = false; },
    r => { r.after['desktop/native/PathBroker.cs'] = '0'.repeat(64); }]) {
    const changed = structuredClone(actual); corrupt(changed);
    assert.throws(() => finalContentModel(base(), changed), /内容边界/u);
  }
});

test('failure registration checks exact exit, log/report agreement and unchanged source bytes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb05-final-content-evidence-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const value = structuredClone(actual);
  const files = Object.fromEntries(Object.keys(value.before).map(path => [path, path]));
  value.before = Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, sha(bytes)]));
  value.after = structuredClone(value.before);
  const rawPath = `artifacts/WB-05/final-content-boundary-${value.runId}.json`;
  files[rawPath] = JSON.stringify(value);
  files['artifacts/WB-05/final-content-boundary-native.exit'] = '1\n';
  files['artifacts/WB-05/final-content-boundary-native.log'] = JSON.stringify({ report: rawPath,
    status: value.status, rows: value.rows, cleanupAbsent: true, sourceUnchanged: true });
  for (const [path, bytes] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true }); await writeFile(join(root, path), bytes);
  }
  const receipt = { task: 'WB-05', status: 'failed', productionReady: false, exitCode: 1,
    generatedAt: new Date().toISOString(), report: rawPath,
    bindings: Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, sha(bytes)])) };
  assert.equal((await verifyFinalContentEvidence(root, receipt)).status, 'failed');
  const first = Object.keys(value.before)[0]; await writeFile(join(root, first), 'drift');
  await assert.rejects(verifyFinalContentEvidence(root, receipt), /来源/u);
  await writeFile(join(root, first), files[first]);
  const noBinding = structuredClone(receipt); delete noBinding.bindings[first];
  await assert.rejects(verifyFinalContentEvidence(root, noBinding), /绑定/u);
  for (const [path, data, error] of [
    ['artifacts/WB-05/final-content-boundary-native.exit', '0\n', /退出/u],
    ['artifacts/WB-05/final-content-boundary-native.log', JSON.stringify({ report: rawPath, status: 'failed', rows: [] }), /日志/u],
  ]) {
    const changed = structuredClone(receipt); await writeFile(join(root, path), data);
    changed.bindings[path] = sha(data);
    await assert.rejects(verifyFinalContentEvidence(root, changed), error);
    await writeFile(join(root, path), files[path]);
  }
});

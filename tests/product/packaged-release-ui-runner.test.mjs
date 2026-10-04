import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const source = await readFile('tools/portable/run-packaged-release-ui.mjs', 'utf8').catch((error) => {
  if (error.code !== 'ENOENT') throw error; return '';
});
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

async function exercise(verdict, facts = { nativeJournalCount: 0, caseLeaseCount: 0 }) {
  const block = source.match(/\/\/ Complete UI verdict before removal\.[\s\S]*?(?=\n\} catch \(error\))/u)?.[0];
  assert.ok(block, 'independent UI runner must assess its actual complete verdict before removal');
  const root = await mkdtemp(join(tmpdir(), 'wb04a-ui-removal-unit-'));
  const report = { status: 'running', cleanup: { path: root, absent: false, ...facts } };
  const readings = []; let deletes = 0;
  try {
    await new AsyncFunction('report', 'root', 'packagedReleaseUiOutcome', 'assert', 'rm', 'existsSync', block)(
      report, root, (actual) => { readings.push(structuredClone(actual)); return verdict; }, assert,
      async (...args) => { deletes += 1; return rm(...args); }, existsSync);
    return { report, readings, deletes, exists: existsSync(root) };
  } catch (error) {
    return { report, readings, deletes, exists: existsSync(root), error };
  } finally { await rm(root, { recursive: true, force: true }); }
}

test('exit-zero UI journey with failed actual control verdict preserves its owned root', async () => {
  const result = await exercise({ ok: false, message: 'release.publish came from bridge, not actual control' });
  assert.match(result.error?.message ?? '', /actual control/u);
  assert.equal(result.deletes, 0); assert.equal(result.exists, true);
  assert.equal(result.readings[0].cleanup.absent, true);
  assert.equal(result.readings[0].cleanup.nativeJournalCount, 0);
});

test('real nonzero Native/lease readings are retained during preassessment and forbid removal', async () => {
  for (const facts of [{ nativeJournalCount: 1, caseLeaseCount: 0 }, { nativeJournalCount: 0, caseLeaseCount: 1 }]) {
    const result = await exercise({ ok: true, message: 'simulated controls pass' }, facts);
    assert.equal(result.deletes, 0); assert.equal(result.exists, true); assert.ok(result.error);
    if (result.readings.length) assert.deepEqual(result.readings[0].cleanup, { path: result.report.cleanup.path, absent: true, ...facts });
  }
});

test('complete passing actual UI verdict deletes only owned root and fully reassesses result', async () => {
  const result = await exercise({ ok: true, message: 'complete controls verified' });
  assert.equal(result.error, undefined); assert.equal(result.deletes, 1); assert.equal(result.exists, false);
  assert.equal(result.readings.length, 2); assert.equal(result.report.status, 'passed');
  assert.equal(result.readings[1].cleanup.absent, true);
});

test('actual first OCR receipt is persisted and fully checked before entering publication sessions', () => {
  const persisted = source.indexOf('report.phases.push(first); await persist();');
  const gate = source.indexOf('packagedFirstOutcome(first, report.fixture, report.sourceHashes)');
  const publish = source.indexOf("for (const session of ['publish', 'restart'])");
  assert.ok(persisted >= 0 && gate > persisted && publish > gate);
  assert.match(source.slice(gate, publish), /assert\.equal\(firstVerdict\.ok, true, firstVerdict\.message\)/u);
});

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import test from 'node:test';

import {
  DECISION_WITNESS_RELATIVE, DECISION_WITNESS_SECTION, decisionWitnessText,
  ensureDecisionWitness, readDecisionWitness,
} from '../../desktop/electron/review/decision-generation-witness.ts';

const expected = {
  schemaVersion: 1, currentGeneration: 2, workspaceId: 'case-1',
  saltFingerprint: 'a'.repeat(64), v1HeaderPresent: true,
  v1RecordCount: 1, v1HeadDigest: 'b'.repeat(64),
};

async function fresh(t) {
  const root = await mkdtemp(join(tmpdir(), 'wb03-generation-witness-'));
  const safe = resolve(root);
  if (!safe.startsWith(resolve(tmpdir()) + sep)) throw new Error('temporary root escaped');
  t.after(() => rm(safe, { recursive: true, force: true }));
  await mkdir(join(root, DECISION_WITNESS_SECTION));
  return root;
}

test('v2 write-ahead witness is created once outside the audit segment', async (t) => {
  const root = await fresh(t);
  assert.equal(DECISION_WITNESS_SECTION, '00_任务配置');
  assert.equal((await readDecisionWitness(root)).kind, 'absent');
  assert.deepEqual(await ensureDecisionWitness(root, expected), { kind: 'ok', created: true });
  const path = join(root, ...DECISION_WITNESS_RELATIVE.split('/'));
  assert.equal(await readFile(path, 'utf8'), decisionWitnessText(expected));
  assert.deepEqual(await ensureDecisionWitness(root, expected), { kind: 'ok', created: false });
  assert.deepEqual(await readDecisionWitness(root), { kind: 'ok', record: expected });
});

test('damaged or contradictory witness is refused without replacement', async (t) => {
  const root = await fresh(t);
  await ensureDecisionWitness(root, expected);
  const path = join(root, ...DECISION_WITNESS_RELATIVE.split('/'));
  const original = await readFile(path, 'utf8');
  assert.equal((await ensureDecisionWitness(root, { ...expected, workspaceId: 'other' })).kind, 'refused');
  for (const text of ['{}\n', `${original.trim()}\r\n`, original.replace('"currentGeneration":2', '"currentGeneration":3')]) {
    await writeFile(path, text);
    assert.equal((await readDecisionWitness(root)).kind, 'damaged');
    assert.equal((await ensureDecisionWitness(root, expected)).kind, 'refused');
    assert.equal(await readFile(path, 'utf8'), text);
  }
});

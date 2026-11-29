import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { canonicalDecision, decisionValueDigest } from '../../desktop/electron/review/decision-journal.ts';
import { ManualJournalStore, activeManualTokens, manualOwnsReviewValue } from '../../desktop/electron/review/manual-journal-store.ts';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { SENSITIVE_MANUAL_VERSION } from '../../desktop/shared/manual-contract.ts';
import { SENSITIVE_REVIEW_VERSION } from '../../desktop/shared/review-contract.ts';
import { SENSITIVE_RESOLUTION_VERSION, sensitiveCategoryIdSchema } from '../../desktop/shared/sensitive-contract.ts';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const canonical = (value) => canonicalDecision(value);

test('a reserved token recognizes the same short name across line wraps only', () => {
  const salt = 'manual-test-salt';
  const rule = { categoryId: 'name', valueDigest: decisionValueDigest(salt, 'name', '卢愿\r\n光') };
  const owns = (text, categoryId = 'name') => manualOwnsReviewValue(rule, { text, categoryId }, salt);
  assert.ok(owns('卢愿光'));
  assert.ok(owns('卢\n愿光'));
  assert.ok(!owns('卢\n\n愿光'));
  assert.ok(!owns('卢愿明'));
  assert.ok(!owns('卢愿光', 'organization'));
});

async function workspace(t) {
  const root = await mkdtemp(join(tmpdir(), 'wb03-manual-store-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'internal'));
  await mkdir(join(root, 'publish'));
  const store = new WorkspaceStore(join(root, 'internal'), '0.1.0');
  const created = await store.create(join(root, 'publish'), '人工规则');
  return { id: created.workspaceId, store, journalStore: new ManualJournalStore(store),
    audit: join(store.internalRoot, created.workspaceId, '04_审计与恢复') };
}

function journal() {
  const unsigned = { seq: 1, ruleId: 'rule-000001', kind: 'add', documentId: 'document-1',
    start: 0, end: 2, categoryId: sensitiveCategoryIdSchema.options[0],
    scope: 'this-occurrence', token: '【姓名1】', actor: 'lawyer-1',
    at: '2026-09-23T10:00:00Z', valueDigest: hash('value'), hitCount: 1,
    hitDigest: hash('hits'), revokes: null, previousDigest: null };
  return { manualVersion: SENSITIVE_MANUAL_VERSION, reviewVersion: SENSITIVE_REVIEW_VERSION,
    resolutionVersion: SENSITIVE_RESOLUTION_VERSION, saltFingerprint: hash('salt'),
    records: [{ ...unsigned, digest: hash(canonical(unsigned)) }] };
}

test('restore catalog counts only standing manual tokens in the bound review', () => {
  const state = journal();
  const read = () => activeManualTokens(state, state.reviewVersion, 'salt');
  const change = kind => state.records.push({ ...state.records[0], seq: state.records.length + 1,
    kind, token: null, revokes: 1 });
  assert.deepEqual(read(), ['【姓名1】']);
  change('keep');
  assert.deepEqual(read(), []);
  change('restore');
  assert.deepEqual(read(), ['【姓名1】']);
  change('revoke');
  assert.deepEqual(read(), []);
  change('restore');
  assert.throws(read);
  assert.throws(() => activeManualTokens(journal(), state.reviewVersion, 'another salt'));
});

test('manual trail survives restart as a header and immutable record', async (t) => {
  const { id, store, journalStore, audit } = await workspace(t);
  const expected = journal();
  await journalStore.commit(id, expected);
  assert.deepEqual(await new ManualJournalStore(store).load(id), expected);
  const names = (await readdir(audit)).filter((name) => name.startsWith('manual-')).sort();
  assert.deepEqual(names, [`manual-000001-${expected.records[0].digest.slice(0, 16)}.json`, 'manual-header.json']);
  await journalStore.commit(id, expected);
  assert.equal((await readdir(audit)).filter((name) => name.startsWith('manual-')).length, 2);
});

test('manual trail refuses changed record bytes and changed predecessor', async (t) => {
  const { id, journalStore, audit } = await workspace(t);
  const expected = journal();
  await journalStore.commit(id, expected);
  const name = `manual-000001-${expected.records[0].digest.slice(0, 16)}.json`;
  const path = join(audit, name);
  const original = await readFile(path);
  await writeFile(path, original.toString('utf8').replace('lawyer-1', 'lawyer-2'));
  await assert.rejects(journalStore.load(id), { code: 'INVALID_RESPONSE' });
  await writeFile(path, original);
  const changed = journal();
  changed.records[0].actor = 'lawyer-2';
  await assert.rejects(journalStore.commit(id, changed));
});

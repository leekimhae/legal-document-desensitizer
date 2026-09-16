import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { sourceTextSha256 } from '../../desktop/shared/source-binding.ts';
import { buildSensitiveReviewList } from '../../desktop/shared/review-contract.ts';
import { buildSensitivePreview } from '../../desktop/shared/preview-contract.ts';
import { appendDecision, applyDecisions, newDecisionJournal, replayDecisions } from '../../desktop/electron/review/decision-journal.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const salt = 'synthetic-case-salt-0001';
const docs = [{ documentId: 'd1', text: '联系电话13800138000。普通材料。' },
  { documentId: 'd2', text: '普通材料。' }];
const input = [docs, [{ documentId: 'empty', text: '普通材料。' }],
  [docs[0], { ...docs[1], text: docs[1].text + '新材料。' }],
  [docs[0], { ...docs[1], text: docs[1].text + '电话13900139000。' }]];
const engine = spawnSync(fileURLToPath(new URL('../../.runtime/python/python.exe', import.meta.url)), ['-B', '-c', `
import sys,json
sys.path.insert(0,'python-core')
from desensitizer_core import sensitive
from desensitizer_core.sensitive import review,decisions
out=[]
for docs in json.load(sys.stdin):
 r=sensitive.resolve(docs,{'policyVersion':sensitive.POLICY_VERSION,'enabled':list(sensitive.IMPLEMENTED_IDS)})
 l=review.findings_list(r)
 j=decisions.new_journal(l['resolutionVersion'],'${salt}')
 for row in l['rows']:
  j=decisions.decide(j,l,'${salt}',row['rowId'],'confirm','lawyer','2026-09-16T12:00:00Z')
 out.append({'receipt':r,'listing':l,'journal':j})
print(json.dumps(out,ensure_ascii=False))
`], { cwd: root, input: JSON.stringify(input), encoding: 'utf8',
  env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, timeout: 30_000, windowsHide: true });
assert.equal(engine.status, 0, engine.stderr);
const samples = JSON.parse(engine.stdout);

test('browser SHA-256 agrees with native SHA-256 across UTF-8 and block boundaries', () => {
  for (const text of ['', 'abc', '中文\r\n😀', ...[55,56,63,64,65,127,128,129,1000000].map(n => 'a'.repeat(n))])
    assert.equal(sourceTextSha256(text), createHash('sha256').update(text).digest('hex'));
});

test('Python and desktop bind identical snapshots and decisions, including documents with zero findings', () => {
  samples.forEach(({ receipt, listing, journal }, index) => {
    assert.deepEqual(buildSensitiveReviewList(receipt), listing);
    assert.equal(buildSensitivePreview(input[index], receipt).publishable, true);
    let local = newDecisionJournal(listing.resolutionVersion, salt);
    for (const row of listing.rows) local = appendDecision(local, listing, salt,
      { rowId: row.rowId, kind: 'confirm', actor: 'lawyer', at: '2026-09-16T12:00:00Z' });
    assert.deepEqual(local, journal);
    assert.equal(applyDecisions(input[index], listing, journal, salt).state, 'ready');
  });
});

test('changed contents and file sets never produce publishable previews or ready drafts', () => {
  const { receipt, listing, journal } = samples[0];
  const variants = [
    [{ ...docs[0], text: docs[0].text + '电话13900139000。' }, docs[1]],
    [docs[0], { ...docs[1], text: '账号甲乙。' }], // Same length, no old finding moves.
    [...docs, { documentId: 'new', text: '电话13900139000。' }],
    docs.slice(0, 1), [...docs].reverse(),
    [docs[0], { ...docs[1], documentId: 'renamed' }],
  ];
  for (const changed of variants) {
    assert.throws(() => buildSensitivePreview(changed, receipt), /./);
    assert.throws(() => applyDecisions(changed, listing, journal, salt), /./);
  }
  const empty = samples[1];
  const changed = [{ documentId: 'empty', text: '电话13900139000。' }];
  assert.throws(() => buildSensitivePreview(changed, empty.receipt));
  assert.throws(() => applyDecisions(changed, empty.listing, empty.journal, salt));
});

test('legacy results are refused and old decisions cannot authorize a freshly scanned snapshot', () => {
  const { receipt, listing, journal } = structuredClone(samples[0]);
  for (const document of receipt.documents) delete document.textSha256;
  delete listing.documents;
  assert.throws(() => buildSensitivePreview(docs, receipt));
  assert.throws(() => applyDecisions(docs, listing, journal, salt));
  assert.deepEqual(samples[2].listing.rows, samples[0].listing.rows);
  assert.throws(() => replayDecisions(samples[0].journal, samples[2].listing, salt));
  assert.throws(() => replayDecisions(samples[0].journal, samples[3].listing, salt));
  const fresh = applyDecisions(input[3], samples[3].listing, samples[3].journal, salt);
  assert.ok(fresh.documents.every(document => !document.text.includes('13900139000')));
});

// WB-03.  The review family's three reads, driven through the real controller.
//
// `review-salt.test.mjs` checks the salt record as a record;
// `review-list-contract.test.mjs` and `preview-contract.test.mjs` check the
// projections.  Neither one drives `case-controller.ts`, so before this file
// nothing showed that a request arriving at the channel's front door reaches the
// list, the preview and the trail - or that the refusals a lawyer actually sees
// are the ones the design names.
//
// The case is assembled on disk in the layout the store makes (a real
// `WorkspaceStore`, a real import receipt, real read-only material files) and the
// resolution receipt is the engine's own output for those documents, committed
// through the ordinary commit path.  The only thing that is arranged rather than
// produced is the rename of the fixture's document ids to this case's material
// ids, and that is done consistently across the whole receipt - a receipt whose
// bindings named different documents than the case has would be refused by
// `sourcesMatch`, which is the check that exists to catch exactly that.
//
// The first test is the one this file was written for: a **damaged salt record
// must refuse `decisions.state` even when there is no trail to read**.  Reporting
// the normal empty state there would tell a lawyer "nothing has been decided
// here" about a case whose decisions cannot be checked at all - and the next write
// would then create a salt whose fingerprint matches none of the records already
// on disk.

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { newReviewSaltRecord, reviewSaltText } from '../../desktop/electron/case/review-salt.ts';
import { decisionSaltFingerprint } from '../../desktop/electron/review/decision-journal.ts';
import { buildSensitiveReviewList } from '../../desktop/shared/review-contract.ts';
import { SENSITIVE_PREVIEW_LAYOUT_NAMES } from '../../desktop/shared/preview-contract.ts';
import {
  call, exists, makeReviewCase as makeCase, makeReviewController as makeController, refusal, saltFile,
} from './fixtures/review-channel-case.mjs';

test('a case nobody has resolved refuses by name, and the reads write nothing', async () => {
  const info = await makeCase('未解析案件', { resolution: false });
  const controller = await makeController(info);
  // Every review read starts from the list, and a case nobody has resolved has no
  // list.  "Your case has no occurrences" would be a false statement about the
  // case; the design's own name for this is the review contract's input code.
  for (const action of ['review.list', 'review.preview', 'decisions.state']) {
    const response = await call(info, controller, action);
    assert.equal(refusal(response), 'SENSITIVE_REVIEW_INPUT_INVALID', action);
  }
  const resolution = await call(info, controller, 'resolve.receipt');
  assert.equal(refusal(resolution), 'SENSITIVE_RESOLUTION_STALE',
    'no committed grouping cannot be shown as an empty or current receipt');
  // A read writes nothing: not the salt, not the trail.
  assert.equal(await exists(saltFile(info)), false, 'a read created the salt record');
  assert.equal(await exists(join(info.caseRoot, '04_审计与恢复', 'decision-v2-header.json')), false);
});

test('resolve.receipt refuses a damaged committed grouping by name', async () => {
  const info = await makeCase('回执篡改案件');
  const controller = await makeController(info);
  const target = join(info.caseRoot, '04_审计与恢复', 'resolve', 'receipt.commit.json');
  const original = await readFile(target, 'utf8');
  const damaged = JSON.parse(original);
  damaged.payload.documents[0].textSha256 = 'f'.repeat(64);
  await writeFile(target, `${JSON.stringify(damaged)}\n`);
  const refused = await call(info, controller, 'resolve.receipt');
  assert.equal(refusal(refused), 'IDEMPOTENCY_LEDGER_INVALID');
  assert.equal('result' in refused, false, 'a damaged receipt must not leak its payload');
  assert.equal(await readFile(target, 'utf8'), `${JSON.stringify(damaged)}\n`,
    'a read must not silently repair the damaged commit');
  await writeFile(target, original);
});

test('a damaged salt refuses decisions.state even when there is no trail', async () => {
  const info = await makeCase('盐损坏案件');
  const controller = await makeController(info);

  // The list still answers: this test is about the salt branch, not about a case
  // without a resolution.
  const listed = await call(info, controller, 'review.list');
  assert.equal(listed.ok, true, JSON.stringify(listed));
  assert.equal(listed.result.rows.length, buildSensitiveReviewList(info.receipt).rows.length);

  // Four ways the record can be unusable, each of them *present* on disk.  Every
  // one must refuse, and the trail must stay absent afterwards - a refusal that
  // quietly created a salt would be the same lie in a different order.
  const good = newReviewSaltRecord();
  const damaged = {
    'an unparsable record': '{ not json',
    'a digest that disagrees with its salt': reviewSaltText({ ...good, saltSha256: 'f'.repeat(64) }),
    'an unknown salt version': reviewSaltText({ ...good, saltVersion: 'sensitive-review-salt-v2' }),
    'not the canonical spelling': `${JSON.stringify(JSON.parse(reviewSaltText(good)), null, 2)}\n`,
  };
  for (const [why, text] of Object.entries(damaged)) {
    await writeFile(saltFile(info), text);
    const response = await call(info, controller, 'decisions.state');
    assert.equal(refusal(response), 'SENSITIVE_DECISION_JOURNAL_TAMPERED',
      `${why}: a damaged salt must refuse rather than report an empty state`);
    // ... and the answer carries no state at all, so it cannot be read as "nothing
    // is undecided here".
    assert.equal('result' in response && response.result !== undefined && response.ok, false);
    assert.equal(await exists(join(info.caseRoot, '04_审计与恢复', 'decision-v2-header.json')), false,
      `${why}: the refusal created a trail`);
  }
});

test('an absent salt with no trail answers the empty state, and creates nothing', async () => {
  const info = await makeCase('未决定案件');
  const controller = await makeController(info);
  const response = await call(info, controller, 'decisions.state');
  assert.equal(response.ok, true, JSON.stringify(response));
  const view = response.result;
  assert.equal(view.records.length, 0);
  assert.equal(view.entries.length, buildSensitiveReviewList(info.receipt).rows.length);
  assert.equal(view.entries.every((entry) => entry.state === 'undecided'), true);
  assert.equal(view.stats.readyToPublish, false, 'a case with undecided rows is not ready');
  assert.equal(view.stats.undecidedCount, view.entries.length);
  // The placeholder fingerprint is a name, not the salt this case will get: the
  // two must not be confusable, or "no salt yet" would read as "the salt".
  assert.notEqual(view.saltFingerprint, decisionSaltFingerprint(newReviewSaltRecord().saltHex));
  assert.equal(await exists(saltFile(info)), false, 'a read created the salt record');
});

test('a present salt is the one the state is folded under, and survives a restart', async () => {
  const info = await makeCase('有盐未决定案件');
  const record = newReviewSaltRecord();
  await writeFile(saltFile(info), reviewSaltText(record));
  const controller = await makeController(info);
  const first = await call(info, controller, 'decisions.state');
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.equal(first.result.saltFingerprint, decisionSaltFingerprint(record.saltHex));
  assert.equal(first.result.records.length, 0);

  // A second controller over the same case - all a restart has - gives the same
  // state, including the fingerprint the trail's records will be checked against.
  const restarted = await makeController(info);
  const again = await call(info, restarted, 'decisions.state');
  assert.equal(again.ok, true, JSON.stringify(again));
  assert.deepEqual(again.result, first.result);
});

test('review.list answers the receipt and names a filter that points nowhere', async () => {
  const info = await makeCase('清单案件');
  const controller = await makeController(info);
  const listed = await call(info, controller, 'review.list');
  assert.equal(listed.ok, true, JSON.stringify(listed));
  const view = listed.result;
  const expected = buildSensitiveReviewList(info.receipt);
  assert.equal(view.stats.rowCount, expected.rows.length);
  assert.equal(view.unconstrained, true);
  // Pending items are never hidden by a filter - the identity the whole task
  // rests on, read from the response rather than from the contract.
  assert.equal(view.stats.pendingHiddenCount, 0);
  assert.equal(view.rows.filter((row) => row.risk !== 'verified').length, view.stats.pendingCount);

  const narrowed = await call(info, controller, 'review.list',
    { selector: { documentIds: [info.mapping.p1] } });
  assert.equal(narrowed.ok, true, JSON.stringify(narrowed));
  assert.equal(narrowed.result.unconstrained, false);
  assert.equal(narrowed.result.rows.filter((row) => row.risk !== 'verified').length,
    narrowed.result.stats.pendingCount, 'a filter hid a pending item');

  // A selector naming a material this case does not have is refused rather than
  // answered with a shorter list.
  const nowhere = await call(info, controller, 'review.list',
    { selector: { documentIds: [randomUUID()] } });
  assert.equal(refusal(nowhere), 'SENSITIVE_REVIEW_FILTER_TARGET_UNKNOWN');
});

test('review.preview builds the panes from the case’s own documents', async () => {
  const info = await makeCase('预览案件');
  const controller = await makeController(info);
  for (const layout of SENSITIVE_PREVIEW_LAYOUT_NAMES) {
    const response = await call(info, controller, 'review.preview', { layout });
    assert.equal(response.ok, true, `${layout}: ${JSON.stringify(response)}`);
    const preview = response.result;
    assert.equal(preview.layout, layout);
    assert.equal(preview.panes.length, preview.columns);
    assert.equal(preview.documents.length, info.documents.length);
    assert.equal(preview.publishable, info.receipt.resolved);
    // The agent pane exists and is last, and the count of replaced characters is
    // recomputed here from the response's own source spans.  It counts the
    // *source* characters the draft no longer carries - not the tokens it carries
    // instead - so the two sums differ by construction, and a reader who swapped
    // them would get a plausible number that means something else.
    assert.equal(preview.panes.filter((pane) => pane.audience === 'agent').length, 1);
    assert.equal(preview.panes[preview.panes.length - 1].audience, 'agent');
    assert.equal(preview.stats.substitutedCharacterCount,
      preview.documents.reduce((total, document) => total + document.source.occurrences
        .reduce((sum, occurrence) => sum + (occurrence.end - occurrence.start), 0), 0));
    // ... and the two panes are one document with N characters replaced by M:
    // the source text is shorter than the draft by exactly the difference, which
    // pins the relationship between the three numbers the preview reports.
    const sum = (pick) => preview.documents.reduce((total, document) => total + pick(document), 0);
    const replaced = preview.stats.substitutedCharacterCount;
    const inserted = sum((document) => (document.agent?.spans ?? [])
      .reduce((total, span) => total + (span.end - span.start), 0));
    assert.equal(sum((document) => document.source.length) - sum((document) => document.agent?.length ?? 0),
      replaced - inserted);
  }
  // The request cannot name a single document: the projection answers for the
  // case (see the contract's note), and a field that could only be ignored would
  // let a lawyer ask about one document and be shown another.  The strict
  // envelope is what refuses it.
  const perDocument = await call(info, controller, 'review.preview', { documentId: randomUUID() });
  assert.equal(refusal(perDocument), 'INVALID_REQUEST');
});

test('an unwired review action is still refused at the door', async () => {
  const info = await makeCase('未接线动作');
  const controller = await makeController(info);
  // `review.decide` and `batch.apply` are in the channel's table and have no
  // request shape yet, so the contract refuses them as `INVALID_REQUEST` before
  // any handler is reached - and the case is untouched.
  for (const action of ['review.decide', 'batch.apply', 'manual.plan', 'region.render']) {
    const response = await call(info, controller, action);
    assert.equal(refusal(response), 'INVALID_REQUEST', action);
  }
  assert.equal(await exists(saltFile(info)), false);
});

import { z } from 'zod';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { buildSensitivePreview, sensitivePreviewSchema } from '../../desktop/shared/preview-contract.ts';
import { manualParagraphsOf, manualPlainOf } from '../../desktop/shared/manual-contract.ts';
import { sensitiveFindingSchema } from '../../desktop/shared/sensitive-contract.ts';
import { buildSensitiveReviewList, sensitiveReviewRowSchema } from '../../desktop/shared/review-contract.ts';
import { applyDecisions, appendDecision, newDecisionJournal } from '../../desktop/electron/review/decision-journal.ts';
import { decisionDocuments, decisionReceipt, decisionSalt, decisionActor, decisionAt } from './fixtures/decision-case.mjs';

const helperUrl = new URL('../../desktop/shared/unicode-text.ts', import.meta.url);
const sha = value => createHash('sha256').update(value).digest('hex');
function astralCase() {
  const documents = decisionDocuments().map(document => ({ ...document, text: '𠮷🙂' + document.text }));
  const receipt = decisionReceipt();
  function shift(value) {
    if (!value || typeof value !== 'object') return;
    if (Number.isInteger(value.start) && Number.isInteger(value.end)) { value.start += 2; value.end += 2; }
    for (const child of Object.values(value)) if (typeof child === 'object') shift(child);
  }
  shift(receipt);
  for (const bound of receipt.documents) {
    const text = documents.find(document => document.documentId === bound.documentId).text;
    bound.textLength = Array.from(text).length;
    bound.textSha256 = sha(text);
  }
  return { documents, receipt };
}

test('Unicode helpers accept full scalar values and reject every lone surrogate boundary', async () => {
  assert.ok(existsSync(helperUrl), 'shared Unicode scalar helpers must exist');
  const { unicodeCodePoints, unicodeCodePointLength } = await import(helperUrl);
  assert.deepEqual(unicodeCodePoints('甲𠮷🙂\n乙'), ['甲', '𠮷', '🙂', '\n', '乙']);
  assert.equal(unicodeCodePointLength('甲𠮷🙂\n乙'), 5);
  assert.equal(unicodeCodePointLength(''), 0);
  for (const text of ['\uD800', '\uDBFF', '\uDC00', '\uDFFF', '甲\uD800乙', '\uD800\uD800', '\uDC00\uD800']) {
    assert.throws(() => unicodeCodePoints(text), TypeError);
    assert.throws(() => unicodeCodePointLength(text), TypeError);
  }
});

test('preview preserves astral prefixes and code-point spans in both panes', () => {
  const original = buildSensitivePreview(decisionDocuments(), decisionReceipt());
  const { documents, receipt } = astralCase();
  const actual = buildSensitivePreview(documents, receipt);
  assert.equal(actual.publishable, original.publishable);
  for (const [index, document] of actual.documents.entries()) {
    const before = original.documents[index];
    assert.equal(document.source.text, '𠮷🙂' + before.source.text);
    assert.equal(document.source.length, before.source.length + 2);
    assert.equal(document.agent.text, '𠮷🙂' + before.agent.text);
    assert.equal(document.agent.length, before.agent.length + 2);
    assert.deepEqual(document.source.occurrences.map(row => [row.start, row.end]),
      before.source.occurrences.map(row => [row.start + 2, row.end + 2]));
    assert.deepEqual(document.agent.spans.map(row => [row.start, row.end]),
      before.agent.spans.map(row => [row.start + 2, row.end + 2]));
  }
  assert.equal(sensitivePreviewSchema.safeParse(actual).success, true);
});

test('preview still refuses stale hashes, fabricated spans and lone surrogate text', () => {
  const { documents, receipt } = astralCase();
  const stale = structuredClone(receipt);
  stale.documents[0].textSha256 = '0'.repeat(64);
  assert.throws(() => buildSensitivePreview(documents, stale));
  const badSpan = structuredClone(receipt);
  badSpan.documents.find(document => document.findings.length).findings[0].start += 1;
  assert.throws(() => buildSensitivePreview(documents, badSpan));
  const malformed = structuredClone(documents);
  malformed[0].text = '\uD800' + malformed[0].text;
  assert.throws(() => buildSensitivePreview(malformed, receipt));
});

test('manual paragraph maps and removals use code-point coordinates after astral characters', () => {
  assert.deepEqual(manualParagraphsOf('𠮷甲\n🙂乙'), [
    { index: 0, textStart: 0, length: 2 }, { index: 1, textStart: 3, length: 2 },
  ]);
  assert.equal(manualPlainOf('𠮷甲乙\n🙂甲', [{ start: 2, end: 3 }]), '𠮷甲\n🙂甲');
  assert.throws(() => manualParagraphsOf('甲\uD800乙'));
  assert.throws(() => manualPlainOf('甲\uDC00乙', []));
  assert.throws(() => manualPlainOf('𠮷甲', [{ start: 0, end: 3 }]));
});

test('finding and review schemas count astral values and 24-scalar contexts without widening limits', () => {
  const receipt = decisionReceipt();
  const finding = structuredClone(receipt.documents.flatMap(document => document.findings)[0]);
  delete finding.entityId; delete finding.mentionId;
  finding.text = '𠮷川'; finding.length = 2; finding.end = finding.start + 2;
  finding.contextBefore = '𠮷'.repeat(24); finding.contextAfter = '🙂'.repeat(24);
  assert.equal(sensitiveFindingSchema.safeParse(finding).success, true);
  assert.equal(sensitiveFindingSchema.safeParse({ ...finding, contextBefore: '𠮷'.repeat(25) }).success, false);
  assert.equal(sensitiveFindingSchema.safeParse({ ...finding, text: '\uD800川' }).success, false);
  const row = structuredClone(buildSensitiveReviewList(receipt).rows[0]);
  Object.assign(row, { text: finding.text, length: 2, end: row.start + 2,
    contextBefore: finding.contextBefore, contextAfter: finding.contextAfter });
  assert.equal(sensitiveReviewRowSchema.safeParse(row).success, true);
  assert.equal(sensitiveReviewRowSchema.safeParse({ ...row, contextAfter: '🙂'.repeat(25) }).success, false);
  assert.equal(sensitiveReviewRowSchema.safeParse({ ...row, text: '川\uDFFF' }).success, false);
});

test('decision drafts apply canonical code-point spans without removing astral prefixes', () => {
  const { documents, receipt } = astralCase();
  const listing = buildSensitiveReviewList(receipt);
  let journal = newDecisionJournal(listing.resolutionVersion, decisionSalt);
  for (const row of listing.rows) journal = appendDecision(journal, listing, decisionSalt,
    { rowId: row.rowId, kind: 'confirm', actor: decisionActor, at: decisionAt });
  const draft = applyDecisions(documents, listing, journal, decisionSalt);
  assert.equal(draft.state, 'ready');
  const preview = buildSensitivePreview(documents, receipt);
  for (const document of draft.documents) {
    assert.equal(document.text, preview.documents.find(item => item.documentId === document.documentId).agent.text);
    assert.equal(document.length, Array.from(document.text).length);
    assert.ok(document.text.startsWith('𠮷🙂'));
  }
  const malformed = structuredClone(documents); malformed[0].text += '\uDFFF';
  assert.throws(() => applyDecisions(malformed, listing, journal, decisionSalt));
});

test('scalar schema preserves JSON Schema code-point limits and returns validation failures', async () => {
  const { unicodeScalarTextSchema } = await import(helperUrl);
  const schema = unicodeScalarTextSchema(1, 2);
  assert.equal(schema.safeParse('𠮷🙂').success, true);
  for (const text of ['', '𠮷🙂甲', '\uD800']) assert.equal(schema.safeParse(text).success, false);
  const json = z.toJSONSchema(schema);
  assert.equal(json.minLength, 1); assert.equal(json.maxLength, 2);
});

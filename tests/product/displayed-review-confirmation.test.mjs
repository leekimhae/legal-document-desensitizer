import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { casePayloadDigest } from '../../desktop/shared/case-digest.ts';
import { buildSensitivePreview } from '../../desktop/shared/preview-contract.ts';
import { readinessPreviewDigest } from '../../desktop/shared/review-readiness-contract.ts';
import { confirmDisplayedReview } from '../../desktop/renderer/src/confirm-displayed-review.ts';
import { previewClearedDocuments } from './fixtures/preview-case.mjs';

const resolution = JSON.parse(await readFile(new URL('./fixtures/preview-cleared-receipt.json', import.meta.url)));
const preview = buildSensitivePreview(previewClearedDocuments, resolution);
const sha = value => value.repeat(64);
const shown = { preview, resolution, snapshot: { decision: { keep: ['one'] } }, manual: { rules: [] } };
const basePlan = { finalRegionVersion: 'sensitive-final-regions-v1', resolutionVersion: resolution.resolutionVersion,
  resolutionDigest: await casePayloadDigest(resolution), decisionDigest: await casePayloadDigest(shown.snapshot.decision),
  manualDigest: await casePayloadDigest(shown.manual), contextDigest: sha('a'), sourceDigest: sha('b'),
  planDigest: sha('e'), publishable: true, blockers: [], fill: [0, 0, 0, 255],
  materials: [{ documentId: 'p1', pages: [{ page: 1, width: 10, height: 10, imageSha256: sha('1'), boxes: [] }] }] };
const expected = await readinessPreviewDigest(preview, basePlan.contextDigest);
const image = { planDigest: basePlan.planDigest, contextDigest: basePlan.contextDigest,
  renderDigest: sha('c'), pages: [{ documentId: 'p1', page: 1, width: 10, height: 10,
    sourceSha256: sha('1'), sha256: sha('2'), bytes: 30, boxCount: 0, boxPixelCount: 0,
    changedPixelCount: 0, filledPixelCount: 0, outsideChangedPixelCount: 0,
    inputPixelSha256: sha('3'), outputPixelSha256: sha('3'), reencoded: false }] };

function simulate({ plan = basePlan, imageExists = false, active = () => true,
  readDigest = expected, inspectedPreviewDigest, afterConfirm = [], failConfirmation = false } = {}) {
  const calls = [];
  let committed = false;
  const run = () => confirmDisplayedReview(shown, {
    isCurrent: active,
    inspectedPreviewDigest,
    clientToken: () => crypto.randomUUID(),
    ask: async (action, fields) => {
      calls.push(action);
      switch (action) {
        case 'region.final-plan': return plan;
        case 'review.readiness': {
          assert.equal(fields.expectedPreviewDigest, expected);
          const blockers = committed ? afterConfirm : ['PREVIEW_NOT_CONFIRMED', ...(imageExists ? [] : ['IMAGE_NOT_RENDERED'])];
          return { ready: blockers.length === 0, previewDigest: readDigest, contextDigest: sha('d'),
            renderDigest: imageExists ? image.renderDigest : null, blockers };
        }
        case 'region.render':
          assert.equal(fields.planDigest, plan.planDigest);
          imageExists = true;
          return image;
        case 'review.confirm-preview':
          assert.equal(fields.expectedPreviewDigest, expected);
          if (failConfirmation) throw Error('SENSITIVE_REVIEW_CONTEXT_STALE');
          committed = true;
          return { previewDigest: expected, contextDigest: sha('d'), renderDigest: image.renderDigest };
        default: assert.fail(action);
      }
    },
  });
  return { calls, run };
}

test('one explicit click renders missing pages using the displayed decisions, confirms and checks the actual gate', async () => {
  const { run, calls } = simulate();
  assert.equal((await run()).readiness.ready, true);
  assert.deepEqual(calls, ['region.final-plan', 'review.readiness', 'region.render', 'review.confirm-preview', 'review.readiness']);
});

test('the current verified image is reused and a blocked final reading stays blocked', async () => {
  const { run, calls } = simulate({ imageExists: true, afterConfirm: ['PREVIEW_STALE'] });
  assert.equal((await run()).readiness.ready, false);
  assert.ok(!calls.includes('region.render'));
});

test('text materials confirm the displayed digest in one click without generating a page image', async () => {
  const { run, calls } = simulate({ plan: { ...basePlan, materials: [] }, imageExists: true });
  assert.equal((await run()).readiness.ready, true);
  assert.deepEqual(calls, ['region.final-plan', 'review.readiness', 'review.confirm-preview', 'review.readiness']);
});

test('a change in any displayed input stops before writing or silently approving a new version', async () => {
  for (const field of ['decisionDigest', 'resolutionDigest', 'manualDigest']) {
    const { run, calls } = simulate({ plan: { ...basePlan, [field]: sha('0') } });
    await assert.rejects(run, /重新读取|刷新/);
    assert.deepEqual(calls, ['region.final-plan']);
  }
  const { run, calls } = simulate({ readDigest: sha('0') });
  await assert.rejects(run, /重新读取|刷新/);
  assert.deepEqual(calls, ['region.final-plan', 'review.readiness']);
  const inspector = simulate({ inspectedPreviewDigest: sha('f') });
  await assert.rejects(inspector.run, /刷新/);
  assert.deepEqual(inspector.calls, ['region.final-plan']);
});

test('a changed workspace or screen cannot send a later write, and confirmation refusals are propagated', async () => {
  const first = simulate({ active: () => !first.calls.includes('region.render') });
  await assert.rejects(first.run);
  assert.ok(!first.calls.includes('review.confirm-preview'));
  const second = simulate({ failConfirmation: true });
  await assert.rejects(second.run, /SENSITIVE_REVIEW_CONTEXT_STALE/);
  assert.equal(second.calls.at(-1), 'review.confirm-preview');
});

import { casePayloadDigest } from '../../shared/case-digest.ts';
import { finalRegionPlanSchema } from '../../shared/final-region-contract.ts';
import { regionRenderResultSchema } from '../../shared/region-render-contract.ts';
import { previewConfirmationSchema, readinessPreviewDigest, reviewReadinessSchema } from '../../shared/review-readiness-contract.ts';
import type { ReviewComparisonData } from './CaseReviewActionsPanel';

type Step = 'region.final-plan' | 'region.render' | 'review.confirm-preview' | 'review.readiness';
type Write = Extract<Step, 'region.render' | 'review.confirm-preview'>;
const stale = '材料或复核决定已变化，请刷新对照后再确认。';

/** The text preview binds the scanned occurrences. The final plan separately
 * binds decisions, aliases and manual replacements. All must match the screen. */
export async function confirmDisplayedReview(displayed: ReviewComparisonData, io: {
  ask: (action: Step, fields?: Record<string, string>) => Promise<unknown>;
  isCurrent: () => boolean;
  clientToken: (action: Write, input: string) => string;
  inspectedPreviewDigest?: string;
}) {
  function checkScreen() {
    if (!io.isCurrent()) throw new Error(stale);
  }
  async function ask(step: Step, fields?: Record<string, string>) {
    checkScreen();
    const result = await io.ask(step, fields);
    checkScreen();
    return result;
  }
  const plan = finalRegionPlanSchema.parse(await ask('region.final-plan'));
  const [decision, manual, resolution, expectedPreviewDigest] = await Promise.all([
    casePayloadDigest(displayed.snapshot.decision), casePayloadDigest(displayed.manual),
    casePayloadDigest(displayed.resolution), readinessPreviewDigest(displayed.preview, plan.contextDigest),
  ]);
  if (decision !== plan.decisionDigest || manual !== plan.manualDigest || resolution !== plan.resolutionDigest)
    throw new Error(stale);
  if (io.inspectedPreviewDigest && expectedPreviewDigest !== io.inspectedPreviewDigest) throw new Error(stale);
  const check = async () => reviewReadinessSchema.parse(await ask('review.readiness', { expectedPreviewDigest }));
  const before = await check();
  if (before.previewDigest !== expectedPreviewDigest) throw new Error(stale);
  const imageMissing = before.blockers.includes('IMAGE_NOT_RENDERED') || before.blockers.includes('IMAGE_STALE');
  // PREVIEW_STALE can describe the older stored witness too. Main just compared
  // this screen's expected digest above, so the click can replace that witness.
  if (!plan.publishable || before.blockers.some(blocker =>
    !['PREVIEW_STALE', 'PREVIEW_NOT_CONFIRMED', 'IMAGE_NOT_RENDERED', 'IMAGE_STALE'].includes(blocker))) {
    if (before.ready) throw new Error(stale);
    return { plan, image: null, readiness: before };
  }
  const image = imageMissing ? regionRenderResultSchema.parse(await ask('region.render', {
    planDigest: plan.planDigest, clientToken: io.clientToken('region.render', plan.planDigest),
  })) : null;
  if (image && (image.planDigest !== plan.planDigest || image.contextDigest !== plan.contextDigest))
    throw new Error(stale);
  const renderDigest = image?.renderDigest ?? before.renderDigest;
  if (!renderDigest) throw new Error('安全图片尚未准备好，请重新确认。');
  const witness = previewConfirmationSchema.parse(await ask('review.confirm-preview', {
    expectedPreviewDigest, clientToken: io.clientToken('review.confirm-preview', expectedPreviewDigest + renderDigest),
  }));
  if (witness.previewDigest !== expectedPreviewDigest || witness.renderDigest !== renderDigest) throw new Error(stale);
  const readiness = await check();
  if (readiness.ready && (readiness.previewDigest !== witness.previewDigest
    || readiness.contextDigest !== witness.contextDigest || readiness.renderDigest !== witness.renderDigest))
    throw new Error(stale);
  return { plan, image, readiness };
}

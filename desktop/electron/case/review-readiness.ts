import { REVIEW_READINESS_BLOCKERS, reviewReadinessSchema,
  type PreviewConfirmation, type ReadinessFacts, type ReviewReadiness,
} from '../../shared/review-readiness-contract.ts';

/** Public readiness needs a verified committed lawyer confirmation. Echoing a
 * freshly read digest is only a freshness check, never evidence of that click.
 * The internal confirmation preflight deliberately does not use this gate. */
export function bindCommittedPreview(reading: ReviewReadiness,
  witness: PreviewConfirmation | null): ReviewReadiness {
  const present = new Set(reading.blockers);
  if (witness === null) present.add('PREVIEW_NOT_CONFIRMED');
  else if (witness.previewDigest !== reading.previewDigest
    || witness.contextDigest !== reading.contextDigest
    || witness.renderDigest !== reading.renderDigest) present.add('PREVIEW_STALE');
  const blockers = REVIEW_READINESS_BLOCKERS.filter((blocker) => present.has(blocker));
  return reviewReadinessSchema.parse({ ...reading, ready: blockers.length === 0, blockers });
}

/** Only recoverable incompleteness becomes a readiness blocker. A damaged
 * ledger, decision trail or image manifest must continue to raise its own
 * refusal so an untrusted case cannot look merely unfinished. */
export function readinessSourceProblem(code: string | null): ReadinessFacts['sourceProblem'] {
  switch (code) {
    case 'SENSITIVE_POLICY_STALE': return 'POLICY_SCAN_STALE';
    case 'SENSITIVE_RESCAN_REVIEW_HISTORY':
    case 'SENSITIVE_RESOLUTION_STALE':
    case 'SENSITIVE_REGION_REGION_STALE': return 'SCAN_RESOLUTION_STALE';
    case 'SENSITIVE_REGION_SOURCE_UNAVAILABLE':
    case 'SENSITIVE_REGION_TEXT_MISMATCH': return 'OCR_SOURCE_CHANGED';
    case 'SENSITIVE_REGION_SPAN_SPLIT': return 'MANUAL_SPAN_SPLIT';
    default: return null;
  }
}

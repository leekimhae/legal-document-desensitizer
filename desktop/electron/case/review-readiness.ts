import type { ReadinessFacts } from '../../shared/review-readiness-contract.ts';

/** Only recoverable incompleteness becomes a readiness blocker. A damaged
 * ledger, decision trail or image manifest must continue to raise its own
 * refusal so an untrusted case cannot look merely unfinished. */
export function readinessSourceProblem(code: string | null): ReadinessFacts['sourceProblem'] {
  switch (code) {
    case 'SENSITIVE_POLICY_STALE': return 'POLICY_SCAN_STALE';
    case 'SENSITIVE_RESOLUTION_STALE':
    case 'SENSITIVE_REGION_REGION_STALE': return 'SCAN_RESOLUTION_STALE';
    case 'SENSITIVE_REGION_SOURCE_UNAVAILABLE':
    case 'SENSITIVE_REGION_TEXT_MISMATCH': return 'OCR_SOURCE_CHANGED';
    case 'SENSITIVE_REGION_SPAN_SPLIT': return 'MANUAL_SPAN_SPLIT';
    default: return null;
  }
}

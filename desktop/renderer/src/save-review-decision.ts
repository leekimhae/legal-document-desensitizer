import { matchesCaseResponse, type CaseRequest, type CaseResponse } from '../../shared/case-contract.ts';
import { sensitiveDecisionViewSchema } from '../../shared/decision-contract.ts';

type DecisionRequest = Extract<CaseRequest, { action: 'review.decide' }>;

/** Only the transport envelope changes on recovery. Main can resume the same
 * journal append or return its saved result using the original client token. */
export async function saveReviewDecision(request: DecisionRequest,
  send: (input: DecisionRequest) => Promise<CaseResponse>, isCurrent: () => boolean) {
  let input = request;
  for (let attempt = 0; ; attempt++) {
    if (!isCurrent()) throw new Error('案件已切换，请重新读取。');
    let answer: CaseResponse;
    try { answer = await send(input); }
    catch (error) {
      if (attempt) throw error;
      input = { ...request, requestId: crypto.randomUUID() };
      continue;
    }
    if (!isCurrent()) throw new Error('案件已切换，请重新读取。');
    if (!matchesCaseResponse(input, answer)) throw new Error('应答与请求不一致（INVALID_RESPONSE）');
    if (answer.ok) return sensitiveDecisionViewSchema.parse(answer.result);
    if (attempt || !['TRANSPORT_ERROR', 'INTERNAL_ERROR', 'IDEMPOTENCY_INDETERMINATE',
      'SENSITIVE_DECISION_JOURNAL_TAMPERED'].includes(answer.error.code))
      throw new Error(`${answer.error.message}（${answer.error.code}）`);
    input = { ...request, requestId: crypto.randomUUID() };
  }
}

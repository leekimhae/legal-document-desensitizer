import { matchesCaseResponse, type CaseRequest, type CaseResponse } from '../../shared/case-contract.ts';
import { sensitiveDecisionViewSchema } from '../../shared/decision-contract.ts';

type DecisionRequest = Extract<CaseRequest, { action: 'review.decide' }>;
type ManualApplyRequest = Extract<CaseRequest, { action: 'manual.apply' }>;

/** Only the transport envelope changes on recovery. Main can resume the same
 * journal append or return its saved result using the original client token. */
export async function sendReviewWrite<T extends DecisionRequest | ManualApplyRequest>(request: T,
  send: (input: T) => Promise<CaseResponse>, isCurrent: () => boolean): Promise<CaseResponse> {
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
    if (answer.ok || attempt || !['TRANSPORT_ERROR', 'INTERNAL_ERROR', 'IDEMPOTENCY_INDETERMINATE',
      'SENSITIVE_DECISION_JOURNAL_TAMPERED'].includes(answer.error.code)) return answer;
    input = { ...request, requestId: crypto.randomUUID() };
  }
}

export async function saveReviewDecision(request: DecisionRequest,
  send: (input: DecisionRequest) => Promise<CaseResponse>, isCurrent: () => boolean) {
  const answer = await sendReviewWrite(request, send, isCurrent);
  if (!answer.ok) throw new Error(`${answer.error.message}（${answer.error.code}）`);
  return sensitiveDecisionViewSchema.parse(answer.result);
}

import { caseFailure, matchesCaseResponse, type CaseRequest, type CaseResponse } from '../../shared/case-contract.ts';

/** Only idempotent reads use this retry. A BUSY envelope has already been
 * consumed by Main, so each attempt needs a fresh requestId. */
export async function readCaseAction(request: CaseRequest,
  send: (input: CaseRequest) => Promise<CaseResponse>, options: {
    retries?: number; retryMs?: number; isCurrent?: () => boolean;
  } = {}): Promise<CaseResponse> {
  const retries = options.retries ?? 6;
  const retryMs = options.retryMs ?? 250;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (options.isCurrent && !options.isCurrent()) throw new Error('案件已切换，请重新读取。');
    const current = attempt ? { ...request, requestId: crypto.randomUUID() } as CaseRequest : request;
    const answer = await send(current);
    if (options.isCurrent && !options.isCurrent()) throw new Error('案件已切换，请重新读取。');
    if (!matchesCaseResponse(current, answer)) return caseFailure(current.requestId, 'INVALID_RESPONSE');
    if (answer.ok || answer.error.code !== 'BUSY' || attempt === retries) return answer;
    await new Promise((done) => setTimeout(done, retryMs * (attempt + 1)));
  }
  throw new Error('不可达的读取状态');
}

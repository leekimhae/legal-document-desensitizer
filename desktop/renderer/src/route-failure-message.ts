import type { ParsingBatchSnapshot } from '../../shared/parsing-batch-contract.ts';
import type { RouteSummary } from '../../shared/routing-contract.ts';
import { routeEngineLabel } from '../../shared/route-engine-label.ts';
import { workspaceMessages, type WorkspaceErrorCode } from '../../shared/workspace-contract.ts';

type Attempt = RouteSummary['attempts'][number];

const handoffMessage = '未取得文字，仍需 OCR';
export const parsingErrorMessage = (code: WorkspaceErrorCode) => code === 'MARKITDOWN_RUNTIME_INTEGRITY' ? '旧版解析环境校验失败。' : `${workspaceMessages[code]}（${code}）`;
const requiresOcr = (attempt: Attempt | undefined) => attempt?.engine === 'markitdown'
  && attempt.status === 'quality-rejected' && attempt.errorCode === 'INVALID_RESPONSE';
export const displayPdfReason = (reason:string) => reason==='MARKITDOWN_FAILED'?'旧版解析失败':reason;
function withReasons(reasons: string[], fallback: boolean): string {
  const message = `${fallback ? '回退' : ''}${handoffMessage}`;
  return reasons.length ? `${message}（${reasons.map(displayPdfReason).join('、')}）` : message;
}

export function attemptErrorMessage(attempt: Attempt, fallback = false): string {
  if (requiresOcr(attempt)) return withReasons(attempt.reasons ?? [], fallback);
  return attempt.errorCode ? parsingErrorMessage(attempt.errorCode) : '';
}

export function routeErrorMessage(route: RouteSummary): string {
  if (!route.errorCode) return '';
  const last = route.attempts.at(-1);
  if (route.status !== 'failed' || route.errorCode !== 'INVALID_RESPONSE' || !requiresOcr(last)) {
    return parsingErrorMessage(route.errorCode);
  }
  const message = withReasons(last?.reasons ?? route.sample?.reasons ?? [], route.attempts.length > 1);
  const original = route.attempts.find(attempt => attempt.engine === 'mineru' && attempt.status === 'failed' && attempt.errorCode);
  return original?.errorCode ? `${message}；首次 ${routeEngineLabel(original.engine,original.engineVersion)} 错误：${parsingErrorMessage(original.errorCode)}` : message;
}

export function batchErrorMessage(batch: ParsingBatchSnapshot): string {
  const code = batch.errorCode;
  if (!code) return '';
  const failures = batch.items.filter(item => item.state === 'failed' && item.errorCode === code);
  if (!failures.length) return parsingErrorMessage(code);
  const messages = failures.map(item => item.route ? routeErrorMessage(item.route) : parsingErrorMessage(code));
  return [...new Set(messages)].join('；');
}

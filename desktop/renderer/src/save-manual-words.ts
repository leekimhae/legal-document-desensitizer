import type { CaseBridge, CaseResponse } from '../../shared/case-contract.ts';
import { sensitiveManualDraftSchema, sensitiveManualPlanSchema, type SensitiveManualDraft } from '../../shared/manual-contract.ts';
import { readCaseAction } from './case-read-retry.ts';
import type { ManualAnchor } from './manual-selection.ts';
import { locateManualWord, type PendingWord } from './manual-word-list.ts';
import type { ComparisonDocument } from './review-comparison-model.ts';
import { sendReviewWrite } from './save-review-decision.ts';

export type AddManualWordsResult = { anchor: ManualAnchor | null; succeededTexts: string[] };
export type AddManualWords = (items: PendingWord[], token: string | null, documents: ComparisonDocument[]) => Promise<AddManualWordsResult>;

// These are definitive refusals of this word. A transport or journal error
// during apply can mean that the record was already committed.
const wordRefusals = new Set(['SENSITIVE_MANUAL_SELECTION_INVALID', 'SENSITIVE_MANUAL_TOKEN_INVALID',
  'SENSITIVE_MANUAL_TOKEN_TAKEN', 'SENSITIVE_MANUAL_ENTITY_PARTIAL', 'SENSITIVE_MANUAL_RULE_OVERLAP',
  'SENSITIVE_MANUAL_HITS_OVERLAP', 'SENSITIVE_MANUAL_RULE_STALE']);
class WordRefusal extends Error {}
function payload(answer: CaseResponse) {
  if (answer.ok) return answer.result;
  const { code, message } = answer.error;
  if (wordRefusals.has(code)) throw new WordRefusal(`${message}（${code}）`);
  throw new Error(`${message}（${code}）`);
}

export async function saveManualWords(items: PendingWord[], token: string | null,
  { workspaceId, actor, documents, send, isCurrent }: { workspaceId: string; actor: string; documents: ComparisonDocument[];
    send: CaseBridge['request']; isCurrent: () => boolean }) {
  const batch = items.length > 1;
  const envelope = () => ({ protocolVersion: 1 as const, workspaceId, requestId: crypto.randomUUID() });
  const aliases = new Set<string>();
  const succeededTexts: string[] = [];
  const skipped: string[] = [];
  let interruption = '', singleMessage = '', hitCount = 0, readBack = false, writeAttempted = false;
  let draft: SensitiveManualDraft | null = null;
  let firstAdded: ManualAnchor | null = null;
  for (const [index, entry] of items.entries()) {
    if (!isCurrent()) throw new Error('案件已切换，请重新读取。');
    const item = locateManualWord(entry, documents, draft);
    if ('reason' in item) {
      skipped.push(`「${item.text}」${item.reason}`);
      continue;
    }
    const { anchor, categoryId } = item;
    const fields = { documentId: anchor.documentId, start: anchor.start, end: anchor.end,
      categoryId, token: batch ? null : token, scope: 'every-unmarked' as const };
    let applying = false;
    try {
      const planned = await readCaseAction({ ...envelope(), ...fields, action: 'manual.plan' }, send, { isCurrent });
      const plan = sensitiveManualPlanSchema.parse(payload(planned));
      if (plan.selection.documentId !== anchor.documentId || plan.selection.start !== anchor.start ||
          plan.selection.end !== anchor.end || plan.selection.text !== anchor.text || plan.scope !== fields.scope ||
          plan.token.categoryId !== categoryId || (fields.token !== null && fields.token !== plan.token.effective) || plan.subsumed.length)
        throw new WordRefusal('材料或选区已变化，请刷新后重新选择。');
      if (aliases.has(plan.token.effective)) throw new WordRefusal('自动代称与本批其他词冲突。');
      applying = writeAttempted = true;
      const applied = await sendReviewWrite({ ...envelope(), ...fields, action: 'manual.apply', scopeDigest: plan.planDigest,
        actor, clientToken: crypto.randomUUID() }, send, isCurrent);
      const next = sensitiveManualDraftSchema.parse(payload(applied));
      if (!next.rules.some(rule => rule.inForce && rule.documentId === anchor.documentId && rule.start === anchor.start &&
        rule.end === anchor.end && rule.scope === fields.scope && rule.categoryId === categoryId &&
        rule.token === plan.token.effective && rule.hitCount === plan.hitCount)) throw new Error('保存回执与选区不一致。');
      draft = next;
      firstAdded ??= anchor;
      aliases.add(plan.token.effective);
      succeededTexts.push(entry.text);
      hitCount += plan.hitCount;
      singleMessage = `已添加到脱敏，${plan.affectedMaterialCount} 份材料共 ${plan.hitCount} 处使用 ${plan.token.effective}。`;
    } catch (cause) {
      if (!isCurrent()) throw new Error('案件已切换，请重新读取。');
      const reason = cause instanceof Error ? cause.message : '操作失败，请刷新后再试。';
      if (cause instanceof WordRefusal) {
        skipped.push(`「${item.text}」${reason}`);
        continue;
      }
      readBack = true;
      interruption = `「${item.text}」${applying ? '保存结果待核实' : '未提交'}（${reason}）。`;
      const remaining = items.slice(index + 1).map(entry => `「${entry.text}」`);
      if (remaining.length) interruption += `${remaining.join('、')}未提交。`;
      break;
    }
  }
  const summary = batch ? `已批量添加 ${aliases.size} 项，共命中 ${hitCount} 处。` : singleMessage;
  const reasons = skipped.length ? `${batch ? `跳过 ${skipped.length} 项：` : ''}${skipped.join('；')}` : '';
  return { firstAdded, succeededTexts, draft, message: [summary, reasons, interruption].filter(Boolean).join(' '), readBack, writeAttempted };
}

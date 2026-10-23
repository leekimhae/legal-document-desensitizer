// The synthetic case the side-by-side preview is measured on (T06.2).
//
// Two cases, because the task has two halves and one case cannot carry both.
//
// `previewClearedDocuments` is a case the engine can finish: every occurrence
// has an entity, the resolution is `resolved: true`, and therefore the Agent
// pane has something true to show.  It is the case where "the two panes locate
// the same occurrence" is a claim with content.
//
// `previewBlockedDocuments` is a case the engine cannot finish - one name no
// identifier speaks for - so the Agent pane has *nothing* it may show: the
// draft it would have displayed still carries that name, and a pane labelled
// "Agent" holding a raw name is exactly the confusion this task exists to
// prevent.  The case is reused from T06.1 (see `findings-case.mjs`) and only the
// documents are restated here, so the two boards measure the same refusal.
//
// The documents are long on purpose.  A preview that never scrolls cannot
// demonstrate synchronised *locating*: with everything on screen, "both panes
// show the occurrence" is true of every implementation, including one that does
// nothing when the lawyer picks a row.  The padding is ordinary prose with no
// digits, so it cannot produce findings of its own and the occurrence list below
// is the engine's whole output for these files.
const pad = (paragraphs) => paragraphs.join('');

// Printed once per document so a reader can see the padding is not evidence.
const PARAGRAPHS = [
  '本院经审理查明，上述事实有当事人陈述、书证、证人证言以及本院调取的往来记录在卷佐证，足以认定。',
  '对于双方争议的焦点，本院认为应当结合交易背景、履行过程与行业惯例综合判断，不能仅凭单一环节推定全貌。',
  '当事人对自己提出的主张负有举证责任，未能提供证据或者证据不足以证明其事实主张的，由负有举证证明责任的当事人承担不利后果。',
  '本院在审理过程中已充分听取双方意见，对双方提交的全部材料逐项进行了审查，并在庭审笔录中如实记载。',
  '综上，依照相关法律规定，判决如下：一、被告应于本判决生效之日起十日内履行相应义务；二、驳回原告的其他诉讼请求。',
  '如不服本判决，可以在判决书送达之日起十五日内向本院递交上诉状，并按对方当事人的人数提出副本，上诉于上级人民法院。',
  '本件与原本核对无异。书记员核对后装订归卷，卷宗材料齐备，送达回证已经归档留存。',
];
// The padding is repeated *and* one occurrence is parked at the tail of every
// document.  Both halves matter for the same reason: a preview can only
// demonstrate synchronised locating against text that is taller than its column,
// with something to find near the far end of it.  With everything on screen -
// or with every occurrence in the opening line - "both panes show the picked
// occurrence" would be true of an implementation that did nothing at all.
const PADDING = pad([...PARAGRAPHS, ...PARAGRAPHS, ...PARAGRAPHS]);

export const previewClearedDocuments = [
  { documentId: 'p1', text: '被告人张三，身份证号 110101198503050039。' + PADDING + '另查明，被告人联系电话 13800138000。' },
  { documentId: 'p2', text: '被害人张三，身份证号为 110101198503050039。' + PADDING + '涉案账户 6222020200001234562 已于当日冻结。' },
  { documentId: 'p3', text: '证人李四，身份证号 110101199003070011。' + PADDING + '联系方式 lisi@example.com 已经核对。' },
];

export const previewClearedCaseId = 'preview-cleared';

// The same three documents T06.1 uses: two names anchored by an identifier, and
// one occurrence that no identifier speaks for, which is what keeps the case
// from resolving.
export const previewBlockedDocuments = [
  { documentId: 'b1', text: '被告人张三，身份证号 110101198503050039。' + PADDING },
  { documentId: 'b2', text: '被害人张三，身份证号为 110101199003070011。' + PADDING },
  { documentId: 'b3', text: '另有证人张三到庭陈述。' + PADDING },
];

export const previewBlockedCaseId = 'preview-blocked';

// Labels stand in for file names: the P05 receipt carries document ids only, so
// the preview would otherwise show bare identifiers.
export const previewDocumentNames = {
  p1: '起诉书（合成）', p2: '被害人陈述（合成）', p3: '证人证言（合成）',
  b1: '被告人供述（合成）', b2: '被害人陈述（合成）', b3: '证人证言（合成）',
};

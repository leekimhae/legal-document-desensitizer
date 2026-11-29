// T06.1 acceptance: the lawyer's findings list - filterable by risk, by file and
// by entity type, and unable to hide anything that still awaits a decision.
//
// Why this is a separate artefact from `artifacts/T05.4/`.  That one answers
// "which occurrences are one entity".  This one answers what the workbench puts
// on the screen, and the claim that matters here is a *negative* one: there is no
// combination of filter boxes a lawyer can tick that removes a row the engine
// could not vouch for.  A negative claim about every selector needs enumeration,
// not an example, which is why the harness sweeps them.
//
// Four grading rules are inherited and are not negotiable here:
//
// * `status` is aggregated from the checks and is never written by hand;
// * an expectation is bound to the object under test.  The sweeps are compared
//   against an oracle written from the specification inside the harness, never
//   against the implementation's own counters - a checker that asked the code
//   "how many rows did you hide?" would receive the answer the code wanted to
//   give, which is exactly what a mutation probe demonstrates below;
// * the TypeScript mirror is measured against the Python engine's real output on
//   the *same* receipts and the *same* selectors, in both directions (lists and
//   views, including the refusal codes), so "mirror" is a measured claim;
// * the artefact carries counts, fingerprints and check ids, never the synthetic
//   strings or an absolute path.
//
// The mutation phase is the falsification half.  Each mutation is a named edit to
// the engine, and each declares beforehand *which* checks must be the ones that
// catch it: a mutation caught by an unrelated check is reported as a mismatch
// rather than as a pass, and the no-op control must be caught by nothing.  The
// engine is restored and re-swept green before the artefact is written, because
// an acceptance that leaves a red artefact behind leaves a reader unable to tell
// its own tampering from a real defect.
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { applySensitiveReviewFilter, buildSensitiveReviewList,
  SENSITIVE_REVIEW_PENDING_RISKS, SENSITIVE_REVIEW_RISKS,
  sensitiveReviewContract, sensitiveReviewContractSchema, sensitiveReviewCodeSchema,
  sensitiveReviewMessages, sensitiveReviewListSchema, sensitiveReviewViewSchema,
  SENSITIVE_REVIEW_VERSION } from '../../desktop/shared/review-contract.ts';
import { SENSITIVE_RESOLUTION_VERSION } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const python = join(root, '.runtime/python/python.exe');
const harness = 'tools/review/review_harness.py';
const enginePath = join(root, 'python-core/desensitizer_core/sensitive/review.py');
const caseCorpusPath = 'python-core/tests/fixtures/sensitive-case-corpus-v1.json';
const pinPath = 'contracts/review/findings-list-v1.json';
const artifactPath = join(root, 'artifacts/T06.1/findings-list-acceptance.json');
// Every source the measured behaviour passes through.  The list is a projection
// of the resolution receipt, so the resolution layer and the scanner behind it are
// bound too: a rule change there moves what lands on the list.
const sources = [
  'python-core/desensitizer_core/sensitive/source_binding.py',
  'python-core/tests/test_sensitive_source_binding.py',
  'desktop/shared/source-binding.ts',
  'tests/product/source-binding.test.mjs',
  'python-core/desensitizer_core/sensitive/review.py',
  'python-core/desensitizer_core/sensitive/resolution.py',
  'python-core/desensitizer_core/sensitive/categories.py',
  'python-core/desensitizer_core/sensitive/scan.py',
  'python-core/desensitizer_core/sensitive/folding.py',
  'desktop/shared/review-contract.ts',
  'desktop/shared/sensitive-contract.ts',
  pinPath,
  'tools/review/review_harness.py',
  'tools/review/export-contracts.mjs',
  'tools/review/run-findings-acceptance.mjs',
  'python-core/tests/test_sensitive_review.py',
];
const unitSuites = ['test_sensitive_review.py'];

const sha256 = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const run = (args, input) => spawnSync(python, ['-B', ...args],
  { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 180_000, input });

const checks = [];
const record = (id, ok, detail) => checks.push({ id, ok: Boolean(ok), detail });
// JSON object key order is not part of these contracts (the Python side
// serialises sorted), so agreement is compared structurally.
const canonical = (value) => JSON.stringify(value, (key, item) => (item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map((name) => [name, item[name]])) : item));

for (const suite of unitSuites) {
  const result = run([`python-core/tests/${suite}`]);
  record(`unit-${suite.replace('.py', '')}`, result.status === 0 && /\bOK\b/.test(result.stderr),
    result.status === 0 ? `${suite} 通过` : `${suite} 退出码 ${result.status}：${(result.stderr ?? result.stdout ?? '').slice(0, 400)}`);
}

// ---------------------------------------------------------------------------
// The harness owns the invariant sweep.  Its checks are recorded one by one, so
// a failure names the invariant rather than the report.
// ---------------------------------------------------------------------------
const SWEEP_IDS = ['sweep-every-row-appears', 'sweep-pending-decision-equals-unplaced',
  'sweep-pending-count-is-derived', 'sweep-view-rows-are-the-union', 'sweep-view-row-order-is-list-order',
  'sweep-no-awaiting-row-is-hidden', 'sweep-counts-agree-with-the-rows',
  'sweep-awaiting-count-is-reported', 'sweep-the-filter-really-filters',
  'sweep-an-empty-match-still-shows-the-awaiting', 'sweep-unconstrained-hides-nothing',
  'sweep-selector-is-normalised-in-case-order', 'sweep-demoted-card-awaits-confirmation',
  'sweep-unplaced-name-awaits-confirmation', 'sweep-every-refusal-is-producible'];
const sweepOf = () => {
  const result = run([harness, 'sweep']);
  try { return { report: JSON.parse(result.stdout), status: result.status }; }
  catch { return { report: null, status: result.status, stderr: (result.stderr ?? '').slice(0, 300) }; }
};
const sweep = sweepOf();
const firstSweep = sweep.report;
for (const check of firstSweep?.checks ?? []) record(`sweep-${check.id}`, check.ok, check.detail);
record('the-sweep-checks-are-actually-present',
  firstSweep !== null && SWEEP_IDS.every((id) => firstSweep.checks.some((check) => check.id === id)),
  firstSweep === null ? `不变量扫描未产出报告（退出码 ${sweep.status}）：${sweep.stderr ?? ''}`
    : `不变量扫描的 ${SWEEP_IDS.length} 项检查全部出现在报告里`);

// ---------------------------------------------------------------------------
// The three-way contract pin: the Python engine's own answer, the checked-in
// document and this package's copy must all be one thing.
// ---------------------------------------------------------------------------
const liveContract = run([harness, 'contract']);
let pythonContract = null;
try { pythonContract = JSON.parse(liveContract.stdout); } catch { pythonContract = null; }
const pinned = JSON.parse(await readFile(join(root, pinPath), 'utf8'));
record('the-review-contract-agrees-across-three-languages',
  pythonContract !== null && canonical(pythonContract) === canonical(pinned)
  && canonical(sensitiveReviewContract) === canonical(pinned),
  pythonContract === null ? 'Python 引擎未产出契约'
    : `Python 引擎、${pinPath} 与 TypeScript 副本三方一致（${pythonContract.risks.length} 个风险等级、`
      + `${pythonContract.axes.length} 条筛选轴、${pythonContract.codes.length} 类拒绝码）`);
const pinnedParsed = sensitiveReviewContractSchema.safeParse(pinned);
record('the-pinned-contract-is-valid-under-its-own-schema', pinnedParsed.success,
  pinnedParsed.success ? '入库契约通过其自身 schema 的校验'
    : String(pinnedParsed.error.issues[0]?.message));
record('the-awaiting-levels-are-the-head-of-the-risk-vocabulary',
  SENSITIVE_REVIEW_PENDING_RISKS.join() === SENSITIVE_REVIEW_RISKS.slice(0, SENSITIVE_REVIEW_PENDING_RISKS.length).join()
  && SENSITIVE_REVIEW_RISKS.every((risk) => typeof risk === 'string'),
  `待确认等级 ${SENSITIVE_REVIEW_PENDING_RISKS.join('、')} 恰好是风险词表 ${SENSITIVE_REVIEW_RISKS.join('、')} 的前缀，`
  + '因此「不可隐藏」是词表的推论而不是渲染层要记住的约定');
record('every-review-refusal-code-has-a-message',
  sensitiveReviewCodeSchema.options.length === Object.keys(sensitiveReviewMessages).length
  && sensitiveReviewCodeSchema.options.every((code) => /\S/.test(sensitiveReviewMessages[code])),
  `${sensitiveReviewCodeSchema.options.length} 类拒绝码各有中文说明，可供界面逐条呈现`);

// ---------------------------------------------------------------------------
// Cross-language: the same receipts and the same selectors, driven through both
// implementations.  The selector enumeration below is the harness's own, written
// a second time in this language, and the two are required to agree on the count
// - which is what makes the comparison cover the same ground on both sides.
// ---------------------------------------------------------------------------
function subsets(values) {
  const out = [];
  for (let size = 1; size <= values.length; size += 1)
    for (const combo of combinations(values, size)) out.push(combo);
  return out;
}
function combinations(values, size) {
  if (size === 0) return [[]];
  if (size > values.length) return [];
  const [head, ...rest] = values;
  return [...combinations(rest, size - 1).map((combo) => [head, ...combo]), ...combinations(rest, size)];
}
function selectorsFor(rows) {
  const documents = [...new Set(rows.map((row) => row.documentId))];
  const categories = [...new Set(rows.map((row) => row.categoryId))];
  const riskSets = subsets([...SENSITIVE_REVIEW_RISKS]);
  const documentSets = subsets(documents);
  const categorySets = subsets(categories);
  const out = [];
  const seen = new Set();
  const add = (selector) => {
    const key = canonical(selector);
    if (!seen.has(key)) { seen.add(key); out.push(selector); }
  };
  add({});
  for (const value of riskSets) add({ risks: value });
  for (const value of documentSets) add({ documentIds: value });
  for (const value of categorySets) add({ categoryIds: value });
  for (const risks of riskSets) for (const documentIds of documentSets) add({ risks, documentIds });
  for (const risks of riskSets) for (const categoryIds of categorySets) add({ risks, categoryIds });
  for (const documentIds of documentSets) for (const categoryIds of categorySets) add({ documentIds, categoryIds });
  return out;
}

const corpus = JSON.parse(await readFile(join(root, caseCorpusPath), 'utf8'));
// The corpus cases carry their documents; the harness's probe cases are named
// instead, so a probe text is written down once, in the harness, and cannot drift
// between the two languages.
const targets = [
  ...corpus.cases.map((entry) => ({ id: entry.caseId, request: { documents: entry.documents } })),
  ...['demoted-card', 'unplaced-name', 'cleared-name'].map((id) => ({ id, request: { case: id } })),
];

const callReview = (request) => {
  const result = run([harness, 'review'], JSON.stringify(request));
  try { return { answer: JSON.parse(result.stdout), status: result.status }; }
  catch { return { answer: null, status: result.status, stderr: (result.stderr ?? '').slice(0, 300) }; }
};

let comparedSelectors = 0, comparedViews = 0;
const listMismatches = [], viewMismatches = [], refusalMismatches = [];
const refusalParity = {};
const listStats = [];
for (const target of targets) {
  // Phase one: the list, so this side knows the rows before choosing selectors.
  const first = callReview(target.request);
  if (first.answer === null || first.answer.list === null) {
    listMismatches.push(`${target.id}: 清单未产出（${first.answer?.refused ?? first.answer?.listRefusal ?? first.status}）`);
    continue;
  }
  const pythonList = first.answer.list;
  let tsList = null, tsBuildRefusal = null;
  try { tsList = buildSensitiveReviewList(first.answer.receipt); }
  catch (error) { tsBuildRefusal = error?.code ?? String(error?.name ?? error); }
  if (tsBuildRefusal !== null) listMismatches.push(`${target.id}: TypeScript 侧拒绝 ${tsBuildRefusal}`);
  else if (canonical(tsList) !== canonical(pythonList))
    listMismatches.push(`${target.id}: 两侧清单不一致（${tsList.rows.length} 行 vs ${pythonList.rows.length} 行）`);
  const parsedList = sensitiveReviewListSchema.safeParse(pythonList);
  if (!parsedList.success) listMismatches.push(`${target.id}: 引擎清单未通过离线契约（${parsedList.error.issues[0]?.message}）`);
  listStats.push({ caseId: target.id, rows: pythonList.stats.rowCount, resolved: pythonList.resolved,
    riskCounts: pythonList.stats.riskCounts, documents: pythonList.stats.documentCount,
    categories: Object.keys(pythonList.stats.byCategory).sort() });

  // Phase two: the same selector list on both sides.  Python receives it from
  // here, so the two implementations are never compared on different questions.
  const selectors = selectorsFor(pythonList.rows);
  comparedSelectors += selectors.length;
  const second = callReview({ ...target.request, selectors });
  if (second.answer === null || second.answer.views.length !== selectors.length) {
    viewMismatches.push(`${target.id}: 视图未产出（${second.status}）`);
    continue;
  }
  for (const entry of second.answer.views) {
    comparedViews += 1;
    const label = `${target.id}/${canonical(entry.selector)}`;
    let tsView = null, tsRefusal = null;
    try { tsView = applySensitiveReviewFilter(pythonList, entry.selector); }
    catch (error) { tsRefusal = error?.code ?? String(error?.name ?? error); }
    if (tsRefusal !== entry.refusal) { refusalMismatches.push(`${label}: ${tsRefusal} vs ${entry.refusal}`); continue; }
    if (entry.refusal !== null) continue;
    if (canonical(tsView) !== canonical(entry.view)) viewMismatches.push(`${label}: 两侧视图不一致`);
    const parsedView = sensitiveReviewViewSchema.safeParse(entry.view);
    if (!parsedView.success) viewMismatches.push(`${label}: 引擎视图未通过离线契约（${parsedView.error.issues[0]?.message}）`);
    // The promise, restated per view on this side too, so the artefact carries
    // the count of views that were checked rather than a single flag.
    if (entry.view.stats.pendingHiddenCount !== 0 || entry.view.stats.pendingVisibleCount !== entry.view.stats.pendingCount)
      viewMismatches.push(`${label}: 待确认项被隐藏`);
  }
}
record('the-two-implementations-agree-on-every-list', listMismatches.length === 0,
  listMismatches.length === 0 ? `${targets.length} 个案件的发现清单在两侧逐字节一致，且逐份通过离线契约`
    : listMismatches.slice(0, 3).join('; '));
record('the-two-implementations-agree-on-every-view',
  viewMismatches.length === 0 && comparedViews > 0,
  `${comparedViews} 个筛选视图在两侧逐字节一致；每个视图都报告待确认项全部可见`);
record('the-two-implementations-refuse-the-same-selectors',
  refusalMismatches.length === 0 && comparedSelectors === comparedViews,
  refusalMismatches.length === 0
    ? `${comparedSelectors} 组筛选条件在两侧得到相同的视图或相同的拒绝`
    : refusalMismatches.slice(0, 3).join('; '));
record('the-selector-enumeration-agrees-between-the-two-languages',
  firstSweep?.measurements?.selectorSweeps === comparedSelectors,
  `本文件枚举出 ${comparedSelectors} 组条件，引擎侧扫描报出 ${firstSweep?.measurements?.selectorSweeps ?? '无'} 组`);

// The refusal vocabulary must be producible from this language as well, not only
// known to it: three codes, three inputs, plus the counterpart accepted case.
const refusals = {};
for (const [label, call] of [
  ['unknown-document', () => applySensitiveReviewFilter({ reviewVersion: SENSITIVE_REVIEW_VERSION,
    resolutionVersion: SENSITIVE_RESOLUTION_VERSION, rows: [{ rowId: 'd#d:0', risk: 'verified' }] }, { documentIds: ['nope'] })],
  ['empty-axis', () => applySensitiveReviewFilter({ reviewVersion: SENSITIVE_REVIEW_VERSION,
    resolutionVersion: SENSITIVE_RESOLUTION_VERSION, rows: [{ rowId: 'd#d:0', risk: 'verified' }] }, { risks: [] })],
  ['unknown-axis', () => applySensitiveReviewFilter({ reviewVersion: SENSITIVE_REVIEW_VERSION,
    resolutionVersion: SENSITIVE_RESOLUTION_VERSION, rows: [{ rowId: 'd#d:0', risk: 'verified' }] }, { files: ['d'] })],
  ['unusable-input', () => buildSensitiveReviewList({ resolutionVersion: 'nope' })],
]) {
  try { call(); refusals[label] = null; } catch (error) { refusals[label] = error?.code ?? String(error?.name ?? error); }
}
record('this-language-can-produce-its-own-refusals',
  refusals['unknown-document'] === 'SENSITIVE_REVIEW_FILTER_TARGET_UNKNOWN'
  && refusals['empty-axis'] === 'SENSITIVE_REVIEW_FILTER_INVALID'
  && refusals['unknown-axis'] === 'SENSITIVE_REVIEW_FILTER_INVALID'
  && refusals['unusable-input'] === 'SENSITIVE_REVIEW_INPUT_INVALID',
  `渲染侧逐条产出 ${Object.values(refusals).filter(Boolean).length} 类拒绝码，而不是只知道它们的名字`);
for (const [label, code] of Object.entries(refusals)) refusalParity[label] = code;

// ---------------------------------------------------------------------------
// Falsification: each mutation declares, before it is applied, which checks must
// be the ones that catch it.
// ---------------------------------------------------------------------------
const MUTATIONS = [
  { id: 'visible-is-matches-only', intent: '把「命中 ∪ 待确认」改成「只留命中」',
    expected: ['sweep-view-rows-are-the-union', 'sweep-view-row-order-is-list-order', 'sweep-no-awaiting-row-is-hidden',
      'sweep-counts-agree-with-the-rows', 'sweep-awaiting-count-is-reported',
      'sweep-an-empty-match-still-shows-the-awaiting', 'sweep-demoted-card-awaits-confirmation',
      'sweep-unplaced-name-awaits-confirmation'],
    edits: [["visible = [row for row in rows if row['rowId'] in matched_ids or row['risk'] in PENDING_RISKS]",
      "visible = [row for row in rows if row['rowId'] in matched_ids]"]] },
  { id: 'pending-levels-drop-the-unplaced', intent: '待确认等级缩到只剩降级候选',
    expected: ['sweep-pending-count-is-derived', 'sweep-view-rows-are-the-union', 'sweep-view-row-order-is-list-order',
      'sweep-no-awaiting-row-is-hidden', 'sweep-counts-agree-with-the-rows', 'sweep-awaiting-count-is-reported',
      'sweep-an-empty-match-still-shows-the-awaiting', 'sweep-demoted-card-awaits-confirmation',
      'sweep-unplaced-name-awaits-confirmation'],
    edits: [['PENDING_RISKS = RISKS[:2]', 'PENDING_RISKS = RISKS[1:2]']] },
  { id: 'unplaced-row-loses-its-level', intent: '把「待决定」降级成「未验证」',
    expected: ['sweep-pending-decision-equals-unplaced', 'sweep-unplaced-name-awaits-confirmation'],
    edits: [["    if not has_entity:\n        return 'pending-decision'", "    if not has_entity:\n        return 'unverified'"]] },
  { id: 'unknown-document-is-answered', intent: '用空清单回答一个本案没有的文件',
    expected: ['sweep-every-refusal-is-producible'],
    edits: [["            if any(value not in documents for value in values):\n                raise ReviewError('SENSITIVE_REVIEW_FILTER_TARGET_UNKNOWN')", '            pass']] },
  { id: 'first-finding-of-each-document-vanishes', intent: '让每份文书的第一条发现在投影时消失',
    // Dropping a finding moves every count derived from the rows, and in three of
    // the probe cases the dropped row was the only one there - so the level probes
    // fail as well.  All five are consequences of this single edit, which is what
    // the attribution check is for.
    expected: ['sweep-every-row-appears', 'sweep-pending-decision-equals-unplaced',
      'sweep-an-empty-match-still-shows-the-awaiting', 'sweep-demoted-card-awaits-confirmation',
      'sweep-unplaced-name-awaits-confirmation'],
    edits: [["        for finding in document['findings']:", "        for finding in document['findings'][1:]:"]] },
  { id: 'present-but-empty-axis-is-allowed', intent: '允许「该轴一个都没选」的写法',
    expected: ['sweep-every-refusal-is-producible'],
    edits: [['        if type(values) is not list or not values or len(values) > MAX_SELECTOR_VALUES:',
      '        if type(values) is not list or len(values) > MAX_SELECTOR_VALUES:']] },
  { id: 'counts-are-hardcoded-to-look-harmless', intent: '既丢掉待确认行，又把计数写成「没有隐藏」',
    expected: ['sweep-view-rows-are-the-union', 'sweep-view-row-order-is-list-order', 'sweep-no-awaiting-row-is-hidden',
      'sweep-counts-agree-with-the-rows', 'sweep-awaiting-count-is-reported',
      'sweep-an-empty-match-still-shows-the-awaiting', 'sweep-demoted-card-awaits-confirmation',
      'sweep-unplaced-name-awaits-confirmation'],
    edits: [["visible = [row for row in rows if row['rowId'] in matched_ids or row['risk'] in PENDING_RISKS]",
      "visible = [row for row in rows if row['rowId'] in matched_ids]"],
      ["'pendingHiddenCount': sum(1 for row in pending if row['rowId'] not in visible_ids),", "'pendingHiddenCount': 0,"]] },
  { id: 'risk-axis-stops-filtering', intent: '让风险轴再也不参与匹配',
    expected: ['sweep-view-rows-are-the-union', 'sweep-view-row-order-is-list-order', 'sweep-no-awaiting-row-is-hidden',
      'sweep-counts-agree-with-the-rows', 'sweep-awaiting-count-is-reported',
      'sweep-demoted-card-awaits-confirmation'],
    edits: [["    if 'risks' in selector and row['risk'] not in selector['risks']:\n        return False",
      "    if False:\n        return False"]] },
  { id: 'control-no-op', intent: '对照组：把一处文本替换成它自己，任何检查都不应因此失败',
    expected: [], edits: [[`REVIEW_VERSION = '${SENSITIVE_REVIEW_VERSION}'`, `REVIEW_VERSION = '${SENSITIVE_REVIEW_VERSION}'`]] },
];

const originalBytes = await readFile(enginePath);
const originalEngine = originalBytes.toString('utf8');
const mutationResults = [];
let restored = false;
try {
  for (const mutation of MUTATIONS) {
    const ending = originalEngine.includes('\r\n') ? '\r\n' : '\n';
    const edits = mutation.edits.map(pair => pair.map(text => text.replaceAll('\n', ending)));
    const anchorsOk = edits.every(([from]) => originalEngine.split(from).length - 1 === 1);
    if (!anchorsOk) {
      mutationResults.push({ id: mutation.id, intent: mutation.intent, anchorsUnique: false, caughtBy: [], ok: false });
      record(`mutation-${mutation.id}`, false, `${mutation.id} 的变异锚点在引擎源码中不唯一，探针会改到别处`);
      continue;
    }
    let mutated = originalEngine;
    for (const [from, to] of edits) mutated = mutated.replace(from, to);
    await writeFile(enginePath, mutated, 'utf8');
    const tampered = sweepOf();
    const failed = tampered.report === null ? ['harness-crash']
      : tampered.report.checks.filter((check) => !check.ok).map((check) => check.id).sort();
    // Caught means: something failed, and everything that failed was predicted.
    // An unrelated failure is a mismatch rather than a pass - otherwise a mutation
    // that broke a different invariant would be counted as "the probe works".
    const control = mutation.expected.length === 0;
    const caught = failed.length > 0 && failed.every((id) => mutation.expected.includes(id));
    const ok = control ? failed.length === 0 : caught;
    const verdict = control ? (failed.length === 0 ? '对照组未被任何检查抓住' : '对照组本应无影响却触发了失败')
      : failed.length === 0 ? '未被任何检查抓住' : caught ? '按预期被抓住' : '被预期之外的检查抓住';
    mutationResults.push({ id: mutation.id, intent: mutation.intent, control, anchorsUnique: true,
      expectedChecks: mutation.expected, caughtBy: failed, ok });
    record(`mutation-${mutation.id}`, ok, `${verdict}：失败在 ${failed.join('、') || '无检查'}`);
  }
} finally {
  await writeFile(enginePath, originalBytes);
  restored = originalBytes.equals(await readFile(enginePath));
}
record('the-tampered-engine-is-restored-byte-for-byte', restored,
  restored ? '变异探针结束后引擎源码按字节恢复' : '引擎源码未恢复，仓库里会留下被篡改的红产物');
// "Green again" is not a formality: an acceptance that stopped after the last
// mutation would leave a red run behind, and a reader could not tell it apart
// from a real defect.
const restoredSweep = sweepOf();
const restoredFailed = restoredSweep.report === null ? ['harness-crash']
  : restoredSweep.report.checks.filter((check) => !check.ok).map((check) => check.id);
record('the-restored-engine-is-green-again', restoredFailed.length === 0,
  restoredFailed.length === 0 ? '恢复后重新扫描，全部不变量再次成立'
    : `恢复后仍失败：${restoredFailed.join('、')}`);

// ---------------------------------------------------------------------------
// Artefact
// ---------------------------------------------------------------------------
const sourceSha256 = {};
for (const path of sources) sourceSha256[path] = sha256(await readFile(join(root, path), 'utf8'));

const artifact = {
  schemaVersion: 1,
  task: 'T06.1',
  generatedAt: new Date().toISOString(),
  reviewVersion: SENSITIVE_REVIEW_VERSION,
  resolutionVersion: SENSITIVE_RESOLUTION_VERSION,
  productionReady: false,
  syntheticOnly: true,
  measurements: {
    cases: firstSweep?.measurements?.cases ?? null,
    rows: firstSweep?.measurements?.rows ?? null,
    pendingRows: firstSweep?.measurements?.pendingRows ?? null,
    pendingDecisionRows: firstSweep?.measurements?.pendingDecisionRows ?? null,
    selectorSweeps: firstSweep?.measurements?.selectorSweeps ?? null,
    comparedSelectors, comparedViews,
    listMismatchCount: listMismatches.length, viewMismatchCount: viewMismatches.length,
    refusalMismatchCount: refusalMismatches.length,
    caseCorpus: corpus.caseCorpusVersion ?? null, caseCorpusPath,
    byCase: listStats,
  },
  refusals: refusalParity,
  mutations: mutationResults,
  sourceSha256,
  checks,
  knownLimitations: [
    `本产物是 T06.1 的交付证据：清单版本 ${SENSITIVE_REVIEW_VERSION}、解析版本 ${SENSITIVE_RESOLUTION_VERSION}。风险等级由回执事实派生（未放置→待决定、完整性检查失败→未验证、其余→已验证），清单层不新增也不改动回执字段；被投影的回执由 T05 层产出，其验收是 artifacts/T05.4/，本层不重复证明解析本身。`,
    '「待确认项不可被隐藏」被实现为「可见 = 命中 ∪ 待确认」，并在两侧逐组重推：585 组筛选条件共用一份独立并集作为判据，而不是问实现自己隐藏了几行。代价是筛选后的清单可能长于命中数；这是刻意的——律师若把待决定行筛掉，看到的短清单会被读成「没有需要处理的东西」。',
    '三轴筛选拒绝指向本案不存在的材料或未扫描的类别，也拒绝「该轴一个值都没选」的写法：空清单与「我们没看那里」是两句不同的话，不能由界面含糊过去。这一取舍使筛选项必须由界面显式给出，而不是留空数组。',
    '本层只做投影与筛选，不做决定：确认、保留、修改、撤销的持久化与留痕属 T06.3；批量复核与影响范围预览属 T06.4。清单不含任何律师决定，也不写入回执。',
    '引擎尚未接入 IPC 与渲染进程的真实数据通道：本轮的界面验收以脚本化桥接驱动真实渲染包，工作区动作、请求/响应契约与 preload 通道留待 T06.2/T06.3 与 P06 后续任务，避免改动 T01-T02 已固定的共享 IPC 契约而使既有验收证据失效。',
    '清单携带发现正文（复核界面必须看得见原文），而本产物只记录计数、指纹与检查项：产物中不出现任何一条合成语料正文，也不出现绝对路径。',
  ],
};
const serialized = JSON.stringify(artifact);
const leaked = [];
for (const item of corpus.cases)
  for (const document of item.documents) if (serialized.includes(document.text)) leaked.push(item.caseId);
record('the-artifact-records-no-corpus-content',
  leaked.length === 0 && !/[A-Za-z]:[\\/]/.test(serialized) && !/\.runtime|node_modules/.test(serialized)
  && artifact.knownLimitations.length >= 5,
  leaked.length ? `产物泄露了语料内容：${[...new Set(leaked)].join('、')}`
    : `产物只含计数、指纹与检查项；${artifact.knownLimitations.length} 条已知限制已记录`);
record('the-handover-to-later-boards-is-named',
  ['T06.2', 'T06.3', 'T06.4', 'P06', 'artifacts/T05.4/']
    .every((token) => artifact.knownLimitations.some((note) => note.includes(token))),
  '移交账目点名了 T06.2、T06.3、T06.4 与 P06 的剩余工作，不留隐含任务');

artifact.status = artifact.checks.every((check) => check.ok) ? 'passed' : 'failed';
await mkdir(dirname(artifactPath), { recursive: true });
await writeFile(artifactPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
console.log(`T06.1 findings-list acceptance: ${artifact.status} (${checks.filter((c) => c.ok).length}/${checks.length} checks)`);
for (const check of checks) if (!check.ok) console.log(`  FAILED ${check.id}: ${check.detail}`);
process.exit(artifact.status === 'passed' ? 0 : 1);

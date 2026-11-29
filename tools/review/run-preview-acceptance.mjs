// T06.2 acceptance: the side-by-side preview - one document rendered twice, the
// same occurrence located in both panes, and a boundary the Agent pane cannot
// cross.
//
// Why this is a separate artefact from `artifacts/T06.1/`.  That one answers
// "what do I have to look at".  This one answers "where is it, and which half of
// this screen would the Agent ever receive".  The claim that matters is again a
// negative one - *nothing the Agent may not see is reachable from the Agent
// side* - and a negative claim about a shape needs the shape enumerated, not an
// example: the sweep reads the Agent record's keys, its spans' keys, its text
// and the engine's own scanner over it, and the mutation bench then puts a field
// back in to show that the enumeration was load-bearing.
//
// The grading rules inherited from the earlier boards are not renegotiable here:
//
// * `status` is aggregated from the checks and is never written by hand;
// * an expectation is bound to the object under test.  The redaction is
//   recomputed by the harness with `resolution.redacted_case` and the residue is
//   measured with the engine's scanner, so "the Agent text is the engine's own
//   redaction" is not the implementation's word for it;
// * the TypeScript mirror is measured against the Python engine on the *same*
//   documents, the *same* layouts and the *same* damages, refusals included, in
//   both directions - and both branches are required to have been taken;
// * the artefact carries counts, fingerprints and check ids, never a document's
//   text and never an absolute path.
//
// The mutation phase is the falsification half.  Each mutation names beforehand
// which checks must catch it: a mutation caught by an unrelated check is
// reported as a mismatch rather than as a pass, and the no-op control must be
// caught by nothing.  The engine is restored, byte-compared and re-swept green
// before the artefact is written, because an acceptance that leaves a red
// artefact behind leaves a reader unable to tell its own tampering from a real
// defect.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  buildSensitivePreview, SensitivePreviewError, sensitivePreviewCodeSchema,
  sensitivePreviewContract, sensitivePreviewContractSchema, sensitivePreviewMessages,
  SENSITIVE_PREVIEW_AGENT_PANE, SENSITIVE_PREVIEW_DEFAULT_LAYOUT, SENSITIVE_PREVIEW_LAYOUT_NAMES,
  SENSITIVE_PREVIEW_LAYOUT_PANES, SENSITIVE_PREVIEW_MAX_DOCUMENTS, SENSITIVE_PREVIEW_MAX_OCCURRENCES,
  SENSITIVE_PREVIEW_MAX_TEXT, SENSITIVE_PREVIEW_PANE_AUDIENCES, SENSITIVE_PREVIEW_PANE_IDS,
  SENSITIVE_PREVIEW_READING_PANES, SENSITIVE_PREVIEW_VERSION,
} from '../../desktop/shared/preview-contract.ts';
import { SENSITIVE_REVIEW_VERSION } from '../../desktop/shared/review-contract.ts';
import { SENSITIVE_RESOLUTION_VERSION } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const python = join(root, '.runtime/python/python.exe');
const harness = 'tools/review/preview_harness.py';
const enginePath = join(root, 'python-core/desensitizer_core/sensitive/preview.py');
const caseCorpusPath = 'python-core/tests/fixtures/sensitive-case-corpus-v1.json';
const pinPath = 'contracts/review/preview-v1.json';
const documentPinPath = 'contracts/review/preview-document-v1.json';
const artifactPath = join(root, 'artifacts/T06.2/preview-acceptance.json');
// Every source the measured behaviour passes through.  The preview is a
// projection of the findings list, which is a projection of the resolution
// receipt, so the layers behind this one are bound too: a rule change in the
// scanner moves what the Agent pane is allowed to show.
const sources = [
  'python-core/desensitizer_core/sensitive/source_binding.py',
  'python-core/tests/test_sensitive_source_binding.py',
  'desktop/shared/source-binding.ts',
  'tests/product/source-binding.test.mjs',
  'python-core/desensitizer_core/sensitive/preview.py',
  'python-core/desensitizer_core/sensitive/review.py',
  'python-core/desensitizer_core/sensitive/resolution.py',
  'python-core/desensitizer_core/sensitive/scan.py',
  'python-core/desensitizer_core/sensitive/folding.py',
  'python-core/desensitizer_core/sensitive/categories.py',
  'desktop/shared/preview-contract.ts',
  'desktop/shared/review-contract.ts',
  'desktop/shared/sensitive-contract.ts',
  pinPath,
  documentPinPath,
  'tools/review/preview_harness.py',
  'tools/review/export-preview-contracts.mjs',
  'tools/review/run-preview-acceptance.mjs',
  'python-core/tests/test_sensitive_preview.py',
];
const unitSuites = ['test_sensitive_preview.py'];

const sha256 = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const run = (args, input) => spawnSync(python, ['-B', ...args],
  { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 180_000, input });
// JSON object key order is not part of these contracts (the Python side
// serialises sorted), so agreement is compared structurally.
const canonical = (value) => JSON.stringify(value, (key, item) => (item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map((name) => [name, item[name]])) : item));

const checks = [];
const record = (id, ok, detail) => checks.push({ id, ok: Boolean(ok), detail });

for (const suite of unitSuites) {
  const result = run([`python-core/tests/${suite}`]);
  record(`unit-${suite.replace('.py', '')}`, result.status === 0 && /\bOK\b/.test(result.stderr),
    result.status === 0 ? `${suite} 通过` : `${suite} 退出码 ${result.status}：${(result.stderr ?? result.stdout ?? '').slice(0, 400)}`);
}

// ---------------------------------------------------------------------------
// The harness owns the invariant sweep.  Its checks are recorded one by one, so
// a failure names the invariant rather than the report.
// ---------------------------------------------------------------------------
const SWEEP_IDS = ['sweep-every-occurrence-appears-in-both-panes',
  'sweep-the-two-panes-key-the-same-occurrences', 'sweep-the-source-span-holds-the-raw-value',
  'sweep-the-agent-span-holds-the-token', 'sweep-every-span-is-ordered-and-inside-its-own-text',
  'sweep-the-untouched-text-is-identical', 'sweep-the-agent-text-is-the-engine-redaction',
  'sweep-the-agent-text-rescans-clean', 'sweep-the-source-text-still-rescans-dirty',
  'sweep-no-raw-value-survives-on-the-agent-side', 'sweep-the-agent-record-carries-nothing-else',
  'sweep-the-internal-side-carries-the-values', 'sweep-exactly-one-agent-pane-and-it-is-last',
  'sweep-every-layout-keeps-both-reading-panes', 'sweep-the-two-layouts-really-differ',
  'sweep-an-unfinished-case-refuses-the-agent-pane', 'sweep-an-unfinished-case-is-really-measured',
  'sweep-a-finished-case-really-renders-the-agent-pane', 'sweep-the-redaction-really-removes-text',
  'sweep-every-refusal-is-producible'];
const sweepOf = () => {
  const result = run([harness, 'sweep']);
  try { return { report: JSON.parse(result.stdout), status: result.status }; }
  catch { return { report: null, status: result.status, stderr: (result.stderr ?? '').slice(0, 300) }; }
};
const sweep = sweepOf();
const firstSweep = sweep.report;
// The harness names its own checks (`sweep-...`), and they are recorded as they
// are: a second prefix would leave the artifact's ids disagreeing with the ones
// the mutation table attributes its evidence to.
for (const check of firstSweep?.checks ?? []) record(check.id, check.ok, check.detail);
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
record('the-preview-contract-agrees-across-three-languages',
  pythonContract !== null && canonical(pythonContract) === canonical(pinned)
  && canonical(sensitivePreviewContract) === canonical(pinned),
  pythonContract === null ? 'Python 引擎未产出契约'
    : `Python 引擎、${pinPath} 与 TypeScript 副本三方一致（${pythonContract.paneIds.length} 个栏位、`
      + `${pythonContract.layouts.length} 种版式、${pythonContract.codes.length} 类拒绝码）`);
const pinnedParsed = sensitivePreviewContractSchema.safeParse(pinned);
record('the-pinned-contract-is-valid-under-its-own-schema', pinnedParsed.success,
  pinnedParsed.success ? '入库契约通过其自身 schema 的校验'
    : String(pinnedParsed.error.issues[0]?.message));
// The boundary, restated where a reader looks for it: exactly one agent pane,
// last in every layout, and both reading panes present in both layouts.
const agentPanes = SENSITIVE_PREVIEW_PANE_IDS.filter((id) => SENSITIVE_PREVIEW_PANE_AUDIENCES[id] === 'agent');
record('the-boundary-is-stated-by-the-contract-itself',
  agentPanes.length === 1 && agentPanes[0] === SENSITIVE_PREVIEW_AGENT_PANE
  && SENSITIVE_PREVIEW_LAYOUT_NAMES.every((layout) => {
    const panes = SENSITIVE_PREVIEW_LAYOUT_PANES[layout];
    return panes.at(-1) === SENSITIVE_PREVIEW_AGENT_PANE
      && SENSITIVE_PREVIEW_READING_PANES.every((pane) => panes.includes(pane));
  })
  && SENSITIVE_PREVIEW_LAYOUT_PANES.focused.length === 2
  && SENSITIVE_PREVIEW_LAYOUT_PANES.full.length === 3,
  `双侧边界由契约给出：${SENSITIVE_PREVIEW_PANE_IDS.length} 栏中恰有 1 栏属 Agent（${SENSITIVE_PREVIEW_AGENT_PANE}），`
  + `两种版式都以它收尾且都保留 ${SENSITIVE_PREVIEW_READING_PANES.join(' 与 ')} 两栏`);
record('the-pin-names-the-same-document-a-document-may-be',
  (await readFile(join(root, documentPinPath), 'utf8')).includes('documentId')
  && SENSITIVE_PREVIEW_MAX_DOCUMENTS > 0 && SENSITIVE_PREVIEW_MAX_OCCURRENCES > 0
  && SENSITIVE_PREVIEW_MAX_TEXT > 0,
  `文档结构单列一份 pin（${documentPinPath}），既有取值 pin 也有形状 pin，后者不与实现共享同一份声明`);
record('every-preview-refusal-code-has-a-message',
  sensitivePreviewCodeSchema.options.length === Object.keys(sensitivePreviewMessages).length
  && sensitivePreviewCodeSchema.options.every((code) => /\S/.test(sensitivePreviewMessages[code])),
  `${sensitivePreviewCodeSchema.options.length} 类拒绝码各有中文说明，可供界面逐条呈现`);

// ---------------------------------------------------------------------------
// Cross-language: the same documents, the same layouts and the same damages,
// driven through both implementations.  The enumeration below is this file's
// own; it is required to agree with the sweep's preview count, which is what
// makes the comparison cover the same ground on both sides.
// ---------------------------------------------------------------------------
const corpus = JSON.parse(await readFile(join(root, caseCorpusPath), 'utf8'));
// The corpus cases carry their documents; the harness's probe cases are named
// instead, so a probe text is written down once, in the harness, and cannot
// drift between the two languages.
const targets = [
  ...corpus.cases.map((entry) => ({ id: entry.caseId, request: { documents: entry.documents } })),
  ...['demoted-card', 'unplaced-name', 'cleared-name'].map((id) => ({ id, request: { case: id } })),
];
const REQUESTS = [
  ...targets.flatMap((target) => SENSITIVE_PREVIEW_LAYOUT_NAMES
    .map((layout) => ({ ...target.request, id: `${target.id}/${layout}`, layout }))),
  // One per damage, so every refusal code travels between the two languages
  // rather than being a vocabulary both files merely name.
  ...['drop-a-document', 'tamper-an-offset', 'claim-the-case-is-resolved',
    'relabel-the-receipt', 'use-a-character-outside-the-basic-plane', 'use-a-lone-surrogate']
    .map((damage) => ({ case: 'unplaced-name', layout: SENSITIVE_PREVIEW_DEFAULT_LAYOUT, damage, id: `damage/${damage}` })),
  { case: 'cleared-name', layout: 'sideways', id: 'damage/unknown-layout' },
];

const answered = (() => {
  const result = run([harness, 'preview'], JSON.stringify({ requests: REQUESTS }));
  try { return JSON.parse(result.stdout).results; }
  catch { return null; }
})();
const byId = Object.fromEntries((answered ?? []).map((answer) => [answer.id, answer]));

const previewMismatches = [], refusalMismatches = [];
let comparedPreviews = 0, renderedPreviews = 0, publishablePreviews = 0, refusedPreviews = 0;
for (const request of REQUESTS) {
  const answer = byId[request.id];
  if (!answer) { previewMismatches.push(`${request.id}: 引擎未作答`); continue; }
  if (answer.refused) { refusedPreviews += 1; continue; }
  let tsPreview = null, tsRefusal = null;
  try { tsPreview = buildSensitivePreview(answer.documents, answer.receipt, request.layout); }
  catch (error) { tsRefusal = error instanceof SensitivePreviewError ? error.code : 'NOT_A_PREVIEW_REFUSAL'; }
  if (tsRefusal !== answer.error) {
    refusalMismatches.push(`${request.id}: ${tsRefusal} vs ${answer.error}`);
    continue;
  }
  if (answer.error !== null) { refusedPreviews += 1; continue; }
  comparedPreviews += 1;
  renderedPreviews += 1;
  if (answer.preview.publishable) publishablePreviews += 1;
  if (canonical(tsPreview) !== canonical(answer.preview)) previewMismatches.push(`${request.id}: 两侧预览不一致`);
}
record('the-two-implementations-agree-on-every-preview', previewMismatches.length === 0 && comparedPreviews > 0,
  previewMismatches.length === 0
    ? `${comparedPreviews} 份预览在两侧逐字节一致（其中 ${publishablePreviews} 份可发布、${comparedPreviews - publishablePreviews} 份的 Agent 栏具名拒绝）`
    : previewMismatches.slice(0, 3).join('; '));
record('the-two-implementations-refuse-the-same-inputs', refusalMismatches.length === 0,
  refusalMismatches.length === 0
    ? `${REQUESTS.length} 组输入在两侧得到相同的预览或相同的拒绝码（拒绝 ${refusedPreviews} 组）`
    : refusalMismatches.slice(0, 3).join('; '));
// The comparison is worthless if every scenario took the same branch.
record('both-branches-of-the-comparison-were-really-taken',
  refusedPreviews > 0 && publishablePreviews > 0 && comparedPreviews - publishablePreviews > 0,
  `两类结果都真的出现过：${publishablePreviews} 份可发布、${comparedPreviews - publishablePreviews} 份未完成案件（外加 ${refusedPreviews} 组具名拒绝）`);
record('the-request-enumeration-agrees-with-the-sweeps-own-count',
  firstSweep?.measurements?.previews === targets.length * SENSITIVE_PREVIEW_LAYOUT_NAMES.length,
  `本文件按 ${targets.length} 案 × ${SENSITIVE_PREVIEW_LAYOUT_NAMES.length} 版式枚举出 `
  + `${targets.length * SENSITIVE_PREVIEW_LAYOUT_NAMES.length} 份预览，引擎侧扫描报出 ${firstSweep?.measurements?.previews ?? '无'} 份`);

// The refusal vocabulary must be producible from this language as well, not only
// known to it: three codes are raised, and the fourth is a produced preview with
// a refused pane - which is the shape this whole layer is about.
const clearedAnswer = byId[`cleared-name/${SENSITIVE_PREVIEW_LAYOUT_NAMES[0]}`];
const blockedAnswer = byId[`unplaced-name/${SENSITIVE_PREVIEW_LAYOUT_NAMES[0]}`];
const refusals = {};
const attempt = (label, call) => {
  try { const value = call(); refusals[label] = value === undefined ? null : value; }
  catch (error) { refusals[label] = error instanceof SensitivePreviewError ? error.code : 'NOT_A_PREVIEW_REFUSAL'; }
};
attempt('unknown-layout', () => buildSensitivePreview(clearedAnswer.documents, clearedAnswer.receipt, 'sideways'));
attempt('unreadable-receipt', () => buildSensitivePreview(clearedAnswer.documents, { previewVersion: 'nope' },
  SENSITIVE_PREVIEW_DEFAULT_LAYOUT));
// The missing-file case needs a *case* with more than one file: handing in one
// fewer document than the receipt describes is the only way to make the receipt
// and the file set disagree about which case this is, and the one-document probe
// is too small to express it.
attempt('missing-file', () => buildSensitivePreview(blockedAnswer.documents.slice(0, 2), blockedAnswer.receipt,
  SENSITIVE_PREVIEW_DEFAULT_LAYOUT));
// The receipt and the file set disagreeing about where a value sits.
const shifted = structuredClone(clearedAnswer.documents);
shifted[0].text = `\u3000${shifted[0].text}`;
attempt('offset-mismatch', () => buildSensitivePreview(shifted, clearedAnswer.receipt, SENSITIVE_PREVIEW_DEFAULT_LAYOUT));
// Reusing an old receipt after a valid supplementary character was appended
// fails source binding. Re-scanning this text must succeed in both languages.
const outside = structuredClone(clearedAnswer.documents);
outside[0].text = `${outside[0].text}\u{1f600}`;
attempt('stale-source-after-supplementary-character', () => buildSensitivePreview(outside, clearedAnswer.receipt, SENSITIVE_PREVIEW_DEFAULT_LAYOUT));
const surrogate = byId['damage/use-a-lone-surrogate'];
attempt('lone-surrogate', () => buildSensitivePreview(surrogate.documents, surrogate.receipt, SENSITIVE_PREVIEW_DEFAULT_LAYOUT));
const supplementary = byId['damage/use-a-character-outside-the-basic-plane'];
record('a-bound-supplementary-character-is-previewed-in-both-languages',
  supplementary?.error === null && supplementary.preview.documents.some(doc => doc.source.text.includes('😀'))
    && canonical(buildSensitivePreview(supplementary.documents, supplementary.receipt, SENSITIVE_PREVIEW_DEFAULT_LAYOUT))
      === canonical(supplementary.preview), '已重新绑定的增补平面字符在两侧预览中均保留。');
// The fourth code is an answer, not an exception: the preview is produced and the
// Agent pane refuses inside it, naming exactly the rows that block it.
refusals['unpublishable-pane'] = buildSensitivePreview(blockedAnswer.documents, blockedAnswer.receipt,
  SENSITIVE_PREVIEW_DEFAULT_LAYOUT).panes.find((pane) => pane.paneId === SENSITIVE_PREVIEW_AGENT_PANE).refusalCode;
record('this-language-can-produce-its-own-refusals',
  refusals['unknown-layout'] === 'SENSITIVE_PREVIEW_LAYOUT_INVALID'
  && refusals['missing-file'] === 'SENSITIVE_PREVIEW_DOCUMENT_UNKNOWN'
  && refusals['unpublishable-pane'] === 'SENSITIVE_PREVIEW_AGENT_UNPUBLISHABLE'
  && ['unreadable-receipt', 'offset-mismatch', 'stale-source-after-supplementary-character', 'lone-surrogate']
    .every((label) => refusals[label] === 'SENSITIVE_PREVIEW_INPUT_INVALID'),
  `渲染侧逐条产出 ${new Set(Object.values(refusals)).size} 类拒绝码（第 4 类以「产出预览＋栏位拒绝」的形态出现），而不是只知道它们的名字`);
// Every code the pin names must have been produced here, so the vocabulary
// cannot outlive the implementation on either side.
const produced = new Set(Object.values(refusals));
record('the-pinned-vocabulary-is-exactly-what-was-produced',
  sensitivePreviewCodeSchema.options.length === produced.size
  && sensitivePreviewCodeSchema.options.every((code) => produced.has(code)),
  `pin 声明的 ${sensitivePreviewCodeSchema.options.length} 类拒绝码在本文件中逐条被真实产生过`);

// ---------------------------------------------------------------------------
// Falsification: each mutation declares, before it is applied, which checks must
// be the ones that catch it.
// ---------------------------------------------------------------------------
const MUTATIONS = [
  { id: 'an-unfinished-case-renders-an-agent-pane',
    intent: '未完成案件照样渲染 Agent 栏，把带洞的草案当成可以交给 Agent 的东西',
    // Two consequences, both declared: the pane no longer refuses, and the
    // refusal vocabulary therefore no longer has a case behind its fourth code.
    expected: ['sweep-an-unfinished-case-refuses-the-agent-pane', 'sweep-every-refusal-is-producible'],
    edits: [["        refused = audience == 'agent' and not publishable", '        refused = False']] },
  { id: 'the-agent-pane-is-no-longer-last',
    intent: '把 Agent 栏从最右挪到最左，让栏位顺序不再表达边界',
    expected: ['sweep-exactly-one-agent-pane-and-it-is-last'],
    edits: [["LAYOUTS = (('full', (PANE_FINDINGS, PANE_SOURCE, PANE_REDACTED)),",
      "LAYOUTS = (('full', (PANE_REDACTED, PANE_FINDINGS, PANE_SOURCE)),"]] },
  { id: 'the-narrow-layout-drops-a-reading-pane',
    intent: '让双栏版式丢掉原文栏——看似更窄，实则换成了另一块屏',
    // Three consequences: the layout no longer carries the comparison, the two
    // layouts are no longer two-and-three columns, and an unfinished case now
    // has no source pane left to keep rendering.
    expected: ['sweep-every-layout-keeps-both-reading-panes', 'sweep-the-two-layouts-really-differ',
      'sweep-an-unfinished-case-refuses-the-agent-pane'],
    edits: [["           ('focused', (PANE_SOURCE, PANE_REDACTED)))", "           ('focused', (PANE_REDACTED,)))"]] },
  { id: 'a-row-is-dropped-from-the-agent-side',
    intent: '让 Agent 侧少一处跨度，两侧不再是同一份文档',
    expected: ['sweep-the-two-panes-key-the-same-occurrences', 'sweep-the-untouched-text-is-identical'],
    edits: [['    for occurrence in occurrences:', '    for occurrence in occurrences[:-1]:']] },
  { id: 'the-source-coordinate-loses-a-character',
    intent: '让原文侧跨度的文本与它自己的偏移对不上',
    expected: ['sweep-the-source-span-holds-the-raw-value'],
    edits: [["                            'text': row['text'], 'token': row['suggestedToken'],",
      "                            'text': row['text'][:-1], 'token': row['suggestedToken'],"]] },
  { id: 'the-agent-coordinate-is-off-by-one',
    intent: '把脱稿侧的跨度末端少算一个字符',
    expected: ['sweep-the-agent-span-holds-the-token', 'sweep-the-untouched-text-is-identical'],
    edits: [["        spans.append({'rowId': occurrence['rowId'], 'start': agent_start, 'end': agent_end})",
      "        spans.append({'rowId': occurrence['rowId'], 'start': agent_start, 'end': agent_end - 1})"]] },
  { id: 'the-draft-gains-a-character-the-engine-never-wrote',
    intent: '往脱稿文本尾部补一个字符：脱稿不再是引擎的脱稿',
    expected: ['sweep-the-untouched-text-is-identical', 'sweep-the-agent-text-is-the-engine-redaction'],
    edits: [["            agent = {'text': agent_text, 'length': len(agent_text),",
      "            agent = {'text': agent_text + '。', 'length': len(agent_text) + 1,"]] },
  { id: 'the-agent-record-smuggles-a-field-beside-the-text',
    intent: '在 Agent 侧记录里加一个字段——文本仍然干净，泄漏不走文本走形状',
    expected: ['sweep-the-agent-record-carries-nothing-else'],
    edits: [["            agent = {'text': agent_text, 'length': len(agent_text),",
      "            agent = {'text': agent_text, 'length': len(agent_text), 'mentionIds': [occurrence['mentionId'] for occurrence in occurrences],"]] },
  { id: 'valid-supplementary-text-is-refused',
    intent: '恢复过时的基本平面限制，观察已绑定的有效增补字符能否继续预览',
    expected: ['sweep-every-refusal-is-producible'],
    edits: [['        if not is_scalar_text(text):',
      '        if not is_scalar_text(text) or any(ord(char) > 0xFFFF for char in text):']] },
  { id: 'control-no-op', intent: '对照组：把一处文本替换成它自己，任何检查都不应因此失败',
    expected: [], edits: [[`PREVIEW_VERSION = '${SENSITIVE_PREVIEW_VERSION}'`,
      `PREVIEW_VERSION = '${SENSITIVE_PREVIEW_VERSION}'`]] },
];

const originalBytes = await readFile(enginePath);
const originalEngine = originalBytes.toString('utf8');
const mutationResults = [];
let restored = false;
try {
  for (const mutation of MUTATIONS) {
    const anchorsOk = mutation.edits.every(([from]) => originalEngine.split(from).length - 1 === 1);
    if (!anchorsOk) {
      mutationResults.push({ id: mutation.id, intent: mutation.intent, anchorsUnique: false, caughtBy: [], ok: false });
      record(`mutation-${mutation.id}`, false, `${mutation.id} 的变异锚点在引擎源码中不唯一，探针会改到别处`);
      continue;
    }
    let mutated = originalEngine;
    for (const [from, to] of mutation.edits) mutated = mutated.replace(from, to);
    await writeFile(enginePath, mutated, 'utf8');
    const tampered = sweepOf();
    const failed = tampered.report === null ? ['harness-crash']
      : tampered.report.checks.filter((check) => !check.ok).map((check) => check.id).sort();
    // Caught means: something failed, and everything that failed was predicted.
    // An unrelated failure is a mismatch rather than a pass - otherwise a
    // mutation that broke a different invariant would be counted as "the probe
    // works".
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
  task: 'T06.2',
  generatedAt: new Date().toISOString(),
  previewVersion: SENSITIVE_PREVIEW_VERSION,
  reviewVersion: SENSITIVE_REVIEW_VERSION,
  resolutionVersion: SENSITIVE_RESOLUTION_VERSION,
  productionReady: false,
  syntheticOnly: true,
  measurements: {
    cases: firstSweep?.measurements?.cases ?? null,
    layouts: firstSweep?.measurements?.layouts ?? null,
    previews: firstSweep?.measurements?.previews ?? null,
    publishablePreviews: firstSweep?.measurements?.publishablePreviews ?? null,
    refusedAgentPanes: firstSweep?.measurements?.refusedAgentPanes ?? null,
    occurrences: firstSweep?.measurements?.occurrences ?? null,
    blockingOccurrences: firstSweep?.measurements?.blockingOccurrences ?? null,
    substitutedCharacters: firstSweep?.measurements?.substitutedCharacters ?? null,
    unfinishedCases: firstSweep?.measurements?.unfinishedCases ?? null,
    layoutColumns: firstSweep?.measurements?.layoutColumns ?? null,
    comparedPreviews, publishableCompared: publishablePreviews, refusedPreviews,
    previewMismatchCount: previewMismatches.length, refusalMismatchCount: refusalMismatches.length,
    caseCorpus: corpus.caseCorpusVersion ?? null, caseCorpusPath,
  },
  refusals,
  mutations: mutationResults,
  sourceSha256,
  checks,
  knownLimitations: [
    `本产物是 T06.2 的交付证据：预览版本 ${SENSITIVE_PREVIEW_VERSION}、清单版本 ${SENSITIVE_REVIEW_VERSION}、解析版本 ${SENSITIVE_RESOLUTION_VERSION}。两个面板坐标由单遍行程算出而不是用 find 搜索——重复值上的搜索会定位到第一处副本，比不定位更危险；本层因此不能对每一处发现都给出「位置正确」的独立证明，只能证明两侧偏移互相一致、且各自跨度持其自身文本。`,
    '未完成案件不产出「有洞的草稿」：任一发现没有实体时该发现没有代称，草稿会留着原值，于是 Agent 栏具名拒绝（SENSITIVE_PREVIEW_AGENT_UNPUBLISHABLE）并列出阻塞行，原文栏照常渲染。代价是律师在未定论期间看不到 Agent 会收到什么；这是刻意的——一块标着「Agent」却显示着原值的面板，正是本任务要消除的混淆。',
    '「区分内部与 Agent」被实现为形状不可表达：Agent 侧记录恰为 text/length/spans，跨度恰为 rowId/start/end，没有任何字段能装下原值、类别或置信度。扫描同时读形状与文本，因为把原值放进文本之外的字段会通过文本检查。',
    '引擎和渲染端均按 Unicode 码位计算偏移，支持基本平面和增补平面字符。孤立代理项无法绑定到 UTF-8 原文，两侧均拒绝。',
    '本层只做预览与定位，不做决定：确认、保留、修改与撤销属 T06.3，批量复核与影响范围预览属 T06.4。清单栏在预览里只是定位索引，可筛选的清单属 T06.1。',
    '本轮 T06.2 使用合成材料核对两种语言的文本投影。P06 的 IPC 接线、案件授权和正式发布由各自的集成验证覆盖。',
    '文档正文会出现在界面上（律师必须看得见原文），而本产物只记录计数、指纹与检查项：产物中不出现任何一份合成文档的正文，也不出现绝对路径。',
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
  ['T06.3', 'T06.4', 'T06.1', 'P06', 'IPC']
    .every((token) => artifact.knownLimitations.some((note) => note.includes(token))),
  '移交账目点名了 T06.3、T06.4、T06.1、IPC 与 P06 的剩余工作，不留隐含任务');

artifact.status = artifact.checks.every((check) => check.ok) ? 'passed' : 'failed';
await mkdir(dirname(artifactPath), { recursive: true });
await writeFile(artifactPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
console.log(`T06.2 preview acceptance: ${artifact.status} (${checks.filter((c) => c.ok).length}/${checks.length} checks)`);
for (const check of checks) if (!check.ok) console.log(`  FAILED ${check.id}: ${check.detail}`);
process.exit(artifact.status === 'passed' ? 0 : 1);

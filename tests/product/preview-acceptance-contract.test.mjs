// The T06.2 evidence file, graded rather than trusted: every number in it is
// recomputed from the case corpus and the bound sources, `status` is recomputed
// from the checks it carries, and the mutation table is required to be an
// *attribution* - each tampered engine names beforehand which invariant must be
// the one that catches it.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  sensitivePreviewCodeSchema, SENSITIVE_PREVIEW_AGENT_PANE, SENSITIVE_PREVIEW_LAYOUT_NAMES,
  SENSITIVE_PREVIEW_READING_PANES, SENSITIVE_PREVIEW_VERSION,
} from '../../desktop/shared/preview-contract.ts';
import { SENSITIVE_REVIEW_VERSION } from '../../desktop/shared/review-contract.ts';
import { SENSITIVE_RESOLUTION_VERSION } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T06.2/preview-acceptance.json');
const caseCorpusPath = join(root, 'python-core/tests/fixtures/sensitive-case-corpus-v1.json');
const pinPath = join(root, 'contracts/review/preview-v1.json');
const digest = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const load = async () => JSON.parse(await readFile(artifactPath, 'utf8'));
// The harness carries three probe cases of its own beside the shared corpus.
const PROBE_CASES = 3;
// The sweep's own report is the bound: a check that vanished from the harness
// must not vanish from the artefact silently.
const SWEEP_CHECKS = 20;

test('the T06.2 status is the aggregate of its own checks, never a written-in conclusion', async () => {
  const artifact = await load();
  assert.equal(artifact.task, 'T06.2');
  assert.equal(artifact.schemaVersion, 1);
  assert.equal(artifact.syntheticOnly, true);
  assert.equal(artifact.productionReady, false);
  assert.equal(artifact.previewVersion, SENSITIVE_PREVIEW_VERSION);
  assert.equal(artifact.reviewVersion, SENSITIVE_REVIEW_VERSION);
  assert.equal(artifact.resolutionVersion, SENSITIVE_RESOLUTION_VERSION);
  assert.ok(artifact.checks.length >= 40, 'every individual check must be carried');
  const ids = artifact.checks.map((check) => check.id);
  assert.equal(new Set(ids).size, ids.length, 'check ids must be unique');
  for (const check of artifact.checks) {
    assert.equal(typeof check.ok, 'boolean', check.id);
    assert.match(check.detail, /[^\s]/, `${check.id} must explain itself`);
    assert.equal(check.detail.includes('\n'), false, `${check.id} must be one line`);
  }
  assert.equal(artifact.status, artifact.checks.every((check) => check.ok) ? 'passed' : 'failed');
  assert.equal(artifact.status, 'passed');
  // The invariant sweep is carried whole, so a failure would name the invariant
  // rather than the report.
  const sweep = artifact.checks.filter((check) => check.id.startsWith('sweep-')).map((check) => check.id);
  assert.equal(sweep.length, SWEEP_CHECKS);
  assert.ok(sweep.includes('sweep-the-agent-record-carries-nothing-else'));
  assert.ok(sweep.includes('sweep-the-untouched-text-is-identical'));
  assert.ok(sweep.includes('sweep-every-refusal-is-producible'));
  assert.equal(artifact.checks.find((check) => check.id === 'the-sweep-checks-are-actually-present').ok, true);
});

test('the deliverable is re-derived from the corpus rather than read back', async () => {
  const artifact = await load();
  const corpus = JSON.parse(await readFile(caseCorpusPath, 'utf8'));
  const { measurements } = artifact;
  assert.equal(measurements.caseCorpus, corpus.caseCorpusVersion);
  assert.equal(measurements.caseCorpusPath, 'python-core/tests/fixtures/sensitive-case-corpus-v1.json');
  // One preview per case and per layout, the corpus cases first in their own
  // order and the harness's probes after them - which is what makes the refusal
  // of the Agent pane measurable at all.
  assert.equal(measurements.previews, (corpus.cases.length + PROBE_CASES) * SENSITIVE_PREVIEW_LAYOUT_NAMES.length);
  assert.equal(measurements.layouts, SENSITIVE_PREVIEW_LAYOUT_NAMES.length);
  assert.deepEqual(measurements.layoutColumns, [2, 3]);
  assert.equal(measurements.cases, corpus.cases.length + PROBE_CASES);
  assert.ok(measurements.publishablePreviews > 0 && measurements.refusedAgentPanes > 0);
  assert.equal(measurements.publishablePreviews + measurements.refusedAgentPanes, measurements.previews);
  assert.ok(measurements.occurrences > 0 && measurements.blockingOccurrences > 0);
  // The case that cannot be finished is named, and it is not the only shape
  // measured: a sweep over cleared cases only would satisfy every count above
  // while measuring nothing about the boundary.
  assert.ok(measurements.unfinishedCases.length > 0);
  // The text really shrinks: an 18-character identifier becomes a token.
  assert.ok(measurements.substitutedCharacters > 0);
  // The two implementations were compared on every enumerated preview, in both
  // directions, and the enumeration itself was required to agree.
  assert.equal(measurements.comparedPreviews, measurements.previews + 1, 'the re-bound supplementary-character case also ran');
  assert.equal(artifact.checks.find(check => check.id === 'a-bound-supplementary-character-is-previewed-in-both-languages')?.ok, true);
  assert.equal(measurements.publishableCompared, measurements.publishablePreviews);
  assert.equal(measurements.previewMismatchCount, 0);
  assert.equal(measurements.refusalMismatchCount, 0);
  // Both branches of the comparison were taken for real.
  assert.ok(measurements.publishableCompared > 0 && measurements.publishableCompared < measurements.comparedPreviews);
  assert.ok(measurements.refusedPreviews > 0);
});

test('the refusal vocabulary is producible in both languages and is exactly the pin', async () => {
  const artifact = await load();
  const refusals = artifact.refusals;
  assert.equal(new Set(Object.values(refusals)).size, sensitivePreviewCodeSchema.options.length,
    'every code must have been produced by some input');
  assert.equal(refusals['unknown-layout'], 'SENSITIVE_PREVIEW_LAYOUT_INVALID');
  assert.equal(refusals['missing-file'], 'SENSITIVE_PREVIEW_DOCUMENT_UNKNOWN');
  assert.equal(refusals['unpublishable-pane'], 'SENSITIVE_PREVIEW_AGENT_UNPUBLISHABLE');
  for (const label of ['unreadable-receipt', 'offset-mismatch', 'stale-source-after-supplementary-character', 'lone-surrogate'])
    assert.equal(refusals[label], 'SENSITIVE_PREVIEW_INPUT_INVALID', label);
  // The vocabulary in the checked-in document must be exactly the codes the
  // artefact proved producible, so the pin cannot outlive the implementation.
  const pin = JSON.parse(await readFile(pinPath, 'utf8'));
  assert.deepEqual([...pin.codes].sort(), [...sensitivePreviewCodeSchema.options].sort());
  for (const code of pin.codes) assert.ok(Object.values(refusals).includes(code), `${code} 在产物里没有被真实触发过`);
  // The boundary and the two layouts are pinned as well, and both layouts keep
  // the reading pair: a narrower preview that dropped the draft would be a
  // different screen rather than a narrower one.
  assert.equal(pin.agentPaneId, SENSITIVE_PREVIEW_AGENT_PANE);
  assert.deepEqual([...pin.readingPaneIds], [...SENSITIVE_PREVIEW_READING_PANES]);
  for (const layout of pin.layouts) {
    assert.equal(layout.paneIds.at(-1), SENSITIVE_PREVIEW_AGENT_PANE);
    for (const pane of SENSITIVE_PREVIEW_READING_PANES) assert.ok(layout.paneIds.includes(pane), layout.layout);
  }
  assert.equal(pin.layouts.find((layout) => layout.layout === 'focused').paneIds.length, 2);
  assert.equal(pin.layouts.find((layout) => layout.layout === 'full').paneIds.length, 3);
});

test('the mutation table is an attribution rather than a body count', async () => {
  const artifact = await load();
  assert.ok(artifact.mutations.length >= 9, '每个可证伪方向都应有自己的变异');
  const ids = artifact.mutations.map((mutation) => mutation.id);
  assert.equal(new Set(ids).size, ids.length);
  const controls = artifact.mutations.filter((mutation) => mutation.control);
  assert.equal(controls.length, 1, '需要一个对照组来证明探针不是「总是失败」');
  const attributions = [];
  for (const mutation of artifact.mutations) {
    assert.match(mutation.intent, /[^\s]/, mutation.id);
    assert.equal(mutation.anchorsUnique, true, `${mutation.id} 的锚点必须唯一`);
    if (mutation.control) {
      assert.equal(mutation.ok, true, mutation.id);
      assert.deepEqual(mutation.caughtBy, [], '对照组不应触发任何失败');
      continue;
    }
    assert.equal(mutation.ok, true, mutation.id);
    assert.ok(mutation.expectedChecks.length > 0, `${mutation.id} 必须事先声明会被哪条检查抓住`);
    assert.ok(mutation.caughtBy.length > 0, `${mutation.id} 必须被某条检查抓住`);
    // Caught *where it was predicted*: a mutation that broke an unrelated
    // invariant must not be counted as the probe working.
    for (const caught of mutation.caughtBy)
      assert.ok(mutation.expectedChecks.includes(caught), `${mutation.id} 被 ${caught} 意外抓住`);
    for (const caught of mutation.caughtBy) assert.match(caught, /^sweep-/);
    attributions.push(mutation.caughtBy.join('|'));
  }
  // Each tampering is diagnosed differently: a bench that failed the same way for
  // every mutation would be unable to say what broke.
  assert.equal(new Set(attributions).size, attributions.length, '每处变异必须被不同的检查组合抓住');
  // The headline invariant has to be the one that catches the mutation that puts
  // an internal fact back on the Agent side - otherwise "it was caught" would be
  // caught by something incidental.
  assert.ok(artifact.mutations.find((mutation) => mutation.id.includes('smuggles'))
    .caughtBy.includes('sweep-the-agent-record-carries-nothing-else'));
  assert.ok(artifact.mutations.find((mutation) => mutation.id.includes('no-longer-last'))
    .caughtBy.includes('sweep-exactly-one-agent-pane-and-it-is-last'));
  // And the engine must have been left exactly as it was found.
  assert.equal(artifact.checks.find((check) => check.id === 'the-tampered-engine-is-restored-byte-for-byte').ok, true);
  assert.equal(artifact.checks.find((check) => check.id === 'the-restored-engine-is-green-again').ok, true);
});

test('the evidence is bound to the current engine, mirror, pins and harness', async () => {
  const artifact = await load();
  assert.ok(Object.keys(artifact.sourceSha256).length >= 14, '每份被测源码都要被绑定');
  for (const [path, hash] of Object.entries(artifact.sourceSha256)) {
    assert.match(path, /^(python-core\/(desensitizer_core\/sensitive\/[a-z_]+\.py|tests\/test_sensitive_(preview|source_binding)\.py)|desktop\/shared\/(preview|review|sensitive)-contract\.ts|contracts\/review\/preview-(v1|document-v1)\.json|tools\/review\/[a-z_-]+\.(py|mjs)|desktop\/shared\/source-binding\.ts|tests\/product\/source-binding\.test\.mjs)$/);
    assert.equal(digest(await readFile(join(root, path), 'utf8')), hash, `stale evidence for ${path}`);
  }
  for (const path of ['python-core/desensitizer_core/sensitive/preview.py',
    'desktop/shared/preview-contract.ts', 'contracts/review/preview-v1.json',
    'contracts/review/preview-document-v1.json',
    'tools/review/preview_harness.py', 'python-core/tests/test_sensitive_preview.py'])
    assert.ok(path in artifact.sourceSha256, `missing binding: ${path}`);
  // The layers behind this one are bound too: the preview is a projection of the
  // findings list, which is a projection of the resolution receipt.
  assert.ok('python-core/desensitizer_core/sensitive/review.py' in artifact.sourceSha256);
  assert.ok('python-core/desensitizer_core/sensitive/resolution.py' in artifact.sourceSha256);
  assert.ok('python-core/desensitizer_core/sensitive/scan.py' in artifact.sourceSha256);
});

test('the artifact records its limitations and no corpus content', async () => {
  const artifact = await load();
  const corpus = JSON.parse(await readFile(caseCorpusPath, 'utf8'));
  assert.ok(artifact.knownLimitations.length >= 5);
  // The limitations a reader would otherwise mistake for defects: why an
  // unfinished case gets a refused pane rather than a draft with a hole, and why
  // the offsets are published but not independently re-derived.
  assert.ok(artifact.knownLimitations.some((note) => note.includes('有洞的草稿')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('基本平面')));
  // Work handed to the next boards must be named rather than left implicit, and
  // the IPC gap must be stated rather than glossed over.
  for (const token of ['T06.1', 'T06.3', 'T06.4', 'P06', 'IPC'])
    assert.ok(artifact.knownLimitations.some((note) => note.includes(token)), token);
  // Evidence is measurements and hashes: no absolute path, no environment path,
  // and none of the synthetic values the corpus carries.
  const serialized = JSON.stringify(artifact);
  assert.doesNotMatch(serialized, /[A-Za-z]:[\\/]|\.runtime|node_modules/);
  const needles = [];
  for (const item of corpus.cases)
    for (const document of item.documents) needles.push(document.text);
  for (const text of needles) {
    // `Buffer.from(<non-hex>, 'hex')` yields an empty buffer, and an empty buffer
    // is a substring of everything - so only needles long enough to be a real
    // leak are searched for.
    if (text.length < 32) continue;
    assert.equal(serialized.includes(text), false, 'artifact leaked corpus content');
  }
  assert.match(artifact.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
});

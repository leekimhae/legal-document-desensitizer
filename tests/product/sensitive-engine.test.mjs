import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { sensitiveCategoryCatalog, sensitivePolicyCodeSchema, sensitiveRuleVariants,
  sensitiveScanCodeSchema, sensitiveScanReceiptSchema } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const python = join(root, '.runtime/python/python.exe');
const corpusPath = join(root, 'python-core/tests/fixtures/sensitive-corpus-v3.json');
const canonical = (value) => JSON.stringify(value, (key, item) => (item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map((name) => [name, item[name]])) : item));

const runPython = (args) => spawnSync(python, ['-B', ...args], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 120_000 });

test('the category, rule, check-digit, context and entity unit suites pass in the fixed embedded runtime', () => {
  for (const suite of ['test_sensitive_categories.py', 'test_sensitive_rules.py', 'test_sensitive_scan.py',
    'test_sensitive_checks.py', 'test_sensitive_context.py', 'test_sensitive_entities.py']) {
    const result = runPython([`python-core/tests/${suite}`]);
    assert.equal(result.status, 0, `${suite}: ${result.error ?? ''}\n${result.stdout}\n${result.stderr}`);
    assert.match(result.stderr, /\bOK\b/, suite);
  }
});

test('the Python catalogue and the TypeScript catalogue are the same pinned data', () => {
  const result = runPython(['tools/sensitive/sensitive_harness.py', 'catalog']);
  assert.equal(result.status, 0, result.stderr);
  const live = JSON.parse(result.stdout);
  assert.equal(canonical(live.catalog), canonical(sensitiveCategoryCatalog),
    'the engine catalogue and the renderer catalogue disagree');
  // The refusal vocabulary is part of the cross-language contract: a renamed
  // code on one side would otherwise surface as an unexplained message.  A set
  // comparison, because the declaration order carries no meaning.
  assert.deepEqual(live.policyCodes.toSorted(), [...sensitivePolicyCodeSchema.options].toSorted());
  assert.deepEqual(live.scanCodes.toSorted(), [...sensitiveScanCodeSchema.options].toSorted());
});

test('the Python variant table and the renderer variant table are the same pinned data', () => {
  const result = runPython(['tools/sensitive/sensitive_harness.py', 'variants']);
  assert.equal(result.status, 0, result.stderr);
  const live = JSON.parse(result.stdout);
  assert.equal(canonical(live), canonical(sensitiveRuleVariants),
    'a variant the engine emits must not be one the renderer cannot name, and vice versa');
  // The vocabulary is compared as sets: the Python side serialises sorted and
  // the declaration order in the renderer carries no meaning.
  assert.deepEqual([...live.evidence].toSorted(), [...sensitiveRuleVariants.evidence].toSorted());
  assert.deepEqual([...live.evidenceStates].toSorted(), [...sensitiveRuleVariants.evidenceStates].toSorted());
  assert.deepEqual([...live.contextStates].toSorted(), [...sensitiveRuleVariants.contextStates].toSorted());
  assert.equal(live.variants.length, sensitiveRuleVariants.variants.length);
  for (const entry of live.variants) {
    const mirrored = sensitiveRuleVariants.variants.find((candidate) => candidate.categoryId === entry.categoryId
      && candidate.variant === entry.variant);
    assert.ok(mirrored, `${entry.categoryId}:${entry.variant} is missing from the renderer table`);
    assert.equal(mirrored.confidencePermille, entry.confidencePermille, entry.variant);
    assert.equal(mirrored.verified, entry.verified, entry.variant);
  }
});

test('the synthetic corpus baseline holds and every real receipt satisfies the offline contract', async () => {
  const result = runPython(['tools/sensitive/sensitive_harness.py', 'corpus']);
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  const corpus = JSON.parse(await readFile(corpusPath, 'utf8'));

  for (const check of report.checks) assert.equal(check.ok, true, `${check.id}: ${check.detail}`);

  // Expectations are bound to the corpus file itself, not to numbers repeated here.
  const labels = corpus.documents.reduce((sum, document) => sum + document.labels.length, 0);
  assert.equal(report.totals.documents, corpus.documents.length);
  assert.equal(report.totals.labelCount, labels);
  assert.equal(report.totals.matchedLabelCount, labels, '关键结构化字段必须零已知漏检');
  assert.equal(report.totals.unexpectedCount, 0);
  assert.equal(report.totals.residueFindingCount, 0);
  assert.equal(report.totals.recallPermille, 1000);
  assert.ok(report.totals.precisionPermille > 0 && report.totals.precisionPermille <= 1000);
  assert.equal(report.totals.findingCount, report.documents.reduce((sum, document) => sum + document.findingCount, 0));

  // T05.2: the check-digit, date and context rules are measured, not asserted.
  // The counts come from the corpus file, so a corpus edit that quietly drops an
  // expectation fails here rather than shrinking the measurement.
  const sum = (field) => corpus.documents.reduce((total, document) => total + document[field].length, 0);
  assert.equal(report.totals.mustMatchCount, sum('mustMatch'));
  assert.equal(report.totals.matchedMustMatchCount, report.totals.mustMatchCount,
    '必须命中候选要带着指定变体、验证状态与上下文出现');
  assert.equal(report.totals.vetoedExpectationCount, sum('vetoed'));
  // The reduction T05.2 promised: no residual false positive may come from a
  // shape guess any more, and precision must beat T05.1's 875‰ baseline.
  assert.equal(report.totals.shapeOnlyFalsePositiveCount, 0);
  assert.equal(report.totals.integrityOnlyFalsePositiveCount, report.totals.knownFalsePositiveCount);
  assert.ok(report.totals.precisionPermille > 875, `T05.1 基线为 875‰，实测 ${report.totals.precisionPermille}‰`);
  // Verified and unverified partition the findings, and the demotion path must
  // actually be exercised - an all-verified corpus would not cover it.
  assert.equal(report.totals.verifiedCount + report.totals.unverifiedCount, report.totals.findingCount);
  assert.ok(report.totals.unverifiedCount > 0, '降级为 -unverified 的路径必须被语料走到');
  // T05.2 replaced directory-priority arbitration with definitional fields and
  // context; T05.3 then restores supersession as a normal, *recorded* outcome
  // rather than a silent drop.  With twelve categories one span can satisfy two
  // rules at once - an 18-digit account also looks like a credit code - and the
  // losing claim has to be counted per category.  What must hold is therefore
  // not that the total is zero, but that every document's receipt accounts for
  // the arbitration and that the per-document detail adds up to the corpus total.
  assert.ok(report.totals.supersededCount > 0,
    '十二类目下必然出现同一串被两类同时主张的情形，该裁决路径必须被语料走到');
  assert.equal(report.totals.supersededCount,
    report.documents.reduce((total, document) => total + document.receipt.stats.supersededCount, 0),
    '被裁决落败的候选必须逐份回执可核');
  for (const document of report.documents) {
    const source = corpus.documents.find((entry) => entry.id === document.id);
    assert.ok(source, document.id);
    assert.equal(document.textLength, source.text.length, document.id);
    assert.deepEqual(document.disabled, [], document.id);
  }

  // The engine's own receipts, not a hand-written sample, must satisfy the
  // contract the offline side will enforce.
  assert.equal(report.documents.length, corpus.documents.length);
  for (const document of report.documents) {
    const parsed = sensitiveScanReceiptSchema.safeParse(document.receipt);
    assert.equal(parsed.success, true, `${document.id}: ${JSON.stringify(parsed.error?.issues?.slice(0, 2))}`);
    assert.equal(parsed.data.findings.length, document.findingCount, document.id);
  }
  // The corpus is synthetic and must stay that way: no digest or path leaks in.
  assert.equal(JSON.stringify(report).includes('sourceSha256'), false);
});

test('the evidence artifact is bound to the current engine sources and corpus', async () => {
  const artifact = JSON.parse(await readFile(join(root, 'artifacts/T05.1/sensitive-engine-acceptance.json'), 'utf8'));
  const digest = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');
  for (const [path, hash] of Object.entries(artifact.sourceSha256))
    assert.equal(digest(await readFile(join(root, path), 'utf8')), hash, `stale evidence for ${path}`);
  assert.equal(digest(await readFile(corpusPath, 'utf8')), artifact.corpusSha256);
});

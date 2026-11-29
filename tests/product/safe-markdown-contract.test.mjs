// The safe-Markdown contract (`safe-markdown-v1`, T07.1), graded rather than
// trusted.
//
// The engine is Python and the renderer is TypeScript, and the only thing keeping
// them from disagreeing about what a report *is* is this file and the pin it
// reads.  So the questions asked here are the ones a reader would otherwise have
// to take on faith: is the checked-in pin what the engine actually prints, is the
// schema a rule that refuses a falsified report rather than a description that
// happens to fit the real one, and - the one that would be invisible - are the
// offsets *code points*?
//
// The last one is why this board exists in this shape.  `len(text)` is a code-point
// count in Python and a UTF-16 unit count in JavaScript, and they differ by exactly
// the astral characters - which is to say, by exactly the characters this layer
// removes: U+E0000 tag characters, U+1D173 musical controls, U+E0100 variation
// selectors.  A JavaScript reader that highlights `source.slice(finding.start,
// finding.end)` is off by one for every such character before the construct, and
// nothing about the result looks wrong.  The corpus therefore has to carry an
// astral character for the check to be a claim about something, and the assertion
// that it does is written here rather than left to the reader.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  SAFE_MARKDOWN_GUARD_CODES, SAFE_MARKDOWN_INVISIBLE_RANGES, SAFE_MARKDOWN_KINDS,
  SAFE_MARKDOWN_VERSION, applyRemovals, isInvisibleCodepoint, safeMarkdownContract,
  safeMarkdownContractSchema, safeMarkdownReportSchema, SafeMarkdownError,
} from '../../desktop/shared/safe-markdown-contract.ts';

const root = resolve('.');
const python = join(root, '.runtime/python/python.exe');
const pinPath = join(root, 'contracts/publish/safe-markdown-v1.json');
const fixturePath = join(root, 'tests/product/fixtures/safe-markdown-materials.json');
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
const canonical = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.keys(value).sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
};
const harness = (command, input) => {
  const result = spawnSync(python, ['-X', 'utf8', '-B', 'tools/review/safe_markdown_harness.py', command],
    { cwd: root, encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
  assert.equal(result.status, 0, `${command} must run: ${result.stderr}`);
  return JSON.parse(result.stdout);
};

const fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
const releaseId = fixture.releaseId;
const caseIds = fixture.cases.map((entry) => entry.caseId);
const sourceOf = (caseId) => fixture.cases.find((entry) => entry.caseId === caseId)
  .documents[0].markdown;
const reports = harness('plans', JSON.stringify({ cases: caseIds })).results;
const reported = reports.filter((entry) => entry.report);
const reportOf = (caseId) => reports.find((entry) => entry.caseId === caseId).report;

test('the checked-in pin is what both implementations print', async () => {
  const pin = JSON.parse(await readFile(pinPath, 'utf8'));
  const engine = harness('contract');
  // Compared as data rather than as text: `json.dumps(sort_keys=True)` and
  // `JSON.stringify` disagree about key order, and a check that went red for the
  // printing rather than the content would teach a reader to ignore it.
  for (const key of Object.keys(pin))
    assert.equal(canonical(pin[key]), canonical(engine[key]), `pin and engine disagree about ${key}`);
  assert.deepEqual(Object.keys(pin).sort(), Object.keys(engine).sort(),
    'the engine prints exactly the keys the pin carries');
  // And the pin is the TypeScript contract's own value, so the document the
  // renderer reads is not a third opinion.
  assert.equal(canonical(pin), canonical(safeMarkdownContract),
    'the checked-in pin is the TypeScript contract, printed');
  assert.ok(safeMarkdownContractSchema.safeParse(pin).success, 'the pin satisfies its own schema');
});

test('the contract states the vocabulary the engine removes by', () => {
  assert.equal(SAFE_MARKDOWN_VERSION, 'safe-markdown-v1');
  // The codepoint count is *derived* from the ranges on both sides rather than
  // pinned as a number: two languages agreeing on seventeen ranges is a claim a
  // reader can check, and two agreeing on 488 numbers is not.
  const counted = SAFE_MARKDOWN_INVISIBLE_RANGES
    .reduce((total, [start, end]) => total + (end - start + 1), 0);
  assert.equal(safeMarkdownContract.invisibleCodepointCount, counted);
  assert.equal(counted, 488);
  const codepoints = [];
  for (const [start, end] of SAFE_MARKDOWN_INVISIBLE_RANGES)
    for (let value = start; value <= end; value += 1) codepoints.push(value);
  assert.equal(codepoints.length, counted, 'every codepoint of every range is counted once');
  assert.ok(codepoints.every((value) => isInvisibleCodepoint(value)),
    'the predicate and the ranges agree in both directions');
  assert.ok([0x41, 0x4e00, 0x1f642].every((value) => !isInvisibleCodepoint(value)),
    'an ordinary letter, a CJK character and an emoji are not invisible here');
  // The kinds and the families are a partition, and the pin says so.
  assert.equal(safeMarkdownContract.kinds.length, SAFE_MARKDOWN_KINDS.length);
  assert.equal(new Set(Object.values(safeMarkdownContract.kindFamily)).size,
    safeMarkdownContract.families.length);
  assert.deepEqual(safeMarkdownContract.guardCodes, [...SAFE_MARKDOWN_GUARD_CODES]);
});

test('the schema is a rule and not a description of itself', () => {
  const vectors = reportOf('vectors');
  const lies = [
    ['a finding in a family of its own choosing', 'belongs to its kind',
      (copy) => { copy.findings[0].family = copy.findings[0].family === 'egress' ? 'hidden' : 'egress'; }],
    ['a finding longer than the span it names', 'as long as the span it names',
      (copy) => { copy.findings[0].length += 1; }],
    ['removals that are out of order', 'ordered, disjoint and inside',
      (copy) => { copy.findings.find((one) => one.removals.length > 1).removals.reverse(); }],
    ['a pass that reads a text it was not handed', 'reads the text the pass before it wrote',
      (copy) => { copy.documents[0].roundDetails[1].inputDigest = '0'.repeat(64); }],
    ['a field of its own, which could carry the removed text', 'Unrecognized key',
      (copy) => { copy.findings[0].text = '被删掉的那几个字'; }],
    ['a codepoint outside this layer\u2019s own table', 'own table',
      (copy) => { copy.findings.find((one) => one.kind === 'invisible-character').codepoint = 0x41; }],
    ['a kind tally that is not the length of its list', 'length of its own list',
      (copy) => { copy.byKind[0].count += 1; }],
    ['a document addressed outside this release', 'addressed inside this release',
      (copy) => { copy.documents[0].path = copy.documents[0].path.replace(releaseId, 'ffffffff-ffff-4fff-8fff-ffffffffffff'); }],
  ];
  for (const [name, why, bite] of lies) {
    const copy = structuredClone(vectors);
    bite(copy);
    const parsed = safeMarkdownReportSchema.safeParse(copy);
    assert.equal(parsed.success, false, `the schema must refuse ${name}`);
    // "It was refused" would leave a rule that fired for an unrelated reason
    // looking tested, so the refusal has to be the one this lie is about.
    assert.ok(parsed.error.issues.some((issue) => issue.message.includes(why)),
      `${name} must be refused for its own reason, got: ${parsed.error.issues.map((i) => i.message).join(' | ')}`);
  }
  // And the honest report is not refused, or the "rule" would be "refuse everything".
  assert.ok(safeMarkdownReportSchema.safeParse(vectors).success,
    'the engine\u2019s own report passes the same schema');
});

test('the engine produced no report the renderer would refuse', () => {
  assert.ok(reported.length >= 4, `at least four cases produced a report, got ${reported.length}`);
  for (const entry of reported) {
    const parsed = safeMarkdownReportSchema.safeParse(entry.report);
    assert.ok(parsed.success,
      `${entry.caseId} must satisfy the schema: ${parsed.success ? '' : parsed.error.issues[0]?.message}`);
    assert.equal(entry.report.publishVersion, SAFE_MARKDOWN_VERSION);
  }
});

test('every offset is a code point, and the corpus keeps that measurable', () => {
  const astral = caseIds.filter((caseId) => Array.from(sourceOf(caseId)).length !== sourceOf(caseId).length);
  assert.ok(astral.length >= 1,
    'the corpus must carry an astral character, or "offsets are code points" is a claim about nothing');
  for (const entry of reported) {
    const document = entry.report.documents[0];
    const points = Array.from(sourceOf(entry.caseId));
    assert.equal(document.sourceLength, points.length,
      `${entry.caseId}: sourceLength is a code-point count`);
  }
  // And in the astral case the two readings really do differ, so the assertion
  // above is not passing because the corpus happens to be all-BMP.
  for (const caseId of astral)
    assert.notEqual(Array.from(sourceOf(caseId)).length, sourceOf(caseId).length,
      `${caseId}: code points and UTF-16 units differ by exactly the astral characters`);
  // The rule is executable, not advisory.  In the astral case one astral character
  // puts the two readings out of step by one, so the *same numeric range* selects
  // different text - and a numeric range is exactly what a report carries.  That
  // is the bug this contract has to prevent, so it is measured rather than warned
  // about.
  const caseId = astral[0];
  const source = sourceOf(caseId);
  const points = Array.from(source);
  const last = points.length - 1;
  assert.equal(points[last], '。', 'the case ends with a full stop, and an astral character sits before it');
  assert.equal(source.slice(source.length - 1), '。', 'the same character is the last unit of the UTF-16 string');
  assert.notEqual(source.slice(last, last + 1), points[last],
    'the code-point index, read against the UTF-16 string, selects a different character');
});

test('the renderer recomputes the safe text the engine computed', () => {
  for (const entry of reported) {
    const document = entry.report.documents[0];
    let current = sourceOf(entry.caseId);
    for (const detail of document.roundDetails) {
      const removals = document.findings.filter((one) => one.round === detail.round)
        .flatMap((one) => one.removals);
      current = applyRemovals(current, removals);
      assert.equal(sha256(current), detail.outputDigest,
        `${entry.caseId} pass ${detail.round} reads what the pass before it wrote`);
    }
    assert.equal(sha256(current), document.safeDigest, `${entry.caseId} safe text`);
    assert.equal(current.length, Array.from(current).length,
      'the safe text of this corpus has no astral character left, so its length is unambiguous');
  }
});

test('applyRemovals refuses an overlap rather than guessing a deletion order', () => {
  assert.equal(applyRemovals('abcdef', [{ start: 1, end: 3 }]), 'adef');
  assert.equal(applyRemovals('abcdef', [{ start: 3, end: 4 }, { start: 1, end: 2 }]), 'acef',
    'the removals are applied in order regardless of how they were listed');
  assert.throws(() => applyRemovals('abcdef', [{ start: 1, end: 3 }, { start: 2, end: 4 }]),
    (error) => error instanceof SafeMarkdownError
      && error.code === 'SENSITIVE_PUBLISH_REMOVALS_OVERLAP');
  assert.throws(() => applyRemovals('abcdef', [{ start: 3, end: 2 }]),
    (error) => error instanceof SafeMarkdownError
      && error.code === 'SENSITIVE_PUBLISH_REMOVALS_OVERLAP');
});

test('the engine refuses the one thing it must and never reaches a guard', () => {
  const sweep = harness('sweep');
  // The eight-layer nest in the corpus peels one layer per pass, so it cannot
  // reach a fixed point inside the round budget: the engine declines it by name
  // rather than handing back a half-cleaned text.
  assert.deepEqual(sweep.measurements.refusedCases, { deep: 'SENSITIVE_PUBLISH_NOT_CONVERGED' });
  // The guards exist for this layer contradicting itself.  A well-formed document
  // reaching one would mean the guard fires on correct work.
  assert.deepEqual(sweep.measurements.guardsRaised, []);
  assert.ok(sweep.checks.every((check) => check.ok),
    `the sweep must be green: ${sweep.checks.filter((check) => !check.ok).map((c) => c.id).join(', ')}`);
  assert.ok(sweep.checks.length >= 28, 'the sweep measures a real number of things');
  // Each check explains itself, one line, with a measured value in it.
  for (const check of sweep.checks) {
    assert.ok(check.detail.trim() && !check.detail.includes('\n') && check.detail.length <= 400,
      `${check.id} must explain itself in one line`);
  }
});


test('BUG-11 CSS removals preserve reviewed text and round-trip through the desktop schema', () => {
  const source = '𠮷<span style="background:url(file:///private.png)" '
    + 'style="cursor:url(&#104;ttps://outside.example/pixel)" title="已复核">正文</span>';
  const { documentId, path } = fixture.cases[0].documents[0];
  const document = { documentId, path, markdown: source };
  const request = { releaseId, documents: [document] };
  const result = spawnSync(python, ['-B', '-c',
    'import json,sys,os; sys.path.insert(0,os.getcwd()); '
    + 'from desensitizer_core.publish import safe_markdown as sm; '
    + 'r=json.load(sys.stdin); print(json.dumps(sm.sanitize(r["documents"],r["releaseId"])))'],
  { cwd: join(root, 'python-core'), encoding: 'utf8', input: JSON.stringify(request),
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  assert.equal(result.status, 0, result.stderr);
  const report = safeMarkdownReportSchema.parse(JSON.parse(result.stdout));
  let safe = source;
  for (const round of report.documents[0].roundDetails) {
    const removals = report.documents[0].findings.filter((item) => item.round === round.round)
      .flatMap((item) => item.removals);
    safe = applyRemovals(safe, removals);
    assert.equal(sha256(safe), round.outputDigest);
  }
  assert.equal(safe, '𠮷<span   title="已复核">正文</span>');
  assert.equal(report.stats.refusedReferenceCount, 2);
  assert.doesNotMatch(JSON.stringify(report), /private|outside/);
});

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const directory = dirname(fileURLToPath(import.meta.url));
const digest = raw => createHash('sha256').update(raw).digest('hex');
const read = name => {
  assert.match(name, /^[a-z0-9][a-z0-9.-]*$/u, 'Only named local archive files may be read');
  const path = join(directory, name);
  assert.ok(lstatSync(path).isFile() && !lstatSync(path).isSymbolicLink(), name);
  return readFileSync(path);
};
const json = name => JSON.parse(read(name));
const linesOf = raw => raw.toString('utf8').match(/[^\n]*(?:\n|$)/gu).filter(Boolean);
const expectedFiles = [
  'run-full.mjs', 'summarize-regression.mjs',
  'full-test-start.json', 'full-test-result.json', 'full-test.stdout.log', 'full-test.stderr.log',
  'demo-test-start.json', 'demo-test-result.json', 'demo-test.stdout.log', 'demo-test.stderr.log',
  'regression-result.json', 'regression-summary.json', 'failure-details.md',
  'full-run-input-stability.json', 'full-run-input-stability-during.json',
].sort();
const gateKeys = ['functionalAcceptance', 'formalAcceptance', 'cleanEnvironmentVerified',
  'distributionAllowed', 'productionReady', 'powerLossTested', 'wb09HandoffReady'];
const runStartCommit = 'f5e6498a2c079ab46a7e9dd421ffe7ad0d48ef39';
const documentationHead = '1db4959c1d23f5ef51cf3db5e77f3b5c7c016f05';
const expectedCounts = {
  'full-test': { tests: 2198, suites: 0, pass: 2134, fail: 64, cancelled: 0, skipped: 0, todo: 0 },
  'demo-test': { tests: 81, suites: 0, pass: 81, fail: 0, cancelled: 0, skipped: 0, todo: 0 },
};

function verifyPin(pin) {
  const raw = read(pin.path);
  assert.equal(raw.length, pin.bytes, pin.path + ' byte length');
  assert.equal(digest(raw), pin.sha256, pin.path + ' SHA-256');
}
function verifyNoPromotion(scope, summary) {
  assert.equal(scope.regressionStatus, 'FAILED');
  assert.equal(scope.allRequiredTestsPassed, false);
  assert.equal(summary.allCommandsExitZero, false);
  assert.equal(scope.otherComputerTarget.status, 'NOT_RUN');
  assert.equal(scope.sourceContext.fullTreePinnedForEntireRun, false);
  assert.equal(scope.sourceContext.currentWorkingTreeValidated, false);
  assert.deepEqual(Object.keys(scope.gates).sort(), [...gateKeys].sort());
  for (const gate of gateKeys) assert.equal(scope.gates[gate], false, 'GATE_PROMOTION: ' + gate);
  for (const gate of gateKeys.filter(key => key !== 'powerLossTested')) {
    assert.equal(summary[gate], false, 'SUMMARY_GATE_PROMOTION: ' + gate);
  }
  assert.equal(scope.softwareOnly, true);
  assert.equal(scope.companionNoticesMerged, false);
  assert.equal(scope.pausedInflectionCompositionResumed, false);
}

test('15 named completed source files retain raw bytes and the initial scope snapshot is unchanged', () => {
  const scope = json('continuation-scope.json');
  assert.deepEqual(scope.files.map(pin => pin.path).sort(), expectedFiles);
  assert.equal(new Set(scope.files.map(pin => pin.path)).size, expectedFiles.length);
  for (const pin of scope.files) verifyPin(pin);
  assert.equal(scope.preservedInitialSnapshot.path, '../archive-scope.json');
  const initialRaw = readFileSync(join(directory, '..', 'archive-scope.json'));
  assert.equal(initialRaw.length, scope.preservedInitialSnapshot.bytes);
  assert.equal(digest(initialRaw), scope.preservedInitialSnapshot.sha256);
  const initial = JSON.parse(initialRaw);
  assert.equal(initial.fullTestEvidence, 'DEFERRED_TO_PARENT');
  assert.match(initial.scope, /no full regression verdict/u);
  assert.match(scope.initialSnapshotInterpretation, /historical/u);
});

test('terminal and start receipts match log hashes, commands, process identities and actual durations', () => {
  const summary = json('regression-summary.json');
  const regression = json('regression-result.json');
  assert.deepEqual(summary.commands.map(command => command.label), ['full-test', 'demo-test']);
  assert.equal(summary.terminalReceiptsValidated, true);
  assert.equal(summary.startAndFinishGenerationsMatched, true);
  assert.equal(summary.inputs.length, 10);
  assert.equal(new Set(summary.inputs.map(pin => pin.path)).size, 10);
  for (const pin of summary.inputs) verifyPin(pin);
  const inputMap = new Map(summary.inputs.map(pin => [pin.path, pin]));
  for (const command of summary.commands) {
    const label = command.label;
    const start = json(label + '-start.json');
    const terminal = json(label + '-result.json');
    assert.deepEqual(regression[label === 'full-test' ? 'full' : 'demo'], terminal);
    for (const key of ['command', 'startedAt', 'pid']) {
      assert.equal(start[key], terminal[key], label + ' ' + key);
      assert.equal(command[key], terminal[key], label + ' ' + key);
    }
    assert.equal(command.startReceiptPath, label + '-start.json');
    assert.equal(command.sourceCommit, start.sourceCommit);
    assert.equal(command.cwd, start.cwd);
    assert.equal(typeof command.cwd, 'string');
    assert.ok(command.cwd.length > 0);
    assert.equal(command.finishedAt, terminal.finishedAt);
    assert.equal(command.exitCode, terminal.exitCode);
    assert.equal(command.signal, terminal.signal);
    assert.equal(command.signal, null);
    assert.equal(command.durationMs, Date.parse(terminal.finishedAt) - Date.parse(start.startedAt));
    assert.ok(command.durationMs > 0);
    assert.deepEqual(command.stdout, inputMap.get(label + '.stdout.log'));
    assert.deepEqual(command.stderr, inputMap.get(label + '.stderr.log'));
  }
  assert.equal(regression.full.command, 'pnpm test');
  assert.equal(regression.demo.command, 'pnpm --dir demo test');
  assert.equal(regression.full.exitCode, 1);
  assert.equal(regression.demo.exitCode, 0);
  assert.equal(summary.commands[0].durationMs, 9654664);
  assert.equal(summary.commands[1].durationMs, 5428);
  assert.equal(summary.summedCommandDurationMs, 9660092);
  assert.equal(summary.elapsedWallMs, 9660093);
  assert.ok(Date.parse(regression.demo.startedAt) >= Date.parse(regression.full.finishedAt));
});

test('reported product and Demo counts match the complete raw Node summary groups', () => {
  const summary = json('regression-summary.json');
  for (const command of summary.commands) {
    assert.equal(command.summaryGroups.length, 1);
    assert.deepEqual(command.observedTotals, expectedCounts[command.label]);
    const group = command.summaryGroups[0];
    assert.equal(group.complete, true);
    assert.deepEqual(group.counts, expectedCounts[command.label]);
    const rawLines = linesOf(read(command.stdout.path));
    assert.equal(rawLines.slice(group.lineStart - 1, group.lineEnd).join(''), group.rawSummary);
    const actual = {};
    for (const line of group.rawSummary.trim().split(/\r?\n/u)) {
      const match = /^ℹ (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms) (\d+(?:\.\d+)?)$/u.exec(line);
      assert.ok(match, line);
      actual[match[1]] = Number(match[2]);
    }
    const { duration_ms: duration, ...counts } = actual;
    assert.deepEqual(counts, expectedCounts[command.label]);
    assert.equal(duration, group.reportedDurationMs);
    assert.equal(duration, command.reportedTestDurationMs);
    assert.equal(counts.tests, counts.pass + counts.fail + counts.cancelled + counts.skipped + counts.todo);
    assert.deepEqual(command.parseIssues, []);
  }
  assert.deepEqual(summary.observedTotals, {
    tests: 2279, suites: 0, pass: 2215, fail: 64, cancelled: 0, skipped: 0, todo: 0,
  });
  assert.equal(summary.separateDemoRun, true);
  assert.match(summary.countScope, /no test identity deduplication/u);
});

test('all 64 final failure blocks, source locations and raw errors match stdout and the readable report', () => {
  const summary = json('regression-summary.json');
  const markdown = read('failure-details.md').toString('utf8');
  for (const command of summary.commands) {
    const rawLines = linesOf(read(command.stdout.path));
    const markers = rawLines.flatMap((line, index) => line.trim() === '✖ failing tests:' ? [index] : []);
    if (command.label === 'demo-test') {
      assert.deepEqual(markers, []);
      assert.equal(command.finalFailingSection, null);
      assert.deepEqual(command.failureDetails, []);
      continue;
    }
    assert.equal(markers.length, 1);
    const marker = markers.at(-1);
    const finalSection = command.finalFailingSection;
    assert.equal(finalSection.lineStart, marker + 1);
    assert.equal(finalSection.lineEnd, rawLines.length);
    assert.equal(finalSection.raw, rawLines.slice(marker).join(''));
    assert.equal(finalSection.earlierMarkers, 0);
    const starts = rawLines.flatMap((line, index) => index > marker && /^test at /u.test(line) ? [index] : []);
    assert.equal(starts.length, 64);
    assert.equal(command.failureDetails.length, 64);
    assert.equal(command.extractedFailureBlocks, 64);
    for (const [index, failure] of command.failureDetails.entries()) {
      const start = starts[index], end = starts[index + 1] ?? rawLines.length;
      const rawBlock = rawLines.slice(start, end).join('');
      assert.equal(failure.ordinal, index + 1);
      assert.equal(failure.lineStart, start + 1);
      assert.equal(failure.lineEnd, end);
      assert.equal(failure.rawFailureBlock, rawBlock);
      assert.equal(failure.rawFailureBlockSha256, digest(Buffer.from(rawBlock)));
      const location = /^test at (.*):(\d+):(\d+)\r?\n?$/u.exec(rawLines[start]);
      assert.ok(location);
      assert.deepEqual(failure.location, {
        raw: location[1] + ':' + location[2] + ':' + location[3],
        path: location[1], line: Number(location[2]), column: Number(location[3]),
      });
      const titleIndex = rawLines.findIndex((line, lineIndex) => lineIndex > start && lineIndex < end && /^✖ /u.test(line));
      assert.ok(titleIndex > start);
      assert.equal(failure.rawTitle, rawLines[titleIndex].trimEnd().slice(2));
      const title = /^(.*) \((\d+(?:\.\d+)?)ms\)$/u.exec(failure.rawTitle);
      assert.ok(title, failure.rawTitle);
      assert.equal(failure.name, title[1]);
      assert.equal(failure.reportedDurationMs, Number(title[2]));
      assert.equal(failure.rawErrorBlock, rawLines.slice(titleIndex + 1, end).join(''));
      assert.ok(markdown.includes(rawBlock), 'Readable report omitted raw block ' + failure.ordinal);
      assert.ok(markdown.includes('Source stdout lines: ' + failure.lineStart + '–' + failure.lineEnd + '.'));
    }
  }
  assert.equal(summary.extractedFailureBlocks, 64);
});

test('archived pure parser reproduces stored counts and failure extraction without launching or writing', async () => {
  const summary = json('regression-summary.json');
  assert.equal(summary.parser.path, 'summarize-regression.mjs');
  assert.equal(summary.parser.sha256, digest(read(summary.parser.path)));
  const { parseCompletedLog } = await import('./summarize-regression.mjs');
  for (const command of summary.commands) {
    const reparsed = parseCompletedLog(read(command.stdout.path).toString('utf8'));
    for (const [key, value] of Object.entries(reparsed)) assert.deepEqual(command[key], value, command.label + ' ' + key);
  }
});

test('source context retains both stability receipts and distinguishes f5 run start from 1db documentation commits', () => {
  const scope = json('continuation-scope.json');
  const summary = json('regression-summary.json');
  const start = json('full-test-start.json');
  const current = json('full-run-input-stability.json');
  const during = json('full-run-input-stability-during.json');
  assert.equal(start.sourceCommit, runStartCommit);
  assert.equal(summary.sourceCommit, runStartCommit);
  assert.deepEqual(summary.fullRunStart, start);
  assert.equal(json('demo-test-start.json').sourceCommit, documentationHead);
  assert.deepEqual(summary.sourceContext.record, current);
  verifyPin(summary.sourceContext);
  assert.equal(summary.sourceContext.runStartCommit, start.sourceCommit);
  assert.equal(summary.sourceContext.runStartCwd, start.cwd);
  assert.equal(summary.sourceContext.fullTreePinnedForEntireRun, false);
  assert.match(summary.sourceContext.interpretation, /entire tree was not held/u);
  assert.match(summary.sourceCommitMeaning, /not a whole-tree pin/u);
  assert.deepEqual(scope.runStart, start);
  assert.equal(scope.sourceContext.documentationAndEvidenceCommit, documentationHead);
  assert.equal(scope.sourceContext.productTestToolInputsStableDuringRun, true);
  for (const [name, receipt] of [['current', current], ['during', during]]) {
    const pinned = scope.sourceContext[name];
    verifyPin(pinned);
    assert.deepEqual(pinned.record, receipt);
    assert.equal(receipt.CurrentHead, documentationHead);
    assert.equal(receipt.ProductTestToolInputsUnchangedSinceRunStart, true);
    assert.equal(receipt.DiffExitCode, 0);
    assert.match(receipt.Note, /Documentation and archived evidence were committed during the run/u);
  }
  assert.match(scope.sourceContext.interpretation, /saved assertions/u);
  assert.match(scope.sourceContext.interpretation, /not a claim about the current working tree/u);
});

test('failed regression and NOT_RUN target cannot promote any acceptance or distribution gate', () => {
  const scope = json('continuation-scope.json');
  const summary = json('regression-summary.json');
  verifyNoPromotion(scope, summary);
  assert.deepEqual(scope.productResult, { exitCode: 1, tests: 2198, pass: 2134, fail: 64 });
  assert.deepEqual(scope.demoResult, { exitCode: 0, tests: 81, pass: 81, fail: 0 });
  for (const gate of gateKeys) {
    const changed = structuredClone(scope);
    changed.gates[gate] = true;
    assert.throws(() => verifyNoPromotion(changed, summary), /GATE_PROMOTION/u);
  }
  for (const [object, key, value] of [
    [scope, 'regressionStatus', 'PASSED'],
    [scope, 'allRequiredTestsPassed', true],
    [summary, 'allCommandsExitZero', true],
  ]) {
    const changed = structuredClone(object);
    changed[key] = value;
    assert.throws(() => verifyNoPromotion(object === scope ? changed : scope, object === summary ? changed : summary));
  }
  const changedTarget = structuredClone(scope);
  changedTarget.otherComputerTarget.status = 'PASSED';
  assert.throws(() => verifyNoPromotion(changedTarget, summary));
});

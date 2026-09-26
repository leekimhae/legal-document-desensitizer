// The WB-04a window runner accepts only the complete, current run's evidence.
export const requiredPhaseChecks = Object.freeze({
  setup: Object.freeze(['trustedWindowCreated', 'workspaceCreatedThroughRenderer',
    'emptyStatusThroughSidecar']),
  status: Object.freeze(['openedThroughRenderer', 'currentAndUnclaimedCoexist',
    'statusReadPreservesDisk', 'switchRefusesOldCase', 'windowStatusScreenshot']),
  restart: Object.freeze(['openedAfterProcessRestart', 'statePreserved',
    'statusReadPreservesDisk']),
  fault: Object.freeze(['invalidLedgerNamedRefusal', 'invalidLedgerNotRepaired',
    'failedCleanupBlocksSwitch', 'blockedStatusRefused']),
});

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const keys = (value) => Object.keys(value).sort();
const complete = (phase, checks) => checks && typeof checks === 'object'
  && !Array.isArray(checks) && same(keys(checks), [...requiredPhaseChecks[phase]].sort())
  && requiredPhaseChecks[phase].every((name) => checks[name] === true);

export function phaseOutcome(output, exit, phase, runId) {
  const lines = String(output).trim().split(/\r?\n/u);
  const tail = lines.slice(-12).join('\n');
  const fail = (why) => ({ ok: false, message: `${phase}: ${why}; exit=${String(exit.code)} `
    + `signal=${String(exit.signal ?? '')} timeout=${Boolean(exit.timedOut)}\n${tail}` });
  if (!Object.hasOwn(requiredPhaseChecks, phase)) return fail('unknown phase');
  if (exit.code !== 0 || exit.signal || exit.timedOut) return fail('process did not finish cleanly');
  const verdictLines = lines.filter((line) => line.startsWith('{"task":"WB-04a"'));
  if (verdictLines.length !== 1) return fail(`expected one verdict, saw ${verdictLines.length}`);
  let verdict;
  try { verdict = JSON.parse(verdictLines[0]); } catch { return fail('invalid verdict JSON'); }
  if (verdict.task !== 'WB-04a' || verdict.phase !== phase || verdict.runId !== runId
    || verdict.status !== 'passed') return fail('verdict identity or status mismatch');
  if (!complete(phase, verdict.checks)) return fail('required checks incomplete');
  return { ok: true, message: '', verdict };
}

export function reportOutcome(report) {
  const fail = (message) => ({ ok: false, message });
  if (!report || report.task !== 'WB-04a' || report.status !== 'passed'
    || report.failure !== null || !/^[a-f0-9-]{36}$/u.test(report.runId))
    return fail('report status or identity mismatch');
  if (report.fixture?.firstExitCode !== 0 || report.fixture?.crashExitCode !== 70
    || report.fixture?.checkpoint !== 'version-committed')
    return fail('synthetic release setup did not reach its declared checkpoint');
  const expected = Object.keys(requiredPhaseChecks);
  if (!Array.isArray(report.phases)
    || !same(report.phases.map((item) => item.phase), expected)
    || report.phases.some((item) => item.exitCode !== 0 || !Number.isInteger(item.pid)
      || !complete(item.phase, item.checks))
    || new Set(report.phases.map((item) => item.pid)).size !== expected.length)
    return fail('phase set, process identity, exit, or checks incomplete');
  const before = report.sourceHashes, after = report.sourceHashesAfter;
  if (!before || !after || !Object.keys(before).length || !same(keys(before), keys(after))
    || Object.keys(before).some((name) => !/^[a-f0-9]{64}$/u.test(before[name])
      || before[name] !== after[name])) return fail('source binding changed or absent');
  if (report.cleanup?.absent !== true) return fail('temporary directory remains');
  return { ok: true, message: '' };
}

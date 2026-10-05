export const requiredPhaseChecks = Object.freeze({
  write: Object.freeze([
    'workspaceCreatedThroughRenderer', 'manualLoadedThroughRenderer',
    'manualPlanShown', 'manualApplied', 'switchCancelsInFlight',
    'busyRefusal', 'regionPlanShown', 'regionRenderBlocked',
  ]),
  restart: Object.freeze([
    'openedAfterProcessRestart', 'manualStateRestored',
    'manualRevokedThroughRenderer',
  ]),
  'verify-revoked': Object.freeze([
    'openedAfterSecondRestart', 'revokePersisted',
  ]),
});

export function phaseOutcome(output, exit, phase, runId) {
  const lines = String(output).trim().split(/\r?\n/u);
  const stages = lines.filter((line) => line.startsWith('[wb03] '));
  const lastStage = stages.at(-1) ?? '[wb03] (none printed)';
  const tail = lines.slice(-12).join('\n');
  const fail = (reason) => ({ ok: false, message: `${phase}: ${reason}; ${lastStage}; exit=${String(exit.code)} `
    + `signal=${String(exit.signal ?? '')} timeout=${Boolean(exit.timedOut)}\n${tail}` });
  if (exit.code !== 0 || exit.signal || exit.timedOut) return fail('process did not finish cleanly');
  const verdicts = lines.filter((line) => line.startsWith('{"task":"WB-03"'));
  if (verdicts.length !== 1) return fail(`expected one verdict, saw ${verdicts.length}`);
  let verdict;
  try { verdict = JSON.parse(verdicts[0]); } catch { return fail('invalid verdict JSON'); }
  if (verdict.task !== 'WB-03' || verdict.phase !== phase || verdict.runId !== runId
    || verdict.status !== 'passed') return fail('verdict identity or status disagrees with launch');
  const required = requiredPhaseChecks[phase];
  if (!required || !verdict.checks || typeof verdict.checks !== 'object'
    || Array.isArray(verdict.checks)
    || JSON.stringify(Object.keys(verdict.checks).sort()) !== JSON.stringify([...required].sort())
    || required.some((key) => verdict.checks[key] !== true)) return fail('required checks incomplete');
  return { ok: true, message: '', verdict };
}

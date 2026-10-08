// Test output is a protocol: do not depend on the terminal's reporter or codepage.
export const nodeTestArguments = (files) => ['--test', '--test-reporter=tap', ...files];

// These native chains already exceeded the ordinary eight-minute budget.
// Keep exceptions local to their files; ordinary tests retain their limit.
const LONG_FILE_BUDGETS = new Map([
  ['tests/product/case-controller-chain.test.mjs', 15 * 60 * 1000],
  ['tests/product/case-engine-integration.test.mjs', 30 * 60 * 1000],
  // Two sequential 15-minute cases plus recovery of their owned native jobs.
  ['tests/product/decision-regroup.test.mjs', 40 * 60 * 1000],
  ['tests/product/manual-case-chain.test.mjs', 15 * 60 * 1000],
  // Two formats run sequentially, each with its existing one-hour deadline.
  ['tests/product/region-case-chain.test.mjs', 130 * 60 * 1000],
  // Six sequential native scenarios have 18 minutes of existing case deadlines.
  ['tests/product/release-recover-engine-session.test.mjs', 20 * 60 * 1000],
  ['tests/product/release-safe-text-case.test.mjs', 40 * 60 * 1000],
]);

export function regressionFileBudget(file, requestedBudgetMs, windowBudgetMs = Infinity) {
  // spawnSync spells an explicitly unlimited per-file wait as zero.
  const fileBudgetMs = requestedBudgetMs === 0 ? Infinity
    : Math.max(requestedBudgetMs, LONG_FILE_BUDGETS.get(file) ?? 0);
  const effectiveMs = Math.min(fileBudgetMs, windowBudgetMs);
  return effectiveMs === Infinity ? 0 : effectiveMs;
}

export function testEnvironment(parent = process.env) {
  const env = { ...parent, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' };
  // This is an independent test invocation, not a nested node:test worker.
  delete env.NODE_TEST_CONTEXT;
  return env;
}

export function regressionChannels(channel, targetReadings = {}) {
  return { channel, channels: [...new Set(Object.values(targetReadings)
    .flatMap(readings => Object.values(readings).map(target => target.channel)))].filter(Boolean).sort() };
}

export function testFailureTranscript(run) {
  return `--- child stdout ---\n${run.stdout ?? ''}\n--- child stderr ---\n${run.stderr ?? ''}`;
}

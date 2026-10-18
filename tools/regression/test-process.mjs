// Test output is a protocol: do not depend on the terminal's reporter or codepage.
export const nodeTestArguments = (files) => ['--test', '--test-reporter=tap', ...files];

// The shared native fixture and the engine transport fixture both declare a
// 30-minute after hook. A file deadline covers business AND that cleanup; it
// must not kill recovery after all business assertions have already passed.
const NATIVE_CLEANUP_MARGIN = 30 * 60 * 1000;
// Keep these exceptions local to the actual fixture consumers. Individual
// case deadlines, ordinary files and the overall run window stay enforced.
const LONG_FILE_BUDGETS = new Map([
  // Three batch scenarios: three + three + six minutes, plus the largest
  // native engine cleanup allowance (three minutes) for fixture drain.
  ['tests/product/parsing-batch-native.test.mjs', 15 * 60 * 1000],
  // Ten existing case deadlines total 67 minutes; none is extended here.
  ['tests/product/case-controller-chain.test.mjs', 67 * 60 * 1000 + NATIVE_CLEANUP_MARGIN],
  ['tests/product/case-engine-integration.test.mjs', 30 * 60 * 1000 + NATIVE_CLEANUP_MARGIN],
  ['tests/product/decision-regroup.test.mjs', 40 * 60 * 1000 + NATIVE_CLEANUP_MARGIN],
  ['tests/product/manual-case-chain.test.mjs', 15 * 60 * 1000 + NATIVE_CLEANUP_MARGIN],
  // Two formats run sequentially, each with its existing one-hour deadline.
  ['tests/product/region-case-chain.test.mjs', 130 * 60 * 1000 + NATIVE_CLEANUP_MARGIN],
  // One mixed-case deadline is already one hour; retain the same cleanup hook.
  ['tests/product/region-mixed-case-chain.test.mjs', 60 * 60 * 1000 + NATIVE_CLEANUP_MARGIN],
  ['tests/product/region-unicode-case-chain.test.mjs', 60 * 60 * 1000 + NATIVE_CLEANUP_MARGIN],
  // Six sequential native scenarios have 18 minutes of existing case deadlines.
  ['tests/product/release-recover-engine-session.test.mjs', 20 * 60 * 1000 + NATIVE_CLEANUP_MARGIN],
  ['tests/product/release-rollback-engine-session.test.mjs', 15 * 60 * 1000 + NATIVE_CLEANUP_MARGIN],
  ['tests/product/sidecar-integrity.test.mjs', 15 * 60 * 1000 + NATIVE_CLEANUP_MARGIN],
  ['tests/product/vault-first-create.test.mjs', 15 * 60 * 1000 + NATIVE_CLEANUP_MARGIN],
  // Existing sequential case deadlines are three minutes and one hour.
  ['tests/product/release-safe-text-case.test.mjs', 63 * 60 * 1000 + NATIVE_CLEANUP_MARGIN],
  ['tests/product/case-navigation-task-state.test.mjs', 15 * 60 * 1000 + NATIVE_CLEANUP_MARGIN],
  ['tests/product/region-export-block.test.mjs', 15 * 60 * 1000 + NATIVE_CLEANUP_MARGIN],
  ['tests/product/review-readiness-case.test.mjs', 15 * 60 * 1000 + NATIVE_CLEANUP_MARGIN],
  ['tests/product/wb05-case-business.test.mjs', 15 * 60 * 1000 + NATIVE_CLEANUP_MARGIN],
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

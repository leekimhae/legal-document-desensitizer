// The aggregate includes an engine suite measured at 934 seconds on Windows.
// This only bounds the whole test process; individual test deadlines stay intact.
export const verificationBudget = (args) => args[0] === '--test' ? 30 * 60_000 : 900_000;
// Files share the machine-wide SidecarAcl mutex. Assertions within each file
// still exercise their own competing clients; unrelated files must not collide.
export const verificationTestArguments = (files) => ['--test', '--test-reporter=tap', '--test-concurrency=1', ...files];

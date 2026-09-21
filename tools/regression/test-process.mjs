// Test output is a protocol: do not depend on the terminal's reporter or codepage.
export const nodeTestArguments = (files) => ['--test', '--test-reporter=tap', ...files];
export function testEnvironment(parent = process.env) {
  const env = { ...parent, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' };
  // This is an independent test invocation, not a nested node:test worker.
  delete env.NODE_TEST_CONTEXT;
  return env;
}

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const { scripts } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const commands = scripts.test.split('&&').map(command => command.trim().split(/\s+/u));
const productCommands = commands.filter(argv => argv[0] === 'node' && argv.includes('--test'));

// Removing file-level serialization makes suites compete for the machine-wide
// native host lock; placing the option after the file glob cannot enforce it.
test('default product test invocation serializes files before opening shared native hosts', () => {
  assert.equal(productCommands.length, 1, 'the default entry must run the product suites once');
  const argv = productCommands[0];
  const files = argv.indexOf('tests/product/*.test.mjs');
  const flags = argv.slice(1, files);
  assert.ok(files > 1, 'the product glob must follow the Node test options');
  assert.ok(flags.includes('--test'), 'the product suites must use the Node test runner');
  assert.deepEqual(flags.filter(flag => flag.startsWith('--test-concurrency')), ['--test-concurrency=1'],
    'exactly one file-level concurrency setting must serialize native host users');
  assert.equal(files, argv.length - 1, 'test options must precede the complete product glob');
});

test('default test entry builds native hosts and runs Demo after the product suites succeed', () => {
  assert.equal(commands.length, 3, 'native build, product tests and Demo must remain in the fail-fast chain');
  assert.deepEqual(commands[0], ['pnpm', 'build:native']);
  assert.equal(commands[1], productCommands[0]);
  assert.deepEqual(commands[2], ['pnpm', '--dir', 'demo', 'test']);
});

test('Git preserves WB06 receipt and child-log bytes without text conversion', () => {
  const paths = ['artifacts/WB-06/prerequisites/archive/receipt.json', 'artifacts/WB-06/serial-entry/green.log'];
  const result = spawnSync('git', ['check-attr', '-z', '--stdin', 'text', 'whitespace'], {
    cwd: new URL('../..', import.meta.url), input: paths.join('\0') + '\0', encoding: 'utf8', windowsHide: true,
  });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  const fields = result.stdout.split('\0');
  const attributes = new Map();
  for (let index = 0; index + 2 < fields.length; index += 3) {
    attributes.set(`${fields[index]}:${fields[index + 1]}`, fields[index + 2]);
  }
  for (const path of paths) {
    assert.equal(attributes.get(`${path}:text`), 'unset', `${path} must retain the raw SHA-bound bytes`);
    assert.equal(attributes.get(`${path}:whitespace`), 'unset', `${path} must retain child output verbatim`);
  }
});

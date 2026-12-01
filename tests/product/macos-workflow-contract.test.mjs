import assert from 'node:assert/strict';
import { isUtf8 } from 'node:buffer';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = new URL('../../.github/workflows/build-macos-dmg.yml', import.meta.url);

test('macOS workflow exists and uses UTF-8 without a BOM or tab indentation', () => {
  const bytes = readFileSync(workflow);
  assert.ok(isUtf8(bytes), 'workflow must be valid UTF-8');
  const source = bytes.toString('utf8');
  assert.doesNotMatch(source, /^\uFEFF/u);
  assert.doesNotMatch(source, /^[ ]*\t/mu);
});

test('push and manual builds select the requested Mac architecture', () => {
  const source = readFileSync(workflow, 'utf8');
  for (const setting of [
    'workflow_dispatch:', 'default: arm64', 'push:', '- codex/candidate-11-paddle-default-and-remove-failed',
    '- main', "inputs.arch == 'x86_64' && 'macos-15-intel' || 'macos-15'",
  ]) {
    assert.ok(source.includes(setting), 'Missing workflow setting: ' + setting);
  }
});

test('macOS build, acceptance, real-bundle verification and DMG upload run in order', () => {
  const source = readFileSync(workflow, 'utf8');
  const stages = [
    'pnpm install --frozen-lockfile',
    'pnpm typecheck',
    'pnpm exec electron-vite build',
    'bash tools/macos/build-macos-native.sh --arch "$ARCH"',
    'bash tools/macos/prepare-macos-python.sh --arch "$ARCH"',
    'node --test tests/product/macos-platform-contract.test.mjs tests/product/macos-sidecar-path-contract.test.mjs',
    '.runtime/python/bin/python3 -I -B -m unittest discover -s python-core/tests -p test_macos_paddle_and_acl.py',
    'node tools/macos/build-macos-app.mjs --arch "$ARCH"',
    'node tools/macos/build-macos-app.mjs --verify "build/macos/法律文书脱敏助手.app" --require-real',
    'bash tools/macos/build-macos-dmg.sh --app "build/macos/法律文书脱敏助手.app"',
    'actions/upload-artifact@v4',
    'releases/macos/*.dmg',
    'releases/macos/SHA256SUMS.txt',
  ];
  let offset = 0;
  for (const stage of stages) {
    const index = source.indexOf(stage, offset);
    assert.notEqual(index, -1, 'Missing or out-of-order stage: ' + stage);
    offset = index + stage.length;
  }
});

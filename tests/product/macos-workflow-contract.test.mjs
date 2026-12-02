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
    'path: .macos-model-inputs',
    'bash tools/macos/prepare-macos-python.sh --arch "$ARCH"',
    'node --test tests/product/macos-platform-contract.test.mjs tests/product/macos-sidecar-path-contract.test.mjs',
    '.runtime/python/bin/python3 -I -B -m unittest discover -s python-core/tests -p test_macos_paddle_and_acl.py',
    '.runtime/python/bin/python3 -I -B python-core/tests/test_scanned_region_publication.py',
    'node tools/macos/build-macos-app.mjs --arch "$ARCH"',
    'node tools/macos/build-macos-app.mjs --verify "build/macos/材料脱敏助手.app" --require-real',
    '/usr/bin/plutil -extract CFBundleIconFile raw -o - "$contents/Info.plist"',
    '/usr/bin/iconutil -c iconset -o "$RUNNER_TEMP/verify-icon.iconset" "$contents/Resources/AppIcon.icns"',
    'MACOS_TEST_INSTALL_ROOT="$PWD/build/macos/材料脱敏助手.app/Contents/Resources/app"',
    'node --test --test-name-pattern="packaged MineruHost" tests/product/macos-sidecar-path-contract.test.mjs',
    'bash tools/macos/build-macos-dmg.sh --app "build/macos/材料脱敏助手.app"',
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

test('model archives come from a separate commit and are checked against the original archive lock', () => {
  const source = readFileSync(workflow, 'utf8');
  const lock = JSON.parse(readFileSync(new URL('../../references/paddle/runtime-lock.json', import.meta.url)));
  const start = source.indexOf('      - name: Check out the locked Paddle model archives');
  const end = source.indexOf('      - name: Prepare and validate the offline Python runtime', start);
  const step = source.slice(start, end);
  assert.match(step, /uses: actions\/checkout@v4/u);
  assert.match(step, /ref: [0-9a-f]{40}\s+# macos-ocr-inputs-/u);
  assert.ok(step.includes('# macos-ocr-inputs-' + lock.modelRevision.slice(0, 12)));
  assert.match(step, /persist-credentials: false/u);
  assert.match(step, /archive = Path\("\.macos-model-inputs"\)/u);
  assert.match(step, /references\/paddle\/source-artifacts\.json/u);
  assert.ok(step.indexOf('digest(archive)') > 0);
  assert.ok(step.indexOf('extract_tar(archive, models)') > step.indexOf('digest(archive)'));
  assert.doesNotMatch(step, /MODEL_PREFIX|urllib|urlopen/u);
});

import assert from 'node:assert/strict';
import { isUtf8 } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const workflow = new URL('../../.github/workflows/build-macos-dmg.yml', import.meta.url);

function publicationJob() {
  const source = readFileSync(workflow, 'utf8').replaceAll('\r\n', '\n');
  const afterHeading = source.split(/^  publish-macos-release:\n/mu)[1];
  assert.ok(afterHeading, 'missing publish-macos-release job');
  return afterHeading.split(/^  [\w-]+:\n/mu, 1)[0];
}

function assertStagesInOrder(source, stages) {
  let offset = 0;
  for (const stage of stages) {
    const index = source.indexOf(stage, offset);
    assert.notEqual(index, -1, 'Missing or out-of-order stage: ' + stage);
    offset = index + stage.length;
  }
}

function testShell() {
  return process.platform === 'win32'
    ? resolve(spawnSync('git', ['--exec-path'], { encoding: 'utf8' }).stdout.trim(), '../../../usr/bin/sh.exe')
    : '/bin/bash';
}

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

test('manual builds are validation-only by default and publication is serialized', () => {
  const source = readFileSync(workflow, 'utf8').replaceAll('\r\n', '\n');
  const inputs = source.split('  workflow_dispatch:\n')[1].split('\n  push:')[0];
  const publish = inputs.match(/^      publish_release:\n((?:^        [^\n]*(?:\n|$))+)/mu);
  assert.ok(publish, 'missing explicit manual publication input');
  assert.match(publish[1], /^        type: boolean$/mu);
  assert.match(publish[1], /^        default: false$/mu);
  const tag = inputs.match(/^      release_tag:\n((?:^        [^\n]*(?:\n|$))+)/mu);
  assert.ok(tag, 'missing manual release_tag input');
  assert.match(tag[1], /^        type: string$/mu);
  assert.doesNotMatch(tag[1], /^        default:.*\S$|^        required:\s*true/mu);
  assert.match(source.split('\njobs:')[0], /^concurrency:\n  group: macos-dmg-publication\n  cancel-in-progress: false$/mu);
});

test('Release publication requires an explicit manual dispatch, successful acceptance and the designated arm64 repository', () => {
  const job = publicationJob().split('\n    steps:')[0];
  assert.match(job, /^    needs:\s*\[\s*build-macos,\s*verify-macos-dmg\s*\]$/mu);
  const condition = job.match(/^    if: \$\{\{ ([^\n]+) \}\}$/mu)?.[1];
  assert.ok(condition, 'missing publication condition');
  for (const predicate of [
    "github.event_name == 'workflow_dispatch'", 'inputs.publish_release == true', 'success()',
    "github.repository == 'leekimhae/legal-document-desensitizer'",
    "(inputs.arch || 'arm64') == 'arm64'",
  ]) {
    assert.ok(condition.split(/\s+&&\s+/u).includes(predicate), 'missing required predicate: ' + predicate);
  }
  assert.doesNotMatch(condition, /github\.event\.repository\.private/u);
  assert.match(job, /^    runs-on: ubuntu-latest$/mu);
  const permissions = job.match(/^    permissions:\n((?:^      [\w-]+: [\w-]+\n?)+)/mu);
  assert.ok(permissions, 'missing job permissions');
  assert.deepEqual(permissions[1].trim().split('\n').map(line => line.trim()).sort(), ['actions: read', 'contents: write']);
  assert.ok(job.includes("SIGNING_MODE: ${{ inputs.signing_mode || 'adhoc' }}"), 'missing SIGNING_MODE env in publish-macos-release');
});

test('macOS publication binds the tag and verified DMG to the package version', () => {
  const job = publicationJob();
  assert.ok(job.includes('RELEASE_TAG: ${{ inputs.release_tag }}'));
  const guard = job.match(/^          set -euo pipefail\n[\s\S]*?\btag="\$RELEASE_TAG"\n([\s\S]*?)(?=^          dmg_path=)/mu);
  assert.ok(guard && guard[1].includes('git check-ref-format'), 'missing tag preflight');
  const shell = testShell();
  for (const [tag, version, valid] of [
    ['v3.14.7-macos', '3.14.7', true], ['v3.14.6-macos', '3.14.7', false],
    ['v3.14.7-windows', '3.14.7', false], ['v3.14.7-macos', '3.14.6', false],
    ['-option', '3.14.7', false], ['v1..2', '3.14.7', false], ['', '3.14.7', false],
  ]) {
    const env = { ...process.env, RELEASE_TAG: tag, APP_VERSION: '3.14.7', DMG_NAME: '材料脱敏助手-' + version + '-macOS-arm64.dmg' };
    const result = spawnSync(shell, ['-s'], { input: guard[0], env, encoding: 'utf8' });
    assert.ifError(result.error);
    assert.equal(result.status === 0, valid, "unexpected tag preflight result for " + JSON.stringify(tag) + ': ' + result.stderr);
  }
  assert.ok(job.includes('APP_VERSION: ${{ needs.build-macos.outputs.app_version }}'));
  assert.ok(job.includes('title="材料脱敏助手 ${APP_VERSION} (macOS arm64)"'));
});

test('Release publication creates a new source-bound draft, verifies both asset digests, then publishes', () => {
  const job = publicationJob();
  assertStagesInOrder(job, [
    'actions/download-artifact@v4', 'name: ${{ needs.build-macos.outputs.artifact_name }}',
    'DMG_NAME: ${{ needs.build-macos.outputs.dmg_name }}', 'EXPECTED_SHA256: ${{ needs.build-macos.outputs.dmg_sha256 }}',
    'set -euo pipefail', 'dmg_name="$DMG_NAME"', 'dmg_path="./$dmg_name"', 'dmg_sha256=$(sha256sum -- "$dmg_path"',
    'if [[ "$dmg_sha256" != "$EXPECTED_SHA256" ]]; then', 'exit 1', 'fi',
    'printf \'%s  %s\\n\' "$dmg_sha256" "$dmg_name" | cmp - SHA256SUMS.txt', 'sums_sha256=$(sha256sum -- SHA256SUMS.txt',
    '金桥百信（深圳）律师事务所 李金海',
    '来源 commit SHA: $GITHUB_SHA', 'Actions run ID: $GITHUB_RUN_ID', '签名模式: $SIGNING_MODE', 'DMG SHA-256: $dmg_sha256',
    'gh api --method POST', 'gh release create ', 'gh release view "$tag" --json assets |',
    'jq -e', '--arg dmgName "$dmg_name" --arg dmgSha256 "$dmg_sha256"', '--arg sumsSha256 "$sums_sha256"',
    'def verify_asset($name; $sha):', '[.assets[] | select(.name == $name or .label == $name) | .digest] == ["sha256:" + $sha]',
    'if verify_asset($dmgName; $dmgSha256) and verify_asset("SHA256SUMS.txt"; $sumsSha256) then',
    'else error(', 'end\' > "$RUNNER_TEMP/release-assets.json"',
    'release_url=$(gh release edit "$tag" --draft=false --verify-tag)',
    'jq --arg url "$release_url" \'. + { $url }\' "$RUNNER_TEMP/release-assets.json" > "$RUNNER_TEMP/release.json"',
  ]);
  const tagCreation = job.slice(job.indexOf('gh api --method POST'), job.indexOf('gh release create '));
  assert.match(tagCreation, /refs\/tags\/\$(?:tag|\{tag\})/u);
  assert.match(tagCreation, /\bsha=\$(?:GITHUB_SHA|\{GITHUB_SHA\})/u);
  const draft = job.match(/^ *gh release create [^\n]*(?:\\\n[^\n]*)*/mu)?.[0];
  assert.match(draft, /--verify-tag\b/u);
  assert.match(draft, /--draft\b/u);
  assert.match(job, /if \[\[ "\$SIGNING_MODE" == adhoc \]\]; then(?:(?!\bfi\b)[\s\S])*?--prerelease\b/u);
  assert.doesNotMatch(job, /--clobber\b|\bgh release upload\b|continue-on-error:\s*true|if:\s*(?:\$\{\{\s*)?(?:always|failure)\(/u);
});

test('Release evidence is added to both the run directory and latest on the acceptance branch', () => {
  const job = publicationJob();
  assertStagesInOrder(job, [
    'bytes=$(stat -c %s -- "$dmg_path")', '--arg tag "$tag"', '--argjson bytes "$bytes" --arg signingMode "$SIGNING_MODE"',
    '--arg runId "$GITHUB_RUN_ID" --arg commitSha "$GITHUB_SHA"',
    '{ $tag, $dmgName, $dmgSha256, $bytes, $signingMode, $runId, $commitSha,', 'verifiedAt: (now | todateiso8601)',
    'jq --arg url "$release_url" \'. + { $url }\' "$RUNNER_TEMP/release-assets.json" > "$RUNNER_TEMP/release.json"',
    'receipt="reports/run-${GITHUB_RUN_ID}/release.json"', 'for attempt in 1 2 3 4 5; do',
    'git fetch --no-tags --depth=1 origin refs/heads/ci/macos-dmg-acceptance', 'git checkout -q -f -B evidence FETCH_HEAD',
    'cp "$RUNNER_TEMP/release.json" "$receipt"', 'cp "$RUNNER_TEMP/release.json" latest/release.json',
    'git add -- "$receipt" latest/release.json', 'git diff --cached --quiet', 'git commit',
    'if git push origin HEAD:ci/macos-dmg-acceptance; then exit 0; fi', 'sleep "$attempt"', 'done', 'exit 1',
  ]);
  assert.doesNotMatch(job, /\bgit rm\b|git push [^\n]*(?:--force|\+HEAD)|\brm\b[^\n]*(?:latest|reports)\//u);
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
    'node --test tests/product/macos-*.test.mjs',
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
    'releases/macos/${{ steps.dmg.outputs.name }}',
    'releases/macos/SHA256SUMS.txt',
  ];
  assertStagesInOrder(source, stages);
});

test('release credentials are checked before dependencies and signing mode reaches acceptance', () => {
  const source = readFileSync(workflow, 'utf8');
  assert.match(source, /signing_mode:[\s\S]+?default: adhoc[\s\S]+?- adhoc\s+- release/u);
  assert.ok(source.includes("SIGNING_MODE: ${{ inputs.signing_mode || 'adhoc' }}"));
  const check = source.indexOf('build-macos-dmg.sh --check-release-credentials');
  assert.ok(check >= 0 && check < source.indexOf('pnpm install --frozen-lockfile'));
  for (const name of ['MACOS_CERT_P12_B64', 'MACOS_CERT_PASSWORD', 'APPLE_TEAM_ID',
    'ASC_KEY_P8_B64', 'ASC_KEY_ID', 'ASC_ISSUER_ID', 'APPLE_ID', 'APPLE_APP_SPECIFIC_PASSWORD']) {
    assert.ok(source.includes('secrets.' + name), name);
  }
  assert.doesNotMatch(source, /shasum -a 256 \*\.dmg/u);
});

test('DMG finalization signs nested app before packing and hashes the stapled image', () => {
  const script = readFileSync(new URL('../../tools/macos/build-macos-dmg.sh', import.meta.url), 'utf8');
  let last = -1;
  for (const stage of ['/usr/bin/ditto', 'sign-macos-app.sh', 'hdiutil create', 'codesign --force',
    'xcrun notarytool submit', 'xcrun stapler staple', 'xcrun stapler validate',
    'hdiutil verify', 'hdiutil attach -readonly', '--verify-only', 'spctl --assess --type open',
    'spctl --assess --type execute', 'shasum -a 256']) {
    const index = script.indexOf(stage, last + 1);
    assert.ok(index > last, stage);
    last = index;
  }
  assert.match(script, /notarytool submit[^\n]+--wait/u);
  assert.match(script, /Accepted/u);
});

test('release preflight accepts either complete notarization method and fails closed on missing secrets', () => {
  const script = readFileSync(new URL('../../tools/macos/build-macos-dmg.sh', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const shell = testShell();
  const base = { MACOS_CERT_P12_B64: 'test', MACOS_CERT_PASSWORD: 'test', APPLE_TEAM_ID: 'AB1234CD56' };
  const api = { ASC_KEY_P8_B64: 'test', ASC_KEY_ID: 'test', ASC_ISSUER_ID: 'test' };
  const account = { APPLE_ID: 'tester@example.invalid', APPLE_APP_SPECIFIC_PASSWORD: 'test' };
  function check(secrets) {
    const env = { ...process.env };
    for (const key of Object.keys({ ...base, ...api, ...account })) delete env[key];
    const result = spawnSync(shell, ['-s', '--', '--check-release-credentials'], {
      env: { ...env, ...secrets }, input: script, encoding: 'utf8',
    });
    assert.ifError(result.error);
    return result;
  }
  for (const credentials of [api, account]) {
    const valid = check({ ...base, ...credentials });
    assert.equal(valid.status, 0, valid.stderr);
  }
  for (const name of Object.keys(base)) {
    const invalid = check({ ...base, ...api, [name]: '' });
    assert.notEqual(invalid.status, 0);
    assert.ok(invalid.stderr.includes(name));
  }
  assert.notEqual(check({ ...base, ASC_KEY_ID: 'test', APPLE_ID: 'tester@example.invalid' }).status, 0);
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

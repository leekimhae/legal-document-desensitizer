import assert from 'node:assert/strict';
import { isUtf8 } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const workflow = new URL('../../.github/workflows/build-windows-installer.yml', import.meta.url);

function workflowSource() {
  return readFileSync(workflow, 'utf8').replaceAll('\r\n', '\n').replace(/^ *#.*$/gmu, '');
}

test('Windows installer workflow uses valid UTF-8 without a BOM or tabs', () => {
  const bytes = readFileSync(workflow);
  assert.ok(isUtf8(bytes), 'workflow must be valid UTF-8');
  assert.doesNotMatch(bytes.toString('utf8'), /^\uFEFF|\t/u);
});

test('Windows installer supports manual and branch-triggered builds on Windows', () => {
  const source = workflowSource();
  assert.match(source, /^ +workflow_dispatch:/mu);
  const publish = source.match(/^      publish_release:\n((?:^        [^\n]*(?:\n|$))+)/mu);
  assert.ok(publish, 'Missing explicit manual publication input');
  assert.match(publish[1], /^        type: boolean$/mu);
  assert.match(publish[1], /^        default: false$/mu);
  const tag = source.match(/^      release_tag:\n((?:^        [^\n]*(?:\n|$))+)/mu);
  assert.ok(tag, 'Missing release_tag input');
  assert.match(tag[1], /^        type: string$/mu);
  assert.doesNotMatch(tag[1], /^        default:.*\S$|^        required:\s*true/mu);
  const branches = source.match(/^ +push: *\n +branches: *(\[[^\n]*\]|(?:\n +-[^\n]+)+)/mu);
  assert.ok(branches, 'Push must select the build branches');
  const names = branches[1].replace(/^\[|\]$/gu, '')
    .split(/ *\n +- | *, */u)
    .map(name => name.trim().replace(/^['"]|['"]$/gu, ''))
    .filter(Boolean);
  assert.deepEqual(names.sort(), ['codex/candidate-11-paddle-default-and-remove-failed', 'main']);
  assert.match(source, /^  build-windows: *\n    if: github\.repository == 'leekimhae\/legal-document-desensitizer' *$/mu);
  assert.match(source, /^ +runs-on: *['"]?windows-latest['"]?\s*$/mu);
  assert.match(source, /^ +timeout-minutes: *45\s*$/mu);
});

test('Windows installer workflow builds native tools, packages the product and verifies the installer', () => {
  let remaining = workflowSource().replaceAll('\\', '/');
  for (const stage of [
    /\bpnpm(?:\.cmd)? +(?:run +)?build:native\b/u,
    /tools\/windows\/prepare-python-runtime\.ps1\b/u,
    /\bnode +["']?(?:\.\/)?tools\/portable\/build-portable\.mjs["']? +--profile full\b/u,
    /\bnode +["']?(?:\.\/)?tools\/installer\/build-installer\.mjs\b/u,
    /\bnode +["']?(?:\.\/)?tools\/installer\/verify-full-installer\.mjs\b/u,
  ]) {
    const match = stage.exec(remaining);
    assert.ok(match, 'Missing or out-of-order workflow command ' + stage);
    remaining = remaining.slice(match.index + match[0].length);
  }
});

test('Windows derives names from package.json and rejects stale tags before building', { skip: process.platform !== 'win32' }, () => {
  const source = workflowSource();
  const versionStep = source.match(/^        id: version\n[^]*?^        run: \|\n((?:^          .*\n)+)/mu);
  assert.ok(versionStep, 'missing Windows package version preflight');
  assert.ok(versionStep.index < source.indexOf('pnpm install'));
  const directory = mkdtempSync(join(tmpdir(), 'installer-version-'));
  try {
    writeFileSync(join(directory, 'package.json'), '{"version":"3.14.7"}');
    const envFile = join(directory, 'github-env');
    for (const [publish, tag, valid] of [
      ['true', 'v3.14.6-windows', false], ['true', 'v3.14.7-macos', false], ['true', '', false],
      ['true', 'v3.14.7-windows', true], ['false', '', true],
    ]) {
      writeFileSync(envFile, '');
      const result = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', versionStep[1]], {
        cwd: directory, encoding: 'utf8',
        env: { ...process.env, GITHUB_ENV: envFile, PUBLISH_RELEASE: publish, RELEASE_TAG: tag },
      });
      assert.ifError(result.error);
      assert.equal(result.status === 0, valid, tag + ': ' + result.stderr);
      const lines = readFileSync(envFile, 'utf8').trim().split(/\r?\n/u);
      if (valid) {
        assert.ok(lines.includes('APP_VERSION=3.14.7'));
        assert.ok(lines.includes('INSTALLER_NAME=材料脱敏助手-3.14.7-Windows-x64-Setup.exe'));
      } else assert.deepEqual(lines, ['']);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('Windows installer workflow stores the verified Actions artifact and retains evidence on failure', () => {
  const source = workflowSource().replaceAll('\\', '/');
  assert.ok(source.includes('releases/installer/${{ env.INSTALLER_NAME }}'));
  const verify = source.indexOf('tools/installer/verify-full-installer.mjs');
  assert.ok(verify >= 0, 'Missing full installer verification');
  const publishing = source.slice(verify);
  const steps = publishing.split(/^ +- (?=(?:name|uses|id|run|if):)/mu).slice(1);
  const artifact = steps.find(step => /\buses: *['"]?actions\/upload-artifact@v4\b/u.test(step)
    && /^ +name: *['"]?windows-installer-x64['"]?\s*$/mu.test(step));
  assert.ok(artifact, 'Missing windows-installer-x64 artifact upload');
  assert.match(artifact, /^ +retention-days: *30\s*$/mu);
  assert.match(artifact, /^ +compression-level: *0\s*$/mu);
  assert.doesNotMatch(artifact, /^ *if: *(?:\$\{\{ *)?always\(\) *(?:\}\})? *$/mu);
  assert.ok(source.includes('ci/windows-installer-acceptance'), 'Missing acceptance branch');
  const evidence = steps.find(step => /^ *if:.*\balways\(\)/mu.test(step)
    && /ci\/windows-installer-acceptance|\bgit\b[^\n]*\bpush\b|\bgh +api\b/u.test(step));
  assert.ok(evidence, 'Evidence must be published even after a failed build');
});

test('Windows publication is explicit and only publishes a new source-bound release after checking both assets', () => {
  const source = workflowSource();
  const steps = source.split(/^      - (?=(?:name|uses|id|run|if):)/mu).slice(1);
  const release = steps.find(step => /\bgh +release +create\b/u.test(step));
  assert.ok(release, 'Missing explicit Release step');
  const condition = release.match(/^ +if: \$\{\{ ([^\n]+) \}\}$/mu)?.[1];
  assert.ok(condition, 'Missing publication condition');
  for (const predicate of ["github.event_name == 'workflow_dispatch'", 'inputs.publish_release == true']) {
    assert.ok(condition.split(/\s+&&\s+/u).includes(predicate), 'Missing required predicate: ' + predicate);
  }
  assert.match(release, /^ +RELEASE_TAG: \$\{\{ inputs\.release_tag \}\}$/mu);
  assert.match(release, /IsNullOrWhiteSpace|\$tag\s+-(?:eq|ceq)\s+['"]{2}/u);
  assert.match(release, /\$tag\.StartsWith\('-'\)/u);
  assert.match(release, /git check-ref-format "refs\/tags\/\$tag"/u);
  assert.ok(release.includes('$title = "材料脱敏助手 $env:APP_VERSION (Windows x64)"'));
  assert.ok(release.includes('$tag -cne "v${env:APP_VERSION}-windows"'));
  assert.ok(source.includes('installer.trailer.metadata.appVersion -cne $env:APP_VERSION'));
  const tag = release.indexOf('gh api --method POST');
  const create = release.indexOf('gh release create ');
  const verify = release.indexOf('Published asset digest differs');
  const publish = release.indexOf('gh release edit ');
  assert.ok(tag >= 0 && tag < create && create < verify && verify < publish, 'Expected new tag, draft, verified digests, then publication');
  const tagCreation = release.slice(tag, create);
  assert.match(tagCreation, /refs\/tags\/\$(?:tag|\{tag\})/u);
  assert.match(tagCreation, /\bsha=\$(?:env:GITHUB_SHA|\{env:GITHUB_SHA\})/u);
  const draft = release.slice(create, verify);
  assert.match(draft, /--verify-tag\b/u);
  assert.match(draft, /--draft\b/u);
  assert.match(draft, /SHA256SUMS\.txt/u);
  assert.match(draft, /Get-FileHash -Algorithm SHA256/u);
  assert.match(release.slice(publish), /--draft=false\b/u);
  assert.doesNotMatch(source, /--clobber\b|\bgh release upload\b/u);
});

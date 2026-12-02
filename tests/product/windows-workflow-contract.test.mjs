import assert from 'node:assert/strict';
import { isUtf8 } from 'node:buffer';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = new URL('../../.github/workflows/build-windows-installer.yml', import.meta.url);
const setupName = '材料脱敏助手-0.1.0-Windows-x64-Setup.exe';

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
  const tag = source.match(/^ +release_tag: *\n((?: {8,}[^\n]+\n)+)/mu);
  assert.ok(tag, 'Missing release_tag input');
  assert.match(tag[1], /default: *['"]?v0\.1\.0-windows['"]? *$/mu);
  assert.doesNotMatch(tag[1], /required: *true\b/u);
  const branches = source.match(/^ +push: *\n +branches: *(\[[^\n]*\]|(?:\n +-[^\n]+)+)/mu);
  assert.ok(branches, 'Push must select the build branches');
  const names = branches[1].replace(/^\[|\]$/gu, '')
    .split(/ *\n +- | *, */u)
    .map(name => name.trim().replace(/^['"]|['"]$/gu, ''))
    .filter(Boolean);
  assert.deepEqual(names.sort(), ['codex/candidate-11-paddle-default-and-remove-failed', 'main']);
  assert.match(source, /^ +build-windows: *$/mu);
  assert.match(source, /^ +if:.*github\.repository == 'leekimhae\/mac-legal-document-desensitizer'.*github\.event\.repository\.private == true/mu);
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

test('Windows installer workflow publishes the verified setup EXE and retains evidence on failure', () => {
  const source = workflowSource().replaceAll('\\', '/');
  assert.ok(source.includes(setupName), 'Missing installer filename ' + setupName);
  const verify = source.indexOf('tools/installer/verify-full-installer.mjs');
  assert.ok(verify >= 0, 'Missing full installer verification');
  const publishing = source.slice(verify);
  const steps = publishing.split(/^ +- (?=(?:name|uses|id|run|if):)/mu).slice(1);
  const artifact = steps.find(step => /\buses: *['"]?actions\/upload-artifact@v4\b/u.test(step)
    && /^ +name: *['"]?windows-installer-x64['"]?\s*$/mu.test(step));
  assert.ok(artifact, 'Missing windows-installer-x64 artifact upload');
  assert.match(artifact, /^ +retention-days: *30\s*$/mu);
  assert.match(artifact, /^ +compression-level: *0\s*$/mu);
  assert.match(publishing, /\bgh +release +create\b/u);
  const release = steps.find(step => /\bgh +release +upload\b/u.test(step));
  assert.ok(release, 'Missing release asset upload');
  assert.match(release, /--clobber\b/u);
  for (const step of [artifact, release]) {
    assert.doesNotMatch(step, /^ *if: *(?:\$\{\{ *)?always\(\) *(?:\}\})? *$/mu);
  }
  assert.ok(source.includes('ci/windows-installer-acceptance'), 'Missing acceptance branch');
  const evidence = steps.find(step => /^ *if:.*\balways\(\)/mu.test(step)
    && /ci\/windows-installer-acceptance|\bgit\b[^\n]*\bpush\b|\bgh +api\b/u.test(step));
  assert.ok(evidence, 'Evidence must be published even after a failed build');
});

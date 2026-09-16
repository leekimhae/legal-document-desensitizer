import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const plan = await readFile(
  new URL('../../docs/superpowers/plans/2026-09-04-t01-1-engineering-skeleton.md', import.meta.url),
  'utf8',
);

test('T01.1 plan is linked to the approved spec and split into five reviewable tasks', () => {
  assert.match(plan, /\*\*Spec:\*\* `docs\/superpowers\/specs\/2026-09-04-t01-1-engineering-skeleton-design\.md`/);
  for (let task = 1; task <= 5; task += 1) assert.match(plan, new RegExp(`### Task ${task}:`));
  assert.ok((plan.match(/- \[ \] \*\*Step/g) ?? []).length >= 30);
});

test('T01.1 plan pins every approved primary version and the verified Python artifact', () => {
  for (const version of ['44.1.1', '5.0.0', '7.2.6', '19.2.8', '5.9.3', '3.12.10']) {
    assert.ok(plan.includes(version), `missing version ${version}`);
  }
  assert.match(plan, /11,133,606 bytes/);
  assert.match(plan, /4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3/);
});

test('T01.1 plan covers the product shell, embedded core, AppContainer and real visual evidence', () => {
  for (const path of [
    'desktop/electron/window.ts',
    'desktop/renderer/src/App.tsx',
    'python-core/desensitizer_core/__main__.py',
    'references/runtime/python-3.12.10-embed-amd64.files.json',
    'tools/windows/AppContainerHarness.cs',
    'artifacts/T01.1/appcontainer-smoke.json',
    'artifacts/T01.1/workbench-1366x768.png',
    'artifacts/T01.1/workbench-1920x1080.png',
  ]) {
    assert.ok(plan.includes(path), `missing planned artifact ${path}`);
  }
});

test('T01.1 plan requires red-green tests, bounded retries, cleanup and local commits', () => {
  assert.ok((plan.match(/confirm the red state/g) ?? []).length >= 5);
  assert.match(plan, /one targeted correction and one rerun; stop after a second failure/);
  assert.match(plan, /ProfileDeleted/);
  assert.match(plan, /AclRestored/);
  assert.ok((plan.match(/git commit -m/g) ?? []).length >= 5);
  assert.match(plan, /Do not push/);
});

test('T01.1 plan has no unresolved implementation placeholders', () => {
  assert.doesNotMatch(plan, /\b(?:TBD|TODO|FIXME)\b/i);
  assert.doesNotMatch(plan, /fill in|similar to Task|add appropriate error handling/i);
});

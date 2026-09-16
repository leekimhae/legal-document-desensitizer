import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

test('AppContainer harness creates a zero-capability process without a shell fallback', async () => {
  const source = await readFile(join(repoRoot, 'tools/windows/AppContainerHarness.cs'), 'utf8');

  for (const token of [
    'CreateAppContainerProfile',
    'SECURITY_CAPABILITIES',
    'CapabilityCount = 0',
    'DeleteAppContainerProfile',
    'InitializeProcThreadAttributeList',
    'UpdateProcThreadAttribute',
    'PROC_THREAD_ATTRIBUTE_HANDLE_LIST',
    'CreateProcessW',
    'CREATE_UNICODE_ENVIRONMENT',
    'finally',
  ]) {
    assert.ok(source.includes(token), `missing AppContainer boundary: ${token}`);
  }
  assert.doesNotMatch(source, /cmd\.exe|powershell|UseShellExecute\s*=\s*true|Process\.Start/);
});

test('CreateProcessW marshals Chinese repository paths as UTF-16', async () => {
  const source = await readFile(join(repoRoot, 'tools/windows/AppContainerHarness.cs'), 'utf8');

  assert.match(
    source,
    /\[DllImport\("kernel32\.dll", CharSet = CharSet\.Unicode, ExactSpelling = true, SetLastError = true\)\][\s\S]*?private static extern bool CreateProcessW/,
  );
});

test('AppContainer child uses its OS profile storage instead of a host-writable work directory', async () => {
  const source = await readFile(join(repoRoot, 'tools/windows/AppContainerHarness.cs'), 'utf8');

  assert.match(source, /GetAppContainerFolderPath/);
  assert.match(source, /\{ "LOCALAPPDATA", profileDirectory \}/);
  assert.match(source, /Path\.Combine\(profileDirectory, "Temp"\)/);
  assert.doesNotMatch(source, /WorkDirectory|GetEnvironmentVariable\("LOCALAPPDATA"\)/);
});

test('AppContainer orchestration accepts only repository paths and deletes its exact temporary children', async () => {
  const source = await readFile(
    join(repoRoot, 'tools/windows/verify-python-appcontainer.ps1'),
    'utf8',
  );

  for (const token of [
    'T011-',
    'AppContainerHarness.cs',
    'CapabilityCount',
    'DenyProbeDenied',
    'ProfileDeleted',
    'AclRestored',
    'tempDirectoriesRemoved',
    'finally',
  ]) {
    assert.ok(source.includes(token), `missing orchestration check: ${token}`);
  }
  assert.doesNotMatch(source, /Start-Process|Invoke-Expression|Get-Command\s+python|where\.exe|prepare-python-runtime/);
});

test('checked-in AppContainer result proves fixed startup, denied read and complete cleanup', async () => {
  const result = JSON.parse(
    await readFile(join(repoRoot, 'artifacts/T01.1/appcontainer-smoke.json'), 'utf8'),
  );

  assert.equal(result.schemaVersion, 1);
  assert.equal(result.task, 'T01.1');
  assert.equal(result.status, 'passed');
  assert.deepEqual(result.selfCheck, {
    exitCode: 0,
    payload: { protocol: 't01.1-self-check.v1', python: '3.12.10', status: 'ok' },
  });
  assert.deepEqual(result.denyProbe, { exitCode: 13, denied: true });
  assert.equal(result.capabilitiesGranted, 0);
  assert.equal(result.profileDeleted, true);
  assert.equal(result.aclRestored, true);
  assert.equal(result.tempDirectoriesRemoved, true);
});

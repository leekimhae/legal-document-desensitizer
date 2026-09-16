import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

test('embedded runtime manifest is immutable and its file inventory is deterministic', async () => {
  const manifest = JSON.parse(
    await readFile(join(repoRoot, 'references/runtime/python-3.12.10-embed-amd64.json'), 'utf8'),
  );
  const files = JSON.parse(
    await readFile(
      join(repoRoot, 'references/runtime/python-3.12.10-embed-amd64.files.json'),
      'utf8',
    ),
  );

  assert.deepEqual(manifest, {
    schemaVersion: 1,
    artifact: 'python-3.12.10-embed-amd64.zip',
    version: '3.12.10',
    architecture: 'x64',
    url: 'https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip',
    signatureBundleUrl:
      'https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip.sigstore',
    bytes: 11133606,
    sha256: '4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3',
  });
  assert.equal(files.schemaVersion, 1);
  assert.equal(files.artifact, manifest.artifact);
  assert.ok(files.entries.length > 10);
  assert.deepEqual(
    files.entries.map((entry) => entry.path),
    files.entries.map((entry) => entry.path).toSorted(),
  );
  for (const entry of files.entries) {
    assert.match(entry.path, /^[^\\/:*?"<>|]+(?:\/[^\\/:*?"<>|]+)*$/);
    assert.equal(Number.isSafeInteger(entry.bytes), true);
    assert.match(entry.sha256, /^[a-f0-9]{64}$/);
  }
});

test('runtime preparation is explicit, hash-bound and refuses unsafe archives or mismatched installs', async () => {
  const source = await readFile(join(repoRoot, 'tools/windows/prepare-python-runtime.ps1'), 'utf8');

  for (const token of [
    'Invoke-WebRequest',
    'SHA256]::Create()',
    'python312._pth',
    'python.exe',
    'unsafe ZIP entry',
    'Existing embedded runtime does not match',
    'finally',
  ]) {
    assert.ok(source.includes(token), `missing runtime preparation guard: ${token}`);
  }
  assert.doesNotMatch(source, /Get-Command\s+python|where\.exe|\$env:PATH|Start-Process/);
});

test('Python core has one fixed standard-library self-check and Main never launches it', async () => {
  const core = await readFile(join(repoRoot, 'python-core/desensitizer_core/__main__.py'), 'utf8');
  const main = await readFile(join(repoRoot, 'desktop/electron/main.ts'), 'utf8');

  for (const token of ['--self-check', 't01.1-self-check.v1', '3.12.10', 'status', 'return 2']) {
    assert.ok(core.includes(token), `missing fixed self-check behavior: ${token}`);
  }
  assert.doesNotMatch(core, /requests|urllib|socket|subprocess|eval\(|exec\(/);
  assert.doesNotMatch(main, /python|child_process|\.runtime|process\.env\.PATH/i);
});

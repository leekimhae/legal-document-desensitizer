import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

test('T03.1 real embedded Python conversion and offline integrity regression', { timeout: 180_000 }, () => {
  for (const filename of ['test_markitdown_adapter.py', 'test_markitdown_runtime.py', 'test_markitdown_lock.py', 'test_markitdown_bundle.py']) {
    const result = spawnSync(join(root, '.runtime/python/python.exe'), [join(root, 'python-core/tests', filename)], {
      cwd: root, encoding: 'utf8', timeout: 80_000, windowsHide: true,
    });
    assert.equal(result.status, 0, `${filename}: ${result.error ?? ''}\n${result.stdout}\n${result.stderr}`);
    assert.match(result.stderr, /\bOK\b/);
  }
});

test('T03.1 exact closure, SBOM, hash lock and license materials agree', async () => {
  const base = join(root, 'references/markitdown');
  const lock = JSON.parse(await readFile(join(base, 'runtime-lock.json'), 'utf8'));
  const sbom = JSON.parse(await readFile(join(base, 'sbom.cdx.json'), 'utf8'));
  const audit = JSON.parse(await readFile(join(base, 'vulnerability-review.json'), 'utf8'));
  const requirements = await readFile(join(root, 'python-core/requirements-markitdown.lock'), 'utf8');
  assert.equal(lock.markitdown, '0.1.7');
  assert.equal(lock.python, '3.12.10');
  assert.deepEqual(lock.extras, ['docx', 'pdf']);
  assert.deepEqual(lock.formats, ['docx', 'txt', 'html', 'pdf']);
  assert.equal(new Set(lock.artifacts.map((a) => a.name)).size, lock.artifacts.length);
  assert.equal(sbom.components.length, lock.artifacts.length);
  assert.equal(audit.packages.length, lock.artifacts.length);
  assert.equal(audit.status, 'no-known-advisories');
  for (const artifact of lock.artifacts) {
    assert.doesNotMatch(artifact.name, /^(?:azure|openai|anthropic|youtube|boto)/);
    assert.match(artifact.url, /^https:\/\/files\.pythonhosted\.org\//);
    assert.match(artifact.filename, /(?:win_amd64|any)\.whl$/);
    assert.match(artifact.sha256, /^[a-f0-9]{64}$/);
    const requirementName = artifact.name + (artifact.name === 'markitdown' ? '[docx,pdf]' : '');
    assert.ok(requirements.includes(`${requirementName}==${artifact.version} --hash=sha256:${artifact.sha256}`));
    const component = sbom.components.find((c) => c.name === artifact.name);
    assert.equal(component.version, artifact.version);
    assert.equal(component.hashes[0].content, artifact.sha256);
    assert.deepEqual(audit.packages.find((a) => a.name === artifact.name).vulnerabilities, []);
    assert.ok(artifact.licenseFiles.length > 0);
    for (const path of artifact.licenseFiles) assert.ok((await readFile(join(base, path))).length > 0);
  }
  for (const source of JSON.parse(await readFile(join(base, 'supplemental-licenses.json'), 'utf8'))) {
    assert.equal(hash(await readFile(join(base, source.path))), source.sha256);
  }
});

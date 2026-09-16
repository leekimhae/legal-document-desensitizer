import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const verifier = join(repoRoot, 'tools', 'verify-security-baseline.mjs');
const baselinePath = join(repoRoot, 'references', 'security', 'T00.3-dependency-security-baseline.json');
const reportPath = join(repoRoot, 'docs', 'research', 'T00.3-依赖与安全审计.md');

function verify(path = baselinePath, report = reportPath) {
  return spawnSync(process.execPath, [verifier, path, report], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

async function verifyMutatedBaseline(name, mutate) {
  const fixtureDirectory = await mkdtemp(join(tmpdir(), 'security-baseline-'));
  try {
    const baseline = JSON.parse(await readFile(baselinePath, 'utf8'));
    mutate(baseline);
    const fixturePath = join(fixtureDirectory, `${name}.json`);
    await writeFile(fixturePath, JSON.stringify(baseline), 'utf8');
    return verify(fixturePath);
  } finally {
    await rm(fixtureDirectory, { recursive: true, force: true });
  }
}

test('T00.3 validates seven sources, sixteen findings and nine blocked gates', () => {
  const result = verify();

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /T00\.3 security baseline: 7 sources, 16 findings, 9 blocked release gates/);
});

test('T00.3 keeps runtime egress, URI input and dynamic downloads fail closed', async () => {
  for (const [name, mutate, expectedError] of [
    ['egress', (baseline) => {
      baseline.policy.networkDefault = 'allow';
    }, /network default must remain deny-all/],
    ['scheme', (baseline) => {
      baseline.policy.allowedInputSchemes.push('https');
    }, /allowed input schemes must remain local-file-only/],
    ['download', (baseline) => {
      baseline.policy.dynamicDownloads = 'allowed';
    }, /dynamic downloads must remain prohibited/],
    ['model-source', (baseline) => {
      baseline.policy.requiredEnvironment.MINERU_MODEL_SOURCE = 'auto';
    }, /MINERU_MODEL_SOURCE must remain local/],
  ]) {
    const result = await verifyMutatedBaseline(name, mutate);
    assert.notEqual(result.status, 0, `${name} must fail closed`);
    assert.match(result.stderr, expectedError);
  }
});

test('T00.3 forbids remote model code, untrusted pickle and plugin discovery', async () => {
  for (const [name, mutate, expectedError] of [
    ['remote-code', (baseline) => {
      baseline.policy.modelLoading.trustRemoteCode = true;
    }, /trustRemoteCode must remain false/],
    ['model-repository-code', (baseline) => {
      baseline.policy.modelLoading.allowModelRepositoryCode = true;
    }, /model repository code must remain prohibited/],
    ['pickle', (baseline) => {
      baseline.policy.modelLoading.allowUntrustedPickle = true;
    }, /untrusted pickle-compatible weights must remain prohibited/],
    ['plugins', (baseline) => {
      baseline.policy.markitdown.enablePlugins = true;
    }, /MarkItDown plugin discovery must remain disabled/],
  ]) {
    const result = await verifyMutatedBaseline(name, mutate);
    assert.notEqual(result.status, 0, `${name} must fail closed`);
    assert.match(result.stderr, expectedError);
  }
});

test('T00.3 pins upstream revisions and immutable evidence identities', async () => {
  for (const [name, mutate, expectedError] of [
    ['revision', (baseline) => {
      baseline.sources.find(({ id }) => id === 'markitdown').revision = '0'.repeat(40);
    }, /markitdown revision does not match reviewed evidence/],
    ['floating-url', (baseline) => {
      const source = baseline.sources.find(({ id }) => id === 'mineru-source');
      source.evidence[0].url = 'https://github.com/opendatalab/MinerU/blob/master/pyproject.toml';
    }, /mineru-source evidence URL does not match: pyproject\.toml/],
    ['blob', (baseline) => {
      const source = baseline.sources.find(({ id }) => id === 'reference-source');
      source.evidence[0].sha = '0'.repeat(40);
    }, /reference-source evidence identity does not match: requirements\.txt/],
    ['pipeline-tree', (baseline) => {
      const source = baseline.sources.find(({ id }) => id === 'mineru-pipeline-weights');
      source.evidence[0].fileCount = 186;
    }, /mineru-pipeline-weights evidence identity does not match: Hugging Face model tree/],
  ]) {
    const result = await verifyMutatedBaseline(name, mutate);
    assert.notEqual(result.status, 0, `${name} drift must fail`);
    assert.match(result.stderr, expectedError);
  }
});

test('T00.3 records complete fixed model-tree inventories and both push helpers', async () => {
  const baseline = JSON.parse(await readFile(baselinePath, 'utf8'));
  const pipeline = baseline.sources.find(({ id }) => id === 'mineru-pipeline-weights').evidence[0];
  const reference = baseline.sources.find(({ id }) => id === 'reference-source');

  assert.equal(pipeline.reportedRevision, 'ed6b654c018d742e65a17671e379c5e6ecc87ec9');
  assert.equal(pipeline.fileCount, 187);
  assert.deepEqual(pipeline.extensionCounts, {
    '.bin': 1,
    '.gitattributes': 1,
    '.info': 21,
    '.json': 45,
    '.md': 10,
    '.mdl': 3,
    '.msc': 3,
    '.mv': 3,
    '.onnx': 4,
    '.pdiparams': 21,
    '.pdmodel': 21,
    '.pt': 4,
    '.pth': 29,
    '.py': 5,
    '.safetensors': 7,
    '.txt': 3,
    '.yaml': 5,
    '.yml': 1,
  });
  assert.equal(pipeline.observedExecutableSource, true);
  assert.ok(reference.evidence.some((item) => item.path === 'scripts/dev/git-push-api.py'
    && item.sha === '70b0a74622692b0b7fa737cb1a3fcd5cf570496a'
    && item.size === 18507));
});

test('T00.3 preserves critical command, model and prototype findings', async () => {
  for (const [name, findingId, expectedError] of [
    ['lmdeploy', 'mineru-lmdeploy-shell-command', /findings do not match the reviewed T00\.3 decisions/],
    ['model-config', 'mineru-model-config-execution', /findings do not match the reviewed T00\.3 decisions/],
    ['prototype', 'demo-known-vulnerabilities', /findings do not match the reviewed T00\.3 decisions/],
  ]) {
    const result = await verifyMutatedBaseline(name, (baseline) => {
      baseline.findings = baseline.findings.filter(({ id }) => id !== findingId);
    });
    assert.notEqual(result.status, 0, `${findingId} must remain recorded`);
    assert.match(result.stderr, expectedError);
  }
});

test('T00.3 does not mislabel the LGPL and alternative-license closure as strong copyleft', async () => {
  const baseline = JSON.parse(await readFile(baselinePath, 'utf8'));
  const finding = baseline.findings.find(({ id }) => id === 'format-converter-copyleft-closure');

  assert.equal(finding.category, 'copyleft-and-native-supply-chain');
});

test('T00.3 keeps every reviewed release gate blocked', async () => {
  const result = await verifyMutatedBaseline('release-gate', (baseline) => {
    baseline.releaseGates[0].status = 'allowed';
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /release gates do not match the reviewed T00\.3 decisions/);
});

test('T00.3 records the complete npm advisory snapshot for the prototype', async () => {
  const result = await verifyMutatedBaseline('advisory', (baseline) => {
    baseline.auditSnapshots.demoPnpmProduction.advisories.pop();
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Demo npm advisory snapshot does not match the reviewed audit/);
});

test('T00.3 does not claim an unpublished image-size repair', async () => {
  const baseline = JSON.parse(await readFile(baselinePath, 'utf8'));
  const imageSizeAdvisories = baseline.auditSnapshots.demoPnpmProduction.advisories
    .filter((advisory) => advisory.package === 'image-size');

  assert.equal(imageSizeAdvisories.length, 2);
  for (const advisory of imageSizeAdvisories) {
    assert.equal(advisory.patched, null);
  }
});

test('T00.3 report content is integrity-bound to the machine baseline', async () => {
  const fixtureDirectory = await mkdtemp(join(tmpdir(), 'security-report-'));
  try {
    const report = await readFile(reportPath, 'utf8');
    const fixturePath = join(fixtureDirectory, 'report.md');
    await writeFile(fixturePath, report.replace('默认拒绝', '默认允许'), 'utf8');

    const result = verify(baselinePath, fixturePath);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /report content does not match the reviewed T00\.3 audit/);
  } finally {
    await rm(fixtureDirectory, { recursive: true, force: true });
  }
});

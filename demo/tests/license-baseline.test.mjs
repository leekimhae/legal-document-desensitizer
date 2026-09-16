import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const verifier = join(repoRoot, 'tools', 'verify-license-baseline.mjs');
const baselinePath = join(repoRoot, 'references', 'licenses', 'T00.2-license-baseline.json');
const noticePath = join(repoRoot, 'THIRD_PARTY_NOTICES.DRAFT.md');

function verify(path = baselinePath, notices = noticePath) {
  return spawnSync(process.execPath, [verifier, path, notices], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

async function verifyMutatedBaseline(name, mutate) {
  const fixtureDirectory = await mkdtemp(join(tmpdir(), 'license-baseline-'));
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

test('T00.2 validates six reviewed components and the NOTICE draft', () => {
  const result = verify();

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /T00\.2 license baseline: 6 components, 2 blocked from distribution/);
});

test('T00.2 keeps unlicensed reference source and ambiguous pipeline weights blocked', async () => {
  for (const [name, mutate, expectedError] of [
    ['reference', (baseline) => {
      baseline.components.find(({ id }) => id === 'reference-main-source').distributionDecision = 'conditional';
    }, /reference-main-source distribution decision must remain blocked/],
    ['pipeline', (baseline) => {
      baseline.components.find(({ id }) => id === 'mineru-pipeline-weights').distributionDecision = 'conditional';
    }, /mineru-pipeline-weights distribution decision must remain blocked/],
  ]) {
    const result = await verifyMutatedBaseline(name, mutate);
    assert.notEqual(result.status, 0, `${name} gate should fail closed`);
    assert.match(result.stderr, expectedError);
  }
});

test('T00.2 pins the reviewed software and model evidence', async () => {
  for (const [name, mutate, expectedError] of [
    ['markitdown', (baseline) => {
      baseline.components.find(({ id }) => id === 'markitdown').revision = '0'.repeat(40);
    }, /markitdown revision does not match the reviewed evidence/],
    ['mineru', (baseline) => {
      baseline.components.find(({ id }) => id === 'mineru-source').declaredLicense = 'Apache-2.0';
    }, /mineru-source license does not match the reviewed evidence/],
    ['vlm', (baseline) => {
      baseline.components.find(({ id }) => id === 'mineru-vlm-weights').revision = '0'.repeat(40);
    }, /mineru-vlm-weights revision does not match the reviewed evidence/],
  ]) {
    const result = await verifyMutatedBaseline(name, mutate);
    assert.notEqual(result.status, 0, `${name} evidence drift should fail`);
    assert.match(result.stderr, expectedError);
  }
});

test('T00.2 requires MarkItDown notices and immutable evidence URLs', async () => {
  for (const [name, mutate, expectedError] of [
    ['notice-condition', (baseline) => {
      const markitdown = baseline.components.find(({ id }) => id === 'markitdown');
      markitdown.conditions = markitdown.conditions.filter((condition) => condition !== 'preserve-verbatim-third-party-notices');
    }, /markitdown must preserve upstream third-party notices verbatim/],
    ['floating-url', (baseline) => {
      const mineru = baseline.components.find(({ id }) => id === 'mineru-source');
      mineru.evidence[0].url = `https://github.com/opendatalab/MinerU/blob/master/LICENSE.md?claimed=${mineru.revision}`;
    }, /mineru-source evidence URL does not match reviewed evidence: LICENSE\.md/],
    ['evidence-sha', (baseline) => {
      baseline.components.find(({ id }) => id === 'markitdown').evidence[0].sha = '0'.repeat(40);
    }, /markitdown evidence identity does not match: LICENSE/],
  ]) {
    const result = await verifyMutatedBaseline(name, mutate);
    assert.notEqual(result.status, 0, `${name} should fail`);
    assert.match(result.stderr, expectedError);
  }
});

test('T00.2 NOTICE draft is explicitly non-final and contains every component', async () => {
  const fixtureDirectory = await mkdtemp(join(tmpdir(), 'license-notice-'));
  try {
    const notice = await readFile(noticePath, 'utf8');
    const fixturePath = join(fixtureDirectory, 'notice.md');
    await writeFile(fixturePath, notice.replace('DRAFT / 草案', 'FINAL / 正式版'), 'utf8');

    const result = verify(baselinePath, fixturePath);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /NOTICE must remain explicitly marked as a draft during T00\.2/);
  } finally {
    await rm(fixtureDirectory, { recursive: true, force: true });
  }
});

test('T00.2 NOTICE draft cannot contradict the reviewed distribution decisions', async () => {
  const fixtureDirectory = await mkdtemp(join(tmpdir(), 'license-notice-'));
  try {
    const notice = await readFile(noticePath, 'utf8');
    const fixturePath = join(fixtureDirectory, 'contradictory-notice.md');
    await writeFile(fixturePath, notice.replace('不得复制或分发其主源码', '可无条件复制并闭源分发其主源码'), 'utf8');

    const result = verify(baselinePath, fixturePath);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /NOTICE content does not match the reviewed T00\.2 draft/);
  } finally {
    await rm(fixtureDirectory, { recursive: true, force: true });
  }
});

test('T00.2 release gates and complete pass-through conditions fail closed', async () => {
  for (const [name, mutate, expectedError] of [
    ['gate', (baseline) => {
      baseline.releaseGates[0] = { id: 'unrelated-gate', status: 'blocked', resolution: 'ALLOW distribution' };
    }, /release gates do not match the reviewed T00\.2 decisions/],
    ['condition', (baseline) => {
      const mineru = baseline.components.find(({ id }) => id === 'mineru-source');
      mineru.conditions = mineru.conditions.filter((condition) => !condition.startsWith('check-100m-mau'));
    }, /mineru-source conditions do not match the reviewed evidence/],
  ]) {
    const result = await verifyMutatedBaseline(name, mutate);
    assert.notEqual(result.status, 0, `${name} mutation should fail closed`);
    assert.match(result.stderr, expectedError);
  }
});

test('T00.2 evidence chain records license absence, model downloader code and model API metadata', async () => {
  const baseline = JSON.parse(await readFile(baselinePath, 'utf8'));
  const reference = baseline.components.find(({ id }) => id === 'reference-main-source');
  assert.deepEqual(reference.absenceEvidence, {
    tree: '49abdfdf995c83e090890235cfaeaa065d213317',
    entryCount: 47,
    checkedRootPaths: ['LICENSE', 'LICENSE.md', 'COPYING', 'COPYING.md'],
    foundRootPaths: [],
    licenseApiUrl: 'https://api.github.com/repos/Lirunyi-123/legal-document-desensitizer/license?ref=033b1e545bddf43d96d626d2b97783ef9316cb83',
    licenseApiStatus: 404,
  });

  const mineru = baseline.components.find(({ id }) => id === 'mineru-source');
  for (const path of ['mineru/utils/enum_class.py', 'mineru/cli/models_download.py', 'mineru/utils/models_download_utils.py']) {
    assert.ok(mineru.evidence.some((item) => item.path === path), `missing MinerU downloader evidence: ${path}`);
  }

  const vlm = baseline.components.find(({ id }) => id === 'mineru-vlm-weights');
  assert.equal(vlm.evidence.find(({ path }) => path === 'Hugging Face model API')?.reportedLicense, 'apache-2.0');
  const pipeline = baseline.components.find(({ id }) => id === 'mineru-pipeline-weights');
  assert.equal(pipeline.evidence.find(({ path }) => path === 'Hugging Face model API')?.reportedLicense, null);
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const verifier = join(repoRoot, 'tools', 'verify-test-baseline.mjs');
const baselinePath = join(repoRoot, 'references', 'testing', 'T00.4-test-baseline.json');
const fixtureRoot = join(repoRoot, 'tests', 'fixtures', 'T00.4');
const reportPath = join(repoRoot, 'docs', 'research', 'T00.4-测试基线.md');

function verify(baseline = baselinePath, fixtures = fixtureRoot, report = reportPath) {
  return spawnSync(process.execPath, [verifier, baseline, fixtures, report], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

function verifyWithOptions(...options) {
  return spawnSync(process.execPath, [verifier, baselinePath, fixtureRoot, reportPath, ...options], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

async function withFixtureCopy(run) {
  const directory = await mkdtemp(join(tmpdir(), 't004-fixtures-'));
  const copiedFixtures = join(directory, 'fixtures');
  try {
    await cp(fixtureRoot, copiedFixtures, { recursive: true });
    return await run(copiedFixtures);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function withMutatedBaseline(name, mutate, run = (path) => verify(path)) {
  const directory = await mkdtemp(join(tmpdir(), 't004-baseline-'));
  try {
    const baseline = JSON.parse(await readFile(baselinePath, 'utf8'));
    mutate(baseline);
    const mutatedPath = join(directory, `${name}.json`);
    await writeFile(mutatedPath, JSON.stringify(baseline), 'utf8');
    return await run(mutatedPath);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test('T00.4 validates two reproducible scenarios, four expected failures and the Windows suite observation', () => {
  const result = verify();

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /T00\.4 test baseline: 6 scenarios, 2 reproducible, 4 expected failures/);
  assert.match(result.stdout, /upstream Windows suite: 212 passed, 2 failures, 1 error, 2 skipped of 217/);
});

test('T00.4 fixture bytes survive Git line-ending conversion on Windows', () => {
  const fixturePaths = [
    'tests/fixtures/T00.4/benign/legal-paragraph.txt',
    'tests/fixtures/T00.4/benign/legal-paragraph.masked.txt',
    'tests/fixtures/T00.4/benign/synthetic-evaluation.jsonl',
    'tests/fixtures/T00.4/failures/malformed-corpus.jsonl',
    'tests/fixtures/T00.4/failures/not-a-docx.docx',
    'tests/fixtures/T00.4/failures/truncated.pdf',
  ];
  const result = spawnSync('git', ['check-attr', 'text', '--', ...fixturePaths], {
    cwd: repoRoot,
    encoding: 'utf8',
  });

  assert.equal(result.status, 0, result.stderr || result.stdout);
  const lines = result.stdout.trim().split(/\r?\n/);
  assert.equal(lines.length, fixturePaths.length);
  for (const fixturePath of fixturePaths) {
    assert.ok(lines.includes(`${fixturePath}: text: unset`), `${fixturePath} is vulnerable to line-ending conversion`);
  }
});

test('T00.4 verifier refuses to execute an upstream source directory', () => {
  const result = verifyWithOptions('--replay-source', fixtureRoot, '--python', process.execPath);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /automatic upstream execution is prohibited; use an OS-isolated sandbox/);
});

test('T00.4 verifier rejects an archive that does not match the complete observed source archive', () => {
  const result = verifyWithOptions('--archive', join(fixtureRoot, 'benign', 'legal-paragraph.txt'));

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /upstream archive SHA-256 does not match the reviewed T00\.4 observation/);
});

test('T00.4 rejects a changed synthetic fixture', async () => {
  const result = await withFixtureCopy(async (fixtures) => {
    const fixturePath = join(fixtures, 'benign', 'legal-paragraph.txt');
    const fixture = await readFile(fixturePath);
    fixture[0] ^= 1;
    await writeFile(fixturePath, fixture);
    return verify(baselinePath, fixtures);
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /fixture SHA-256 does not match: benign\/legal-paragraph\.txt/);
});

test('T00.4 rejects drift in commands and expected outcomes', async () => {
  for (const [name, mutate] of [
    ['command', (baseline) => { baseline.scenarios[0].command = 'python desensitize.py mask --allow-remote-llm'; }],
    ['exit-code', (baseline) => { baseline.scenarios[2].expected.exitCode = 0; }],
    ['suite-count', (baseline) => { baseline.upstreamFullSuite.passed = 213; }],
    ['failure-identity', (baseline) => { baseline.upstreamFullSuite.failingTests[0].name = 'different.failure'; }],
  ]) {
    const result = await withMutatedBaseline(name, mutate);
    assert.notEqual(result.status, 0, `${name} drift should fail`);
    assert.match(result.stderr, /reviewed T00\.4 baseline/);
  }
});

test('T00.4 cannot claim the full Windows suite is reproducible', async () => {
  const result = await withMutatedBaseline('false-claim', (baseline) => {
    baseline.conclusions.fullWindowsSuiteReproducible = true;
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /full Windows suite conclusion contradicts the recorded failures/);
});

test('T00.4 keeps upstream source and corpora out of this repository', async () => {
  const result = await withMutatedBaseline('source-copy', (baseline) => {
    baseline.policy.sourceCopied = true;
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /sourceCopied must remain false/);
});

test('T00.4 rejects unsafe fixture paths', async () => {
  const result = await withMutatedBaseline('traversal', (baseline) => {
    baseline.fixtures[0].path = '../../outside.txt';
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /fixture path must be a canonical repository-relative POSIX path/);
});

test('T00.4 report content is integrity-bound to the machine baseline', async () => {
  const directory = await mkdtemp(join(tmpdir(), 't004-report-'));
  try {
    const mutatedReport = join(directory, 'report.md');
    const report = await readFile(reportPath, 'utf8');
    await writeFile(mutatedReport, `${report}\nchanged`, 'utf8');
    const result = verify(baselinePath, fixtureRoot, mutatedReport);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /report content does not match the reviewed T00\.4 baseline/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

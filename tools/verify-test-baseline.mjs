import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isAbsolute, posix, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const sha256Pattern = /^[0-9a-f]{64}$/;
const expectedReportSha256 = '48c94aa11c763d780cf8f59e0dc780838dd536d78990ba408759449bfb093b00';

const expectedSource = {
  repository: 'https://github.com/Lirunyi-123/legal-document-desensitizer',
  commit: '033b1e545bddf43d96d626d2b97783ef9316cb83',
  tree: '49abdfdf995c83e090890235cfaeaa065d213317',
  archiveUrl: 'https://github.com/Lirunyi-123/legal-document-desensitizer/archive/033b1e545bddf43d96d626d2b97783ef9316cb83.zip',
  observedArchiveSha256: '0a199f4c493894cc11065a75b1a4bd8b983983f834eb1a0addb77f484df11287',
};

const expectedEnvironment = {
  platform: 'Windows-11-10.0.26200-SP0',
  architecture: 'x64',
  python: 'CPython 3.12.13',
  utf8Environment: { PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
  offlineEnvironment: {
    HF_HUB_OFFLINE: '1',
    TRANSFORMERS_OFFLINE: '1',
    HTTP_PROXY: 'http://127.0.0.1:9',
    HTTPS_PROXY: 'http://127.0.0.1:9',
    ALL_PROXY: 'http://127.0.0.1:9',
    NO_PROXY: '',
  },
  isolatedProfileVariables: ['USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP'],
  resolvedProbePackages: [
    'cffi==2.1.1',
    'cryptography==50.0.1',
    'et_xmlfile==2.0.0',
    'jieba==0.42.1',
    'lxml==6.1.3',
    'openpyxl==3.1.5',
    'pycparser==3.0',
    'pymupdf==1.28.2',
    'python-docx==1.2.0',
    'typing_extensions==4.16.0',
  ],
  dependencyCaveat: 'Versions are the one-time 2026-09-02 resolution of upstream lower-bound requirements, not an approved product lock or offline artifact set.',
};

const expectedPolicy = {
  fixtureData: 'original-synthetic-only',
  sourceCopied: false,
  upstreamCorporaCopied: false,
  runtimeNetwork: 'managed-sandbox-deny-all-with-invalid-loopback-proxies',
  externalModelsUsed: false,
  dynamicDownloadsDuringObservation: false,
  temporarySourceAndVirtualenv: true,
  uniqueTemporaryUserProfile: true,
  productDependencyApproved: false,
  automaticUpstreamExecution: false,
};

const expectedFixtures = [
  ['benign/legal-paragraph.txt', 'benign-input', 'Exact UTF-8 stdin masking output', 98, 'db9f0269b0f19677afbf2b0cc9d5fff17253e6b6a53d9557be91caacba33fcea'],
  ['benign/legal-paragraph.masked.txt', 'expected-output', 'Hand-reviewed expected masking output', 111, '30e9fa40e5b49ce9a384f7cbf4b6282e05f6f2b2ab921a6b7959696079f0a4b8'],
  ['benign/synthetic-evaluation.jsonl', 'benign-input', 'Four original evaluation cases with four positives and one negative assertion', 790, 'cbd9cbf03c3b00359b850013a5ad3929713a38f0daf05f8d830b73add4c8da56'],
  ['failures/malformed-corpus.jsonl', 'malformed-input', 'Truncated JSONL parser failure', 43, '7cd27e0b406d8a378d2efa3a3ee12971c874f41b721d945bd5d7f4047bfea59d'],
  ['failures/not-a-docx.docx', 'malformed-input', 'Mislabeled non-ZIP Office document failure', 92, 'b62c75a9e53af01fb13dcc69f0ab6d5cdb102cb19ca228dd2fbbc670b37ccf9f'],
  ['failures/truncated.pdf', 'malformed-input', 'Truncated PDF parser failure', 107, 'baf451cd27bc20c9aa637e90138b2d79bc19a581c297993578120bda27f2dc59'],
].map(([path, classification, purpose, bytes, sha256]) => ({ path, classification, purpose, bytes, sha256 }));

const expectedEvaluationSummary = {
  cases: 4,
  passed: 4,
  tp: 4,
  fp: 0,
  fn: 0,
  micro: { precision: 1, recall: 1, f1: 1, support: 4 },
  macro_f1: 1,
  kept_total: 1,
  kept_fail: 0,
  absent_total: 0,
  absent_fail: 0,
  llm_only_total: 0,
  llm_hit_total: 0,
};

const expectedScenarios = [
  {
    id: 'stdin-mask',
    result: 'reproducible',
    fixture: 'benign/legal-paragraph.txt',
    command: '$PYTHON desensitize.py mask --no-bare-names --offline',
    expected: { exitCode: 0, stdoutFixture: 'benign/legal-paragraph.masked.txt', stderrIncludes: [] },
  },
  {
    id: 'synthetic-evaluation',
    result: 'reproducible',
    fixture: 'benign/synthetic-evaluation.jsonl',
    command: '$PYTHON evaluate.py -c $FIXTURES/benign/synthetic-evaluation.jsonl --json $TEMP/evaluation.json',
    expected: { exitCode: 0, summary: expectedEvaluationSummary },
  },
  {
    id: 'offline-remote-endpoint',
    result: 'expected-failure',
    fixture: 'benign/legal-paragraph.txt',
    command: '$PYTHON desensitize.py full --llm-api openai --llm-endpoint https://example.invalid/v1 --offline',
    expected: { exitCode: 1, stderrIncludes: ['--offline 严格模式：云端 API（非 ollama）被禁止'] },
  },
  {
    id: 'malformed-docx',
    result: 'expected-failure',
    fixture: 'failures/not-a-docx.docx',
    command: '$PYTHON desensitize.py mask -f $FIXTURES/failures/not-a-docx.docx -o $TEMP/not-a-docx.out.docx --no-bare-names --offline',
    expected: { exitCode: 1, stderrIncludes: ['docx.opc.exceptions.PackageNotFoundError'], outputArtifactExists: false },
  },
  {
    id: 'truncated-pdf',
    result: 'expected-failure',
    fixture: 'failures/truncated.pdf',
    command: '$PYTHON desensitize.py mask -f $FIXTURES/failures/truncated.pdf -o $TEMP/truncated.out.pdf --no-bare-names --offline',
    expected: { exitCode: 1, stderrIncludes: ['未从 PDF 提取到任何文本层'], outputArtifactExists: false },
  },
  {
    id: 'malformed-corpus',
    result: 'expected-failure',
    fixture: 'failures/malformed-corpus.jsonl',
    command: '$PYTHON evaluate.py -c $FIXTURES/failures/malformed-corpus.jsonl',
    expected: { exitCode: 1, stderrIncludes: ['JSON 解析失败', '未读取到任何用例'] },
  },
];

const expectedFullSuite = {
  command: '$PYTHON -m unittest test_desensitize test_llm_layer',
  exitCode: 1,
  ran: 217,
  passed: 212,
  failures: 2,
  errors: 1,
  skipped: 2,
  failingTests: [
    { name: 'test_desensitize.TestLauncherRobustness.test_symlink_launcher_runs_mask', reason: 'Windows non-elevated symlink creation returns WinError 1314' },
    { name: 'test_desensitize.TestPrivacyDefaults.test_mapping_password_file_not_printed', reason: 'POSIX mode 0600 assertion is not portable to Windows' },
    { name: 'test_desensitize.TestV53FailClosed.test_default_key_dir_creates_0700', reason: 'POSIX mode 0700 assertion is not portable to Windows' },
  ],
  status: 'not-reproducible-on-target-windows',
};

const expectedConclusions = {
  coreOfflineSubsetReproducible: true,
  fullWindowsSuiteReproducible: false,
  malformedInputsRejected: true,
  remoteEndpointRejectedInOfflineMode: true,
  productSuitabilityProven: false,
  nextTask: 'T00.5',
};

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}

function normalizeText(text) {
  return `${text.replaceAll('\r\n', '\n').trimEnd()}\n`;
}

function normalizedSha256(text) {
  return createHash('sha256').update(normalizeText(text), 'utf8').digest('hex');
}

function isCanonicalFixturePath(path) {
  return typeof path === 'string'
    && path.length > 0
    && !path.includes('\\')
    && !isAbsolute(path)
    && posix.normalize(path) === path
    && path !== '..'
    && !path.startsWith('../');
}

export function validateTestBaseline(baseline, upstreamLock, reportText) {
  invariant(baseline?.schemaVersion === 1, 'schemaVersion must be 1');
  invariant(baseline?.auditId === 'T00.4', 'auditId must be T00.4');
  invariant(baseline?.observedAt === '2026-09-02', 'observation date does not match the reviewed T00.4 baseline');
  invariant(baseline?.scopeNote === 'Reproduction probe against the T00.1-pinned upstream commit using original synthetic fixtures only; this is not a product dependency or quality baseline.', 'scope note must preserve the T00.4 limitation');

  invariant(isDeepStrictEqual(baseline.source, expectedSource), 'source does not match the reviewed T00.4 baseline');
  invariant(baseline.source.commit === upstreamLock?.pin?.commit, 'T00.4 source commit does not match the T00.1 lock');
  invariant(baseline.source.tree === upstreamLock?.pin?.tree, 'T00.4 source tree does not match the T00.1 lock');
  invariant(isDeepStrictEqual(baseline.environment, expectedEnvironment), 'environment does not match the reviewed T00.4 baseline');

  invariant(baseline?.policy?.sourceCopied === false, 'sourceCopied must remain false');
  invariant(baseline?.policy?.upstreamCorporaCopied === false, 'upstreamCorporaCopied must remain false');
  invariant(baseline?.policy?.externalModelsUsed === false, 'external models must remain unused');
  invariant(baseline?.policy?.dynamicDownloadsDuringObservation === false, 'observation must not dynamically download dependencies or models');
  invariant(baseline?.policy?.automaticUpstreamExecution === false, 'automatic upstream execution must remain prohibited');
  invariant(isDeepStrictEqual(baseline.policy, expectedPolicy), 'policy does not match the reviewed T00.4 baseline');

  invariant(Array.isArray(baseline.fixtures) && baseline.fixtures.length === expectedFixtures.length, 'baseline must contain exactly six fixed fixtures');
  for (const fixture of baseline.fixtures) {
    invariant(isCanonicalFixturePath(fixture.path), 'fixture path must be a canonical repository-relative POSIX path');
    invariant(Number.isInteger(fixture.bytes) && fixture.bytes > 0, `fixture bytes must be positive: ${fixture.path}`);
    invariant(sha256Pattern.test(fixture.sha256 ?? ''), `fixture SHA-256 must be valid: ${fixture.path}`);
  }
  invariant(isDeepStrictEqual(baseline.fixtures, expectedFixtures), 'fixtures do not match the reviewed T00.4 baseline');
  invariant(isDeepStrictEqual(baseline.scenarios, expectedScenarios), 'scenarios do not match the reviewed T00.4 baseline');
  invariant(isDeepStrictEqual(baseline.upstreamFullSuite, expectedFullSuite), 'upstream full suite does not match the reviewed T00.4 baseline');

  if ((baseline.upstreamFullSuite.failures > 0 || baseline.upstreamFullSuite.errors > 0)
      && baseline?.conclusions?.fullWindowsSuiteReproducible !== false) {
    throw new Error('full Windows suite conclusion contradicts the recorded failures');
  }
  invariant(isDeepStrictEqual(baseline.conclusions, expectedConclusions), 'conclusions do not match the reviewed T00.4 baseline');

  invariant(baseline?.report?.path === 'docs/research/T00.4-测试基线.md', 'report path does not match T00.4');
  invariant(baseline?.report?.normalizedSha256 === expectedReportSha256, 'report digest does not match the reviewed T00.4 baseline');
  invariant(normalizedSha256(reportText) === expectedReportSha256, 'report content does not match the reviewed T00.4 baseline');
}

async function verifyFixtureHashes(baseline, fixtureRoot) {
  for (const fixture of baseline.fixtures) {
    const contents = await readFile(resolve(fixtureRoot, ...fixture.path.split('/')));
    invariant(contents.byteLength === fixture.bytes, `fixture byte length does not match: ${fixture.path}`);
    const actual = createHash('sha256').update(contents).digest('hex');
    invariant(actual === fixture.sha256, `fixture SHA-256 does not match: ${fixture.path}`);
  }
}

async function verifyArchiveHash(baseline, archivePath) {
  const contents = await readFile(archivePath);
  const actual = createHash('sha256').update(contents).digest('hex');
  invariant(actual === baseline.source.observedArchiveSha256,
    'upstream archive SHA-256 does not match the reviewed T00.4 observation');
}

function parseArguments() {
  const positionals = [];
  let archivePath;
  const prohibited = new Set(['--replay-source', '--python', '--full-suite']);
  const args = process.argv.slice(2);
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (prohibited.has(argument)) {
      throw new Error('automatic upstream execution is prohibited; use an OS-isolated sandbox');
    }
    if (argument === '--archive') {
      invariant(archivePath === undefined, '--archive may be provided only once');
      invariant(args[index + 1] && !args[index + 1].startsWith('--'), '--archive requires a file path');
      archivePath = resolve(args[index + 1]);
      index += 1;
      continue;
    }
    invariant(!argument.startsWith('--'), `unsupported option: ${argument}`);
    positionals.push(resolve(argument));
  }
  invariant(positionals.length <= 3, 'expected at most baseline, fixture and report paths');
  return {
    baselinePath: positionals[0] ?? resolve(repoRoot, 'references/testing/T00.4-test-baseline.json'),
    fixtureRoot: positionals[1] ?? resolve(repoRoot, 'tests/fixtures/T00.4'),
    reportPath: positionals[2] ?? resolve(repoRoot, 'docs/research/T00.4-测试基线.md'),
    archivePath,
  };
}

async function main() {
  const { baselinePath, fixtureRoot, reportPath, archivePath } = parseArguments();
  const lockPath = resolve(repoRoot, 'references/upstream/legal-document-desensitizer.lock.json');
  const baseline = JSON.parse(await readFile(baselinePath, 'utf8'));
  const upstreamLock = JSON.parse(await readFile(lockPath, 'utf8'));
  const reportText = await readFile(reportPath, 'utf8');

  validateTestBaseline(baseline, upstreamLock, reportText);
  await verifyFixtureHashes(baseline, fixtureRoot);

  const reproducible = baseline.scenarios.filter(({ result }) => result === 'reproducible').length;
  const expectedFailures = baseline.scenarios.filter(({ result }) => result === 'expected-failure').length;
  console.log(`T00.4 test baseline: ${baseline.scenarios.length} scenarios, ${reproducible} reproducible, ${expectedFailures} expected failures`);
  console.log(`upstream Windows suite: ${baseline.upstreamFullSuite.passed} passed, ${baseline.upstreamFullSuite.failures} failures, ${baseline.upstreamFullSuite.errors} error, ${baseline.upstreamFullSuite.skipped} skipped of ${baseline.upstreamFullSuite.ran}`);

  if (archivePath) {
    await verifyArchiveHash(baseline, archivePath);
    console.log('T00.4 complete upstream archive SHA-256 matched');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

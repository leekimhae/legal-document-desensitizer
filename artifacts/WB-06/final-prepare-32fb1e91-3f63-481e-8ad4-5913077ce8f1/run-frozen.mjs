// Execution artifact only: root supplies freeze.json after the candidate/package refresh.
import assert from 'node:assert/strict';
import { openSync, closeSync } from 'node:fs';
import { readFile, writeFile, readdir, copyFile, access } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { resolve, dirname, join, relative, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { captureInventory, sha } from '../prepare-fix-20261009/source-inventory.mjs';
import { CATEGORY_NAMES, MEMBERSHIP, CLOSING_CHECK, TEST_ROOTS } from '../../../tools/regression/categories.mjs';

const ownPath = fileURLToPath(import.meta.url);
const here = dirname(ownPath);
const repo = resolve(here, '../../..');
const runId = '32fb1e91-3f63-481e-8ad4-5913077ce8f1';
const channel = `wb06-final-prepare-${runId}`;
const freezePath = join(here, 'freeze.json');
const fullPath = 'artifacts/T09.1/full-regression-acceptance.json';
const helperPaths = [
  'artifacts/WB-06/prepare-fix-20261009/source-inventory.mjs',
  'tools/regression/run-isolated-wb05-final.mjs',
  'tools/regression/test-process.mjs',
  'tools/regression/owned-test-temp.mjs',
];
const shaPattern = /^[a-f0-9]{64}$/;
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const save = async (name, value) => writeFile(join(here, name), JSON.stringify(value, null, 2) + '\n');
const hashFile = async path => sha(await readFile(path));
const stamp = () => new Date().toISOString();
async function exists(path) {
  try { await access(path); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}
function safePath(path) {
  assert.equal(typeof path, 'string');
  assert.ok(path.length > 0 && !path.includes('\\') && !path.includes('\0'));
  assert.ok(!isAbsolute(path) && !path.split('/').some(part => !part || part === '.' || part === '..'));
  const part = relative(repo, resolve(repo, path));
  assert.ok(part !== '' && !isAbsolute(part) && part !== '..' && !part.startsWith('../') && !part.startsWith('..\\'));
  return join(repo, path);
}
function validateMap(map, label) {
  assert.ok(map && typeof map === 'object' && !Array.isArray(map), `${label} object required`);
  assert.ok(Object.keys(map).length > 0, `${label} must not be empty`);
  for (const [path, hash] of Object.entries(map)) {
    safePath(path); assert.match(hash, shaPattern, `${label}: ${path}`);
  }
}
function strictCommand(executable, args) {
  const row = spawnSync(executable, args, { cwd: repo, encoding: 'utf8', windowsHide: true,
    maxBuffer: 8 * 1024 * 1024 });
  assert.equal(row.error, undefined, `command launch: ${row.error?.message}`);
  assert.equal(row.status, 0, `command exit ${row.status}: ${row.stderr}`);
  assert.equal(row.signal, null, `command signal: ${row.signal}`);
  return row.stdout;
}
const currentHead = () => strictCommand('git', ['rev-parse', 'HEAD']).trim();
async function loadFreeze() {
  const bytes = await readFile(freezePath);
  const freeze = JSON.parse(bytes.toString('utf8'));
  assert.equal(freeze.schemaVersion, 1); assert.equal(freeze.task, 'WB-06');
  assert.equal(freeze.runId, runId); assert.match(freeze.candidateHead, /^[a-f0-9]{40}$/);
  assert.match(freeze.driverSha256, shaPattern);
  validateMap(freeze.sourceMap, 'sourceMap');
  assert.ok(Number.isSafeInteger(freeze.sourceCount) && freeze.sourceCount > 0);
  assert.equal(freeze.sourceCount, Object.keys(freeze.sourceMap).length);
  validateMap(freeze.helperSha256, 'helperSha256');
  assert.deepEqual(Object.keys(freeze.helperSha256).sort(), [...helperPaths].sort());
  assert.ok(freeze.packageReceipt && typeof freeze.packageReceipt === 'object');
  safePath(freeze.packageReceipt.path); assert.match(freeze.packageReceipt.sha256, shaPattern);
  assert.notEqual(freeze.packageReceipt.path, fullPath, 'package receipt cannot be the regression report');
  validateMap(freeze.protectedRawSha256, 'protectedRawSha256');
  for (const path of Object.keys(freeze.protectedRawSha256)) {
    assert.ok(path.startsWith('artifacts/'), 'protectedRawSha256 contains only historical raw artifacts');
    assert.notEqual(path, fullPath, 'copy prior T09.1 to a historical path before freezing');
    assert.ok(!safePath(path).startsWith(here + '/'), 'run output cannot be protected raw');
    assert.ok(!safePath(path).startsWith(here + '\\'), 'run output cannot be protected raw');
  }
  return { freeze, freezeSha256: sha(bytes) };
}
async function hashMap(expected) {
  return Object.fromEntries(await Promise.all(Object.keys(expected).sort()
    .map(async path => [path, await hashFile(safePath(path))])));
}
function differingPaths(before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()
    .filter(path => before[path] !== after[path]);
}
async function bindingSnapshot(freeze) {
  return { at: stamp(), head: currentHead(), sources: await captureInventory(repo),
    freezeSha256: await hashFile(freezePath), driverSha256: await hashFile(ownPath),
    helperSha256: await hashMap(freeze.helperSha256),
    packageReceipt: { path: freeze.packageReceipt.path, sha256: await hashFile(safePath(freeze.packageReceipt.path)) },
    protectedRawSha256: await hashMap(freeze.protectedRawSha256) };
}
function assertBinding(snapshot, freeze, freezeSha256) {
  assert.equal(snapshot.head, freeze.candidateHead, 'candidate HEAD drift');
  assert.equal(snapshot.freezeSha256, freezeSha256, 'freeze.json changed');
  assert.equal(snapshot.driverSha256, freeze.driverSha256, 'driver changed');
  assert.deepEqual(snapshot.helperSha256, freeze.helperSha256, 'helper changed');
  assert.deepEqual(snapshot.packageReceipt, freeze.packageReceipt, 'package receipt changed');
  assert.deepEqual(snapshot.protectedRawSha256, freeze.protectedRawSha256, 'historical raw changed');
  assert.equal(Object.keys(snapshot.sources).length, freeze.sourceCount, 'source count drift');
  assert.deepEqual(snapshot.sources, freeze.sourceMap,
    `source/payload drift: ${differingPaths(freeze.sourceMap, snapshot.sources).join(', ')}`);
}
function nativeProcesses() {
  // Execution must have native CIM permission; denied/partial/empty malformed output fails closed.
  const literalRepo = repo.replaceAll("'", "''");
  const raw = strictCommand('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "$ErrorActionPreference='Stop'; " +
    `$repoPattern=[regex]::Escape('${literalRepo}'); ` +
    "$rows=@(Get-CimInstance Win32_Process -ErrorAction Stop | Where-Object { " +
    "$_.Name -match '^(SidecarHost|MineruHost|MarkItDownHost|PathBroker|AppContainerHarness|SecretPrompt)\\.exe$' " +
    "-or ($_.Name -match '^python(w)?\\.exe$' -and ($_.CommandLine -match $repoPattern " +
    "-or $_.CommandLine -match 'wb05-final-temp-')) } | Select-Object ProcessId,ParentProcessId,Name,CreationDate); " +
    'ConvertTo-Json -InputObject $rows -Compress']);
  assert.ok(raw.trim().startsWith('['), 'CIM must return a JSON array');
  const rows = JSON.parse(raw);
  assert.ok(Array.isArray(rows), 'CIM response array required');
  for (const row of rows) {
    assert.ok(Number.isSafeInteger(row.ProcessId) && row.ProcessId > 0);
    assert.ok(Number.isSafeInteger(row.ParentProcessId) && row.ParentProcessId >= 0);
    assert.equal(typeof row.Name, 'string');
  }
  return rows;
}
async function workspaceDirectories() {
  const snapshot = {};
  for (const path of ['.runtime', '.runtime/case-engine-recovery', '.runtime/t032-native-fixture']) {
    try { snapshot[path] = (await readdir(join(repo, path), { withFileTypes: true }))
      .filter(entry => entry.isDirectory()).map(entry => entry.name).sort(); }
    catch (error) { if (error.code !== 'ENOENT') throw error; snapshot[path] = []; }
  }
  return snapshot;
}
async function discoverTestFiles() {
  const files = [];
  async function walk(path) {
    for (const entry of await readdir(safePath(path), { withFileTypes: true })) {
      const next = `${path}/${entry.name}`;
      if (entry.isDirectory()) await walk(next);
      else if (entry.isFile() && (entry.name.endsWith('.test.mjs') || /^test_.+\.py$/.test(entry.name)))
        files.push(next);
    }
  }
  for (const path of TEST_ROOTS) await walk(path);
  return files.sort();
}
function assertFullReport(report, row, freeze, expectation) {
  const { channel: expectedChannel, discoveredFiles } = expectation;
  assert.equal(report.task, 'T09.1'); assert.equal(report.mode, 'full'); assert.equal(report.status, 'passed');
  assert.equal(report.syntheticOnly, true); assert.equal(report.productionReady, false);
  assert.deepEqual(report.carriedFromPrevious, []); assert.deepEqual(report.discardedReadings, []);
  assert.ok(Number.isFinite(Date.parse(report.generatedAt)));
  assert.ok(Date.parse(report.generatedAt) >= Date.parse(row.startedAt), 'prior T09.1 report is not a new reading');
  assert.ok(Date.parse(report.generatedAt) <= Date.parse(row.endedAt), 'report time outside this step');
  assert.equal(report.environment.channel, expectedChannel); assert.deepEqual(report.environment.channels, [expectedChannel]);
  assert.equal(report.environment.targetTimeoutMs, 900000); assert.equal(report.environment.windowMs, 0);
  assert.equal(report.environment.stoppedEarly, false);
  assert.deepEqual(report.plan.categoryNamesRequired, CATEGORY_NAMES);
  assert.deepEqual(report.measuredThisRun, report.plan.categoryNamesRequired);
  const m = report.measurements;
  for (const key of ['casesRead', 'casesPassed', 'filesMeasured', 'uniqueTestFiles'])
    assert.ok(Number.isSafeInteger(m[key]) && m[key] > 0, `full ${key}`);
  assert.equal(m.casesPassed, m.casesRead);
  for (const key of ['casesFailed', 'filesPending', 'crashes']) assert.equal(m[key], 0, `full ${key}`);
  for (const key of ['observedRed', 'extraRed', 'missingRed', 'pendingRed']) assert.deepEqual(m[key], [], `full ${key}`);
  assert.equal(m.byCategory.length, CATEGORY_NAMES.length);
  assert.deepEqual(m.byCategory.map(category => category.name), report.plan.categoryNamesRequired);
  assert.deepEqual(Object.keys(MEMBERSHIP).sort(), [...CATEGORY_NAMES].sort(), 'current membership category names');
  const declaredUniqueFiles = [...new Set(CATEGORY_NAMES.flatMap(name => MEMBERSHIP[name]))].sort();
  assert.deepEqual(discoveredFiles, declaredUniqueFiles, 'current disk discovery differs from complete membership');
  assert.ok(declaredUniqueFiles.includes(CLOSING_CHECK), 'closing contract must remain declared');
  assert.equal(m.uniqueTestFiles, discoveredFiles.length, 'unique discovered file count');
  assert.equal(report.plan.discoveredTestFiles, discoveredFiles.length, 'plan discovery count');
  assert.equal(report.plan.claimedTestFiles, declaredUniqueFiles.length, 'plan claimed count');
  const expectedTargetCount = CATEGORY_NAMES.reduce((sum, name) =>
    sum + MEMBERSHIP[name].filter(file => file !== CLOSING_CHECK).length, 0);
  // Overlap is intentional; the closing contract is measured separately, once.
  assert.equal(m.filesMeasured, expectedTargetCount, 'measured target count excluding closing contract');
  assert.equal(m.filesMeasured, m.byCategory.reduce((sum, category) => sum + category.targets.length, 0));
  assert.deepEqual([...new Set(m.byCategory.flatMap(category => category.targets.map(target => target.file)))].sort(),
    discoveredFiles.filter(file => file !== CLOSING_CHECK), 'unique measured file set excluding closing contract');
  assert.equal(m.casesRead, m.byCategory.reduce((sum, category) => sum + category.tests, 0));
  assert.equal(report.environment.plannedFiles, m.filesMeasured);
  assert.equal(report.environment.attemptedFiles, m.filesMeasured);
  for (const category of m.byCategory) {
    assert.equal(category.fail, 0); assert.equal(category.cancelled, 0); assert.equal(category.skipped, 0);
    assert.equal(category.tests, category.pass); assert.ok(category.tests > 0);
    assert.deepEqual(category.pending, []); assert.deepEqual(category.red, []);
    assert.equal(category.verdict, 'passed');
    assert.ok(category.measuredAt !== null); assert.ok(category.targets.length > 0);
    const members = MEMBERSHIP[category.name];
    assert.equal(category.members, members.length, `${category.name} declared membership count`);
    assert.deepEqual(category.targets.map(target => target.file).sort(),
      members.filter(file => file !== CLOSING_CHECK).sort(), `${category.name} exact measured targets`);
    for (const key of ['tests', 'pass', 'fail', 'cancelled', 'skipped'])
      assert.equal(category[key], category.targets.reduce((sum, target) => sum + target[key], 0),
        `${category.name} ${key} target totals`);
    for (const target of category.targets) {
      assert.equal(target.channel, expectedChannel); assert.equal(target.status, 0);
      assert.equal(target.timedOut, false); assert.equal(target.crash, false);
      assert.ok(target.measuredAt !== null); assert.ok(target.tests > 0);
      assert.equal(target.tests, target.pass); assert.equal(target.fail, 0);
      assert.equal(target.cancelled, 0); assert.equal(target.skipped, 0); assert.deepEqual(target.red, []);
    }
  }
  assert.ok(Array.isArray(report.checks) && report.checks.length > 0);
  assert.ok(report.checks.every(check => check.ok === true), 'full report contains unsuccessful checks');
  const closing = report.checks.find(check => check.id === 'the-artifact-satisfies-its-own-contract-test');
  assert.ok(closing?.ok === true, 'actual full runner closing contract missing');
  const assertions = /通过（(\d+) 项断言）/.exec(closing.detail);
  assert.ok(assertions && Number(assertions[1]) > 0, 'closing assertion count must come from actual report');
  assert.ok(report.sourceSha256 && Object.keys(report.sourceSha256).length > 0);
  for (const [path, hash] of Object.entries(report.sourceSha256))
    assert.equal(hash, freeze.sourceMap[path], `full report source binding: ${path}`);
  row.full = { status: report.status, reportSha256: row.fullReportSha256,
    casesRead: m.casesRead, casesPassed: m.casesPassed, filesMeasured: m.filesMeasured,
    checksPassed: report.checks.filter(check => check.ok === true).length, checksTotal: report.checks.length,
    closingContract: { checkId: closing.id, detail: closing.detail, assertionsReported: Number(assertions[1]) } };
}
async function pureValidatorSelfcheck() {
  const report = await json(safePath(fullPath));
  const expectation = { channel: report.environment.channel, discoveredFiles: await discoverTestFiles() };
  const context = { sourceMap: report.sourceSha256 };
  const row = { startedAt: new Date(Date.parse(report.generatedAt) - 1000).toISOString(),
    endedAt: new Date(Date.parse(report.generatedAt) + 1000).toISOString() };
  const cases = [];
  assertFullReport(report, structuredClone(row), context, expectation);
  cases.push({ name: 'actual-passed-report', outcome: 'accepted' });
  const rejected = (name, mutate, expectedMessage) => {
    const copy = structuredClone(report); mutate(copy);
    assert.throws(() => assertFullReport(copy, structuredClone(row), context, expectation),
      error => error.code === 'ERR_ASSERTION' && error.message.includes(expectedMessage),
      `${name} must reject for the intended exact-membership/count guard`);
    cases.push({ name, outcome: 'rejected' });
  };
  rejected('wrong-declared-members', copy => { copy.measurements.byCategory[0].members += 1; },
    'declared membership count');
  rejected('wrong-member-file-same-total', copy => {
    copy.measurements.byCategory[0].targets[0].file = 'tests/product/not-a-real-member.test.mjs';
  }, 'unique measured file set');
  rejected('wrong-category-members-same-union-and-total', copy => {
    const [left, right] = copy.measurements.byCategory;
    const leftIndex = left.targets.findIndex(target => !MEMBERSHIP[right.name].includes(target.file));
    const rightIndex = right.targets.findIndex(target => !MEMBERSHIP[left.name].includes(target.file));
    assert.ok(leftIndex >= 0 && rightIndex >= 0, 'selfcheck requires two differently declared members');
    [left.targets[leftIndex], right.targets[rightIndex]] = [right.targets[rightIndex], left.targets[leftIndex]];
  }, 'exact measured targets');
  // Remove one target and coherently rewrite all target-count fields: the source membership still rejects it.
  rejected('missing-target-with-adjusted-totals', copy => {
    copy.measurements.byCategory[0].targets.pop();
    copy.measurements.filesMeasured -= 1; copy.environment.plannedFiles -= 1; copy.environment.attemptedFiles -= 1;
  }, 'measured target count excluding closing contract');
  rejected('wrong-total-target-count', copy => { copy.measurements.filesMeasured += 1; },
    'measured target count excluding closing contract');
  rejected('wrong-unique-file-count', copy => { copy.measurements.uniqueTestFiles += 1; },
    'unique discovered file count');
  rejected('wrong-case-total-with-adjusted-category-total', copy => {
    copy.measurements.byCategory[0].tests += 1; copy.measurements.byCategory[0].pass += 1;
    copy.measurements.casesRead += 1; copy.measurements.casesPassed += 1;
  }, 'tests target totals');
  // Count-preserving duplicate must not stand in for a missing member even if the union happens to be unchanged.
  rejected('duplicate-target-same-total', copy => {
    copy.measurements.byCategory[0].targets[0] = structuredClone(copy.measurements.byCategory[0].targets[1]);
  }, 'unique measured file set');
  console.log(JSON.stringify({ mode: 'pure-validator-selfcheck', reportPath: fullPath,
    reportSha256: await hashFile(safePath(fullPath)), driverSha256: await hashFile(ownPath), cases,
    counts: { uniqueFiles: report.measurements.uniqueTestFiles, measuredTargets: report.measurements.filesMeasured,
      closingExcluded: CLOSING_CHECK }, nativeChecked: false, acceptanceExecuted: false,
    formalAcceptance: false, closed: false, productionReady: false, powerLossTested: false }));
}
function literalTestCounts(transcript) {
  const clean = transcript.replace(/\x1b\[[0-9;]*m/g, '');
  const counts = {};
  for (const key of ['tests', 'pass', 'fail', 'cancelled', 'skipped']) {
    const values = [...clean.matchAll(new RegExp(`^\\s*[#ℹ]\\s+${key}\\s+(\\d+)\\s*$`, 'gm'))]
      .map(match => Number(match[1]));
    assert.equal(values.length, 2, `literal pnpm test requires product + Demo ${key} summaries`);
    counts[key] = values;
  }
  for (let index = 0; index < 2; index++) {
    assert.ok(counts.tests[index] > 0); assert.equal(counts.tests[index], counts.pass[index]);
    for (const key of ['fail', 'cancelled', 'skipped']) assert.equal(counts[key][index], 0, `pnpm ${key}`);
  }
  return { product: Object.fromEntries(Object.entries(counts).map(([key, values]) => [key, values[0]])),
    demo: Object.fromEntries(Object.entries(counts).map(([key, values]) => [key, values[1]])) };
}

const args = process.argv.slice(2);
assert.ok(args.length === 0 || (args.length === 1 && ['--preflight', '--pure-validator-selfcheck'].includes(args[0])),
  'only --preflight or --pure-validator-selfcheck supported');
if (args[0] === '--pure-validator-selfcheck') {
  await pureValidatorSelfcheck();
} else if (args[0] === '--preflight') {
  const { freeze, freezeSha256 } = await loadFreeze();
  const snapshot = await bindingSnapshot(freeze); assertBinding(snapshot, freeze, freezeSha256);
  console.log(JSON.stringify({ mode: 'read-only-freeze-preflight', runId, candidateHead: snapshot.head,
    sourceCount: freeze.sourceCount, driverSha256: snapshot.driverSha256, freezeSha256,
    nativeChecked: false, formalAcceptance: false, closed: false, productionReady: false, powerLossTested: false }));
} else {
  // Unique run artifacts are never reused/overwritten. Failed attempts need a new driver/run ID.
  assert.equal(await exists(join(here, 'status.json')), false, 'run already has status; retain it and use a new run ID');
  const state = { task: 'WB-06', scope: 'local-windows-synthetic-six-gates', runId, channel,
    status: 'running', formalAcceptance: false, closed: false, productionReady: false, powerLossTested: false,
    startedAt: stamp(), endedAt: null, steps: [], cleanup: {}, failure: null };
  let freeze, freezeSha256, baseline;
  const fail = error => { state.status = 'incomplete';
    state.failure = [state.failure, String(error.stack ?? error)].filter(Boolean).join('\n'); };
  try {
    ({ freeze, freezeSha256 } = await loadFreeze());
    state.candidateHead = freeze.candidateHead; state.sourceCount = freeze.sourceCount;
    state.freezeSha256 = freezeSha256; state.driverSha256 = freeze.driverSha256;
    await save('status.json', state);
    baseline = await bindingSnapshot(freeze); await save('bindings-before.json', baseline);
    await save('sources-before.json', baseline.sources); assertBinding(baseline, freeze, freezeSha256);
    assert.equal(process.platform, 'win32', 'native Windows execution required');
    state.cleanup.nativeBefore = nativeProcesses(); assert.equal(state.cleanup.nativeBefore.length, 0);
    state.cleanup.workspaceBefore = await workspaceDirectories();
    if (await exists(safePath(fullPath))) {
      await copyFile(safePath(fullPath), join(here, 'prior-t091-before.json'));
      state.priorT091Sha256 = await hashFile(join(here, 'prior-t091-before.json'));
    }
    state.environment = { platform: process.platform, node: process.version,
      pnpm: strictCommand(process.env.ComSpec, ['/d', '/s', '/c', 'pnpm --version']).trim(),
      pnpm_config_verify_deps_before_run: 'warn' };
    await save('status.json', state);
    const launcher = pathToFileURL(safePath(helperPaths[1])).href;
    const environment = pathToFileURL(safePath(helperPaths[2])).href;
    const specs = [
      ['full-regression', process.execPath, ['tools/regression/run-full-regression.mjs', '--fresh',
        '--target-timeout-ms=900000', '--window-ms=0', `--channel=${channel}`]],
      ...['test', 'lint', 'typecheck', 'schema:check', 'build'].map(name =>
        [name.replace(':', '-'), process.env.ComSpec, ['/d', '/s', '/c', `pnpm ${name}`]]),
    ];
    for (const [name, executable, commandArgs] of specs) {
      const row = { name, command: executable, args: commandArgs, status: 'running', startedAt: stamp(),
        endedAt: null, log: `${name}.log`, isolatedReceipt: `${name}.isolated.json`, exitCode: null };
      state.steps.push(row); await save('status.json', state);
      try {
        const before = await bindingSnapshot(freeze); await save(`${name}.bindings-before.json`, before);
        assertBinding(before, freeze, freezeSha256);
        row.nativeBefore = nativeProcesses(); assert.equal(row.nativeBefore.length, 0);
        const wrapper = `import {runWithIsolatedTemp} from ${JSON.stringify(launcher)}; ` +
          `import {testEnvironment} from ${JSON.stringify(environment)}; ` +
          `const r=await runWithIsolatedTemp({command:${JSON.stringify(executable)},args:${JSON.stringify(commandArgs)},` +
          `cwd:${JSON.stringify(repo)},env:testEnvironment({...process.env,pnpm_config_verify_deps_before_run:'warn'}),` +
          `receiptPath:${JSON.stringify(join(here, row.isolatedReceipt))}}); ` +
          `console.log(JSON.stringify(r)); process.exitCode=r.exitCode;`;
        row.wrapperSha256 = sha(wrapper); await save('status.json', state);
        assert.equal(await exists(join(here, row.log)), false, `${name} log already exists`);
        const fd = openSync(join(here, row.log), 'wx');
        const started = performance.now();
        let result;
        try { result = spawnSync(process.execPath, ['--input-type=module', '-e', wrapper],
          { cwd: repo, windowsHide: true, stdio: ['ignore', fd, fd] }); }
        finally { closeSync(fd); }
        row.exitCode = result.status; row.signal = result.signal; row.launchError = result.error?.message ?? null;
        row.endedAt = stamp(); row.seconds = (performance.now() - started) / 1000;
        row.logSha256 = await hashFile(join(here, row.log));
        // Copy the actual canonical report even when the full command failed, before other checks can throw.
        if (name === 'full-regression' && await exists(safePath(fullPath))) {
          await copyFile(safePath(fullPath), join(here, 'full-regression-acceptance.json'));
          row.fullReportSha256 = await hashFile(join(here, 'full-regression-acceptance.json'));
        }
        await save('status.json', state);
        const after = await bindingSnapshot(freeze); await save(`${name}.bindings-after.json`, after);
        row.sourceDrift = differingPaths(before.sources, after.sources);
        if (await exists(join(here, row.isolatedReceipt))) {
          row.isolatedReceiptSha256 = await hashFile(join(here, row.isolatedReceipt));
          row.isolated = await json(join(here, row.isolatedReceipt));
        }
        assertBinding(after, freeze, freezeSha256);
        row.nativeAfter = nativeProcesses(); assert.equal(row.nativeAfter.length, 0);
        row.workspaceAfter = await workspaceDirectories();
        assert.deepEqual(row.workspaceAfter, state.cleanup.workspaceBefore, `${name} workspace directories changed`);
        assert.equal(row.exitCode, 0, `${name} failed`); assert.equal(row.signal, null); assert.equal(row.launchError, null);
        assert.ok(row.isolated, `${name} isolated receipt missing`);
        for (const [key, value] of Object.entries({ exitCode: 0, childExitCode: 0, signal: null,
          failure: null, removed: true, managedCacheRemoved: true }))
          assert.equal(row.isolated[key], value, `${name} isolated ${key}`);
        if (name === 'full-regression') {
          assert.ok(row.fullReportSha256, 'canonical full report absent');
          assertFullReport(await json(join(here, 'full-regression-acceptance.json')), row, freeze,
            { channel, discoveredFiles: await discoverTestFiles() });
        }
        if (name === 'test') row.testCounts = literalTestCounts(await readFile(join(here, row.log), 'utf8'));
        row.status = 'passed'; await save('status.json', state);
      } catch (error) { row.status = 'incomplete'; row.endedAt ??= stamp();
        row.failure = String(error.stack ?? error); throw error; }
    }
    assert.equal(state.steps.length, 6); assert.ok(state.steps.every(row => row.status === 'passed'));
    state.status = 'checks-passed';
  } catch (error) { fail(error); }
  finally {
    if (freeze && freezeSha256) {
      try {
        const after = await bindingSnapshot(freeze); await save('bindings-after.json', after);
        await save('sources-after.json', after.sources);
        state.sourceDrift = differingPaths(freeze.sourceMap, after.sources);
        state.sourcesEqual = state.sourceDrift.length === 0;
        assertBinding(after, freeze, freezeSha256);
      } catch (error) { fail(error); }
    }
    // Evaluate both cleanup guards even if the other guard throws; never terminate native processes here.
    try { state.cleanup.nativeAfter = nativeProcesses(); assert.equal(state.cleanup.nativeAfter.length, 0); }
    catch (error) { state.cleanup.nativeCheckFailure = String(error.message); fail(error); }
    try {
      state.cleanup.workspaceAfter = await workspaceDirectories();
      assert.ok(state.cleanup.workspaceBefore, 'workspace baseline was not established');
      state.cleanup.addedWorkspaceDirectories = Object.fromEntries(Object.entries(state.cleanup.workspaceAfter)
        .map(([path, names]) => [path, names.filter(name => !state.cleanup.workspaceBefore[path].includes(name))]));
      assert.deepEqual(state.cleanup.workspaceAfter, state.cleanup.workspaceBefore, 'workspace directory baseline changed');
    } catch (error) { state.cleanup.workspaceCheckFailure = String(error.message); fail(error); }
    state.endedAt = stamp(); await save('status.json', state);
  }
  console.log(JSON.stringify({ status: state.status, runId, candidateHead: state.candidateHead,
    sourceCount: state.sourceCount, sourcesEqual: state.sourcesEqual ?? false,
    steps: state.steps.map(row => ({ name: row.name, exitCode: row.exitCode, status: row.status })),
    failure: state.failure ? 'see status.json' : null, formalAcceptance: false, closed: false,
    productionReady: false, powerLossTested: false }));
  process.exitCode = state.status === 'checks-passed' ? 0 : 1;
}

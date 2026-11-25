import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { withPinnedZip } from '../../portable/zip-read.mjs';
import { PADDLE_C09, PADDLE_MODE, PADDLE_OBSERVER_PATHS } from './applicability.mjs';
import { openCurrentGeneration } from './current-generation.mjs';
import { assertFormalContention, bindingId, G_MEMBERS, OBSERVER, PROFILE } from './formal-g.mjs';
import { digest, keys, metadataLimit, parseJson, plainPath, readPinned, record, sha256, under, validPin } from './pinned-files.mjs';
import preflight from '../../../contracts/acceptance/wb08-c04-formal-preflight.json' with { type: 'json' };

const requiredSources = ['desktop/electron/sidecar/service.ts', 'desktop/electron/sidecar/mineru-service.ts',
  'desktop/native/SidecarHost.cs', 'desktop/native/PathBroker.cs', 'python-core/desensitizer_core/mineru_worker.py', OBSERVER];
const requiredBinaries = ['out/native/SidecarHost.exe', 'out/native/MineruHost.exe', 'out/native/PathBroker.exe',
  'out/native/SidecarIntegrity.cs', 'out/native/MineruIntegrity.cs'];
const requiredRaw = [OBSERVER, 'pnpm-lock.yaml', 'tests/fixtures/T03.3/cases.json'];
const paddleRuntime = PADDLE_OBSERVER_PATHS.mineru;
const paddleLocks = ['references/paddle/model-lock.json', 'references/paddle/runtime-lock.json', 'references/paddle/ocr-policy.json'];
const ordinaryLocks = ['references/runtime/python-3.12.10-embed-amd64.files.json', 'references/markitdown/runtime-lock.json'];
const paddleWorkers = ['python-core/desensitizer_core/paddle_adapter.py', 'python-core/desensitizer_core/paddle_ocr.py',
  'python-core/desensitizer_core/mineru_worker.py', 'python-core/desensitizer_core/sidecar_worker.py',
  'python-core/desensitizer_core/stdio_runtime.py', 'python-core/desensitizer_core/ocr_quality.py'];
const shippedNative = requiredBinaries.filter(path => path.endsWith('.exe'));
const sourceLimit = 4 * 1024 * 1024;
const gitCommit = /^[a-f0-9]{40}$/u;
const positivePid = value => Number.isSafeInteger(value) && value > 0;
const requiredInputs = ['txt', 'docx', 'html', 'pdf'];
const runFile = promisify(execFile);
const sourceScopes = ['contracts', 'desktop', 'python-core', 'tests', 'tools', 'templates/agent', 'package.json', 'pnpm-lock.yaml'];
const paddlePackagedSources = [...paddleWorkers, ...paddleLocks, ...ordinaryLocks];

async function assertCurrentGit(approval, rollbackRef) {
  const { originRoot } = approval.generation;
  assert.ok((await plainPath(originRoot)).isDirectory(), 'ORIGIN_ROOT_REQUIRED');
  async function git(...args) {
    const { stdout } = await runFile('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args],
      { cwd: originRoot, windowsHide: true, encoding: 'utf8', timeout: 15000, maxBuffer: 262144 });
    return stdout.trimEnd();
  }
  assert.equal(resolve(await git('rev-parse', '--show-toplevel')), originRoot, 'EXACT_OWNING_WORKTREE_REQUIRED');
  assert.equal(await git('rev-parse', '--verify', 'HEAD^{commit}'), approval.sourceHead, 'CURRENT_GIT_HEAD_MISMATCH');
  const scopes = approval.engineMode === PADDLE_MODE ? [...sourceScopes, 'references/paddle', ...ordinaryLocks] : sourceScopes;
  await git('diff', '--quiet', '--no-ext-diff', '--no-textconv', approval.sourceHead, '--', ...scopes);
  assert.equal(await git('ls-files', '--others', '--exclude-standard', '--', ...scopes), '', 'UNCOMMITTED_SOURCE_REFUSED');
  await git('cat-file', '-e', approval.productCommit + '^{commit}');
  await git('diff', '--quiet', '--no-ext-diff', '--no-textconv', approval.productCommit, '--', 'desktop', 'python-core');
  if (rollbackRef !== undefined) {
    assert.ok(gitCommit.test(rollbackRef) && rollbackRef !== approval.sourceHead, 'INDEPENDENT_ROLLBACK_COMMIT_REQUIRED');
    await git('merge-base', '--is-ancestor', rollbackRef, approval.sourceHead);
  }
}

async function readPaddlePackagePins(packagePin) {
  await plainPath(packagePin.path);
  return withPinnedZip(packagePin.path, packagePin, async zip => {
    const raw = await zip.read('CaseRedactor-Paddle/便携清单.json', { sha256: packagePin.manifestSha256, bufferLimit: metadataLimit });
    const { entries } = parseJson(raw.data);
    const models = entries.filter(row => row.path.startsWith(paddleRuntime + '/models/')).map(row => row.path);
    assert.ok(models.length > 0, 'PADDLE_C09_MODELS_REQUIRED');
    const names = new Set([...paddlePackagedSources, ...models, paddleRuntime + '/python/python.exe', '.runtime/python/python.exe']);
    const rawPins = entries.filter(row => names.has(row.path));
    const binaryPins = entries.filter(row => shippedNative.includes(row.path));
    assert.ok(rawPins.length === names.size && binaryPins.length === shippedNative.length, 'PADDLE_C09_PACKAGE_CLOSURE_REQUIRED');
    return { raw: rawPins, binaries: binaryPins };
  });
}

async function readBinding(approval, shippedPins) {
  const { generation: { originRoot, config }, bindings, worker } = approval;
  assert.ok(keys(bindings, ['sources', 'binaries', 'raw', 'inputs']) && keys(bindings.inputs, requiredInputs), 'EXACT_BINDING_DOMAINS_REQUIRED');
  assert.ok(preflight.samples.every(sample => bindings.inputs[sample.format]?.sha256 === sample.sha256), 'ORIGINAL_INPUT_PINS_REQUIRED');
  for (const [group, names] of Object.entries({ sources: [...requiredSources, ...(shippedPins ? paddlePackagedSources : []),
    worker, config.path],
    binaries: requiredBinaries, raw: [...requiredRaw, config.path] })) {
    assert.ok(record(bindings[group]) && names.every(name => Object.hasOwn(bindings[group], name)), 'REQUIRED_CURRENT_BINDING: ' + group);
  }
  if (shippedPins) {
    for (const [group, pins] of Object.entries(shippedPins)) {
      for (const { path, bytes, sha256: hash } of pins) {
        assert.ok(bindings[group][path]?.bytes === bytes && bindings[group][path]?.sha256 === hash, 'PADDLE_C09_SHIPPED_PIN_REQUIRED: ' + path);
      }
    }
    const paths = [...Object.keys(bindings.sources), ...Object.keys(bindings.binaries), ...Object.keys(bindings.raw),
      ...Object.values(bindings.inputs).map(pin => pin.path)];
    assert.ok(paths.every(path => typeof path === 'string' && !/(?:^|\/)(?:\.runtime\/mineru(?:[-/]|$)|references\/mineru\/)/iu.test(path)),
      'LEGACY_MINERU_BINDING_REFUSED');
    for (const path of paddlePackagedSources) {
      const source = bindings.sources[path], shipped = bindings.raw[path];
      assert.ok(source.bytes === shipped.bytes && source.sha256 === shipped.sha256, 'PADDLE_C09_SOURCE_AND_SHIPPED_PIN_MISMATCH: ' + path);
    }
  } else {
    assert.ok(Object.keys(bindings.raw).some(path => /^\.runtime\/mineru-[^/]+\/models\/[^/]/u.test(path))
      && Object.keys(bindings.raw).some(path => /^\.runtime\/mineru-[^/]+\/python\/python\.exe$/u.test(path)), 'MINERU_RUNTIME_MODEL_BINDINGS_REQUIRED');
  }
  async function file(group, name, pin) {
    assert.ok(validPin(pin), 'INDEPENDENT_FILE_PIN_REQUIRED: ' + name);
    const path = under(originRoot, group === 'inputs' ? pin.path : name);
    const normalize = group === 'sources' && name !== config.path;
    const observed = await readPinned(path, pin, normalize ? { bufferLimit: sourceLimit } : undefined);
    if (!normalize) return observed.sha256;
    return digest(new TextDecoder('utf-8', { fatal: true }).decode(observed.data).replace(/\r\n/gu, '\n'));
  }
  const result = {};
  for (const [group, pins] of Object.entries(bindings)) {
    const observed = [];
    for (const [name, pin] of Object.entries(pins)) observed.push([name, await file(group, name, pin)]);
    result[group] = Object.fromEntries(observed);
  }
  assert.equal(result.raw[config.path], config.sha256, 'CURRENT_CONFIG_BINDING_REQUIRED');
  return result;
}

function assertApproval(approval) {
  assert.ok(approval?.schemaVersion === 1 && approval.kind === 'C04_INDEPENDENT_FORMAL_G_BINDING'
    && gitCommit.test(approval.sourceHead) && gitCommit.test(approval.productCommit)
    && validPin(approval.executable)
    && /^tools\/wb08\/c04-formal\/[a-z0-9-]+\.mjs$/u.test(approval.worker), 'INDEPENDENT_FORMAL_G_BINDING_REQUIRED');
  const paddle = approval.engineMode === PADDLE_MODE;
  assert.ok(paddle || approval.engineMode === undefined, 'FORMAL_G_ENGINE_MODE_REFUSED');
  if (paddle) {
    assert.ok(approval.productCommit === PADDLE_C09.productCommit && approval.modelRevision === PADDLE_C09.modelRevision
      && approval.package?.engine === 'paddleocr' && approval.package.bytes === PADDLE_C09.archiveBytes
      && approval.package.sha256 === PADDLE_C09.archiveSha256 && approval.package.manifestSha256 === PADDLE_C09.manifestSha256,
    'PINNED_PADDLE_C09_PACKAGE_REQUIRED');
  } else {
    assert.ok(validPin(approval.package) && sha256(approval.package.manifestSha256) && approval.package.engine === 'mineru'
      && approval.package.sha256 !== PADDLE_C09.archiveSha256, 'PINNED_MINERU_PACKAGE_REQUIRED');
  }
  return paddle;
}

export async function admitPaddleGInputs(approval, rollbackRef) {
  assert.ok(assertApproval(approval), 'PADDLE_C09_REQUIRED');
  await assertCurrentGit(approval, rollbackRef);
  await readPinned(approval.executable.path, approval.executable);
  return readBinding(approval, await readPaddlePackagePins(approval.package));
}

export function paddleWorkerResult(stdoutRaw, actual, { runId, generationId }) {
  const expected = { type: 'capture-result', coordinationProfile: PROFILE, runId, generationId, exitCode: 0, status: 'passed',
    engineMode: PADDLE_MODE, modelRevision: PADDLE_C09.modelRevision };
  assert.deepEqual(actual, expected, 'ACTUAL_WORKER_RESULT_REQUIRED');
  const rows = new TextDecoder('utf-8', { fatal: true }).decode(stdoutRaw).trimEnd().split('\n').map(line => JSON.parse(line));
  assert.ok(rows.every(record), 'PADDLE_C09_WORKER_STDOUT_REQUIRED');
  assert.deepEqual(rows.filter(row => row.type === 'capture-result'), [expected], 'ACTUAL_WORKER_STDOUT_RESULT_REQUIRED');
}

// The external reviewer supplies the owning root and the expected pins.
export async function verifyFormalG(approval) {
  const paddle = assertApproval(approval);
  assert.ok(validPin(approval.terminal), 'INDEPENDENT_FORMAL_G_BINDING_REQUIRED');
  await assertCurrentGit(approval);
  const { generation, runId, sourceHead } = approval;
  const sourceRoot = generation.originRoot;
  const engine = paddle ? { engineMode: PADDLE_MODE, modelRevision: PADDLE_C09.modelRevision } : {};
  const observerTargets = paddle ? Object.fromEntries(Object.entries(PADDLE_OBSERVER_PATHS).map(([role, path]) =>
    [role, under(sourceRoot, path)])) : undefined;
  const engineBinding = paddle ? { ...engine, observerTargets } : {};
  const argv = [under(sourceRoot, approval.worker)];
  const current = await openCurrentGeneration({ ...generation, allowedMembers: Object.values(G_MEMBERS) });
  const terminalRaw = await current.read(G_MEMBERS.terminal, approval.terminal, 65536);
  const terminal = parseJson(terminalRaw);
  assert.ok(terminal.schemaVersion === 1 && terminal.kind === 'actual-sidecar-contention-child-close'
    && terminal.coordinationProfile === PROFILE && terminal.status === 'passed' && terminal.runId === runId
    && terminal.generationId === current.generationId && terminal.configRawSha256 === current.configRawSha256
    && terminal.sourceRoot === sourceRoot && terminal.cwd === sourceRoot && terminal.executable === approval.executable.path
    && (!paddle || (terminal.engineMode === engine.engineMode && terminal.modelRevision === engine.modelRevision))
    && terminal.sourceHeadBefore === sourceHead && terminal.sourceHeadAfter === sourceHead, 'CURRENT_OUTER_TERMINAL_BINDING');
  assert.deepEqual(terminal.argv, argv, 'FIXED_ARGV_REQUIRED');
  assert.ok(terminal.exitCode === 0 && terminal.signal === null && terminal.timedOut === false && terminal.launcherExitCode === 0
    && positivePid(terminal.childPid) && positivePid(terminal.parentPid) && terminal.childPid !== terminal.parentPid, 'NATURAL_OUTER_CLOSE_REQUIRED');
  const started = Date.parse(terminal.startedAt), ended = Date.parse(terminal.endedAt);
  assert.ok(Number.isFinite(started) && ended >= started && Number.isSafeInteger(approval.outerTimeoutMs) && approval.outerTimeoutMs > 0
    && ended - started <= approval.outerTimeoutMs, 'OUTER_WINDOW_REQUIRED');
  const workerResult = { type: 'capture-result', coordinationProfile: PROFILE, runId,
    generationId: generation.generationId, exitCode: 0, status: 'passed', ...engine };
  assert.deepEqual(terminal.workerResult, workerResult, 'ACTUAL_WORKER_RESULT_REQUIRED');
  await readPinned(approval.executable.path, approval.executable);
  if (!paddle) await readPinned(approval.package.path, approval.package);
  const shippedPins = paddle ? await readPaddlePackagePins(approval.package) : undefined;
  const binding = await readBinding(approval, shippedPins);
  const { sources, binaries, raw } = binding;
  for (const actual of [terminal.bindingBefore, terminal.bindingAfter]) {
    assert.equal(bindingId(actual), bindingId({ sources, binaries, raw, ...engineBinding }), 'OUTER_BINDING_DRIFT');
  }
  const outputs = ['receipt', 'events', 'stdout', 'stderr'];
  assert.ok(keys(terminal.members, outputs) && outputs.every(key => validPin(terminal.members[key])), 'EXACT_OUTER_MEMBER_PINS_REQUIRED');
  const members = Object.fromEntries(await Promise.all(outputs.map(async key => [key,
    await current.read(G_MEMBERS[key], terminal.members[key], key === 'receipt' ? 262144 : metadataLimit)])));
  if (paddle) paddleWorkerResult(members.stdout, terminal.workerResult, { runId, generationId: generation.generationId });
  const result = assertFormalContention({ receipt: parseJson(members.receipt), eventsRaw: members.events,
    expected: { ...binding, ...engineBinding, runId, generationId: current.generationId, coordinationProfile: PROFILE,
      terminal: { exitCode: terminal.exitCode, signal: terminal.signal, timedOut: terminal.timedOut }, cleanupTimeoutMs: 120000 } });
  assert.ok(result.minUtc >= started && result.maxUtc <= ended, 'EVENT_OUTSIDE_OUTER_WINDOW');
  await current.read(G_MEMBERS.terminal, approval.terminal, 65536);
  assert.equal(bindingId(await readBinding(approval, shippedPins)), bindingId(binding), 'CURRENT_BINDING_CHANGED');
  await readPinned(approval.executable.path, approval.executable);
  await readPinned(approval.package.path, approval.package);
  await assertCurrentGit(approval);
  return { ...result, runId, generationId: current.generationId, sourceHead, productCommit: approval.productCommit,
    packageSha256: approval.package.sha256, manifestSha256: approval.package.manifestSha256 };
}

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { openCurrentGeneration } from './current-generation.mjs';
import { assertFormalContention, bindingId, G_MEMBERS, OBSERVER, PROFILE } from './formal-g.mjs';
import { digest, keys, metadataLimit, parseJson, plainPath, readPinned, record, sha256, under, validPin } from './pinned-files.mjs';
import preflight from '../../../contracts/acceptance/wb08-c04-formal-preflight.json' with { type: 'json' };

const requiredSources = ['desktop/electron/sidecar/service.ts', 'desktop/electron/sidecar/mineru-service.ts',
  'desktop/native/SidecarHost.cs', 'desktop/native/PathBroker.cs', 'python-core/desensitizer_core/mineru_worker.py', OBSERVER];
const requiredBinaries = ['out/native/SidecarHost.exe', 'out/native/MineruHost.exe', 'out/native/PathBroker.exe',
  'out/native/SidecarIntegrity.cs', 'out/native/MineruIntegrity.cs'];
const requiredRaw = [OBSERVER, 'pnpm-lock.yaml', 'tests/fixtures/T03.3/cases.json'];
const sourceLimit = 4 * 1024 * 1024;
const gitCommit = /^[a-f0-9]{40}$/u;
const positivePid = value => Number.isSafeInteger(value) && value > 0;
const requiredInputs = ['txt', 'docx', 'html', 'pdf'];
const candidate09Zip = '52781ff2c5d5bd03bb05abb3200695f8f16b4bf033dd76290b4a740177080d30';
const runFile = promisify(execFile);
const sourceScopes = ['contracts', 'desktop', 'python-core', 'tests', 'tools', 'templates/agent', 'package.json', 'pnpm-lock.yaml'];

async function assertCurrentGit(approval) {
  const { originRoot } = approval.generation;
  assert.ok((await plainPath(originRoot)).isDirectory(), 'ORIGIN_ROOT_REQUIRED');
  async function git(...args) {
    const { stdout } = await runFile('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args],
      { cwd: originRoot, windowsHide: true, encoding: 'utf8', timeout: 15000, maxBuffer: 262144 });
    return stdout.trimEnd();
  }
  assert.equal(resolve(await git('rev-parse', '--show-toplevel')), originRoot, 'EXACT_OWNING_WORKTREE_REQUIRED');
  assert.equal(await git('rev-parse', '--verify', 'HEAD^{commit}'), approval.sourceHead, 'CURRENT_GIT_HEAD_MISMATCH');
  await git('diff', '--quiet', '--no-ext-diff', '--no-textconv', approval.sourceHead, '--', ...sourceScopes);
  assert.equal(await git('ls-files', '--others', '--exclude-standard', '--', ...sourceScopes), '', 'UNCOMMITTED_SOURCE_REFUSED');
  await git('cat-file', '-e', approval.productCommit + '^{commit}');
  await git('diff', '--quiet', '--no-ext-diff', '--no-textconv', approval.productCommit, '--', 'desktop', 'python-core');
}

async function readBinding(approval) {
  const { generation: { originRoot, config }, bindings, worker } = approval;
  assert.ok(keys(bindings, ['sources', 'binaries', 'raw', 'inputs']) && keys(bindings.inputs, requiredInputs), 'EXACT_BINDING_DOMAINS_REQUIRED');
  assert.ok(preflight.samples.every(sample => bindings.inputs[sample.format]?.sha256 === sample.sha256), 'ORIGINAL_INPUT_PINS_REQUIRED');
  for (const [group, names] of Object.entries({ sources: [...requiredSources, worker, config.path],
    binaries: requiredBinaries, raw: [...requiredRaw, config.path] })) {
    assert.ok(record(bindings[group]) && names.every(name => Object.hasOwn(bindings[group], name)), 'REQUIRED_CURRENT_BINDING: ' + group);
  }
  assert.ok(Object.keys(bindings.raw).some(path => /^\.runtime\/mineru-[^/]+\/models\/[^/]/u.test(path))
    && Object.keys(bindings.raw).some(path => /^\.runtime\/mineru-[^/]+\/python\/python\.exe$/u.test(path)), 'MINERU_RUNTIME_MODEL_BINDINGS_REQUIRED');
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

// approval is supplied by the external reviewer, with pins from the admitted
// owning root. Nothing in the producer receipt may choose its own expected pins.
export async function verifyFormalG(approval) {
  assert.ok(approval?.schemaVersion === 1 && approval.kind === 'C04_INDEPENDENT_FORMAL_G_BINDING'
    && gitCommit.test(approval.sourceHead) && gitCommit.test(approval.productCommit)
    && validPin(approval.terminal) && validPin(approval.executable)
    && /^tools\/wb08\/c04-formal\/[a-z0-9-]+\.mjs$/u.test(approval.worker), 'INDEPENDENT_FORMAL_G_BINDING_REQUIRED');
  assert.ok(validPin(approval.package) && sha256(approval.package.manifestSha256) && approval.package.engine === 'mineru'
    && approval.package.sha256 !== candidate09Zip, 'PINNED_MINERU_PACKAGE_REQUIRED');
  await assertCurrentGit(approval);
  const { generation, runId, sourceHead } = approval;
  const sourceRoot = generation.originRoot;
  const argv = [under(sourceRoot, approval.worker)];
  const current = await openCurrentGeneration({ ...generation, allowedMembers: Object.values(G_MEMBERS) });
  const terminalRaw = await current.read(G_MEMBERS.terminal, approval.terminal, 65536);
  const terminal = parseJson(terminalRaw);
  assert.ok(terminal.schemaVersion === 1 && terminal.kind === 'actual-sidecar-contention-child-close'
    && terminal.coordinationProfile === PROFILE && terminal.status === 'passed' && terminal.runId === runId
    && terminal.generationId === current.generationId && terminal.configRawSha256 === current.configRawSha256
    && terminal.sourceRoot === sourceRoot && terminal.cwd === sourceRoot && terminal.executable === approval.executable.path
    && terminal.sourceHeadBefore === sourceHead && terminal.sourceHeadAfter === sourceHead, 'CURRENT_OUTER_TERMINAL_BINDING');
  assert.deepEqual(terminal.argv, argv, 'FIXED_ARGV_REQUIRED');
  assert.ok(terminal.exitCode === 0 && terminal.signal === null && terminal.timedOut === false && terminal.launcherExitCode === 0
    && positivePid(terminal.childPid) && positivePid(terminal.parentPid) && terminal.childPid !== terminal.parentPid, 'NATURAL_OUTER_CLOSE_REQUIRED');
  const started = Date.parse(terminal.startedAt), ended = Date.parse(terminal.endedAt);
  assert.ok(Number.isFinite(started) && ended >= started && Number.isSafeInteger(approval.outerTimeoutMs) && approval.outerTimeoutMs > 0
    && ended - started <= approval.outerTimeoutMs, 'OUTER_WINDOW_REQUIRED');
  assert.deepEqual(terminal.workerResult, { type: 'capture-result', coordinationProfile: PROFILE, runId,
    generationId: generation.generationId, exitCode: 0, status: 'passed' }, 'ACTUAL_WORKER_RESULT_REQUIRED');
  await readPinned(approval.executable.path, approval.executable);
  await readPinned(approval.package.path, approval.package);
  const binding = await readBinding(approval);
  const { sources, binaries, raw } = binding;
  for (const actual of [terminal.bindingBefore, terminal.bindingAfter]) {
    assert.equal(bindingId(actual), bindingId({ sources, binaries, raw }), 'OUTER_BINDING_DRIFT');
  }
  const outputs = ['receipt', 'events', 'stdout', 'stderr'];
  assert.ok(keys(terminal.members, outputs) && outputs.every(key => validPin(terminal.members[key])), 'EXACT_OUTER_MEMBER_PINS_REQUIRED');
  const members = Object.fromEntries(await Promise.all(outputs.map(async key => [key,
    await current.read(G_MEMBERS[key], terminal.members[key], key === 'receipt' ? 262144 : metadataLimit)])));
  const result = assertFormalContention({ receipt: parseJson(members.receipt), eventsRaw: members.events,
    expected: { ...binding, runId, generationId: current.generationId, coordinationProfile: PROFILE,
      terminal: { exitCode: terminal.exitCode, signal: terminal.signal, timedOut: terminal.timedOut }, cleanupTimeoutMs: 120000 } });
  assert.ok(result.minUtc >= started && result.maxUtc <= ended, 'EVENT_OUTSIDE_OUTER_WINDOW');
  await current.read(G_MEMBERS.terminal, approval.terminal, 65536);
  assert.equal(bindingId(await readBinding(approval)), bindingId(binding), 'CURRENT_BINDING_CHANGED');
  await readPinned(approval.executable.path, approval.executable);
  await readPinned(approval.package.path, approval.package);
  await assertCurrentGit(approval);
  return { ...result, runId, generationId: current.generationId, sourceHead, productCommit: approval.productCommit,
    packageSha256: approval.package.sha256, manifestSha256: approval.package.manifestSha256 };
}

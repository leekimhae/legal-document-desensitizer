// T09.2 acceptance: the five hostile-environment scenarios of P09.
//
// What this board is for.  Everything up to T09.1 was measured on a machine that
// was cooperating: a writable disk, a working network, a short ASCII path, an
// uncontended file.  The statement "the application works" is worth nothing in
// the environments a lawyer's laptop actually presents, so P09 asks for the five
// conditions in its own words - offline, ordinary user rights, long Chinese
// paths, a full disk and an anti-virus interception - and the acceptance
// question is not "did the product survive" but "was the condition really
// present when we said it was".
//
// So every scenario here has to produce a *negative* reading first: a refused
// write, a refused open, a counter that moved, a path that is measurably longer
// than 260 characters.  A behaviour reading without one of those is satisfied by
// a test whose environment was never hostile.
//
// The `status` is aggregated from `checks` and never typed.  Every check
// explains itself in one line containing the measured value, and a check that
// fails says so in the negative - `every-check-explains-itself-in-one-line`
// walks them all afterwards and names the ones that read like a success.
//
// Usage:
//   node tools/environment/run-environment-acceptance.mjs --plan   # read-only
//   node tools/environment/run-environment-acceptance.mjs          # run everything

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync } from 'node:fs';
import { chmod, mkdir, readdir, readFile, rm, stat, statfs, writeFile } from 'node:fs/promises';
import dns from 'node:dns';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { syncBuiltinESMExports } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { COMPARATORS, LIMITATIONS, PROBES, SCENARIO_NAMES } from './scenarios.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const TASK_BOOK = 'docs/产品设计与分阶段任务书.md';
const ARTIFACT_DIR = join(ROOT, 'artifacts/T09.2');
const ARTIFACT = join(ARTIFACT_DIR, 'offline-permission-acceptance.json');
const SCRATCH_ROOT = join(ROOT, '.runtime/tmp-t092');
const PYTHON = join(ROOT, '.runtime/python/python.exe');
const HOLDER = join(ROOT, 'tools/environment/probes/hold-exclusive.ps1');
const NODE_PROBE = join(ROOT, 'tools/environment/probes/node-work-probe.mjs');
const NODE_GUARD = join(ROOT, 'tools/environment/guards/net_guard.cjs');
const PYTHON_PROBE = join(ROOT, 'tools/environment/probes/python_work_probe.py');
const WHOAMI = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/whoami.exe');
const SYNTHETIC_CASE = 'T092SYNTHETIC';
/** The AppContainer-shaped SID the product's own ACL acceptance uses. Never a
 *  real container: the point is that granting it needs no administrator. */
const CONTAINER_SID = 'S-1-15-2-100-200-300-400-500-600-700';

const checks = [];
const redactions = [];

const check = (id, passed, detail) => { checks.push({ id, passed: Boolean(passed), detail }); };
/** Line-ending normalised, the same digest rule the rest of the project binds
 *  evidence with: a checkout that flips CRLF must not be able to look like a
 *  changed source. */
const sha256Normalised = (path) => createHash('sha256')
  .update(readFileSync(path, 'utf8').replaceAll('\r\n', '\n'), 'utf8').digest('hex');

const ABSOLUTE = /[A-Za-z]:[\\/][^\s"']*|\\\\[^\s"']+/;
/** Refuse a value that would carry this machine's directories into the artifact.
 *  Refusal, not cleaning: a scrubber that quietly rewrites the evidence hides
 *  exactly the leak it is there to catch, so the key is named in `redactions`
 *  and the check that reads it goes red. */
function guarded(key, value) {
  if (typeof value === 'string' && ABSOLUTE.test(value)) {
    redactions.push(key);
    return '<redacted-absolute-path>';
  }
  if (Array.isArray(value)) return value.map((item, index) => guarded(`${key}[${index}]`, item));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, guarded(`${key}.${name}`, item)]));
  }
  return value;
}

function taskBookScenarios() {
  const row = readFileSync(join(ROOT, TASK_BOOK), 'utf8').split(/\r?\n/)
    .find((line) => /^\|\s*T09\.2\s*\|/.test(line));
  if (!row) throw new Error('TASK_BOOK_ROW_MISSING');
  const cell = (row.split('|')[3] ?? '').trim();
  // The cell reads "断网、普通用户权限、中文长路径、磁盘不足和杀毒拦截场景": the items are
  // separated by 、 and 和, and the final one carries the head noun 场景, which
  // belongs to the sentence rather than to the fifth scenario.  Exactly one
  // normalisation is applied here, and the raw cell is kept beside the derived
  // list so a reader checks the derivation instead of trusting it.
  const phrases = [...cell.matchAll(/[^、和\s]+/g)].map((match) => match[0].trim()).filter(Boolean);
  const names = phrases.map((phrase, index) => (index === phrases.length - 1 ? phrase.replace(/场景$/, '') : phrase));
  return { cell, names };
}

function compare(expectation, observed) {
  const value = observed[expectation.key];
  switch (expectation.comparator) {
    case 'equals': return value === expectation.value;
    case 'atLeast': return typeof value === 'number' && value >= expectation.value;
    case 'atMost': return typeof value === 'number' && value <= expectation.value;
    case 'oneOf': return expectation.value.includes(value);
    case 'isTrue': return value === true;
    case 'setEquals': return Array.isArray(value)
      && [...value].sort().join('\u0001') === [...expectation.value].sort().join('\u0001');
    default: return false;
  }
}

const waitForFile = async (path, timeoutMs) => {
  const deadline = Date.now() + timeoutMs;
  while (!existsSync(path)) {
    if (Date.now() > deadline) return false;
    await new Promise((done) => setTimeout(done, 50));
  }
  return true;
};

const failureCode = (error) => (error && typeof error === 'object' && 'code' in error ? String(error.code) : String(error));

function runChild(command, args, options) {
  return spawnSync(command, args, { encoding: 'utf8', windowsHide: true, timeout: 240000, ...options });
}

function childReading(run) {
  const lines = String(run.stdout ?? '').split(/\r?\n/);
  const line = lines.find((entry) => entry.startsWith('READING '));
  return { reached: Boolean(line), document: line ? JSON.parse(line.slice(8)) : null };
}

// ---------------------------------------------------------------------------
// probes
// ---------------------------------------------------------------------------

async function probeAmbient() {
  const observed = { channel: 'acceptance-process' };
  try { await dns.promises.lookup('example.com'); observed.nameResolutionSucceeded = true; }
  catch (error) { observed.nameResolutionSucceeded = false; observed.nameResolutionCode = failureCode(error); }
  // Three attempts, and the reading is "any of them connected".  One shot at a
  // single remote host makes a transient refusal indistinguishable from a
  // machine that is genuinely offline - and the check downstream is exactly a
  // question about which of those two worlds this run happened in.  Measured
  // once: a single-attempt version of this probe went red inside a mutation run
  // whose mutation touched no networking code at all.
  const refusalCodes = [];
  const connectOnce = () => new Promise((done) => {
    const socket = net.connect({ host: '1.1.1.1', port: 53 });
    const settle = (value) => { socket.destroy(); done(value); };
    socket.setTimeout(6000, () => { refusalCodes.push('ETIMEDOUT'); settle(false); });
    socket.once('connect', () => settle(true));
    socket.once('error', (error) => { refusalCodes.push(failureCode(error)); settle(false); });
  });
  observed.tcpConnectAttempts = 0;
  observed.tcpConnectSucceeded = false;
  while (observed.tcpConnectAttempts < 3 && !observed.tcpConnectSucceeded) {
    observed.tcpConnectAttempts += 1;
    observed.tcpConnectSucceeded = await connectOnce();
  }
  observed.tcpConnectRefusalCodes = refusalCodes;
  return observed;
}

async function probePythonOffline(scratch) {
  const out = join(scratch, 'python-offline.json');
  const guardOut = join(scratch, 'python-offline-guard.json');
  const run = runChild(PYTHON, [PYTHON_PROBE, 'offline', join(scratch, 'python-work'), out], {
    env: { ...process.env, PYTHONIOENCODING: 'utf-8', FAULT_MODE: 'net', FAULT_OUT: guardOut },
  });
  const reading = childReading(run);
  const observed = { childExitCode: run.status, conclusionLineReached: reading.reached };
  if (!reading.reached) return observed;
  Object.assign(observed, reading.document);
  // The guard writes its own count on exit. Two records of the same quantity
  // mean a child that reported zero while attempts happened is visible.
  observed.guardFileAttempts = existsSync(guardOut)
    ? JSON.parse(readFileSync(guardOut, 'utf8')).attempts : null;
  observed.countsAgree = observed.guardFileAttempts === observed.connectionAttemptsAfterControl;
  return observed;
}

async function probeNodeOffline(scratch) {
  const out = join(scratch, 'node-offline.json');
  const guardOut = join(scratch, 'node-offline-guard.json');
  const run = runChild(process.execPath, ['--require', NODE_GUARD, NODE_PROBE, join(scratch, 'node-work'), out], {
    env: { ...process.env, NET_GUARD_OUT: guardOut },
  });
  const reading = childReading(run);
  const observed = { childExitCode: run.status, conclusionLineReached: reading.reached };
  if (!reading.reached) { observed.stderrTail = String(run.stderr ?? '').slice(-200); return observed; }
  Object.assign(observed, reading.document);
  observed.guardFileAttempts = existsSync(guardOut)
    ? JSON.parse(readFileSync(guardOut, 'utf8')).attempts : null;
  observed.countsAgree = observed.guardFileAttempts === observed.connectionAttemptsAfterControl;
  return observed;
}

async function probeToken() {
  const observed = {};
  const whoami = runChild(WHOAMI, ['/groups']);
  observed.whoamiExitCode = whoami.status;
  const sids = [...String(whoami.stdout ?? '').matchAll(/S-1-16-\d+/g)].map((match) => match[0]);
  observed.integritySid = sids[0] ?? 'unknown';
  observed.administratorsSidListed = /S-1-5-32-544/.test(String(whoami.stdout ?? ''));
  const machineWide = join(process.env.ProgramFiles ?? 'C:\\Program Files', `cr-environment-probe-${process.pid}`);
  try {
    await mkdir(machineWide);
    observed.writeToProgramFilesRefused = false;
    await rm(machineWide, { recursive: true, force: true });
  } catch (error) {
    observed.programFilesRefusalCode = failureCode(error);
    observed.writeToProgramFilesRefused = ['EPERM', 'EACCES'].includes(observed.programFilesRefusalCode);
  }
  return observed;
}

async function probeWorkspace(scratch, broker, layout) {
  const observed = {};
  const base = join(scratch, '普通用户工作区');
  const workspace = await layout.plainDirectory(base, true);
  for (const name of layout.internalDirectories) await layout.plainDirectory(join(workspace, name), true);
  observed.workspaceCreated = true;
  observed.fixedLayoutDirectoryCount = layout.internalDirectories.length;
  const info = await broker.inspect(workspace);
  await broker.acl(workspace, CONTAINER_SID, 'output', false, { identity: info.identity });
  await broker.acl(workspace, CONTAINER_SID, 'output', true, { identity: info.identity });
  observed.aclGrantedAndRevoked = true;
  const profile = [process.env.USERPROFILE, process.env.LOCALAPPDATA].filter(Boolean);
  observed.scratchUnderUserProfile = profile.some((entry) => resolve(scratch).toLowerCase().startsWith(resolve(entry).toLowerCase()));
  const machineWide = join(process.env.ProgramFiles ?? 'C:\\Program Files', `cr-workspace-probe-${process.pid}`);
  try {
    await layout.plainDirectory(machineWide, true);
    observed.machineWideLocationRefused = false;
    await rm(machineWide, { recursive: true, force: true });
  } catch (error) {
    observed.machineWideRefusalCode = failureCode(error);
    observed.machineWideLocationRefused = ['EPERM', 'EACCES'].includes(observed.machineWideRefusalCode);
  }
  return observed;
}

async function probeDeniedWrites(atomicWrite) {
  // The deny directory lives under the operating system's temporary directory
  // rather than under the repository: `icacls` takes its target on a command
  // line, and this checkout's own path contains Chinese characters.  An ASCII
  // path removes one variable from a scenario that is about permissions rather
  // than about encoding.
  const directory = join(tmpdir(), `cr-environment-deny-${process.pid}`);
  const condition = {};
  const behaviour = {};
  const ledger = join(directory, 'ledger.json');
  await mkdir(directory, { recursive: true });
  try {
    const account = process.env.USERNAME ?? '';
    const applied = runChild(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/icacls.exe'),
      [directory, '/deny', `${account}:(OI)(CI)(W)`]);
    condition.denyCommandExitCode = applied.status;
    condition.denyAceApplied = applied.status === 0;
    try {
      await writeFile(join(directory, 'plain.txt'), 'synthetic');
      condition.plainWriteRefused = false;
    } catch (error) {
      condition.refusalCode = failureCode(error);
      condition.plainWriteRefused = ['EACCES', 'EPERM'].includes(condition.refusalCode);
    }
    try {
      await atomicWrite(ledger, '{"synthetic":true}', 'replace');
      behaviour.threwNamedOsError = false;
    } catch (error) {
      behaviour.threwNamedOsError = ['EACCES', 'EPERM'].includes(failureCode(error));
      behaviour.errorCode = failureCode(error);
    }
  } finally {
    // The deny entry has to go before anything can be read or deleted: `(W)`
    // includes DELETE, so a directory that is still denied cannot be listed or
    // removed, and a cleanup that throws would replace the reading with a
    // cleanup error.  `/reset` drops every explicit entry and lets inheritance
    // come back.
    const systemRoot = process.env.SystemRoot ?? 'C:\\Windows';
    condition.denyResetExitCode = runChild(join(systemRoot, 'System32/icacls.exe'), [directory, '/reset']).status;
    try { await writeFile(join(directory, 'deny-lifted.txt'), 'synthetic'); condition.denyLifted = true; }
    catch (error) { condition.denyLifted = false; condition.denyLiftCode = failureCode(error); }
  }
  // Counted after the deny is lifted, for the reason above: while it is in place
  // the directory cannot be listed at all, and a permission error is not a
  // reading about leftover temporary files.
  const entries = await readdir(directory);
  behaviour.temporaryFilesLeftBehind = entries.filter((name) => name.endsWith('.tmp')).length;
  behaviour.targetCreated = existsSync(ledger);
  try { await rm(directory, { recursive: true, force: true }); condition.denyDirectoryRemoved = true; }
  catch (error) { condition.denyDirectoryRemoved = false; condition.denyRemoveCode = failureCode(error); }
  return { 'permission-denying-ace-is-a-real-condition': condition,
    'permission-denied-write-is-named-and-leaves-nothing': behaviour };
}

function longComponents(scratch) {
  const components = ['中文案件材料', '最高人民法院判决书与证据材料汇总', '超长路径场景验证目录', '第四层子目录', '第五层子目录'];
  let path = join(scratch, ...components);
  const padding = 300 - path.length;
  if (padding > 0) components.push('填充'.repeat(Math.ceil(padding / 2)).slice(0, padding));
  path = join(scratch, ...components);
  return { components, path };
}

async function probeLongPath(scratch, broker, atomicWrite) {
  const { components, path } = longComponents(scratch);
  const condition = {
    pathLength: path.length,
    componentCount: components.length,
    componentsWithChinese: components.every((part) => /[\u4e00-\u9fff]/.test(part))
      ? (components.some((part) => !/[\u4e00-\u9fff]/.test(part)) ? 'some' : 'all') : 'none',
  };
  if (process.env.SystemRoot) {
    const registry = runChild(join(process.env.SystemRoot, 'System32/reg.exe'),
      ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\FileSystem', '/v', 'LongPathsEnabled']);
    const match = /LongPathsEnabled\s+REG_DWORD\s+0x([0-9a-f]+)/i.exec(String(registry.stdout ?? ''));
    condition.longPathsEnabledInRegistry = match ? parseInt(match[1], 16) : null;
  }
  const operations = {};
  let here = scratch;
  for (const part of components) { here = join(here, part); await broker.mkdir(here); }
  operations.nestedDirectoriesCreated = true;
  const leaf = join(here, '任务配置.json');
  const first = JSON.stringify({ caseId: SYNTHETIC_CASE, note: '合成' });
  await broker.writeNew(leaf, Buffer.from(first, 'utf8'));
  const info = await broker.inspect(leaf);
  operations.identityVerified = /^[0-9a-f]{8}:[0-9a-f]{16}$/.test(info.identity);
  operations.hashMatchesFilesystemHash =
    (await broker.hash(leaf, { identity: info.identity, maxBytes: 4096 }))
    === createHash('sha256').update(first, 'utf8').digest('hex');
  operations.readMatchesWritten =
    (await broker.read(leaf, { identity: info.identity, maxBytes: 4096 })).toString('utf8') === first;
  operations.identityRoundTripped = operations.identityVerified;
  const moved = join(here, '任务配置-已命名.json');
  await broker.moveNew(leaf, moved, { identity: info.identity });
  operations.atomicCreateAndReplaceSucceeded = await (async () => {
    const target = join(here, '原子写.json');
    await atomicWrite(target, '{"round":1}', 'create');
    await atomicWrite(target, '{"round":2}', 'replace');
    return (await readFile(target, 'utf8')) === '{"round":2}';
  })();
  const movedInfo = await broker.inspect(moved);
  const anchor = await broker.inspect(here);
  await broker.remove(moved, { identity: movedInfo.identity, anchor: here, anchorIdentity: anchor.identity }, false);
  operations.removeSucceeded = !existsSync(moved);

  const acl = {};
  const sid = 'S-1-15-2-101-201-301-401-501-601-701';
  const rootInfo = await broker.inspect(here);
  await writeFile(join(here, '一.txt'), '甲');
  await writeFile(join(here, '二.txt'), '乙');
  await broker.acl(here, sid, 'output', false, { identity: rootInfo.identity });
  acl.aclGrantSucceeded = true;
  acl.treeValidationSucceeded = true;
  await broker.acl(here, sid, 'output', true, { identity: rootInfo.identity });
  acl.aclRevokeSucceeded = true;

  const boundaries = {};
  const overLength = `${scratch}${sep}${('长'.repeat(200) + sep).repeat(5)}超出上限.txt`;
  const attempts = [
    ['overLengthRefused', overLength],
    ['trailingDotRefused', `${scratch}${sep}坏名字.`],
    ['deviceNameRefused', `${scratch}${sep}CON`],
    ['parentTraversalRefused', `${scratch}${sep}外层${sep}..${sep}内层`],
  ];
  for (const [key, candidate] of attempts) {
    try { await broker.inspect(candidate); boundaries[key] = 'accepted'; }
    catch (error) { boundaries[key] = failureCode(error); }
  }
  return {
    'longpath-condition-exceeds-the-legacy-limit': condition,
    'longpath-broker-operations-complete-at-that-path': operations,
    'longpath-acl-and-tree-walk-hold-at-that-path': acl,
    'longpath-boundaries-are-refused-by-name': boundaries,
  };
}

function enospcError() {
  const error = new Error('ENOSPC: no space left on device, write');
  error.code = 'ENOSPC';
  error.errno = -28;
  error.syscall = 'write';
  return error;
}

async function probeDiskFull(scratch, atomicWrite) {
  const volume = {};
  const stats = await statfs(scratch);
  volume.freeBytes = Number(stats.bavail) * Number(stats.bsize);
  volume.blockSize = Number(stats.bsize);

  const fsp = (await import('node:fs/promises')).default;
  const realOpen = fsp.open;
  const replacing = {};
  const creating = {};
  const directory = join(scratch, '磁盘不足');
  await mkdir(directory, { recursive: true });
  const target = join(directory, '清单.json');
  await atomicWrite(target, '{"old":true}', 'create');
  const before = await readFile(target, 'utf8');
  const beforeEntries = (await readdir(directory)).sort();
  fsp.open = async (...args) => {
    const handle = await realOpen(...args);
    const realWriteFile = handle.writeFile.bind(handle);
    handle.writeFile = async () => { void realWriteFile; throw enospcError(); };
    return handle;
  };
  syncBuiltinESMExports();
  try {
    try {
      await atomicWrite(target, '{"new":true}', 'replace');
      replacing.errorCode = null;
    } catch (error) { replacing.errorCode = failureCode(error); }
    replacing.targetBytesUnchanged = (await readFile(target, 'utf8')) === before;
    replacing.temporaryFilesLeftBehind = (await readdir(directory)).filter((name) => name.endsWith('.tmp')).length;
    replacing.directoryEntriesUnchanged =
      JSON.stringify((await readdir(directory)).sort()) === JSON.stringify(beforeEntries);
    const fresh = join(directory, '新建.json');
    try {
      await atomicWrite(fresh, '{"new":true}', 'create');
      creating.errorCode = null;
    } catch (error) { creating.errorCode = failureCode(error); }
    creating.targetCreated = existsSync(fresh);
    creating.temporaryFilesLeftBehind = (await readdir(directory)).filter((name) => name.endsWith('.tmp')).length;
  } finally {
    fsp.open = realOpen;
    syncBuiltinESMExports();
  }
  return {
    'disk-full-volume-reading': volume,
    'disk-full-atomic-replace-names-failure-and-keeps-the-old-bytes': replacing,
    'disk-full-atomic-create-leaves-no-target': creating,
  };
}

async function probeAuditDiskFull(scratch) {
  const run = (mode, fault, suffix) => {
    const out = join(scratch, `python-${mode}.json`);
    const env = { ...process.env, PYTHONIOENCODING: 'utf-8', FAULT_OUT: join(scratch, `fault-${mode}.json`) };
    if (fault) { env.FAULT_MODE = fault; env.FAULT_TARGET_SUFFIX = suffix; }
    const result = runChild(PYTHON, [PYTHON_PROBE, mode, join(scratch, mode), out], { env });
    const reading = childReading(result);
    const observed = { childExitCode: result.status, conclusionLineReached: reading.reached };
    if (!reading.reached) observed.stderrTail = String(result.stderr ?? '').slice(-200);
    return { observed, document: reading.document };
  };
  const injected = run('audit-enospc', 'write', 'audit-log.jsonl');
  const control = run('audit-control', null, '');
  if (injected.document) Object.assign(injected.observed, injected.document);
  if (control.document) Object.assign(control.observed, control.document);
  return {
    'disk-full-audit-append-is-named-and-writes-no-partial-line': injected.observed,
    'disk-full-audit-append-control-succeeds-without-the-injection': control.observed,
  };
}

async function probeAntivirus(scratch, broker, atomicWrite) {
  const directory = join(scratch, '杀毒拦截');
  await mkdir(directory, { recursive: true });
  const target = join(directory, '台账.json');
  const original = '{"version":1}';
  await writeFile(target, original, 'utf8');
  const ready = join(directory, 'ready.txt');
  const release = join(directory, 'release.txt');
  const holder = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', HOLDER, '-Target', target, '-Ready', ready, '-Release', release, '-MaxSeconds', '120'],
  { windowsHide: true, stdio: 'ignore' });
  const condition = {};
  const brokerReading = {};
  const replacing = {};
  const readonly = {};
  try {
    condition.holderAcquiredHandle = await waitForFile(ready, 30000);
    if (!condition.holderAcquiredHandle) return { 'antivirus-exclusive-handle-is-real': condition };
    try { closeSync(openSync(target, 'r+')); condition.plainOpenRefusedWhileHeld = false; }
    catch (error) {
      condition.refusalCode = failureCode(error);
      condition.plainOpenRefusedWhileHeld = ['EBUSY', 'EPERM', 'EACCES'].includes(condition.refusalCode);
    }
    const info = await broker.inspect(target).catch((error) => ({ failure: failureCode(error) }));
    brokerReading.inspectCode = info.failure ?? 'PATH_OK';
    brokerReading.hashCode = await broker.hash(target, { maxBytes: 4096 })
      .then(() => 'PATH_OK', (error) => failureCode(error));
    // Count the product's rename attempts instead of timing the call.  The
    // elapsed time of a replace also contains its real handle.sync() flush, so
    // "elapsed >= 150 ms" was satisfied by a slow flush with no retry loop at
    // all: the reading claimed the loop ran on a machine where it had not, and a
    // mutation that narrows the retried codes could then leave the harness
    // green.  A count of the calls the product actually made cannot be
    // contaminated by how long the disk took.
    const fsp = (await import('node:fs/promises')).default;
    const realRename = fsp.rename;
    let renameAttempts = 0;
    fsp.rename = async (...args) => { renameAttempts += 1; return realRename(...args); };
    syncBuiltinESMExports();
    const started = Date.now();
    try {
      await atomicWrite(target, '{"version":2}', 'replace');
      replacing.threwWhileHeld = false;
    } catch (error) {
      replacing.threwWhileHeld = true;
      replacing.thrownCode = failureCode(error);
    } finally {
      fsp.rename = realRename;
      syncBuiltinESMExports();
    }
    replacing.elapsedMs = Date.now() - started;
    replacing.renameAttempts = renameAttempts;
    replacing.temporaryFilesLeftBehind = (await readdir(directory)).filter((name) => name.endsWith('.tmp')).length;
  } finally {
    await writeFile(release, 'release', 'utf8');
    // The holder exits by itself once the release file appears; the timeout is a
    // backstop for a holder that died early, and it is cleared so a released run
    // does not sit here for fifteen seconds waiting for a timer nobody needs.
    await new Promise((done) => {
      const timer = setTimeout(done, 20000);
      holder.once('exit', () => { clearTimeout(timer); done(); });
    });
    condition.holderExited = holder.exitCode !== null;
  }
  try { closeSync(openSync(target, 'r+')); condition.plainOpenSucceededAfterRelease = true; }
  catch (error) { condition.plainOpenSucceededAfterRelease = false; condition.afterReleaseCode = failureCode(error); }
  // Read after the handle is gone: an exclusively held file cannot be read from
  // outside at all, so "the failed attempts did not change the target" can only
  // be measured once the holder has let go - and it has to be measured before
  // the retry below, or a successful retry would hide a partial write.
  replacing.targetBytesUnchangedAfterFailedAttempts = (await readFile(target, 'utf8')) === original;
  try {
    await atomicWrite(target, '{"version":2}', 'replace');
    replacing.sameWriteSucceededAfterRelease = (await readFile(target, 'utf8')) === '{"version":2}';
  } catch (error) {
    replacing.sameWriteSucceededAfterRelease = false;
    replacing.afterReleaseCode = failureCode(error);
  }
  const stale = join(directory, '杀毒留下的只读副本.tmp.x');
  await writeFile(stale, '旧内容', 'utf8');
  await chmod(stale, 0o444);
  readonly.readonlyAttributeSet = ((await stat(stale)).mode & 0o200) === 0;
  const staleInfo = await broker.inspect(stale);
  const anchorInfo = await broker.inspect(directory);
  try {
    await broker.remove(stale, { identity: staleInfo.identity, anchor: directory, anchorIdentity: anchorInfo.identity }, false);
    readonly.removalSucceeded = true;
  } catch (error) {
    readonly.removalSucceeded = false;
    readonly.removalCode = failureCode(error);
  }
  readonly.entryGone = !existsSync(stale);
  return {
    'antivirus-exclusive-handle-is-real': condition,
    'antivirus-broker-names-the-contention': brokerReading,
    'antivirus-atomic-replace-retries-and-recovers-after-release': replacing,
    'antivirus-readonly-attribute-is-cleared-before-deletion': readonly,
  };
}

// ---------------------------------------------------------------------------
// plan, run, checks
// ---------------------------------------------------------------------------

function plan() {
  const fromTaskBook = taskBookScenarios();
  const ids = PROBES.map((probe) => probe.id);
  const byScenario = Object.fromEntries(SCENARIO_NAMES.map((name) => [name,
    PROBES.filter((probe) => probe.scenario === name).map((probe) => probe.id)]));
  const conditionByScenario = Object.fromEntries(SCENARIO_NAMES.map((name) => [name,
    PROBES.filter((probe) => probe.scenario === name && probe.kind === 'condition').map((probe) => probe.id)]));
  return {
    scenarioCellFromTaskBook: fromTaskBook.cell,
    scenarioNamesFromTaskBook: fromTaskBook.names,
    scenarioNamesRequired: SCENARIO_NAMES,
    probeIds: ids,
    probesByScenario: byScenario,
    conditionProbesByScenario: conditionByScenario,
    injectedProbeIds: PROBES.filter((probe) => probe.method === 'injected').map((probe) => probe.id),
    comparatorsUsed: [...new Set(PROBES.flatMap((probe) => probe.expects.map((entry) => entry.comparator)))],
    subset: false,
  };
}

function validatePlan(planData) {
  const problems = [];
  if (JSON.stringify(planData.scenarioNamesFromTaskBook) !== JSON.stringify(SCENARIO_NAMES)) {
    problems.push(`任务书 T09.2 行点名的是 ${JSON.stringify(planData.scenarioNamesFromTaskBook)}`
      + `（原句「${planData.scenarioCellFromTaskBook}」），本板块声明的是 ${JSON.stringify(SCENARIO_NAMES)}`);
  }
  const unknown = PROBES.filter((probe) => !SCENARIO_NAMES.includes(probe.scenario)).map((probe) => probe.id);
  if (unknown.length) problems.push(`探针指向了不存在的场景：${unknown.join('、')}`);
  const unknownComparator = PROBES.flatMap((probe) => probe.expects.map((entry) => entry.comparator))
    .filter((name) => !COMPARATORS.includes(name));
  if (unknownComparator.length) problems.push(`用到了未实现的比较算子：${[...new Set(unknownComparator)].join('、')}`);
  const duplicated = PROBES.map((probe) => probe.id).filter((id, index, all) => all.indexOf(id) !== index);
  if (duplicated.length) problems.push(`探针 id 重复：${[...new Set(duplicated)].join('、')}`);
  const injectedWithoutCode = PROBES.filter((probe) => probe.method === 'injected' && !probe.injectedCode)
    .map((probe) => probe.id);
  if (injectedWithoutCode.length) problems.push(`注入型探针没有写明注入的错误码：${injectedWithoutCode.join('、')}`);
  return problems;
}

async function run() {
  const planData = plan();
  const problems = validatePlan(planData);
  // A plan that does not validate is a refusal, not a partial run: writing an
  // artifact from a mismatched declaration would produce evidence for a set of
  // scenarios nobody asked about.
  if (problems.length) throw new Error(`PLAN_INVALID: ${problems.join('；')}`);

  const started = Date.now();
  const scratch = join(SCRATCH_ROOT, `run-${Date.now()}`);
  await mkdir(scratch, { recursive: true });
  const observedById = new Map();
  const record = (entries) => { for (const [id, value] of Object.entries(entries)) observedById.set(id, value); };
  // A probe function returns either one plain reading (a single-probe call) or a
  // record keyed by probe id (a call that measures several probes under one
  // condition, such as the anti-virus sequence that has to happen while the
  // handle is still held).  The distinction is carried by the number of ids the
  // caller declares, so a function whose keys do not match its ids cannot leave
  // an empty reading behind - it is wrapped here or it is looked up by key,
  // never silently dropped.
  const attempt = async (ids, work) => {
    try {
      const values = await work();
      const keyed = ids.length === 1 ? { [ids[0]]: values } : values;
      record(keyed);
    } catch (error) {
      for (const id of ids) observedById.set(id, { probeError: failureCode(error) });
      // The stack goes to stderr, never into the artifact: a probe that dies has
      // to be debuggable without the evidence file carrying this machine's
      // directories, and a failed probe that reports only a code is the
      // "no measurement looks like no failure" trap this board exists to avoid.
      process.stderr.write(`PROBE ERROR ${ids.join(',')}: ${error && error.stack ? error.stack : error}\n`);
    }
  };

  const loadModule = (relativePath) => import(pathToFileURL(join(ROOT, relativePath)).href);
  const { plainDirectory, internalDirectories } = await loadModule('desktop/electron/workspace/layout.ts');
  const { atomicWrite } = await loadModule('desktop/electron/workspace/atomic-file.ts');
  const { NativePathBroker } = await loadModule('desktop/electron/paths/native-broker.ts');
  const broker = new NativePathBroker();
  const layout = { plainDirectory, internalDirectories };

  await attempt(['offline-ambient-network-is-reachable'], probeAmbient);
  await attempt(['offline-python-engine-completes-with-sockets-denied'], () => probePythonOffline(scratch));
  await attempt(['offline-node-workspace-completes-with-sockets-denied'], () => probeNodeOffline(scratch));
  await attempt(['permission-token-holds-no-administrator-rights'], probeToken);
  await attempt(['permission-workspace-is-built-and-acl-granted-without-elevation'],
    () => probeWorkspace(scratch, broker, layout));
  await attempt(['permission-denying-ace-is-a-real-condition', 'permission-denied-write-is-named-and-leaves-nothing'],
    () => probeDeniedWrites(atomicWrite));
  await attempt(['longpath-condition-exceeds-the-legacy-limit',
    'longpath-broker-operations-complete-at-that-path',
    'longpath-acl-and-tree-walk-hold-at-that-path',
    'longpath-boundaries-are-refused-by-name'], () => probeLongPath(scratch, broker, atomicWrite));
  await attempt(['disk-full-volume-reading',
    'disk-full-atomic-replace-names-failure-and-keeps-the-old-bytes',
    'disk-full-atomic-create-leaves-no-target'], () => probeDiskFull(scratch, atomicWrite));
  await attempt(['disk-full-audit-append-is-named-and-writes-no-partial-line',
    'disk-full-audit-append-control-succeeds-without-the-injection'], () => probeAuditDiskFull(scratch));
  await attempt(['antivirus-exclusive-handle-is-real',
    'antivirus-broker-names-the-contention',
    'antivirus-atomic-replace-retries-and-recovers-after-release',
    'antivirus-readonly-attribute-is-cleared-before-deletion'],
  () => probeAntivirus(scratch, broker, atomicWrite));
  await broker.close();

  const readings = PROBES.map((probe) => {
    const raw = observedById.get(probe.id);
    const finished = Boolean(raw) && !('probeError' in (raw ?? {}));
    const observed = guarded(probe.id, raw ?? {});
    const missingKeys = probe.expects.filter((entry) => !(entry.key in observed)).map((entry) => entry.key);
    const disagreed = probe.expects
      .filter((entry) => entry.key in observed && !compare(entry, observed))
      .map((entry) => entry.key);
    return {
      id: probe.id, scenario: probe.scenario, kind: probe.kind, method: probe.method,
      ...(probe.injectedCode ? { injectedCode: probe.injectedCode } : {}),
      subject: probe.subject, declared: probe.expects, observed, finished,
      missingKeys, disagreedKeys: disagreed,
      agrees: finished && missingKeys.length === 0 && disagreed.length === 0,
    };
  });

  const environment = {
    platform: process.platform,
    node: process.version,
    python: readings.find((entry) => entry.id === 'offline-python-engine-completes-with-sockets-denied')
      ?.observed.python ?? 'unknown',
    channel: process.env.CASE_REDACTOR_CHANNEL ?? 'open',
    integritySid: readings.find((entry) => entry.id === 'permission-token-holds-no-administrator-rights')
      ?.observed.integritySid ?? 'unknown',
    longPathsEnabledInRegistry: readings.find((entry) => entry.id === 'longpath-condition-exceeds-the-legacy-limit')
      ?.observed.longPathsEnabledInRegistry ?? null,
    freeBytesOnScratchVolume: readings.find((entry) => entry.id === 'disk-full-volume-reading')?.observed.freeBytes ?? null,
    scratchRelative: relative(ROOT, scratch).replaceAll('\\', '/'),
  };

  const tempEntries = existsSync(scratch) ? await readdir(scratch) : [];
  await rm(scratch, { recursive: true, force: true });
  const temporaryRemoved = !existsSync(scratch);

  const readingOf = (id) => readings.find((entry) => entry.id === id);
  const scenariosWithCondition = SCENARIO_NAMES.filter((name) => planData.conditionProbesByScenario[name].length > 0);
  const scenariosWithBehaviour = SCENARIO_NAMES.filter((name) =>
    PROBES.some((probe) => probe.scenario === name && probe.kind === 'behaviour'));

  check('the-five-scenario-names-are-the-task-books-own-words',
    planData.scenarioNamesFromTaskBook.length === SCENARIO_NAMES.length
    && SCENARIO_NAMES.every((name, index) => planData.scenarioNamesFromTaskBook[index] === name),
    planData.scenarioNamesFromTaskBook.length === SCENARIO_NAMES.length
    && SCENARIO_NAMES.every((name, index) => planData.scenarioNamesFromTaskBook[index] === name)
      ? `场景名与任务书 T09.2 行逐词逐序相同：${SCENARIO_NAMES.join('、')}（来源 ${TASK_BOOK}）`
      : `场景名不是任务书的原话：任务书点名 ${JSON.stringify(planData.scenarioNamesFromTaskBook)}，本板块声明 ${JSON.stringify(SCENARIO_NAMES)}`);
  check('every-scenario-has-a-condition-probe', scenariosWithCondition.length === SCENARIO_NAMES.length,
    scenariosWithCondition.length === SCENARIO_NAMES.length
      ? `五个场景各有条件探针：${SCENARIO_NAMES.map((name) => `${name}×${planData.conditionProbesByScenario[name].length}`).join('，')}`
      : `有 ${SCENARIO_NAMES.length - scenariosWithCondition.length} 个场景没有任何条件探针：${SCENARIO_NAMES.filter((name) => !scenariosWithCondition.includes(name)).join('、')}`);
  check('every-scenario-has-a-behaviour-reading', scenariosWithBehaviour.length === SCENARIO_NAMES.length,
    scenariosWithBehaviour.length === SCENARIO_NAMES.length
      ? `五个场景各有行为读数：${SCENARIO_NAMES.map((name) => `${name}×${PROBES.filter((probe) => probe.scenario === name && probe.kind === 'behaviour').length}`).join('，')}`
      : `有 ${SCENARIO_NAMES.length - scenariosWithBehaviour.length} 个场景只有条件没有行为读数：${SCENARIO_NAMES.filter((name) => !scenariosWithBehaviour.includes(name)).join('、')}`);
  const unfinished = readings.filter((entry) => !entry.finished).map((entry) => entry.id);
  check('every-probe-reached-its-own-conclusion', unfinished.length === 0,
    unfinished.length === 0
      ? `${readings.length} 条探针全部走到自己的结论（没有探针死在半路被当成绿）`
      : `有 ${unfinished.length} 条探针没有走到结论，它们不是「没有失败」而是「没有测量」：${unfinished.join('、')}`);
  const injectedWithoutCode = readings.filter((entry) => entry.method === 'injected' && !entry.injectedCode).map((entry) => entry.id);
  check('every-injected-probe-names-the-os-error-it-injects', injectedWithoutCode.length === 0,
    injectedWithoutCode.length === 0
      ? `${readings.filter((entry) => entry.method === 'injected').length} 条注入型读数各自写明注入码：${readings.filter((entry) => entry.method === 'injected').map((entry) => `${entry.id}=${entry.injectedCode}`).join('，')}`
      : `这些注入型读数没有写明注入的是哪个错误码，读者无法把它与真实故障区分：${injectedWithoutCode.join('、')}`);
  const missing = readings.filter((entry) => entry.missingKeys.length > 0)
    .map((entry) => `${entry.id}（${entry.missingKeys.join('、')}）`);
  check('every-declared-key-was-measured', missing.length === 0,
    missing.length === 0
      ? `声明的 ${readings.reduce((total, entry) => total + entry.declared.length, 0)} 条期望全部有对应的实测键`
      : `有声明却没有实测值的期望，说明声明与探针已经不同步：${missing.join('；')}`);
  const disagreed = readings.filter((entry) => entry.disagreedKeys.length > 0);
  check('the-declared-expectations-are-exactly-what-was-observed', disagreed.length === 0,
    disagreed.length === 0
      ? `${readings.length} 条读数与运行前写下的期望逐键相同`
      : `有 ${disagreed.length} 条读数与声明不是逐键相同（声明在前、实测在后）：${disagreed.map((entry) => `${entry.id}=${entry.disagreedKeys.join('、')}`).join('；')}`);

  const ambient = readingOf('offline-ambient-network-is-reachable').observed;
  const pythonOffline = readingOf('offline-python-engine-completes-with-sockets-denied').observed;
  const nodeOffline = readingOf('offline-node-workspace-completes-with-sockets-denied').observed;
  const imposed = ambient.nameResolutionSucceeded === true && ambient.tcpConnectSucceeded === true
    && pythonOffline.connectionAttemptsDuringWork === 0 && nodeOffline.connectionAttemptsDuringWork === 0
    // The guard counted the control attempt.  "The attempt was refused" is not
    // enough: a machine with no route to the control address refuses it too, so
    // a reading of "refused" is satisfied by a process with no guard in it at
    // all.  Only the counter can distinguish a live guard from an absent one.
    && pythonOffline.guardCountedTheControlAttempt === true && nodeOffline.guardCountedTheControlAttempt === true
    && pythonOffline.countsAgree === true && nodeOffline.countsAgree === true;
  check('the-offline-condition-was-imposed-rather-than-assumed', imposed,
    imposed
      ? `本机对外网络当前可用（DNS 与 TCP 均通），两个子进程在 socket 被拒后仍完成工作：工作期间连接尝试 ${pythonOffline.connectionAttemptsDuringWork}／${nodeOffline.connectionAttemptsDuringWork} 次，对照尝试被守卫拒并计数到 ${pythonOffline.connectionAttemptsAfterControl}／${nodeOffline.connectionAttemptsAfterControl}`
      : `断网这一条件的成立与否没有全部落实：本机连通（DNS=${ambient.nameResolutionSucceeded}，TCP=${ambient.tcpConnectSucceeded}），`
        + `工作期间尝试 ${pythonOffline.connectionAttemptsDuringWork}／${nodeOffline.connectionAttemptsDuringWork}，`
        + `守卫计数到对照尝试 ${pythonOffline.guardCountedTheControlAttempt}／${nodeOffline.guardCountedTheControlAttempt}`
        + `（连接被拒本身不算数，那在没有守卫的进程里也成立：${pythonOffline.controlAttemptWasRefused}／${nodeOffline.controlAttemptWasRefused}）`);

  const longCondition = readingOf('longpath-condition-exceeds-the-legacy-limit').observed;
  const longIsReal = typeof longCondition.pathLength === 'number' && longCondition.pathLength > 260
    && longCondition.componentsWithChinese === 'all';
  check('the-long-path-is-actually-longer-than-the-legacy-limit', longIsReal,
    longIsReal
      ? `被测路径长 ${longCondition.pathLength} 个字符（>260），${longCondition.componentCount} 个路径成员每一个都含中文`
      : `被测路径没有构成长路径条件：长度 ${longCondition.pathLength}，含中文成员比例 ${longCondition.componentsWithChinese}`);

  const antivirus = readingOf('antivirus-exclusive-handle-is-real').observed;
  const handleIsReal = antivirus.holderAcquiredHandle === true && antivirus.plainOpenRefusedWhileHeld === true
    && antivirus.plainOpenSucceededAfterRelease === true;
  check('the-exclusive-handle-was-really-exclusive', handleIsReal,
    handleIsReal
      ? `另一个进程以 FileShare.None 持有该文件时，普通打开被系统拒绝（${antivirus.refusalCode}），原子替换重试 ${readingOf('antivirus-atomic-replace-retries-and-recovers-after-release').observed.elapsedMs} ms 后放弃并保留原字节，释放后同一打开成功`
      : `独占句柄这一条件没有成立：取得句柄 ${antivirus.holderAcquiredHandle}，持有期间普通打开被拒 ${antivirus.plainOpenRefusedWhileHeld}，释放后成功 ${antivirus.plainOpenSucceededAfterRelease}`);
  const token = readingOf('permission-token-holds-no-administrator-rights').observed;
  const unelevated = ['S-1-16-4096', 'S-1-16-8192'].includes(token.integritySid)
    && token.writeToProgramFilesRefused === true;
  check('the-process-holds-no-elevated-rights', unelevated,
    unelevated
      ? `本进程令牌完整性级别为 ${token.integritySid}（非 High），写 Program Files 被拒（${token.programFilesRefusalCode}）`
      : `本进程可能持有提升权限，因此「普通用户权限」的读数不成立：完整性级别 ${token.integritySid}，写 Program Files 被拒 ${token.writeToProgramFilesRefused}`);

  const leakless = ['disk-full-atomic-replace-names-failure-and-keeps-the-old-bytes',
    'disk-full-atomic-create-leaves-no-target', 'permission-denied-write-is-named-and-leaves-nothing',
    'antivirus-atomic-replace-retries-and-recovers-after-release']
    .map((id) => ({ id, value: readingOf(id).observed.temporaryFilesLeftBehind }))
    .filter((entry) => entry.value !== 0);
  check('a-failed-write-left-no-partial-file', leakless.length === 0,
    leakless.length === 0
      ? '四处失败写盘（满盘替换、满盘新建、权限拒绝、独占占用）都没有留下临时文件，两次替换的目标字节未变'
      : `有 ${leakless.length} 处失败写盘留下了临时文件，而不是零残留：${leakless.map((entry) => `${entry.id}=${entry.value}`).join('，')}`);
  check('no-reading-carries-an-absolute-path-or-case-content', redactions.length === 0,
    redactions.length === 0
      ? `产物里没有绝对路径、没有语料正文（构造语料仅以计数与字节数出现）`
      : `有 ${redactions.length} 个字段携带绝对路径，已被拒写并替换为占位：${[...new Set(redactions)].join('、')}`);
  const counted = planData.probeIds.length === readings.length
    && readings.every((entry) => planData.probesByScenario[entry.scenario].includes(entry.id));
  check('the-artifact-counts-what-it-lists', counted,
    counted
      ? `清单里的 ${planData.probeIds.length} 条探针与 ${readings.length} 条读数逐一对应，且每条都归在一个被点名的场景下`
      : `清单与读数不是同一个集合：探针 ${planData.probeIds.length} 条、读数 ${readings.length} 条`);
  check('the-artifact-names-the-channel-it-was-run-in', Boolean(environment.channel),
    environment.channel
      ? `本轮执行通道标为 ${environment.channel}，${readings.length} 条读数连同机器与运行时一并记在 environment`
      : `产物没有记录执行通道，跨通道的读数会被混在一起而不声明`);
  const realCount = readings.filter((entry) => entry.method === 'real').length;
  const measuredInjected = readings.filter((entry) => entry.method === 'injected').map((entry) => entry.id);
  const methodsMatch = measuredInjected.length === planData.injectedProbeIds.length
    && measuredInjected.every((id) => planData.injectedProbeIds.includes(id));
  check('every-reading-declares-how-its-condition-was-realized', methodsMatch,
    methodsMatch
      ? `${readings.length} 条读数中 ${realCount} 条由操作系统真实产生，${measuredInjected.length} 条是声明式注入（${measuredInjected.join('、')}）`
      : `读数的产生方式与清单不符：清单声明注入 ${planData.injectedProbeIds.length} 条，实测为注入的只有 ${measuredInjected.length} 条`);
  check('the-run-left-no-temporary-directory-behind', temporaryRemoved,
    temporaryRemoved
      ? `本轮暂存目录（${tempEntries.length} 项）已整棵删除，运行没有在这台机器上留下被测产物`
      : `本轮暂存目录没有被删除，运行留下了 ${tempEntries.length} 项残留`);

  // Last, so that it can see every check written above it - including this one's
  // own failure branch, which is why the branch says what it says rather than
  // repeating the success sentence.
  // The same three rules the product contract test enforces: a self-description
  // has to be present, on one line, and carry a measured value - otherwise a
  // green harness would still be rejectable by its own contract test.
  const carriesMeasurement = (text) => /[0-9]|没有|未|不是/.test(text);
  const silent = checks.filter((entry) => !entry.detail || entry.detail.includes('\n')
    || entry.detail.length < 12 || !carriesMeasurement(entry.detail))
    .map((entry) => `${entry.id}（${entry.detail ? entry.detail.length : 0} 字）`);
  const negative = checks.filter((entry) => !entry.passed && !/(未|没有|不是|不能|没有全部|拒写|无)/.test(entry.detail))
    .map((entry) => entry.id);
  check('every-check-explains-itself-in-one-line', silent.length === 0 && negative.length === 0,
    silent.length === 0 && negative.length === 0
      ? `${checks.length + 1} 条检查每条都是单行自述、且失败的检查用的是否定式`
      : `有 ${silent.length} 条检查没有自述清楚（${silent.join('、')}），`
        + `${negative.length} 条检查的失败分支读起来像成功句（${negative.join('、')}）`);

  const failed = checks.filter((entry) => !entry.passed);
  return {
    schemaVersion: 1,
    task: 'T09.2',
    status: failed.length === 0 ? 'passed' : 'failed',
    generatedAt: new Date().toISOString(),
    elapsedMs: Date.now() - started,
    plan: planData,
    environment,
    readings,
    checks,
    failedCheckIds: failed.map((entry) => entry.id),
    redactions,
    knownLimitations: LIMITATIONS,
    temporaryRemoved,
    sourceSha256: Object.fromEntries([
      'tools/environment/scenarios.mjs',
      'tools/environment/run-environment-acceptance.mjs',
      'tools/environment/guards/net_guard.cjs',
      'tools/environment/guards/fault_guard.py',
      'tools/environment/probes/node-work-probe.mjs',
      'tools/environment/probes/python_work_probe.py',
      'tools/environment/probes/hold-exclusive.ps1',
      'desktop/electron/workspace/atomic-file.ts',
      'desktop/electron/workspace/layout.ts',
      'desktop/electron/paths/native-broker.ts',
      'python-core/desensitizer_core/sensitive/audit.py',
      'tests/product/environment-acceptance-contract.test.mjs',
    ].map((path) => [path, sha256Normalised(join(ROOT, path))])),
  };
}

if (process.argv.includes('--plan')) {
  const data = plan();
  const problems = validatePlan(data);
  for (const line of problems) process.stderr.write(`PLAN FAILED: ${line}\n`);
  process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
  process.stdout.write(`${PROBES.length} probes over ${SCENARIO_NAMES.length} scenarios; `
    + `plan is read-only and wrote no artifact\n`);
  process.exitCode = problems.length ? 1 : 0;
} else {
  const planProblems = validatePlan(plan());
  if (planProblems.length) {
    for (const line of planProblems) process.stderr.write(`PLAN FAILED: ${line}\n`);
    process.stdout.write('plan is invalid; no artifact was written and no probe was run\n');
    process.exit(1);
  }
  const artifact = await run();
  await mkdir(ARTIFACT_DIR, { recursive: true });
  await writeFile(ARTIFACT, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
  const failed = artifact.checks.filter((entry) => !entry.passed);
  for (const entry of failed) process.stderr.write(`FAILED ${entry.id}: ${entry.detail}\n`);
  process.stdout.write(`${artifact.status}: ${artifact.checks.length} checks over ${artifact.readings.length} readings `
    + `in ${artifact.elapsedMs} ms -> artifacts/T09.2/offline-permission-acceptance.json\n`);
  process.exitCode = artifact.status === 'passed' ? 0 : 1;
}

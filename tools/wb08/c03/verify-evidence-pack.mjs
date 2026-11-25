import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { bindingFile, manifestSha256, networkPrograms, productCommit, zipSha256 } from './candidate.mjs';
import { assessSample, assessScrollPair, releaseTabs, screenScales, stages, windowSizes } from './ui-evidence.mjs';

export const chineseInstallStatus = 'KNOWN_LIMITATION_ORIGINAL_REQUIREMENT_UNMET';
const digest = data => createHash('sha256').update(data).digest('hex');
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const requireThat = (condition, code) => { if (!condition) throw new Error(code); };
const time = value => {
  requireThat(typeof value === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/u.test(value)
    && Number.isFinite(Date.parse(value)), 'INVALID_TIME');
  return Date.parse(value);
};
const roles = ['candidate', 'environment', 'launch', 'networkInspect', 'networkApply', 'networkRestore',
  'networkReadback', 'networkOwnership', 'actualNetwork', 'auxiliary', 'ui', 'png', 'display', 'raw'];
const fixedRoles = ['candidate', 'environment', 'launch', 'networkInspect', 'networkApply', 'networkRestore', 'networkOwnership', 'auxiliary'];
const closedErrors = new Set(['INVALID_TIME', 'UNSAFE_PATH', 'REPARSE_REJECTED', 'FILE_HASH_MISMATCH',
  'INVALID_MANIFEST', 'MISSING_ROLE', 'REFERENCE_INVALID', 'CANDIDATE_DRIFT', 'ENVIRONMENT_REJECTED',
  'PATH_OVERLAP', 'PRODUCT_TOKEN_REJECTED', 'NETWORK_CONFIGURATION_REJECTED', 'RESTORE_REQUIRED',
  'NETWORK_EVIDENCE_REJECTED', 'UI_MATRIX_REJECTED', 'UI_SAMPLE_REJECTED', 'PNG_REJECTED',
  'AUXILIARY_REJECTED', 'RUN_DRIFT', 'CHINESE_INSTALL_CLAIM_REJECTED']);

// Deliberately reject aliases, ADS, UNC, device paths and Win32 trailing-dot/space aliases.
function localPath(value) {
  requireThat(typeof value === 'string' && /^[A-Za-z]:\\/u.test(value) && !value.includes('/')
    && [...value].every(char => char.codePointAt(0) >= 32) && !/[:*?"<>|%]/u.test(value.slice(2)), 'UNSAFE_PATH');
  requireThat(value.slice(3).split('\\').every(part => part && part !== '.' && part !== '..'
    && !/[. ]$/u.test(part) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part)), 'UNSAFE_PATH');
  return win32.normalize(value).toLowerCase();
}
const samePath = (a, b) => localPath(a) === localPath(b);
const within = (child, parent) => localPath(child).startsWith(localPath(parent) + '\\');
const overlaps = (a, b) => samePath(a, b) || within(a, b) || within(b, a);
const executable = (root, path) => win32.join(root, path);

async function noLinks(path) {
  const absolute = resolve(path);
  let current = absolute;
  for (;;) {
    const info = await lstat(current);
    requireThat(!info.isSymbolicLink(), 'REPARSE_REJECTED');
    // Node exposes Windows symlinks/junctions as links; realpath equality additionally
    // rejects mount/alias redirection. Check every ancestor, including the pack root.
    requireThat((await realpath(current)).toLowerCase() === current.toLowerCase(), 'REPARSE_REJECTED');
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return absolute;
}

// Unlike lstat, GetAttributes also exposes non-symlink reparse tags (cloud,
// mount points, etc.). This command only reads attributes, never firewall state.
function rejectWindowsReparse(paths) {
  if (process.platform !== 'win32') return;
  const ancestors = new Set();
  for (const path of paths) {
    let current = resolve(path);
    for (;;) {
      ancestors.add(current);
      const parent = dirname(current); if (parent === current) break; current = parent;
    }
  }
  try {
    execFileSync(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', '$ErrorActionPreference="Stop"; foreach($p in (ConvertFrom-Json $env:C03_EVIDENCE_PATHS)){ if(([IO.File]::GetAttributes($p) -band [IO.FileAttributes]::ReparsePoint) -ne 0){exit 3} }'],
      { env: { ...process.env, C03_EVIDENCE_PATHS: JSON.stringify([...ancestors]) }, stdio: 'ignore' });
  } catch { throw new Error('REPARSE_REJECTED'); }
}

async function loadPack(manifestFile) {
  const absolute = await noLinks(manifestFile);
  const source = await readFile(absolute);
  const manifest = JSON.parse(source.toString('utf8').replace(/^\uFEFF/u, ''));
  requireThat(manifest.schemaVersion === 1 && manifest.plan === 'A'
    && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(manifest.runId)
    && manifest.runId !== '00000000-0000-0000-0000-000000000000'
    && typeof manifest.machine === 'string' && manifest.machine.length > 0, 'INVALID_MANIFEST');
  requireThat(manifest.chineseInstallation === chineseInstallStatus, 'CHINESE_INSTALL_CLAIM_REJECTED');
  const start = time(manifest.startedAtUtc), end = time(manifest.endedAtUtc);
  requireThat(start < end, 'INVALID_TIME');
  localPath(manifest.installRoot); localPath(manifest.runRoot);
  requireThat(/^[\x20-\x7e]+$/u.test(manifest.installRoot) && /[\u3400-\u9fff]/u.test(manifest.runRoot), 'INVALID_MANIFEST');
  requireThat(!overlaps(manifest.installRoot, manifest.runRoot), 'PATH_OVERLAP');
  requireThat(Array.isArray(manifest.files) && manifest.files.length > 0 && manifest.files.length <= 4096, 'INVALID_MANIFEST');
  const files = new Map(), paths = new Set();
  for (const entry of manifest.files) {
    requireThat(typeof entry.id === 'string' && /^[a-z][a-z0-9-]{0,63}$/u.test(entry.id) && !files.has(entry.id) && roles.includes(entry.role)
      && hash(entry.sha256) && Number.isSafeInteger(entry.bytes) && entry.bytes > 0, 'INVALID_MANIFEST');
    requireThat(typeof entry.path === 'string' && !isAbsolute(entry.path) && !entry.path.includes('\\')
      && entry.path.split('/').every(part => /^[\w.-]+$/u.test(part) && !['.', '..'].includes(part)
        && !/[. ]$/u.test(part) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part)), 'UNSAFE_PATH');
    const path = resolve(dirname(absolute), entry.path), rel = relative(dirname(absolute), path);
    requireThat(rel && !rel.startsWith('..' + sep) && !isAbsolute(rel) && !paths.has(path.toLowerCase()), 'UNSAFE_PATH');
    paths.add(path.toLowerCase());
    await noLinks(path);
    const info = await lstat(path);
    requireThat(info.isFile() && info.nlink === 1 && info.size === entry.bytes && info.size <= 64 * 1024 * 1024, 'FILE_HASH_MISMATCH');
    const bytes = await readFile(path);
    requireThat(digest(bytes) === entry.sha256, 'FILE_HASH_MISMATCH');
    const value = entry.role === 'png' ? bytes : JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/u, ''));
    files.set(entry.id, { ...entry, value });
  }
  rejectWindowsReparse([absolute, ...paths]);
  for (const role of fixedRoles) requireThat([...files.values()].filter(f => f.role === role).length === 1, 'MISSING_ROLE');
  requireThat([...files.values()].filter(f => f.role === 'actualNetwork').length <= 1, 'INVALID_MANIFEST');
  const ref = (id, role) => {
    requireThat(files.has(id) && files.get(id).role === role, 'REFERENCE_INVALID');
    return files.get(id).value;
  };
  const one = role => [...files.values()].find(file => file.role === role)?.value;
  const inRun = value => { const at = time(value); requireThat(at >= start && at <= end, 'RUN_DRIFT'); return at; };
  const context = value => {
    requireThat(value.schemaVersion === 1 && value.runId === manifest.runId && value.machine === manifest.machine, 'RUN_DRIFT');
  };
  return { manifest, manifestHash: digest(source), files, ref, one, inRun, context };
}

async function candidateIdentity(pack) {
  const binding = JSON.parse(await readFile(bindingFile, 'utf8'));
  const expectedPrograms = networkPrograms.map(path => binding.pins.find(pin => pin.path === path) ?? {
    path, ...(path === '.runtime/python/python.exe'
      ? { bytes: 104952, sha256: '4d6f5f81a4bca11191c4c7c6b43632694d0a4ce74e068619d8fdc161d469859a' }
      : { bytes: 103192, sha256: '3cce33d75d6fdae4e004d0bdf149320b3147482a9caf370079dcb9c191a1b260' }),
  });
  const check = identity => {
    const project = rows => rows?.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })).sort((a, b) => a.path.localeCompare(b.path));
    requireThat(identity?.productCommit === productCommit && identity.zipSha256 === zipSha256
      && identity.manifestSha256 === manifestSha256 && identity.zipBytes === binding.bytes
      && samePath(identity.install, pack.manifest.installRoot)
      && equal(project(identity.pins), project(binding.pins))
      && equal(project(identity.networkPrograms), project(expectedPrograms)), 'CANDIDATE_DRIFT');
  };
  check(pack.one('candidate'));
  return { check, programs: expectedPrograms };
}

function environment(pack) {
  const { one, manifest: m, inRun, context } = pack, env = one('environment'), launch = one('launch');
  requireThat(env.schemaVersion === 1 && env.machine === m.machine, 'RUN_DRIFT');
  const inventoried = inRun(env.observedAtUtc);
  requireThat(env.execution?.ordinarySession === true && env.execution.integrityRid === 8192
    && env.execution.elevated === false, 'PRODUCT_TOKEN_REJECTED');
  const dev = env.development;
  requireThat(dev?.status === 'NONE_OBSERVED_IN_SCOPE' && dev.registryComplete === true
    && dev.scope === 'COMMAND_LOOKUP_AND_UNINSTALL_REGISTRY' && Array.isArray(dev.installed) && !dev.installed.length
    && Array.isArray(dev.commands) && dev.commands.every(command => ['APP_EXECUTION_ALIAS', 'DOTNET_HOST_SDK_UNVERIFIED'].includes(command.kind))
    && equal(dev.checkedCommands, ['node.exe', 'npm.cmd', 'pnpm.cmd', 'python.exe', 'python3.exe', 'py.exe', 'pip.exe',
      'electron.exe', 'electron.cmd', 'git.exe', 'csc.exe', 'cl.exe', 'msbuild.exe', 'dotnet.exe', 'gcc.exe', 'clang.exe',
      'cmake.exe', 'make.exe', 'javac.exe', 'vswhere.exe']), 'ENVIRONMENT_REJECTED');
  const p = env.paths;
  requireThat(samePath(p.installRoot, m.installRoot) && samePath(p.runRoot, m.runRoot)
    && samePath(p.caseRoot, win32.join(m.runRoot, 'case')) && p.fresh === true
    && p.isolation === 'PATHS_CHECKED_LAUNCH_UNOBSERVED', 'ENVIRONMENT_REJECTED');
  const old = p.external;
  requireThat(old && ['local', 'roaming', 'temp', 'knownLocal', 'knownRoaming', 'effectiveTemp'].every(key => old[key]), 'ENVIRONMENT_REJECTED');
  for (const path of Object.values(old)) requireThat(!overlaps(path, m.runRoot) && !overlaps(path, m.installRoot), 'PATH_OVERLAP');
  for (const key of ['local', 'roaming', 'temp', 'profile']) requireThat(samePath(p[key], win32.join(m.runRoot, key)), 'PATH_OVERLAP');
  context(launch);
  requireThat(launch.cleanEnvironmentSource === 'CLEAN_IMAGE_REGISTERED' && Array.isArray(launch.products)
    && launch.products.length > 0, 'ENVIRONMENT_REJECTED');
  const roots = new Set();
  for (const product of launch.products) {
    requireThat(product.ordinarySession === true && product.integrityRid === 8192 && product.elevated === false
      && product.account === env.execution.account && Number.isSafeInteger(product.pid) && product.pid > 0
      && samePath(product.processPath, executable(m.installRoot, networkPrograms[0])), 'PRODUCT_TOKEN_REJECTED');
    requireThat(within(product.runRoot, m.runRoot) && !roots.has(localPath(product.runRoot)), 'RUN_DRIFT');
    roots.add(localPath(product.runRoot));
    requireThat(inRun(product.startedAtUtc) >= inventoried && inRun(product.endedAtUtc) > time(product.startedAtUtc), 'RUN_DRIFT');
    for (const key of ['local', 'roaming', 'temp', 'profile']) requireThat(samePath(product.paths[key], win32.join(product.runRoot, key)), 'PATH_OVERLAP');
  }
  return launch.products;
}

function network(pack, programs, products) {
  const { one, manifest: m, inRun } = pack;
  const group = 'WB08-C03-C09-' + m.runId.replaceAll('-', '');
  const ownership = one('networkOwnership');
  requireThat(ownership.schemaVersion === 1 && ownership.machine === m.machine
    && /^[a-f0-9]{32}$/u.test(ownership.nonce) && hash(ownership.planSha256), 'NETWORK_CONFIGURATION_REJECTED');
  const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
  const check = (report, operation, status) => {
    requireThat(report?.operation === operation && report.exitCode === 0 && !report.error && report.machine === m.machine
      && report.configuration?.status === status && report.plan?.runId === m.runId
      && report.plan.group === group && samePath(report.plan.installRoot, m.installRoot)
      && report.plan.manifestSha256 === manifestSha256, status === 'RESTORED_BOTH_STORES' ? 'RESTORE_REQUIRED' : 'NETWORK_CONFIGURATION_REJECTED');
    inRun(report.observedAtUtc);
    requireThat(report.plan.specs?.length === 7 && digest(JSON.stringify(canonical(report.plan))) === ownership.planSha256,
      'NETWORK_CONFIGURATION_REJECTED');
    for (const [i, pin] of programs.entries()) {
      const row = report.plan.specs[i];
      requireThat(row.relativePath === pin.path && row.bytes === pin.bytes && row.sha256 === pin.sha256
        && samePath(row.program, executable(m.installRoot, pin.path)) && row.group === group
        && row.name === `${group}-${String(i + 1).padStart(2, '0')}`, 'CANDIDATE_DRIFT');
    }
    const profiles = report.configuration.profiles;
    requireThat(profiles?.length === 3 && ['Domain', 'Private', 'Public'].every(name => profiles.some(p =>
      p.Name === name && p.Enabled === 'True' && ['True', 'NotConfigured'].includes(p.AllowLocalFirewallRules))), 'NETWORK_CONFIGURATION_REJECTED');
    for (const store of ['PersistentStore', 'ActiveStore']) {
      const rows = report.configuration.stores?.[store];
      requireThat(Array.isArray(rows) && rows.length === (status === 'MATCHED_BOTH_STORES' ? 7 : 0), 'NETWORK_CONFIGURATION_REJECTED');
      for (const [i, spec] of report.plan.specs.entries()) {
        if (!rows.length) break;
        const rule = rows.find(row => row.Name === spec.name), f = rule?.Filters;
        requireThat(rows.filter(row => row.Name === spec.name).length === 1 && rule.DisplayName === spec.name
          && rule.Group === group && rule.Direction === 'Outbound' && rule.Action === 'Block' && rule.Enabled === 'True'
          && rule.Profile === 'Any' && rule.EdgeTraversalPolicy === 'Block' && rule.LooseSourceMapping === 'False'
          && rule.LocalOnlyMapping === 'False' && rule.PolicyStoreSource === 'PersistentStore' && rule.PolicyStoreSourceType === 'Local'
          && (store !== 'ActiveStore' || rule.enforcement === 'Full')
          && rule.Description === 'WB08 C03 Candidate 09 ' + ownership.nonce
          && samePath(f?.application?.Program, report.plan.specs[i].program)
          && equal(f.address?.LocalAddress, ['Any']) && equal(f.address?.RemoteAddress, ['Any'])
          && f.port?.Protocol === 'Any' && equal(f.port.LocalPort, ['Any']) && equal(f.port.RemotePort, ['Any'])
          && f.service?.Service === 'Any' && equal(f.interface?.InterfaceAlias, ['Any']) && f.interfaceType?.InterfaceType === 'Any'
          && f.security?.Authentication === 'NotRequired' && f.security.Encryption === 'NotRequired'
          && f.security.OverrideBlockRules === 'False'
          && ['LocalUser', 'RemoteUser', 'RemoteMachine'].every(key => f.security[key] === 'Any')
          && ['Platform', 'Owner', 'PolicyAppId', 'PackageFamilyName', 'RemoteDynamicKeywordAddresses'].every(key => rule[key] === '')
          && ['Package', 'PackageFamilyName', 'PolicyAppId'].every(key => f.application[key] === '')
          && f.address.RemoteDynamicKeywordAddresses === '' && equal(f.port.IcmpType, ['Any']) && f.port.DynamicTarget === 'Any'
          && Object.values(f).every(filter => filter.IsNegated !== true), 'NETWORK_CONFIGURATION_REJECTED');
      }
    }
  };
  const inspect = one('networkInspect'), apply = one('networkApply'), restore = one('networkRestore');
  check(inspect, 'Inspect', 'RULES_ABSENT'); check(apply, 'Apply', 'MATCHED_BOTH_STORES'); check(restore, 'Restore', 'RESTORED_BOTH_STORES');
  requireThat(inRun(ownership.createdAtUtc) >= time(apply.observedAtUtc)
    && products.every(product => time(ownership.createdAtUtc) < time(product.startedAtUtc)), 'NETWORK_CONFIGURATION_REJECTED');
  requireThat(time(inspect.observedAtUtc) < time(apply.observedAtUtc) && time(apply.observedAtUtc) < time(restore.observedAtUtc)
    && products.every(product => time(product.startedAtUtc) > time(apply.observedAtUtc)
      && time(product.endedAtUtc) < time(restore.observedAtUtc)), 'RUN_DRIFT');
  for (const file of pack.files.values()) if (file.role === 'networkReadback') check(file.value, 'Inspect', 'MATCHED_BOTH_STORES');
  const actual = one('actualNetwork');
  if (!actual) return { status: 'NETWORK_UNVERIFIED', directDenied: 0, nativeBoundaries: 0 };
  pack.context(actual);
  requireThat(actual.programs?.length === 7, 'NETWORK_EVIDENCE_REJECTED');
  let directDenied = 0, nativeBoundaries = 0;
  for (const pin of programs) {
    const matches = actual.programs.filter(row => samePath(row.processPath, executable(m.installRoot, pin.path)));
    requireThat(matches.length === 1, 'NETWORK_EVIDENCE_REJECTED');
    const row = matches[0];
    if (row.status === 'NETWORK_UNVERIFIED') {
      if (pin.path.startsWith('out/native/')) {
        requireThat(row.boundary === 'NATIVE_NO_DIRECT_SEND_TESTED', 'NETWORK_EVIDENCE_REJECTED'); nativeBoundaries++;
      }
      continue;
    }
    requireThat(row.status === 'DENIED_OBSERVED' && Number.isSafeInteger(row.processId) && row.processId > 0
      && row.endpoint && typeof row.endpoint.host === 'string' && row.endpoint.host.length > 0
      && ['TCP', 'UDP'].includes(row.endpoint.protocol) && Number.isInteger(row.endpoint.port)
      && row.endpoint.port > 0 && row.endpoint.port <= 65535, 'NETWORK_EVIDENCE_REJECTED');
    const at = inRun(row.observedAtUtc), raw = pack.ref(row.rawRef, 'raw');
    requireThat(at > time(apply.observedAtUtc) && at < time(restore.observedAtUtc)
      && raw.processId === row.processId && samePath(raw.processPath, row.processPath)
      && equal(raw.endpoint, row.endpoint) && raw.observedAtUtc === row.observedAtUtc
      && ((raw.kind === 'SOCKET_ERROR' && ['WSAEACCES', 'EACCES'].includes(raw.code)
        && typeof raw.rawError === 'string' && raw.rawError.length > 0)
        || (raw.kind === 'WFP_BLOCK' && [5152, 5157].includes(raw.eventId) && typeof raw.eventXml === 'string' && raw.eventXml.length > 0)), 'NETWORK_EVIDENCE_REJECTED');
    requireThat(Array.isArray(row.ruleReadbackReferences) && row.ruleReadbackReferences.length === 2, 'NETWORK_EVIDENCE_REJECTED');
    const [before, after] = row.ruleReadbackReferences.map(id => pack.ref(id, 'networkReadback'));
    requireThat(time(before.observedAtUtc) <= at && time(after.observedAtUtc) >= at
      && time(before.observedAtUtc) >= time(apply.observedAtUtc) && time(after.observedAtUtc) < time(restore.observedAtUtc), 'NETWORK_EVIDENCE_REJECTED');
    if (!pin.path.startsWith('out/native/')) directDenied++;
  }
  // Native scope is a boundary, never a claim that all seven processes sent packets or an offline PASS.
  return { status: directDenied === 3 ? 'DIRECT_DENIAL_OBSERVED_NATIVE_SCOPE_SEPARATE' : 'NETWORK_UNVERIFIED', directDenied, nativeBoundaries };
}

function png(bytes, screenshot, validated) {
  requireThat(bytes.length >= 33 && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
    && bytes.toString('ascii', 12, 16) === 'IHDR' && bytes.readUInt32BE(8) === 13
    && bytes.readUInt32BE(16) === screenshot.width && bytes.readUInt32BE(20) === screenshot.height
    && screenshot.width > 0 && screenshot.height > 0 && screenshot.width <= 10000 && screenshot.height <= 10000
    && bytes[24] === 8 && [2, 6].includes(bytes[25]) && bytes[26] === 0 && bytes[27] === 0 && bytes[28] === 0
    && hash(screenshot.sha256) && digest(bytes) === screenshot.sha256, 'PNG_REJECTED');
  if (validated.has(screenshot.sha256)) return;
  const compressed = []; let offset = 8, ended = false;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset), end = offset + 12 + length;
    requireThat(end <= bytes.length && !ended, 'PNG_REJECTED');
    let crc = 0xffffffff;
    for (const byte of bytes.subarray(offset + 4, end - 4)) {
      crc ^= byte;
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    requireThat(((crc ^ 0xffffffff) >>> 0) === bytes.readUInt32BE(end - 4), 'PNG_REJECTED');
    const kind = bytes.toString('ascii', offset + 4, offset + 8);
    if (kind === 'IDAT') compressed.push(bytes.subarray(offset + 8, end - 4));
    if (kind === 'IEND') { requireThat(length === 0, 'PNG_REJECTED'); ended = true; }
    offset = end;
  }
  requireThat(ended && offset === bytes.length && compressed.length > 0, 'PNG_REJECTED');
  const stride = screenshot.width * (bytes[25] === 6 ? 4 : 3) + 1, expectedBytes = stride * screenshot.height;
  requireThat(expectedBytes <= 64 * 1024 * 1024, 'PNG_REJECTED');
  let pixels;
  try { pixels = inflateSync(Buffer.concat(compressed), { maxOutputLength: expectedBytes }); }
  catch { throw new Error('PNG_REJECTED'); }
  requireThat(pixels.length === expectedBytes, 'PNG_REJECTED');
  for (let row = 0; row < screenshot.height; row++) requireThat(pixels[row * stride] <= 4, 'PNG_REJECTED');
  validated.add(screenshot.sha256);
}

function uiMatrix(pack, identity, products) {
  const matrix = pack.manifest.matrix;
  requireThat(Array.isArray(matrix) && matrix.length === 6, 'UI_MATRIX_REJECTED');
  const used = new Set(), validatedPng = new Set(), intervals = [];
  let observed = 0, insufficient = 0, samples = 0;
  for (const scale of screenScales) for (const size of windowSizes) {
    const cells = matrix.filter(cell => cell.scale === scale && cell.size === size);
    requireThat(cells.length === 1, 'UI_MATRIX_REJECTED');
    const cell = cells[0];
    if (cell.status === 'INSUFFICIENT_EVIDENCE') {
      const display = pack.ref(cell.displayRef, 'display'); pack.context(display); pack.inRun(display.observedAtUtc);
      const [w, h] = size.split('x').map(n => Number(n) * scale / 100);
      requireThat(cell.reason === 'PHYSICAL_SCREEN_TOO_SMALL' && Number.isInteger(display.width) && display.width > 0
        && Number.isInteger(display.height) && display.height > 0 && display.scale === scale
        && (display.width < w || display.height < h) && !cell.uiRef, 'UI_MATRIX_REJECTED');
      insufficient++; continue;
    }
    requireThat(cell.status === 'OBSERVED' && !used.has(cell.uiRef), 'UI_MATRIX_REJECTED'); used.add(cell.uiRef);
    const report = pack.ref(cell.uiRef, 'ui'); identity.check(report.identity);
    requireThat(report.scope === 'windows-candidate-ui-observations' && report.status === 'OBSERVATIONS_ONLY'
      && report.exit?.code === 0 && report.exit.signal === null && !report.failure
      && equal(report.expected, { scale, size, unit: 'outer-window-dip' }), 'UI_SAMPLE_REJECTED');
    const product = products.find(p => samePath(p.runRoot, cell.runRoot));
    requireThat(product && report.launch.pid === product.pid && samePath(report.launch.exe, product.processPath)
      && equal(report.launch.args, [pack.manifest.installRoot, '--user-data-dir=' + win32.join(cell.runRoot, 'profile'), '--remote-debugging-pipe'])
      && time(report.startedAt) >= time(product.startedAtUtc), 'RUN_DRIFT');
    intervals.push([time(product.startedAtUtc), time(product.endedAtUtc)]);
    requireThat(Array.isArray(report.samples) && report.samples.length > 0 && Array.isArray(report.scrollPairs), 'UI_SAMPLE_REJECTED');
    const labels = new Map(), seenStages = new Set(), seenTabs = new Set(); let keyboard = false;
    for (const sample of report.samples) {
      requireThat(typeof sample.label === 'string' && /^[a-z][a-z0-9-]{1,39}$/u.test(sample.label) && !labels.has(sample.label)
        && sample.screenshot.file === sample.label + '.png'
        && sample.native.pid === product.pid && sample.native.hwnd && sample.native.boot && sample.native.device
        && time(sample.native.boot) === time(product.startedAtUtc)
        && sample.native.hwnd === report.samples[0].native.hwnd && sample.native.device === report.samples[0].native.device
        && time(sample.at) >= time(report.startedAt) && time(sample.at) <= time(product.endedAtUtc), 'UI_SAMPLE_REJECTED');
      const pngEntry = [...pack.files.values()].find(f => f.role === 'png'
        && f.path === join(dirname(pack.files.get(cell.uiRef).path), sample.screenshot.file).split(sep).join('/'));
      requireThat(pngEntry, 'REFERENCE_INVALID'); png(pngEntry.value, sample.screenshot, validatedPng);
      const assessment = assessSample(sample, { scale, size });
      requireThat(assessment.eligible && assessment.scrollLayout && equal(sample.assessment, assessment), 'UI_SAMPLE_REJECTED');
      labels.set(sample.label, { ...sample, assessment }); seenStages.add(sample.layout.stage);
      if (sample.layout.releaseTab) {
        requireThat(assessment.releaseColors === true, 'UI_SAMPLE_REJECTED'); seenTabs.add(sample.layout.releaseTab);
      }
      keyboard ||= assessment.keyboardFocus; samples++;
    }
    requireThat(stages.every(stage => seenStages.has(stage)) && releaseTabs.every(tab => seenTabs.has(tab)) && keyboard, 'UI_SAMPLE_REJECTED');
    let reachable = false;
    for (const pair of report.scrollPairs) {
      requireThat(labels.has(pair.top) && labels.has(pair.end) && pair.top !== pair.end, 'UI_SAMPLE_REJECTED');
      const assessed = assessScrollPair(labels.get(pair.top), labels.get(pair.end));
      requireThat(assessed.eligible && equal(pair, { top: pair.top, end: pair.end, ...assessed }), 'UI_SAMPLE_REJECTED');
      reachable ||= assessed.reachableLists.length > 0;
    }
    requireThat(reachable, 'UI_SAMPLE_REJECTED'); observed++;
  }
  requireThat(used.size === [...pack.files.values()].filter(f => f.role === 'ui').length && used.size === products.length, 'UI_MATRIX_REJECTED');
  intervals.sort((a, b) => a[0] - b[0]);
  requireThat(intervals.every((interval, i) => !i || intervals[i - 1][1] < interval[0]), 'RUN_DRIFT');
  return { status: insufficient ? 'INSUFFICIENT_EVIDENCE' : 'SIX_CELLS_OBSERVED', observed, insufficient, samples };
}

function auxiliary(pack, products) {
  const a = pack.one('auxiliary'); pack.context(a);
  const product = products.find(p => samePath(a.caseRoot, win32.join(p.runRoot, 'case')));
  requireThat(product && within(a.caseRoot, pack.manifest.runRoot) && /[\u3400-\u9fff]/u.test(a.caseRoot), 'AUXILIARY_REJECTED');
  const witness = id => {
    const value = pack.ref(id, 'raw'); pack.context(value); pack.inRun(value.observedAtUtc);
    requireThat(samePath(value.caseRoot, a.caseRoot) && (value.kind === 'NO_INTERRUPTION_PREREGISTERED'
      || (time(value.observedAtUtc) >= time(product.startedAtUtc) && time(value.observedAtUtc) <= time(product.endedAtUtc))),
    'AUXILIARY_REJECTED'); return value;
  };
  const before = witness(a.recompute.beforeRef), after = witness(a.recompute.afterRef);
  requireThat(before.kind === 'PUBLICATION_STATE' && after.kind === 'PUBLICATION_STATE'
    && before.activeVersion === 'V1' && after.activeVersion === 'V2' && hash(before.v1Sha256)
    && before.v1Sha256 === after.v1Sha256 && hash(after.v2Sha256) && after.v2Sha256 !== after.v1Sha256
    && hash(before.reviewSha256) && hash(after.reviewSha256) && before.reviewSha256 !== after.reviewSha256
    && hash(before.previewSha256) && hash(after.previewSha256) && before.previewSha256 !== after.previewSha256
    && after.reconfirmed === true && after.recomputed === true, 'AUXILIARY_REJECTED');
  for (const id of [a.recompute.oldPreviewRefusedRef, a.recompute.oldPlanRefusedRef]) {
    const rejection = witness(id);
    requireThat(rejection.kind === 'STALE_REJECTED' && rejection.code === 'SENSITIVE_RELEASE_PLAN_STALE'
      && rejection.writes === 0 && rejection.activeVersion === 'V1' && rejection.v1Sha256 === before.v1Sha256
      && time(rejection.observedAtUtc) > time(before.observedAtUtc)
      && time(rejection.observedAtUtc) < time(after.observedAtUtc), 'AUXILIARY_REJECTED');
  }
  requireThat(a.recompute.oldPreviewRefusedRef !== a.recompute.oldPlanRefusedRef, 'AUXILIARY_REJECTED');
  const activeRead = witness(a.rollback.activeV2ReadRef), rolled = witness(a.rollback.afterRef);
  const denied = witness(a.rollback.oldGrantRefusedRef), fresh = witness(a.rollback.newV1ReadRef);
  requireThat(activeRead.kind === 'GRANT_READ' && activeRead.version === 'V2' && activeRead.status === 'READ_OK'
    && hash(activeRead.grantSha256) && rolled.kind === 'PUBLICATION_STATE' && rolled.activeVersion === 'V1'
    && rolled.v1Sha256 === after.v1Sha256 && rolled.v2Sha256 === after.v2Sha256
    && denied.kind === 'GRANT_READ' && denied.code === 'PUBLICATION_CHANGED' && denied.bytesRead === 0
    && denied.grantSha256 === activeRead.grantSha256 && fresh.kind === 'GRANT_READ' && fresh.status === 'READ_OK'
    && fresh.version === 'V1' && hash(fresh.grantSha256) && fresh.grantSha256 !== activeRead.grantSha256
    && time(after.observedAtUtc) < time(activeRead.observedAtUtc) && time(activeRead.observedAtUtc) < time(rolled.observedAtUtc)
    && time(rolled.observedAtUtc) < time(denied.observedAtUtc) && time(denied.observedAtUtc) < time(fresh.observedAtUtc), 'AUXILIARY_REJECTED');
  const recovery = witness(a.recovery.receiptRef);
  requireThat(recovery.kind === 'RECOVERY' && recovery.adopt === false && recovery.expectedPreviewDigest === null
    && hash(recovery.beforeTreeSha256) && hash(recovery.afterTreeSha256)
    && time(recovery.observedAtUtc) > time(fresh.observedAtUtc), 'AUXILIARY_REJECTED');
  if (a.recovery.mode === 'NO_INTERRUPTION_PREREGISTERED') {
    const registration = witness(a.recovery.registrationRef);
    requireThat(registration.kind === 'NO_INTERRUPTION_PREREGISTERED'
      && time(registration.observedAtUtc) < time(before.observedAtUtc) && recovery.status === 'NO_WORK'
      && recovery.beforeTreeSha256 === recovery.afterTreeSha256 && recovery.removedCount === 0, 'AUXILIARY_REJECTED');
    return 'OBSERVED_NO_INTERRUPTION_BOUNDARY';
  }
  requireThat(a.recovery.mode === 'INTERRUPTION_COVERED' && recovery.status === 'KNOWN_STAGING_CLEANED'
    && Number.isInteger(recovery.removedCount) && recovery.removedCount > 0
    && recovery.activePreserved === true && recovery.unknownPreserved === true, 'AUXILIARY_REJECTED');
  return 'OBSERVED_ADOPT_FALSE';
}

export async function verifyEvidencePack(manifestFile) {
  // All output fields are constructed here; never forward exception text, paths, endpoints,
  // account names, labels, raw errors or arbitrary user-authored Markdown.
  const summary = { schemaVersion: 1, status: 'REJECTED', accepted: false, originalRequirementMet: false,
    chineseInstallation: chineseInstallStatus, network: { status: 'NETWORK_UNVERIFIED', directDenied: 0, nativeBoundaries: 0 },
    ui: { status: 'INSUFFICIENT_EVIDENCE', observed: 0, insufficient: 6, samples: 0 }, errors: [] };
  try {
    const pack = await loadPack(manifestFile), identity = await candidateIdentity(pack);
    summary.manifestSha256 = pack.manifestHash;
    summary.candidate = { productCommit, zipSha256, manifestSha256, pins: 15, programs: 7 };
    const products = environment(pack);
    summary.network = network(pack, identity.programs, products);
    summary.ui = uiMatrix(pack, identity, products);
    summary.auxiliary = auxiliary(pack, products);
    summary.files = [...pack.files.values()].map(file => ({ role: file.role, sha256: file.sha256, bytes: file.bytes }));
    summary.accepted = true;
    summary.status = summary.network.status === 'NETWORK_UNVERIFIED' || summary.ui.insufficient
      ? 'INSUFFICIENT_EVIDENCE' : 'EVIDENCE_COMPLETE_WITH_KNOWN_LIMITATION';
  } catch (error) {
    summary.errors = [closedErrors.has(error.message) ? error.message : 'MALFORMED_OR_UNREADABLE_EVIDENCE'];
  }
  return summary;
}

export function renderEvidenceSummary(summary) {
  // Rendering only our verified projection prevents Markdown injection from raw receipts.
  return ['# C03 Plan A evidence receipt', '',
    `- Status: ${summary.status}`, `- Chinese installation: ${summary.chineseInstallation}`,
    '- Original requirement met: false', `- Network: ${summary.network.status}`,
    `- Direct denials: ${summary.network.directDenied}; Native boundaries: ${summary.network.nativeBoundaries}`,
    `- UI: ${summary.ui.status}; observed=${summary.ui.observed}; insufficient=${summary.ui.insufficient}; samples=${summary.ui.samples}`,
    `- Auxiliary: ${summary.auxiliary ?? 'INSUFFICIENT_EVIDENCE'}`,
    `- Errors: ${summary.errors.join(', ') || 'NONE'}`,
    ...(summary.manifestSha256 ? [`- Manifest SHA-256: ${summary.manifestSha256}`] : []), '',
    '| Path role | SHA-256 | Bytes |', '| --- | --- | --- |',
    ...(summary.files ?? []).map(file => `| ${file.role} | ${file.sha256} | ${file.bytes} |`), ''].join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , manifest, output] = process.argv;
  if (!manifest || !output) {
    console.error('Usage: node verify-evidence-pack.mjs <manifest.json> <new-output-prefix>'); process.exitCode = 2;
  } else {
    const summary = await verifyEvidencePack(manifest);
    // Exclusive creation, outside the pack: never overwrite original evidence or follow an output link.
    const prefix = resolve(output);
    try {
      await noLinks(dirname(prefix));
      requireThat(!withinOutput(prefix, resolve(dirname(manifest))), 'UNSAFE_PATH');
      await writeFile(prefix + '.json', JSON.stringify(summary, null, 2) + '\n', { flag: 'wx' });
      await writeFile(prefix + '.md', renderEvidenceSummary(summary), { flag: 'wx' });
      console.log(JSON.stringify({ status: summary.status, accepted: summary.accepted }));
      process.exitCode = !summary.accepted ? 1 : summary.status === 'INSUFFICIENT_EVIDENCE' ? 2 : 0;
    } catch { console.error('OUTPUT_REJECTED'); process.exitCode = 1; }
  }
}

function withinOutput(path, root) {
  const rel = relative(root, path);
  return !rel || (!rel.startsWith('..' + sep) && !isAbsolute(rel));
}

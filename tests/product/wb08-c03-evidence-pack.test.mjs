import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, win32 } from 'node:path';
import test from 'node:test';
import { deflateSync } from 'node:zlib';
import { bindingFile, manifestSha256, networkPrograms, productCommit, zipSha256 } from '../../tools/wb08/c03/candidate.mjs';
import { assessSample, assessScrollPair, releaseTabs, screenScales, windowSizes } from '../../tools/wb08/c03/ui-evidence.mjs';
import { chineseInstallStatus, renderEvidenceSummary, verifyEvidencePack } from '../../tools/wb08/c03/verify-evidence-pack.mjs';

const digest = data => createHash('sha256').update(data).digest('hex');
const stamp = seconds => new Date(Date.UTC(2026, 10, 25, 0, 0, seconds)).toISOString();
const rect = (width, height) => ({ Left: 0, Top: 0, Right: width, Bottom: height });
function chunk(type, data) {
  const result = Buffer.alloc(data.length + 12); result.writeUInt32BE(data.length); result.write(type, 4); data.copy(result, 8);
  let crc = 0xffffffff;
  for (const byte of result.subarray(4, -4)) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  result.writeUInt32BE((crc ^ 0xffffffff) >>> 0, result.length - 4); return result;
}
function image(width, height) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.alloc((width * 4 + 1) * height))), chunk('IEND', Buffer.alloc(0))]);
}
async function fixture(t, partial = false) {
  const dir = await mkdtemp(join(tmpdir(), 'c03-pack-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, 'pack'); await mkdir(root);
  const m = { schemaVersion: 1, plan: 'A', runId: '12345678-1234-1234-1234-123456789abc', machine: 'SYNTHETIC',
    startedAtUtc: stamp(0), endedAtUtc: stamp(1000), installRoot: 'C:\\C03\\Candidate09', runRoot: 'C:\\C03\\合成运行',
    chineseInstallation: chineseInstallStatus, files: [], matrix: [] };
  const data = new Map();
  const add = (id, role, value, path = id + (role === 'png' ? '.png' : '.json')) => { data.set(id, value); m.files.push({ id, role, path }); return id; };
  const ctx = { schemaVersion: 1, runId: m.runId, machine: m.machine };
  const binding = JSON.parse(await readFile(bindingFile, 'utf8'));
  const programs = networkPrograms.map(path => binding.pins.find(p => p.path === path) ?? { path, ...(path === '.runtime/python/python.exe'
    ? { bytes: 104952, sha256: '4d6f5f81a4bca11191c4c7c6b43632694d0a4ce74e068619d8fdc161d469859a' }
    : { bytes: 103192, sha256: '3cce33d75d6fdae4e004d0bdf149320b3147482a9caf370079dcb9c191a1b260' }) });
  const identity = { productCommit, zipSha256, manifestSha256, zipBytes: binding.bytes, install: m.installRoot,
    pins: binding.pins, networkPrograms: programs };
  add('candidate', 'candidate', identity);
  const paths = Object.fromEntries(['local', 'roaming', 'temp', 'profile'].map(key => [key, win32.join(m.runRoot, key)]));
  add('env', 'environment', { schemaVersion: 1, machine: m.machine, observedAtUtc: stamp(1),
    execution: { account: 'SYNTHETIC\\ordinary', ordinarySession: true, integrityRid: 8192, elevated: false },
    development: { status: 'NONE_OBSERVED_IN_SCOPE', registryComplete: true, scope: 'COMMAND_LOOKUP_AND_UNINSTALL_REGISTRY',
      installed: [], commands: [], checkedCommands: ['node.exe', 'npm.cmd', 'pnpm.cmd', 'python.exe', 'python3.exe', 'py.exe', 'pip.exe',
        'electron.exe', 'electron.cmd', 'git.exe', 'csc.exe', 'cl.exe', 'msbuild.exe', 'dotnet.exe', 'gcc.exe', 'clang.exe',
        'cmake.exe', 'make.exe', 'javac.exe', 'vswhere.exe'] },
    paths: { ...paths, installRoot: m.installRoot, runRoot: m.runRoot, caseRoot: win32.join(m.runRoot, 'case'), fresh: true,
      isolation: 'PATHS_CHECKED_LAUNCH_UNOBSERVED', external: Object.fromEntries(['local', 'roaming', 'temp', 'knownLocal', 'knownRoaming', 'effectiveTemp']
        .map(key => [key, 'C:\\Old\\' + key])) } });
  const launch = { ...ctx, cleanEnvironmentSource: 'CLEAN_IMAGE_REGISTERED', products: [] }; add('launch', 'launch', launch);
  const group = 'WB08-C03-C09-' + m.runId.replaceAll('-', '');
  const plan = { runId: m.runId, group, installRoot: m.installRoot, manifestSha256, specs: programs.map((pin, i) => ({
    name: `${group}-${String(i + 1).padStart(2, '0')}`, group, program: win32.join(m.installRoot, pin.path),
    relativePath: pin.path, bytes: pin.bytes, sha256: pin.sha256 })) };
  const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
  add('ownership', 'networkOwnership', { schemaVersion: 1, machine: m.machine, createdAtUtc: stamp(3), nonce: 'a'.repeat(32),
    planSha256: digest(JSON.stringify(canonical(plan))) });
  function rules(store) {
    return plan.specs.map(row => ({ Name: row.name, DisplayName: row.name, Group: group, Description: 'WB08 C03 Candidate 09 ' + 'a'.repeat(32),
      Direction: 'Outbound', Action: 'Block', Enabled: 'True', Profile: 'Any', EdgeTraversalPolicy: 'Block',
      LooseSourceMapping: 'False', LocalOnlyMapping: 'False', PolicyStoreSource: 'PersistentStore', PolicyStoreSourceType: 'Local',
      Platform: '', Owner: '', PolicyAppId: '', PackageFamilyName: '', RemoteDynamicKeywordAddresses: '',
      ...(store === 'ActiveStore' ? { enforcement: 'Full' } : {}), Filters: {
        application: { Program: row.program, Package: '', PackageFamilyName: '', PolicyAppId: '' },
        address: { LocalAddress: ['Any'], RemoteAddress: ['Any'], RemoteDynamicKeywordAddresses: '' },
        port: { Protocol: 'Any', LocalPort: ['Any'], RemotePort: ['Any'], IcmpType: ['Any'], DynamicTarget: 'Any' }, service: { Service: 'Any' },
        interface: { InterfaceAlias: ['Any'] }, interfaceType: { InterfaceType: 'Any' },
        security: { Authentication: 'NotRequired', Encryption: 'NotRequired', OverrideBlockRules: 'False',
          LocalUser: 'Any', RemoteUser: 'Any', RemoteMachine: 'Any' } } }));
  }
  function network(id, role, operation, status, at) {
    add(id, role, { schemaVersion: 1, machine: m.machine, plan, operation, exitCode: 0, observedAtUtc: stamp(at),
      configuration: { status, profiles: ['Domain', 'Private', 'Public'].map(Name => ({ Name, Enabled: 'True', AllowLocalFirewallRules: 'True' })),
        stores: Object.fromEntries(['PersistentStore', 'ActiveStore'].map(store => [store, status === 'MATCHED_BOTH_STORES' ? rules(store) : []])) } });
  }
  network('inspect', 'networkInspect', 'Inspect', 'RULES_ABSENT', 2);
  network('apply', 'networkApply', 'Apply', 'MATCHED_BOTH_STORES', 3);
  network('restore', 'networkRestore', 'Restore', 'RESTORED_BOTH_STORES', 950);
  network('readback-before', 'networkReadback', 'Inspect', 'MATCHED_BOTH_STORES', 4);
  network('readback-after', 'networkReadback', 'Inspect', 'MATCHED_BOTH_STORES', 900);
  add('actual', 'actualNetwork', { ...ctx, programs: programs.map((pin, i) => {
    const processPath = win32.join(m.installRoot, pin.path);
    if (i >= 3) return { processPath, status: 'NETWORK_UNVERIFIED', boundary: 'NATIVE_NO_DIRECT_SEND_TESTED' };
    const row = { processPath, processId: 100 + i, endpoint: { host: 'example.invalid', port: 443, protocol: 'TCP' },
      observedAtUtc: stamp(50), status: 'DENIED_OBSERVED', rawRef: 'deny-' + i, ruleReadbackReferences: ['readback-before', 'readback-after'] };
    add(row.rawRef, 'raw', { ...row, kind: 'SOCKET_ERROR', code: 'WSAEACCES', rawError: 'synthetic access denied' }); return row;
  }) });
  let ordinal = 0;
  for (const scale of screenScales) for (const size of windowSizes) {
    const id = 'ui-' + ordinal++, cell = { scale, size };
    if (partial && scale === 150 && size === '1920x1080') {
      add('display', 'display', { ...ctx, observedAtUtc: stamp(600), scale, width: 2560, height: 1440 });
      m.matrix.push({ ...cell, status: 'INSUFFICIENT_EVIDENCE', reason: 'PHYSICAL_SCREEN_TOO_SMALL', displayRef: 'display' }); continue;
    }
    const start = 10 + ordinal * 100, runRoot = win32.join(m.runRoot, id);
    const product = { pid: 100 + ordinal, processPath: win32.join(m.installRoot, networkPrograms[0]), runRoot,
      account: 'SYNTHETIC\\ordinary', ordinarySession: true, integrityRid: 8192, elevated: false,
      startedAtUtc: stamp(start), endedAtUtc: stamp(start + 90),
      paths: Object.fromEntries(['local', 'roaming', 'temp', 'profile'].map(key => [key, win32.join(runRoot, key)])) };
    launch.products.push(product);
    const expected = { scale, size, unit: 'outer-window-dip' }, ratio = scale / 100;
    const [width, height] = size.split('x').map(Number);
    const screenshot = { width: Math.round((width - 8) * ratio), height: Math.round((height - 24) * ratio) };
    const png = image(screenshot.width, screenshot.height); screenshot.sha256 = digest(png);
    const report = { identity: structuredClone(identity), expected, scope: 'windows-candidate-ui-observations', status: 'OBSERVATIONS_ONLY',
      startedAt: stamp(start + 1), exit: { code: 0, signal: null }, launch: { exe: product.processPath, pid: product.pid,
        args: [m.installRoot, '--user-data-dir=' + win32.join(runRoot, 'profile'), '--remote-debugging-pipe'] }, samples: [], scrollPairs: [] };
    const views = ['import', 'recognize', 'review', ...releaseTabs.map(tab => 'publish-' + tab), 'review-end'];
    for (const [i, view] of views.entries()) {
      const releaseTab = view.startsWith('publish-') ? view.slice(8) : undefined;
      const layout = { stage: releaseTab ? 'publish' : view === 'review-end' ? 'review' : view, releaseTab,
        viewport: { width: width - 8, height: height - 24, dpr: ratio, zoom: 1 }, pageOverflow: 0, pageScrollTop: 0, disclosures: 1,
        chrome: { title: { x: 0, y: 0, width, height: 40 } },
        regions: [{ id: '.workspace:0', overflow: 'auto', width: 700, totalWidth: 700, height: 400, total: 900, top: view === 'review-end' ? 500 : 0 }],
        lists: [{ id: '.recognition-list:0', count: 24, height: 500, tailVisible: view === 'review-end' }],
        tabs: releaseTab ? releaseTabs.map((tab, index) => ({ index, selected: tab === releaseTab,
          color: tab === releaseTab ? 'rgb(255, 255, 255)' : 'rgb(0, 80, 125)' })) : [],
        focus: { document: true, tabCount: 2, fromTab: true, hit: true, visible: true, outline: 'solid', outlineWidth: 2 } };
      const sample = { label: view, at: stamp(start + 2 + i), native: { pid: product.pid, hwnd: '123', boot: product.startedAtUtc,
        device: 'SYNTHETIC', foreground: true, dpi: 96 * ratio, scale, outer: rect(width * ratio, height * ratio),
        client: rect(screenshot.width, screenshot.height), monitorRect: rect(3840, 2160), monitor: { width: 3840, height: 2160 } },
      layout, screenshot: { ...screenshot, file: view + '.png' } };
      sample.assessment = assessSample(sample, expected); report.samples.push(sample);
      add(id + '-png-' + i, 'png', png, id + '/' + view + '.png');
    }
    report.scrollPairs.push({ top: 'review', end: 'review-end', ...assessScrollPair(report.samples[2], report.samples.at(-1)) });
    add(id, 'ui', report, id + '/c03-ui.json'); m.matrix.push({ ...cell, status: 'OBSERVED', runRoot, uiRef: id });
  }
  const caseRoot = win32.join(launch.products[0].runRoot, 'case');
  const raw = (id, at, value) => add(id, 'raw', { ...ctx, caseRoot, observedAtUtc: stamp(at), ...value });
  const h1 = '1'.repeat(64), h2 = '2'.repeat(64);
  raw('registration', 5, { kind: 'NO_INTERRUPTION_PREREGISTERED' });
  raw('v1', 170, { kind: 'PUBLICATION_STATE', activeVersion: 'V1', v1Sha256: h1, reviewSha256: h1, previewSha256: h1 });
  raw('stale-preview', 171, { kind: 'STALE_REJECTED', code: 'SENSITIVE_RELEASE_PLAN_STALE', writes: 0, activeVersion: 'V1', v1Sha256: h1 });
  raw('stale-plan', 172, structuredClone(data.get('stale-preview')));
  data.get('stale-plan').observedAtUtc = stamp(172);
  raw('v2', 173, { kind: 'PUBLICATION_STATE', activeVersion: 'V2', v1Sha256: h1, v2Sha256: h2,
    reviewSha256: h2, previewSha256: h2, recomputed: true, reconfirmed: true });
  raw('active-read', 174, { kind: 'GRANT_READ', status: 'READ_OK', version: 'V2', grantSha256: h2 });
  raw('rolled', 175, { kind: 'PUBLICATION_STATE', activeVersion: 'V1', v1Sha256: h1, v2Sha256: h2 });
  raw('grant-denied', 176, { kind: 'GRANT_READ', code: 'PUBLICATION_CHANGED', bytesRead: 0, grantSha256: h2 });
  raw('fresh-read', 177, { kind: 'GRANT_READ', status: 'READ_OK', version: 'V1', grantSha256: h1 });
  raw('recovery', 178, { kind: 'RECOVERY', adopt: false, expectedPreviewDigest: null, status: 'NO_WORK',
    beforeTreeSha256: h1, afterTreeSha256: h1, removedCount: 0 });
  add('aux', 'auxiliary', { ...ctx, caseRoot, recompute: { beforeRef: 'v1', afterRef: 'v2', oldPreviewRefusedRef: 'stale-preview', oldPlanRefusedRef: 'stale-plan' },
    rollback: { activeV2ReadRef: 'active-read', afterRef: 'rolled', oldGrantRefusedRef: 'grant-denied', newV1ReadRef: 'fresh-read' },
    recovery: { mode: 'NO_INTERRUPTION_PREREGISTERED', registrationRef: 'registration', receiptRef: 'recovery' } }, 'auxiliary.json');
  const manifestPath = join(root, 'manifest.json');
  const flush = async () => {
    for (const file of m.files) {
      const value = data.get(file.id), bytes = Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value));
      file.bytes = bytes.length; file.sha256 = digest(bytes);
      const path = join(root, file.path); await mkdir(dirname(path), { recursive: true }); await writeFile(path, bytes);
    }
    await writeFile(manifestPath, JSON.stringify(m));
  };
  await flush(); return { dir, root, m, data, flush, manifestPath };
}

test('complete six-cell synthetic pack is structurally accepted but cannot meet original Chinese-install requirement', async t => {
  const f = await fixture(t); const result = await verifyEvidencePack(f.manifestPath);
  assert.deepEqual(result.errors, []); assert.equal(result.accepted, true);
  assert.equal(result.status, 'EVIDENCE_COMPLETE_WITH_KNOWN_LIMITATION'); assert.equal(result.originalRequirementMet, false);
  assert.deepEqual(result.ui, { status: 'SIX_CELLS_OBSERVED', observed: 6, insufficient: 0, samples: 48 });
  assert.deepEqual(result.network, { status: 'DIRECT_DENIAL_OBSERVED_NATIVE_SCOPE_SEPARATE', directDenied: 3, nativeBoundaries: 4 });
});

test('five observed cells and one physically impossible cell stay explicitly insufficient', async t => {
  const f = await fixture(t, true), result = await verifyEvidencePack(f.manifestPath);
  assert.deepEqual(result.errors, []); assert.equal(result.accepted, true); assert.equal(result.status, 'INSUFFICIENT_EVIDENCE');
  assert.equal(result.ui.observed, 5); assert.equal(result.ui.insufficient, 1);
});

test('matched firewall stores alone never prove offline or actual denial', async t => {
  const f = await fixture(t); f.m.files = f.m.files.filter(file => file.role !== 'actualNetwork'); await f.flush();
  const result = await verifyEvidencePack(f.manifestPath);
  assert.equal(result.accepted, true); assert.equal(result.network.status, 'NETWORK_UNVERIFIED'); assert.equal(result.status, 'INSUFFICIENT_EVIDENCE');
});

test('ownership digest matches actual PowerShell 5.1 semantic canonicalization without touching firewall',
  { skip: process.platform !== 'win32' }, async t => {
    const f = await fixture(t);
    const ps = join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
    const result = execFileSync(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
      '. ./tools/wb08/set-target-app-network.ps1; Get-WB08SemanticDigest (ConvertFrom-Json $env:C03_SYNTHETIC_PLAN)'],
    { env: { ...process.env, C03_SYNTHETIC_PLAN: JSON.stringify(f.data.get('apply').plan) }, encoding: 'utf8' });
    assert.equal(result.trim(), f.data.get('ownership').planSha256);
  });

const failures = [
  ['ownership nonce drift', f => { f.data.get('ownership').nonce = 'b'.repeat(32); }],
  ['ownership plan digest drift', f => { f.data.get('ownership').planSha256 = '0'.repeat(64); }],
  ['scoped rule security drift', f => { f.data.get('apply').configuration.stores.ActiveStore[0].Filters.security.LocalUser = 'some-user'; }],
  ['negated application filter', f => { f.data.get('apply').configuration.stores.ActiveStore[0].Filters.application.IsNegated = true; }],
  ['network timeout is not a denial', f => { f.data.get('deny-0').code = 'ETIMEDOUT'; }],
  ['cross-stage HWND drift', f => { f.data.get('ui-0').samples[0].native.hwnd = '456'; }],
  ['screenshot path traversal', f => { f.data.get('ui-0').samples[0].screenshot.file = '../import.png'; }],
  ['missing Restore', f => { f.m.files = f.m.files.filter(file => file.role !== 'networkRestore'); }],
  ['Restore not restored', f => { f.data.get('restore').configuration.status = 'MATCHED_BOTH_STORES'; }],
  ['Chinese installation claimed passed', f => { f.m.chineseInstallation = 'PASS'; }],
  ['development dependency observed', f => { f.data.get('env').development.status = 'DEVELOPMENT_DEPENDENCIES_OBSERVED'; }],
  ['hidden development command contradicts NONE', f => { f.data.get('env').development.commands.push({ kind: 'EXECUTABLE_OBSERVED' }); }],
  ['inventory lookup scope silently reduced', f => { f.data.get('env').development.checkedCommands.pop(); }],
  ['path alias in declared root', f => { f.m.installRoot = 'C:\\C03\\safe/../Candidate09'; }],
  ['PNG payload corrupt even with updated manifest SHA', f => { const bytes = Buffer.from(f.data.get('ui-0-png-0')); bytes[bytes.length - 1] ^= 1;
    f.data.set('ui-0-png-0', bytes); f.data.get('ui-0').samples[0].screenshot.sha256 = digest(bytes); }],
  ['registry incomplete', f => { f.data.get('env').development.registryComplete = false; }],
  ['elevated inventory', f => { f.data.get('env').execution.ordinarySession = false; }],
  ['elevated product', f => { f.data.get('launch').products[0].ordinarySession = false; }],
  ['wrong product integrity', f => { f.data.get('launch').products[0].integrityRid = 12288; }],
  ['old config overlap', f => { f.data.get('env').paths.external.local = f.m.runRoot; }],
  ['old cache nested overlap', f => { f.data.get('env').paths.external.temp = win32.join(f.m.runRoot, 'temp'); }],
  ['install/run overlap', f => { f.m.runRoot = f.m.installRoot + '\\合成'; }],
  ['isolated profile outside run', f => { f.data.get('launch').products[0].paths.profile = 'C:\\Old\\profile'; }],
  ['candidate commit drift', f => { f.data.get('candidate').productCommit = '0'.repeat(40); }],
  ['candidate ZIP drift', f => { f.data.get('candidate').zipSha256 = '0'.repeat(64); }],
  ['portable manifest drift', f => { f.data.get('candidate').manifestSha256 = '0'.repeat(64); }],
  ['pin drift', f => { f.data.get('candidate').pins[0].bytes++; }],
  ['Python program drift', f => { f.data.get('candidate').networkPrograms[1].sha256 = '0'.repeat(64); }],
  ['UI candidate drift', f => { f.data.get('ui-0').identity.zipSha256 = '0'.repeat(64); }],
  ['sample PID drift', f => { f.data.get('ui-0').samples[0].native.pid++; }],
  ['matrix silently missing cell', f => { f.m.matrix.pop(); }],
  ['duplicate matrix cell', f => { f.m.matrix[5] = structuredClone(f.m.matrix[0]); }],
  ['Electron zoom substituted', f => { f.data.get('ui-0').samples[0].layout.viewport.zoom = 1.25; }],
  ['wrong native DPI', f => { f.data.get('ui-0').samples[0].native.dpi = 96; }],
  ['physical screen cannot fit sample', f => { f.data.get('ui-5').samples[0].native.monitorRect = rect(2560, 1440); }],
  ['PNG internal hash mismatch', f => { f.data.get('ui-0').samples[0].screenshot.sha256 = '0'.repeat(64); }],
  ['PNG dimension mismatch', f => { f.data.get('ui-0').samples[0].screenshot.width++; }],
  ['forged assessment', f => { f.data.get('ui-0').samples[0].assessment.eligible = false; }],
  ['missing scroll pairs', f => { f.data.get('ui-0').scrollPairs = []; }],
  ['forged scroll pair', f => { f.data.get('ui-0').scrollPairs[0].reachableLists = ['fake']; }],
  ['Tab focus absent', f => { for (const s of f.data.get('ui-0').samples) { s.layout.focus.fromTab = false; s.assessment = assessSample(s, f.data.get('ui-0').expected); } }],
  ['wrong exact tab blue', f => { f.data.get('ui-0').samples[3].layout.tabs[1].color = 'rgb(0, 80, 126)'; }],
  ['missing publish tab', f => { f.data.get('ui-0').samples.splice(6, 1); }],
  ['different run GUID', f => { f.data.get('actual').runId = '00000000-1234-1234-1234-123456789abc'; }],
  ['actual network lacks raw error', f => { f.data.get('deny-0').rawError = ''; }],
  ['actual network lacks endpoint', f => { f.data.get('actual').programs[0].endpoint = null; }],
  ['actual network process path drift', f => { f.data.get('actual').programs[0].processPath = 'C:\\Other\\electron.exe'; }],
  ['actual network outside Apply/Restore interval', f => { f.data.get('actual').programs[0].observedAtUtc = stamp(999); }],
  ['missing Native no-send boundary', f => { f.data.get('actual').programs[3].boundary = 'PASS'; }],
  ['one store missing', f => { f.data.get('apply').configuration.stores.ActiveStore.pop(); }],
  ['rule filters drift', f => { f.data.get('apply').configuration.stores.ActiveStore[0].Filters.port.Protocol = 'TCP'; }],
  ['cross-cell concurrent launch', f => { f.data.get('launch').products[1].startedAtUtc = stamp(120); }],
  ['recompute stale write occurred', f => { f.data.get('stale-plan').writes = 1; }],
  ['V1 not preserved', f => { f.data.get('v2').v1Sha256 = '3'.repeat(64); }],
  ['old V2 grant still reads', f => { f.data.get('grant-denied').code = 'READ_OK'; }],
  ['recovery adopt true', f => { f.data.get('recovery').adopt = true; }],
  ['no interruption preregistration missing', f => { f.data.get('aux').recovery.registrationRef = 'missing'; }],
  ['no interruption preregistration too late', f => { f.data.get('registration').observedAtUtc = stamp(710); }],
];
for (const [name, alter] of failures) test('fail closed: ' + name, async t => {
  const f = await fixture(t); alter(f); await f.flush(); const result = await verifyEvidencePack(f.manifestPath);
  assert.equal(result.accepted, false, JSON.stringify(result)); assert.equal(result.status, 'REJECTED'); assert.equal(result.errors.length, 1);
});

test('insufficient cell cannot be claimed without insufficient physical screen', async t => {
  const f = await fixture(t, true); f.data.get('display').width = 3840; f.data.get('display').height = 2160; await f.flush();
  assert.equal((await verifyEvidencePack(f.manifestPath)).accepted, false);
});

test('real adopt:false cleanup coverage is accepted with preservation boundaries', async t => {
  const f = await fixture(t); f.data.get('aux').recovery.mode = 'INTERRUPTION_COVERED';
  Object.assign(f.data.get('recovery'), { status: 'KNOWN_STAGING_CLEANED', removedCount: 1, activePreserved: true, unknownPreserved: true });
  await f.flush(); assert.equal((await verifyEvidencePack(f.manifestPath)).auxiliary, 'OBSERVED_ADOPT_FALSE');
});

test('independent WFP refusal is accepted instead of a socket error', async t => {
  const f = await fixture(t); Object.assign(f.data.get('deny-0'), { kind: 'WFP_BLOCK', eventId: 5157, eventXml: '<synthetic/>' });
  await f.flush(); assert.equal((await verifyEvidencePack(f.manifestPath)).accepted, true);
});

test('every manifest file requires an explicit string id', async t => {
  const f = await fixture(t); delete f.m.files[0].id; await writeFile(f.manifestPath, JSON.stringify(f.m));
  assert.deepEqual((await verifyEvidencePack(f.manifestPath)).errors, ['INVALID_MANIFEST']);
});

test('manifest SHA-256 binds bytes even when JSON still parses', async t => {
  const f = await fixture(t); await writeFile(join(f.root, 'candidate.json'), JSON.stringify({ ...f.data.get('candidate'), extra: true }));
  assert.deepEqual((await verifyEvidencePack(f.manifestPath)).errors, ['FILE_HASH_MISMATCH']);
});

for (const path of ['../outside.json', 'C:/outside.json', 'sub/../../outside.json', 'bad:stream.json', 'sub\\outside.json', 'CON.json', 'trailing./file.json']) {
  test('reject manifest path alias: ' + path, async t => {
    const f = await fixture(t); f.m.files[0].path = path; await writeFile(f.manifestPath, JSON.stringify(f.m));
    assert.equal((await verifyEvidencePack(f.manifestPath)).accepted, false);
  });
}

test('junction/reparse ancestor cannot redirect a bound evidence path', async t => {
  const f = await fixture(t), outside = join(f.dir, 'outside'); await mkdir(outside);
  await writeFile(join(outside, 'candidate.json'), JSON.stringify(f.data.get('candidate')));
  await symlink(outside, join(f.root, 'redirect'), process.platform === 'win32' ? 'junction' : 'dir');
  f.m.files[0].path = 'redirect/candidate.json'; await writeFile(f.manifestPath, JSON.stringify(f.m));
  assert.deepEqual((await verifyEvidencePack(f.manifestPath)).errors, ['REPARSE_REJECTED']);
});

test('summary JSON and Markdown never echo sensitive raw values, paths or arbitrary text', async t => {
  const f = await fixture(t), secret = 'SECRET-DO-NOT-ECHO [x](https://sensitive.invalid)';
  f.data.get('deny-0').rawError = secret; f.m.comment = secret; f.data.get('candidate').comment = secret; await f.flush();
  const result = await verifyEvidencePack(f.manifestPath); assert.equal(result.accepted, true);
  const text = JSON.stringify(result) + renderEvidenceSummary(result);
  for (const value of [secret, f.m.installRoot, f.m.runRoot, 'example.invalid', 'SYNTHETIC']) assert.equal(text.includes(value), false);
});

test('CLI renders safe new files and refuses to overwrite an existing report', async t => {
  const f = await fixture(t), output = join(f.dir, 'summary');
  const cli = 'tools/wb08/c03/verify-evidence-pack.mjs';
  execFileSync(process.execPath, [cli, f.manifestPath, output], { stdio: 'ignore' });
  assert.equal(JSON.parse(await readFile(output + '.json', 'utf8')).accepted, true);
  assert.match(await readFile(output + '.md', 'utf8'), /KNOWN_LIMITATION_ORIGINAL_REQUIREMENT_UNMET/u);
  assert.throws(() => execFileSync(process.execPath, [cli, f.manifestPath, output], { stdio: 'ignore' }), { status: 1 });
});

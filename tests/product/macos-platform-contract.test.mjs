import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildMacOSAppBundle, MACOS_BUNDLE_ID, MACOS_BUNDLE_NAME, renderInfoPlist, verifyMacOSAppBundle,
} from '../../tools/macos/build-macos-app.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const source = name => readFileSync(join(root, name), 'utf8');
const helpers = ['PathBroker', 'SidecarHost', 'MineruHost', 'SecretPrompt'];
const product = '材料脱敏助手';
const manifestPath = 'Contents/Resources/macos-manifest.json';
const temp = t => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'macos-contract-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

// Use an independent XML parser, with no network DTD lookup or npm dependencies.
function parsePlist(xml) {
  const ps = [
    '$ErrorActionPreference = "Stop"',
    '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)',
    '$doc = New-Object System.Xml.XmlDocument',
    '$doc.XmlResolver = $null',
    '$doc.Load([Console]::OpenStandardInput())',
    'if ($doc.DocumentElement.Name -ne "plist") {throw "invalid plist"}',
    '$dict = @{}',
    'foreach ($key in $doc.SelectNodes("/plist/dict/key")) {',
    '  $value = $key.NextSibling',
    '  if ($null -eq $value -or $dict.ContainsKey($key.InnerText)) {throw "invalid dictionary"}',
    '  $dict[$key.InnerText] = switch ($value.Name) {',
    '    "true" {$true} "false" {$false} "string" {$value.InnerText}',
    '    "dict" {$ats = $value.SelectSingleNode("key[.=\'NSAllowsArbitraryLoads\']/following-sibling::*[1]"); if ($ats.Name -notin "true","false") {throw "invalid ATS"}; @{NSAllowsArbitraryLoads = $ats.Name -eq "true"}}',
    '    default { throw "invalid plist value" }',
    '  }',
    '}',
    'ConvertTo-Json $dict -Compress',
  ].join('\n');
  let parser;
  if (process.platform === 'win32') {
    parser = ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps]];
  } else if (process.platform === 'darwin') {
    parser = ['/usr/bin/plutil', ['-convert', 'json', '-o', '-', '--', '-']];
  } else {
    parser = ['python3', ['-c', 'import json,plistlib,sys; print(json.dumps(plistlib.load(sys.stdin.buffer)))']];
  }
  const result = spawnSync(...parser, { input: xml, encoding: 'utf8', windowsHide: true });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('Info.plist is well-formed XML with the Finder launch and transport settings', () => {
  const plist = parsePlist(renderInfoPlist({ appVersion: '1.2.3', arch: 'arm64', hasIcon: true }));
  assert.equal(MACOS_BUNDLE_ID, 'com.caseredactor.legal-desensitizer');
  assert.equal(plist.CFBundleIdentifier, MACOS_BUNDLE_ID);
  assert.equal(plist.CFBundleIconFile, 'AppIcon');
  for (const key of ['CFBundleName', 'CFBundleDisplayName', 'CFBundleExecutable']) assert.equal(plist[key], product);
  assert.equal(plist.CFBundleVersion, '1.2.3');
  assert.equal(plist.CFBundleShortVersionString, '1.2.3');
  assert.equal(plist.LSMinimumSystemVersion, '13.0');
  assert.equal(plist.NSHighResolutionCapable, true);
  assert.equal(plist.NSAppTransportSecurity.NSAllowsArbitraryLoads, false);
  assert.throws(() => renderInfoPlist({ appVersion: '1<&', arch: 'arm64' }));
});

test('two relocated synthetic bundles have identical inventories and detect equal-size edits', t => {
  const dir = temp(t);
  const [a, b] = ['第一次 构建', 'second'].map(name =>
    buildMacOSAppBundle({ rootDir: root, outDir: join(dir, name), arch: 'arm64', synthetic: true }));
  assert.equal(MACOS_BUNDLE_NAME, product + '.app');
  assert.equal(basename(a), MACOS_BUNDLE_NAME);
  assert.deepEqual(readFileSync(join(a, manifestPath)), readFileSync(join(b, manifestPath)));
  const manifest = verifyMacOSAppBundle(a);
  assert.equal(manifest.synthetic, true);
  assert.equal(manifest.fileCount, manifest.files.length);
  assert.equal(manifest.totalBytes, manifest.files.reduce((sum, f) => sum + f.bytes, 0));
  const names = manifest.files.map(f => f.path);
  assert.deepEqual(names, names.toSorted((x, y) => Buffer.compare(Buffer.from(x), Buffer.from(y))));
  assert.equal(new Set(names).size, names.length);
  for (const f of manifest.files) {
    assert.doesNotMatch(f.path, /(?:^\/|\\|:|(?:^|\/)\.\.(?:\/|$))/u);
    const bytes = readFileSync(join(a, f.path));  // synthetic inputs contain only regular files
    assert.equal(bytes.length, f.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), f.sha256);
  }
  const app = 'Contents/Resources/app/';
  const pkgPath = join(b, app, 'package.json');
  const pkgBytes = readFileSync(pkgPath);
  const pkg = JSON.parse(pkgBytes);
  assert.equal(pkg.productName, product);
  for (const productName of [undefined, '错误名称']) {
    writeFileSync(pkgPath, JSON.stringify({ ...pkg, productName }));
    assert.throws(() => verifyMacOSAppBundle(b), /Electron productName/u);
  }
  writeFileSync(pkgPath, pkgBytes);
  for (const path of ['desktop/assets/app-icon.png', 'desktop/assets/app-icon.ico']) {
    assert.ok(names.includes(app + path));
    assert.deepEqual(readFileSync(join(a, app, path)), readFileSync(join(root, path)));
  }
  assert.ok(!names.includes('Contents/Resources/AppIcon.icns'));
  const plist = parsePlist(readFileSync(join(a, 'Contents/Info.plist'), 'utf8'));
  assert.equal(plist.CFBundleIconFile, undefined);
  assert.equal(plist.NSHumanReadableCopyright, '© 金桥百信（深圳）律师事务所 李金海');
  for (const path of ['Contents/Info.plist', 'Contents/MacOS/' + product,
    app + 'THIRD-PARTY-NOTICES.md', app + 'package.json', app + 'node_modules/zod/package.json',
    app + '.runtime/python/bin/python3', ...helpers.map(h => app + 'out/native/macos/' + h)]) {
    assert.ok(names.includes(path), path);
  }
  const member = join(b, app, 'out/main/index.js');
  const original = readFileSync(member);
  const altered = Buffer.from(original);
  altered[0] ^= 1;
  writeFileSync(member, altered);
  assert.throws(() => verifyMacOSAppBundle(b));
  writeFileSync(member, original);
  verifyMacOSAppBundle(b);
  writeFileSync(join(b, 'unexpected'), '');
  assert.throws(() => verifyMacOSAppBundle(b));
  rmSync(join(b, 'unexpected'));
  rmSync(member);
  assert.throws(() => verifyMacOSAppBundle(b));
  const real = spawnSync(process.execPath, [join(root, 'tools/macos/build-macos-app.mjs'), '--verify', a,
    '--require-real'], { encoding: 'utf8' });
  assert.ifError(real.error);
  assert.notEqual(real.status, 0, 'DMG input check must reject a synthetic bundle');
});

test('broker binds descriptor-relative paths, identity and operation codes to the Electron contract', () => {
  const broker = source('desktop/native/macos/PathBroker.swift');
  for (const pattern of [/\bO_NOFOLLOW\b/u, /\bopenat\(/u, /\bfstat\(/u, /%08x:%016llx/u,
    /\bflock\(/u, /\brenameatx_np\(/u]) assert.match(broker, pattern);
  const ts = source('desktop/electron/paths/native-broker.ts');
  const codes = sourceCodes => [...new Set([...sourceCodes.matchAll(/["'](PATH_[A-Z_]+)["']/gu)].map(m => m[1]))].sort();
  assert.deepEqual(codes(broker), codes(ts.match(/const pathCodes\s*=\s*\[[^\]]+\]/u)[0]));
  const operations = ['inspect', 'list-names', 'held-stats', 'ensure-dir', 'read-file', 'write-atomic',
    'append-verified', 'remove', 'lock', 'unlock', 'hold-file', 'release-lease', 'copy-publication', 'set-readonly',
    ...[...ts.matchAll(/this\.request\('([a-z-]+)'/gu)].map(m => m[1])];
  for (const operation of new Set(operations)) assert.ok(broker.includes('"' + operation + '"'), operation);
});

test('host uses bounded binary secret frames and process-group cleanup; prompt outputs metadata only', () => {
  const host = source('desktop/native/macos/SidecarHost.swift');
  assert.ok(host.includes('(allow file-read-data (literal "/"))'));
  assert.doesNotMatch(host, /\(allow file-read(?:\*|-data) \(subpath "\/"\)\)/u);
  for (const pattern of [/SEN1/u, /darwin-sandbox-/u, /(?:bigEndian|<<\s*8)/u,
    /\/usr\/bin\/sandbox-exec/u, /deny network\*/u, /POSIX_SPAWN_SETPGROUP|\bsetpgid\(/u,
    /SIGKILL/u, /\bwaitpid\(/u, /"prepared"/u, /"started"/u, /"treeReaped"/u, /"runtimeAclRemoved"/u,
    /"profileDeleted"/u]) assert.match(host, pattern);
  const prompt = source('desktop/native/macos/SecretPrompt.swift');
  for (const pattern of [/NSApplication/u, /NSAlert/u, /NSSecureTextField/u, /材料脱敏助手 · 案件口令/u,
    /secretFD:\s*Int32\s*=\s*3/u, /\.bigEndian/u, /writeAll\(secretFD,/u,
    /memset_s\(/u, /"CANCELLED"[^\n]*\n\s*return 3/u]) assert.match(prompt, pattern);
  const lines = prompt.split(/\r?\n/u).map(line => line.trim()).filter(line => /\bprint\(/u.test(line));
  assert.deepEqual(lines, ['print(#"{"ok":false,"code":"CANCELLED"}"#)',
    'print(#"{"ok":true,"bytes":\\#(length)}"#)']);
  assert.doesNotMatch(prompt, /\b(?:NSLog|debugPrint|fputs|printf|puts)\s*\(|standardOutput|STDOUT_FILENO|(?:write|writeAll)\(\s*1\s*,/u);
});

test('build scripts compile every helper, verify locked offline inputs and create a verified DMG', () => {
  const native = source('tools/macos/build-macos-native.sh');
  for (const term of ['swiftc -O', 'lipo -create', '-verify_arch', 'file -b', ...helpers]) assert.ok(native.includes(term), term);
  const runtime = source('tools/macos/prepare-macos-python.sh');
  for (const term of ['--no-index', '--only-binary=:all:', 'deny network*', 'runtime-lock.json', 'modelRevision',
    'PP-OCRv6_small_det', 'PP-OCRv6_small_rec', 'PP-LCNet_x1_0_textline_ori', 'record["sha256"]']) assert.ok(runtime.includes(term), term);
  const dmg = source('tools/macos/build-macos-dmg.sh');
  for (const term of ["name='材料脱敏助手'", '--require-real', 'ln -s /Applications', 'hdiutil create -volname "$name" -format UDZO',
    'hdiutil verify', 'shasum -a 256']) assert.ok(dmg.includes(term), term);
});

test('Electron darwin branch resolves POSIX paths and strips inherited developer variables', {
  skip: !existsSync(join(root, 'desktop/electron/platform.ts')) && 'Electron platform module not present',
}, async () => {
  const platform = await import('../../desktop/electron/platform.ts');
  const home = '/Users/测试 A';
  const install = '/Applications/材料脱敏助手.app/Contents/Resources/app';
  const env = { HOME: home, NODE_OPTIONS: 'unused', PYTHONPATH: '/outside', DYLD_INSERT_LIBRARIES: '/outside' };
  assert.equal(platform.resolveWorkspaceStoreRoot({ platform: 'darwin', env }), home + '/Library/Application Support/CaseRedactor/workspaces');
  for (const name of helpers) assert.equal(platform.resolveNativeBinary(install, name, 'darwin'), install + '/out/native/macos/' + name);
  assert.equal(platform.resolvePythonBinary(install, 'darwin'), install + '/.runtime/python/bin/python3');
  const child = platform.resolveMinimalChildEnv('darwin', env);
  assert.equal(child.PYTHONNOUSERSITE, '1');
  for (const key of ['NODE_OPTIONS', 'PYTHONPATH', 'DYLD_INSERT_LIBRARIES']) assert.ok(!(key in child));
});

test('built PathBroker on macOS checks symlinks, conditional appends and held files', {
  skip: process.platform !== 'darwin' && 'requires compiled macOS helpers',
}, async t => {
  const dir = temp(t);
  const file = join(dir, '案件.txt');
  writeFileSync(file, 'test');
  symlinkSync(file, join(dir, 'link'));
  const stat = statSync(file, { bigint: true });
  const identity = BigInt.asUintN(32, stat.dev).toString(16).padStart(8, '0') + ':' + stat.ino.toString(16).padStart(16, '0');
  const requests = [
    { op: 'inspect', path: file }, { op: 'read', path: file, identity, maxBytes: 4 },
    { op: 'inspect', path: join(dir, 'link') },
  ].map(req => ({ ...req, id: randomUUID() }));
  const run = spawnSync(join(root, 'out/native/macos/PathBroker'), [], {
    input: requests.map(req => JSON.stringify(req)).join('\n') + '\n', encoding: 'utf8', timeout: 10000,
  });
  assert.ifError(run.error);
  assert.equal(run.status, 0, run.stderr);
  const replies = run.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(replies.map(r => r.id), requests.map(r => r.id));
  assert.deepEqual(replies[0].result, { identity, directory: false, readonly: false, bytes: 4 });
  assert.deepEqual(replies[1].result, { data: Buffer.from('test').toString('base64') });
  assert.deepEqual(replies[2], { id: requests[2].id, ok: false, code: 'PATH_LINK' });
  const { NativePathBroker } = await import('../../desktop/electron/paths/native-broker.ts');
  const broker = new NativePathBroker();
  try {
    // The legacy TXT scan binds both inspect and read to the imported file itself.
    const fileAnchor = { anchor: file, anchorIdentity: identity };
    assert.equal((await broker.inspect(file, fileAnchor)).identity, identity);
    assert.deepEqual(await broker.read(file, { ...fileAnchor, identity }), Buffer.from('test'));
    await assert.rejects(broker.read(file, { ...fileAnchor, anchorIdentity: '00000000:0000000000000000' }),
      { code: 'PATH_CHANGED' });
    const anchor = { anchor: dir, anchorIdentity: (await broker.inspect(dir)).identity };
    const newPath = join(dir, '新件');
    const bytes = Buffer.from('A\r\n');
    const sha = input => createHash('sha256').update(input).digest('hex');
    await broker.atomicWrite(newPath, bytes, { ...anchor, mode: 'create' });
    const created = await broker.inspect(newPath, anchor);
    const cas = { ...anchor, identity: created.identity, expectedBytes: bytes.length, expectedDigest: sha('A\n') };
    await broker.append(newPath, Buffer.from('B'), cas);
    await assert.rejects(broker.append(newPath, Buffer.from('C'), cas), { code: 'PATH_CHANGED' });
    const held = await broker.holdFile(newPath, { ...anchor, identity: created.identity,
      expectedBytes: 4, expectedSha256: sha('A\r\nB') });
    assert.deepEqual(await broker.readHeldFile(held.leaseId), Buffer.from('A\r\nB'));
    assert.equal((await broker.heldStats()).leases, 1);
    await broker.releaseHeld(held.leaseId);
    assert.equal((await broker.heldStats()).leases, 0);
    await broker.remove(newPath, { ...anchor, identity: created.identity });
    assert.equal(existsSync(newPath), false);
  } finally { await broker.close(); }
});

test('macOS scans an imported TXT through the native case channel and reads the committed receipt', {
  skip: process.platform !== 'darwin' && 'requires macOS helpers and offline Python',
  timeout: 120000,
}, async t => {
  const { WorkspaceStore } = await import('../../desktop/electron/workspace/workspace-store.ts');
  const { nativeCaseChannel } = await import('../../desktop/electron/case/register.ts');
  const { importSelected } = await import('../../desktop/electron/import/import-store.ts');
  const { sensitiveCategoryCatalog } = await import('../../desktop/shared/sensitive-contract.ts');
  const dir = temp(t), publish = join(dir, '发布'), source = join(dir, '合成材料.txt');
  mkdirSync(publish, { mode: 0o700 });
  writeFileSync(source, '联系电话：13800138000。', { mode: 0o600 });
  const store = new WorkspaceStore(join(dir, '工作区'), '1.0.0');
  const trace = [];
  const { session, controller } = nativeCaseChannel(store, { installRoot: root,
    recoveryRoot: join(dir, 'recovery'), scanTimeoutMs: 60000,
    onScanDiagnostic: (origin, { phase, outcome, code, exitCode }) => trace.push({ origin, phase, outcome, code, exitCode }) });
  try {
    const { workspaceId } = await store.create(publish, '合成文本扫描');
    assert.equal((await session.switchTo(workspaceId, { prepare: id => controller.refresh(id) })).ok, true);
    const imported = await importSelected(store, workspaceId, [source]);
    assert.equal(imported.lastBatch.accepted, 1);
    const materialId = imported.documents[0].materialId;
    const call = async (action, fields = {}) => {
      const reply = await controller.handle({ protocolVersion: 1, requestId: randomUUID(), workspaceId, action,
        ...fields }, () => true);
      assert.equal(reply.ok, true, JSON.stringify({ action, code: reply.error?.code, trace }));
      return reply.result;
    };
    const current = await call('policy.get');
    const policy = await call('policy.set', { expectedPolicyDigest: current.policyDigest, clientToken: randomUUID(),
      policy: { policyVersion: sensitiveCategoryCatalog.policyVersion, enabled: ['phone'] } });
    await call('scan.run', { policyDigest: policy.policyDigest, materialIds: [materialId],
      clientToken: randomUUID(), timeoutMs: 60000 });
    const saved = await call('scan.receipt');
    assert.equal(saved.stale, false);
    assert.equal(saved.receipt.documents[0].documentId, materialId);
    assert.equal(saved.receipt.documents[0].findings.length, 1);
    for (const phase of ['main-scan-input', 'main-grant', 'main-bind-output', 'started', 'exited', 'final']) {
      assert.ok(trace.some(event => event.phase === phase && event.outcome === 'passed'), phase);
    }
  } finally { assert.equal(await session.reclaimAll(), true); }
});

test('real macOS SidecarHost returns core.status and reaps its worker before cleanup', {
  skip: process.platform !== 'darwin' && 'requires macOS helpers and offline Python',
  timeout: 30000,
}, async t => {
  const { NativeHostTransport } = await import('../../desktop/electron/sidecar/host-transport.ts');
  const { superviseConversation } = await import('../../desktop/electron/sidecar/supervisor.ts');
  const dir = temp(t);
  const host = new NativeHostTransport(root);
  t.after(() => host.terminate(true));
  const input = { protocolVersion: 1, type: 'request', jobId: randomUUID(), caseId: randomUUID(),
    requestId: randomUUID(), method: 'core.status', params: {}, timeoutMs: 10000 };
  const events = [];
  const stages = [];
  host.on('message', frame => { if (frame.type === 'host') events.push(frame); });
  const task = superviseConversation(host, input, { signal: t.signal, workingDirectory: dir,
    onDiagnostic: (source, { phase, outcome, code, exitCode, stderrBytes }) => {
      stages.push({ source, phase, outcome, code, exitCode, stderrBytes });
    },
    onPrepared: async () => {}, onExited: async () => {}, prepareTimeoutMs: 10000, cleanupTimeoutMs: 10000 });
  host.send({ protocolVersion: 1, type: 'host.prepare', jobId: input.jobId, installRoot: root, recoveryRoot: dir });
  const reply = await task.catch(error => {
    t.diagnostic(JSON.stringify({ stages, events: events.map(({ event, code, exitCode, stderrBytes }) =>
      ({ event, code, exitCode, stderrBytes })) }));
    throw error;
  });
  assert.deepEqual(reply.result, { core: 'ready' });
  assert.deepEqual(events.map(e => e.event), ['prepared', 'started', 'exited', 'cleaned']);
  assert.match(events[0].sid, /^darwin-sandbox-[a-f0-9]{16,64}$/u);
  assert.equal(events[2].treeReaped, true);
  assert.throws(() => process.kill(-events[1].pid, 0), { code: 'ESRCH' });
  assert.equal(events[2].exitCode, 0);
  assert.equal(events[2].stderrBytes, 0);
  assert.equal(events[3].runtimeAclRemoved && events[3].profileDeleted, true);
  assert.deepEqual(readdirSync(dir), []);
});

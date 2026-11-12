import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readCentralDirectory, readEntry } from '../../tools/portable/zip-read.mjs';

const builderUrl = new URL('../../tools/wb08/build-readonly-r2-audit-kit.mjs', import.meta.url);
const builderPath = fileURLToPath(builderUrl);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const expectedNames = ['01-run.cmd', 'run-audit.ps1', 'audit-installed-r2.ps1', 'trusted-r2-manifest.json', 'config.json', '使用说明.txt', 'kit-manifest.json'].sort();
const kitRootName = 'WB08-ReadOnly-R2-Audit';
const shells = process.platform === 'win32' ? ['powershell.exe', 'pwsh.exe'] : [];

function syntheticApp(root) {
  const appRoot = join(root, '合成源 & 100% ! 目录');
  mkdirSync(appRoot);
  const payload = Buffer.from('controlled fixture only\n');
  writeFileSync(join(appRoot, '虚构材料.txt'), payload);
  const manifest = {
    schemaVersion: 1, task: 'T09.3', product: '法律文书脱敏助手', appVersion: '0.0.0-test', profile: 'full',
    archiveRoot: '法律文书脱敏助手-便携版', declaredEntries: 2, declaredBytes: 0,
    runtime: { electron: 'test', python: 'test' }, selfDigestExcluded: '便携清单.json', exclusions: [],
    entries: [{ path: '虚构材料.txt', role: 'application', bytes: payload.length, sha256: sha(payload) }],
  };
  let raw;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    raw = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
    if (manifest.declaredBytes === raw.length + payload.length) break;
    manifest.declaredBytes = raw.length + payload.length;
  }
  assert.equal(manifest.declaredBytes, raw.length + payload.length);
  writeFileSync(join(appRoot, '便携清单.json'), raw);
  return { appRoot, manifestBytes: raw, expectedManifestSha256: sha(raw) };
}

function extractKit(zipPath, folder) {
  mkdirSync(folder, { recursive: true });
  for (const entry of readCentralDirectory(zipPath)) {
    assert.ok(entry.name.startsWith(kitRootName + '/'));
    const name = entry.name.slice(kitRootName.length + 1);
    assert.ok(expectedNames.includes(name), name);
    writeFileSync(join(folder, name), readEntry(zipPath, entry.name).data);
  }
}

function snapshot(folder) {
  return readdirSync(folder).sort().flatMap(name => {
    const path = join(folder, name);
    const info = lstatSync(path);
    if (info.isSymbolicLink()) return [[name, 'link']];
    return info.isDirectory() ? [[name, 'directory'], ...snapshot(path).map(row => [name + '/' + row[0], ...row.slice(1)])] : [[name, info.size, info.mtimeMs, sha(readFileSync(path))]];
  });
}

function shortPath(path) {
  const command = `[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $fso=New-Object -ComObject Scripting.FileSystemObject; $fso.GetFolder('${path.replaceAll("'", "''")}').ShortPath`;
  const run = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true });
  assert.equal(run.status, 0, run.stderr);
  const result = run.stdout.trim();
  assert.notEqual(result.toLowerCase(), path.toLowerCase(), 'fixture volume must expose a real 8.3 alias');
  return result;
}

async function withSubst(folder, action) {
  let drive;
  for (const letter of ['Z', 'Y', 'X', 'W', 'V', 'U']) {
    const candidate = `${letter}:`;
    if (spawnSync('subst.exe', [candidate, folder], { encoding: 'utf8', windowsHide: true }).status === 0) { drive = candidate; break; }
  }
  assert.ok(drive, 'an unused temporary SUBST drive is required');
  try { return await action(drive + '\\'); } finally {
    const listing = spawnSync('subst.exe', [], { encoding: 'utf8', windowsHide: true });
    assert.equal(listing.status, 0);
    assert.ok(listing.stdout.toLowerCase().includes(`${drive}\\: => ${folder}`.toLowerCase()), 'only remove this test-owned drive mapping');
    assert.equal(spawnSync('subst.exe', [drive, '/d'], { encoding: 'utf8', windowsHide: true }).status, 0);
  }
}

async function fixture(testContext, action) {
  const folder = mkdtempSync(join(tmpdir(), 'wb08-task2-kit-'));
  testContext.after(() => {
    assert.ok(resolve(folder).startsWith(resolve(tmpdir()) + sep + 'wb08-task2-kit-'));
    rmSync(folder, { recursive: true });
  });
  const api = await import(builderUrl);
  await action(folder, api);
}

function runPs(shell, kit) {
  const run = spawnSync(shell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(kit, 'run-audit.ps1')], {
    encoding: 'utf8', timeout: 30_000, windowsHide: true,
  });
  assert.ifError(run.error);
  assert.equal(run.signal, null);
  return run;
}

function reports(kit) {
  const results = join(kit, 'results');
  return existsSync(results) ? readdirSync(results).map(name => JSON.parse(readFileSync(join(results, name, 'report.json'), 'utf8').replace(/^\uFEFF/u, ''))) : [];
}

test('WB08 read-only R2 audit kit has a separate build tool with a fixed trust anchor', async () => {
  assert.ok(existsSync(builderPath), 'Missing dedicated read-only kit builder');
  const builder = await import(builderUrl);
  assert.equal(builder.TRUSTED_R2.manifestSha256, '1bfd4497edeaf5e56acc6f7586f0191152dfab221ef7cb064f2fa4f6da90380b');
  assert.equal(typeof builder.buildReadonlyR2AuditKit, 'function');
  assert.equal(typeof builder.buildFixtureAuditKit, 'function');
});

test('official CLI builds a reviewable ZIP when invoked through the active checkout path', async t => {
  await fixture(t, async folder => {
    const invocationPath = join(process.cwd(), 'tools/wb08/build-readonly-r2-audit-kit.mjs');
    const output = join(folder, 'cli-build');
    const run = spawnSync(process.execPath, [existsSync(invocationPath) ? invocationPath : builderPath, '--output', output], {
      encoding: 'utf8', timeout: 30_000, windowsHide: true,
    });
    assert.ifError(run.error);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.ok(existsSync(join(output, 'WB08-只读版本核对-20261112.zip')), 'CLI returned success without creating the ZIP');
    const receipt = JSON.parse(run.stdout);
    assert.equal(receipt.manifest.sha256, '1bfd4497edeaf5e56acc6f7586f0191152dfab221ef7cb064f2fa4f6da90380b');
    assert.equal(receipt.verifiedMembers.length, 7);
  });
});

test('official kit takes the original Git ZIP bytes and independently verifies every allowed member', async t => {
  await fixture(t, async (folder, api) => {
    const build = await api.buildReadonlyR2AuditKit({ outputDirectory: join(folder, 'official') });
    assert.equal(build.manifest.sha256, api.TRUSTED_R2.manifestSha256);
    assert.equal(build.manifest.bytes, 7_231_783);
    assert.equal(build.manifest.rows, 30_452);
    assert.equal(build.manifest.totalEntries, 30_453);
    assert.equal(build.manifest.totalBytes, 3_851_285_760);
    assert.equal(build.sourceZip.sha256, '971bda47cc35f6e10953a0d804a98db65327ec453df5fde841ea76ba398e7d8d');
    assert.equal(build.sourceZip.bytes, 2_176_439);
    assert.equal(build.sourceZip.verifiedMembers, 18);
    const entries = readCentralDirectory(build.zipPath);
    assert.deepEqual(entries.map(entry => entry.name).sort(), expectedNames.map(name => kitRootName + '/' + name).sort());
    const manifest = JSON.parse(readEntry(build.zipPath, kitRootName + '/kit-manifest.json').data.toString('utf8'));
    assert.equal(manifest.testFixture, false);
    assert.equal(manifest.members.length, expectedNames.length - 1);
    for (const entry of entries) {
      const actual = readEntry(build.zipPath, entry.name);
      assert.equal(actual.crcAgrees, true, entry.name);
      assert.equal(actual.sizeAgrees, true, entry.name);
      assert.equal(actual.sha256, sha(actual.data), entry.name);
      if (!entry.name.endsWith('/kit-manifest.json')) {
        const pin = manifest.members.find(member => member.path === entry.name.slice(kitRootName.length + 1));
        assert.equal(pin.sha256, actual.sha256, entry.name);
        assert.equal(pin.bytes, actual.bytes, entry.name);
      }
    }
    const config = JSON.parse(readEntry(build.zipPath, kitRootName + '/config.json').data.toString('utf8'));
    assert.equal(config.AppRoot, 'C:\\Users\\T\\Desktop\\WB08验收-20261102\\WB08-干净机交接-20261102\\软件\\法律文书脱敏助手-便携版');
    const instructions = readEntry(build.zipPath, kitRootName + '/使用说明.txt').data.toString('utf8');
    assert.match(instructions, /退出码 1：发现缺失、多余、变化、不可读等差异/u);
    assert.match(instructions, /退出码 2：路径安全、重解析或输入条件不满足，拒绝核对/u);
    assert.doesNotMatch(instructions, /退出码 1：[^\r\n]*重解析/u);
    const launcher = readEntry(build.zipPath, kitRootName + '/run-audit.ps1').data;
    assert.deepEqual([...launcher.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.ok([...launcher.subarray(3)].every(byte => byte < 128));
    assert.ok(launcher.toString('utf8').includes(api.TRUSTED_R2.manifestSha256));
    const core = readEntry(build.zipPath, kitRootName + '/audit-installed-r2.ps1').data;
    assert.deepEqual([...core.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.equal(sha(core), sha(readFileSync(fileURLToPath(new URL('../../tools/wb08/audit-installed-r2.ps1', import.meta.url)))));
    const cmd = readEntry(build.zipPath, kitRootName + '/01-run.cmd').data.toString('ascii');
    assert.match(cmd, /setlocal DisableDelayedExpansion/iu);
    assert.match(cmd, /%SystemRoot%\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe/u);
    assert.match(cmd, /-NoProfile/u);
    assert.ok(cmd.indexOf('set "auditExit=%errorlevel%"') < cmd.indexOf('pause'));
    assert.match(cmd, /exit \/b %auditExit%/u);
    assert.equal(sha(readFileSync(build.zipPath)), build.sha256);
    assert.equal(readFileSync(build.zipPath + '.sha256.txt', 'utf8'), `${build.sha256}  WB08-只读版本核对-20261112.zip\r\n`);
    const second = await api.buildReadonlyR2AuditKit({ outputDirectory: join(folder, 'repeated') });
    assert.equal(second.sha256, build.sha256, 'identical inputs must reproduce identical archive bytes');
  });
});

for (const shell of shells) {
  for (const direction of ['app-subst-kit-real', 'app-real-kit-subst']) {
    test(`${shell} launcher physical identity rejects ${direction} before executing source tools`, async t => {
      await fixture(t, async (folder, api) => withSubst(folder, async drive => {
        const source = syntheticApp(folder);
        const build = await api.buildFixtureAuditKit({ ...source, outputDirectory: join(folder, 'build') });
        const kit = join(source.appRoot, 'Toolkit Long Directory');
        extractKit(build.zipPath, kit);
        const marker = join(folder, 'source-core-executed.txt');
        writeFileSync(join(kit, 'audit-installed-r2.ps1'), Buffer.from(`\uFEFFSet-Content -LiteralPath '${marker.replaceAll("'", "''")}' -Value 'executed'\r\nexit 0\r\n`, 'utf8'));
        const aliasApp = join(drive, basename(source.appRoot));
        writeFileSync(join(kit, 'config.json'), JSON.stringify({ AppRoot: direction === 'app-subst-kit-real' ? aliasApp : source.appRoot }));
        const original = snapshot(source.appRoot);
        const run = runPs(shell, direction === 'app-real-kit-subst' ? join(aliasApp, 'Toolkit Long Directory') : kit);
        assert.equal(run.status, 2, run.stdout + run.stderr);
        assert.match(run.stdout, /TOOLKIT_AND_APPROOT_OVERLAP/u, run.stdout + run.stderr);
        assert.equal(existsSync(marker), false, 'a toolkit physically inside source must never invoke its core');
        assert.deepEqual(snapshot(source.appRoot), original);
        assert.equal(existsSync(join(kit, 'results')), false);
      }));
    });
  }

  for (const direction of ['app-short-kit-long', 'app-long-kit-short', 'app-ancestor-short']) {
    test(`${shell} launcher physical identity rejects 8.3 ${direction} before executing source tools`, async t => {
      await fixture(t, async (folder, api) => {
        const source = syntheticApp(folder);
        const build = await api.buildFixtureAuditKit({ ...source, outputDirectory: join(folder, 'build') });
        const kit = join(source.appRoot, 'Toolkit Long Directory');
        extractKit(build.zipPath, kit);
        const marker = join(folder, 'source-core-executed.txt');
        writeFileSync(join(kit, 'audit-installed-r2.ps1'), Buffer.from(`\uFEFFSet-Content -LiteralPath '${marker.replaceAll("'", "''")}' -Value 'executed'\r\nexit 0\r\n`, 'utf8'));
        const target = direction === 'app-ancestor-short' ? folder : source.appRoot;
        writeFileSync(join(kit, 'config.json'), JSON.stringify({ AppRoot: direction === 'app-long-kit-short' ? target : shortPath(target) }));
        const original = snapshot(source.appRoot);
        const run = runPs(shell, direction === 'app-long-kit-short' ? shortPath(kit) : kit);
        assert.equal(run.status, 2, run.stdout + run.stderr);
        assert.match(run.stdout, /TOOLKIT_AND_APPROOT_OVERLAP/u, run.stdout + run.stderr);
        assert.equal(existsSync(marker), false, 'a toolkit physically inside source must never invoke its core');
        assert.deepEqual(snapshot(source.appRoot), original);
        assert.equal(existsSync(join(kit, 'results')), false);
      });
    });
  }

  test(`${shell} real launcher reads only synthetic data, creates unique reports and propagates differences/rejection`, async t => {
    await fixture(t, async (folder, api) => {
      const source = syntheticApp(folder);
      const build = await api.buildFixtureAuditKit({ ...source, outputDirectory: join(folder, 'build') });
      const kit = join(folder, '核对 & 100% ! 工具');
      extractKit(build.zipPath, kit);
      const original = snapshot(source.appRoot);
      let run = runPs(shell, kit);
      assert.equal(run.status, 0, run.stdout + run.stderr);
      assert.equal(reports(kit)[0].status, 'PASS');
      assert.deepEqual(snapshot(source.appRoot), original);
      run = runPs(shell, kit);
      assert.equal(run.status, 0, run.stdout + run.stderr);
      assert.equal(reports(kit).length, 2);
      writeFileSync(join(source.appRoot, '虚构材料.txt'), 'changed');
      const changedSource = snapshot(source.appRoot);
      run = runPs(shell, kit);
      assert.equal(run.status, 1, run.stdout + run.stderr);
      assert.ok(reports(kit).some(report => report.status === 'DIFFERENT'));
      assert.deepEqual(snapshot(source.appRoot), changedSource);
      writeFileSync(join(kit, 'trusted-r2-manifest.json'), '{}');
      run = runPs(shell, kit);
      assert.equal(run.status, 2, run.stdout + run.stderr);
      assert.ok(reports(kit).some(report => report.status === 'REJECTED'));
      assert.deepEqual(snapshot(source.appRoot), changedSource);
    });
  });

  test(`${shell} launcher refuses either containment direction before creating any result directory`, async t => {
    await fixture(t, async (folder, api) => {
      const source = syntheticApp(folder);
      const build = await api.buildFixtureAuditKit({ ...source, outputDirectory: join(folder, 'build') });
      const inside = join(source.appRoot, 'toolkit');
      extractKit(build.zipPath, inside);
      let run = runPs(shell, inside);
      assert.equal(run.status, 2, run.stdout + run.stderr);
      assert.equal(existsSync(join(inside, 'results')), false);
      const outside = join(folder, 'outside');
      extractKit(build.zipPath, outside);
      writeFileSync(join(outside, 'config.json'), JSON.stringify({ AppRoot: folder }));
      run = runPs(shell, outside);
      assert.equal(run.status, 2, run.stdout + run.stderr);
      assert.equal(existsSync(join(outside, 'results')), false);
    });
  });

  test(`${shell} launcher ignores source-directory counterfeit tools and configuration`, async t => {
    await fixture(t, async (folder, api) => {
      const source = syntheticApp(folder);
      const marker = join(folder, 'counterfeit-executed.txt');
      const counterfeit = `Set-Content -LiteralPath '${marker.replaceAll("'", "''")}' -Value 'executed'\r\nexit 0\r\n`;
      writeFileSync(join(source.appRoot, 'audit-installed-r2.ps1'), Buffer.from('\uFEFF' + counterfeit, 'utf8'));
      writeFileSync(join(source.appRoot, 'run-audit.ps1'), Buffer.from('\uFEFF' + counterfeit, 'utf8'));
      writeFileSync(join(source.appRoot, 'config.json'), JSON.stringify({ AppRoot: folder }));
      writeFileSync(join(source.appRoot, 'trusted-r2-manifest.json'), '{}');
      const build = await api.buildFixtureAuditKit({ ...source, outputDirectory: join(folder, 'build') });
      const kit = join(folder, 'trusted-kit');
      extractKit(build.zipPath, kit);
      const original = snapshot(source.appRoot);
      const run = runPs(shell, kit);
      assert.equal(run.status, 1, run.stdout + run.stderr);
      assert.equal(reports(kit)[0].status, 'DIFFERENT');
      assert.equal(existsSync(marker), false);
      assert.deepEqual(snapshot(source.appRoot), original);
    });
  });
}

test('system CMD entry preserves the audit exit code in paths containing Chinese, spaces and shell metacharacters', { skip: process.platform !== 'win32' }, async t => {
  await fixture(t, async (folder, api) => {
    const source = syntheticApp(folder);
    const build = await api.buildFixtureAuditKit({ ...source, outputDirectory: join(folder, 'build') });
    const kit = join(folder, '核对 & 100% ! 工具');
    extractKit(build.zipPath, kit);
    writeFileSync(join(source.appRoot, '虚构材料.txt'), 'changed');
    const run = spawnSync(join(process.env.SystemRoot, 'System32', 'cmd.exe'), ['/d', '/s', '/c', '""%WB08_FIXTURE_COMMAND%""'], {
      encoding: 'utf8', timeout: 30_000, windowsHide: true, windowsVerbatimArguments: true,
      input: '\r\n', env: { ...process.env, WB08_FIXTURE_COMMAND: join(kit, '01-run.cmd') },
    });
    assert.ifError(run.error);
    assert.equal(run.signal, null);
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.equal(reports(kit)[0].status, 'DIFFERENT');
  });
});

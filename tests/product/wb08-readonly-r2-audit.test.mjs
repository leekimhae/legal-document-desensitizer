import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const script = resolve(repo, 'tools/wb08/audit-installed-r2.ps1');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const gates = ['functionalAcceptance', 'formalAcceptance', 'cleanEnvironmentVerified', 'distributionAllowed', 'productionReady', 'powerLossTested', 'wb09HandoffReady'];

function shortPath(path) {
  const command = `[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $fso=New-Object -ComObject Scripting.FileSystemObject; $fso.GetFolder('${path.replaceAll("'", "''")}').ShortPath`;
  const run = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true });
  assert.equal(run.status, 0, run.stderr);
  const result = run.stdout.trim();
  assert.notEqual(result.toLowerCase(), path.toLowerCase(), 'fixture volume must expose a real 8.3 alias');
  return result;
}

function withSubst(folder, action) {
  let drive;
  for (const letter of ['Z', 'Y', 'X', 'W', 'V', 'U']) {
    const candidate = `${letter}:`;
    const run = spawnSync('subst.exe', [candidate, folder], { encoding: 'utf8', windowsHide: true });
    if (run.status === 0) { drive = candidate; break; }
  }
  assert.ok(drive, 'an unused temporary SUBST drive is required');
  try { return action(drive + '\\'); } finally {
    const listing = spawnSync('subst.exe', [], { encoding: 'utf8', windowsHide: true });
    assert.equal(listing.status, 0);
    assert.ok(listing.stdout.toLowerCase().includes(`${drive}\\: => ${folder}`.toLowerCase()), 'only remove this test-owned drive mapping');
    assert.equal(spawnSync('subst.exe', [drive, '/d'], { encoding: 'utf8', windowsHide: true }).status, 0);
  }
}

function write(path, contents) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents);
}

function fixture() {
  const home = mkdtempSync(join(tmpdir(), 'wb08-readonly-r2-test-'));
  const app = join(home, '应用 根 & % !');
  const manifest = join(home, 'trusted-r2-manifest.json');
  const output = join(home, 'results', 'new-run');
  mkdirSync(app);
  const files = new Map([
    ['隐藏文件.txt', Buffer.from('synthetic Chinese path fixture\n')],
    ['.runtime/nested/model.bin', Buffer.from([0, 1, 2, 255, 128])],
    ['不可执行.ps1', Buffer.from(`Set-Content -LiteralPath '${join(home, 'EXECUTED').replaceAll("'", "''")}' -Value executed`)],
    ['launch.cmd', Buffer.from('@echo do-not-execute')],
  ]);
  for (const [path, bytes] of files) write(join(app, path), bytes);
  const data = {
    schemaVersion: 1, task: 'T09.3', product: 'synthetic', appVersion: '0.0.0', profile: 'full',
    archiveRoot: basename(app), declaredEntries: files.size + 1, declaredBytes: 0,
    runtime: { electron: 'synthetic', python: 'synthetic' }, selfDigestExcluded: '便携清单.json', exclusions: [],
    entries: [...files].map(([path, bytes]) => ({ path, role: 'synthetic', bytes: bytes.length, sha256: hash(bytes) })),
  };
  const save = () => {
    let raw;
    for (let attempt = 0; attempt < 10; attempt++) {
      raw = Buffer.from(JSON.stringify(data, null, 2));
      const total = data.entries.reduce((sum, row) => sum + row.bytes, 0) + raw.length;
      if (data.declaredBytes === total) break;
      data.declaredBytes = total;
    }
    write(manifest, raw);
    write(join(app, '便携清单.json'), raw);
    return hash(raw);
  };
  const anchor = save();
  return { home, app, manifest, output, data, anchor, save };
}

function snapshot(root) {
  const rows = [];
  const visit = path => {
    const info = lstatSync(path);
    if (info.isSymbolicLink()) { rows.push([relative(root, path), 'link']); return; }
    if (info.isDirectory()) {
      rows.push([relative(root, path), 'directory']);
      for (const name of readdirSync(path).sort()) visit(join(path, name));
    } else {
      rows.push([relative(root, path), info.size, info.mtimeMs, info.mode, hash(readFileSync(path))]);
    }
  };
  visit(root);
  return rows;
}

function invoke(engine, f, { app = f.app, manifest = f.manifest, output = f.output, anchor = f.anchor, lockPath } = {}) {
  let args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script,
    '-AppRoot', app, '-ManifestPath', manifest, '-OutputDirectory', output];
  if (anchor !== null) args.push('-ExpectedManifestSha256', anchor);
  if (lockPath) {
    const quote = text => `'${text.replaceAll("'", "''")}'`;
    const command = `$lock=[IO.File]::Open(${quote(lockPath)},[IO.FileMode]::Open,[IO.FileAccess]::Write,[IO.FileShare]::ReadWrite); & ${quote(script)} -AppRoot ${quote(app)} -ManifestPath ${quote(manifest)} -OutputDirectory ${quote(output)} -ExpectedManifestSha256 ${quote(anchor)}; exit $LASTEXITCODE`;
    args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command];
  }
  const before = snapshot(f.app);
  const reportPath = join(output, 'report.json');
  const preexistingReport = existsSync(reportPath);
  const result = spawnSync(engine, args, { encoding: 'utf8', timeout: 120000, windowsHide: true });
  assert.ifError(result.error);
  const after = snapshot(f.app);
  if (JSON.stringify(after) !== JSON.stringify(before) && existsSync(reportPath)) {
    writeFileSync(resolve(repo, `artifacts/WB-08/readonly-r2-audit-20261112/task1-physical-identity-failed-${engine}-report.json`), readFileSync(reportPath));
  }
  assert.deepEqual(after, before, 'audit must leave every source file byte/mtime/mode unchanged');
  assert.equal(existsSync(join(f.home, 'EXECUTED')), false, 'target scripts must never be executed');
  let report;
  if (!preexistingReport && existsSync(reportPath)) {
    report = JSON.parse(readFileSync(reportPath, 'utf8').replace(/^\uFEFF/, ''));
    assert.deepEqual(Object.keys(report).sort(), ['schemaVersion', 'status', 'appRoot', 'manifest', 'counts', 'missing', 'extra', 'mismatched', 'reparsePoints', 'errors', 'productExecuted', 'gates'].sort());
    assert.equal(report.schemaVersion, 1);
    assert.equal(report.productExecuted, false);
    assert.deepEqual(Object.keys(report.gates).sort(), gates.slice().sort());
    for (const value of Object.values(report.gates)) assert.equal(value, false);
  }
  return { ...result, report };
}

function withFixture(fn) {
  const f = fixture();
  try { return fn(f); } finally {
    const location = resolve(f.home);
    assert.equal(dirname(location), resolve(tmpdir()));
    assert.ok(basename(location).startsWith('wb08-readonly-r2-test-'));
    rmSync(location, { recursive: true });
  }
}

test('read-only R2 auditor is present', () => assert.ok(existsSync(script), 'missing read-only auditor'));

for (const engine of ['powershell.exe', 'pwsh.exe']) {
  for (const direction of ['source-long-output-short', 'source-short-output-long', 'manifest-short']) {
    test(`${engine}: physical identity rejects 8.3 ${direction} before creating new ancestors`, () => withFixture(f => {
      const alias = shortPath(f.app);
      const options = direction === 'manifest-short' ? { manifest: join(alias, '便携清单.json') } : {
        app: direction === 'source-long-output-short' ? f.app : alias,
        output: join(direction === 'source-long-output-short' ? alias : f.app, 'new-parent', 'receipt'),
      };
      const run = invoke(engine, f, options);
      assert.equal(run.status, 2, run.stderr || run.stdout);
      assert.equal(existsSync(join(f.app, 'new-parent')), false);
    }));
  }

  for (const direction of ['source-real-output-subst', 'source-subst-output-real']) {
    test(`${engine}: physical identity rejects ${direction} without writing to source`, () => withFixture(f => withSubst(f.home, drive => {
      const alias = join(drive, basename(f.app));
      const options = {
        app: direction === 'source-real-output-subst' ? f.app : alias,
        output: join(direction === 'source-real-output-subst' ? alias : f.app, 'new-parent', 'receipt'),
      };
      const run = invoke(engine, f, options);
      assert.equal(run.status, 2, run.stderr || run.stdout);
      assert.equal(existsSync(join(f.app, 'new-parent')), false);
    })));
  }

  test(`${engine}: exact complete file identity, Chinese paths, inert scripts and new output parents`, () => withFixture(f => {
    const run = invoke(engine, f);
    assert.equal(run.status, 0, run.stderr || run.stdout);
    assert.equal(run.report.status, 'PASS');
    assert.equal(run.report.appRoot, f.app);
    assert.deepEqual(run.report.manifest, { path: f.manifest, expectedSha256: f.anchor, actualSha256: f.anchor });
    assert.deepEqual(run.report.counts, {
      expectedFiles: 5, actualFiles: 5, matchedFiles: 5,
      expectedBytes: f.data.declaredBytes, actualBytes: f.data.declaredBytes,
    });
    for (const key of ['missing', 'extra', 'mismatched', 'reparsePoints', 'errors']) assert.deepEqual(run.report[key], []);
    assert.ok(!run.stdout.includes('Set-Content'), 'stdout must not expose source contents');
  }));

  for (const kind of ['missing', 'mutated', 'extra', 'self-manifest-mutated', 'hidden-extra']) {
    test(`${engine}: ${kind} fails while retaining a difference receipt and preserving source`, () => withFixture(f => {
      if (kind === 'missing') unlinkSync(join(f.app, '隐藏文件.txt'));
      if (kind === 'mutated') write(join(f.app, '隐藏文件.txt'), 'changed\n');
      if (kind === 'extra') write(join(f.app, 'unexpected.txt'), 'unexpected');
      if (kind === 'self-manifest-mutated') write(join(f.app, '便携清单.json'), '{}');
      if (kind === 'hidden-extra') {
        const hidden = join(f.app, 'hidden-extra.bin'); write(hidden, 'hidden');
        const mark = spawnSync('attrib.exe', ['+h', hidden], { encoding: 'utf8', windowsHide: true });
        assert.equal(mark.status, 0, mark.stderr);
      }
      const run = invoke(engine, f);
      assert.equal(run.status, 1, run.stderr || run.stdout);
      assert.equal(run.report.status, 'DIFFERENT');
      const key = kind === 'missing' ? 'missing' : kind.includes('extra') ? 'extra' : 'mismatched';
      assert.equal(run.report[key].length, 1);
    }));
  }

  test(`${engine}: handles a missing file larger than Int32 without allocating a model`, () => withFixture(f => {
    f.data.entries.push({ path: 'missing-large-model.bin', role: 'synthetic', bytes: 3 * 1024 ** 3, sha256: 'a'.repeat(64) });
    f.data.declaredEntries++;
    const anchor = f.save();
    const run = invoke(engine, f, { anchor });
    assert.equal(run.status, 1, run.stderr || run.stdout);
    assert.equal(run.report.counts.expectedBytes, f.data.declaredBytes);
    assert.ok(run.report.counts.expectedBytes > 2 ** 31);
    assert.deepEqual(run.report.missing, ['missing-large-model.bin']);
  }));

  test(`${engine}: readonly files are read without changing attributes or invoking a forged auditor`, () => withFixture(f => {
    const guarded = join(f.app, '隐藏文件.txt');
    assert.equal(spawnSync('attrib.exe', ['+r', guarded], { windowsHide: true }).status, 0);
    write(join(f.app, 'audit-installed-r2.ps1'), `Set-Content -LiteralPath '${join(f.home, 'EXECUTED')}' -Value executed`);
    const run = invoke(engine, f);
    assert.equal(run.status, 1, run.stderr || run.stdout);
    assert.deepEqual(run.report.extra, ['audit-installed-r2.ps1']);
    assert.equal(spawnSync('attrib.exe', ['-r', guarded], { windowsHide: true }).status, 0);
  }));

  for (const kind of ['source-file', 'trusted-manifest']) {
    test(`${engine}: ${kind} sharing failure yields exit 1 and an IO receipt`, () => withFixture(f => {
      const lockPath = kind === 'source-file' ? join(f.app, '隐藏文件.txt') : f.manifest;
      const run = invoke(engine, f, { lockPath });
      assert.equal(run.status, 1, run.stderr || run.stdout);
      assert.equal(run.report.status, 'DIFFERENT');
      assert.ok(run.report.errors.length > 0);
    }));
  }

  for (const kind of ['wrong-anchor', 'default-anchor', 'invalid-json', 'traversal', 'absolute', 'ads', 'duplicate-case', 'backslash', 'reserved-name', 'self-row', 'directory-file-collision', 'wrong-totals', 'invalid-size', 'trailing-dot', 'trailing-space', 'unc', 'schema-boolean']) {
    test(`${engine}: rejects ${kind} before trusting manifest entries`, () => withFixture(f => {
      let anchor = f.anchor;
      if (kind === 'wrong-anchor') anchor = 'a'.repeat(64);
      else if (kind === 'default-anchor') anchor = null;
      else if (kind === 'invalid-json') { write(f.manifest, 'not JSON'); anchor = hash(readFileSync(f.manifest)); }
      else {
        if (kind === 'traversal') f.data.entries[0].path = '../outside.txt';
        if (kind === 'absolute') f.data.entries[0].path = 'C:/outside.txt';
        if (kind === 'ads') f.data.entries[0].path = 'file.txt:stream';
        if (kind === 'duplicate-case') f.data.entries.push({ ...f.data.entries[0], path: f.data.entries[0].path.toUpperCase() });
        if (kind === 'backslash') f.data.entries[0].path = 'nested\\file.txt';
        if (kind === 'reserved-name') f.data.entries[0].path = 'sub/CON.txt';
        if (kind === 'self-row') f.data.entries[0].path = '便携清单.json';
        if (kind === 'directory-file-collision') f.data.entries[0].path = '.runtime';
        if (kind === 'invalid-size') f.data.entries[0].bytes = -1;
        if (kind === 'trailing-dot') f.data.entries[0].path = 'file.txt.';
        if (kind === 'trailing-space') f.data.entries[0].path = 'file.txt ';
        if (kind === 'unc') f.data.entries[0].path = '//server/share/file.txt';
        if (kind === 'schema-boolean') f.data.schemaVersion = true;
        f.data.declaredEntries = f.data.entries.length + 1;
        anchor = f.save();
        if (kind === 'wrong-totals') { f.data.declaredEntries++; anchor = f.save(); }
      }
      const run = invoke(engine, f, { anchor });
      assert.equal(run.status, 2, run.stderr || run.stdout);
      assert.equal(run.report.status, 'REJECTED');
      assert.ok(run.report.errors.length > 0);
    }));
  }

  for (const kind of ['existing', 'inside-app', 'ancestor-app', 'manifest-inside-app', 'missing-app', 'missing-manifest']) {
    test(`${engine}: rejects ${kind} without overwriting existing locations`, () => withFixture(f => {
      const options = {};
      if (kind === 'existing') { mkdirSync(f.output, { recursive: true }); write(join(f.output, 'report.json'), 'existing receipt'); }
      if (kind === 'inside-app') options.output = join(f.app, 'reports', 'run');
      if (kind === 'ancestor-app') options.output = f.home;
      if (kind === 'manifest-inside-app') options.manifest = join(f.app, '便携清单.json');
      if (kind === 'missing-app') options.app = join(f.home, 'absent-app');
      if (kind === 'missing-manifest') options.manifest = join(f.home, 'absent-manifest.json');
      const before = kind === 'existing' ? readFileSync(join(f.output, 'report.json')) : null;
      const run = invoke(engine, f, options);
      assert.equal(run.status, 2, run.stderr || run.stdout);
      if (kind === 'existing') assert.deepEqual(readFileSync(join(f.output, 'report.json')), before);
      if (kind === 'inside-app') assert.equal(existsSync(join(f.app, 'reports')), false);
    }));
  }

  for (const kind of ['source-root', 'source-ancestor', 'child-directory', 'output-ancestor', 'manifest-ancestor']) {
    test(`${engine}: rejects ${kind} junction without following it`, () => withFixture(f => {
      const target = join(f.home, 'external'); mkdirSync(target); write(join(target, 'outside.txt'), 'do not alter');
      const link = join(f.home, 'junction'); symlinkSync(kind.startsWith('source-') ? f.app : target, link, 'junction');
      const options = {};
      if (kind === 'source-root') options.app = link;
      if (kind === 'source-ancestor') { mkdirSync(join(f.app, 'nested')); options.app = join(link, 'nested'); }
      if (kind === 'child-directory') symlinkSync(target, join(f.app, 'linked'), 'junction');
      if (kind === 'output-ancestor') options.output = join(link, 'run');
      if (kind === 'manifest-ancestor') { write(join(target, 'manifest.json'), readFileSync(f.manifest)); options.manifest = join(link, 'manifest.json'); }
      const outsideBefore = snapshot(target);
      const run = invoke(engine, f, options);
      assert.equal(run.status, 2, run.stderr || run.stdout);
      assert.deepEqual(snapshot(target), outsideBefore);
      if (kind === 'child-directory') { assert.ok(run.report); assert.ok(run.report.reparsePoints.length > 0); }
    }));
  }
}

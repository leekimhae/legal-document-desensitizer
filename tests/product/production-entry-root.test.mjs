import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import electron from 'electron';

test('the actual production entry uses shipped Native runtime roots with a fresh profile',
  { skip: process.platform !== 'win32', timeout: 300_000 }, async () => {
    const repo = resolve('.'), root = await mkdtemp(join(repo, '.wb04a-release-'));
    await mkdir(join(root, 'published')); await mkdir(join(root, 'local'));
    const driver = join(root, 'driver'); await mkdir(driver);
    const identity = JSON.parse(await readFile(join(repo, 'package.json'), 'utf8'));
    await writeFile(join(driver, 'package.json'), JSON.stringify({ name: identity.name,
      version: identity.version, type: 'module', main: './main.mjs' }));
    await cp(join(repo, 'tests/product/fixtures/production-entry-root-probe.mjs'), join(driver, 'main.mjs'));
    const env = { ...process.env, LOCALAPPDATA: join(root, 'local'), WB04A_ENTRY_ROOT: root, WB04A_ENTRY_REPO: repo };
    delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL;
    const result = await new Promise((done, fail) => {
      const child = spawn(electron, [driver, `--user-data-dir=${join(root, 'profile')}`, '--disable-gpu'],
        { cwd: driver, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let output = ''; child.stdout.on('data', (bytes) => { output += bytes; });
      child.stderr.on('data', (bytes) => { output += bytes; });
      const timer = setTimeout(() => child.kill(), 270_000);
      child.once('error', (error) => { clearTimeout(timer); fail(error); });
      child.once('close', (code) => { clearTimeout(timer); done({ code, output }); });
    });
    const evidence = JSON.parse(await readFile(join(root, 'entry-status.json'), 'utf8'));
    await writeFile('artifacts/WB-04/production-entry-root-probe.json', JSON.stringify({ ...evidence,
      root, exitCode: result.code }, null, 2));
    assert.equal(result.code, 0, `${result.output}\nFailed case preserved: ${root}`);
    assert.equal(evidence.answer.ok, true);
    assert.ok(evidence.nativeCalls.some((call) => call.executable === join(repo, 'out/native/SidecarHost.exe')
      && Number.isInteger(call.pid) && call.errors.length === 0), 'status did not use the shipped native host');
    assert.deepEqual(await readdir(join(root, 'local/CaseRedactor/workspaces/.sidecar-runtime')), []);
    const recoveryEntries = await readdir(join(root, 'profile/engine/recovery')).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    assert.deepEqual(recoveryEntries, []);
    assert.equal(existsSync(join(root, 'local/CaseRedactor/workspaces', evidence.created.workspace.workspaceId,
      '04_审计与恢复/.path-lease.json')), false);
    await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
  });

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test, { after, before } from 'node:test';

import { launcherCommand, selfCheckCommand } from '../../tools/portable/build-portable.mjs';

const windows = process.platform === 'win32';
let fixtureRoot;
let packageRoot;
let packagedElectron;
const marker = 'PORTABLE_CMD_RUNTIME';

before(() => {
  if (!windows) return;
  fixtureRoot = mkdtempSync(join(tmpdir(), 'case-redactor-command-'));
  packageRoot = join(fixtureRoot, '便携版 with spaces');
  packagedElectron = join(packageRoot, 'runtime', 'electron', 'electron.exe');
  mkdirSync(dirname(packagedElectron), { recursive: true });
  mkdirSync(join(packageRoot, 'tools'), { recursive: true });
  writeFileSync(join(packageRoot, 'tools', 'portable-start.mjs'), '// synthetic argv target\n');
  const stubSource = join(fixtureRoot, 'RuntimeStub.cs');
  writeFileSync(stubSource, `using System;
using System.Text;
internal static class RuntimeStub {
  private static int Main() {
    if (Environment.GetEnvironmentVariable("ELECTRON_RUN_AS_NODE") != "1") return 91;
    Console.WriteLine("${marker}");
    foreach (string argument in Environment.GetCommandLineArgs()) {
      Console.WriteLine("ARGV:" + Convert.ToBase64String(Encoding.UTF8.GetBytes(argument)));
    }
    return 0;
  }
}
`);
  const compiler = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET',
    'Framework64', 'v4.0.30319', 'csc.exe');
  assert.ok(existsSync(compiler), 'Windows .NET C# compiler is required for the executable argv probe');
  const built = spawnSync(compiler, ['/nologo', '/target:exe', `/out:${packagedElectron}`, stubSource],
    { windowsHide: true, encoding: 'utf8', timeout: 20_000 });
  assert.equal(built.error, undefined, built.error?.message);
  assert.equal(built.status, 0, `${built.stdout}\n${built.stderr}`);
});

after(() => {
  if (!fixtureRoot) return;
  const ownedRoot = resolve(fixtureRoot);
  assert.equal(dirname(ownedRoot), resolve(tmpdir()));
  assert.ok(ownedRoot.startsWith(join(resolve(tmpdir()), 'case-redactor-command-')));
  rmSync(ownedRoot, { recursive: true, force: true });
});

for (const codePage of [936, 65001]) {
  for (const mode of ['launch', 'self-check']) {
    test(`portable ${mode} calls only the packaged runtime and script under cmd code page ${codePage}`,
      { skip: !windows, timeout: 30_000 }, () => {
        const scriptPath = join(packageRoot, `${mode}.cmd`);
        writeFileSync(scriptPath, mode === 'launch' ? launcherCommand() : selfCheckCommand(), 'utf8');
        const wrapperName = `invoke-${codePage}-${mode}.cmd`;
        const forwarded = mode === 'launch' ? ' --smoke "two words"' : '';
        // Only this child cmd changes its active code page. The generated
        // product script must work without changing the user's code page.
        writeFileSync(join(fixtureRoot, wrapperName),
          `@echo off\r\nchcp ${codePage}>nul\r\ncall "%PORTABLE_CMD_TARGET%"${forwarded}\r\n`, 'ascii');
        const run = spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/c', wrapperName], {
          cwd: fixtureRoot,
          env: { ...process.env, PORTABLE_CMD_TARGET: scriptPath },
          input: '\r\n', windowsHide: true, timeout: 15_000,
        });
        assert.equal(run.error, undefined, run.error?.message);
        assert.equal(run.signal, null);
        assert.equal(run.status, 0, run.stderr?.toString('utf8'));
        assert.equal(run.stderr.length, 0,
          `cmd emitted an external-command or script error: ${run.stderr.toString('utf8')}`);
        const lines = run.stdout.toString('ascii').split(/\r?\n/);
        assert.equal(lines.filter(line => line === marker).length, 1,
          'exactly one packaged-runtime invocation is expected');
        const argv = lines.filter(line => line.startsWith('ARGV:'))
          .map(line => Buffer.from(line.slice(5), 'base64').toString('utf8'));
        assert.deepEqual(argv, [packagedElectron, join(packageRoot, 'tools', 'portable-start.mjs'),
          ...(mode === 'launch' ? ['--smoke', 'two words'] : ['--self-check'])]);
      });
  }
}

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import test from 'node:test';

const ps = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
const fixture = resolve('tests/product/fixtures/wb08-c03-environment-network.ps1');

for (const scenario of ['identity', 'inventory', 'plan', 'adapter', 'readback', 'apply', 'restore', 'runtime-evidence']) {
  test(`C03 ${scenario} with a synthetic Windows fixture`, { skip: process.platform !== 'win32', timeout: 30_000 }, () => {
    const out = execFileSync(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', fixture, scenario],
      { encoding: 'utf8', windowsHide: true, timeout: 25_000 });
    assert.match(out, new RegExp(`C03-PASS ${scenario}`));
  });
}

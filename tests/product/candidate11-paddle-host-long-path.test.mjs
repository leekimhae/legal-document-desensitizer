import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { buildMineruHost } from '../../tools/windows/build-mineru-host.mjs';

test('Paddle runtime verifies the same bytes at short and long paths and rejects changed bytes', {
  skip: process.platform !== 'win32',
}, t => {
  const temp = mkdtempSync(join(tmpdir(), 'paddle-path-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  buildMineruHost({ outDir: temp });
  const host = join(temp, 'MineruHost.exe');
  const probe = join(temp, 'PathProbe.exe');
  const compiler = join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  execFileSync(compiler, ['/nologo', '/target:exe', '/platform:x64', '/out:' + probe,
    '/win32manifest:' + resolve('desktop/native/longpath.manifest'),
    resolve('tests/product/fixtures/paddle-runtime-path-probe.cs')], { windowsHide: true });
  const digest = createHash('sha256').update('good').digest('hex');
  for (const deep of [false, true]) {
    const root = join(temp, deep ? 'long' : 'short');
    const relative = (deep ? ('segment'.repeat(6) + '/').repeat(6) : '') + 'model.bin';
    const path = join(root, relative);
    assert.equal(path.length > 260, deep);
    mkdirSync(dirname(path), { recursive: true });
    const verify = () => execFileSync(probe, [host, root, relative, digest], { encoding: 'utf8', windowsHide: true }).trim();
    writeFileSync(path, 'good');
    assert.equal(verify(), 'verified');
    writeFileSync(path, 'evil');
    assert.match(verify(), /HostFailure: HOST_INTEGRITY/);
  }
});

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pinVolatilePeFields } from './pin-pe-volatile.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export function buildPortableLauncher({ outDir = join(root, 'out/native'), rootDir = root } = {}) {
  if (process.platform !== 'win32') throw Error('Native portable launcher requires Windows');
  const compiler = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  mkdirSync(outDir, { recursive: true });
  const source = join(rootDir, 'desktop/native/PortableLauncher.cs');
  const manifest = join(rootDir, 'desktop/native/longpath.manifest');
  const icon = join(rootDir, 'desktop/assets/app-icon.ico');
  const executable = join(outDir, 'PortableLauncher.exe');
  const args = ['/nologo', '/optimize+', '/codepage:65001', '/target:winexe', '/platform:x64'];
  const inputs = [source];
  if (existsSync(manifest)) {
    args.push(`/win32manifest:${manifest}`);
    inputs.push(manifest);
  }
  if (existsSync(icon)) {
    args.push(`/win32icon:${icon}`);
    inputs.push(icon);
  }
  args.push(`/out:${executable}`, source);
  const result = spawnSync(compiler, args, { windowsHide: true, encoding: 'utf8' });
  if (result.error || result.status !== 0) {
    throw Error(`Native portable launcher build failed: ${result.stdout} ${result.stderr}`);
  }
  pinVolatilePeFields(executable, inputs);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildPortableLauncher();
  console.log('Native portable launcher built.');
}

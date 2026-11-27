import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pinVolatilePeFields } from './pin-pe-volatile.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** WB-02, C3.  The native passphrase prompt.
 *
 *  Built separately from `SidecarHost.exe` and `PathBroker.exe` because it is the
 *  only one of the three that a person interacts with: it owns a window, and it
 *  is started per seal rather than held open for the life of the app.  Keeping it
 *  its own executable is also what lets Main inherit *one* extra descriptor into
 *  it - fd 3, the secret channel - without that descriptor being live in the
 *  process that runs the engine. */
export function buildSecretPrompt({ outDir = join(root, 'out/native'), rootDir = root } = {}) {
  if (process.platform !== 'win32') throw Error('Native secret prompt requires Windows');
  const compiler = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  mkdirSync(outDir, { recursive: true });
  const source = join(rootDir, 'desktop/native/SecretPrompt.cs');
  const manifest = join(rootDir, 'desktop/native/longpath.manifest');
  const executable = join(outDir, 'SecretPrompt.exe');
  const args = ['/nologo', '/optimize+', '/codepage:65001', '/target:winexe', '/platform:x64'];
  if (existsSync(manifest)) args.push(`/win32manifest:${manifest}`);
  args.push(`/out:${executable}`, source);
  const result = spawnSync(compiler, args, { windowsHide: true, encoding: 'utf8' });
  if (result.error || result.status !== 0) throw Error(`Native secret prompt build failed: ${result.stdout} ${result.stderr}`);
  pinVolatilePeFields(executable, [source]);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildSecretPrompt(); console.log('Native secret prompt built.');
}

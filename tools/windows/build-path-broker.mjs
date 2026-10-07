import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pinVolatilePeFields } from './pin-pe-volatile.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export function buildPathBroker({ outDir = join(root, 'out/native') } = {}) {
  if (process.platform !== 'win32') throw Error('Native path broker requires Windows');
  const compiler = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  mkdirSync(outDir, { recursive: true });
  const sources = ['PathBroker.cs', 'GenerationLeases.cs', 'PublicationGeneration.cs'].map(name => join(root, 'desktop/native', name));
  const executable = join(outDir, 'PathBroker.exe');
  const result = spawnSync(compiler, ['/nologo', '/optimize+', '/target:exe', '/platform:x64', '/reference:System.Web.Extensions.dll', `/out:${executable}`, ...sources], { windowsHide: true, encoding: 'utf8' });
  if (result.error || result.status !== 0) throw Error(`Native broker build failed: ${result.stdout} ${result.stderr}`);
  pinVolatilePeFields(executable, sources);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { buildPathBroker(); console.log('Native path broker built.'); }

import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pinVolatilePeFields } from './pin-pe-volatile.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export function buildMineruHost({ outDir = join(root, 'out/native') } = {}) {
  if (process.platform !== 'win32') throw Error('Native MinerU host requires Windows');
  mkdirSync(outDir, { recursive: true });
  const trusted = [
    'references/mineru/runtime-lock.json', 'references/mineru/advisory-policy.json',
    'references/mineru/vulnerability-review.json',
    'python-core/desensitizer_core/mineru_worker.py', 'python-core/desensitizer_core/mineru_adapter.py',
    'python-core/desensitizer_core/mineru_ocr.py', 'python-core/desensitizer_core/sidecar_worker.py',
    'python-core/desensitizer_core/stdio_runtime.py',
    // T04.5 modules the pinned OCR path imports: re-hashing mineru_ocr.py alone
    // would leave the code it actually executes swappable.
    'python-core/desensitizer_core/ocr_quality.py', 'python-core/desensitizer_core/mineru_scored.py',
    'references/mineru/ocr-policy.json',
    'tools/mineru/integrity.py', 'tools/mineru/model_policy.py',
  ];
  const entries = trusted.map(path => `{"${path}","${createHash('sha256').update(readFileSync(join(root, path))).digest('hex')}"}`);
  const integrity = join(outDir, 'MineruIntegrity.cs');
  writeFileSync(integrity, `namespace CaseRedactor { static class SidecarIntegrity { internal const string Engine = "mineru"; internal static readonly System.Collections.Generic.Dictionary<string,string> Hashes = new System.Collections.Generic.Dictionary<string,string> {${entries.join(',')}}; } }\n`);
  const compiler = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  const source = join(root, 'desktop/native/SidecarHost.cs');
  const executable = join(outDir, 'MineruHost.exe');
  const result = spawnSync(compiler, ['/nologo', '/optimize+', '/codepage:65001', '/target:exe', '/platform:x64', '/reference:System.Web.Extensions.dll', `/out:${executable}`, source, integrity], { windowsHide: true, encoding: 'utf8' });
  if (result.error || result.status !== 0) throw Error(`Native MinerU build failed: ${result.stdout} ${result.stderr}`);
  pinVolatilePeFields(executable, [source, integrity]);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { buildMineruHost(); console.log('Native MinerU host built.'); }

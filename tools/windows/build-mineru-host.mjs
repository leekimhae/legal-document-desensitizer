import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pinVolatilePeFields } from './pin-pe-volatile.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
// Legacy executable/protocol names are retained for existing case receipts.
// Only Paddle runtime code is authenticated and loaded by this host.
export function mineruIntegrityInputs(rootDir = root) {
  const { modelRevision } = JSON.parse(readFileSync(join(rootDir, 'references/paddle/runtime-lock.json'), 'utf8'));
  if (typeof modelRevision !== 'string' || !/^[0-9a-f]{64}$/.test(modelRevision)) throw Error('PADDLE_MODEL_REVISION');
  const trusted = [
    'references/runtime/python-3.12.10-embed-amd64.files.json',
    'references/paddle/runtime-lock.json', 'references/paddle/ocr-policy.json',
    'python-core/desensitizer_core/paddle_adapter.py', 'python-core/desensitizer_core/paddle_ocr.py',
    'python-core/desensitizer_core/paddle_documents.py', 'python-core/desensitizer_core/docx_ooxml.py',
    'python-core/desensitizer_core/document_sources.py',
    'python-core/desensitizer_core/mineru_worker.py',
    'python-core/desensitizer_core/mineru_ocr.py', 'python-core/desensitizer_core/sidecar_worker.py',
    // Structured text gets file grants only. sidecar_worker imports these limits at startup.
    'python-core/desensitizer_core/publication_limits.py',
    'python-core/desensitizer_core/stdio_runtime.py',
    'python-core/desensitizer_core/ocr_quality.py',
  ];
  return { modelRevision, trusted };
}
export function buildMineruHost({ outDir = join(root, 'out/native'), rootDir = root } = {}) {
  if (process.platform !== 'win32') throw Error('Native OCR host requires Windows');
  const { modelRevision, trusted } = mineruIntegrityInputs(rootDir);
  mkdirSync(outDir, { recursive: true });
  const entries = trusted.map(path => `{"${path}","${createHash('sha256').update(readFileSync(join(rootDir, path))).digest('hex')}"}`);
  const integrity = join(outDir, 'MineruIntegrity.cs');
  // The CLR also needs a long-path-aware target when verifying the packaged runtime with System.IO.
  writeFileSync(integrity, `[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.6.2")]
namespace CaseRedactor { static class SidecarIntegrity { internal const string Engine = "mineru"; internal const string ModelRevision = "${modelRevision}"; internal static readonly System.Collections.Generic.Dictionary<string,string> Hashes = new System.Collections.Generic.Dictionary<string,string> {${entries.join(',')}}; } }\n`);
  const compiler = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  const source = join(rootDir, 'desktop/native/SidecarHost.cs');
  const manifest = join(rootDir, 'desktop/native/longpath.manifest');
  const executable = join(outDir, 'MineruHost.exe');
  const args = ['/nologo', '/optimize+', '/codepage:65001', '/target:exe', '/platform:x64', '/reference:System.Web.Extensions.dll'];
  if (existsSync(manifest)) args.push(`/win32manifest:${manifest}`);
  args.push(`/out:${executable}`, source, integrity);
  const result = spawnSync(compiler, args, { windowsHide: true, encoding: 'utf8' });
  if (result.error || result.status !== 0) throw Error(`Native MinerU build failed: ${result.stdout} ${result.stderr}`);
  pinVolatilePeFields(executable, [source, integrity]);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { buildMineruHost(); console.log('Native MinerU host built.'); }

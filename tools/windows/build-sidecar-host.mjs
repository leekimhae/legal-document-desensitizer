import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pinVolatilePeFields } from './pin-pe-volatile.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** Every `.py` file of a directory, recursively, as repository-relative POSIX
 *  paths.  Walked rather than listed: a hand-kept list of a package's modules is
 *  a list that goes stale the first time someone adds a module, and the failure
 *  it produces is silent - the new module is simply not protected.
 *
 *  `.pyc` files are deliberately not included: `__pycache__` is a build artefact
 *  of the machine that ran Python, not part of the delivered engine. */
function pythonModules(relative, rootDir = root) {
  const out = [];
  const walk = (current) => {
    for (const entry of readdirSync(join(rootDir, current), { withFileTypes: true })) {
      const next = `${current}/${entry.name}`;
      if (entry.isDirectory()) { if (entry.name !== '__pycache__') walk(next); continue; }
      if (entry.name.endsWith('.py')) out.push(next);
    }
  };
  walk(relative);
  return out;
}

export function sidecarIntegrityInputs(rootDir = root) {
  // Both native binaries compile the same source; the OCR-only validator also
  // needs its reviewed constant when compiling the ordinary host.
  const { modelRevision } = JSON.parse(readFileSync(join(rootDir, 'references/paddle/runtime-lock.json'), 'utf8'));
  if (typeof modelRevision !== 'string' || !/^[0-9a-f]{64}$/.test(modelRevision)) throw Error('PADDLE_MODEL_REVISION');
  // The worker is one file, but it imports its own package, so binding only the
  // entry point leaves every module it reaches editable between builds.  The
  // sensitive package is the code the case actions actually execute, which is why
  // it is here and the rest of `python-core` is not: this is the reach WB-02 added,
  // not a general widening.
  const trusted = ['references/runtime/python-3.12.10-embed-amd64.files.json', 'references/markitdown/runtime-lock.json',
    'python-core/desensitizer_core/docx_ooxml.py',
    'python-core/desensitizer_core/sidecar_worker.py', 'python-core/desensitizer_core/markitdown_adapter.py',
    'python-core/desensitizer_core/markitdown_runtime.py', 'python-core/desensitizer_core/stdio_runtime.py',
    ...pythonModules('python-core/desensitizer_core/sensitive', rootDir),
    ...pythonModules('python-core/desensitizer_core/publish', rootDir)].sort();
  return { modelRevision, trusted };
}
export function buildSidecarHost({ outDir = join(root, 'out/native'), rootDir = root } = {}) {
  if (process.platform !== 'win32') throw Error('Native sidecar host requires Windows');
  const { modelRevision, trusted } = sidecarIntegrityInputs(rootDir);
  mkdirSync(outDir, { recursive: true });
  const entries = trusted.map(path => `{"${path}","${createHash('sha256').update(readFileSync(join(rootDir, path))).digest('hex')}"}`);
  const integrity = join(outDir, 'SidecarIntegrity.cs');
  writeFileSync(integrity, `namespace CaseRedactor { static class SidecarIntegrity { internal const string Engine = "markitdown"; internal const string ModelRevision = "${modelRevision}"; internal static readonly System.Collections.Generic.Dictionary<string,string> Hashes = new System.Collections.Generic.Dictionary<string,string> {${entries.join(',')}}; } }\n`);
  const compiler = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  const source = join(rootDir, 'desktop/native/SidecarHost.cs');
  const manifest = join(rootDir, 'desktop/native/longpath.manifest');
  const executable = join(outDir, 'SidecarHost.exe');
  const args = ['/nologo', '/optimize+', '/codepage:65001', '/target:exe', '/platform:x64', '/reference:System.Web.Extensions.dll'];
  if (existsSync(manifest)) args.push(`/win32manifest:${manifest}`);
  args.push(`/out:${executable}`, source, integrity);
  const result = spawnSync(compiler, args, { windowsHide: true, encoding: 'utf8' });
  if (result.error || result.status !== 0) throw Error(`Native sidecar build failed: ${result.stdout} ${result.stderr}`);
  pinVolatilePeFields(executable, [source, integrity]);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { buildSidecarHost(); console.log('Native sidecar host built.'); }

import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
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
function pythonModules(relative) {
  const out = [];
  const walk = (current) => {
    for (const entry of readdirSync(join(root, current), { withFileTypes: true })) {
      const next = `${current}/${entry.name}`;
      if (entry.isDirectory()) { if (entry.name !== '__pycache__') walk(next); continue; }
      if (entry.name.endsWith('.py')) out.push(next);
    }
  };
  walk(relative);
  return out;
}

export function buildSidecarHost({ outDir = join(root, 'out/native') } = {}) {
  if (process.platform !== 'win32') throw Error('Native sidecar host requires Windows');
  mkdirSync(outDir, { recursive: true });
  // The worker is one file, but it imports its own package, so binding only the
  // entry point leaves every module it reaches editable between builds.  The
  // sensitive package is the code the case actions actually execute, which is why
  // it is here and the rest of `python-core` is not: this is the reach WB-02 added,
  // not a general widening.
  const trusted = ['references/runtime/python-3.12.10-embed-amd64.files.json', 'references/markitdown/runtime-lock.json',
    'python-core/desensitizer_core/sidecar_worker.py', 'python-core/desensitizer_core/markitdown_adapter.py',
    'python-core/desensitizer_core/markitdown_runtime.py', 'python-core/desensitizer_core/stdio_runtime.py',
    ...pythonModules('python-core/desensitizer_core/sensitive'),
    ...pythonModules('python-core/desensitizer_core/publish')].sort();
  const entries = trusted.map(path => `{"${path}","${createHash('sha256').update(readFileSync(join(root, path))).digest('hex')}"}`);
  const integrity = join(outDir, 'SidecarIntegrity.cs');
  writeFileSync(integrity, `namespace CaseRedactor { static class SidecarIntegrity { internal const string Engine = "markitdown"; internal static readonly System.Collections.Generic.Dictionary<string,string> Hashes = new System.Collections.Generic.Dictionary<string,string> {${entries.join(',')}}; } }\n`);
  const compiler = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  const source = join(root, 'desktop/native/SidecarHost.cs');
  const executable = join(outDir, 'SidecarHost.exe');
  const result = spawnSync(compiler, ['/nologo', '/optimize+', '/codepage:65001', '/target:exe', '/platform:x64', '/reference:System.Web.Extensions.dll', `/out:${executable}`, source, integrity], { windowsHide: true, encoding: 'utf8' });
  if (result.error || result.status !== 0) throw Error(`Native sidecar build failed: ${result.stdout} ${result.stderr}`);
  pinVolatilePeFields(executable, [source, integrity]);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { buildSidecarHost(); console.log('Native sidecar host built.'); }

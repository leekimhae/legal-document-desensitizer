// A private copy pauses after the engine's real progress checkpoint. Business
// writes, Main, ACL broker, native host source and cancellation stay unchanged.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';

export function checkpointWorker(source) {
  const anchor = '            checkpoint(stage)\n\n    def fill(staging):';
  const normalized = source.replace(/\r\n?/gu, '\n');
  assert.equal(normalized.split(anchor).length, 2, 'publication checkpoint anchor changed');
  return normalized.replace(anchor,
    '            checkpoint(stage)\n        # Acceptance-only scheduling barrier in this private runtime copy.\n'
    + '        import time\n        time.sleep(3)\n\n    def fill(staging):');
}
export async function createCheckpointRuntime(repo, destination) {
  return await createPrivateRuntime(repo, destination, 'checkpoint-runtime', checkpointWorker, 3);
}

export function diagnosticWorker(source) {
  const normalized = source.replace(/\r\n?/gu, '\n');
  const anchor = '        except BaseException as error:\n            try:\n                candidate = getattr(error, "code", None)';
  assert.equal(normalized.split(anchor).length, 2, 'case worker error anchor changed');
  const insertion = '            # Acceptance-only diagnostics inside the owned synthetic job.\n'
    + '            try:\n                import traceback\n'
    + '                Path(cwd, "worker-diagnostic.json").write_text(json.dumps({\n'
    + '                    "method": request.get("method"), "type": type(error).__name__,\n'
    + '                    "traceback": traceback.format_exc()}), encoding="utf-8")\n'
    + '            except BaseException:\n                pass\n';
  return { source: normalized.replace(anchor, anchor.replace('            try:', insertion + '            try:')),
    insertion };
}
export async function createDiagnosticRuntime(repo, destination) {
  return await createPrivateRuntime(repo, destination, 'diagnostic-runtime',
    (source) => diagnosticWorker(source).source, 0);
}
async function createPrivateRuntime(repo, destination, name, transform, pauseSeconds) {
  const owned = relative(resolve(repo), resolve(destination)).replaceAll('\\', '/');
  assert.match(owned, new RegExp(`^\\.wb04a-release-[A-Za-z0-9]+/${name}$`, 'u'));
  await mkdir(destination); const info = await lstat(destination);
  assert.ok(info.isDirectory() && !info.isSymbolicLink());
  const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
  for (const tree of ['.runtime/python', '.runtime/markitdown-0.1.7',
    'python-core/desensitizer_core']) {
    await cp(join(repo, tree), join(destination, tree), { recursive: true, dereference: false,
      filter: (path) => tree !== 'python-core/desensitizer_core' || !path.split(/[\\/]/u).includes('__pycache__') });
  }
  const integrity = await readFile(join(repo, 'out/native/SidecarIntegrity.cs'), 'utf8');
  const modelRevision = integrity.match(/ModelRevision\s*=\s*"([a-f0-9]{64})"/u)?.[1];
  assert.ok(modelRevision, 'PADDLE_MODEL_REVISION');
  const trusted = [...integrity.matchAll(/\{"([^"]+)","([a-f0-9]{64})"\}/gu)].map((match) => match[1]);
  assert.ok(trusted.length >= 20 && trusted.includes('python-core/desensitizer_core/sidecar_worker.py'));
  for (const file of trusted.filter((file) => file.startsWith('references/'))) {
    await mkdir(dirname(join(destination, file)), { recursive: true });
    await cp(join(repo, file), join(destination, file), { recursive: true });
  }
  const worker = 'python-core/desensitizer_core/sidecar_worker.py';
  const original = await readFile(join(repo, worker));
  await writeFile(join(destination, worker), transform(original.toString('utf8')));
  const hashes = Object.fromEntries(await Promise.all(trusted.map(async (file) => [file,
    sha(await readFile(join(destination, file)))])));
  const declarations = Object.entries(hashes).map(([path, digest]) => `{"${path}","${digest}"}`);
  const native = join(destination, 'out/native'); await mkdir(native, { recursive: true });
  await cp(join(repo, 'out/native/PathBroker.exe'), join(native, 'PathBroker.exe'));
  const generated = join(native, 'SidecarIntegrity.cs');
  await writeFile(generated, 'namespace CaseRedactor { static class SidecarIntegrity { '
    + `internal const string Engine = "markitdown"; internal const string ModelRevision = "${modelRevision}"; internal static readonly `
    + 'System.Collections.Generic.Dictionary<string,string> Hashes = '
    + `new System.Collections.Generic.Dictionary<string,string> {${declarations.join(',')}}; } }\n`);
  const compiler = join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  const binary = join(native, 'SidecarHost.exe');
  const built = spawnSync(compiler, ['/nologo', '/optimize+', '/codepage:65001', '/platform:x64',
    '/reference:System.Web.Extensions.dll', `/out:${binary}`,
    join(repo, 'desktop/native/SidecarHost.cs'), generated], { encoding: 'utf8', windowsHide: true });
  assert.equal(built.status, 0, `${built.stdout}\n${built.stderr}`);
  return { path: destination, originalWorkerSha256: sha(original),
    pausedWorkerSha256: hashes[worker], integritySha256: sha(await readFile(generated)),
    nativeHostSha256: sha(await readFile(binary)), sourceHashes: hashes,
    pauseSeconds, boundary: name === 'checkpoint-runtime'
      ? 'Only a scheduling pause after the actual engine checkpoint; no simulated writes or receipts.'
      : 'Only unexpected exception capture in the private worker; public protocol and business operations unchanged.' };
}

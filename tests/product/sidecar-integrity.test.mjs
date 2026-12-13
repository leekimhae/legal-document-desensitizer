// WB-02 U-C / WB-04a. The sensitive and publish packages are bound into the host, and a pin
// that no longer matches stops the job before it can start.
//
// Two claims, and they need two different kinds of evidence:
//
//   * **the manifest covers the package.**  That is a list, and a list is
//     checkable: walk the tree, compare the sets.  On its own it proves nothing
//     about enforcement - a manifest nobody reads is a document.
//   * **the host enforces it.**  For that this file compiles a host whose manifest
//     differs from the delivered one in *exactly one* entry, and drives
//     `host.prepare` against the real install root.  Nothing in the repository is
//     modified to do it: the difference lives in generated C# and in a temporary
//     output directory, so a run that is killed cannot leave a tampered source tree
//     behind.
//
// The control is the third run - the manifest the build script itself produced,
// against the same install root - which reaches `prepared`.  Without it the two
// refusals would only show that *something* refuses, not that the pin did.
//
// "Before execution" is exact rather than approximate: `Run` refuses unless
// `Prepare` reached `Prepared`, so a prepare that never emits `prepared` is a job
// that cannot be started at all.

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, writeFile, rm, lstat, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, relative, isAbsolute } from 'node:path';

import { buildSidecarHost } from '../../tools/windows/build-sidecar-host.mjs';
import { recoverCaseEngineTestJobs } from './fixtures/case-engine-recovery.mjs';

const root = resolve('.');
const SOURCE = join(root, 'desktop/native/SidecarHost.cs');
const SENSITIVE = 'python-core/desensitizer_core/sensitive';
const PUBLISH = 'python-core/desensitizer_core/publish';
const ownedRoots = [], recoveryRoots = [];
async function ownedTemp(prefix) {
  const directory = await mkdtemp(join(tmpdir(), prefix));
  ownedRoots.push(directory);
  return directory;
}
after(async () => {
  for (const recoveryRoot of recoveryRoots) recoverCaseEngineTestJobs(root, recoveryRoot);
  const parent = await realpath(tmpdir());
  for (const directory of ownedRoots) {
    assert.equal((await lstat(directory)).isSymbolicLink(), false);
    const actual = await realpath(directory), part = relative(parent, actual);
    assert.ok(part && !isAbsolute(part) && !part.startsWith('..'));
    assert.equal(resolve(actual).toLowerCase(), resolve(directory).toLowerCase());
    await rm(directory, { recursive: true, force: true });
    await assert.rejects(lstat(directory), { code: 'ENOENT' });
  }
}, { timeout: 600_000 });
const PIN = /\{"([^"]+)","([0-9a-f]{64})"\}/g;

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** The same walk the build script does, written out again so the comparison is
 *  between two independent readings rather than between a list and itself. */
async function pythonModules(relative) {
  const out = [];
  const walk = async (current) => {
    for (const entry of await readdir(join(root, current), { withFileTypes: true })) {
      const next = `${current}/${entry.name}`;
      if (entry.isDirectory()) { if (entry.name !== '__pycache__') await walk(next); continue; }
      if (entry.name.endsWith('.py')) out.push(next);
    }
  };
  await walk(relative);
  return out;
}

const pinsOf = (text) => new Map([...text.matchAll(PIN)].map((match) => [match[1], match[2]]));

test('WB-04a binds every publish engine module into the native host', async () => {
  const outDir = await ownedTemp('wb04-publish-integrity-');
  buildSidecarHost({ outDir });
  const pinned = pinsOf(await readFile(join(outDir, 'SidecarIntegrity.cs'), 'utf8'));
  const modules = await pythonModules(PUBLISH);
  assert.equal(modules.length, 10, 'publish package inventory changed; review the trust boundary');
  assert.ok(modules.includes(`${PUBLISH}/publication_v2.py`));
  assert.ok(modules.includes(`${PUBLISH}/signature_v2.py`));
  assert.deepEqual([...pinned.keys()].filter((path) => path.startsWith(`${PUBLISH}/`)).sort(),
    [...modules].sort(), 'every executable publish module must be in the host manifest');
  for (const path of modules)
    assert.equal(pinned.get(path), sha256(await readFile(join(root, path))), `${path} is not bound to current bytes`);
});

test('the manifest binds every module of the engine sensitive package', async () => {
  const outDir = await ownedTemp('wb02-integrity-manifest-');
  buildSidecarHost({ outDir });
  const pinned = pinsOf(await readFile(join(outDir, 'SidecarIntegrity.cs'), 'utf8'));

  const modules = await pythonModules(SENSITIVE);
  assert.ok(modules.length > 20, `the walk found only ${modules.length} modules - it is not walking`);
  assert.deepEqual([...pinned.keys()].filter((path) => path.startsWith(`${SENSITIVE}/`)).sort(), [...modules].sort(),
    'the sensitive package and the manifest do not name the same files');

  // The entries this step added must not have displaced the ones already there.
  for (const path of ['python-core/desensitizer_core/sidecar_worker.py', 'python-core/desensitizer_core/stdio_runtime.py',
    'python-core/desensitizer_core/publication_limits.py',
    'references/runtime/python-3.12.10-embed-amd64.files.json'])
    assert.ok(pinned.has(path), `${path} is no longer bound`);
  assert.ok([...pinned.keys()].every(path => !path.includes('markitdown')));

  // A digest taken at build time and never compared is worth nothing, so each pin
  // is recomputed against the file on disk here.
  for (const [path, digest] of pinned)
    assert.equal(digest, sha256(await readFile(join(root, path))), `${path} is pinned to a digest that is not its own`);
  // `__pycache__` is a build artefact of whichever machine ran Python; binding it
  // would make the manifest a property of the last interpreter that touched the tree.
  assert.equal([...pinned.keys()].some((path) => path.endsWith('.pyc')), false, 'a .pyc file is bound');
});

/** A host compiled from this manifest text.  The compiler invocation is the build
 *  script's, spelled out here rather than refactored into an option: production
 *  code should not grow a parameter whose only purpose is to produce a host that
 *  refuses to run. */
async function hostWithManifest(text, label) {
  const outDir = await ownedTemp(`wb02-integrity-${label}-`);
  const integrity = join(outDir, 'SidecarIntegrity.cs');
  await writeFile(integrity, text);
  const executable = join(outDir, 'SidecarHost.exe');
  const compiler = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  const result = spawnSync(compiler, ['/nologo', '/optimize+', '/codepage:65001', '/target:exe', '/platform:x64',
    '/reference:System.Web.Extensions.dll', `/out:${executable}`, SOURCE, integrity],
  { windowsHide: true, encoding: 'utf8' });
  assert.equal(result.status, 0, `the test host must compile: ${result.stdout} ${result.stderr}`);
  return executable;
}

const framed = (text) => {
  const body = Buffer.from(text, 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32BE(body.length);
  return Buffer.concat([header, body]);
};

const decodeFrames = (buffer) => {
  const out = [];
  let at = 0;
  while (at + 4 <= buffer.length) {
    const size = buffer.readUInt32BE(at);
    if (at + 4 + size > buffer.length) break;
    out.push(JSON.parse(buffer.subarray(at + 4, at + 4 + size).toString('utf8')));
    at += 4 + size;
  }
  return out;
};

/** Ask one host to prepare a job against the real install root, and report every
 *  event it sent back. */
async function prepare(executable, label) {
  const recoveryRoot = join(await ownedTemp(`wb02-integrity-recovery-${label}-`), 'recovery');
  recoveryRoots.push(recoveryRoot);
  await mkdir(recoveryRoot, { recursive: true });
  const jobId = crypto.randomUUID();
  const child = spawnSync(executable, [], { encoding: 'buffer', timeout: 120_000,
    input: framed(JSON.stringify({ protocolVersion: 1, type: 'host.prepare', jobId, installRoot: root, recoveryRoot })) });
  assert.equal(child.error, undefined, `preparing must not fail at the transport: ${child.error}`);
  const events = decodeFrames(child.stdout ?? Buffer.alloc(0));
  assert.ok(events.length, `the host sent nothing back: ${child.stderr?.toString() ?? ''}`);
  return events;
}

test('a pin that no longer matches its file stops the job before it is prepared', async () => {
  const outDir = await ownedTemp('wb02-integrity-control-');
  buildSidecarHost({ outDir });
  const honest = await readFile(join(outDir, 'SidecarIntegrity.cs'), 'utf8');

  // The control first: the manifest the build script produced prepares this very
  // install root.  Everything below differs from this run in one entry and nothing
  // else, which is what makes the two refusals attributable to the pin.
  const control = await prepare(await hostWithManifest(honest, 'control'), 'control');
  assert.equal(control.some((event) => event.event === 'prepared'), true,
    `the honest manifest did not prepare: ${JSON.stringify(control)}`);
  assert.equal(control.some((event) => event.event === 'failed'), false,
    `the honest manifest reported a failure: ${JSON.stringify(control)}`);

  // A file whose bytes changed.  The module is named rather than picked at random:
  // it is the one the seal executes, so "the vault can be swapped between builds"
  // is exactly the gap this closes.
  const pinned = pinsOf(honest);
  const target = `${SENSITIVE}/vault.py`;
  assert.ok(pinned.has(target), 'the manifest no longer binds the vault module');
  const tampered = honest.replace(`{"${target}","${pinned.get(target)}"}`, `{"${target}","${'0'.repeat(64)}"}`);
  assert.notEqual(tampered, honest, 'the tampered manifest is the honest one');
  const afterTamper = await prepare(await hostWithManifest(tampered, 'tampered'), 'tampered');
  assert.equal(afterTamper.some((event) => event.event === 'prepared'), false,
    `a tampered module was prepared anyway: ${JSON.stringify(afterTamper)}`);
  assert.equal(afterTamper.some((event) => event.event === 'failed' && event.code === 'HOST_INTEGRITY'), true,
    `a tampered module was not refused as an integrity failure: ${JSON.stringify(afterTamper)}`);

  // A file that is gone.  It gets its own code from the host (`HOST_PATH_OPEN`,
  // raised when the pin cannot be opened) rather than `HOST_INTEGRITY` - "missing"
  // and "changed" send a reader to two different problems, and a test that accepted
  // either would stop distinguishing them.
  // The new entry goes *inside* the dictionary, so the tail it is inserted before
  // is the dictionary's closing brace followed by the class and the namespace.
  const tail = '}; } }';
  assert.equal(honest.trimEnd().endsWith(tail), true, 'the generated manifest changed shape');
  const absent = honest.replace(tail, `,{"${SENSITIVE}/__absent__.py","${'1'.repeat(64)}"}${tail}`);
  assert.notEqual(absent, honest, 'the missing-file manifest is the honest one');
  const afterAbsent = await prepare(await hostWithManifest(absent, 'absent'), 'absent');
  assert.equal(afterAbsent.some((event) => event.event === 'prepared'), false,
    `a missing module was prepared anyway: ${JSON.stringify(afterAbsent)}`);
  assert.equal(afterAbsent.some((event) => event.event === 'failed' && event.code === 'HOST_PATH_OPEN'), true,
    `a missing module was not refused as an unopenable pin: ${JSON.stringify(afterAbsent)}`);
});

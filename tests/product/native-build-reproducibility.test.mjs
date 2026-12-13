import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPathBroker } from '../../tools/windows/build-path-broker.mjs';
import { buildSidecarHost } from '../../tools/windows/build-sidecar-host.mjs';
import { buildMineruHost, mineruIntegrityInputs } from '../../tools/windows/build-mineru-host.mjs';
import { buildSecretPrompt } from '../../tools/windows/build-secret-prompt.mjs';
import { buildPortableLauncher } from '../../tools/windows/build-portable-launcher.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const windowsTools = join(root, 'tools/windows');

const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

// Structured-text jobs only receive the individual files bound into MineruHost.
// A normal repository import could silently load a new ungranted dependency.
test('the text worker starts with only its pinned modules and embedded Python', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'text-import-'));
  try {
    for (const relative of mineruIntegrityInputs(root).trusted) {
      const copy = join(scratch, relative);
      mkdirSync(dirname(copy), { recursive: true });
      copyFileSync(join(root, relative), copy);
    }
    const result = spawnSync(join(root, '.runtime/python/python.exe'), [
      '-I', '-B', '-c', 'import sys; sys.path.insert(0, sys.argv[1]); from desensitizer_core import paddle_ocr, paddle_documents',
      join(scratch, 'python-core'),
    ], { cwd: scratch, windowsHide: true, timeout: 30000, encoding: 'utf8' });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

// The builders, named on both sides: the file the build path must mention, and the
// function that compiles it.  Written out rather than discovered, so a walk that silently
// matches nothing cannot make the checks below pass for the wrong reason.
const BUILDERS = [
  ['PathBroker', 'build-path-broker.mjs', buildPathBroker],
  ['SidecarHost', 'build-sidecar-host.mjs', buildSidecarHost],
  ['MineruHost', 'build-mineru-host.mjs', buildMineruHost],
  ['SecretPrompt', 'build-secret-prompt.mjs', buildSecretPrompt],
  ['PortableLauncher', 'build-portable-launcher.mjs', buildPortableLauncher],
];

/** The builders a build path does not mention.  Extracted so the check can be pointed at
 *  a chain known to be incomplete - otherwise "every builder is wired" is only ever
 *  observed agreeing with itself. */
const unwired = (chain, files) => files.filter((file) => !chain.includes(`tools/windows/${file}`));

// The acceptance evidence binds each native binary by hash, and `pnpm test` recompiles them
// before running the suite. The legacy csc.exe has no /deterministic switch, so without
// pinning the COFF TimeDateStamp and the module MVID every rebuild would invalidate freshly
// written evidence. Compiling into a scratch directory keeps this check from racing other
// tests that hold the installed binaries open.
test('native hosts rebuild byte-identically so binary-bound evidence cannot go stale', { timeout: 300000 }, () => {
  const scratch = mkdtempSync(join(tmpdir(), 'native-rebuild-'));
  try {
    for (const [name, , build] of BUILDERS) {
      const outDir = join(scratch, name);
      const binary = join(outDir, `${name}.exe`);
      build({ outDir });
      const first = digest(binary);
      build({ outDir });
      assert.equal(digest(binary), first, `${name}.exe: identical sources must compile to identical bytes`);
      const bytes = readFileSync(binary);
      assert.equal(bytes.readUInt32LE(bytes.readUInt32LE(0x3c) + 8), 0, `${name}.exe: compile timestamp must stay pinned`);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

// WB-03.  Why this check exists.  `out/` is generated and gets emptied from time to time.
// Rebuilding it is done by whatever the build path names - and on 2026-09-21 twenty-two
// fifty-two `out/` was emptied and rebuilt from a chain that named two of the four
// builders.  `SecretPrompt.exe` was therefore absent, and since it is the collector
// `vault.seal` runs, the window harness sat there with nothing to print until the
// runner's own limit killed it.  Nothing went red: a missing binary is not a failing
// test, it is a missing reading.  So the set of builders on disk is compared with the
// set the build path names - both taken from disk, neither restated as a count here.
test('every native builder on disk is compiled here and named by the build path', () => {
  const onDisk = readdirSync(windowsTools).filter((entry) => /^build-.*\.mjs$/u.test(entry)).sort();
  const declared = BUILDERS.map(([, file]) => file).sort();

  // The walk has to find something, or "nothing is missing" would hold vacuously.
  assert.ok(onDisk.length > 0, 'no native builders found on disk: the walk itself is broken');
  assert.deepEqual(declared,
    ['build-mineru-host.mjs', 'build-path-broker.mjs', 'build-portable-launcher.mjs', 'build-secret-prompt.mjs', 'build-sidecar-host.mjs'],
    'the build test must cover every shipped native executable');
  assert.deepEqual(onDisk, declared,
    'a builder exists on disk that this file does not compile: add it here, or delete it');

  const scripts = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts;
  // One entry point, and every acceptance path that needs binaries goes through it.
  const chain = scripts['build:native'];
  assert.equal(typeof chain, 'string', 'package.json must expose build:native');
  assert.deepEqual(unwired(chain, onDisk), [],
    `build:native does not rebuild every native binary: ${unwired(chain, onDisk).join(', ')}`);
  for (const command of ['test', 'acceptance:case'])
    assert.match(scripts[command] ?? '', /^(?:pnpm build:native )/u,
      `${command} must start from build:native, not from a chain that can drift from it`);
});

// The negative side of the check above, pointed at a chain that is known to be incomplete.
// Without this, "nothing is unwired" could be a property of the extraction rather than of
// the repository.
test('the wiring check reports a builder the chain leaves out', () => {
  assert.deepEqual(
    unwired('node tools/windows/build-path-broker.mjs && node tools/windows/build-sidecar-host.mjs',
      ['build-path-broker.mjs', 'build-sidecar-host.mjs', 'build-secret-prompt.mjs']),
    ['build-secret-prompt.mjs']);
  assert.deepEqual(unwired('', ['build-secret-prompt.mjs']), ['build-secret-prompt.mjs']);
});

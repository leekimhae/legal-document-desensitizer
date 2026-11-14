import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { createHash } from 'node:crypto';
import { lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { REQUIRED_ENTRIES } from '../../tools/portable/profile.mjs';

const spawnSync = childProcess.spawnSync;
const modulePath = 'python-core/desensitizer_core/stdio_runtime.py';
const source = readFileSync(resolve('desktop/native/SidecarHost.cs'), 'utf8');
let scratch, harness;

function between(start, end) {
  const begin = source.indexOf(start), finish = source.indexOf(end, begin);
  assert.ok(begin >= 0 && finish > begin, `missing product source section: ${start}`);
  return source.slice(begin, finish);
}

before(() => {
  scratch = mkdtempSync(join(tmpdir(), 'wb08-launch-test-'));
  harness = join(scratch, 'LaunchHarness.exe');
  const fixture = readFileSync(resolve('tests/product/fixtures/wb08-native-launch-harness.cs'), 'utf8')
    .replace('/* STRUCT_SOURCE */', between('    [StructLayout(LayoutKind.Sequential)] struct SA', '    [DllImport('))
    .replace('/* CLOSE_SOURCE */', between('    static void Close(ref IntPtr h)', '    static FileStream Pipe('))
    .replace('/* RUN_SOURCE */', between('    static void Run(Dictionary<string,object> d)', '    static Thread Background('));
  const path = join(scratch, 'LaunchHarness.cs');
  writeFileSync(path, fixture);
  const compiler = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  const compiled = spawnSync(compiler, ['/nologo', '/codepage:65001', '/platform:x64', '/target:exe', '/reference:System.Web.Extensions.dll', `/out:${harness}`, path], { encoding: 'utf8', windowsHide: true });
  assert.equal(compiled.status, 0, compiled.stdout + compiled.stderr);
});
after(() => {
  if (!scratch) return;
  assert.equal(lstatSync(scratch).isSymbolicLink(), false);
  const actual = realpathSync(scratch), part = relative(realpathSync(tmpdir()), actual);
  assert.ok(part && !isAbsolute(part) && !part.startsWith('..') && part.startsWith('wb08-launch-test-'));
  rmSync(actual, { recursive: true, force: true });
});

function launch(engine, fault = '') {
  const result = spawnSync(harness, [engine, fault], { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  return JSON.parse(result.stdout);
}

for (const engine of ['markitdown', 'mineru']) {
  test(`${engine} launch inherits separate host-owned logs beside the three protocol pipes`, () => {
    const r = launch(engine);
    assert.equal(r.failure, null);
    assert.equal(r.logDirectory, 'C:\\recovery.logs');
    assert.deepEqual(r.sinks.map(s => s.name), ['C:\\recovery.logs\\job.stdout.log', 'C:\\recovery.logs\\job.stderr.log']);
    for (const log of r.sinks) {
      assert.equal(log.access, 0x40000000);
      assert.equal(log.share, 1);
      assert.equal(log.inherit, true);
      assert.equal(log.disposition, 1);
      assert.equal(log.flags, 0x80000000);
    }
    assert.deepEqual(r.handles, [10, 13, 15, 4294967336, 4294967337]);
    assert.equal(r.stdin, 10);
    assert.equal(r.stdout, 13);
    assert.equal(r.stderr, 15);
    assert.equal(r.environment.CASE_REDACTOR_STDOUT_HANDLE, '4294967336');
    assert.equal(r.environment.CASE_REDACTOR_STDERR_HANDLE, '4294967337');
    assert.deepEqual(Object.keys(r.environment).sort(), ['APPDATA', 'CASE_REDACTOR_STDOUT_HANDLE', 'CASE_REDACTOR_STDERR_HANDLE', 'LOCALAPPDATA', 'SystemRoot', 'TEMP', 'TMP', 'USERPROFILE', 'WINDIR'].sort());
    assert.equal(r.environment.TEMP, 'C:\\profile\\Temp');
    assert.equal(r.environment.USERPROFILE, 'C:\\profile');
    assert.equal(r.capCount, 0);
    assert.equal(r.capPointer, 0);
    assert.equal(r.attributeCount, 2);
    assert.equal(r.flags, 0x80000 | 0x400 | 0x08000000 | 0x4);
    assert.equal(r.inherit, true);
    assert.equal(r.cwd, engine === 'mineru' ? 'C:\\profile\\Temp' : 'C:\\case\\temp');
    assert.match(r.command, / -I -B -u /u);
    assert.deepEqual(r.order, ['create', 'assign', 'resume']);
    assert.equal(r.started, true);
    assert.equal(r.sinkDisposals, 2);
    assert.equal(r.sinkCloses, 2);
    assert.equal(r.closed.filter((value) => value === 4294967336).length, 1);
  });

  for (const fault of ['open', 'open-stderr', 'handles', 'create', 'assign', 'resume']) {
    test(`${engine} ${fault} failure closes the parent sink once before leaving Run`, () => {
      const r = launch(engine, fault);
      assert.equal(r.failure, 'HOST_NATIVE');
      assert.equal(r.started, false);
      assert.equal(r.sinkDisposals, fault === 'open' ? 1 : 2);
      assert.equal(r.sinkCloses, fault === 'open' ? 0 : fault === 'open-stderr' ? 1 : 2);
      assert.equal(r.closed.filter((value) => value === 4294967336).length, fault === 'open' ? 0 : 1);
      assert.equal(r.terminated, fault === 'assign' ? 1 : 0);
      assert.equal(r.reaps, fault === 'resume' ? 1 : 0);
      if (fault === 'open' || fault === 'open-stderr' || fault === 'handles') assert.deepEqual(r.order, []);
    });
  }

  test(`${engine} cancellation keeps parent sink ownership out of job teardown`, () => {
    const r = launch(engine, 'cancel');
    assert.equal(r.failure, null);
    assert.deepEqual(r.order, ['create', 'assign', 'resume', 'reap']);
    assert.equal(r.reaps, 1);
    assert.equal(r.sinkDisposals, 2);
    assert.equal(r.sinkCloses, 2);
  });
}

test('both native builders bind the shared stdio module to its actual source digest', async () => {
  const { buildSidecarHost } = await import('../../tools/windows/build-sidecar-host.mjs');
  const { buildMineruHost } = await import('../../tools/windows/build-mineru-host.mjs');
  // Stop only at the external compiler boundary: the actual builders must
  // enumerate/hash/write their full input tables before this deliberate stop.
  childProcess.spawnSync = () => ({ status: 91, stdout: 'TEST_COMPILER_STOP', stderr: '' });
  syncBuiltinESMExports();
  try {
    for (const [name, build] of [['Sidecar', buildSidecarHost], ['Mineru', buildMineruHost]]) {
      const outDir = join(scratch, `${name}-pins`);
      assert.throws(() => build({ outDir }), /TEST_COMPILER_STOP/u);
      const integrity = readFileSync(join(outDir, `${name}Integrity.cs`), 'utf8');
      const pins = new Map([...integrity.matchAll(/\{"([^"\r\n]+)","([a-f0-9]{64})"\}/gu)].map((match) => [match[1], match[2]]));
      assert.ok(pins.has(modulePath), `${name} host must authenticate the shared stdio module before import`);
      assert.equal(pins.get(modulePath), createHash('sha256').update(readFileSync(resolve(modulePath))).digest('hex'));
    }
  } finally {
    childProcess.spawnSync = spawnSync;
    syncBuiltinESMExports();
  }
});

test('portable startup completeness requires the shared stdio module', () => {
  assert.ok(REQUIRED_ENTRIES.includes(modulePath), 'an archive missing the worker startup module must fail the required-entry gate');
});

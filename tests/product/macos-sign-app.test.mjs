import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

const signer = new URL('../../tools/macos/sign-macos-code.mjs', import.meta.url);
const electron = 'Contents/Frameworks/Electron.app';
const framework = electron + '/Contents/Frameworks/Electron Framework.framework';
const renderer = electron + '/Contents/Frameworks/Electron Helper (Renderer).app';
const gpu = electron + '/Contents/Frameworks/Electron Helper (GPU).app';
const resources = 'Contents/Resources/app';
const crashpad = framework + '/Versions/A/Helpers/chrome_crashpad_handler';
const runtime = resources + '/.runtime/python';
const standalone = [crashpad, runtime + '/bin/python3.12', runtime + '/lib/libpython.dylib',
  runtime + '/lib/site-packages/paddle/core.cpython-312-darwin.so',
  ...['SidecarHost', 'PathBroker', 'MineruHost', 'SecretPrompt'].map(name => resources + '/out/native/macos/' + name)];

function thin(type = 2) {
  const bytes = Buffer.alloc(64);
  bytes.writeUInt32LE(0xfeedfacf);
  bytes.writeUInt32LE(0x0100000c, 4);
  bytes.writeUInt32LE(type, 12);
  return bytes;
}
function fat(member) {
  const bytes = Buffer.alloc(32 + member.length);
  bytes.writeUInt32BE(0xcafebabe);
  bytes.writeUInt32BE(1, 4);
  bytes.writeUInt32BE(0x0100000c, 8);
  bytes.writeUInt32BE(32, 16);
  bytes.writeUInt32BE(member.length, 20);
  member.copy(bytes, 32);
  return bytes;
}
function fixture(t) {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'codesign test ')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const app = join(dir, '材料 脱敏.app');
  function write(path, data) {
    const absolute = join(app, path);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, data);
  }
  function bundle(path, executable) {
    write(path + 'Contents/Info.plist', JSON.stringify({ CFBundleExecutable: executable }));
    write(path + 'Contents/MacOS/' + executable, thin());
  }
  bundle('', '启动器');
  bundle(electron + '/', 'Electron');
  bundle(renderer + '/', 'Electron Helper (Renderer)');
  for (const version of ['A', 'B']) {
    const base = framework + '/Versions/' + version;
    write(base + '/Resources/Info.plist', '{"CFBundleExecutable":"Electron Framework"}');
    write(base + '/Electron Framework', thin(6));
  }
  for (const path of standalone) write(path, path.endsWith('.so') ? fat(thin(8)) : thin());
  write(runtime + '/lib/libstatic.a', fat(Buffer.from('!<arch>\n')));
  write(runtime + '/lib/build.o', thin(1));
  write(runtime + '/lib/C.class', Buffer.from('cafebabe0000004100200000', 'hex'));
  write(runtime + '/bin/pip', '#!/bin/sh\nexit 0\n');
  const args = [];
  function run(file, argv) {
    if (file === '/usr/bin/plutil') return readFileSync(argv.at(-1), 'utf8');
    args.push(argv);
  }
  return { app, args, run, write };
}

test('signs each nested code object before its container, verifies Resource code, and reseals the manifest', async t => {
  assert.ok(existsSync(signer), 'Missing macOS signer implementation');
  const { signMacOSApp } = await import(signer);
  const { app, args, run } = fixture(t);
  const identity = 'A'.repeat(40);
  const keychain = join(dirname(app), 'CI signing.keychain-db');
  signMacOSApp({ app, mode: 'release', identity, keychain }, run);
  const index = (part, path) => args.findIndex(a => a.includes(part) && a.at(-1) === join(app, path));
  const signing = args.filter(a => a.includes('--sign'));
  for (const a of signing) {
    assert.equal(a[a.indexOf('--sign') + 1], identity);
    assert.equal(a[a.indexOf('--options') + 1], 'runtime');
    assert.ok(a.includes('--timestamp'));
    assert.equal(a[a.indexOf('--keychain') + 1], keychain);
    assert.ok(!a.includes('--deep'));
  }
  for (const path of standalone) {
    assert.notEqual(index('--sign', path), -1, 'unsigned ' + path);
    assert.ok(index('--verify', path) > index('--sign', ''), 'missing post-seal verification ' + path);
  }
  const versions = signing.filter(a => a.at(-1) === join(app, framework));
  assert.deepEqual(versions.map(a => a[a.indexOf('--bundle-version') + 1]).sort(), ['A', 'B']);
  assert.ok(index('--sign', crashpad) < index('--sign', framework));
  for (const path of [renderer, framework]) assert.ok(index('--sign', path) < index('--sign', electron));
  assert.ok(index('--sign', electron) < index('--write-manifest', ''));
  assert.ok(index('--write-manifest', '') < index('--sign', ''));
  assert.ok(index('--sign', '') < index('--verify', ''));
  assert.ok(args.at(-1).includes('--verify-manifest'));
  assert.ok(args.filter(a => a.includes('--verify-manifest') || a.includes('--write-manifest'))
    .every(a => a.includes('--require-real')));
  assert.ok(args.filter(a => a.includes('--verify')).every(a => a.includes('--strict')));
  for (const path of ['', electron]) {
    const a = args[index('--verify', path)];
    assert.ok(a.includes('--deep'));
    assert.ok(a.includes('--verbose=4'));
  }
  assert.deepEqual(signing.filter(a => a.includes('--entitlements')).map(a => a.at(-1)).sort(),
    [join(app, renderer), join(app, electron)].sort());
  const plist = signing.find(a => a.includes('--entitlements'));
  assert.deepEqual([...readFileSync(plist[plist.indexOf('--entitlements') + 1], 'utf8').matchAll(/<key>(.*?)<\/key>/gu)]
    .map(m => m[1]), ['com.apple.security.cs.allow-jit']);
  for (const path of ['Contents/MacOS/启动器', electron + '/Contents/MacOS/Electron',
    framework + '/Versions/A/Electron Framework', runtime + '/lib/C.class',
    runtime + '/lib/libstatic.a', runtime + '/lib/build.o', runtime + '/bin/pip'])
    assert.equal(index('--sign', path), -1, 'unexpected standalone signature ' + path);
});

test('signs nested helpers and framework versions by bundle name when their executable key is absent', async t => {
  const { signMacOSApp } = await import(signer);
  const { app, args, run, write } = fixture(t);
  const helperMain = gpu + '/Contents/MacOS/Electron Helper (GPU)';
  const frameworkMain = framework + '/Versions/A/Electron Framework';
  write(gpu + '/Contents/Info.plist', '{}');
  write(helperMain, thin());
  write(framework + '/Versions/A/Resources/Info.plist', '{}');
  signMacOSApp({ app }, run);
  for (const flag of ['--sign', '--verify']) {
    const calls = args.filter(a => a.includes(flag));
    assert.ok(calls.some(a => a.at(-1) === join(app, gpu)));
    assert.ok(calls.some(a => a.at(-1) === join(app, framework) && a.includes('A')));
    for (const main of [helperMain, frameworkMain])
      assert.ok(!calls.some(a => a.at(-1) === join(app, main)));
  }
});

test('only infers an exact Mach-O for a missing key and diagnoses invalid or unresolved declarations', async t => {
  const { signMacOSApp } = await import(signer);
  const { app, args, run, write } = fixture(t);
  const info = gpu + '/Contents/Info.plist';
  const main = gpu + '/Contents/MacOS/Electron Helper (GPU)';
  write(main, 'not a Mach-O');
  write(gpu + '/Contents/MacOS/other', thin());
  for (const value of [undefined, null, '', '.', '..', 'a/b', 'a\\b', 'a\0b', 'other-missing']) {
    if (value !== undefined) write(main, thin());
    write(info, JSON.stringify({ CFBundleExecutable: value }));
    assert.throws(() => signMacOSApp({ app }, run), err =>
      !err.message.includes('\0') && err.message.includes(join(app, info)) && err.message.includes('CFBundleExecutable')
      && err.message.includes(String(JSON.stringify(value))));
  }
  assert.ok(!args.some(a => a.includes('--sign')));
});

test('ad hoc uses no credential or timestamp and a failing nested signature prevents sealing', async t => {
  assert.ok(existsSync(signer), 'Missing macOS signer implementation');
  const { signMacOSApp } = await import(signer);
  const { app, args, run } = fixture(t);
  assert.throws(() => signMacOSApp({ app, mode: 'release' }, run), /identity/i);
  assert.throws(() => signMacOSApp({ app, mode: 'release', identity: '-' }, run), /identity/i);
  assert.throws(() => signMacOSApp({ app, mode: 'adhoc' }, (file, a) => {
    const result = run(file, a);
    if (a.includes('--sign') && a.at(-1) === join(app, crashpad)) throw Error('crashpad signing failed');
    return result;
  }), /crashpad signing failed/);
  assert.ok(args.some(a => a.includes('--sign')));
  for (const a of args.filter(a => a.includes('--sign'))) {
    assert.equal(a[a.indexOf('--sign') + 1], '-');
    assert.ok(a.includes('--timestamp=none'));
    assert.ok(!a.includes('--keychain'));
  }
  assert.ok(!args.some(a => a.includes('--write-manifest') || (a.includes('--sign') && a.at(-1) === app)));
});

test('mounted verification fails on an invalid Resource extension without writing anything', async t => {
  assert.ok(existsSync(signer), 'Missing macOS signer implementation');
  const { signMacOSApp } = await import(signer);
  const { app, args, run } = fixture(t);
  assert.throws(() => signMacOSApp({ app, verifyOnly: true }, (file, a) => {
    const result = run(file, a);
    if (a.includes('--verify') && a.at(-1).endsWith('.so')) throw Error('invalid Python extension');
    return result;
  }), /invalid Python extension/);
  assert.ok(!args.some(a => a.includes('--sign') || a.includes('--write-manifest')));
});

test('discovery keeps framework aliases intact', async t => {
  assert.ok(existsSync(signer), 'Missing macOS signer implementation');
  const { signMacOSApp } = await import(signer);
  const { app, args, run } = fixture(t);
  try {
    symlinkSync('A', join(app, framework, 'Versions/Current'), 'dir');
    symlinkSync('Versions/Current/Electron Framework', join(app, framework, 'Electron Framework'));
  } catch (error) {
    if (process.platform === 'win32' && error.code === 'EPERM') { t.skip('Windows cannot create symbolic links'); return; }
    throw error;
  }
  signMacOSApp({ app, mode: 'adhoc' }, run);
  assert.ok(!args.some(a => a.at(-1).includes('Current') || a.includes('Current')));
});

test('an external directory link fails before the first signature write', async t => {
  const { signMacOSApp } = await import(signer);
  const { app, args, run } = fixture(t);
  symlinkSync(dirname(app), join(app, 'Contents/Resources/outside'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => signMacOSApp({ app, mode: 'adhoc' }, run), /symlink/i);
  assert.ok(!args.some(a => a.includes('--sign')));
});

test('Apple codesign accepts the sealed fixture and detects unsigned code in Resources after a fresh outer seal',
  { skip: process.platform !== 'darwin' && 'requires macOS codesign and clang' }, async t => {
    const { buildMacOSAppBundle, writeMacOSManifest } = await import('../../tools/macos/build-macos-app.mjs');
    const { signMacOSApp } = await import(signer);
    const dir = mkdtempSync(join(tmpdir(), 'real apple signatures '));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const app = buildMacOSAppBundle({ synthetic: true, outDir: dir });
    const source = join(dir, 'minimal.c');
    writeFileSync(source, 'int main(void) { return 0; }\n');
    const binary = join(dir, 'tiny');
    const library = join(dir, 'tiny.dylib');
    for (const [out, flags] of [[binary, []], [library, ['-dynamiclib']]])
      execFileSync('/usr/bin/xcrun', ['clang', ...flags, source, '-o', out]);
    function copy(path, from) {
      mkdirSync(dirname(join(app, path)), { recursive: true });
      copyFileSync(from, join(app, path));
    }
    function plist(path, id, name, type) {
      const values = { CFBundleIdentifier: id, CFBundleVersion: '1',
        CFBundlePackageType: type };
      if (name !== undefined) values.CFBundleExecutable = name;
      const items = Object.entries(values).map(([key, value]) => '<key>' + key + '</key><string>' + value + '</string>');
      mkdirSync(dirname(join(app, path)), { recursive: true });
      writeFileSync(join(app, path), '<?xml version="1.0"?><plist version="1.0"><dict>' + items.join('') + '</dict></plist>');
    }
    const libPath = runtime + '/lib/site-packages/test/unlisted.so';
    copy('Contents/MacOS/材料脱敏助手', binary);
    copy(electron + '/Contents/MacOS/Electron', binary);
    plist(electron + '/Contents/Info.plist', 'org.test.electron', 'Electron', 'APPL');
    copy(gpu + '/Contents/MacOS/Electron Helper (GPU)', binary);
    plist(gpu + '/Contents/Info.plist', 'org.test.helper.gpu', undefined, 'APPL');
    copy(framework + '/Versions/A/Electron Framework', library);
    plist(framework + '/Versions/A/Resources/Info.plist', 'org.test.framework', 'Electron Framework', 'FMWK');
    symlinkSync('A', join(app, framework, 'Versions/Current'));
    symlinkSync('Versions/Current/Resources', join(app, framework, 'Resources'));
    symlinkSync('Versions/Current/Electron Framework', join(app, framework, 'Electron Framework'));
    copy(crashpad, binary);
    copy(libPath, library);
    writeMacOSManifest(app);
    // The CLI must refuse a synthetic app. For this fixture only, admit its test
    // receipt to the manifest tool; every code signature below uses Apple's binaries.
    assert.throws(() => signMacOSApp({ app, mode: 'adhoc' }), /verify-manifest/u);
    const runFixture = (file, args) => execFileSync(file,
      file === process.execPath ? args.filter(arg => arg !== '--require-real') : args, { encoding: 'utf8' });
    signMacOSApp({ app, mode: 'adhoc' }, runFixture);
    signMacOSApp({ app, verifyOnly: true }, runFixture);
    execFileSync('/usr/bin/codesign', ['--remove-signature', join(app, libPath)]);
    writeMacOSManifest(app);
    execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', '--timestamp=none', app]);
    execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
    assert.throws(() => signMacOSApp({ app, verifyOnly: true }, runFixture), /codesign.*unlisted\.so/su);
  });

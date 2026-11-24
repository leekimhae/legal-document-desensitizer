import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { verifyCandidate } from './candidate.mjs';

const [, , archive, asciiArgument, unicodeArgument, recoveryArgument] = process.argv;
assert.ok(process.platform === 'win32' && recoveryArgument,
  'Usage: node probe-path.mjs <zip> <ASCII package> <Chinese package> <new empty recovery directory>');
const ascii = resolve(asciiArgument), unicode = resolve(unicodeArgument), recovery = resolve(recoveryArgument);
assert.match(ascii, /^[\x20-\x7e]+$/u);
assert.match(unicode, /\p{Script=Han}/u);
const identities = [await verifyCandidate(archive, ascii), await verifyCandidate(archive, unicode)];
await mkdir(recovery);

function run(program, args, options) {
  const result = spawnSync(program, args, { windowsHide: true, timeout: 90_000, ...options });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}

function launcher(install, args, invokeWithCall = false) {
  const command = (invokeWithCall ? 'call ' : '') + 'start-portable.cmd' + args;
  const result = run(process.env.ComSpec, ['/d', '/c', command], { cwd: install });
  assert.equal(result.stderr.length, 0, result.stderr.toString());
  return { exit: result.status, asciiGuard: result.stdout.includes(Buffer.from('ASCII')),
    selfCheck: result.stdout.includes(Buffer.from('PORTABLE-SELF-CHECK-OK')) };
}

function launcherScript(install) {
  const result = run(join(install, 'runtime/electron/electron.exe'),
    [join(install, 'tools/portable-start.mjs')], {
      cwd: install, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    });
  assert.equal(result.stderr.length, 0);
  return { exit: result.status, asciiGuard: result.stdout.includes(Buffer.from('ASCII')) };
}

function nativeRecovery(install) {
  // Same length-prefixed host.recover message used by recoverNativeHost in Main.
  const body = Buffer.from(JSON.stringify({ protocolVersion: 1, type: 'host.recover',
    installRoot: install, recoveryRoot: recovery }));
  const size = Buffer.alloc(4);
  size.writeUInt32BE(body.length);
  const result = run(join(install, 'out/native/MineruHost.exe'), [], { cwd: install,
    input: Buffer.concat([size, body]) });
  assert.ok(result.stdout.length > 4, 'No native recovery event');
  assert.equal(result.stdout.readUInt32BE(), result.stdout.length - 4);
  assert.equal(result.stderr.length, 0);
  const event = JSON.parse(result.stdout.subarray(4).toString('utf8'));
  return { exit: result.status, event: event.event, code: event.code, jobs: event.jobs };
}

const observations = {
  ascii: { launcherSelfCheck: launcher(ascii, ' --self-check'), recovery: nativeRecovery(ascii) },
  chinese: { launcher: launcher(unicode, ''), launcherSelfCheck: launcher(unicode, ' --self-check'),
    launcherViaCall: launcher(unicode, '', true),
    launcherScript: launcherScript(unicode), recovery: nativeRecovery(unicode) },
};
console.log(JSON.stringify({ identities, observations }, null, 2));
assert.deepEqual(observations.ascii.launcherSelfCheck, { exit: 0, asciiGuard: false, selfCheck: true });
assert.deepEqual(observations.ascii.recovery, { exit: 0, event: 'recovered', code: undefined, jobs: 0 });
for (const result of [observations.chinese.launcher, observations.chinese.launcherSelfCheck])
  assert.deepEqual(result, { exit: 0, asciiGuard: true, selfCheck: false });
assert.deepEqual(observations.chinese.launcherViaCall, { exit: 2, asciiGuard: true, selfCheck: false });
assert.deepEqual(observations.chinese.launcherScript, { exit: 2, asciiGuard: true });
assert.equal(observations.chinese.recovery.event, 'failed');
assert.equal(observations.chinese.recovery.code, 'HOST_PATH');
assert.notEqual(observations.chinese.recovery.exit, 0);
assert.deepEqual(await readdir(recovery), []);

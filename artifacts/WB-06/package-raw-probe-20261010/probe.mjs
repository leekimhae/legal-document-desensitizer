import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {readFile, writeFile, mkdir, readdir, lstat} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const maximum = 1048576;
function frame(value) {
  const body = Buffer.from(JSON.stringify(value));
  assert.ok(body.length > 0 && body.length <= maximum);
  const header = Buffer.alloc(4); header.writeUInt32BE(body.length);
  return Buffer.concat([header, body]);
}
function decode(buffer) {
  const events = []; let at = 0;
  while (at < buffer.length) {
    assert.ok(at + 4 <= buffer.length, 'truncated frame header');
    const n = buffer.readUInt32BE(at); at += 4;
    assert.ok(n > 0 && n <= maximum, 'invalid frame length');
    assert.ok(at + n <= buffer.length, 'truncated frame body');
    events.push(JSON.parse(buffer.subarray(at, at + n).toString('utf8'))); at += n;
  }
  return events;
}
const sentinel = {protocolVersion: 1, type: 'host', event: 'failed', code: 'HOST_IO'};
const check = frame(sentinel);
assert.deepEqual([...check.subarray(0, 4)], [0, 0, 0, Buffer.byteLength(JSON.stringify(sentinel))]);
assert.deepEqual(decode(check), [sentinel]);
assert.throws(() => decode(check.subarray(0, -1)), /truncated frame body/);
const wrong = Buffer.from(check); wrong.writeUInt32LE(check.length - 4);
assert.throws(() => decode(wrong), /invalid frame length/);
if (process.argv.includes('--self-check')) { console.log('Framing checks 4/4; no native process invoked'); process.exit(0); }
const install = 'C:/Users/29628/AppData/Local/Temp/wb05-final-temp-g6FkJJ/wb05-packaged-G7RHMq/package/法律文书脱敏助手-便携版';
const executable = join(install, 'out/native/MineruHost.exe');
assert.ok((await lstat(executable)).isFile());
const recoveryRoot = join(here, 'owned-recovery');
await assert.rejects(lstat(recoveryRoot), {code: 'ENOENT'}); await mkdir(recoveryRoot);
const jobId = randomUUID();
const input = Buffer.concat([
  frame({protocolVersion: 1, type: 'host.prepare', jobId, installRoot: install, recoveryRoot}),
  frame({protocolVersion: 1, type: 'host.cleanup', jobId}),
]);
await writeFile(join(here, 'request.bin'), input, {flag: 'wx'});
const startedAt = new Date().toISOString();
const child = spawnSync(executable, [], {cwd: install, windowsHide: true, timeout: 120000, maxBuffer: 2 * maximum,
  env: {SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR ?? process.env.SystemRoot}, input});
const output = child.stdout ?? Buffer.alloc(0);
// Persist observations before interpreting the protocol, including malformed output.
await writeFile(join(here, 'stdout.bin'), output, {flag: 'wx'});
await writeFile(join(here, 'stderr.log'), child.stderr ?? Buffer.alloc(0), {flag: 'wx'});
let events = [], decodeError = null;
try { events = decode(output); } catch (error) { decodeError = error.message; }
const receipt = {task: 'WB-06', scope: 'original-packaged-prepare-with-queued-cleanup-only', formalAcceptance: false, closed: false,
  startedAt, endedAt: new Date().toISOString(), jobId, installRoot: install, recoveryRoot,
  executableSha256: createHash('sha256').update(await readFile(executable)).digest('hex'),
  exitCode: child.status, signal: child.signal, error: child.error?.message ?? null, decodeError, events,
  workerRequested: false, cleanupQueued: true, recoveryFiles: await readdir(recoveryRoot),
  stdoutSha256: createHash('sha256').update(output).digest('hex'), stderrBytes: child.stderr?.length ?? 0};
await writeFile(join(here, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify(receipt));
process.exitCode = child.status ?? 1;

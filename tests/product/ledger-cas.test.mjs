import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// D1's two mechanisms, both read off the real native broker rather than asserted
// about it: the append that has to notice "the content changed since I read it"
// (identity binding alone cannot - an in-place append leaves the file index
// alone), and the machine-wide mutex whose release on a killed holder is the OS's
// abandonment, not a file anyone deletes.

const ROOT = process.cwd();
const EXE = join(ROOT, 'out/native/PathBroker.exe');
const normalized = (bytes) => createHash('sha256').update(bytes.toString('utf8').replace(/\r\n?/g, '\n'), 'utf8').digest('hex');

function rawBroker() {
  const child = spawn(EXE, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let buffer = '';
  const pending = new Map();
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\n')) >= 0) {
      const line = JSON.parse(buffer.slice(0, end)); buffer = buffer.slice(end + 1);
      pending.get(line.id)?.(line); pending.delete(line.id);
    }
  });
  return {
    child,
    call: (message) => new Promise((resolve) => { const id = randomUUID(); pending.set(id, resolve); child.stdin.write(`${JSON.stringify({ id, ...message })}\n`); }),
  };
}

test('two writers that read the same bytes: exactly one append wins, the other is named', async (t) => {
  const { NativePathBroker } = await import('../../desktop/electron/paths/native-broker.ts');
  const root = await mkdtemp(join(tmpdir(), 'wb02-cas-'));
  const first = new NativePathBroker(); const second = new NativePathBroker();
  t.after(async () => { await first.close(); await second.close(); await rm(root, { recursive: true, force: true }); });
  const ledger = join(root, 'ledger.jsonl');
  await writeFile(ledger, '{"seq":1}\n');
  const anchor = (await first.inspect(root)).identity;

  // Both writers take their readings before either of them writes, which is the
  // only ordering in which CAS is what decides.  Taken after a write, the second
  // writer would fail the identity check instead, and the test would prove
  // something easier.
  const stale = { anchor: root, anchorIdentity: anchor, expectedBytes: (await readFile(ledger)).length, expectedDigest: normalized(await readFile(ledger)) };
  const identity = (await first.inspect(ledger, { anchor: root, anchorIdentity: anchor })).identity;

  await first.append(ledger, Buffer.from('{"seq":2}\n'), { ...stale, identity });
  await assert.rejects(second.append(ledger, Buffer.from('{"seq":2}\n'), { ...stale, identity }), { code: 'PATH_CHANGED' });

  const lines = (await readFile(ledger, 'utf8')).split('\n').filter(Boolean);
  // The second writer's bytes are absent, not merely its error code returned: a
  // refusal that still appended would be the duplicate this mechanism exists to
  // prevent.
  assert.deepEqual(lines, ['{"seq":1}', '{"seq":2}']);

  // A writer that reads *after* the first write succeeds, so the refusal was the
  // stale reading and not "append never works".
  await second.append(ledger, Buffer.from('{"seq":3}\n'), { anchor: root, anchorIdentity: anchor,
    identity: (await second.inspect(ledger, { anchor: root, anchorIdentity: anchor })).identity,
    expectedBytes: (await readFile(ledger)).length, expectedDigest: normalized(await readFile(ledger)) });
  assert.equal((await readFile(ledger, 'utf8')).split('\n').filter(Boolean).length, 3);
});

test('append never creates the file it appends to', async (t) => {
  const { NativePathBroker } = await import('../../desktop/electron/paths/native-broker.ts');
  const root = await mkdtemp(join(tmpdir(), 'wb02-append-'));
  const broker = new NativePathBroker();
  t.after(async () => { await broker.close(); await rm(root, { recursive: true, force: true }); });
  const anchor = (await broker.inspect(root)).identity;
  const missing = join(root, 'not-there.jsonl');
  await assert.rejects(broker.append(missing, Buffer.from('x\n'), { anchor: root, anchorIdentity: anchor,
    identity: '00000000:0000000000000000', expectedBytes: 0, expectedDigest: normalized(Buffer.from('')) }), { code: 'PATH_IO' });
  // The two creation paths stay separate on purpose: `write` creates exclusively,
  // `append` refuses.  If append could create, the "first line" case would have two
  // competing implementations and one of them would be the non-atomic one.
  await assert.rejects(readFile(missing), { code: 'ENOENT' });
  await broker.writeNew(missing, Buffer.from('x\n'), { anchor: root, anchorIdentity: anchor });
  await assert.rejects(broker.writeNew(missing, Buffer.from('y\n'), { anchor: root, anchorIdentity: anchor }), { code: 'PATH_COLLISION' });
});

test('the case lock excludes a second instance, and a killed holder is released by the OS', async (t) => {
  const { NativePathBroker } = await import('../../desktop/electron/paths/native-broker.ts');
  const root = await mkdtemp(join(tmpdir(), 'wb02-lock-')); await mkdir(join(root, 'case'), { recursive: true });
  const caseRoot = join(root, 'case');
  const child = rawBroker();
  const other = new NativePathBroker();
  t.after(async () => { await other.close(); await rm(root, { recursive: true, force: true }); });

  const held = await child.call({ op: 'lock', path: caseRoot, access: 'workspace' });
  assert.equal(held.ok, true);
  // A second instance is refused, and the refusal is about the mutex rather than
  // about anything either process wrote down: the key is the directory's file
  // identity, so no path string and no PID takes part.
  await assert.rejects(other.lock(caseRoot, 'workspace'), { code: 'PATH_BUSY' });

  // Killing the holder is not a graceful exit, so the mutex is abandoned rather
  // than released.  The next acquisition has to succeed anyway, and the code path
  // that makes it succeed is the `AbandonedMutexException` branch - which is why
  // "delete the lock file" is not a recovery step: there is no lock file.
  child.child.kill();
  await new Promise((resolve) => child.child.once('exit', resolve));
  await other.lock(caseRoot, 'workspace');
  await other.lock(caseRoot, 'workspace', true);

  // And with nothing held at all, lock/unlock still work - so nothing in the flow
  // can be relying on a file that would have to be read first.
  await other.lock(caseRoot, 'workspace');
  await other.lock(caseRoot, 'workspace', true);
});

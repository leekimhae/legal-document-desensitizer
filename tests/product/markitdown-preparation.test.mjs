import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, symlink, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createMarkitdownTrace } from '../../desktop/electron/sidecar/markitdown-diagnostics.ts';
import { MarkitdownPrepareGate } from '../../desktop/electron/sidecar/markitdown-prepare.ts';

test('waiting siblings can cancel without starting native work or releasing the owner', async () => {
  const gate = new MarkitdownPrepareGate(), signal = new AbortController().signal;
  const release = await gate.acquire(signal);
  const queued = new AbortController(), waiting = gate.acquire(queued.signal);
  queued.abort();
  await assert.rejects(waiting, {name:'AbortError'});
  let acquired = false;
  const next = gate.acquire(signal).then(done => { acquired = true; return done; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(acquired, false);
  release(true);
  const second = await next;
  release(false); // A late finalizer cannot release or poison its successor.
  second(true);
  (await gate.acquire(signal))(true);
});

test('unproven cleanup before worker start refuses waiting and future siblings', async () => {
  const gate = new MarkitdownPrepareGate(), signal = new AbortController().signal;
  const release = await gate.acquire(signal), waiting = gate.acquire(signal);
  release(false);
  await assert.rejects(waiting, {code:'ISOLATION_REQUIRED'});
  await assert.rejects(gate.acquire(signal), {code:'ISOLATION_REQUIRED'});
});

test('per-job trace has closed fields and codes, records expiration live, and keeps it through cleanup failure', async t => {
  const root = await mkdtemp(join(tmpdir(),'markitdown-trace-'));
  t.after(() => rm(root,{recursive:true,force:true}));
  const workspaceRoot = join(root,'internal'), id = randomUUID();
  await mkdir(workspaceRoot);
  const trace = createMarkitdownTrace(workspaceRoot,id), path = join(root,'markitdown-diagnostics',id+'.jsonl');
  const rows = async () => (await readFile(path,'utf8')).trim().split('\n').map(JSON.parse);
  trace.note('prepared','reached');trace.note('prepared','reached');
  trace.note('private filename','reached');
  trace.note('grant-applied','private contents');
  trace.note('grant-applied','expired','TIMEOUT');
  assert.equal((await rows()).at(-1).firstExpiredPhase,'grant-applied');
  trace.note('cleaned','expired','TIMEOUT');
  trace.finish('C:\\private\\material.txt');trace.finish('second finish');
  const lines=await rows();
  assert.deepEqual(lines.map(r=>r.event),['reached','reached','expired','final']);
  assert.equal(lines.at(-1).firstExpiredPhase,'grant-applied');assert.equal(lines.at(-1).code,'UNKNOWN_CODE');
  assert.doesNotMatch(JSON.stringify(lines),/private|material|second finish/);
  for(const [i,row] of lines.entries()){
    assert.deepEqual(Object.keys(row).sort(),['code','elapsedMs','event','firstExpiredPhase','phase']);
    assert.ok(Number.isInteger(row.elapsedMs) && row.elapsedMs >= (lines[i-1]?.elapsedMs??0));
  }
});

test('a redirected diagnostic directory cannot receive records', async t => {
  const root = await mkdtemp(join(tmpdir(),'markitdown-trace-'));
  t.after(() => rm(root,{recursive:true,force:true}));
  const target=join(root,'unrelated');
  await mkdir(target);await mkdir(join(root,'internal'));
  await symlink(target,join(root,'markitdown-diagnostics'),process.platform==='win32'?'junction':'dir');
  const trace=createMarkitdownTrace(join(root,'internal'),randomUUID());
  trace.note('prepared','reached');trace.finish();
  assert.deepEqual(await readdir(target),[]);
});

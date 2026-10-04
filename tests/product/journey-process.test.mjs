import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, relative, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { runJourneyProcess } from '../../tools/portable/journey-process.mjs';

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (error) {
  if (error.code === 'ESRCH') return false; throw error;
} };
test('journey timeout terminates the owned descendant before reporting completion', async () => {
  const root = await mkdtemp(join(tmpdir(), 'wb04a-journey-process-'));
  const pidPath = join(root, 'descendant.json'); let descendant;
  try {
    const script = `const {spawn}=require('node:child_process');const fs=require('node:fs');
      const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',windowsHide:true});
      fs.writeFileSync(${JSON.stringify(pidPath)},JSON.stringify({pid:child.pid}));setInterval(()=>{},1000);`;
    const pending = runJourneyProcess(process.execPath, ['-e', script], {
      cwd: root, env: process.env, limitMs: 2_000, outputPath: join(root, 'child.log'), name: 'fixture' });
    for (let retry = 0; retry < 20; retry += 1) {
      try { descendant = JSON.parse(await readFile(pidPath, 'utf8')).pid; break; }
      catch { await new Promise((done) => setTimeout(done, 50)); }
    }
    assert.ok(descendant); assert.equal(alive(descendant), true, 'fixture descendant must initially be alive');
    const result = await pending;
    descendant = JSON.parse(await readFile(pidPath, 'utf8')).pid;
    assert.equal(result.timedOut, true);
    assert.equal(alive(descendant), false, 'timed-out child left its descendant running');
    assert.equal(result.abandoned, false);
    assert.equal(result.treeCleanup.status, 0);
  } finally {
    if (!descendant) try { descendant = JSON.parse(await readFile(pidPath, 'utf8')).pid; } catch { /* never launched */ }
    if (descendant && alive(descendant)) spawnSync('taskkill.exe', ['/PID', String(descendant), '/T', '/F'], { windowsHide: true });
    const owned = relative(tmpdir(), root); assert.ok(!isAbsolute(owned) && /^wb04a-journey-process-[\w-]+$/u.test(owned));
    await rm(root, { recursive: true, force: true });
  }
});

test('an exited leader with undrained inherited pipes cannot trigger a kill against its old PID', async () => {
  const root = await mkdtemp(join(tmpdir(), 'wb04a-journey-process-'));
  const leader = new EventEmitter(); let terminations = 0;
  Object.assign(leader, { pid: 1234567, exitCode: null, signalCode: null,
    stdout: new PassThrough(), stderr: new PassThrough(), unref() {} });
  try {
    const result = await runJourneyProcess('synthetic-leader', [], { cwd: root, env: process.env,
      limitMs: 30, drainMs: 20, outputPath: join(root, 'child.log'), name: 'fixture',
      spawnProcess: () => { queueMicrotask(() => { leader.exitCode = 0; leader.emit('exit', 0, null); }); return leader; },
      terminateOwnedTree: () => { terminations += 1; return { status: 0 }; } });
    assert.equal(terminations, 0, 'already-exited PID must never be sent to taskkill');
    assert.equal(result.timedOut, true); assert.equal(result.abandoned, true);
    assert.equal(result.treeCleanup.error, 'LEADER_ALREADY_EXITED');
  } finally {
    const owned = relative(tmpdir(), root); assert.ok(!isAbsolute(owned) && /^wb04a-journey-process-[\w-]+$/u.test(owned));
    await rm(root, { recursive: true, force: true });
  }
});

test('journey records normal nonzero exits and launch failures without calling them timeouts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'wb04a-journey-process-'));
  try {
    const options = { cwd: root, env: process.env, limitMs: 2_000,
      outputPath: join(root, 'child.log'), name: 'fixture' };
    const exited = await runJourneyProcess(process.execPath, ['-e', "console.error('expected failure');process.exit(7)"], options);
    assert.equal(exited.exitCode, 7); assert.equal(exited.timedOut, false);
    assert.equal(exited.abandoned, false); assert.equal(exited.treeCleanup, null);
    assert.match(await readFile(options.outputPath, 'utf8'), /expected failure/u);
    const missing = await runJourneyProcess(join(root, 'missing-fixture.exe'), [], options);
    assert.equal(missing.launchError.code, 'ENOENT'); assert.equal(missing.timedOut, false);
    assert.equal(missing.abandoned, false); assert.equal(missing.treeCleanup, null);
  } finally {
    const owned = relative(tmpdir(), root); assert.ok(!isAbsolute(owned) && /^wb04a-journey-process-[\w-]+$/u.test(owned));
    await rm(root, { recursive: true, force: true });
  }
});

import { spawn, spawnSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';

function terminateTree(child) {
  if (process.platform === 'win32') {
    const killed = spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'],
      { encoding: 'utf8', windowsHide: true, timeout: 10_000 });
    return { method: 'taskkill /PID <owned PID> /T /F', status: killed.status,
      error: killed.error?.code ?? null, output: `${killed.stdout ?? ''}${killed.stderr ?? ''}` };
  }
  try { process.kill(-child.pid, 'SIGKILL'); return { method: 'owned process group SIGKILL', status: 0 }; }
  catch (error) { return { method: 'owned process group SIGKILL', status: null, error: error.code }; }
}

export async function runJourneyProcess(command, args, { cwd, env, limitMs, outputPath, name,
  drainMs = 20_000, spawnProcess = spawn, terminateOwnedTree = terminateTree }) {
  return await new Promise((done, fail) => {
    const child = spawnProcess(command, args, { cwd, env, windowsHide: true,
      detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '', timedOut = false, treeCleanup = null, launchError = null, drainTimer, settled = false;
    const collect = (bytes) => { if (output.length < 8 * 1024 * 1024) output += String(bytes); };
    child.stdout.on('data', collect); child.stderr.on('data', collect);
    const finish = async (exitCode, signal, abandoned) => {
      if (settled) return; settled = true; clearTimeout(timer); clearTimeout(drainTimer);
      if (abandoned) { child.stdout.destroy(); child.stderr.destroy(); child.unref(); }
      try { await writeFile(outputPath, output); done({ name, pid: child.pid, exitCode, signal,
        timedOut, treeCleanup, launchError, abandoned, outputPath }); }
      catch (error) { fail(error); }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      // A leader can exit before inherited pipes close. Its old PID must never
      // be sent to taskkill later, after the operating system may reuse it.
      treeCleanup = child.exitCode === null && child.signalCode === null
        ? terminateOwnedTree(child)
        : { method: 'drain only', status: null, error: 'LEADER_ALREADY_EXITED' };
      drainTimer = setTimeout(() => finish(child.exitCode, child.signalCode, true), drainMs);
    }, limitMs);
    child.once('error', (error) => { launchError = { code: error.code, message: error.message }; });
    child.once('close', (exitCode, signal) => {
      void finish(exitCode, signal, false);
    });
  });
}

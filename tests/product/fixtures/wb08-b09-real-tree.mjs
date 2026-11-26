// Test-only process tree. Markers give the test a bounded rendezvous at birth
// and before ordinary exit. Product binaries and Native Host are never used.
import { spawn } from 'node:child_process';
import { existsSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [run, role] = process.argv.slice(2);
const outside = path.join(run, 'outside-install');
const expectedChild = { original: 'host', host: 'worker', reopened: 'helper' }[role];
const marker = name => path.join(run, `${name}.json`);
const receipt = marker(role);
writeFileSync(`${receipt}.tmp`, JSON.stringify({ pid: process.pid, ppid: process.ppid, cwd: process.cwd() }), { flag: 'wx' });
renameSync(`${receipt}.tmp`, receipt);
const deadline = setTimeout(() => process.exit(124), 20_000);
let childSpawned = false;
const tick = setInterval(() => {
  if (expectedChild && !childSpawned && existsSync(marker(`start-${expectedChild}`))) {
    childSpawned = true;
    // Share the cohort's console to avoid a separate conhost child for each Node process.
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), run, expectedChild], { cwd: outside, stdio: 'ignore', windowsHide: false });
    child.once('exit', code => {
      const reaped = marker(`reaped-${expectedChild}`);
      writeFileSync(`${reaped}.tmp`, JSON.stringify({ code }), { flag: 'wx' });
      renameSync(`${reaped}.tmp`, reaped);
    });
  }
  if (existsSync(marker(`exit-${role}`))) {
    clearTimeout(deadline);
    clearInterval(tick);
    process.exitCode = role === 'worker' ? 7 : role === 'helper' ? 259 : 0;
  }
}, 5);

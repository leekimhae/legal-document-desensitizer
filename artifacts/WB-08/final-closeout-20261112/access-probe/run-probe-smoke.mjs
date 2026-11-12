import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';

const root = resolve('artifacts/WB-08/final-closeout-20261112/access-probe');
const software = resolve('releases/终测软件/法律文书脱敏助手-便携版');
const owned = join(root, `smoke-owned-${randomUUID()}`);
await mkdir(owned, { recursive: true });
const env = { ...process.env, LOCALAPPDATA: owned, APPDATA: join(owned, 'roaming'),
  WB08_PROBE_SMOKE_ROOT: owned };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(join(software, 'runtime/electron/electron.exe'), [join(root, 'cli-validation'),
  '--wb08-software-root', software, '--wb08-smoke'], { cwd: software, env, windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'] });
let stdout = '', stderr = '';
child.stdout.on('data', bytes => { stdout += bytes; });
child.stderr.on('data', bytes => { stderr += bytes; });
const result = await new Promise((done, reject) => {
  child.once('error', reject);
  child.once('close', (code, signal) => done({ code, signal }));
});
await writeFile(join(root, 'probe-smoke.stdout.log'), stdout);
await writeFile(join(root, 'probe-smoke.stderr.log'), stderr);
await writeFile(join(root, 'probe-smoke-process.json'), JSON.stringify({ ...result, pid: child.pid,
  ownedLocalAppData: owned, software, modelLoadsRequested: 0, productCasesCreated: 0 }, null, 2) + '\n');
console.log(JSON.stringify({ ...result, pid: child.pid, stdout, stderrBytes: Buffer.byteLength(stderr) }));
if (result.code !== 0 || !stdout.includes('"smokePassed":true')) process.exitCode = 1;

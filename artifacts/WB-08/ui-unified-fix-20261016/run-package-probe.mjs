import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const [mode, packageRoot, outputRoot] = process.argv.slice(2);
if (!['self-check', 'smoke'].includes(mode)) throw Error('Unknown probe mode');
await mkdir(outputRoot, { recursive: true });
const env = { ...process.env };
delete env.ELECTRON_RENDERER_URL;
delete env.ELECTRON_RUN_AS_NODE;
env.LOCALAPPDATA = join(packageRoot, '..', 'probe-local-app-data');
env.PYTHONUTF8 = '1'; env.PYTHONIOENCODING = 'utf-8:backslashreplace';
const args = mode === 'self-check'
  ? [join(packageRoot, 'tools/portable-start.mjs'), '--self-check']
  : [packageRoot, `--user-data-dir=${join(packageRoot, '..', 'probe-user-data')}`];
if (mode === 'self-check') env.ELECTRON_RUN_AS_NODE = '1';
else env.T011_SMOKE = '1';
const start = Date.now();
const result = await new Promise((done) => {
  const child = spawn(join(packageRoot, 'runtime/electron/electron.exe'), args,
    { cwd: packageRoot, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '', stderr = '', timedOut = false;
  child.stdout.on('data', data => { stdout += data; });
  child.stderr.on('data', data => { stderr += data; });
  const timer = setTimeout(() => { timedOut = true; child.kill(); }, mode === 'self-check' ? 180000 : 60000);
  child.once('error', error => { clearTimeout(timer); done({ code: null, stdout, stderr: stderr + String(error), timedOut }); });
  child.once('close', (code, signal) => { clearTimeout(timer); done({ code, signal, stdout, stderr, timedOut }); });
});
await writeFile(join(outputRoot, `package-${mode}.log`), result.stdout + result.stderr);
const marked = mode === 'self-check'
  ? result.stdout.includes('T09.3-SELF-CHECK ') && result.stdout.includes('PORTABLE-SELF-CHECK-OK')
  : result.stdout.split(/\r?\n/).some(line => { try { const item = JSON.parse(line); return item.event === 't01.1-ready' && item.mode === 'production'; } catch { return false; } });
const report = { mode, status: result.code === 0 && !result.timedOut && marked ? 'passed' : 'failed',
  exitCode: result.code, signal: result.signal, timedOut: result.timedOut, successMarkerObserved: marked,
  durationMs: Date.now() - start, packageRoot: resolve(packageRoot),
  scope: 'local extracted portable package; not clean-machine or functional acceptance' };
await writeFile(join(outputRoot, `package-${mode}-exit.json`), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report));
if (report.status !== 'passed') process.exitCode = 1;

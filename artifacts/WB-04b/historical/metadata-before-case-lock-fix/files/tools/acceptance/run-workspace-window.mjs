import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { dirname, join, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import electron from 'electron';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const temporary = await mkdtemp(join(root, '.t02.1-smoke-'));
const childPath = relative(root, resolve(temporary));
if (isAbsolute(childPath) || !/^\.t02\.1-smoke-[a-zA-Z0-9]+$/.test(childPath)) throw Error('Unsafe temporary path');
try {
  const env = { ...process.env }; delete env.ELECTRON_RENDERER_URL; delete env.ELECTRON_RUN_AS_NODE;
  await new Promise((done, fail) => {
    const child = spawn(electron, [join(root, 'tools/acceptance/workspace-index.js'), `--user-data-dir=${join(temporary, 'profile')}`], { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = ''; let timedOut = false;
    child.stdout.on('data', (data) => { output += data; }); child.stderr.on('data', (data) => { output += data; });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, 50000);
    child.once('error', (error) => { clearTimeout(timer); fail(error); });
    child.once('close', (code) => { clearTimeout(timer); if (code !== 0 || timedOut) fail(Error(`Workspace acceptance failed: ${output}`)); else done(); });
  });
  const result = JSON.parse(await readFile(join(root, 'artifacts/T02.1/workspace-acceptance.json')));
  if (result.status !== 'passed' || Object.values(result.checks).some((passed) => passed !== true)) throw Error('Incomplete acceptance');
  console.log(JSON.stringify({ task: result.task, status: result.status, checks: result.checks }));
} finally { await rm(temporary, { recursive: true, force: true }); }

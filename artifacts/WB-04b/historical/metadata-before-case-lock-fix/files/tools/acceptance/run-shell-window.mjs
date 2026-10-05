import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { dirname, join, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const artifacts = join(root, 'artifacts/T01.4');
const evidence = join(artifacts, 'shell-acceptance.json');
const filenames = ['workbench-1366x768.png', 'task-running-1366x768.png', 'error-1366x768.png',
  'error-960x640.png', 'publish-1920x1080.png', 'render-error-1366x768.png', 'shell-acceptance.json', 'shell-acceptance.json.tmp'];

async function run() {
  const smoke = await mkdtemp(join(root, '.t01.4-smoke-'));
  const relativeSmoke = relative(root, resolve(smoke));
  if (isAbsolute(relativeSmoke) || !/^\.t01\.4-smoke-[a-zA-Z0-9]+$/.test(relativeSmoke)) throw new Error('Unexpected acceptance temporary directory');
  let passed = false;
  try {
    for (const name of filenames) await rm(join(artifacts, name), { force: true });
    await new Promise((resolveRun, rejectRun) => {
      const env = { ...process.env };
      env.LOCALAPPDATA = join(smoke,'local-app-data');
      delete env.ELECTRON_RENDERER_URL;
      delete env.ELECTRON_RUN_AS_NODE;
      const child = spawn(electronPath, [join(root, 'tools/acceptance/shell-index.js'), `--user-data-dir=${join(smoke, 'user-data')}`], {
        cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
      });
      let output = '';
      let timedOut = false;
      child.stdout.on('data', (chunk) => { output += chunk; });
      child.stderr.on('data', (chunk) => { output += chunk; });
      const timer = setTimeout(() => { timedOut = true; child.kill(); }, 45_000);
      child.once('error', (error) => { clearTimeout(timer); rejectRun(error); });
      child.once('close', (code) => {
        clearTimeout(timer);
        if (code !== 0 || timedOut) rejectRun(new Error(`Shell acceptance failed (${code}, timeout=${timedOut}): ${output}`));
        else resolveRun();
      });
    });
    const result = JSON.parse(await readFile(evidence, 'utf8'));
    if (result.task !== 'T01.4' || result.status !== 'passed' || Object.values(result.checks).some((value) => value !== true)) throw new Error('Incomplete shell acceptance');
    passed = true;
    console.log(JSON.stringify(result));
  } finally {
    await rm(smoke, { recursive: true, force: true });
    await rm(`${evidence}.tmp`, { force: true });
    if (!passed) for (const name of filenames) await rm(join(artifacts, name), { force: true });
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });

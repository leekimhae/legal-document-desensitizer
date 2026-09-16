import { spawn } from 'node:child_process';
import { readFile, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const smokeRoot = join(root, '.t01.3-smoke');
const artifactRoot = join(root, 'artifacts', 'T01.3');
const evidencePath = join(artifactRoot, 'ipc-acceptance.json');
const screenshotPath = join(artifactRoot, 'workbench-1366x768.png');

async function run() {
  await rm(smokeRoot, { recursive: true, force: true });
  for (const path of [evidencePath, `${evidencePath}.tmp`, screenshotPath]) await rm(path, { force: true });
  let passed = false;
  try {
    await new Promise((resolveRun, rejectRun) => {
      const environment = { ...process.env };
      environment.LOCALAPPDATA = join(smokeRoot,'local-app-data');
      delete environment.ELECTRON_RENDERER_URL;
      delete environment.ELECTRON_RUN_AS_NODE;
      const child = spawn(electronPath, [join(root, 'tools/acceptance/ipc-index.js'), `--user-data-dir=${join(smokeRoot, 'user-data')}`], {
        cwd: root, env: environment, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
      });
      let output = '';
      let timedOut = false;
      child.stdout.on('data', (chunk) => { output += chunk; });
      child.stderr.on('data', (chunk) => { output += chunk; });
      const timer = setTimeout(() => { timedOut = true; child.kill(); }, 30_000);
      child.once('error', (error) => { clearTimeout(timer); rejectRun(error); });
      child.once('close', (code) => {
        clearTimeout(timer);
        if (code !== 0 || timedOut) rejectRun(new Error(`IPC acceptance failed (${code}, timeout=${timedOut}): ${output}`));
        else resolveRun();
      });
    });
    const evidence = JSON.parse(await readFile(evidencePath, 'utf8'));
    const screenshot = await stat(screenshotPath);
    if (evidence.status !== 'passed' || evidence.task !== 'T01.3' || screenshot.size === 0 || Object.values(evidence.checks).some((value) => value !== true)) throw new Error('IPC acceptance evidence incomplete');
    passed = true;
    console.log(JSON.stringify(evidence));
  } finally {
    await rm(smokeRoot, { recursive: true, force: true });
    await rm(`${evidencePath}.tmp`, { force: true });
    if (!passed) for (const path of [evidencePath, screenshotPath]) await rm(path, { force: true });
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });

import { spawn } from 'node:child_process';
import { readFile, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const artifactRoot = join(repoRoot, 'artifacts', 'T01.2');
const evidencePath = join(artifactRoot, 'security-acceptance.json');
const evidenceTemporaryPath = `${evidencePath}.tmp`;
const screenshotPath = join(artifactRoot, 'workbench-1366x768.png');
const smokeRoot = join(repoRoot, '.t01.2-smoke');
const acceptanceEntry = join(repoRoot, 'tools', 'acceptance', 'security-index.js');

function runElectron() {
  return new Promise((resolveRun, rejectRun) => {
    const childEnvironment = { ...process.env };
    childEnvironment.LOCALAPPDATA = join(smokeRoot,'local-app-data');
    delete childEnvironment.ELECTRON_RENDERER_URL;
    // Electron must be Electron.  When `ELECTRON_RUN_AS_NODE` is set - it is in
    // some shells, including the one this acceptance has been run from - the
    // launched binary behaves as plain node, which resolves `electron` as a
    // CommonJS package and dies with `does not provide an export named
    // 'BrowserWindow'` before any window exists.  That reads as a product failure
    // and is not one, so the variable is dropped for this child only: the parent
    // environment is left exactly as it was found.
    delete childEnvironment.ELECTRON_RUN_AS_NODE;
    const child = spawn(
      electronPath,
      [acceptanceEntry, `--user-data-dir=${join(smokeRoot, 'user-data')}`],
      {
        cwd: repoRoot,
        env: childEnvironment,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    );
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, 30_000);
    child.once('error', (error) => {
      clearTimeout(timeout);
      rejectRun(error);
    });
    child.once('close', (code) => {
      clearTimeout(timeout);
      if (timedOut) {
        rejectRun(new Error(`T01.2 security acceptance timed out.\n${stderr || stdout}`));
        return;
      }
      if (code !== 0) {
        rejectRun(
          new Error(`T01.2 security acceptance failed (${code}).\n${stderr || stdout}`),
        );
        return;
      }
      resolveRun({ stdout, stderr });
    });
  });
}

async function main() {
  await rm(smokeRoot, { recursive: true, force: true });
  await rm(evidencePath, { force: true });
  await rm(evidenceTemporaryPath, { force: true });
  await rm(screenshotPath, { force: true });

  try {
    const execution = await runElectron();
    const evidence = JSON.parse(await readFile(evidencePath, 'utf8'));
    const screenshot = await stat(screenshotPath);
    if (evidence.task !== 'T01.2' || evidence.status !== 'passed' || screenshot.size === 0) {
      throw new Error(`T01.2 evidence is incomplete: ${JSON.stringify(evidence)}`);
    }
    process.stdout.write(
      `${JSON.stringify({ ...evidence, screenshotBytes: screenshot.size })}\n`,
    );
    if (execution.stderr.trim()) process.stderr.write(execution.stderr);
  } finally {
    await rm(smokeRoot, { recursive: true, force: true });
    await rm(evidenceTemporaryPath, { force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exitCode = 1;
});

import { spawn } from 'node:child_process';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const artifactRoot = join(repoRoot, 'artifacts', 'T01.1');
const acceptanceEntry = join(repoRoot, 'tools', 'acceptance', 'index.js');
const sizes = ['1366x768', '1920x1080'];
const runningChildren = new Set();

function runElectron(size) {
  return new Promise((resolveRun, rejectRun) => {
    const childEnvironment = { ...process.env };
    delete childEnvironment.ELECTRON_RENDERER_URL;
    const child = spawn(electronPath, [acceptanceEntry, `--t011-size=${size}`], {
      cwd: repoRoot,
      env: childEnvironment,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    runningChildren.add(child.pid);
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    const timeout = setTimeout(() => {
      child.kill();
      rejectRun(new Error(`Acceptance capture timed out for ${size}.`));
    }, 30_000);
    child.once('error', (error) => {
      clearTimeout(timeout);
      runningChildren.delete(child.pid);
      rejectRun(error);
    });
    child.once('close', (code) => {
      clearTimeout(timeout);
      runningChildren.delete(child.pid);
      if (code !== 0) {
        rejectRun(
          new Error(`Acceptance capture failed for ${size} (${code}).\n${stderr || stdout}`),
        );
        return;
      }
      resolveRun({ stdout, stderr });
    });
  });
}

async function main() {
  const appContainer = JSON.parse(
    await readFile(join(artifactRoot, 'appcontainer-smoke.json'), 'utf8'),
  );
  if (appContainer.status !== 'passed') {
    throw new Error('AppContainer evidence is not passing.');
  }

  const results = [];
  for (const size of sizes) {
    const execution = await runElectron(size);
    const resultPath = join(artifactRoot, `acceptance-${size}.json`);
    try {
      results.push(JSON.parse(await readFile(resultPath, 'utf8')));
    } catch (error) {
      throw new Error(
        `Acceptance process for ${size} exited without evidence.\n${execution.stderr || execution.stdout}`,
        { cause: error },
      );
    }
    await rm(resultPath, { force: true });
  }

  const acceptance = {
    schemaVersion: 1,
    task: 'T01.1',
    status: 'passed',
    capturedAt: new Date().toISOString(),
    sizes,
    horizontalOverflow: results.some((result) => result.probe.horizontalOverflow),
    fileButtonDisabled: results.every((result) => result.probe.fileButtonDisabled),
    productionDevBadgeVisible: results.some((result) => result.probe.devBadgeVisible),
    runtimeStatusVisible: results.every((result) => result.probe.runtimeStatusVisible),
    landmarksPresent: results.every((result) => result.probe.landmarksPresent),
    focusVisible: results.every((result) => result.probe.focusVisible),
    skipLinkHiddenAtCapture: results.every(
      (result) => result.captureState.skipLinkHiddenAtCapture,
    ),
    appContainer,
    leftoverProcessCount: runningChildren.size,
  };
  if (
    acceptance.horizontalOverflow ||
    !acceptance.fileButtonDisabled ||
    acceptance.productionDevBadgeVisible ||
    !acceptance.runtimeStatusVisible ||
    !acceptance.landmarksPresent ||
    !acceptance.focusVisible ||
    !acceptance.skipLinkHiddenAtCapture ||
    acceptance.leftoverProcessCount !== 0
  ) {
    throw new Error(`Combined acceptance failed: ${JSON.stringify(acceptance)}`);
  }

  const outputPath = join(artifactRoot, 'acceptance.json');
  const temporaryPath = `${outputPath}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(acceptance, null, 2)}\n`, 'utf8');
  await rename(temporaryPath, outputPath);
  process.stdout.write(`${JSON.stringify(acceptance)}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exitCode = 1;
});

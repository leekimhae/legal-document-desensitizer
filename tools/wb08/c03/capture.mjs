import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bindRunWorkspace } from '../b07-probe/evidence.mjs';
import { electronPipe } from '../b07-probe/pipe.mjs';
import { verifyCandidate } from './candidate.mjs';
import { assessSample, assessScrollPair, readLayout, screenScales, watchKeyboard, windowSizes } from './ui-evidence.mjs';

const [, , archive, installArgument, outputArgument, scaleArgument, size, mode] = process.argv;
const scale = Number(scaleArgument);
assert.ok(process.platform === 'win32' && outputArgument && screenScales.includes(scale)
  && windowSizes.includes(size) && (!mode || mode === '--smoke'),
'Usage: node capture.mjs <zip> <ASCII package> <new run directory> <125|150> <960x640|1366x768|1920x1080> [--smoke]');
const install = resolve(installArgument), output = resolve(outputArgument);
assert.match(install, /^[\x20-\x7e]+$/u, 'Candidate 09 requires an ASCII install path');
const identity = await verifyCandidate(archive, install);
await mkdir(output);
const exe = join(install, 'runtime/electron/electron.exe');
const env = {
  SystemRoot: process.env.SystemRoot, SystemDrive: process.env.SystemDrive, WINDIR: process.env.WINDIR,
  PATH: join(process.env.SystemRoot, 'System32'), USERPROFILE: process.env.USERPROFILE,
  LOCALAPPDATA: join(output, 'local'), APPDATA: join(output, 'roaming'),
  TEMP: join(output, 'temp'), TMP: join(output, 'temp'),
};
for (const directory of [env.APPDATA, env.LOCALAPPDATA, env.TEMP, join(output, 'case')]) await mkdir(directory);
const args = [install, '--user-data-dir=' + join(output, 'profile'), '--remote-debugging-pipe'];
const child = spawn(exe, args, { cwd: install, env, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
const exited = new Promise(done => {
  child.once('error', () => done({ started: false }));
  child.once('exit', (code, signal) => done({ started: true, code, signal }));
});
const pipe = electronPipe(child);
const expectedUrl = pathToFileURL(join(install, 'out/renderer/index.html')).href;
const key = 'c03' + randomUUID().replaceAll('-', '');
const expected = { scale, size, unit: 'outer-window-dip' };
const report = { scope: mode ? 'local-collector-smoke' : 'windows-candidate-ui-observations',
  startedAt: new Date().toISOString(), identity, expected, launch: { exe, args, pid: child.pid },
  samples: [], scrollPairs: [] };
const shell = join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
const script = join(dirname(fileURLToPath(import.meta.url)), 'window.ps1');

function readNative() {
  return JSON.parse(execFileSync(shell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script,
    '-AppProcessId', String(child.pid)], { windowsHide: true, timeout: 12_000, encoding: 'utf8' }));
}

async function bindRenderer() {
  for (let attempt = 0; attempt < 120; attempt++) {
    const { targetInfos } = await pipe.send('Target.getTargets');
    const matching = targetInfos.filter(target => target.type === 'page' && target.url.split('#')[0] === expectedUrl);
    assert.ok(matching.length <= 1, 'Multiple candidate pages');
    if (matching.length === 1) {
      const { sessionId } = await pipe.send('Target.attachToTarget', { targetId: matching[0].targetId, flatten: true });
      return (method, params) => pipe.send(method, params, sessionId);
    }
    await delay(100);
  }
  throw new Error('Missing candidate page');
}

try {
  const send = await bindRenderer();
  const evaluate = async expression => {
    const reply = await send('Runtime.evaluate', { expression, returnByValue: true });
    assert.ok(!reply.exceptionDetails, 'Layout evaluation failed');
    return reply.result.value;
  };
  for (let attempt = 0; attempt < 120; attempt++) {
    if (await evaluate('Boolean(document.querySelector(".workspace"))')) break;
    await delay(100);
  }
  await evaluate(`(${watchKeyboard.toString()})(${JSON.stringify(key)})`);
  const layoutExpression = `(${readLayout.toString()})(${JSON.stringify(key)})`;
  const workspaceExpression = 'document.querySelector(".workspace-tools summary code")?.title ?? null';
  async function capture(label) {
    const workspace = await evaluate(workspaceExpression);
    if (!mode) await bindRunWorkspace(output, workspace);
    const native = readNative();
    const layout = await evaluate(layoutExpression);
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const image = Buffer.from(data, 'base64');
    assert.equal(image.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    const afterLayout = await evaluate(layoutExpression);
    const afterNative = readNative();
    assert.deepEqual([afterLayout, afterNative, await evaluate(workspaceExpression)], [layout, native, workspace],
      'Sample changed during capture');
    const screenshot = { file: label + '.png', sha256: createHash('sha256').update(image).digest('hex'),
      width: image.readUInt32BE(16), height: image.readUInt32BE(20) };
    const sample = { label, at: new Date().toISOString(), native, layout, screenshot };
    sample.assessment = assessSample(sample, expected);
    await writeFile(join(output, screenshot.file), image, { flag: 'wx' });
    report.samples.push(sample);
    if (label.endsWith('-end')) {
      const top = report.samples.find(previous => previous.label === label.slice(0, -4) + '-top');
      if (top) report.scrollPairs.push({ top: top.label, end: label, ...assessScrollPair(top, sample) });
    }
    await writeFile(join(output, 'c03-ui.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ label, stage: layout.stage, tab: layout.releaseTab, ...sample.assessment }));
  }
  if (mode) {
    await delay(1200);
    await capture('smoke');
  } else {
    const input = createInterface({ input: process.stdin, output: process.stderr });
    console.error(`只在本轮窗口创建合成案，选择目录 ${join(output, 'case')}。`);
    console.error('输入阶段标记后，有 6 秒切回候选窗口并用 Tab 定焦。保持窗口和滚动位置，等待采集结束。');
    try {
      for (;;) {
        const label = await input.question('采集标记（例如 import-top），退出输入 q：');
        if (label === 'q') break;
        if (!/^[a-z][a-z0-9-]{1,39}$/u.test(label) || report.samples.some(sample => sample.label === label)) {
          console.error('标记须唯一，只接受小写英文字母、数字和连字符。');
          continue;
        }
        await delay(6000);
        try { await capture(label); }
        catch { console.error('本张证据不足。确认同一合成工作区、前台焦点及静止窗口后再采集。'); }
      }
    } finally { input.close(); }
  }
} catch (error) {
  report.failure = mode ? error.message.split('\n')[0] : 'CAPTURE_SESSION_FAILED';
  throw error;
} finally {
  const requestedClose = pipe.send('Browser.close', undefined, undefined, 5000).catch(() => {});
  report.exit = await Promise.race([exited, delay(15_000, { started: true, verified: false }, { ref: false })]);
  await requestedClose;
  report.status = report.exit.code === 0 && report.exit.signal === null
    ? (report.failure ? 'CAPTURE_INCOMPLETE' : (mode ? 'COLLECTOR_SMOKE' : 'OBSERVATIONS_ONLY'))
    : 'WINDOW_CLOSE_UNVERIFIED';
  await writeFile(join(output, 'c03-ui.json'), JSON.stringify(report, null, 2));
  if (report.status === 'WINDOW_CLOSE_UNVERIFIED') {
    child.unref();
    for (const stream of child.stdio.slice(3)) stream.destroy();
  }
  assert.equal(report.exit.code, 0, 'Candidate close unverified');
}

import { createHash } from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, realpath, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { bindRunWorkspace, candidateSha256, denialMessages, digest, documentPath, exact, expiryMarginMs,
  requireFact, ttlMs, g3TtlMs, uuid, verifyEvidence } from './evidence.mjs';
import { closedDenial, createRendererProbe } from './renderer.mjs';
import { bindRenderer, electronPipe } from './pipe.mjs';
import { openSignals } from './signals.mjs';

const extract = promisify(execFile);
const bindingUrl = process.env.WB08_B07_CANDIDATE_JSON
  ? resolve(process.env.WB08_B07_CANDIDATE_JSON)
  : new URL('../../../artifacts/WB-08/paddle-20261122-09/candidate.json', import.meta.url);
const rendererAsset = process.env.WB08_B07_RENDERER_ASSET || 'out/renderer/assets/index-9LSDjGGb.js';
const stopCodes = new Set([
  'PLATFORM', 'MODE', 'SMOKE_ARGUMENTS', 'RUN_ARGUMENTS', 'SIGNAL_REQUIRED', 'SIGNAL_DIR',
  'SIGNAL_EARLY', 'SIGNAL_INVALID', 'RUN_ROOT', 'FIXTURE', 'CANDIDATE_ZIP', 'CANDIDATE_BINDING', 'CANDIDATE_UNPACK',
  'CDP_ERROR', 'CDP_TIMEOUT', 'PIPE_CLOSED', 'RENDERER_AMBIGUOUS', 'RENDERER_UNBOUND', 'ASSET_UNBOUND',
  'PUBLICATION_TAP_UNBOUND', 'PUBLICATION_TAP_SOURCE', 'RENDERER_EVALUATION', 'MAIN_BRIDGE_UNVERIFIED',
  'OPERATOR_NOT_READY', 'APP_EXIT_UNVERIFIED', 'MAIN_START', 'PATH_RECOVERY', 'ISOLATION_REQUIRED',
  'SCOPE_CHANGED', 'WORKSPACE_BINDING', 'SYNTHETIC_CASE_BINDING', 'STATUS_RESPONSE', 'GRANT_NOT_LIVE',
  'POSITIVE_RESPONSE', 'VERSION_BINDING', 'RESPONSE_CORRELATION', 'GRANT_BINDING', 'INDEPENDENT_GRANTS',
  'MATERIAL_BINDING', 'SYNTHETIC_BODY_CHECK', 'REVOKE_RESPONSE', 'OPEN_DENIAL_ENVELOPE', 'UNEXPECTED_DENIAL',
  'POINTER_DIGEST', 'POINTER_BINDING', 'PUBLICATION_BINDING', 'PROBE_REENTRY', 'A2_EXPIRY_PROOF',
  'UI_PUBLICATION_UNOBSERVED', 'EVIDENCE_SHAPE', 'RECEIPT_SHAPE', 'RECEIPT_TIMING', 'CLOCK_DRIFT',
  'DIGEST_BINDING', 'MATERIAL_CONTENT_BINDING', 'REVOKE_PROOF', 'A1_NOT_LIVE', 'A3_SWITCH_PROOF',
  'A3_FRESH_GRANT_PROOF',
]);

const failureCode = error => stopCodes.has(error?.message) ? error.message : 'UNVERIFIED';
const entryHints = {
  PLATFORM: '此探针需要 Windows。',
  MODE: '请选择 --smoke 或 --run。',
  SMOKE_ARGUMENTS: '用法：--smoke <候选 ZIP> <新运行目录>。',
  RUN_ARGUMENTS: '用法：--run <候选 ZIP> <新运行目录> <夹具 JSON> [--signal-dir <空信号目录>]。',
  SIGNAL_REQUIRED: '当前入口没有 TTY，请使用接力启动器或显式提供 --signal-dir。',
  SIGNAL_DIR: '信号目录必须是本次运行专用的空目录，并可写入提示文件。',
  SIGNAL_EARLY: '在探针发出当前步骤提示前已发现信号，本次运行停止。',
  SIGNAL_INVALID: '步骤信号必须是新建的空普通文件。',
  RUN_ROOT: '运行目录必须尚不存在，父目录必须真实存在，路径使用 ASCII。',
  FIXTURE: '合成夹具无法读取；safeV1/safeV2 必须是不同的合法代称，例如【邮箱900001】和【邮箱900002】，不可使用任意英文标记。',
  CANDIDATE_ZIP: '候选 ZIP 无法读取，或大小与 SHA-256 未通过绑定。',
  CANDIDATE_BINDING: '候选绑定或解包后的文件核验未通过。',
  CANDIDATE_UNPACK: '候选 ZIP 解包失败。',
  OPERATOR_NOT_READY: '未在期限内收到当前步骤的 Enter 确认。',
};

async function checkFile(check, code) {
  try { return await check(); } catch { throw new Error(code); }
}

async function hashFile(file) {
  const hash = createHash('sha256');
  for await (const part of createReadStream(file)) hash.update(part);
  return hash.digest('hex');
}

async function unpackCandidate(archive, runRoot) {
  const binding = await checkFile(async () => {
    const value = JSON.parse(await readFile(bindingUrl, 'utf8'));
    requireFact(value.sha256 === candidateSha256 && value.pins.length === 15
      && value.pins.some(pin => pin.path === rendererAsset), 'CANDIDATE_BINDING');
    return value;
  }, 'CANDIDATE_BINDING');
  await checkFile(async () => {
    requireFact((await stat(archive)).size === binding.bytes && await hashFile(archive) === candidateSha256, 'CANDIDATE_ZIP');
  }, 'CANDIDATE_ZIP');
  const unpack = join(runRoot, 'package');
  await mkdir(unpack);
  try {
    await extract(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', archive, '-C', unpack],
      { windowsHide: true, timeout: 180_000 });
  } catch { throw new Error('CANDIDATE_UNPACK'); }
  const packageRoot = join(unpack, 'CaseRedactor-Paddle');
  await checkFile(async () => {
    requireFact(await hashFile(join(packageRoot, '便携清单.json')) === binding.payloadManifestSha256, 'CANDIDATE_BINDING');
    for (const pin of binding.pins) {
      const file = join(packageRoot, pin.path);
      requireFact((await stat(file)).size === pin.bytes && await hashFile(file) === pin.sha256, 'CANDIDATE_BINDING');
    }
  }, 'CANDIDATE_BINDING');
  return { packageRoot, productCommit: binding.productCommit, payloadManifestSha256: binding.payloadManifestSha256 };
}

function startMain(packageRoot, root) {
  const env = { ...process.env, LOCALAPPDATA: join(root, 'local'), APPDATA: join(root, 'roaming'),
    TEMP: join(root, 'temp'), TMP: join(root, 'temp') };
  for (const key of ['ELECTRON_RUN_AS_NODE', 'ELECTRON_RENDERER_URL', 'T011_SMOKE', 'NODE_OPTIONS']) delete env[key];
  const child = spawn(join(packageRoot, 'runtime/electron/electron.exe'),
    [packageRoot, '--user-data-dir=' + join(root, 'profile'), '--remote-debugging-pipe'],
    { cwd: packageRoot, env, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const settled = new Promise(resolve => {
    child.once('error', () => resolve({ started: false }));
    child.once('exit', (code, signal) => resolve({ started: true, code, signal }));
  });
  const releaseHandles = () => {
    child.unref();
    for (const stream of child.stdio.slice(3)) stream?.destroy();
  };
  return { settled, pipe: electronPipe(child), releaseHandles };
}

async function runSmoke(renderer) {
  const name = await renderer.exposeSmokeRead();
  // A syntactically valid request with no open workspace reaches the native Main handler.
  const reply = await renderer.evaluate(`(async () => {
    const requestId = crypto.randomUUID();
    let before = false, after = false;
    globalThis.${renderer.key} = {
      tapBefore: request => { before = request.requestId === requestId && request.action === 'release.status'; },
      tapAfter: (request, response) => {
        after = before && request.requestId === requestId && response?.ok === false
          && response.requestId === requestId && response.error?.code === 'WORKSPACE_CONFLICT';
      }
    };
    try { await globalThis.${name}(requestId, crypto.randomUUID()); }
    catch (error) {
      return { requestId, nativeDenial: before && after && error?.code === 'WORKSPACE_CONFLICT' };
    }
    return { requestId, nativeDenial: false };
  })()`);
  requireFact(uuid(reply.requestId) && reply.nativeDenial === true, 'MAIN_BRIDGE_UNVERIFIED');
  return { action: 'release.status', requestId: reply.requestId, ok: false, code: 'WORKSPACE_CONFLICT',
    uiObservation: 'BEFORE_AND_AFTER' };
}

async function runScenarios(renderer, fixture, root, report, signals) {
  const key = 'globalThis.' + renderer.key;
  const helpers = Object.entries({ documentPath, closedDenial, digest, exact, requireFact, uuid })
    .map(([name, fn]) => name + ':(' + fn.toString() + ')').join(',');
  const settings = JSON.stringify({ denialMessages, expiryMarginMs, ttlMs, g3TtlMs });
  await renderer.evaluate(`Object.defineProperty(globalThis, ${JSON.stringify(renderer.key)}, {
    value: (${createRendererProbe.toString()})(${JSON.stringify(fixture)}, ${settings}, {${helpers}})
  }) && true`);
  const call = async (method, limitMs, argument) => {
    const result = await renderer.evaluate(`(async () => {
      try { return {ok:true, value:await ${key}.${method}(${JSON.stringify(argument) ?? ''})}; }
      catch (error) { return {ok:false, code:${JSON.stringify([...stopCodes])}.includes(error?.message)
        ? error.message : 'UNVERIFIED'}; }
    })()`, limitMs);
    requireFact(result.ok, result.code);
    return result.value;
  };
  const input = signals ? null : createInterface({ input: process.stdin, output: process.stderr });
  const assertRunWorkspace = async () => bindRunWorkspace(root,
    await renderer.evaluate(`document.querySelector('.workspace-tools summary code')?.title ?? null`));
  async function ready(step, prompt) {
    if (signals) return signals.ready(step, prompt);
    const abort = AbortSignal.timeout(2_700_000);
    try { requireFact((await input.question(prompt + '\n', { signal: abort })) === '', 'OPERATOR_NOT_READY'); }
    catch { throw new Error('OPERATOR_NOT_READY'); }
  }
  try {
    await ready('v1-ready', `请在候选窗口新建合成案，发布父目录选 ${join(root, 'case')}。导入 synthetic-small-scan.pdf 和 single.txt（兼容旧单 TXT 案）。两份解析成功后勾选邮箱及企业识别，复核 PDF 中的星河公司及 TXT 邮箱，将 TXT 邮箱代称设为 fixture.json 的 safeV1。重算最终遮挡计划、生成安全图片、核对并确认当前文本预览，检查发布计划并发布 V1。留在发布页，回终端按 Enter。`);
    const workspaceId = await assertRunWorkspace();
    await call('prepare', 900_000, workspaceId);
    await ready('v2-plan-ready', 'A1/A2 已收到 Main 拒绝。请将同案代称改为 fixture.json 的 safeV2，完成复核并确认安全预览，在发布页生成 V2 计划。保持该页，回终端按 Enter，等待 G3 提示。');
    requireFact(await assertRunWorkspace() === workspaceId, 'WORKSPACE_BINDING');
    await call('arm', 270_000);
    const publish = 'G3 已正读 V1。请在候选窗口点击「发布当前计划」并确认 V2。探针会在旧授权到期前自动重读。';
    if (signals) await signals.announce('v2-publish', publish);
    else process.stderr.write(publish + '\n');
    const evidence = await call('finish', 1_100_000);
    await verifyEvidence(evidence);
    return evidence;
  } catch (error) {
    // Keep only allowlisted progress even if a response, transition, or clock invalidates the run.
    try { report.progress = await call('snapshot', 2_000); } catch {}
    throw error;
  } finally { input?.close(); }
}

const [mode, archive, directory, fixturePath, signalFlag, signalDir, ...extra] = process.argv.slice(2);
const report = { status: 'UNVERIFIED' };
let main;
try {
  requireFact(process.platform === 'win32', 'PLATFORM');
  requireFact(mode === '--smoke' || mode === '--run', 'MODE');
  const count = process.argv.length - 2;
  let signals;
  if (mode === '--smoke') {
    requireFact(count === 3 && archive && directory, 'SMOKE_ARGUMENTS');
  } else {
    requireFact(archive && directory && fixturePath && (count === 4
      || (signalFlag === '--signal-dir' && signalDir && !extra.length)), 'RUN_ARGUMENTS');
    requireFact(signalDir || process.stdin.isTTY === true, 'SIGNAL_REQUIRED');
    if (signalDir) signals = await openSignals(signalDir);
  }
  let fixture;
  if (fixturePath) {
    fixture = await checkFile(async () => JSON.parse(await readFile(fixturePath, 'utf8')), 'FIXTURE');
    requireFact(exact(fixture, ['original', 'safeV1', 'safeV2']) &&
      Object.values(fixture).every(value => typeof value === 'string' && value.length >= 8 && value.length <= 200)
      && [fixture.safeV1, fixture.safeV2].every(value => /^【[^【】\n\u2028\u2029]{1,20}\d{1,6}】$/u.test(value))
      && !fixture.safeV1.includes(fixture.original) && !fixture.safeV2.includes(fixture.original)
      && !fixture.safeV1.includes(fixture.safeV2) && !fixture.safeV2.includes(fixture.safeV1), 'FIXTURE');
  }
  const root = resolve(directory);
  await checkFile(async () => {
    requireFact(/^[\x20-\x7e]+$/.test(root)
      && (await realpath(dirname(root))).toLowerCase() === dirname(root).toLowerCase(), 'RUN_ROOT');
    await mkdir(root);
  }, 'RUN_ROOT');
  const { packageRoot, ...binding } = await unpackCandidate(resolve(archive), root);
  report.runId = crypto.randomUUID();
  report.candidate = { ...binding, zipSha256: candidateSha256 };
  await Promise.all(['local', 'roaming', 'temp', 'case'].map(leaf => mkdir(join(root, leaf))));
  main = startMain(packageRoot, root);
  const source = await readFile(join(packageRoot, rendererAsset), 'utf8');
  const renderer = await bindRenderer(main.pipe, packageRoot, rendererAsset, source);
  if (mode === '--smoke') {
    report.reply = await runSmoke(renderer);
    report.status = 'MAIN_BRIDGE_ONLY';
  } else {
    report.evidence = await runScenarios(renderer, fixture, root, report, signals);
    report.status = 'VERIFIED';
  }
} catch (error) { report.code = failureCode(error); }
finally {
  if (main) {
    try { await main.pipe.send('Browser.close', {}, undefined, 2_000); } catch {}
    const exit = await Promise.race([main.settled, delay(10_000, null, { ref: false })]);
    report.appExit = exit?.started && exit.code === 0 && exit.signal === null ? 'CLOSED' : 'UNVERIFIED';
    if (report.appExit !== 'CLOSED') {
      report.status = 'UNVERIFIED';
      report.code ??= exit?.started === false ? 'MAIN_START' : 'APP_EXIT_UNVERIFIED';
      if (exit === null) main.releaseHandles();
    }
  }
  if (report.status === 'UNVERIFIED') {
    process.exitCode = 1;
    process.stderr.write(`[B07] ${report.code} ${entryHints[report.code] ?? '探针未能验证本轮。'}\n`);
  }
  process.stdout.write(JSON.stringify(report) + '\n');
}

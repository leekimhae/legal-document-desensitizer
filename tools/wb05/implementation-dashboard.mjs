// Independent implementation view. Prior source-frozen acceptance receipts stay untouched.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import {currentFinalAcceptance,finalAcceptancePassed} from './final-acceptance.mjs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const receiptPath = 'artifacts/WB-05/generation-store-verification.json';
const logPath = 'artifacts/WB-05/generation-verified.log';
const exitPath = 'artifacts/WB-05/generation-verified.exit';
const beforePath = 'artifacts/WB-05/generation-source-before.json';
const cleanupPath = 'artifacts/WB-05/generation-cleanup.json';
export const STAGE_SOURCES = Object.freeze([
  'desktop/native/PathBroker.cs', 'desktop/native/GenerationLeases.cs', 'desktop/electron/paths/native-broker.ts',
  'desktop/shared/activation-contract.ts', 'desktop/shared/atomic-release-contract.ts',
  'desktop/electron/case/generation-store.ts', 'desktop/electron/case/commit-container.ts',
  'desktop/electron/review/decision-journal.ts', 'tools/windows/build-path-broker.mjs',
  'tests/product/wb05-activation-contract.test.mjs', 'tests/product/wb05-generation-store.test.mjs',
  'tests/product/wb05-native-activation.test.mjs', 'tests/product/native-path-broker.test.mjs',
  'tests/product/wb05-mapping-race.test.mjs', 'tests/product/native-build-reproducibility.test.mjs',
  'out/native/PathBroker.exe',
]);
export const STAGE_ARTIFACTS = Object.freeze([
  logPath, exitPath, beforePath, cleanupPath,
  ...['lint', 'lint-final', 'typecheck', 'schema', 'navigation-final', 'store-review-red', 'store-review-green']
    .flatMap(name => ['log', 'exit'].map(ext => `artifacts/WB-05/generation-${name}.${ext}`)),
]);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const validHash = value => typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value);
const exactKeys = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const fail = () => { throw new Error('实施阶段证据不完整'); };
const empty = value => Array.isArray(value) && value.length === 0;
const readJson = async (root, path) => JSON.parse(await readFile(join(root, path), 'utf8'));

export async function implementationSnapshot(root) {
  const r = await readJson(root, receiptPath);
  if (r?.task !== 'WB-05' || r.stage !== 'generation-store-foundation' || r.status !== 'passed-scoped' ||
      r.testCount !== 38 || r.passed !== 38 || r.failed !== 0 || r.cancelled !== 0 || r.skipped !== 0 || r.todo !== 0 ||
      r.exitCode !== 0 || r.log !== logPath || r.exit !== exitPath ||
      r.sourceBindingTiming !== 'captured-before-tests-and-verified-after-tests' || r.sourceUnchanged !== true ||
      !Number.isFinite(Date.parse(r.generatedAt)) || !Number.isFinite(Date.parse(r.startedAt)) ||
      Date.parse(r.startedAt) > Date.parse(r.generatedAt) ||
      r.closed !== false || r.productionReady !== false || r.productIntegrationComplete !== false || r.dataMigrated !== false ||
      !exactKeys(r.sourceBindings, STAGE_SOURCES) || !exactKeys(r.sourceBindingsAfter, STAGE_SOURCES) ||
      !exactKeys(r.artifactBindings, STAGE_ARTIFACTS) ||
      !isDeepStrictEqual(r.sourceBindings, r.sourceBindingsAfter) ||
      !STAGE_SOURCES.every(path => validHash(r.sourceBindings[path])) ||
      !STAGE_ARTIFACTS.every(path => validHash(r.artifactBindings[path])) ||
      r.cleanup?.complete !== true || !empty(r.cleanup.newTemporaryRoots) || !empty(r.cleanup.nativeProcesses) ||
      r.cleanup.processInspection !== cleanupPath || r.review?.importantFound !== 2 || r.review.fixed !== 2 || r.review.remaining !== 0 ||
      !['lint', 'typecheck', 'schema'].every(check => r.checks?.[check] === 0)) fail();
  // Artifact drift invalidates evidence. Product drift instead makes this receipt historical.
  for (const path of STAGE_ARTIFACTS) if (sha(await readFile(join(root, path))) !== r.artifactBindings[path]) fail();
  const before = await readJson(root, beforePath), cleanup = await readJson(root, cleanupPath);
  if (!isDeepStrictEqual(before.sourceBindings, r.sourceBindings) || before.startedAt !== r.startedAt ||
      cleanup.nativeProcessCount !== 0 || !empty(cleanup.nativeProcesses) ||
      cleanup.inspection !== 'ordinary-native-read-only') fail();
  for (const name of ['verified', 'lint', 'lint-final', 'typecheck', 'schema', 'navigation-final', 'store-review-green'])
    if ((await readFile(join(root, `artifacts/WB-05/generation-${name}.exit`), 'utf8')).trim() !== '0') fail();
  if ((await readFile(join(root, 'artifacts/WB-05/generation-store-review-red.exit'), 'utf8')).trim() !== '1') fail();
  const log = await readFile(join(root, logPath), 'utf8');
  const totals = [...log.matchAll(/^# (tests|suites|pass|fail|cancelled|skipped|todo) ([^\r\n]*)\r?$/gm)]
    .map(match => [match[1], match[2]]);
  const expected = Object.entries({ tests: 38, suites: 0, pass: 38, fail: 0, cancelled: 0, skipped: 0, todo: 0 })
    .map(([key, value]) => [key, String(value)]);
  if (!isDeepStrictEqual(totals, expected)) fail();
  const driftedSources = [];
  for (const path of STAGE_SOURCES) {
    try { if (sha(await readFile(join(root, path))) !== r.sourceBindings[path]) driftedSources.push(path); }
    catch { driftedSources.push(path); }
  }
  const currentSource = driftedSources.length === 0;
  const status = currentSource ? 'scoped' : 'historical';
  const stages = [
    { id: 'native', group: 'foundation', title: '原生保护与最终激活', status,
      description: '保护旧内容和新材料期间，只首建提交记录。同一前驱由两个真实进程竞争，仅一方成功。' },
    { id: 'store', group: 'foundation', title: '严格契约与案件代次存储', status,
      description: '规范字节、可信格式绑定、不可变保存与一次消费的保存凭据；损坏或缺失数据拒绝读取。' },
    { id: 'readers', group: 'integration', title: '工作区与全部案件读者', status: 'in-progress',
      description: '独立工作区、容器保存与幂等对账，以及案件业务、密文审计与受控恢复已接线，限定文本业务链验证通过。区域图像、界面及最终复验仍待完成；此卡不登记验收通过。' },
    { id: 'publication', group: 'integration', title: '发布与受控授权', status: 'in-progress',
      description: '发布、签署、受控授权及界面已功能接线；最终六槽与双台账保护、固定集合丢弃重试已复验。仍待当前来源整体验收。' },
    { id: 'migration', group: 'integration', title: '显式副本迁移', status: 'in-progress',
      description: '新身份重加密、原件保留、旧格式只读状态与历史导出已接线；一次整体复审五项重要问题已修复。仍待当前来源整体验收。' },
    { id: 'acceptance', group: 'acceptance', title: '最终产品复验', status: 'pending',
      description: '验证 WB05-11 / WB05-12、真实隔离与打包调用链、取消恢复和残留清理。' },
  ];
  const model={ task: 'WB-05', generatedAt: r.generatedAt, currentSource, driftedSources, stages,
    scopedTests: currentSource ? { passed: 38, failed: 0, exitCode: 0 } : null,
    counts: { scoped: currentSource ? 2 : 0, historical: currentSource ? 0 : 2, inProgress: 3, pending: 1 },
    closed: false, productionReady: false, productIntegrationComplete: false, dataMigrated: false };
  const final=await currentFinalAcceptance(root),result=applyFinalAcceptance(model,final);
  if(final.value?.runningStep==='full-regression')try{const progress=finalRegressionProgress(final.value,await readJson(root,'artifacts/T09.1/full-regression-acceptance.json'));
    if(progress)result.phase+=`：已测 ${progress.measured} 个文件，待测 ${progress.pending} 个文件`;
  }catch{/* The current gate remains running without borrowing old progress. */}
  return result;
}
export function finalRegressionProgress(final,regression){try{
  const m=regression.measurements,targets=m.byCategory.flatMap(row=>row.targets),pending=m.byCategory.reduce((total,row)=>total+row.pending.length,0);
  if(final.runningStep!=='full-regression'||!final.runId||targets.length===0||targets.length!==m.filesMeasured||pending!==m.filesPending||
    !targets.every(row=>row.channel===`wb05-final-${final.runId}`&&row.measuredAt)||!Number.isSafeInteger(pending)||pending<0)return null;
  return {measured:targets.length,pending};
}catch{return null;}}
export function applyFinalAcceptance(model,final){
  if(final.current&&final.value?.closed===true&&final.value.status==='passed-local-synthetic'&&finalAcceptancePassed(final.value)){
    return {...model,currentSource:true,closed:true,productIntegrationComplete:true,generatedAt:final.value.endedAt,scopedTests:null,
      finalTests:final.value.fullRegression.measurements.casesPassed,phase:'本机 Windows 合成正式复验通过',
      counts:{scoped:0,historical:0,inProgress:0,pending:0,verified:6},stages:model.stages.map(row=>({...row,status:'verified',
        description:row.group==='acceptance'?'WB05-11/12 正常与拒绝对照、完整回归、实际中断、真实打包界面及清理均已按当前来源登记。':
          '该阶段已由当前源码与便携包的本机 Windows 合成正式复验覆盖；证据保留，不自动迁移实际案件。'}))};
  }
  return {...model,phase:final.value?.runningStep?`正在执行：${final.value.runningStep}`:
    final.value?.failure?'正式复验未通过，保留失败现场':'完整业务接线已保存，实际中断和打包正式复验推进中'};
}

const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
export function implementationPage(m) {
  const labels = { scoped: '仅本阶段验证', historical: '历史结果 · 需复验', 'in-progress': '实施中 · 尚未完成', pending: '待实施与验证',verified:'本机合成正式复验通过' };
  const cards = group => m.stages.filter(s => s.group === group).map(s => `<article class="card ${s.status}">
    <span class="badge">${labels[s.status]}</span><h3>${escape(s.title)}</h3><p>${escape(s.description)}</p></article>`).join('');
  const updated = new Date(m.generatedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <meta http-equiv="refresh" content="30"><title>WB-05 实施看板</title><style>
    :root{font-family:"Microsoft YaHei",system-ui,sans-serif;color:#233648;background:#f2f5f8;line-height:1.65}
    *{box-sizing:border-box}body{margin:0}main{max-width:1370px;margin:auto;padding:42px 44px 30px}
    .eyebrow{color:#476a7d;letter-spacing:.16em;font-size:13px;font-weight:700}h1{font-size:32px;line-height:1.3;margin:8px 0 12px}
    .subtitle{color:#536775;margin:0}.notice{border-left:4px solid #b98227;background:#fff8e9;padding:14px 20px;margin:24px 0;color:#644d29;border-radius:5px}
    .stats{display:flex;gap:14px;margin:24px 0 30px}.stat{flex:1;border:1px solid #dce4ea;border-radius:10px;background:#fff;padding:18px 22px}
    .stat strong{display:block;font-size:27px;line-height:1.3;color:#254f60}.stat span{font-size:13px;color:#617582}
    .board{display:grid;grid-template-columns:1fr 1.15fr 1fr;gap:20px}.column{min-width:0;background:#e9eef3;border-radius:12px;padding:18px}
    h2{font-size:16px;margin:0 0 16px;display:flex;justify-content:space-between}h2 small{font-size:12px;color:#637988;font-weight:400}
    .card{background:#fff;border:1px solid #dce5eb;border-top:3px solid #a8b8c5;border-radius:8px;padding:18px;margin-bottom:14px;box-shadow:0 3px 8px #1b354308}
    .card:last-child{margin-bottom:0}.card.scoped{border-top-color:#328373}.card.historical{border-top-color:#b98227}.card.in-progress{border-top-color:#427eab}.card h3{font-size:16px;line-height:1.45;margin:13px 0 9px}
    .card p{font-size:13px;color:#5c707e;margin:0}.badge{display:inline-block;background:#edf2f6;color:#586e7e;padding:3px 9px;border-radius:5px;font-size:11px}
    .scoped .badge{background:#e6f4ed;color:#236756}.historical .badge{background:#fff0d5;color:#8b621f}
    footer{border-top:1px solid #d7e0e7;margin-top:27px;padding-top:18px;color:#667a88;font-size:12px}footer p{margin:6px 0}a{color:#326279}
    @media(max-width:850px){main{padding:25px 18px}.board{grid-template-columns:1fr}.stats{flex-wrap:wrap}.stat{min-width:130px}h1{font-size:26px}}
    </style></head><body><main><div class="eyebrow">WB-05 / 实施进度</div><h1>${m.closed?'WB-05 本机合成验收已收口':'业务接线已完成，正式验收推进中'}</h1>
    <p class="subtitle">${escape(m.phase??'每个阶段保留验证证据与本地提交。')}。实际案件需用户显式选择迁移，不自动迁移。</p>
    <div class="notice">${m.closed?'当前源码、原生程序、便携包和正式回执一致。结论仅限本机 Windows 合成验收；productionReady=false。':m.currentSource ? '当前来源与本阶段回执一致。38/38 仅证明底层存储及相关兼容性；最终复验仍待完成。' :
    '源码或原生程序已变化，需要当前来源复验。下方已完成阶段降为历史结果，旧通过数不作为当前通过。'}</div>
    <section class="stats" aria-label="实施摘要"><div class="stat"><strong>${m.closed?m.counts.verified:m.counts.scoped}</strong><span>${m.closed?'正式验收阶段':'阶段限定验证'}</span></div>
    <div class="stat"><strong>${m.finalTests?escape(m.finalTests):m.scopedTests ? '38 / 38' : '需复验'}</strong><span>${m.closed?'完整回归通过用例':'本阶段测试'}</span></div>
    <div class="stat"><strong>${m.counts.inProgress} 实施中 / ${m.counts.pending} 待推进</strong><span>后续实施与验收阶段</span></div><div class="stat"><strong>${m.closed?'本机合成已收口':'未收口'}</strong><span>WB05-11 / WB05-12 ${m.closed?'当前来源通过':'待产品复验'}</span></div></section>
    <div class="board"><section class="column"><h2>基础能力<small>2 个阶段</small></h2>${cards('foundation')}</section>
    <section class="column"><h2>接线与迁移<small>3 个阶段</small></h2>${cards('integration')}</section>
    <section class="column"><h2>最终验收<small>1 个阶段</small></h2>${cards('acceptance')}
    <p class="subtitle">当前不进入 WB-06。</p></section></div>
    <footer><p>本阶段证据登记：${escape(updated)} · 页面每 30 秒刷新 · <a href="/evidence">查看实施证据摘要</a></p>
    <p>改动前历史记录：12 项通过、1 项需修复。旧冻结回执原样保留，不覆盖当前来源。</p>
    <p>${m.closed?'本机合成验收通过；真实断电未实测，不代表生产就绪。':'尚未完成整体验收与生产就绪判定。'}</p></footer></main></body></html>`;
}

export function createImplementationServer(root) {
  return createServer(async (req, res) => {
    if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
    if (req.url !== '/' && req.url !== '/evidence') { res.writeHead(404); res.end(); return; }
    try {
      const model = await implementationSnapshot(root);
      res.writeHead(200, { 'Content-Type': req.url === '/' ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8',
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'" });
      res.end(req.url === '/' ? implementationPage(model) : JSON.stringify(model));
    } catch {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', Refresh: '30' });
      res.end('证据暂不可读，未确认当前实施状态。');
    }
  });
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.WB05_IMPLEMENTATION_PORT ?? 0);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid local port');
  const server = createImplementationServer(resolve('.'));
  server.listen(port, '127.0.0.1', async () => {
    const url = `http://127.0.0.1:${server.address().port}/`;
    await writeFile('artifacts/WB-05/implementation-dashboard-address.json', JSON.stringify({ task: 'WB-05', url,
      pid: process.pid, readOnly: true, startedAt: new Date().toISOString(), entry: 'tools/wb05/implementation-dashboard.mjs' }) + '\n');
    console.log(url);
  });
}

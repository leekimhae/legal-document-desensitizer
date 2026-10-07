// Observe registered WB-05 evidence; never starts or modifies acceptance jobs.
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const definitions = [
  ['Main-native-normal-and-replacement', '产品签署写入防护', '正常追加、检查后目录联接与硬链接替换；拒绝攻击且外部文件不变。'],
  ['retained-legacy-seal-replacement', '旧签署入口路径竞态', '收口旧签署写入口；修复后须拒绝替换，并保持正常操作对照。'],
  ['signature-truncated-distinct-code', '签署台账半行处置', '区分截断与其他损坏，提供明确处置与审计记录，保留原始半行。'],
  ['Main-native-file-symlink', '文件符号链接攻击', '在具备创建权限的 Windows 环境建立真实攻击，核对外部字节与清理。'],
  ['all-new-io-entry-attacks-and-runtime-private-content', '其余入口与敏感内容', '补测发布、映射、恢复、审计入口及日志、响应、临时文件、发布产物。'],
];
const lanes = [['passed', '已通过'], ['failed', '需修复'], ['blocked', '权限阻塞'], ['pending', '待验收']];
const repairChecks = ['native-repair', 'python-repair', 'signature-board', 'signature-mutations',
  'signature-contract', 'lint', 'typecheck', 'schema', 'dashboard'];
const repairSources = ['python-core/desensitizer_core/sensitive/signature.py',
  'tools/sensitive/signature-native-writer.mjs', 'tools/sensitive/signature_writer.py',
  'tools/sensitive/prepare-signature-append.py', 'out/native/PathBroker.exe', 'out/native/SidecarHost.exe',
  'desktop/electron/release/release-sign-intent.ts', 'desktop/shared/sensitive-contract.ts',
  'contracts/sensitive/release-signature-v1.json'];
export const closeoutChecks = Object.freeze(['mapping-salt-native', 'runtime-privacy', 'privacy-scanner',
  'lint', 'typecheck', 'schema', 'signature-revalidation', 'dashboard', 'python-io']);
export const closeoutSources = Object.freeze(['desktop/electron/case/commit-store.ts',
  'desktop/electron/case/passphrase-record.ts', 'desktop/electron/paths/native-broker.ts',
  'desktop/native/PathBroker.cs', 'out/native/PathBroker.exe', 'out/native/SidecarHost.exe',
  'python-core/desensitizer_core/sidecar_worker.py', 'python-core/desensitizer_core/sensitive/recovery.py',
  'python-core/desensitizer_core/sensitive/audit.py', 'python-core/desensitizer_core/sensitive/vault.py',
  'python-core/desensitizer_core/sensitive/passphrase.py', 'tests/product/wb05-mapping-race.test.mjs',
  'tests/product/passphrase-record.test.mjs', 'tests/product/review-salt-boundary.test.mjs',
  'tests/product/wb05-runtime-privacy.mjs', 'tests/product/wb05-runtime-privacy.test.mjs',
  'tests/product/release-recovery-engine-session.test.mjs', 'tests/product/release-audit-engine-session.test.mjs',
  'tests/product/release-publish-engine-session.test.mjs', 'tests/product/release-access-engine-session.test.mjs',
  'artifacts/WB-05/task-dashboard.mjs', 'artifacts/WB-05/task-dashboard.test.mjs',
  'python-core/desensitizer_core/sensitive/checked_io.py',
  'python-core/desensitizer_core/publish/atomic_release.py', 'artifacts/WB-05/closeout-audit-probe.py',
  'artifacts/WB-05/closeout-recovery-publish-probe.py',
  'artifacts/WB-05/closeout-version-directory-probe.py',
  'python-core/tests/test_checked_io.py', 'artifacts/WB-05/run-closeout-python.py']);
export const closeoutFindings = Object.freeze(['WB05-03', 'WB05-04', 'WB05-05', 'WB05-06', 'WB05-07']);
export const resumeSources = Object.freeze(['desktop/electron/case/review-salt.ts',
  'tests/product/wb05-remaining-entries.test.mjs', 'python-core/tests/test_wb05_remaining_io.py',
  'python-core/desensitizer_core/sensitive/checked_io.py', 'python-core/desensitizer_core/sensitive/recovery.py',
  'python-core/desensitizer_core/publish/atomic_release.py',
  'tests/product/release-audit-engine-session.test.mjs', 'tests/product/release-recovery-engine-session.test.mjs',
  'out/native/PathBroker.exe', 'out/native/SidecarHost.exe']);
const countedChecks = closeoutChecks.filter(name => !['lint', 'typecheck', 'schema'].includes(name));
const hashValid = value => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);

function validateCloseout(receipt) {
  if (receipt.task !== 'WB-05' || receipt.status !== 'verified' || receipt.productionReady !== false ||
      !Number.isFinite(Date.parse(receipt.generatedAt)) ||
      JSON.stringify(receipt.findings) !== JSON.stringify(closeoutFindings) ||
      !Array.isArray(receipt.checks) || receipt.checks.length !== closeoutChecks.length ||
      new Set(receipt.checks.map(check => check.name)).size !== closeoutChecks.length ||
      !closeoutChecks.every(name => receipt.checks.some(check => check.name === name)) ||
      receipt.checks.some(check => check.exitCode !== 0 || typeof check.log !== 'string' ||
        !check.log.length || !hashValid(receipt.bindings?.[check.log]) ||
        countedChecks.includes(check.name) && (!Number.isSafeInteger(check.tests) || check.tests <= 0 ||
          check.pass !== check.tests || check.fail !== 0 || check.cancelled !== 0 || check.skipped !== 0)) ||
      !closeoutSources.every(path => hashValid(receipt.bindings?.[path])) ||
      receipt.cleanup?.ownedNativeProcesses !== 0 || receipt.cleanup?.ownedTemporaryRootsRemoved !== true ||
      receipt.cleanup?.journalCount !== 0 || receipt.cleanup?.leaseCount !== 0)
    throw new Error('收口复验不完整');
}
const escape = value => String(value ?? '').replace(/[&<>"']/g,
  char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const time = value => new Date(value).toLocaleString('zh-CN', {
  timeZone: 'Asia/Shanghai', hour12: false, month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
});

export function model(report, now = Date.now(), repairProgress = null, repair = null, closeout = null, resume = null) {
  if (report?.task !== 'WB-05' || report.productionReady !== false ||
      !Array.isArray(report.gates) || report.gates.length !== definitions.length ||
      !Number.isFinite(Date.parse(report.generatedAt))) throw new Error('证据格式不完整');
  const ids = new Set(report.gates.map(g => g.id));
  if (ids.size !== definitions.length || !definitions.every(([id]) => ids.has(id)) ||
      report.gates.some(g => !lanes.some(([status]) => status === g.status))) throw new Error('证据门禁不完整');
  const tasks = definitions.map(([id, title, description]) => {
    const gate = report.gates.find(g => g.id === id);
    let measurement = '';
    if (id === 'retained-legacy-seal-replacement' && gate.status === 'failed') {
      const count = report.findings?.find(f => f.id === 'WB05-01')?.outsideByteCount;
      measurement = Number.isSafeInteger(count) ? `旧入口向外部测试文件追加 ${count} 字节。未证明产品界面可触达。` : '攻击门禁未通过。';
    }
    if (id === 'signature-truncated-distinct-code' && gate.status === 'failed') measurement = '当前仍归为通用台账损坏，未形成独立截断处置。';
    if (id === 'Main-native-file-symlink' && gate.status === 'blocked') measurement = '创建返回 EPERM，攻击未建立；不能算防护通过。';
    if (id === 'Main-native-normal-and-replacement' && gate.status === 'passed') measurement = '三场景通过；外部文件字节不变，自有临时根已清理。';
    return { id, title, description, status: gate.status, measurement };
  });
  const counts = Object.fromEntries(lanes.map(([status]) => [status, tasks.filter(t => t.status === status).length]));
  const suites = [['native-focused', '台账与签署'], ['privacy-focused', '隐私与恢复'], ['signature-snapshot', '签署纯快照']]
    .map(([name, label]) => {
      const row = report.executions?.find(e => e.name === name);
      const passed = row?.exitCode === 0 && Number.isSafeInteger(row.tests) && row.tests > 0 &&
        (name === 'signature-snapshot' || row.pass === row.tests && row.fail === 0);
      return { label, reading: passed ? `${row.tests}/${row.tests}` : '未确认' };
    });
  if (repairProgress && (repairProgress.task !== 'WB-05' ||
      !['running', 'failed', 'verified'].includes(repairProgress.status) ||
      !Number.isFinite(Date.parse(repairProgress.updatedAt)))) throw new Error('修复证据格式无效');
  if (repair) {
    if (repair.task !== 'WB-05' || repair.status !== 'verified' || repair.productionReady !== false ||
        !Number.isFinite(Date.parse(repair.generatedAt)) ||
        JSON.stringify(repair.findings) !== JSON.stringify(['WB05-01', 'WB05-02']) ||
        !Array.isArray(repair.executions) || repair.executions.length !== repairChecks.length ||
        !repairChecks.every(name => repair.executions.some(e => e.name === name)) ||
        repair.executions.some(e => e.exitCode !== 0 || !e.log || !repair.bindings?.[e.log]) ||
        !repairSources.every(path => /^[a-f0-9]{64}$/.test(repair.bindings?.[path] ?? '')) ||
        repair.cleanup?.ownedNativeProcesses !== 0 || repair.cleanup?.ownedTemporaryRootsRemoved !== true)
      throw new Error('修复复验不完整');
    for (const task of tasks.filter(t => ['retained-legacy-seal-replacement', 'signature-truncated-distinct-code'].includes(t.id))) {
      task.status = 'passed';
      task.measurement = task.id.startsWith('retained') ? '路径写入已迁到原生适配器；正常操作与检查后替换反例通过。'
        : '截断独立错误码与提示已接通；原始字节保留，拒绝记录仅含安全元数据。';
    }
    for (const [status] of lanes) counts[status] = tasks.filter(t => t.status === status).length;
  }
  const repairHistorical = repairProgress?.reverificationRequired === true;
  if (repairHistorical) for (const task of tasks.slice(0, 3)) {
    task.status = 'pending'; task.measurement = '代码变更后等待当前来源复验；旧修复读数作为历史保留。';
  }
  if (closeout) {
    validateCloseout(closeout);
    tasks.push({ id: 'WB05-03', title: '映射落盘竞态', status: 'passed',
      description: '映射写入检查后替换与正常对照已绑定当前来源。',
      measurement: '原生读写反例、运行敏感内容与清理读数已登记；不提升旧签署证据。' },
    { id: 'WB05-04', title: '盐记录读写边界', status: 'passed',
      description: '盐记录受控读取与创建竞态已绑定当前来源。',
      measurement: '检查后替换与内容变化拒绝；源文件和外部字节保持不变。' },
    ...[
      ['WB05-05', '审计追加边界', '旧审计追加入口的真实句柄写入与父目录固定防护。'],
      ['WB05-06', '恢复暂存边界', '旧恢复固定暂存入口的真实句柄写入与父目录固定防护。'],
      ['WB05-07', '发布临时写入边界', '旧发布临时写入入口的真实句柄写入与父目录固定防护。'],
    ].map(([id, title, description]) => ({ id, title, description, status: 'passed',
      measurement: '合成探针与正常对照已绑定当前来源，外部字节不变；未证明实际界面或隔离进程链路可触达。' })));
  }
  if (resume) {
    const names = ['review-salt', 'remaining-python', 'main-read-attacks'];
    if (resume.task !== 'WB-05' || resume.status !== 'verified' || resume.productionReady !== false ||
        !Number.isFinite(Date.parse(resume.generatedAt)) ||
        JSON.stringify(resume.findings) !== JSON.stringify(['WB05-08', 'WB05-09', 'WB05-10']) ||
        !Array.isArray(resume.checks) || resume.checks.length !== names.length ||
        !names.every(name => resume.checks.some(c => c.name === name)) ||
        resume.checks.some(c => c.exitCode !== 0 || typeof c.log !== 'string' || !hashValid(resume.bindings?.[c.log]) ||
          !Number.isSafeInteger(c.tests) || c.tests <= 0 || c.pass !== c.tests || c.fail !== 0 || c.cancelled !== 0 || c.skipped !== 0) ||
        !resumeSources.every(path => hashValid(resume.bindings?.[path])) ||
        resume.cleanup?.ownedNativeProcesses !== 0 || resume.cleanup?.ownedTemporaryRootsRemoved !== true ||
        resume.cleanup?.journalCount !== 0 || resume.cleanup?.leaseCount !== 0)
      throw new Error('入口复验不完整');
    tasks.push(...[
      ['WB05-08', '复核盐记录边界', '实际硬链接与检查后替换拒绝，正常创建和读取通过。'],
      ['WB05-09', '发布清单与读取边界', '清单写入与发布读取改用受控句柄；外部字节不变。'],
      ['WB05-10', '恢复与发布暂存内容', '晋升句柄重新计算暂存摘要；同文件内容被改写时拒绝并清理。'],
    ].map(([id, title, description]) => ({ id, title, description, status: 'passed',
      measurement: '当前来源定点与隔离流程复验已登记；候选目录内容固定到晋升的整体门禁仍待验收。' })));
  }
  for (const [status] of lanes) counts[status] = tasks.filter(t => t.status === status).length;
  return { tasks, counts, suites, now, repairProgress, repair, repairHistorical, closeout, resume,
    evidenceAt: report.generatedAt, closed: false,
    sourceHead: report.sourceHead ?? '未登记', evidence: report.evidence ?? {}, cleanup: report.cleanup };
}

export async function snapshot(root) {
  let repairProgress = null;
  try { repairProgress = JSON.parse(await readFile(join(root, 'artifacts/WB-05/repair-progress.json'), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  let repair = null;
  try { repair = JSON.parse(await readFile(join(root, 'artifacts/WB-05/repair-verification.json'), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const validateBindings = async (bindings, compareCurrent = true) => {
    for (const [path, hash] of Object.entries(bindings ?? {})) {
      if (!hashValid(hash) || path.includes('..') || /^(?:[\\/]|[A-Za-z]:)/.test(path)) throw new Error('复验绑定无效');
      if (compareCurrent && createHash('sha256').update(await readFile(join(root, path))).digest('hex') !== hash)
        throw new Error('复验来源已漂移');
    }
  };
  if (repair) await validateBindings(repair.bindings, repairProgress?.reverificationRequired !== true);
  let closeout = null;
  try { closeout = JSON.parse(await readFile(join(root, 'artifacts/WB-05/closeout-verification.json'), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (closeout) {
    validateCloseout(closeout);
    await validateBindings(closeout.bindings);
  }
  let resume = null;
  try { resume = JSON.parse(await readFile(join(root, 'artifacts/WB-05/resume-entries-verification.json'), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (resume) await validateBindings(resume.bindings);
  return model(JSON.parse(await readFile(join(root, 'artifacts/WB-05/initial-acceptance.json'), 'utf8')),
    Date.now(), repairProgress, repair, closeout, resume);
}

export function page(m) {
  const progress = m.repairProgress ? `<p><strong>修复阶段登记：${escape(m.repairProgress.activeFinding)}</strong> · ${escape(m.repairProgress.phase)}<br>登记于 ${escape(time(m.repairProgress.updatedAt))}；首轮门禁结论保留，修复复验结果另行登记。</p>` : '<p>当前报告没有运行中任务登记，尚不进入 WB-06。</p>';
  const columns = lanes.map(([status, label]) => `<section class="lane ${status}">
    <h2><span class="dot"></span>${label}<span class="count">${m.counts[status]}</span></h2>
    ${m.tasks.filter(t => t.status === status).map(t => `<article class="card">
      <p class="task-id">${escape(t.id.startsWith('WB05-') ? t.id : t.id.startsWith('retained') ? 'WB05-01' : t.id.startsWith('signature') ? 'WB05-02' : '验收门禁')}</p>
      <h3>${escape(t.title)}</h3><p>${escape(t.description)}</p>
      ${t.measurement ? `<p class="measurement">${escape(t.measurement)}</p>` : ''}</article>`).join('') || '<p class="empty">暂无登记项</p>'}
    </section>`).join('');
  const cleanup = m.cleanup ? `<p>上次清理（${escape(time(m.cleanup.checkedAt))}）：原生进程 ${escape(m.cleanup.nativeProcessCount)} · 恢复日志 ${escape(m.cleanup.journalCount)} · 租约 ${escape(m.cleanup.leaseCount)}。这是已登记读数。</p>` : '';
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="15">
    <title>WB-05 任务看板</title><style>
    :root{color-scheme:light dark;--bg:light-dark(#f4f5f7,#17191c);--fg:light-dark(#222830,#e6e9ee);--card:light-dark(#fff,#22262b);--muted:light-dark(#67717d,#acb5c0);--line:light-dark(#dce1e7,#373e48);--soft:light-dark(#e9edf2,#2b3139);--green:light-dark(#2f7254,#8fc9ab);--red:light-dark(#a24143,#e8a1a3);--amber:light-dark(#936717,#dcc18a);--pending:light-dark(#5b708a,#a6bdd9)}
    *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.6 system-ui,'Microsoft YaHei',sans-serif}
    main{max-width:1320px;margin:auto;padding:30px}header{display:flex;align-items:flex-start;justify-content:space-between;gap:24px;margin-bottom:22px}
    h1{font-size:28px;font-weight:600;margin:0 0 6px}h2{font-size:16px;font-weight:600;margin:0 0 18px;display:flex;align-items:center;gap:8px}h3{font-size:16px;margin:0 0 10px;font-weight:600}
    p{margin:0 0 12px}a{color:inherit}.subtitle,.meta,.empty{color:var(--muted)}.meta{text-align:right;font-size:13px;white-space:nowrap}.badge{display:inline-block;padding:4px 12px;border-radius:20px;background:var(--soft);font-size:13px;margin-bottom:10px}
    .notice{padding:14px 18px;background:var(--card);border-radius:12px;margin-bottom:22px}.notice strong{font-weight:600}.notice p{margin:5px 0 0;color:var(--muted);font-size:13px}
    .board{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}.lane{background:var(--soft);border-radius:14px;padding:16px;min-height:355px}.count{margin-left:auto;font-variant-numeric:tabular-nums;color:var(--muted)}.dot{height:8px;width:8px;border-radius:50%;background:var(--pending)}.passed .dot{background:var(--green)}.failed .dot{background:var(--red)}.blocked .dot{background:var(--amber)}
    .card{background:var(--card);border-radius:10px;padding:17px;margin-bottom:14px;box-shadow:0 2px 5px rgb(0 0 0 / 4%)}.card p{font-size:13px;color:var(--muted)}.card .task-id{font-size:12px;margin-bottom:8px}.card .measurement{margin:13px 0 0;padding-top:12px;border-top:1px solid var(--line);color:var(--fg)}
    .suites{display:flex;gap:24px;flex-wrap:wrap;margin:24px 0;padding:16px 20px;background:var(--card);border-radius:12px}.suites span{color:var(--muted);font-size:13px}.suites strong{margin-left:8px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--fg)}
    details{color:var(--muted);font-size:13px}summary{cursor:pointer}details p{margin:12px 0;overflow-wrap:anywhere}footer{margin-top:22px;font-size:12px;color:var(--muted)}
    @media(max-width:1000px){.board{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:600px){main{padding:18px}header{display:block}.meta{text-align:left;margin-top:15px}.board{grid-template-columns:1fr}.lane{min-height:0}}
    </style></head><body><main><header><div><span class="badge">WB-05 · 路径竞态与隐私边界</span><h1>任务看板</h1><p class="subtitle">已登记 ${m.tasks.length} 项门禁 · 每 15 秒自动刷新</p></div>
    <div class="meta">证据更新时间 ${escape(time(m.evidenceAt))}<br>本次读取 ${escape(time(m.now))}<br>北京时间</div></header>
    <div class="notice"><strong>首轮验收尚未收口</strong><p>展示已登记证据；页面仅刷新读数。</p>${progress}</div>
    <div class="board">${columns}</div><div class="suites"><span>首轮历史专项测试</span>${m.suites.map(s => `<span>${escape(s.label)}<strong>${escape(s.reading)}</strong></span>`).join('')}</div>
    ${m.repair ? `<div class="suites"><span>${m.repairHistorical ? '历史修复复验（等待当前来源复验）' : '修复复验'} ${escape(time(m.repair.generatedAt))}</span>${m.repair.executions.map(e => `<span>${escape(e.label)}<strong>${escape(e.reading ?? 'exit 0')}</strong></span>`).join('')}</div>` : ''}
    ${m.closeout ? `<div class="suites"><span>映射、盐记录与旧写入口当前来源复验 ${escape(time(m.closeout.generatedAt))}</span>${m.closeout.checks.map(e => `<span>${escape(e.label ?? e.name)}<strong>${escape(e.reading ?? (e.tests ? `${e.pass}/${e.tests}` : 'exit 0'))}</strong></span>`).join('')}</div>` : ''}
    ${m.resume ? `<div class="suites"><span>续验入口与暂存内容 ${escape(time(m.resume.generatedAt))}</span>${m.resume.checks.map(e => `<span>${escape(e.label ?? e.name)}<strong>${escape(`${e.pass}/${e.tests}`)}</strong></span>`).join('')}</div>` : ''}
    <details><summary>证据来源与上次清理</summary><p>受测起点：${escape(m.sourceHead)}</p>${cleanup}<p>原生攻击 ${escape(m.evidence.nativeRunId)}<br>符号链接诊断 ${escape(m.evidence.symlinkRunId)}<br>旧签署攻击 ${escape(m.evidence.legacyRunId)}</p><p><a href="/evidence">查看已登记原始记录</a></p></details>
    <footer>本机只读看板 · 合成验收范围 · 专项测试通过不等于全部验收完成 · productionReady=false</footer></main></body></html>`;
}

export function createDashboardServer(root) {
  return createServer(async (req, res) => {
    if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
    if (req.url !== '/' && req.url !== '/evidence') { res.writeHead(404); res.end(); return; }
    try {
      const raw = await readFile(join(root, 'artifacts/WB-05/initial-acceptance.json'), 'utf8');
      const m = await snapshot(root);
      res.writeHead(200, { 'Content-Type': req.url === '/' ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8',
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'" });
      res.end(req.url === '/' ? page(m) : raw);
    } catch {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', Refresh: '15' });
      res.end('证据暂不可读，未确认当前验收状态。');
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve('.');
  const server = createDashboardServer(root);
  server.listen(Number(process.env.WB05_DASHBOARD_PORT ?? 0), '127.0.0.1', async () => {
    const url = `http://127.0.0.1:${server.address().port}/`;
    await writeFile(join(root, 'artifacts/WB-05/task-dashboard-address.json'),
      JSON.stringify({ task: 'WB-05', url, pid: process.pid, readOnly: true, startedAt: new Date().toISOString() }) + '\n');
    console.log(url);
  });
}

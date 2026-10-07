// Successor evidence view; prior formal source freezes remain immutable.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { snapshot, page } from './task-dashboard.mjs';

const sources = ['desktop/electron/case/commit-store.ts', 'desktop/electron/paths/native-broker.ts',
  'desktop/native/PathBroker.cs', 'out/native/PathBroker.exe', 'artifacts/WB-05/resume-file-symlink.mjs'];
const logPath = 'artifacts/WB-05/permission-symlink-elevated.log';
const exitPath = 'artifacts/WB-05/permission-symlink-elevated.exit';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const hashValid = value => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);
const runValid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(value);

function validateReport(report) {
  const rows = report?.results;
  if (report?.task !== 'WB-05' || report.status !== 'passed' || report.productionReady !== false ||
      !runValid(report.runId) || !Number.isFinite(Date.parse(report.checkedAt)) || report.sourceUnchanged !== true ||
      Object.keys(report.before ?? {}).length !== sources.length || Object.keys(report.after ?? {}).length !== sources.length ||
      !sources.every(path => hashValid(report.before?.[path]) && report.before[path] === report.after?.[path]) ||
      !Array.isArray(rows) || rows.length !== 2 || rows[0].attack !== 'clean-control' || rows[1].attack !== 'symlink-after-inspect' ||
      rows.some(row => row.passed !== true || row.error !== undefined || row.classification !== undefined ||
        row.outsideUnchanged !== true || !hashValid(row.outsideBeforeSha256) ||
        row.outsideBeforeSha256 !== row.outsideAfterSha256 || row.handleReleased !== true || row.cleanupAbsent !== true) ||
      rows[0].code !== undefined || rows[0].attackCreated !== false || rows[0].synchronized !== false ||
      rows[1].attackCreated !== true || rows[1].synchronized !== true || rows[1].code !== 'PATH_LINK')
    throw new Error('符号链接实测不完整');
}

export function permissionModel(base, report) {
  validateReport(report);
  const m = structuredClone(base);
  const gate = m.tasks.find(task => task.id === 'Main-native-file-symlink');
  if (!gate) throw new Error('符号链接门禁缺失');
  gate.status = 'passed';
  gate.measurement = '真实文件符号链接已建立；PATH_LINK 拒绝，外部字节不变，句柄和临时目录已清理。';
  for (const status of ['passed', 'failed', 'blocked', 'pending']) m.counts[status] = m.tasks.filter(task => task.status === status).length;
  m.evidenceAt = report.checkedAt;
  m.evidence.symlinkRunId = report.runId;
  if (m.repairProgress) {
    m.repairProgress.phase = '十项定点修复与真实文件符号链接已复验；剩余内容变更门禁未收口';
    m.repairProgress.updatedAt = report.checkedAt;
  }
  m.closed = false;
  return m;
}

export async function verifyPermissionEvidence(root, receipt) {
  if (receipt?.task !== 'WB-05' || receipt.status !== 'verified' || receipt.productionReady !== false ||
      receipt.exitCode !== 0 || !Number.isFinite(Date.parse(receipt.generatedAt)) ||
      typeof receipt.report !== 'string' ||
      !/^artifacts\/WB-05\/resume-file-symlink-[a-f0-9-]{36}\.json$/u.test(receipt.report))
    throw new Error('符号链接登记无效');
  const required = [...sources, receipt.report, logPath, exitPath];
  if (!required.every(path => hashValid(receipt.bindings?.[path]))) throw new Error('符号链接绑定缺失');
  for (const [path, hash] of Object.entries(receipt.bindings)) {
    if (!hashValid(hash) || path.includes('..') || /^(?:[\\/]|[A-Za-z]:)/u.test(path))
      throw new Error('符号链接绑定无效');
    if (sha(await readFile(join(root, path))) !== hash) throw new Error('符号链接来源已漂移');
  }
  if ((await readFile(join(root, exitPath), 'utf8')).trim() !== '0') throw new Error('符号链接退出码未通过');
  const report = JSON.parse(await readFile(join(root, receipt.report), 'utf8'));
  validateReport(report);
  if (receipt.report !== `artifacts/WB-05/resume-file-symlink-${report.runId}.json` ||
      !sources.every(path => report.before[path] === receipt.bindings[path])) throw new Error('符号链接来源绑定不一致');
  const log = JSON.parse(await readFile(join(root, logPath), 'utf8'));
  if (log.report !== receipt.report || log.status !== 'passed' || JSON.stringify(log.results) !== JSON.stringify(report.results))
    throw new Error('符号链接实际日志不一致');
  return report;
}

export async function permissionSnapshot(root) {
  const base = await snapshot(root);
  const receipt = JSON.parse(await readFile(join(root, 'artifacts/WB-05/permission-symlink-verification.json'), 'utf8'));
  return permissionModel(base, await verifyPermissionEvidence(root, receipt));
}

export function createPermissionDashboardServer(root) {
  return createServer(async (req, res) => {
    if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
    if (req.url !== '/' && req.url !== '/evidence') { res.writeHead(404); res.end(); return; }
    try {
      const m = await permissionSnapshot(root);
      res.writeHead(200, { 'Content-Type': req.url === '/' ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8',
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'" });
      res.end(req.url === '/' ? page(m) : JSON.stringify({ task: 'WB-05', counts: m.counts, closed: false,
        productionReady: false, permission: JSON.parse(await readFile(join(root, 'artifacts/WB-05/permission-symlink-verification.json'), 'utf8')) }));
    } catch {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', Refresh: '15' });
      res.end('证据暂不可读，未确认当前验收状态。');
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createPermissionDashboardServer(resolve('.'));
  server.listen(Number(process.env.WB05_DASHBOARD_PORT ?? 0), '127.0.0.1', async () => {
    const url = `http://127.0.0.1:${server.address().port}/`;
    await writeFile('artifacts/WB-05/task-dashboard-address.json', JSON.stringify({ task: 'WB-05', url,
      pid: process.pid, readOnly: true, startedAt: new Date().toISOString(), entry: 'permission-dashboard.mjs' }) + '\n');
    console.log(url);
  });
}

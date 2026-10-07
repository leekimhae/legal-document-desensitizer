// Read-only final verdict view; never mutates product source or prior receipts.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { permissionSnapshot } from './permission-dashboard.mjs';
import { page } from './task-dashboard.mjs';

const sources = ['desktop/native/PathBroker.cs', 'out/native/PathBroker.exe',
  'python-core/desensitizer_core/sensitive/checked_io.py',
  'python-core/desensitizer_core/publish/atomic_release.py', 'python-core/tests/test_atomic_release.py',
  'artifacts/WB-05/final-content-boundary-probe.py'];
const logPath = 'artifacts/WB-05/final-content-boundary-native.log';
const exitPath = 'artifacts/WB-05/final-content-boundary-native.exit';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const hashValid = value => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);

function validateReport(report) {
  const rows = report?.rows;
  if (report?.task !== 'WB-05' || report.status !== 'failed' || report.productionReady !== false ||
      report.diagnosticError !== undefined || report.sourceUnchanged !== true || report.cleanupAbsent !== true ||
      !Array.isArray(rows) || rows.length !== 4 ||
      rows.some((row, i) => row.finding !== (i < 2 ? 'WB05-11' : 'WB05-12') ||
        row.scenario !== (i % 2 ? 'late-write' : 'normal-control') || row.outsideUnchanged !== true ||
        row.refused !== false || row.passed !== (i % 2 === 0) || row.attackCreated !== (i % 2 === 1)) ||
      rows[0].nativeResponse?.ok !== true || rows[1].nativeResponse?.ok !== true ||
      rows[1].oldComparedContentChangedBeforeRename !== true || rows[1].changedOldContentOverwritten !== true ||
      rows[2].changedContentPromoted !== false || rows[3].changedContentPromoted !== true ||
      report.nativeVariant?.actorOnly !== true || report.nativeVariant?.installed !== false ||
      !hashValid(report.nativeVariant?.sourceSha256) ||
      Object.keys(report.before ?? {}).length !== sources.length || Object.keys(report.after ?? {}).length !== sources.length ||
      !sources.every(path => hashValid(report.before?.[path]) && report.before[path] === report.after?.[path]))
    throw new Error('内容边界证据不完整');
}

export function finalContentModel(base, report, generatedAt = new Date().toISOString()) {
  validateReport(report);
  const m = structuredClone(base);
  const gate = m.tasks.find(task => task.id === 'all-new-io-entry-attacks-and-runtime-private-content');
  if (!gate) throw new Error('内容边界总门禁缺失');
  gate.status = 'failed';
  gate.measurement = 'WB05-11：旧目标比较后改写仍被覆盖；WB05-12：候选内容校验后改写仍被晋升。两个正常对照通过，两个拒绝门禁未通过；外部字节不变且自有夹具已清理。';
  for (const status of ['passed', 'failed', 'blocked', 'pending']) m.counts[status] = m.tasks.filter(task => task.status === status).length;
  m.repairProgress = { ...m.repairProgress, status: 'failed', activeFinding: 'WB05-11 / WB05-12',
    phase: '最终内容边界验收未通过，等待存储与发布提交方案确认', updatedAt: generatedAt };
  m.evidenceAt = generatedAt;
  m.closed = false;
  return m;
}

export async function verifyFinalContentEvidence(root, receipt) {
  if (receipt?.task !== 'WB-05' || receipt.status !== 'failed' || receipt.productionReady !== false ||
      receipt.exitCode !== 1 || !Number.isFinite(Date.parse(receipt.generatedAt)) ||
      typeof receipt.report !== 'string' ||
      !/^artifacts\/WB-05\/final-content-boundary-[a-f0-9-]{36}\.json$/u.test(receipt.report))
    throw new Error('内容边界登记无效');
  if (![...sources, receipt.report, logPath, exitPath].every(path => hashValid(receipt.bindings?.[path])))
    throw new Error('内容边界绑定缺失');
  for (const [path, hash] of Object.entries(receipt.bindings)) {
    if (!hashValid(hash) || path.includes('..') || /^(?:[\\/]|[A-Za-z]:)/u.test(path)) throw new Error('内容边界绑定无效');
    if (sha(await readFile(join(root, path))) !== hash) throw new Error('内容边界来源已漂移');
  }
  if ((await readFile(join(root, exitPath), 'utf8')).trim() !== '1') throw new Error('内容边界退出码不一致');
  const report = JSON.parse(await readFile(join(root, receipt.report), 'utf8'));
  validateReport(report);
  if (receipt.report !== `artifacts/WB-05/final-content-boundary-${report.runId}.json` ||
      !sources.every(path => report.before[path] === receipt.bindings[path])) throw new Error('内容边界来源绑定不一致');
  const log = JSON.parse(await readFile(join(root, logPath), 'utf8'));
  if (log.report?.replaceAll('\\', '/') !== receipt.report || log.status !== 'failed' ||
      log.cleanupAbsent !== true || log.sourceUnchanged !== true || !isDeepStrictEqual(log.rows, report.rows))
    throw new Error('内容边界实际日志不一致');
  return report;
}

export async function finalContentSnapshot(root) {
  const base = await permissionSnapshot(root);
  const receipt = JSON.parse(await readFile(join(root, 'artifacts/WB-05/final-content-boundary-verification.json'), 'utf8'));
  return finalContentModel(base, await verifyFinalContentEvidence(root, receipt), receipt.generatedAt);
}

export function createFinalContentDashboardServer(root) {
  return createServer(async (req, res) => {
    if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); res.end(); return; }
    if (req.url !== '/' && req.url !== '/evidence') { res.writeHead(404); res.end(); return; }
    try {
      const m = await finalContentSnapshot(root);
      res.writeHead(200, { 'Content-Type': req.url === '/' ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8',
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'" });
      res.end(req.url === '/' ? page(m) : JSON.stringify({ task: 'WB-05', counts: m.counts, closed: false,
        productionReady: false, finalContent: JSON.parse(await readFile(join(root, 'artifacts/WB-05/final-content-boundary-verification.json'), 'utf8')) }));
    } catch {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', Refresh: '15' });
      res.end('证据暂不可读，未确认当前验收状态。');
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createFinalContentDashboardServer(resolve('.'));
  server.listen(Number(process.env.WB05_DASHBOARD_PORT ?? 0), '127.0.0.1', async () => {
    const url = `http://127.0.0.1:${server.address().port}/`;
    await writeFile('artifacts/WB-05/task-dashboard-address.json', JSON.stringify({ task: 'WB-05', url,
      pid: process.pid, readOnly: true, startedAt: new Date().toISOString(), entry: 'final-content-dashboard.mjs' }) + '\n');
    console.log(url);
  });
}

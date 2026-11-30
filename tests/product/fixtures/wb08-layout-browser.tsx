import { createRoot } from 'react-dom/client';
import { caseFailure } from '../../../desktop/shared/case-contract.ts';
import { workspaceFailure } from '../../../desktop/shared/workspace-contract.ts';
import { stages } from '../../../desktop/renderer/src/shell-model.ts';
import '../../../desktop/renderer/src/styles.css';

const workspace = { workspaceId: '00000000-0000-4000-8000-000000000001',
  caseLabel: '合成长案件名称与窗口缩放核对'.repeat(4), revision: 1,
  publication: 'unpublished', storageFormat: 'activation-v2' };
const documents = Array.from({ length: 48 }, (_, index) => ({
  materialId: '00000000-0000-4000-8000-' + String(index + 2).padStart(12, '0'),
  name: '合成长材料名称'.repeat(15) + '-' + index + '.txt', extension: '.txt', bytes: 64,
  sha256: 'a'.repeat(64), importedAt: '2026-10-16T00:00:00.000Z',
}));
const currentWorkspace = location.search.includes('empty') ? null : workspace;
const probe = {
  caseLabel: currentWorkspace?.caseLabel ?? '',
  stageLabels: Object.fromEntries(stages.map(stage => [stage.id, stage.label])),
  requests: [] as { channel: string; action: string; write: boolean }[],
  writes: [] as string[],
};
Object.assign(window, { layoutProbe: probe });
// Only declared read actions may load with a panel. Unknown actions fail closed,
// including new business writes whose names do not match a verb suffix.
const readOnlyActions: Record<string, ReadonlySet<string>> = {
  workspace: new Set(['status', 'list-imports', 'list-routes', 'route-batch-status', 'migration.inspect']),
  case: new Set(['policy.catalog', 'policy.get', 'scan.receipt', 'resolve.receipt', 'vault.status',
    'task.status', 'review.list', 'review.preview', 'decisions.state', 'review.snapshot',
    'batch.plan', 'manual.plan', 'manual.state', 'region.plan', 'region.final-plan',
    'region.page', 'review.readiness']),
  release: new Set(['release.plan', 'release.status', 'recovery.warning', 'audit.read', 'audit.verify']),
  restore: new Set(['list-cases']),
  projects: new Set(['list']),
  runtime: new Set(['status']),
};
const record = (channel: string, input: { action?: string }) => {
  const action = input.action ?? '';
  const write = !readOnlyActions[channel]?.has(action);
  probe.requests.push({ channel, action, write });
  if (write) probe.writes.push(channel + ':' + action);
};
window.caseWorkspace = { request: async (input: { requestId: string; action: string }) => {
  record('workspace', input);
  if (input.action === 'create') {
    await new Promise(resolve => setTimeout(resolve, 150));
    return workspaceFailure(input.requestId, 'WORKSPACE_IO');
  }
  return {
    protocolVersion: 1, requestId: input.requestId, ok: true, workspace: currentWorkspace, cancelled: false,
    ...(input.action === 'list-imports' ? { imports: { documents, lastBatch: null } } : {}),
    ...(input.action === 'list-routes' ? { routes: [] } : {}),
  };
} } as typeof window.caseWorkspace;
window.caseActions = { request: async (input: { requestId: string; action: string }) => {
  record('case', input); return caseFailure(input.requestId, 'INVALID_REQUEST');
} };
window.caseRelease = { request: async (input: { action: string }) => {
  record('release', input); return { ok: false };
} } as typeof window.caseRelease;
const historicalId = '00000000-0000-4000-8000-000000000002';
window.caseProjects = { request: async input => {
  record('projects', input);
  const envelope = { protocolVersion: 1 as const, requestId: input.requestId };
  if (input.action !== 'list') return { ...envelope, ok: false, error: { code: 'BUSY', message: '工作区正在处理另一项操作，请稍后重试。' } };
  const projects = currentWorkspace ? Array.from({ length: 24 }, (_, index) => ({
    workspaceId: index === 0 ? workspace.workspaceId : index.toString(16).padStart(8, '0') + '-0000-4000-8000-000000000001',
    caseLabel: index === 0 ? workspace.caseLabel : '同名项目',
    publishRootName: '2026-11-30_13-' + String(index).padStart(2, '0'),
    status: index % 2 === 0 ? 'exported' as const : 'in-progress' as const,
  })) : [];
  return { ...envelope, ok: true, result: { projects } };
} };
const restoreCases = [
  { workspaceId: workspace.workspaceId, caseLabel: workspace.caseLabel, status: 'ready' as const, tokenCount: 4 },
  { workspaceId: historicalId, caseLabel: '合成历史项目', status: 'ready' as const, tokenCount: 2 },
  { workspaceId: '00000000-0000-4000-8000-000000000003', caseLabel: '合成加密案', status: 'needs-unlock' as const, tokenCount: 0 },
  { workspaceId: '00000000-0000-4000-8000-000000000004', caseLabel: '合成旧格式案', status: 'needs-migration' as const, tokenCount: 0 },
].map(item => ({ ...item, createdAt: '2026-11-27T01:00:00.000Z', updatedAt: '2026-11-28T01:00:00.000Z' }));
window.caseRestore = { request: async input => {
  record('restore', input);
  if (input.action === 'list-cases')
    return { protocolVersion: 1, requestId: input.requestId, ok: true, result: { cases: restoreCases } };
  return { protocolVersion: 1, requestId: input.requestId, ok: false, error: { code: 'INVALID_REQUEST', message: '测试请求无效。' } };
} };
window.caseRedactor = {
  getStatus: async () => { record('runtime', { action: 'status' }); return { ok: false }; },
  cancel: async () => { record('runtime', { action: 'cancel' }); return { ok: false }; },
} as typeof window.caseRedactor;

void import('../../../desktop/renderer/src/App').then(({ App }) => {
  createRoot(document.getElementById('root')!).render(<App />);
});

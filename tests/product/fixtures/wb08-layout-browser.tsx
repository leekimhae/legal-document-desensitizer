import { createRoot } from 'react-dom/client';
import { caseFailure } from '../../../desktop/shared/case-contract.ts';
import { workspaceFailure } from '../../../desktop/shared/workspace-contract.ts';
import '../../../desktop/renderer/src/styles.css';

const workspace = { workspaceId: '00000000-0000-4000-8000-000000000001',
  caseLabel: '合成长案件名称与窗口缩放核对'.repeat(4), revision: 1,
  publication: 'unpublished', storageFormat: 'activation-v2' };
const documents = Array.from({ length: 48 }, (_, index) => ({
  materialId: `00000000-0000-4000-8000-${String(index + 2).padStart(12, '0')}`,
  name: `${'合成长材料名称'.repeat(15)}-${index}.txt`, extension: '.txt', bytes: 64,
  sha256: 'a'.repeat(64), importedAt: '2026-10-16T00:00:00.000Z',
}));
const currentWorkspace = location.search.includes('empty') ? null : workspace;
window.caseWorkspace = { request: async (input: { requestId: string; action: string }) => {
  if (input.action === 'create') {
    await new Promise(resolve => setTimeout(resolve, 150));
    return workspaceFailure(input.requestId, 'WORKSPACE_IO');
  }
  return {
  protocolVersion: 1, requestId: input.requestId, ok: true, workspace: currentWorkspace, cancelled: false,
  ...(input.action === 'list-imports' ? { imports: { documents, lastBatch: null } } : {}),
  ...(input.action === 'list-routes' ? { routes: [] } : {}),
}; } } as typeof window.caseWorkspace;
window.caseActions = { request: async (input: { requestId: string }) => caseFailure(input.requestId, 'INVALID_REQUEST') };
window.caseRelease = { request: async () => ({ ok: false }) };
window.caseRedactor = { getStatus: async () => ({ ok: false }), cancel: async () => ({ ok: false }) } as typeof window.caseRedactor;

void import('../../../desktop/renderer/src/App').then(({ App }) => {
  createRoot(document.getElementById('root')!).render(<App />);
});

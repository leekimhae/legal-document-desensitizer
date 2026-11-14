import { createRoot } from 'react-dom/client';
import { RecognitionPanel } from '../../../desktop/renderer/src/RecognitionPanel';
import '../../../desktop/renderer/src/styles.css';

const id = () => crypto.randomUUID();
const workspace = { workspaceId: id(), caseLabel: '回退提示合成案', revision: 1, publication: 'unpublished' as const };
const materialId = id();
const document = { materialId, name: '两页扫描-合成.pdf', bytes: 42675, extension: '.pdf', sha256: 'a'.repeat(64), importedAt: '2026-11-14T06:26:00.000Z' };
const rejected = {
  schemaVersion: 1, policyVersion: 'pdf-route-v1', workspaceId: workspace.workspaceId, materialId, routeJobId: id(),
  completedAt: '2026-11-14T06:39:11.088Z', durationMs: 624859, mode: 'auto', status: 'failed',
  finalEngine: null, errorCode: 'INVALID_RESPONSE', failureStage: 'engine', productionReady: false, quality: null,
  sample: { policyVersion: 'pdf-route-v1', pageCount: 2, samplePages: [1, 2], reasons: ['IMAGE_DOMINANT', 'NO_TEXT_LAYER'], preferredEngine: 'mineru' },
  attempts: [
    { engine: 'mineru', engineVersion: '3.4.5', durationMs: 571349, status: 'failed', jobId: id(), errorCode: 'TRANSPORT_ERROR' },
    { engine: 'markitdown', engineVersion: '0.1.7', durationMs: 37593, status: 'quality-rejected', jobId: id(), errorCode: 'INVALID_RESPONSE', reasons: ['IMAGE_DOMINANT', 'NO_TEXT_LAYER'] },
  ],
};
let batchCalls = 0;
let singleCalls = 0;
window.caseWorkspace = { request: async (input: any) => {
  const response = { protocolVersion: 1, requestId: input.requestId, ok: true, workspace, cancelled: false };
  if (input.action === 'list-imports') return { ...response, imports: { documents: [document], lastBatch: null } };
  if (input.action === 'list-routes') return { ...response, routes: [] };
  if (input.action === 'route-batch') {
    batchCalls += 1;
    return { ...response, parsingBatch: { batchId: input.requestId, workspaceId: workspace.workspaceId, state: 'failed',
      errorCode: 'INVALID_RESPONSE', items: [{ materialId, state: 'failed', errorCode: 'INVALID_RESPONSE', route: rejected }] } };
  }
  if (input.action === 'route-material') {
    singleCalls += 1;
    return { ...response, route: { ...rejected, routeJobId: id(), completedAt: '2026-11-14T07:00:00.000Z', sample: null,
      attempts: [{ engine: 'markitdown', engineVersion: '0.1.7', durationMs: 10, status: 'failed', jobId: id(), errorCode: 'INVALID_RESPONSE' }] } };
  }
  throw Error('Unexpected request ' + input.action);
} } as any;
const wait = async (predicate: () => unknown) => {
  for (let i = 0; i < 250; i += 1) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw Error('Fallback UI observation timeout');
};
const check = (condition: unknown, message: string) => { if (!condition) throw Error(message); };
const row = () => window.document.querySelector(`[data-material-id="${materialId}"]`)!;
async function run() {
  createRoot(window.document.getElementById('root')!).render(<RecognitionPanel workspace={workspace} disabled={false} onBusyChange={() => {}} />);
  await wait(() => window.document.querySelector('[data-action="parse-pending"]') && !(window.document.querySelector('[data-action="parse-pending"]') as HTMLButtonElement).disabled);
  (window.document.querySelector('[data-action="parse-pending"]') as HTMLButtonElement).click();
  await wait(() => row().querySelector('[data-route-status]')?.textContent?.includes('回退未取得文字，仍需 OCR'));
  const alert = window.document.querySelector('[role="alert"]')?.textContent ?? '';
  for (const text of ['回退未取得文字，仍需 OCR', 'IMAGE_DOMINANT', 'NO_TEXT_LAYER', '首次 MinerU 错误', 'TRANSPORT_ERROR']) {
    check(alert.includes(text), 'Batch alert missing ' + text);
    check(row().querySelector('[data-route-status]')?.textContent?.includes(text), 'Material status missing ' + text);
  }
  (row().querySelector('[data-latest-details] summary') as HTMLElement).click();
  const attempts = row().querySelector('[aria-label="尝试顺序"]')?.textContent ?? '';
  check(attempts.includes('TRANSPORT_ERROR') && attempts.includes('IMAGE_DOMINANT'), 'Actual attempt details missing');
  check(!window.document.body.textContent?.includes('响应校验未通过'), 'Quality refusal used malformed-response message');
  check(batchCalls === 1, 'Unexpected duplicate mock batch');
  (row().querySelector('.secondary-button') as HTMLButtonElement).click();
  await wait(() => row().querySelector('[data-route-status] > p')?.textContent?.includes('工作区响应校验未通过'));
  check(singleCalls === 1, 'Unexpected duplicate mock single');
  (window as any).batchUiResult = 'passed';
}
run().catch(error => { (window as any).batchUiResult = String(error); });

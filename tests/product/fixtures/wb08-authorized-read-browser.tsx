import { createRoot } from 'react-dom/client';
import { ReleasePanel } from '../../../desktop/renderer/src/ReleasePanel';
import '../../../desktop/renderer/src/styles.css';
const uuid = () => crypto.randomUUID();
const workspace = { workspaceId: uuid(), caseLabel: '合成授权正文复验', revision: 1, publication: 'unpublished' as const };
const releaseId = uuid(), materialId = uuid();
const checks: string[] = [];
const check = (value: unknown, name: string) => { if (!value) throw Error(name); checks.push(name); };
const wait = async (predicate: () => unknown) => {
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline) { if (predicate()) return; await new Promise(done => setTimeout(done, 15)); }
  throw Error('UI condition timeout: ' + document.body.textContent?.slice(-1600));
};
let readBody: unknown, readError = '', revokeError = '', ttlMs = 300000, materialPath = '';
let pendingRead: ((value: unknown) => void) | null = null;
let pendingFailure: ((code: string) => void) | null = null;
let deferRead = false;
const calls: any[] = [];
window.caseRelease = { request: async (input: any) => {
  calls.push(input);
  const ok = (result: unknown) => ({ protocolVersion: 1, requestId: input.requestId, ok: true, result });
  const no = (code: string) => ({ protocolVersion: 1, requestId: input.requestId, ok: false, error: { code, message: '合成拒绝' } });
  if (input.action === 'release.status') return ok({ current: { releaseId, manifestSha256: 'a'.repeat(64) },
    versions: [releaseId], unclaimed: [], issues: [] });
  if (input.action === 'access.grant') return ok({ grantId: uuid(), releaseId, ttlMs });
  if (input.action === 'access.revoke') return revokeError ? no(revokeError) : ok({ revoked: true });
  if (input.action === 'access.read') {
    check(['AGENTS.md', 'current.json', materialPath].filter(Boolean).includes(input.path), 'read uses actual authorized option path');
    if (deferRead) return new Promise(done => { pendingRead = value => done(ok(value)); pendingFailure = code => done(no(code)); });
    return readError ? no(readError) : ok(readBody);
  }
  throw Error('Unexpected write ' + input.action);
} } as any;
window.caseWorkspace = { request: async (input: any) => ({ protocolVersion: 1, requestId: input.requestId,
  ok: true, workspace, cancelled: false, imports: { documents: [{ materialId, name: '合成.txt',
    extension: '.txt', bytes: 20, sha256: 'b'.repeat(64), importedAt: '2026-10-16T00:00:00Z' }], lastBatch: null } }) } as any;
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find(item => item.textContent === label)!;
const click = async (label: string) => { await wait(() => button(label) && !button(label).disabled); button(label).click(); };
const content = () => document.querySelector('.release-read-result')?.textContent;
const select = (value: string) => { const input = document.querySelector<HTMLSelectElement>('[data-release-tab="access"] select')!;
  input.value = value; check(input.value === value && !!value, 'select matches an existing non-empty option');
  input.dispatchEvent(new Event('change', { bubbles: true })); };
const material = (heading: string | null, paragraphs: string[], headingOrigin: string) => ({
  material: { documentId: materialPath.split('/').at(-1)!.slice(0, -3), path: materialPath.split('/').slice(2).join('/'), digest: 'c'.repeat(64),
    byteSize: 120, heading, paragraphs }, headingOrigin });
const root = createRoot(document.getElementById('root')!);
const render = (value = workspace) => root.render(<ReleasePanel workspace={value} disabled={false} onBusyChange={() => {}} />);
async function run() {
  render(); await wait(() => document.querySelector('[data-release-advanced] > summary'));
  document.querySelector<HTMLElement>('[data-release-advanced] > summary')!.click();
  await click('读取发布状态'); await click('授权读取'); await click('授权读取当前版本');
  check(calls.find(item => item.action === 'access.grant').ttlMs === 300000, 'five minute grant unchanged; no sign prerequisite');
  await click('列出已导入材料'); await wait(() => document.querySelector('option[value*="/documents/"]'));
  materialPath = document.querySelector<HTMLOptionElement>('option[value*="/documents/"]')!.value;
  check(materialPath.startsWith(`versions/${releaseId}/documents/`) && !materialPath.endsWith(`/${materialId}.md`), 'publication material ID is derived from source ID');
  select(materialPath);
  for (const [heading, paragraphs, origin, expected] of [
    ['首段', ['首段'], 'first-paragraph', '首段'],
    ['首段', ['首段', '第二段', '首段'], 'first-paragraph', '首段\n\n第二段\n\n首段'],
    ['标题', ['首段', '第二段'], 'markdown', '标题\n\n首段\n\n第二段'],
    ['合法同文', ['合法同文', '合法同文'], 'markdown', '合法同文\n\n合法同文\n\n合法同文'],
    [null, [], 'none', ''],
  ] as const) {
    readBody = material(heading, [...paragraphs], origin); await click('读取授权材料');
    await wait(() => content() === expected); check(content() === expected, `source exact ${origin}: ${expected}`);
  }
  readBody = material('正文', ['正文'], 'first-paragraph'); await click('读取授权材料'); await wait(() => content() === '正文');
  select('AGENTS.md'); await wait(() => content() === undefined); check(!content(), 'selection removes prior body');
  readBody = { text: '授权说明' }; await click('读取授权材料'); await wait(() => content() === '授权说明');
  readError = 'PATH_EXPIRED'; await click('读取授权材料'); await wait(() => document.querySelector('[role="alert"]'));
  check(!content(), 'refused read clears old body'); check(!button('撤销授权'), 'expired lease controls removed');
  readError = ''; await click('授权读取当前版本'); readBody = { text: '旧正文' }; await click('读取授权材料'); await wait(() => content() === '旧正文');
  for (const code of ['PATH_CHANGED', 'PUBLICATION_CHANGED']) {
    readError = code; await click('读取授权材料'); await wait(() => !button('撤销授权'));
    check(!content(), `${code} removes old version body and lease`);
    readError = ''; await click('授权读取当前版本'); await wait(() => button('撤销授权'));
  }
  revokeError = 'PATH_REVOKED'; await click('撤销授权'); await wait(() => document.querySelector('[role="alert"]'));
  check(!content() && !button('撤销授权'), 'refused revoke invalidates stale lease view'); revokeError = '';
  await click('授权读取当前版本');
  deferRead = true; await click('读取授权材料'); await wait(() => pendingRead);
  await click('签署'); pendingRead!({ text: '迟到正文' }); deferRead = false;
  await click('授权读取'); await wait(() => button('读取授权材料') && !button('读取授权材料').disabled);
  check(!content(), 'late read after tab navigation discarded');
  pendingRead = null; pendingFailure = null; deferRead = true;
  await click('读取授权材料'); await wait(() => pendingFailure); await click('签署');
  pendingFailure!('PUBLICATION_CHANGED'); deferRead = false;
  await wait(() => button('读取当前版本') && !button('读取当前版本').disabled);
  check(!document.querySelector('[role="alert"]'), 'late refusal does not contaminate another tab');
  await click('授权读取'); await wait(() => !button('撤销授权'));
  check(!content(), 'late invalidation removes the same grant'); await click('授权读取当前版本');
  readBody = { text: '可清除正文' }; await click('读取授权材料'); await wait(() => content() === '可清除正文');
  await click('撤销授权'); await wait(() => !button('撤销授权')); check(!content(), 'successful revoke clears body and controls');
  ttlMs = 180; await click('授权读取当前版本'); await wait(() => button('撤销授权')); await wait(() => !button('撤销授权'));
  check(document.body.textContent?.includes('已到期'), 'local expiry visible without another read'); ttlMs = 300000;
  await click('授权读取当前版本'); readBody = { text: '切案前正文' }; await click('读取授权材料'); await wait(() => content() === '切案前正文');
  render({ ...workspace, workspaceId: uuid() }); await wait(() => !content()); check(!button('撤销授权'), 'case change clears access state');
  check(calls.every(item => ['release.status', 'access.grant', 'access.read', 'access.revoke'].includes(item.action)), 'navigation never signs publishes or recovers');
  (window as any).wb08ReadResult = { status: 'passed', checks };
}
run().catch(error => { (window as any).wb08ReadResult = { status: 'failed', error: String(error), checks }; });

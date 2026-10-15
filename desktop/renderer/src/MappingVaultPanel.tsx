import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { caseResponseSchema, matchesCaseResponse, type CaseRequest }
  from '../../shared/case-contract.ts';
import { sensitiveVaultReceiptSchema } from '../../shared/sensitive-contract.ts';

// Only these nonsecret facts are kept in renderer state. The full envelope and
// the passphrase stay behind Main's native collector and case boundary.
const mappingStatusView = z.strictObject({ state: z.enum(['missing', 'ready', 'invalid']),
  resolutionDigest: z.string().regex(/^[0-9a-f]{64}$/).nullable() });
type MappingStatus = z.infer<typeof mappingStatusView>;
type Scope = { workspaceId: string | undefined };
type Operation = { scope: Scope };
type View = { scope: Scope; status: MappingStatus | null; error: string; message: string };

const envelope = (workspaceId: string) => ({ protocolVersion: 1 as const,
  requestId: crypto.randomUUID(), workspaceId });

async function askMapping<T>(request: CaseRequest, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try { raw = await window.caseActions.request(request); }
  catch { throw new Error('未收到有效应答，请重新读取映射状态（TRANSPORT_ERROR）。'); }
  const parsed = caseResponseSchema.safeParse(raw);
  if (!parsed.success || !matchesCaseResponse(request, parsed.data))
    throw new Error('映射应答与请求不一致（INVALID_RESPONSE）。');
  const answer = parsed.data;
  if (!answer.ok) throw new Error(`映射操作未完成（${answer.error.code}），请重新读取映射状态。`);
  const result = schema.safeParse(answer.result);
  if (!result.success) throw new Error('映射应答内容无效（INVALID_RESPONSE）。');
  return result.data;
}

export function MappingVaultPanel({ workspaceId, disabled, onBusyChange }: {
  workspaceId: string | undefined; disabled: boolean; onBusyChange: (busy: boolean) => void;
}): React.JSX.Element {
  const current = useRef<Scope>({ workspaceId });
  if (current.current.workspaceId !== workspaceId) current.current = { workspaceId };
  const scope = current.current;
  const mounted = useRef(false);
  const running = useRef<Operation | null>(null);
  const busyChange = useRef(onBusyChange);
  busyChange.current = onBusyChange;
  const intent = useRef<{ scope: Scope; resolutionDigest: string; clientToken: string } | null>(null);
  const [busyScope, setBusyScope] = useState<Scope | null>(null);
  const [view, setView] = useState<View>({ scope, status: null, error: '', message: '' });
  const status = view.scope === scope ? view.status : null;
  const busy = busyScope === scope;
  const locked = disabled || busy || !workspaceId;

  useEffect(() => {
    mounted.current = true;
    intent.current = null;
    setBusyScope(null);
    setView({ scope, status: null, error: '', message: '' });
    return () => {
      mounted.current = false;
      // A late completion no longer owns this busy flag after unmount or a
      // workspace change, so it cannot unlock a newer operation.
      if (running.current?.scope === scope) {
        running.current = null;
        busyChange.current(false);
      }
    };
  }, [scope]);

  const isCurrent = (operation: Operation) => mounted.current &&
    current.current === operation.scope && running.current === operation;

  async function perform(kind: 'read' | 'create', work: (operation: Operation, id: string) => Promise<void>) {
    if (locked || !workspaceId || !mounted.current || running.current) return;
    const operation = { scope };
    running.current = operation;
    setBusyScope(scope); busyChange.current(true);
    setView({ scope, status: kind === 'read' ? null : status, error: '', message: '' });
    try { await work(operation, workspaceId); }
    catch (cause) {
      if (isCurrent(operation)) setView(previous => ({ ...previous,
        error: cause instanceof Error ? cause.message : '映射操作未完成，请重新读取状态。',
        message: kind === 'create' ? '未确认创建成功。请读取映射状态；若仍未创建，可重试同一次操作。' : '' }));
    } finally {
      if (isCurrent(operation)) {
        running.current = null;
        setBusyScope(null); busyChange.current(false);
      }
    }
  }

  const readStatus = () => perform('read', async (operation, id) => {
    const next = await askMapping({ ...envelope(id), action: 'vault.status' }, mappingStatusView);
    if (!isCurrent(operation)) return;
    if (intent.current?.resolutionDigest !== next.resolutionDigest || next.state !== 'missing')
      intent.current = null;
    setView({ scope, status: next, error: '', message: '已读取映射状态。' });
  });
  const create = () => {
    if (status?.state !== 'missing' || !status.resolutionDigest) return;
    const resolutionDigest = status.resolutionDigest;
    return perform('create', async (operation, id) => {
      if (intent.current?.scope !== scope || intent.current.resolutionDigest !== resolutionDigest)
        intent.current = { scope, resolutionDigest, clientToken: crypto.randomUUID() };
      const receipt = await askMapping({ ...envelope(id), action: 'vault.seal', createOnly: true,
        resolutionDigest, clientToken: intent.current.clientToken }, sensitiveVaultReceiptSchema);
      if (!isCurrent(operation)) return;
      if (receipt.caseId !== id) throw new Error('映射应答与当前案件不一致（INVALID_RESPONSE）。');
      intent.current = null;
      setView({ scope, status: { state: 'ready', resolutionDigest }, error: '',
        message: '加密映射已创建。可继续主动校验映射完整性。' });
    });
  };

  return <section data-mapping-vault-panel aria-label="加密映射首次创建">
    <h3>创建加密映射</h3>
    <p>映射状态：{status?.state === 'missing' ? '尚未创建' : status?.state === 'ready' ? '已创建' :
      status?.state === 'invalid' ? '异常，请检查案件与恢复流程后再处理' : '尚未读取'}</p>
    <p>首次创建会打开两次本机口令窗口，用于设置口令和再次确认。请自行设置并记住口令，应用不提供默认口令。</p>
    <div className="release-actions">
      <button type="button" disabled={locked} onClick={readStatus}>读取映射状态</button>
      <button type="button" disabled={locked || status?.state !== 'missing' || !status.resolutionDigest}
        onClick={create}>创建加密映射</button>
    </div>
    {status?.state === 'missing' && !status.resolutionDigest
      ? <p>请先在律师复核步骤读取并完成全案分组，再读取映射状态。</p> : null}
    {status?.state === 'ready' ? <p>已有加密映射，可继续校验或按恢复警示操作。</p> : null}
    {status?.state === 'invalid' ? <p>请检查现有映射与案件恢复记录，确认异常原因后再处理。</p> : null}
    {view.scope === scope && view.error ? <p className="release-error" role="alert">{view.error}</p> : null}
    {view.scope === scope && view.message ? <p role="status">{view.message}</p> : null}
  </section>;
}

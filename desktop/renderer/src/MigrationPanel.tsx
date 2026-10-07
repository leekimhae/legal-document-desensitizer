import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { workspaceResponseSchema, matchesWorkspaceResponse, type WorkspaceRequest, type WorkspaceSummary } from '../../shared/workspace-contract.ts';
import { type MigrationView, type migrationReceiptSchema } from '../../shared/migration-contract.ts';
import { sensitiveCategoryCatalog } from '../../shared/sensitive-contract.ts';
import { noteWorkspaceRequestStarted, noteWorkspaceRequestFinished } from './workspace-inflight.ts';

const savedIntentSchema=z.strictObject({workspaceId:z.uuid(),sourceDigest:z.string().regex(/^[a-f0-9]{64}$/u),clientToken:z.uuid()});
const intentKey='case-redactor:migration-intent:v1';
type Receipt=z.infer<typeof migrationReceiptSchema>;
export function MigrationPanel({workspace,onWorkspaceChange,onBusyChange,disabled}:{workspace:WorkspaceSummary|null;
  onWorkspaceChange:(value:WorkspaceSummary|null)=>void;onBusyChange:(value:boolean)=>void;disabled:boolean}):React.JSX.Element|null{
  const [view,setView]=useState<MigrationView|null>(null),[receipt,setReceipt]=useState<Receipt|null>(null);
  const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  const [selectedRelease,setSelectedRelease]=useState('');
  const pending=useRef(false),active=useRef(workspace?.workspaceId);active.current=workspace?.workspaceId;
  const intent=useRef<z.infer<typeof savedIntentSchema>|null>(null);
  useEffect(()=>{setView(null);setSelectedRelease('');setConfirmed(false);setError('');setMessage('');
    setReceipt(previous=>previous?.targetWorkspaceId===workspace?.workspaceId?previous:null);
    try{const parsed=savedIntentSchema.safeParse(JSON.parse(localStorage.getItem(intentKey)??'null'));
      intent.current=parsed.success&&parsed.data.workspaceId===workspace?.workspaceId?parsed.data:null;
    }catch{intent.current=null;}
  },[workspace?.workspaceId]);
  async function request(input:WorkspaceRequest){
    noteWorkspaceRequestStarted(input.requestId);
    try{const result=workspaceResponseSchema.parse(await window.caseWorkspace.request(input));
      if(!matchesWorkspaceResponse(input,result))throw Error('响应与迁移请求不一致（INVALID_RESPONSE）');
      if(!result.ok)throw Error(`${result.error.message}（${result.error.code}）${result.operationId?` 操作编号：${result.operationId}`:''}`);
      return result;
    }finally{noteWorkspaceRequestFinished(input.requestId);}
  }
  async function run(migrate:boolean){
    const id=workspace?.workspaceId;if(!id||pending.current||disabled)return;
    if(migrate&&(!confirmed||!view))return;
    pending.current=true;setBusy(true);onBusyChange(true);setError('');setMessage('');
    try{
      let input:WorkspaceRequest={protocolVersion:1,requestId:crypto.randomUUID(),action:'migration.inspect'};
      if(migrate&&view){
        if(!intent.current||intent.current.sourceDigest!==view.sourceDigest){intent.current={workspaceId:id,sourceDigest:view.sourceDigest,clientToken:crypto.randomUUID()};
          localStorage.setItem(intentKey,JSON.stringify(intent.current));}
        input={protocolVersion:1,requestId:crypto.randomUUID(),action:'migration.run',...intent.current,confirmed:true};
      }
      const response=await request(input);if(active.current!==id)return;
      if(response.cancelled){setMessage('已取消选择或口令输入；原工作区保留。');return;}
      if(migrate&&response.migrationReceipt){
        setReceipt(response.migrationReceipt);onWorkspaceChange(response.workspace);intent.current=null;localStorage.removeItem(intentKey);
      }else{setView(response.migrationView??null);setSelectedRelease(response.migrationView?.legacyPublications?.[0]?.releaseId??'');
        setMessage(response.migrationView?'已校验来源及历史摘要。':'此工作区没有迁移历史。');}
    }catch(cause){if(active.current===id)setError(cause instanceof Error?cause.message:'迁移操作未完成。');}
    finally{pending.current=false;setBusy(false);onBusyChange(false);}
  }
  async function exportHistory(){
    const id=workspace?.workspaceId;if(!id||!view||!selectedRelease||pending.current||disabled)return;
    pending.current=true;setBusy(true);onBusyChange(true);setError('');setMessage('');
    try{const response=await request({protocolVersion:1,requestId:crypto.randomUUID(),action:'history.export',
      workspaceId:id,sourceDigest:view.sourceDigest,releaseId:selectedRelease});if(active.current!==id)return;
      setMessage(response.cancelled?'已取消历史发布导出。':`已校验并导出原身份历史发布 ${response.historyExport!.releaseId}，共 ${response.historyExport!.files} 个文件。`);
    }catch(cause){if(active.current===id)setError(cause instanceof Error?cause.message:'历史发布导出未完成。');}
    finally{pending.current=false;setBusy(false);onBusyChange(false);}
  }
  async function cancel(){if(!workspace)return;
    try{await request({protocolVersion:1,requestId:crypto.randomUUID(),action:'migration.cancel',workspaceId:workspace.workspaceId});
      setMessage('已请求停止，正在确认已完成的阶段。');}catch(cause){setError(cause instanceof Error?cause.message:'停止请求未完成。');}}
  if(!workspace)return null;
  const legacy=workspace.storageFormat==='legacy-v1';
  return <section className="workspace-panel migration-panel" aria-label="格式与迁移历史" data-storage-format={workspace.storageFormat??'unknown'}>
    <h2>{legacy?'旧格式工作区 · 只读':'新版工作区 · 迁移历史'}</h2>
    {legacy?<p>旧格式原件保留。校验后可明确创建新副本，再继续处理案件。</p>:<p>业务使用新版存储。迁移历史保留原工作区身份，供单独核对。</p>}
    <button type="button" disabled={disabled||busy} onClick={()=>void run(false)}>{legacy?'校验旧工作区与历史':'查看已验证迁移历史'}</button>
    {view?<dl>
      <dt>原工作区编号</dt><dd>{view.sourceWorkspaceId}</dd><dt>来源摘要</dt><dd>{view.sourceDigest}</dd>
      <dt>原材料 / 历史文件</dt><dd>{view.originals} / {view.historyFiles}</dd>
      <dt>决定 / 批量 / 人工留痕</dt><dd>{view.decisions} / {view.batches} / {view.manualActs}</dd>
      <dt>历史发布 / 签署</dt><dd>{view.publications} / {view.signatures}（原身份、旧格式）</dd>
    </dl>:null}
    {view?.legacyState?<dl aria-label="旧格式已验证状态">
      <dt>扫描 / 实体整理 / 区域渲染 / 预览确认</dt><dd>{[view.legacyState.hasScan,view.legacyState.hasResolution,
        view.legacyState.hasRegion,view.legacyState.hasPreviewConfirmation].map(value=>value?'有记录':'无记录').join(' / ')}</dd>
      <dt>原策略</dt><dd>{view.legacyState.policy?view.legacyState.policy.enabled.map(id=>
        sensitiveCategoryCatalog.categories.find(row=>row.id===id)!.label).join('、'):'未设置'}</dd>
    </dl>:null}
    {legacy&&view?.legacyPublications?.length?<div>
      <label>原身份历史发布<select aria-label="原身份历史发布" value={selectedRelease} disabled={busy}
        onChange={event=>setSelectedRelease(event.target.value)}>{view.legacyPublications.map(row=><option key={row.releaseId} value={row.releaseId}>
          {row.releaseId} · {row.entryCount} 个清单文件</option>)}</select></label>
      <button type="button" disabled={busy||disabled||!selectedRelease} onClick={()=>void exportHistory()}>导出已验证历史发布</button>
      <p>导出保留原身份和旧格式。新副本仍需重新复核和签署。</p>
    </div>:null}
    {view?.signatureHistory.length?<details><summary>查看原身份签署记录</summary>
      <p>格式 release-signature-v1；来源工作区 {view.sourceWorkspaceId}。这些记录不会确认新副本。</p>
      <table><thead><tr><th>历史发布</th><th>复核人标识</th><th>签署时间</th><th>记录摘要</th></tr></thead>
        <tbody>{view.signatureHistory.map(row=><tr key={row.releaseId}><td>{row.releaseId}</td><td>{row.reviewer}</td><td>{row.signedAt}</td><td>{row.recordDigest}</td></tr>)}</tbody></table>
      {view.signatureHistoryTruncated?<p>此处显示最近 50 条，完整历史按原字节保留。</p>:null}
    </details>:null}
    {view?.pendingOperations?.length?<details open><summary>已保留的迁移操作</summary>
      <ul>{view.pendingOperations.map(item=><li key={item.operationId}>操作编号 {item.operationId}；副本 {item.targetWorkspaceId}；
        {item.state==='registered'?'已验证登记':'待确认，不能继续处理'}</li>)}</ul>
    </details>:null}
    {legacy?<>
      <p>迁移将选择新的发布位置。已有加密映射时，需要原口令，并设置、再次确认新副本口令；口令只在本机密码窗口输入。</p>
      <label><input type="checkbox" checked={confirmed} disabled={busy} onChange={event=>setConfirmed(event.target.checked)} />
        我确认创建新身份副本，并在副本中重新扫描、复核、确认预览、发布和签署。</label>
      <button type="button" disabled={disabled||busy||!view||!confirmed} onClick={()=>void run(true)}>选择目标并创建迁移副本</button>
      {error?<button type="button" disabled={busy||disabled||!confirmed} onClick={()=>{
        intent.current=null;localStorage.removeItem(intentKey);setView(null);
        setMessage('原迁移操作与副本保留。请重新校验来源，并为新的迁移选择另一个空发布位置。');
      }}>保留原操作，另起迁移</button>:null}
      {busy?<button type="button" onClick={()=>void cancel()}>停止迁移</button>:null}
    </>:null}
    {receipt?<p role="status">迁移副本已登记。操作编号 {receipt.operationId}；请重新扫描和复核，历史签署仅供查阅。</p>:null}
    {message?<p role="status">{message}</p>:null}{error?<p role="alert">{error}</p>:null}
  </section>;
}

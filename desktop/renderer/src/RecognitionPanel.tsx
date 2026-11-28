import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { matchesWorkspaceResponse, workspaceFailure, workspaceMessages, workspaceResponseSchema, type WorkspaceRequest, type WorkspaceSummary } from '../../shared/workspace-contract.ts';
import { parsingMonitor, type ParsingMonitorState } from './parsing-batch-monitor.ts';
import { noteWorkspaceRequestStarted, noteWorkspaceRequestFinished } from './workspace-inflight.ts';
import type { ImportedDocument } from '../../shared/import-contract.ts';
import { compareRouteSummaries, type RouteSummary } from '../../shared/routing-contract.ts';
import { routeEngineLabel } from '../../shared/route-engine-label.ts';
import { attemptErrorMessage, batchErrorMessage, routeErrorMessage } from './route-failure-message.ts';
import { loadDismissedParsingMaterials, saveDismissedParsingMaterials } from './parsing-dismissed.ts';

const modeLabels = { auto: '默认解析（PDF 用 PaddleOCR）', 'force-markitdown': '强制 MarkItDown', 'force-mineru': '强制 PaddleOCR' } as const;
const statusLabels = { succeeded: '解析完成', failed: '解析失败', cancelled: '已取消' };
const verdictLabels = { recovered: 'OCR 取回文本层缺失的正文', 'ocr-thin': 'OCR 文本量明显少于文本层，需核对是否漏字',
 'ocr-empty': 'OCR 未取回文字而文本层有文字，必须复核', 'both-empty': '两侧都没有文字', consistent: '两侧文本量一致' } as const;
const confidenceReasonLabels = { LOGPROBS_UNAVAILABLE: '模型未返回对数概率', MODEL_GENERATE_UNAVAILABLE: '固定模型没有可用的生成接口',
 SCORED_OUTPUT_UNAVAILABLE: '固定运行时缺少置信度结构', SCORED_PATCH_FAILED: '置信度接口未能启用' } as const;
const percent = (permille: number) => `${(permille / 10).toFixed(1)}%`;
const probability = (milli: number | null) => milli === null ? '不可用' : `${(Math.exp(milli / 1000) * 100).toFixed(1)}%`;
function QualityDetails({ route }: { route: RouteSummary }): React.JSX.Element | null {
  const quality = route.quality;
  if (!quality) return null;
  const { confidence } = quality;
  return <section className="route-quality" aria-label="OCR 质量报告">
    <p>空白率：{percent(quality.blankRatePermille)}（{quality.blankPages.length ? `第 ${quality.blankPages.join('、')} 页` : '无空白页'}） · 乱码率：{percent(quality.garbledRatePermille)} · 总字数：{quality.totalChars}（异常字符 {quality.totalBadChars}）</p>
    <p>{confidence.available
      ? `识别置信度：平均 token 概率 ${probability(confidence.meanLogprobMilli)} · 最不确定 token 概率 ${probability(confidence.minLogprobMilli)} · 困惑度 ${((confidence.perplexityMilli ?? 0) / 1000).toFixed(2)} · 已评分块 ${confidence.scoredBlocks}/${confidence.totalBlocks}`
      : `识别置信度不可用：${confidenceReasonLabels[confidence.reason as keyof typeof confidenceReasonLabels] ?? confidence.reason}`}</p>
    <p>{quality.lowConfidencePages.length ? `低置信度页（需要重点复核）：第 ${quality.lowConfidencePages.join('、')} 页` : '低置信度页：无'}</p>
    {quality.sampleComparison ? <ul aria-label="抽样对照">{quality.sampleComparison.map(item => <li key={item.page}>
      第 {item.page} 页 · 文本层 {item.sample.chars} 字（异常 {item.sample.badChars}、图像占比 {percent(item.sample.imageCoveragePermille)}） · OCR {item.ocr.chars} 字（异常 {item.ocr.badChars}） · {verdictLabels[item.verdict]}</li>)}</ul>
      : <p>抽样对照：强制模式没有抽样基线</p>}
    <p>质量指标只描述识别结果，不能替代律师复核；置信度受限时不会给出替代分数。</p>
  </section>;
}
function RouteDetails({ route }: { route: RouteSummary }): React.JSX.Element {
  return <div className="route-details">
    <p>{statusLabels[route.status]} · {modeLabels[route.mode]} · 最终引擎：{route.finalEngine ? routeEngineLabel(route.finalEngine,route.attempts.at(-1)?.engineVersion) : '未完成'}</p>
    <p>完成时间：{route.completedAt} · 总耗时：{route.durationMs} 毫秒</p>
    <p>抽样页：{route.sample ? route.sample.samplePages.join('、') : '未抽样'}；原因：{route.sample ? route.sample.reasons.join('、') || '抽样文字质量通过' : '指定引擎或尚未完成抽样'}</p>
    <ol aria-label="尝试顺序">{route.attempts.map((attempt, index) => <li key={attempt.engine}>{routeEngineLabel(attempt.engine,attempt.engineVersion)} {attempt.engineVersion} · {attempt.durationMs} 毫秒 · {attempt.status === 'succeeded' ? '完成' : attempt.status === 'quality-rejected' ? '文字质量未通过' : '失败'}{attempt.errorCode ? ` · ${attemptErrorMessage(attempt, index > 0)}` : ''}</li>)}</ol>
    <QualityDetails route={route} />
    {route.errorCode ? <p className="workspace-error">{routeErrorMessage(route)}</p> : null}
  </div>;
}


const recognitionCache=new Map<string,{documents:ImportedDocument[];routes:RouteSummary[]}>();
// A later single-file retry supersedes the retained batch's terminal row status.
const singleRetryBatchOverrides=new Map<string,string>();
const idleBatch:ParsingMonitorState={batch:null,busy:false,error:''};
const noSubscribe=()=>()=>{};
const idleSnapshot=()=>idleBatch;
const batchItemLabels={queued:'排队中',running:'正在解析',succeeded:'解析完成',failed:'解析失败',cancelled:'已取消'};
function mergeRoutes(existing:RouteSummary[],incoming:RouteSummary[]):RouteSummary[]{
 return [...new Map([...existing,...incoming].map(route=>[route.routeJobId,route])).values()].sort(compareRouteSummaries);
}
export function RecognitionPanel({workspace,disabled,onBusyChange}:{
 workspace:WorkspaceSummary|null;disabled:boolean;onBusyChange:(busy:boolean)=>void;
}):React.JSX.Element {
 const [documents,setDocuments]=useState<ImportedDocument[]>([]);
 const [routes,setRoutes]=useState<RouteSummary[]>([]);
 const [dismissedIds,setDismissedIds]=useState<Set<string>>(()=>new Set());
 const [busy,setBusy]=useState(false);
 const [ready,setReady]=useState(false);
 const [error,setError]=useState('');
 const [materialError,setMaterialError]=useState<{id:string;message:string}|null>(null);
 const [focus,setFocus]=useState<{id:string}|null>(null);
 const lifecycle=useRef({live:false});
 const pending=useRef(false);
 const statusElements=useRef(new Map<string,HTMLDivElement>());
 const monitor=useMemo(()=>workspace?parsingMonitor(workspace.workspaceId):null,[workspace?.workspaceId]);
 const batchState=useSyncExternalStore(monitor?.subscribe??noSubscribe,monitor?.getSnapshot??idleSnapshot,idleSnapshot);
 const batch=batchState.batch;
 const working=busy||batchState.busy;
 useEffect(()=>{onBusyChange(working);},[working,onBusyChange]);
 useEffect(()=>()=>onBusyChange(false),[onBusyChange]);
 useEffect(()=>{if(focus)statusElements.current.get(focus.id)?.focus();},[focus]);
 useEffect(()=>{
  if(!batch||batch.workspaceId!==workspace?.workspaceId)return;
  const completed=batch.items.flatMap(item=>item.route?[item.route]:[]);
  setRoutes(previous=>mergeRoutes(previous,completed));
 },[batch,workspace?.workspaceId]);
 useEffect(()=>{if(workspace&&ready)recognitionCache.set(workspace.workspaceId,{documents,routes});},[workspace?.workspaceId,ready,documents,routes]);
 async function request(input:WorkspaceRequest){
  try{const parsed=workspaceResponseSchema.safeParse(await window.caseWorkspace.request(input));
   if(!parsed.success||!matchesWorkspaceResponse(input,parsed.data)||parsed.data.ok&&parsed.data.workspace?.workspaceId!==workspace?.workspaceId)
    return workspaceFailure(input.requestId,'INVALID_RESPONSE');
   return parsed.data;
  }catch{return workspaceFailure(input.requestId,'TRANSPORT_ERROR');}
 }
 useEffect(()=>{
  const token={live:true};lifecycle.current=token;pending.current=false;
  setDocuments([]);setRoutes([]);setDismissedIds(workspace?loadDismissedParsingMaterials(workspace.workspaceId):new Set());setReady(false);setError('');setMaterialError(null);setBusy(false);
  if(workspace){
   const cached=recognitionCache.get(workspace.workspaceId);
   if(monitor?.getSnapshot().busy&&cached){setDocuments(cached.documents);
    setRoutes(mergeRoutes(cached.routes,monitor.getSnapshot().batch?.items.flatMap(item=>item.route?[item.route]:[])??[]));setReady(true);
   }else{
    pending.current=true;setBusy(true);
    void(async()=>{
     const imports=await request({protocolVersion:1,requestId:crypto.randomUUID(),action:'list-imports'});
     if(!token.live)return;
     if(!imports.ok||!imports.imports){setError(!imports.ok?`${imports.error.message}（${imports.error.code}）`:workspaceMessages.INVALID_RESPONSE);return;}
     const listed=await request({protocolVersion:1,requestId:crypto.randomUUID(),action:'list-routes'});
     if(!token.live)return;
     if(!listed.ok||!listed.routes){setError(!listed.ok?`${listed.error.message}（${listed.error.code}）`:workspaceMessages.INVALID_RESPONSE);return;}
     setDocuments(imports.imports.documents);setRoutes(listed.routes);setReady(true);
    })().finally(()=>{if(token.live){pending.current=false;setBusy(false);}});
   }
  }
  return()=>{token.live=false;};
 },[workspace?.workspaceId]);
 async function run(material:ImportedDocument,mode:keyof typeof modeLabels):Promise<void>{
  if(!workspace||disabled||pending.current||batchState.busy||!ready||mode==='force-mineru'&&material.extension!=='.pdf')return;
  const token=lifecycle.current,id=crypto.randomUUID();pending.current=true;setBusy(true);setMaterialError(null);
  noteWorkspaceRequestStarted(id);
  try{
   const response=await request({protocolVersion:1,requestId:id,action:'route-material',materialId:material.materialId,mode,timeoutMs:840000});
   if(!token.live)return;
   if(response.ok&&response.route){
    const completedBatch=monitor?.getSnapshot().batch;
    if(completedBatch)singleRetryBatchOverrides.set(`${workspace.workspaceId}/${material.materialId}`,completedBatch.batchId);
    setRoutes(previous=>mergeRoutes(previous,[response.route!]));
   }
   else setMaterialError({id:material.materialId,message:!response.ok?`${response.error.message}（${response.error.code}）`:workspaceMessages.INVALID_RESPONSE});
   setFocus({id:material.materialId});
  }finally{noteWorkspaceRequestFinished(id);if(token.live){pending.current=false;setBusy(false);}}
 }
 const latest=(id:string)=>routes.find(route=>route.materialId===id);
 const currentBatchItem=(id:string)=>singleRetryBatchOverrides.get(`${workspace?.workspaceId}/${id}`)===batch?.batchId?undefined:batch?.items.find(entry=>entry.materialId===id);
 const visibleDocuments=documents.filter(material=>!dismissedIds.has(material.materialId));
 const dismissedCount=documents.length-visibleDocuments.length;
 const pendingDocuments=visibleDocuments.filter(material=>latest(material.materialId)?.status!=='succeeded');
 const failedDocuments=visibleDocuments.filter(material=>['failed','cancelled'].includes(currentBatchItem(material.materialId)?.state??latest(material.materialId)?.status??''));
 const dismissMaterials=(ids:string[])=>{
  if(!workspace||!ids.length)return;
  setDismissedIds(prev=>{
   const next=new Set(prev);
   for(const id of ids)next.add(id);
   saveDismissedParsingMaterials(workspace.workspaceId,next);
   return next;
  });
 };
 const restoreDismissed=()=>{
  if(!workspace)return;
  const empty=new Set<string>();
  saveDismissedParsingMaterials(workspace.workspaceId,empty);
  setDismissedIds(empty);
 };
 const startBatch=(selected:ImportedDocument[])=>{
  if(disabled||working||!ready||!selected.length)return;
  setMaterialError(null);void monitor?.start(selected.map(item=>item.materialId),'auto');
 };
 const completedCount=batch?.items.filter(item=>!['queued','running'].includes(item.state)).length??0;
 return <section className="import-card recognition-panel" data-stage="recognize" aria-labelledby="recognition-title" aria-busy={working}>
  <div className="import-card-copy"><p className="card-kicker">步骤 02</p><h2 id="recognition-title">批量解析案件材料</h2>
   <p>点击一次处理全部待解析材料。PDF 默认直接使用本地离线 PaddleOCR 解析，DOCX/TXT/HTML 使用内置本地解析器；已完成的材料与既有版本会保留。</p>
   <p className="workspace-help">解析失败的材料可直接点击“移出解析列表”，不影响其他已解析材料与既有版本。解析完成后，再选择下方的敏感信息类别。</p>
  </div>
  <div className="material-actions">
   <button type="button" className="primary-button" data-action="parse-pending" disabled={disabled||working||!ready||!pendingDocuments.length} onClick={()=>startBatch(pendingDocuments)}>解析全部待处理（{pendingDocuments.length}）</button>
   {failedDocuments.length?<button type="button" data-action="retry-failed" disabled={disabled||working||!ready} onClick={()=>startBatch(failedDocuments)}>仅重试失败或取消（{failedDocuments.length}）</button>:null}
   {failedDocuments.length?<button type="button" className="secondary-button" data-action="remove-all-failed" disabled={disabled||working||!ready} onClick={()=>dismissMaterials(failedDocuments.map(item=>item.materialId))}>移除全部失败项（{failedDocuments.length}）</button>:null}
   {batchState.busy?<button type="button" data-action="cancel-batch" disabled={batch?.state==='cancelling'&&!batchState.error} onClick={()=>void monitor?.cancel()}>停止本批解析</button>:null}
   {batchState.error&&batchState.busy?<button type="button" data-action="refresh-batch" onClick={()=>void monitor?.refresh()}>重新核对进度</button>:null}
  </div>
  {dismissedCount>0?<p role="status" className="workspace-help" data-dismissed-summary>已从解析列表移出 {dismissedCount} 份失败材料（其余材料与既有版本均保留）。 <button type="button" className="secondary-button" data-action="restore-dismissed" disabled={disabled||working} onClick={restoreDismissed}>恢复显示</button></p>:null}
  {batch?<p role="status" data-batch-status>{batch.state==='cancelling'?'正在停止并回收运行中的任务，请稍候。':batchState.busy?'正在批量解析；切换页面后任务仍会继续。':batch.state==='failed'?'本批异常停止，请查看下方提示。':batch.state==='cancelled'?'本批已停止，已完成结果保留。':'本批解析已结束，请查看每份结果。'} 已处理 {completedCount}/{batch.items.length} 份</p>:null}
  {batch?.errorCode?<p role="alert" className="workspace-error">{batchErrorMessage(batch)}</p>:null}
  {batchState.error?<p role="alert" className="workspace-error">{batchState.error}{batchState.busy?' 当前状态待核对，其他案件操作暂时锁定。':''}</p>:null}
  {busy?<p role="status">正在本机读取或处理，请稍候。</p>:null}
  {error?<p role="alert" className="workspace-error">{error}</p>:null}
  {!workspace?<p>请先创建或打开工作区。</p>:ready&&!documents.length?<p>请先导入材料。</p>:null}
  <ul className="recognition-list" aria-label="待解析材料">{visibleDocuments.map(material=>{
   const history=routes.filter(route=>route.materialId===material.materialId);
   const current=history[0],item=currentBatchItem(material.materialId);
   const effectiveState=item?.state??current?.status??'';
   const canRemoveFailed=effectiveState==='failed'||effectiveState==='cancelled';
   return <li key={material.materialId} data-material-id={material.materialId}>
    <h3>{material.name}</h3><p>{material.extension.slice(1).toUpperCase()} · {item?batchItemLabels[item.state]:current?statusLabels[current.status]:'等待解析'}{item?.state==='running'&&item.percent!==undefined?` · ${item.percent}%`:''}</p>
    <div className="material-actions">
     <button type="button" className="secondary-button" disabled={disabled||working||!ready} onClick={()=>void run(material,'auto')}>{current?.status==='succeeded'?'重新解析':current?'重试这份材料':'解析这份材料'}</button>
     {canRemoveFailed?<button type="button" className="secondary-button" data-action="remove-failed-material" disabled={disabled||working||!ready} onClick={()=>dismissMaterials([material.materialId])}>移出解析列表</button>:null}
     <details data-advanced-parser><summary>高级解析选项</summary><div className="material-actions">
      {(Object.keys(modeLabels) as (keyof typeof modeLabels)[]).filter(mode=>mode!=='auto'&&(mode!=='force-mineru'||material.extension==='.pdf')).map(mode=>
       <button key={mode} type="button" disabled={disabled||working||!ready} onClick={()=>void run(material,mode)}>{modeLabels[mode]}</button>)}
     </div></details>
    </div>
    <div data-route-status role="status" tabIndex={-1} ref={element=>{if(element)statusElements.current.set(material.materialId,element);else statusElements.current.delete(material.materialId);}}>
     {materialError?.id===material.materialId?<p className="workspace-error">{materialError.message}</p>:null}
     {item?.errorCode&&!item.route?<p className="workspace-error">{workspaceMessages[item.errorCode]}（{item.errorCode}）</p>:null}
     {current?<><p>{statusLabels[current.status]}{current.errorCode?`：${routeErrorMessage(current)}`:''}</p>
      {current.quality?.lowConfidencePages.length?<p>需要重点核对：第 {current.quality.lowConfidencePages.join('、')} 页。</p>:null}
      <details data-latest-details><summary>查看解析详情与质量报告</summary><RouteDetails route={current}/></details></>:<p>尚未执行解析</p>}
    </div>
    {history.length?<details data-route-history><summary>解析历史（{history.length} 次）</summary><p>按完成时间从新到旧</p>{history.map(route=><div key={route.routeJobId}><RouteDetails route={route}/></div>)}</details>:null}
   </li>;
  })}</ul>
  <div className="principle-grid">
   <div><span>01</span><h3>离线 PaddleOCR 优先</h3><p>PDF 默认直接调用本地离线 PaddleOCR，跳过低准确率的文本层回退。</p></div>
   <div><span>02</span><h3>律师保留决定权</h3><p>解析与识别结果不等于最终脱敏结论，仍需律师逐项确认替换或保留。</p></div>
   <div><span>03</span><h3>失败项一键移出</h3><p>个别损坏或失败文件可直接移出解析列表，不影响其余材料与既有版本。</p></div>
  </div>
 </section>;
}

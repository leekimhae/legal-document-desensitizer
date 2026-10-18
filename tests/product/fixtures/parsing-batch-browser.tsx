import {createRoot} from 'react-dom/client';
import {parsingMonitor} from '../../../desktop/renderer/src/parsing-batch-monitor';
import {RecognitionPanel} from '../../../desktop/renderer/src/RecognitionPanel';
import {workspaceRequestsInFlight} from '../../../desktop/renderer/src/workspace-inflight';
import '../../../desktop/renderer/src/styles.css';
const id=()=>crypto.randomUUID(),workspace={workspaceId:id(),caseLabel:'批量界面合成案',revision:1,publication:'unpublished' as const};
const ids=[id(),id(),id()],calls:any[]=[];let phase='running',batchId='',selected:string[]=[];
const docs=ids.map((materialId,n)=>({materialId,name:`材料${n+1}.txt`,bytes:100,extension:'.txt',sha256:'a'.repeat(64),importedAt:'2026-10-18T00:00:00.000Z'}));
const makeRoute=(materialId:string,failed=false)=>({schemaVersion:1,policyVersion:'pdf-route-v1',workspaceId:workspace.workspaceId,materialId,routeJobId:id(),mode:'auto',
 completedAt:'2026-10-18T01:00:00.000Z',durationMs:10,status:failed?'failed':'succeeded',finalEngine:failed?null:'markitdown',productionReady:false,sample:null,quality:null,
 attempts:[{engine:'markitdown',engineVersion:'0.1.7',durationMs:10,status:failed?'failed':'succeeded',jobId:id(),...(failed?{errorCode:'INVALID_PDF'}:{})}],
 ...(failed?{errorCode:'INVALID_PDF',failureStage:'engine'}:{})});
const routes=ids.map((materialId,n)=>makeRoute(materialId,n===2));
const persisted=new Map([[ids[0],routes[0]]]);
const snapshot=()=>({workspaceId:workspace.workspaceId,batchId,...(phase==='fatal'?{errorCode:'ISOLATION_REQUIRED'}:{}),state:phase==='fatal'?'failed':phase==='complete'?'completed':phase==='cancelled'?'cancelled':phase==='cancelling'?'cancelling':'running',
 items:selected.map(materialId=>phase==='complete'?{materialId,state:materialId===ids[2]?'failed':'succeeded',...(materialId===ids[2]?{errorCode:'INVALID_PDF'}:{route:routes[ids.indexOf(materialId)]})}:
 {materialId,state:phase==='cancelled'||phase==='fatal'?'cancelled':'running',...(phase==='cancelled'||phase==='fatal'?{}:{stage:'converting',percent:20})})});
window.caseWorkspace={request:async(input:any)=>{
 calls.push(input);const base={protocolVersion:1,requestId:input.requestId,ok:true,workspace,cancelled:false};
 if(input.action==='list-imports')return {...base,imports:{documents:docs,lastBatch:null}};
 if(input.action==='list-routes')return {...base,routes:[...persisted.values()]};
 if(input.action==='route-batch'){batchId=input.requestId;selected=input.materialIds;phase='running';return {...base,parsingBatch:snapshot()};}
 if(input.action==='route-material'){const route=makeRoute(input.materialId);route.completedAt='2026-10-18T02:00:00.000Z';persisted.set(input.materialId,route);return {...base,route};}
 if(input.action==='route-batch-cancel')phase='cancelling';
 if(input.action==='route-batch-status'||input.action==='route-batch-cancel'){if(phase==='complete')for(const materialId of selected)if(materialId!==ids[2])persisted.set(materialId,routes[ids.indexOf(materialId)]);return {...base,parsingBatch:snapshot()};}
 throw Error('unexpected '+input.action);
}} as any;
let root=createRoot(document.getElementById('root')!);
const render=()=>root.render(<RecognitionPanel workspace={workspace} disabled={false} onBusyChange={()=>{}}/>);
const check=(value:unknown,message:string)=>{if(!value)throw Error(message);};
const wait=async(predicate:()=>unknown)=>{for(let i=0;i<250;i++){if(predicate())return;await new Promise(r=>setTimeout(r,20));}throw Error('batch UI timeout');};
const button=(action:string)=>document.querySelector(`[data-action="${action}"]`) as HTMLButtonElement;
async function run(){
 render();await wait(()=>document.querySelectorAll('[data-material-id]').length===3);
 check(calls.every(c=>c.action!=='route-batch'),'mount must not start work');
 check([...document.querySelectorAll('[data-advanced-parser]')].every(d=>!(d as HTMLDetailsElement).open),'advanced parsers collapsed');
 button('parse-pending').click();button('parse-pending').click();
 await wait(()=>calls.some(c=>c.action==='route-batch'));
 check(calls.filter(c=>c.action==='route-batch').length===1,'duplicate click starts one batch');
 check(JSON.stringify(selected)===JSON.stringify(ids.slice(1)),'already succeeded excluded');
 check(workspaceRequestsInFlight()===1,'batch owns global busy');
 const beforeImports=calls.filter(c=>c.action==='list-imports').length;root.unmount();
 check(workspaceRequestsInFlight()===1,'unmount must not drop background busy');
 root=createRoot(document.getElementById('root')!);render();await wait(()=>document.querySelectorAll('[data-material-id]').length===3);
 check(calls.filter(c=>c.action==='list-imports').length===beforeImports,'remount uses validated material cache during active batch');
 check(button('parse-pending').disabled,'new work disabled during batch');
 phase='complete';await wait(()=>workspaceRequestsInFlight()===0);
 await wait(()=>button('retry-failed')?.textContent?.includes('1'));
 check(document.querySelector(`[data-material-id="${ids[2]}"] [data-route-status]`)?.textContent?.includes('INVALID_PDF'),'file failure visible without opening details');
 check(document.querySelector('[data-batch-status]')?.textContent?.includes('2/2'),'all outcomes counted');
 button('retry-failed').click();await wait(()=>calls.filter(c=>c.action==='route-batch').length===2);
 check(JSON.stringify(selected)===JSON.stringify([ids[2]]),'retry only failed file');
 button('cancel-batch').click();await wait(()=>phase==='cancelling');
 check(workspaceRequestsInFlight()===1,'cancel acknowledgement is not cleanup completion');
 await wait(()=>document.querySelector('[data-batch-status]')?.textContent?.includes('正在停止'));
 phase='cancelled';await wait(()=>workspaceRequestsInFlight()===0);
 await wait(()=>document.querySelector('[data-batch-status]')?.textContent?.includes('已完成结果保留'));
 const row=()=>document.querySelector('[data-material-id="'+ids[2]+'"]')!;
 (row().querySelector('.secondary-button') as HTMLButtonElement).click();
 await wait(()=>row().querySelector('[data-route-status]')?.textContent?.includes('解析完成'));
 check(row().querySelector('h3 + p')?.textContent?.includes('解析完成'),'successful single retry must replace prior batch cancelled label');
 root.unmount();root=createRoot(document.getElementById('root')!);render();
 await wait(()=>document.querySelectorAll('[data-material-id]').length===3);
 check(row().querySelector('h3 + p')?.textContent?.includes('解析完成'),'single retry label stays correct after navigation');
 await parsingMonitor(workspace.workspaceId).start([ids[1]],'auto');phase='fatal';
 await wait(()=>workspaceRequestsInFlight()===0);
 await wait(()=>[...document.querySelectorAll('[role=alert]')].some(e=>e.textContent?.includes('ISOLATION_REQUIRED')));
 (window as any).batchUiResult='passed';
}
run().catch(error=>{(window as any).batchUiResult=String(error);});

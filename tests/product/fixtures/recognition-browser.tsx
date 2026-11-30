import {createRoot} from 'react-dom/client';
import {RecognitionPanel} from '../../../desktop/renderer/src/RecognitionPanel';
import {qualityReport} from './ocr-quality.mjs';
import '../../../desktop/renderer/src/styles.css';

const id=()=>crypto.randomUUID();
const workspace={workspaceId:id(),caseLabel:'合成 UI 验证',revision:1,publication:'unpublished' as const};
const pdf=id(),txt=id();let calls:any[]=[],finish:(value:unknown)=>void;
const routeIds=[id(),id()].sort();
const route={schemaVersion:1,policyVersion:'pdf-route-v1',workspaceId:workspace.workspaceId,materialId:pdf,routeJobId:routeIds[0],mode:'auto',completedAt:'2026-09-10T12:00:00.000Z',durationMs:120,attempts:[{engine:'markitdown',engineVersion:'0.1.7',durationMs:100,status:'failed',jobId:id(),errorCode:'TIMEOUT'}],status:'failed',finalEngine:null,errorCode:'TIMEOUT',failureStage:'engine',productionReady:false,sample:{policyVersion:'pdf-route-v1',pageCount:8,samplePages:[1,2,4,6,8],reasons:[],preferredEngine:'markitdown'},quality:null};
// A completed automatic Paddle route with the T04.5 report exercises the panel
// with both an unavailable and an unavailable-but-measured confidence block.
const measured={...qualityReport(8),sampleComparison:[1,2,4,6,8].map(page=>({page,
 sample:{chars:120,badChars:0,imageCoveragePermille:0,reasons:['NO_TEXT_LAYER']},ocr:{chars:3,badChars:0,meanLogprobMilli:null},verdict:'recovered'}))};
const paddleRoute={...route,routeJobId:id(),completedAt:'2026-09-11T12:00:00.000Z',durationMs:80,
 attempts:[{engine:'mineru',engineVersion:'paddleocr-3.7.0',durationMs:80,status:'succeeded',jobId:id()}],status:'succeeded',finalEngine:'mineru',quality:measured};
delete (paddleRoute as any).errorCode;delete (paddleRoute as any).failureStage;
const older={...route,routeJobId:id(),completedAt:'2026-09-09T12:00:00.000Z',errorCode:'FORBIDDEN',attempts:[{...route.attempts[0],errorCode:'FORBIDDEN'}]};
const docs=[{materialId:pdf,name:'合成扫描.pdf',extension:'.pdf'},{materialId:txt,name:'合成文本.txt',extension:'.txt'}].map(doc=>({...doc,bytes:64,sha256:'a'.repeat(64),importedAt:'2026-09-10T00:00:00.000Z'}));
let storedRoutes=[route,older];
window.caseWorkspace={request:async(input:any)=>{calls.push(input);const base={protocolVersion:1,requestId:input.requestId,ok:true,workspace,cancelled:false};if(input.action==='list-imports')return {...base,imports:{documents:docs,lastBatch:null}};if(input.action==='list-routes')return {...base,routes:storedRoutes};return new Promise(resolve=>{finish=value=>resolve({...base,...value});});}} as any;
let root=createRoot(document.getElementById('root')!);
const check=(value:unknown,message:string)=>{if(!value)throw Error(message);};
const wait=async(predicate:()=>unknown)=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,20));}throw Error('Condition timeout');};
const row=(id:string)=>document.querySelector(`[data-material-id="${id}"]`)!;
const buttons=(id:string)=>[...row(id).querySelectorAll('button')];
const render=(disabled=false)=>root.render(<RecognitionPanel workspace={workspace} disabled={disabled} onBusyChange={()=>{}}/>);
async function run(){
 render();await wait(()=>document.querySelectorAll('[data-material-id]').length===2);
 check(JSON.stringify(buttons(pdf).map(b=>b.textContent))===JSON.stringify(['重试','移出解析列表']),'PDF actions');
 check(JSON.stringify(buttons(txt).map(b=>b.textContent))===JSON.stringify(['解析']),'non-PDF actions');
 check(calls.every(c=>c.action!=='route-material'),'navigation starts processing');
 check(document.body.textContent?.includes('1、2、4、6、8'),'sample pages');
 check(document.body.textContent?.includes('TIMEOUT'),'stable history error');
 check(row(pdf).querySelector('[data-route-status]')?.textContent?.includes('2026-09-10T12:00:00.000Z'),'newest on reopen');
 check(row(pdf).querySelector('[data-route-status]')?.textContent?.includes('0.1.7'),'engine version');
 render(true);await wait(()=>buttons(pdf).every(b=>b.disabled));render(false);await wait(()=>buttons(pdf).every(b=>!b.disabled));
 buttons(pdf)[0].click();await wait(()=>calls.some(c=>c.action==='route-material'));
 check([...document.querySelectorAll('button')].every(b=>b.disabled),'busy actions');
 finish!({route:{...route,routeJobId:id()}});await wait(()=>document.activeElement===row(pdf).querySelector('[data-route-status]'));
 check(row(pdf).textContent?.includes('TIMEOUT'),'failure status');
 check(row(pdf).textContent?.includes('历史记录（3）'),'retry appends history');
 buttons(pdf)[0].click();await wait(()=>calls.filter(c=>c.action==='route-material').length===2);
 finish!({route:{...route,mode:'auto',sample:null,attempts:[{engine:'mineru',engineVersion:'paddleocr-3.7.0',durationMs:100,status:'failed',jobId:id(),errorCode:'TIMEOUT'}],raw:'RAW_PRIVATE_BLOCK C:/private/ocr.json document.md'}});
 await wait(()=>row(pdf).textContent?.includes('INVALID_RESPONSE'));
 check(document.activeElement===row(pdf).querySelector('[data-route-status]'),'invalid response focus');
 check(!/[a-z]:[\\/]|ocr\.json|document\.md|RAW_PRIVATE_BLOCK/i.test(document.body.textContent??''),'private data leaked');
 buttons(txt)[0].click();await wait(()=>calls.filter(c=>c.action==='route-material').length===3);
 check(calls.at(-1).mode==='auto'&&calls.at(-1).materialId===txt&&!('workspaceId' in calls.at(-1)),'narrow automatic request');
 root.unmount();finish!({route:{...route,materialId:txt,mode:'auto',sample:null}});await new Promise(r=>setTimeout(r,50));
 check(document.getElementById('root')!.textContent==='','late unmount result');
 root=createRoot(document.getElementById('root')!);render();await wait(()=>document.querySelectorAll('[data-material-id]').length===2);
 const tied={...route,routeJobId:routeIds[1],durationMs:220};
 buttons(pdf)[0].click();await wait(()=>calls.filter(c=>c.action==='route-material').length===4);finish!({route:tied});
 await wait(()=>row(pdf).textContent?.includes('历史记录（3）'));
 check(row(pdf).querySelector('[data-route-status]')?.textContent?.includes('总耗时：120 毫秒'),'same-time UUID tie must match persisted order');
 const rolledBack={...route,routeJobId:id(),durationMs:320,completedAt:'2026-09-08T12:00:00.000Z'};
 buttons(pdf)[0].click();await wait(()=>calls.filter(c=>c.action==='route-material').length===5);finish!({route:rolledBack});
 await wait(()=>row(pdf).textContent?.includes('历史记录（4）'));
 check(row(pdf).querySelector('[data-route-status]')?.textContent?.includes('总耗时：120 毫秒'),'wall clock rollback cannot replace newest');
 const history=()=>[...row(pdf).querySelectorAll('[data-route-history] .route-details')].map(element=>element.textContent);
 const beforeReopen=history();
 check(beforeReopen[0]?.includes('总耗时：120 毫秒')&&beforeReopen[1]?.includes('总耗时：220 毫秒')&&beforeReopen[3]?.includes('总耗时：320 毫秒'),'merged chronology');
 storedRoutes=[route,tied,older,rolledBack];root.unmount();root=createRoot(document.getElementById('root')!);render();
 await wait(()=>document.querySelectorAll('[data-material-id]').length===2);
 check(JSON.stringify(history())===JSON.stringify(beforeReopen),'history must not jump on reopen');
 // The real store returns summaries newest-first, so the fixture must too.
storedRoutes=[paddleRoute,route,tied,older,rolledBack];root.unmount();root=createRoot(document.getElementById('root')!);render();
 await wait(()=>document.querySelectorAll('[data-material-id]').length===2);
 await wait(()=>row(pdf).querySelector('[aria-label="OCR 质量报告"]'));
 check(row(pdf).textContent?.includes('历史记录（5）')&&row(pdf).querySelector('[data-route-status]')?.textContent?.includes('最终引擎：PaddleOCR'),'Paddle success joins history');
 const quality=row(pdf).querySelector('[aria-label="OCR 质量报告"]')!;
 const qualityText=quality.textContent??'';
 check(qualityText.includes('空白率：0.0%（无空白页）')&&qualityText.includes('乱码率：0.0%')&&qualityText.includes('总字数：24（异常字符 0）'),'quality rates');
 check(qualityText.includes('识别置信度不可用：固定模型没有可用的生成接口'),'confidence gap is stated once');
 check(qualityText.includes('低置信度页：当前引擎未返回逐页置信度')&&!qualityText.includes('低置信度页：无'),'unavailable confidence must not claim no low-confidence pages');
 check(qualityText.includes('第 1 页 · 文本层 120 字（异常 0、图像占比 0.0%） · OCR 3 字（异常 0） · OCR 取回文本层缺失的正文'),'sample comparison verdict');
 check(qualityText.includes('不能替代律师复核'),'lawyer review disclaimer');
 check(!/[a-z]:[\\/]|ocr\.json|document\.md|合成文本/i.test(qualityText),'quality report leaks no path or recognised text');
 check(row(pdf).querySelectorAll('[data-route-status] [aria-label="OCR 质量报告"]').length===1,'one report for the latest route');
 check(row(pdf).querySelectorAll('[data-route-history] [aria-label="OCR 质量报告"]').length===1,'only the completed Paddle route carries a report');
 (window as any).recognitionResult='passed';
}
run().catch(error=>{(window as any).recognitionResult=String(error);});

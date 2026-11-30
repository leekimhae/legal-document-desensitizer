import {createRoot} from 'react-dom/client';
import {CaseRecognitionPanel} from '../../../desktop/renderer/src/CaseRecognitionPanel.tsx';
import {StepGuide} from '../../../desktop/renderer/src/StepGuide.tsx';
import {sensitiveCategoryCatalog, SENSITIVE_POLICY_VERSION} from '../../../desktop/shared/sensitive-contract.ts';
import '../../../desktop/renderer/src/styles.css';
declare const __RECEIPT__: any;
declare const __DOCUMENTS__: any[];
const workspace={workspaceId:crypto.randomUUID(),caseLabel:'合成入口UI',revision:1,publication:'unpublished' as const};
let foreign=false;
const calls:any[]=[];
window.caseActions={request:async(input:any)=>{
 calls.push(input);
 const result=input.action==='policy.catalog'?sensitiveCategoryCatalog:input.action==='policy.get'
  ?{policy:{policyVersion:SENSITIVE_POLICY_VERSION,enabled:['name','organization','address','id_card']},revision:1,policyDigest:'a'.repeat(64)}
  :{receipt:__RECEIPT__,stale:false};
 return {protocolVersion:1,requestId:input.requestId,ok:true,result};
}} as any;
window.caseWorkspace={request:async(input:any)=>({protocolVersion:1,requestId:input.requestId,ok:true,cancelled:false,
 workspace:foreign?{...workspace,workspaceId:crypto.randomUUID()}:workspace,
 imports:{documents:__DOCUMENTS__.map((doc:any)=>({materialId:doc.documentId,name:doc.name,extension:'.txt',bytes:64,
  sha256:'b'.repeat(64),importedAt:'2026-11-30T00:00:00Z'})),lastBatch:null}})} as any;
const root=createRoot(document.getElementById('root')!);
const check=(v:unknown,m:string)=>{if(!v)throw Error(m)};
const wait=async(p:()=>unknown)=>{for(let n=0;n<150;n++){if(p())return;await new Promise(r=>setTimeout(r,20));}throw Error('UI wait timed out')};
async function run(){
 root.render(<><CaseRecognitionPanel workspace={workspace} disabled={false} onBusyChange={()=>{}}/><StepGuide stage="restore"/></>);
 await wait(()=>document.querySelector<HTMLButtonElement>('[data-case-recognition-load]'));
 document.querySelector<HTMLButtonElement>('[data-case-recognition-load]')!.click();
 await wait(()=>document.querySelector('table[aria-label="识别建议"]'));
 const table=document.querySelector('table')!.textContent!;
 check(table.includes('合成起诉材料.txt')&&table.includes('合成跨材料引用.txt'),'real filenames not UUIDs');
 check(table.includes('企业与社会组织')||table.includes('企业'),'Chinese categories');
 check(!/organization|id_card|name-role/.test(table),'English category IDs leaked');
 check(table.includes('本案明确简称声明（待复核）'),'alias is a suggestion, not lawyer confirmation');
 check(table.includes('OCR 疑似证号（低置信候选，需人工核对）'),'OCR low-confidence review label');
 check(document.body.textContent!.includes('选择多个文件（可多选）')&&document.body.textContent!.includes('选择产物文件夹'),'guide controls');
 check(!calls.some(c=>c.action==='scan.run'),'opening the panel must not start a scan');
 foreign=true;
 [...document.querySelectorAll('button')].find(b=>b.textContent==='刷新')!.click();
 await wait(()=>document.querySelector('[role="alert"]'));
 check(document.querySelector('[role="alert"]')!.textContent!.includes('材料名称读取失败'),'foreign-case import response refused');
 (window as any).wave3Result='passed';
}
run().catch(error=>{(window as any).wave3Result=String(error)});

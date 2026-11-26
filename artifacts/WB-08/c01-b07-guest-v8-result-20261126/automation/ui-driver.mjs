// Non-invasive UI-only automation: DOM input/clicks, file-dialog selections, confirmation.
// No business IPC, case-file writes, OCR replacement, grant/clock edits, or evidence overrides.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { currentReleaseId, observePublication } from './publish-status.mjs';
import { hasPublishedV1 } from './tools/wb08/b07-probe/v1-ready.mjs';
const root='C:\\WB08B07v8';
const config=JSON.parse(fs.readFileSync(path.join(root,'runtime.json'),'utf8'));
const fixture=JSON.parse(fs.readFileSync(path.join(root,'fixture/fixture.json'),'utf8'));
const run=path.join(root,'b07-interactive');
const packaged=path.join(run,'package','CaseRedactor-Paddle');
const signals=path.join(root,'signals');
fs.mkdirSync(signals);
const output=fs.openSync(path.join(root,'result.json'),'wx');
const err=fs.openSync(path.join(root,'stderr.log'),'wx');
const inspectorPreload=pathToFileURL(path.join(root,'main-inspector.mjs')).href;
const probe=spawn(config.electron,['--import',inspectorPreload,path.join(root,'tools/wb08/b07-probe/run.mjs'),'--run',config.archive,run,path.join(root,'fixture/fixture.json'),'--signal-dir',signals],{cwd:root,env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},stdio:['ignore',output,err],windowsHide:true});
let ended=false, exitCode;
const finished=new Promise(resolve=>probe.once('exit',code=>{ended=true;exitCode=code;fs.writeFileSync(path.join(root,'exit-code.txt'),String(code)+'\n',{flag:'wx'});resolve(code);}));
const stages=[];
function stage(name){stages.push({name,utc:new Date().toISOString()});fs.writeFileSync(path.join(root,'ui-progress.json'),JSON.stringify({stages}));}
let ws, closeWindow;
async function waitFor(fn,code,timeout=900_000){const start=Date.now();while(Date.now()-start<timeout){if(ended)throw Error('PROBE_EXIT_'+exitCode);if(await fn())return;await delay(750);}throw Error(code);}
try{
 stage('WAIT_INSPECTOR');
 let endpoint;
 await waitFor(async()=>{try{const list=await(await fetch('http://127.0.0.1:19377/json/list')).json();endpoint=list[0]?.webSocketDebuggerUrl;return !!endpoint;}catch{return false;}},'INSPECTOR_TIMEOUT',180_000);
 ws=new WebSocket(endpoint);
 await new Promise((res,rej)=>{ws.addEventListener('open',res,{once:true});ws.addEventListener('error',rej,{once:true});});
 let serial=0;const pending=new Map();
 ws.addEventListener('message',e=>{const r=JSON.parse(String(e.data));if(r.id){const p=pending.get(r.id);if(!p)return;pending.delete(r.id);clearTimeout(p.timer);r.error?p.reject(Error('INSPECTOR_RPC')):p.resolve(r.result);}});
 function send(expression,timeout){return new Promise((resolve,reject)=>{const id=++serial;const timer=setTimeout(()=>{pending.delete(id);reject(Error('INSPECTOR_EVAL_TIMEOUT'));},timeout);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,awaitPromise:true,returnByValue:true}}));});}
 ws.addEventListener('close',()=>{for(const request of pending.values()){clearTimeout(request.timer);request.reject(Error('INSPECTOR_CLOSED'));}pending.clear();});
 async function main(code,timeout=60_000){const r=await send(code,timeout);if(r.exceptionDetails)throw Error('MAIN_UI_EVALUATION');return r.result?.value;}
 const expectedMain=path.join(packaged,'runtime','electron','electron.exe');
 if((await main('process.execPath'))?.toLowerCase()!==expectedMain.toLowerCase())throw Error('INSPECTOR_MAIN_BINDING');
 const electron="process.getBuiltinModule('module').createRequire(process.cwd()+'/wb08-ui-controller.cjs')('electron')";
 const rendererUrl=pathToFileURL(path.join(packaged,'out','renderer','index.html')).href;
 const renderer=(code,timeout)=>main(`${electron}.BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().split('#')[0]===${JSON.stringify(rendererUrl)}).webContents.executeJavaScript(${JSON.stringify(code)}, true)`,timeout);
 closeWindow=()=>main(`${electron}.BrowserWindow.getAllWindows().forEach(w=>w.close());true`);
 await waitFor(async()=>{try{return await renderer('!!document.querySelector("#case-label")');}catch{return false;}},'WINDOW_TIMEOUT',60_000);
 // Only substitute selections from the two dialogs that the genuine UI will open.
 await main(`globalThis.__wb08OriginalOpenDialog=${electron}.dialog.showOpenDialog;${electron}.dialog.showOpenDialog=async (...args)=>{const options=args.at(-1);if(options.properties?.includes('openDirectory'))return {canceled:false,filePaths:[${JSON.stringify(path.join(run,'case'))}]};if(options.properties?.includes('openFile'))return {canceled:false,filePaths:${JSON.stringify(['synthetic-small-scan.pdf','single.txt'].map(n=>path.join(root,'fixture',n)))}};throw Error('UI_DIALOG_SCOPE');};true`);
 await renderer(`window.confirm=()=>true;true`);
 const q=JSON.stringify;
 async function input(selector,value){await renderer(`(()=>{const e=document.querySelector(${q(selector)});if(!e||e.disabled)throw Error('UI_INPUT');Object.getOwnPropertyDescriptor(e.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${q(value)});e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));return true;})()`);await delay(150);}
 async function click(selector){await waitFor(()=>renderer(`(()=>{const e=document.querySelector(${q(selector)});return !!e&&!e.disabled;})()`),'UI_BUTTON_TIMEOUT');await renderer(`document.querySelector(${q(selector)}).click();true`);await delay(600);}
 const button=text=>`Array.from(document.querySelectorAll('button')).find(e=>e.textContent.trim()===${q(text)})`;
 async function press(text){await waitFor(()=>renderer(`(()=>{const e=${button(text)};return !!e&&!e.disabled;})()`),'UI_TEXT_BUTTON_TIMEOUT');await renderer(`${button(text)}.click();true`);await delay(600);}
 async function settled(selector){await waitFor(()=>renderer(`(()=>{const e=document.querySelector(${q(selector)});return !!e&&!e.disabled;})()`),'UI_SETTLE_TIMEOUT');await delay(400);}
 async function go(hash,ready){await click(`.workflow-rail a[href="#${hash}"]`);await settled(ready);}
 async function publish(previousId,timeoutCode){
   const target=button('发布当前计划');
   await waitFor(()=>renderer(`(()=>{const e=${target};return !!e&&!e.disabled;})()`),'UI_TEXT_BUTTON_TIMEOUT');
   const timeout=840_000;
   const expression=`(${observePublication.toString()})(document.querySelector('[data-release-panel]'),${target},
     () => (${currentReleaseId.toString()})(document,${q(previousId)}),${timeout})`;
   const releaseId=await renderer(expression,timeout+5_000);
   if(!releaseId)throw Error(timeoutCode);
   return releaseId;
 }
 async function signal(step){await waitFor(()=>fs.existsSync(path.join(signals,step+'.prompt')),'PROMPT_TIMEOUT',1_200_000);fs.writeFileSync(path.join(signals,step+'.signal'),'',{flag:'wx'});}
 async function decide(token,initial){
   if(!initial){await go('review','[data-review-actions-load]');await click('[data-review-actions-load]');}
   await settled('[data-review-row-select]');
   const rows=await renderer(`Array.from(document.querySelector('[data-review-row-select]').options).map(o=>({value:o.value,kind:o.textContent.includes(${q(fixture.original)})?'txt':o.textContent.includes('星河公司')?'pdf':'unknown'}))`);
   if(rows.filter(r=>r.kind==='txt').length!==1||rows.filter(r=>r.kind==='pdf').length!==2||rows.length!==3)throw Error('UI_REVIEW_ROW_BINDING');
   await input('[data-review-row-select]',rows.find(r=>r.kind==='txt').value);
   await input('[data-review-kind]','edit');
   await input('[data-review-edit-token]',token);
   const actor=`[data-case-review-actions] label input`;
   // Actor input is located only by its rendered label, never through React internals.
   async function fillActor(){await renderer(`(()=>{const e=Array.from(document.querySelectorAll('label')).find(e=>e.textContent.startsWith('操作人标识'))?.querySelector('input');if(!e||e.disabled)throw Error('UI_ACTOR');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'wb08-v8-automation');e.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);await delay(150);}
   await fillActor();await click('[data-review-decide]');await settled('[data-review-decide]');
   if(initial)for(const r of rows.filter(r=>r.kind==='pdf')){await input('[data-review-row-select]',r.value);await click('[data-review-quick-kind="confirm"]');await fillActor();await click('[data-review-decide]');await settled('[data-review-decide]');}
 }
 async function finalPreview(){for(const text of ['重算最终遮挡计划','生成安全图片','核对当前文本预览','确认当前文本预览']){await press(text);await waitFor(()=>renderer(`(()=>{const e=${button(text)};return !!e&&!e.disabled;})()`),'UI_PREVIEW_SETTLE');}await waitFor(()=>renderer(`document.querySelector('[data-region-plan]').textContent.includes('已记录这版文本预览的人工确认')`),'UI_CONFIRMATION_TIMEOUT');await delay(1000);}
 async function plan(){await go('publish','[data-release-panel] button');await press('检查发布计划');await waitFor(()=>renderer(`!${button('检查发布计划')}.disabled`),'UI_PLAN_SETTLE');await input('[data-release-panel] input[placeholder="lawyer-001"]','wb08-v8-automation');await waitFor(()=>renderer(`!${button('发布当前计划')}.disabled`),'UI_PLAN_NOT_PUBLISHABLE');}
 stage('CREATE_WORKSPACE');await input('#case-label','WB08-B07-v8-AUTO');await click('[data-action="create-workspace"]');await settled('[data-action="select-files"]');
 stage('IMPORT_TWO_FILES');await click('[data-action="select-files"]');await waitFor(()=>renderer(`document.querySelectorAll('.material-list li').length===2`),'UI_IMPORT_TIMEOUT');
 stage('REAL_PARSE');await go('recognize','[data-action="parse-pending"]');await click('[data-action="parse-pending"]');await waitFor(()=>renderer(`document.querySelector('[data-stage="recognize"]').getAttribute('aria-busy')==='false'&&document.querySelector('[data-batch-status]')?.textContent.includes('已处理 2/2')`),'UI_PARSE_TIMEOUT',1_200_000);if(!await renderer(`Array.from(document.querySelectorAll('.recognition-list > li')).every(e=>Array.from(e.querySelectorAll('button')).some(b=>b.textContent==='重新解析'))`))throw Error('UI_PARSE_FAILED');
 stage('RECOGNITION');await click('[data-case-recognition-load]');await waitFor(()=>renderer(`document.querySelectorAll('[data-category-id] input').length>0`),'UI_CATEGORIES');
 const categories=await renderer(`Array.from(document.querySelectorAll('[data-category-id]')).map(e=>e.getAttribute('data-category-id'))`);
 for(const id of categories){const selector=`[data-category-id="${id}"] input`;if(await renderer(`document.querySelector(${q(selector)}).checked`)!==['email','organization'].includes(id))await click(selector);}
 await click('[data-case-policy-save]');await settled('[data-case-policy-save] ~ button');await click('[data-case-scan-run]');await settled('[data-case-scan-run]');
 stage('REVIEW_V1');await go('review','[data-review-actions-load]');await click('[data-review-actions-load]');await click('[data-resolve-run]');await settled('[data-review-row-select]');await decide(fixture.safeV1,true);
 stage('PREVIEW_V1');await finalPreview();await plan();stage('PUBLISH_V1');const v1=await publish(null,'UI_V1_PUBLISH_TIMEOUT');
 stage('V1_STATUS_OBSERVED');
 await waitFor(()=>hasPublishedV1(run),'UI_V1_BINDING',180_000);
 stage('V1_READY');
 stage('A1_A2_NATURAL_WAIT');await signal('v1-ready');await waitFor(()=>fs.existsSync(path.join(signals,'v2-plan-ready.prompt')),'A1_A2_TIMEOUT',900_000);
 stage('REVIEW_V2');await decide(fixture.safeV2,false);await finalPreview();await plan();stage('G3_ARM');await signal('v2-plan-ready');await waitFor(()=>fs.existsSync(path.join(signals,'v2-publish.prompt')),'G3_ARM_TIMEOUT',270_000);
 stage('PUBLISH_V2');await publish(v1,'UI_V2_PUBLISH_TIMEOUT');stage('V2_READY');ws.close();
 stage('WAIT_PROBE_CLOSE');await finished;stage('DONE');fs.writeFileSync(path.join(root,'ui-driver-result.json'),JSON.stringify({status:exitCode===0?'OBSERVED':'PROBE_FAILED',stages,exitCode,boundary:'DOM_CLICKS_DIALOG_PATHS_CONFIRM_ONLY'}),{flag:'wx'});
}catch(error){stage('UI_DRIVER_STOPPED');fs.writeFileSync(path.join(root,'ui-driver-result.json'),JSON.stringify({status:'UNVERIFIED',code:/^[A-Z0-9_]+$/.test(error.message)?error.message:'UI_DRIVER_ERROR',stages}),{flag:'wx'});try{await closeWindow?.();}catch{}ws?.close();process.exitCode=1;}

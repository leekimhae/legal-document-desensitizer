const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
// A renderer promise cannot outlive its caller's deadline. Late replies are ignored.
export function waitForUiResponse(operation,timeoutMs=60000,code='UI_EVAL_TIMEOUT'){
 return new Promise((resolve,reject)=>{
  if(!Number.isFinite(timeoutMs)||timeoutMs<=0){reject(Error(code));return;}
  const deadline=performance.now()+timeoutMs;let settled=false;
  const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);if(error)reject(error);else resolve(value);};
  const timer=setTimeout(()=>finish(Error(code)),timeoutMs);
  try{Promise.resolve(operation()).then(value=>finish(performance.now()>=deadline?Error(code):null,value),error=>finish(error));}catch(error){finish(error);}
 });
}
const SNAPSHOT=`/*snapshot*/(()=>{const q=s=>document.querySelector(s),rows=s=>[...document.querySelectorAll(s)].map(e=>({materialId:e.dataset.materialId,name:e.querySelector('strong,h3')?.textContent??null,sha256:e.querySelector('code')?.textContent??null}));return {workspaceState:q('[data-workspace-state]')?.dataset.workspaceState,importState:q('[data-import-state]')?.dataset.importState,createEnabled:!!q('[data-action="create-workspace"]')&&!q('[data-action="create-workspace"]').disabled,importEnabled:!!q('[data-action="select-files"]')&&!q('[data-action="select-files"]').disabled,parseEnabled:!!q('[data-action="parse-pending"]')&&!q('[data-action="parse-pending"]').disabled,recognitionBusy:q('.recognition-panel')?.getAttribute('aria-busy')!=='false',importRows:rows('.material-list [data-material-id]'),recognitionRows:rows('.recognition-panel [data-material-id]')};})()`;
export async function driveUiFlow(window,config,record){
 const budget=config.uiTimeoutMs??60000;
 if(!Number.isFinite(budget)||budget<=0)throw Error('UI_TIMEOUT_INVALID');
 const exec=(script,remaining=budget)=>waitForUiResponse(()=>window.webContents.executeJavaScript(`(()=>{if(Date.now()>=${Date.now()+remaining})throw Error('UI_EVAL_EXPIRED');return ${script};})()`),remaining);
 const until=async predicate=>{const deadline=performance.now()+budget;for(;;){const remaining=deadline-performance.now();if(remaining<=0)throw Error('UI_READY_MISSING');const state=await exec(SNAPSHOT,remaining);if(predicate(state))return state;const left=deadline-performance.now();if(left<=0)throw Error('UI_READY_MISSING');await pause(Math.min(50,left));}};
 const click=async action=>{const ok=await exec(`/*click:${action}*/(()=>{const e=document.querySelector('[data-action="${action}"]');if(!e||e.disabled)return false;e.click();return true;})()`);if(!ok)throw Error('UI_CLICK_REFUSED:'+action);record({kind:'ui-click',action});};
 await until(s=>s.workspaceState==='empty'||s.workspaceState==='ready');
 await exec(`(()=>{const e=document.querySelector('#case-label');const details=e?.closest('details');if(details&&!details.open)details.querySelector('summary')?.click();if(!e||e.disabled)throw Error('CASE_LABEL_NOT_READY');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'WB08-BATCH-OBS-01 synthetic');e.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
 await until(s=>s.createEnabled);await click('create-workspace');
 await until(s=>s.workspaceState==='ready'&&s.importState==='ready'&&s.importEnabled);await click('select-files');
 const imported=await until(s=>s.importState==='ready'&&s.importEnabled&&s.importRows?.length===4);record({kind:'import-dom',rows:imported.importRows});
 const moved=await exec(`(()=>{const e=document.querySelector('a[href="#recognize"]');if(!e)return false;e.click();return true;})()`);if(!moved)throw Error('RECOGNIZE_LINK_MISSING');
 const ready=await until(s=>s.parseEnabled&&!s.recognitionBusy&&s.recognitionRows?.length===4);
 record({kind:'ready-before-click',snapshot:ready});
 // Single call site, no click retry. All fields read BEFORE the click and retained in receipt.
 if(config.beforeParse)config.beforeParse();
 await click('parse-pending');
 return {schemaVersion:1,clickCount:1,readyBeforeClick:true,domMaterialIds:ready.recognitionRows.map(x=>x.materialId),importDom:imported.importRows,recognitionDom:ready.recognitionRows};
}
export function checkUiReceipt(r){
 const ids=x=>Array.isArray(x)&&x.length===4&&new Set(x).size===4;
 if(r.clickCount!==1||r.requestCount!==1||r.mode!=='auto'||!r.readyBeforeClick||!r.workspaceId||!r.batchId||!ids(r.domMaterialIds)||!ids(r.importMaterialIds)||!ids(r.submittedMaterialIds)||!ids(r.selectionPaths))throw Error('UI_RECEIPT_INCOMPLETE');
 if(JSON.stringify(r.domMaterialIds)!==JSON.stringify(r.submittedMaterialIds)||r.importMaterialIds.some(id=>!r.domMaterialIds.includes(id)))throw Error('UI_ORDER_MISMATCH');
 if(r.terminalBatch&&(r.terminalBatch.workspaceId!==r.workspaceId||r.terminalBatch.batchId!==r.batchId||!Array.isArray(r.terminalBatch.items)||r.terminalBatch.items.length!==4||r.terminalBatch.items.some(x=>!r.submittedMaterialIds.includes(x.materialId))))throw Error('BATCH_BINDING');
 return true;
}



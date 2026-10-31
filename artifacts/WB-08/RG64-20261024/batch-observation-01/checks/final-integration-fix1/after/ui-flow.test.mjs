import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {driveUiFlow,checkUiReceipt} from './ui-flow.mjs';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const readyState=()=>({workspaceState:'ready',importState:'ready',createEnabled:true,importEnabled:true,parseEnabled:true,recognitionBusy:false,importRows:[{materialId:'b'},{materialId:'a'},{materialId:'d'},{materialId:'c'}],recognitionRows:[{materialId:'b'},{materialId:'a'},{materialId:'d'},{materialId:'c'}]});
async function outcomeWithin(promise){let timer;try{return await Promise.race([promise.then(value=>({value}),error=>({error})),new Promise(resolve=>{timer=setTimeout(()=>resolve({unbounded:true}),250);})]);}finally{clearTimeout(timer);}}
for(const [stage,match] of [
 ['snapshot',s=>s.includes('/*snapshot*/')],['case label',s=>s.includes('#case-label')],
 ['create click',s=>s.includes('/*click:create-workspace*/')],['import click',s=>s.includes('/*click:select-files*/')],
 ['recognition link',s=>s.includes('a[href="#recognize"]')],['parse click',s=>s.includes('/*click:parse-pending*/')]
])test('a suspended '+stage+' evaluation rejects within the UI budget without retry',async()=>{
 const calls=[],events=[];let release;
 const window={webContents:{executeJavaScript(script){calls.push(script);if(match(script))return new Promise(resolve=>{release=resolve;});return Promise.resolve(script.includes('/*snapshot*/')?readyState():true);}}};
 const flow=driveUiFlow(window,{uiTimeoutMs:10},e=>events.push(e)),observed=await outcomeWithin(flow);
 assert.equal(observed.unbounded,undefined,'renderer promise exceeded the injected 10ms budget');assert.match(observed.error?.message??'',/UI_.*TIMEOUT/);
 const callsAtFailure=calls.length,eventsAtFailure=events.length;release(true);await pause(20);
 assert.equal(calls.length,callsAtFailure,'a late renderer acknowledgement resumed UI actions');assert.equal(events.length,eventsAtFailure,'a late acknowledgement created successful evidence');
 assert.ok(calls.filter(s=>s.includes('/*click:parse-pending*/')).length<=1);
});
test('a ready response received after its deadline cannot advance to UI mutations',async()=>{
 const calls=[];let first=true;
 const window={webContents:{async executeJavaScript(script){calls.push(script);if(first){first=false;await pause(30);}return script.includes('/*snapshot*/')?readyState():true;}}};
 const observed=await outcomeWithin(driveUiFlow(window,{uiTimeoutMs:10},()=>{}));
 assert.match(observed.error?.message??'',/UI_.*TIMEOUT/);await pause(40);assert.equal(calls.length,1);
});
test('readiness polling ends at its phase deadline without starting another evaluation',async()=>{
 let calls=0;const window={webContents:{async executeJavaScript(){calls++;return {};}}};
 await assert.rejects(driveUiFlow(window,{uiTimeoutMs:10},()=>{}),/UI_READY_MISSING/);assert.equal(calls,1);
});
test('an expired queued click refuses to mutate the renderer even when delivered late',async()=>{
 let queued,release,clicks=0;const calls=[];
 const window={webContents:{executeJavaScript(script){calls.push(script);if(script.includes('/*click:create-workspace*/')){queued=script;return new Promise(resolve=>{release=resolve;});}return Promise.resolve(script.includes('/*snapshot*/')?readyState():true);}}};
 const flow=driveUiFlow(window,{uiTimeoutMs:10},()=>{}).then(value=>({value}),error=>({error}));await pause(30);
 assert.throws(()=>runInNewContext(queued,{document:{querySelector(){return {disabled:false,click(){clicks++;}};}}}),/UI_EVAL_EXPIRED/);
 assert.equal(clicks,0);const count=calls.length;release(true);assert.match((await flow).error?.message??'',/UI_.*TIMEOUT/);await pause(10);assert.equal(calls.length,count);
});
test('refused parse click is attempted once and never recorded as successful',async()=>{
 let parseCalls=0;const events=[];const window={webContents:{async executeJavaScript(script){if(script.includes('/*click:parse-pending*/')){parseCalls++;return false;}return script.includes('/*snapshot*/')?readyState():true;}}};
 await assert.rejects(driveUiFlow(window,{uiTimeoutMs:100},e=>events.push(e)),/UI_CLICK_REFUSED:parse-pending/);assert.equal(parseCalls,1);assert.equal(events.filter(e=>e.kind==='ui-click'&&e.action==='parse-pending').length,0);
});
test('driver waits real readiness and clicks once in production UI order; receipt preserves order',async()=>{
 const calls=[],events=[];let readyPolls=0;
 const window={webContents:{async executeJavaScript(script){calls.push(script);if(script.includes('/*snapshot*/'))return {workspaceState:'ready',importState:'ready',createEnabled:true,importEnabled:true,parseEnabled:++readyPolls>4,recognitionBusy:false,importRows:[{materialId:'b'},{materialId:'a'},{materialId:'d'},{materialId:'c'}],recognitionRows:[{materialId:'b'},{materialId:'a'},{materialId:'d'},{materialId:'c'}]};return true;}}};
 const result=await driveUiFlow(window,{uiTimeoutMs:1000},e=>events.push(e));
 assert.equal(calls.filter(s=>s.includes('/*click:parse-pending*/')).length,1);assert.ok(calls.findIndex(s=>s.includes('/*click:create-workspace*/'))<calls.findIndex(s=>s.includes('/*click:select-files*/')));assert.ok(!calls.some(s=>s.includes('caseWorkspace')||s.includes('route-batch')));assert.deepEqual(result.domMaterialIds,['b','a','d','c']);assert.ok(readyPolls>4);
});
test('disabled/not-ready batch never clicked; no automated retry after failure',async()=>{
 let clicks=0;const window={webContents:{async executeJavaScript(s){if(s.includes('/*click:parse-pending*/'))clicks++;return s.includes('/*snapshot*/')?{createEnabled:false}:true;}}};await assert.rejects(driveUiFlow(window,{uiTimeoutMs:1},()=>{}));assert.equal(clicks,0);
});
test('receipt rejects order mismatch duplicate submit wrong auto mode and missing import',()=>{
 const r={domMaterialIds:['b','a','d','c'],importMaterialIds:['b','a','d','c'],submittedMaterialIds:['b','a','d','c'],selectionPaths:['b','a','d','c'],clickCount:1,requestCount:1,mode:'auto',workspaceId:'w',batchId:'batch',readyBeforeClick:true};assert.doesNotThrow(()=>checkUiReceipt(r));
 for(const patch of [{submittedMaterialIds:['a','b','d','c']},{requestCount:2},{clickCount:0},{mode:'force-mineru'},{importMaterialIds:[]},{readyBeforeClick:false}])assert.throws(()=>checkUiReceipt({...r,...patch}));
});
test('last-minute observer guard refuses actual parse click after UI becomes ready',async()=>{
 let clicks=0;const window={webContents:{async executeJavaScript(s){if(s.includes('/*click:parse-pending*/'))clicks++;if(s.includes('/*snapshot*/'))return {workspaceState:'ready',importState:'ready',createEnabled:true,importEnabled:true,parseEnabled:true,recognitionBusy:false,importRows:[1,2,3,4],recognitionRows:[1,2,3,4]};return true;}}};
 await assert.rejects(driveUiFlow(window,{beforeParse(){throw Error('OBSERVER_FAULT');}},()=>{}),/OBSERVER_FAULT/);assert.equal(clicks,0);
});
test('natural import reorder is retained while submitted order must match DOM',()=>{
 assert.doesNotThrow(()=>checkUiReceipt({domMaterialIds:['b','a','d','c'],importMaterialIds:['a','b','c','d'],submittedMaterialIds:['b','a','d','c'],selectionPaths:['4','3','2','1'],clickCount:1,requestCount:1,mode:'auto',workspaceId:'w',batchId:'batch',readyBeforeClick:true}));
});
test('receipt does not accept another batch terminal or substituted workspace',()=>{
 const ids=['b','a','d','c'];const r={domMaterialIds:ids,importMaterialIds:ids,submittedMaterialIds:ids,selectionPaths:ids,clickCount:1,requestCount:1,mode:'auto',workspaceId:'w',batchId:'batch',readyBeforeClick:true,terminalBatch:{workspaceId:'other',batchId:'batch',state:'completed',items:ids.map(materialId=>({materialId,state:'succeeded'}))}};
 assert.throws(()=>checkUiReceipt(r),/BATCH_BINDING/);
});

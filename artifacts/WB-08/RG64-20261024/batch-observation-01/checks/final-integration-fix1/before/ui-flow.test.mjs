import test from 'node:test';
import assert from 'node:assert/strict';
import {driveUiFlow,checkUiReceipt} from './ui-flow.mjs';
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

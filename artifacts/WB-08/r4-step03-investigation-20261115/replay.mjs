import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
const root=process.cwd();
const here=path.resolve(root,'artifacts/WB-08/r4-step03-investigation-20261115');
const evidence=path.resolve(root,'artifacts/WB-08/r4-full-candidate-20261113/full11-20261115-01');
const frozen=path.resolve(root,'.task-work/paddle-build/paddle-20261115-05/source');
const json=p=>JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/u,''));
const hash=b=>createHash('sha256').update(b).digest('hex');
const bindings=json(path.join(here,'bundle-binding.json'));
const main=fs.readFileSync(path.join(frozen,'out/main/index.js'),'utf8');
const renderer=fs.readFileSync(path.join(frozen,'out/renderer/assets/index-B2jPzQ4R.js'),'utf8');
function extract(code,name){
 const source=ts.createSourceFile('frozen-bundle.js',code,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);let found;
 function walk(node){if((ts.isFunctionDeclaration(node)||ts.isClassDeclaration(node))&&node.name?.text===name){assert.equal(found,undefined,'duplicate function');found=node.getText(source);}ts.forEachChild(node,walk);}
 walk(source);assert.ok(found,`frozen declaration ${name}`);return found;
}
const {caseRequestSchema,caseResponseSchema,caseScanReceiptViewSchema,caseReviewSnapshotSchema,caseFailure}=await import(pathToFileURL(path.join(frozen,'desktop/shared/case-contract.ts')).href);
const {createCaseBridge}=await import(pathToFileURL(path.join(frozen,'desktop/shared/case-client.ts')).href);
const {parseFormat}=await import(pathToFileURL(path.join(frozen,'desktop/shared/activation-contract.ts')).href);
const declarations=['CaseRefusal','reviewListInLock','reviewStateInLock','handleReviewSnapshot'].map(name=>({name,code:extract(main,name)}));
declarations.push({name:'readReview',code:extract(renderer,'readReview')});
const results=[];
const check=(name,fn)=>{fn();results.push({name,status:'PASS'});};
check('compiled deployed bytes match archive binding',()=>{for(const row of bindings.rows){const bytes=fs.readFileSync(path.join(frozen,row.path));assert.equal(hash(bytes),row.sha256);assert.equal(bytes.length,row.bytes);}});
const proof=json(path.join(evidence,'protection-and-snapshot.json'));
const snapshot=path.join(evidence,'guest-final-evidence/new-case-after-normal-close');
const fileMap=new Map();
check('all 31 saved case bytes are immutable and match original preservation manifest',()=>{
 assert.equal(proof.newCaseSnapshot.files.length,31);
 for(const row of proof.newCaseSnapshot.files){const relative=row.relativePath.replaceAll('\\','/');const bytes=fs.readFileSync(path.join(snapshot,...relative.split('/')));assert.equal(hash(bytes),row.sha256);assert.equal(bytes.length,row.bytes);fileMap.set(relative,bytes);}
});
const marker=parseFormat(fileMap.get('storage-format.v2.json'));
check('valid V2 case has no sensitive generation, no successor and empty ledgers',()=>{
 assert.equal(marker.workspaceId,'b3497cf1-b27c-4fb5-baae-095d78991652');assert.equal(marker.rootRole,'case');
 for(const resource of ['policy','scan','resolve'])assert.ok(![...fileMap.keys()].some(p=>p.startsWith(`04_审计与恢复/state-v2/${resource}/`)));
 for(const name of ['.idempotency.v2.jsonl','.idempotency.append.v2.jsonl'])assert.equal(fileMap.get('04_审计与恢复/state-v2/'+name).length,0);
});
const policy=json(path.join(evidence,'bridge-load-policy.json'));
const entered=json(path.join(evidence,'bridge-enter-review.json'));
check('UI evidence is ReviewPanel, with zero policy-read buttons',()=>{
 for(const rows of [entered.output[0].view.rows,policy.output[0].rows])assert.equal(rows.filter(row=>row.type==='Button'&&row.name==='读取类别与本案识别状态').length,0);
 assert.ok(policy.output[0].rows.some(row=>row.name==='这一步读不出结果'));
});
let parses=0,builds=0,locks=0,requests=0;const trace=[];
const sandbox={deps:{},crypto:{randomUUID:()=> '00000000-0000-4000-8000-000000000011'},
 caseReviewSnapshotSchema,caseRootOf:async id=>{assert.equal(id,marker.workspaceId);return proof.newCaseSnapshot.source;},
 withCaseLock$1:async(p,callback)=>{locks++;return callback(Object.freeze({scope:'immutable-snapshot-only'}));},
 readCommitted:async(broker,p,action)=>{assert.equal(action,'resolve.run');assert.equal(p,proof.newCaseSnapshot.source);trace.push({action,derivedFrom:'valid V2 marker, absent resolve successor/object, empty ledgers',returned:{kind:'none'}});return {kind:'none'};},
 sensitiveResolutionReceiptSchema:{parse:()=>{parses++;throw Error('MUST_NOT_ENTER_RECEIPT_SCHEMA');}},
 buildSensitiveReviewList:()=>{builds++;throw Error('MUST_NOT_BUILD_A_REVIEW_LIST');},
};
vm.createContext(sandbox,{codeGeneration:{strings:false,wasm:false}});
new vm.Script(declarations.map(row=>row.code).join('\n')+'\nglobalThis.replaySnapshot=handleReviewSnapshot;globalThis.replayUiRead=readReview;').runInContext(sandbox,{timeout:1000});
const requestFrames=[],responseFrames=[];
const bridge=createCaseBridge(async(channel,request)=>{
 requests++;requestFrames.push({channel,request,syntheticReplayRequestId:true});assert.equal(caseRequestSchema.safeParse(request).success,true);
 try{await sandbox.replaySnapshot(request);throw Error('MISSING_RECEIPT_MUST_NOT_SUCCEED');}
 catch(error){assert.equal(error.code,'SENSITIVE_REVIEW_INPUT_INVALID');const response=caseFailure(request.requestId,error.code);responseFrames.push(response);assert.equal(caseResponseSchema.safeParse(response).success,true);return response;}
});
const replay=await sandbox.replayUiRead({request:bridge.request,workspaceId:marker.workspaceId,isCurrent:()=>true,retryMs:0});
check('deployed snapshot read reproduces original visible refusal before receipt parsing',()=>{
 assert.equal(replay.kind,'refused');assert.equal(replay.message,policy.output[0].errors[0]);assert.equal(parses,0);assert.equal(builds,0);assert.equal(requests,1);assert.equal(locks,1);
});
const emptyScanBridge=createCaseBridge(async(channel,request)=>({protocolVersion:1,requestId:request.requestId,ok:true,result:{receipt:null,stale:true}}));
const emptyScan=await emptyScanBridge.request({protocolVersion:1,requestId:'00000000-0000-4000-8000-000000000012',workspaceId:marker.workspaceId,action:'scan.receipt'});
check('normal empty sensitive scan is a valid success shape, not this error',()=>{assert.equal(caseScanReceiptViewSchema.safeParse({receipt:null,stale:true}).success,true);assert.equal(emptyScan.ok,true);assert.equal(emptyScan.result.receipt,null);});
const malformed=await sandbox.replayUiRead({request:async()=>({ok:true,result:{}}),workspaceId:marker.workspaceId,isCurrent:()=>true,retryMs:0});
check('malformed success snapshot produces INVALID_RESPONSE instead of the observed refusal',()=>{assert.equal(caseReviewSnapshotSchema.safeParse({}).success,false);assert.match(malformed.message,/INVALID_RESPONSE/u);assert.ok(!malformed.message.includes('SENSITIVE_REVIEW_INPUT_INVALID'));});
const report={status:'PASS',checks:results,scope:'Host-only immutable evidence and extracted deployed pure read branches. No controller.handle, native broker, IPC, engine, VM, product start or business retry.',originalIpcFrames:'NOT_CAPTURED; replay requestId and response are synthetic, never claimed as original bytes',marker,caseFilesVerified:fileMap.size,trace,requestFrames,responseFrames,observedUiRead:JSON.parse(JSON.stringify(replay)),resolutionReceiptParseCalls:parses,buildListCalls:builds,writePortsInstalled:0,extracts:declarations.map(({name,code})=>({name,sha256:hash(code),code})),productCodeChanged:false,r4Attempt12Started:false};
fs.writeFileSync(path.join(here,'replay-result.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({status:report.status,checks:results.length,caseFiles:fileMap.size,receiptParseCalls:parses,buildCalls:builds,code:responseFrames[0].error.code}));

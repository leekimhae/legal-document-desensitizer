// Cold diagnostic reader only. This module never launches Electron, Native, models, or original G.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {win32 as p,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {isDeepStrictEqual as same} from 'node:util';

export const EXPECTED=Object.freeze({
 sourceCommit:'7b59e84c4de3c500e41376752c944cc3a1739638',scope:'WB08-BATCH-OBS-01',
 evaluatorPath:'E:\\CodexData\\Home\\worktrees\\wb08-rg64-current-02\\2026案件脱敏软件\\artifacts\\WB-08\\RG64-20261024\\batch-observation-01\\control\\evaluate.mjs',
 evaluatorSha:'c60f212855ebec7db7ec1c7b8a388d1d8834b52e090b4a5f698efa8ea47576b0',
 policy:'all prepared jobs in captured event order; no duration-dependent selection'
});
const FIXED=['capture.json','ipc.json','ui-events.json','ui-receipt.json','registrations.json','postchecks.json','window.png'];
const OBSERVER=/^observer-([1-9]\d*)\.(stdout|stderr)\.bin$/;
const SHA=/^[a-f0-9]{64}$/;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const ensure=(condition,code)=>{if(!condition)throw Error(code);};
const absolute=value=>typeof value==='string'&&p.isAbsolute(value);
const completeDiagnostics=value=>value?.complete===true&&value.faults&&typeof value.faults==='object'&&!Array.isArray(value.faults)&&Object.keys(value.faults).length===0;
const isPrefix=(before,after)=>Array.isArray(before)&&Array.isArray(after)&&after.length>=before.length&&before.every((value,index)=>same(value,after[index]));
const isInside=(root,path)=>{const relative=p.relative(root,path);return relative===''||(!relative.startsWith('..\\')&&relative!=='..'&&!p.isAbsolute(relative));};

export function parseArgs(args){
 ensure(Array.isArray(args),'EXPLICIT_ARGUMENTS_REQUIRED');const found={};let audit=false;
 for(let i=0;i<args.length;i++){
  const key=args[i];if(key==='--audit'){ensure(!audit,'DUPLICATE_AUDIT');audit=true;continue;}
  ensure(['--config','--config-sha','--output'].includes(key)&&!(key in found)&&i+1<args.length,'EXPLICIT_CONFIG_SHA_OUTPUT_REQUIRED');
  found[key]=args[++i];
 }
 const options={configPath:found['--config'],configSha:found['--config-sha'],output:found['--output'],audit};validateOptions(options);return options;
}
function validateOptions(options){
 ensure(options&&absolute(options.configPath)&&absolute(options.output)&&typeof options.configSha==='string'&&SHA.test(options.configSha)&&(options.audit===undefined||typeof options.audit==='boolean'),'EXPLICIT_CONFIG_SHA_OUTPUT_REQUIRED');
}

// Preserve the evaluator's schema and measured pairs; closure defects cannot leave a green predicate.
export function combineAudit(closure,postquit,evaluation){
 const missingEvidence=[...new Set([...evaluation.missingEvidence,...closure.missingEvidence,...(postquit.residualsPresent?['POSTQUIT_RESIDUAL']:[])])];
 const complete=evaluation.coverage.complete===true&&closure.complete===true&&postquit.residualsPresent===false;
 return {...evaluation,coverage:{...evaluation.coverage,complete},missingEvidence,corePredicateObserved:complete&&evaluation.corePredicateObserved===true,GPassed:false,full:false,WB08:false,WB09:false};
}

function currentPostchecks(io,runRoot,receipt){
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 ensure(uuid.test(receipt?.workspaceId??'')&&Array.isArray(receipt?.terminalBatch?.items),'POSTQUIT_WORKSPACE_ID');
 const plain=(path,kind)=>{const info=io.lstatSync(path);ensure(!info.isSymbolicLink()&&(kind==='directory'?info.isDirectory():info.isFile()),'POSTQUIT_PLAIN_'+kind.toUpperCase());return info;};
 const internal=p.join(runRoot,'local','CaseRedactor','workspaces'),caseRoot=p.join(internal,receipt.workspaceId);
 for(const path of [runRoot,p.join(runRoot,'local'),p.join(runRoot,'local','CaseRedactor'),internal,caseRoot])plain(path,'directory');
 const list=path=>{plain(path,'directory');return {path,names:io.readdirSync(path)};};
 const sidecarRuntime=list(p.join(internal,'.sidecar-runtime')),mineruRuntime=list(p.join(internal,'.mineru-runtime')),audit=list(p.join(caseRoot,'04_审计与恢复')),routeRecords=[];
 for(const item of receipt.terminalBatch.items){
  if(!item.route)continue;ensure(uuid.test(item.route.routeJobId??''),'POSTQUIT_ROUTE_ID');
  const parent=p.join(caseRoot,'02_解析中间产物'),dir=p.join(parent,item.route.routeJobId),path=p.join(dir,'route.json');
  plain(parent,'directory');plain(dir,'directory');plain(path,'file');const raw=io.readFileSync(path);ensure(raw.length<=1024*1024,'POSTQUIT_ROUTE_SIZE');
  routeRecords.push({path,bytes:raw.length,rawSha256:hash(raw),rawBase64:raw.toString('base64'),record:JSON.parse(raw)});
 }
 return {complete:true,sidecarRuntime,mineruRuntime,audit,leaseNames:audit.names.filter(name=>name.startsWith('.path-lease')),routeRecords};
}

async function loadEvaluator(){
 // The only imported application code is this fixed, raw-pinned, pure evaluator.
 ensure(hash(fs.readFileSync(EXPECTED.evaluatorPath))===EXPECTED.evaluatorSha,'EVALUATOR_RAW_SHA');
 const module=await import(pathToFileURL(EXPECTED.evaluatorPath).href);
 ensure(hash(fs.readFileSync(EXPECTED.evaluatorPath))===EXPECTED.evaluatorSha&&typeof module.evaluate==='function','EVALUATOR_RAW_SHA');
 return module.evaluate;
}

export async function auditBatchResult(options,{io=fs}={}){
 validateOptions(options);const {configPath,configSha,output}=options;
 const missing=new Set(),verifiedPins=[],archives={};let config,runRoot,current;
 const need=(condition,code)=>{if(!condition)missing.add(code);return !!condition;};
 const attempt=(code,operation)=>{try{return operation();}catch(error){missing.add(code+(error.code?':'+error.code:''));return undefined;}};
 const raw=path=>{const info=io.lstatSync(path);ensure(info.isFile()&&!info.isSymbolicLink(),'PLAIN_FILE_REQUIRED');return io.readFileSync(path);};
 const json=(path,label)=>attempt(label,()=>JSON.parse(raw(path)));
 const readPinned=(name,path,pin)=>attempt('RAW_PIN:'+name,()=>{
  ensure(pin&&Number.isSafeInteger(pin.bytes)&&pin.bytes>=0&&SHA.test(pin.rawSha256??''),'PIN_SHAPE');
  const bytes=raw(path);ensure(bytes.length===pin.bytes&&hash(bytes)===pin.rawSha256,'RAW_PIN');
  verifiedPins.push({name,path,bytes:bytes.length,rawSha256:pin.rawSha256});return bytes;
 });
 const pinnedJson=(name,pin)=>{const bytes=readPinned(name,p.join(runRoot,name),pin);return bytes===undefined?undefined:attempt('JSON:'+name,()=>JSON.parse(bytes));};
 const configBytes=attempt('CONFIG_READ',()=>raw(configPath));
 if(configBytes&&need(hash(configBytes)===configSha,'CONFIG_RAW_SHA')){
  const parsed=attempt('CONFIG_JSON',()=>JSON.parse(configBytes));
  if(need(parsed!==null&&typeof parsed==='object'&&!Array.isArray(parsed),'CONFIG_JSON_SHAPE'))config=parsed;
 }
 if(config){
  need(config.schemaVersion===1&&config.scope===EXPECTED.scope&&config.sourceCommit===EXPECTED.sourceCommit,'CONFIG_BINDING');
  if(need(absolute(config.runRoot)&&absolute(config.attemptMarker),'CONFIG_ROOTS')){
   runRoot=config.runRoot;ensure(!isInside(runRoot,output),'OUTPUT_INSIDE_RAW_RUN');
   attempt('RUN_ROOT',()=>{const info=io.lstatSync(runRoot);ensure(info.isDirectory()&&!info.isSymbolicLink(),'RUN_ROOT_NOT_PLAIN');});
   archives.claim=json(config.attemptMarker,'CLAIM_READ');
   for(const name of ['admission.json','result.json','completion.json','exit.json','native-postflight.json'])archives[name]=json(p.join(runRoot,name),'READ:'+name);
   const result=archives['result.json'],claim=archives.claim,completion=archives['completion.json'];
   need(claim?.schemaVersion===1&&claim.attempt===1&&claim.configPath===configPath&&claim.configSha===configSha&&claim.sourceCommit===EXPECTED.sourceCommit&&claim.scope===EXPECTED.scope&&typeof claim.claimedAt==='string'&&Number.isFinite(Date.parse(claim.claimedAt)),'CLAIM_BINDING');
   need(result?.schemaVersion===1&&result.scope===EXPECTED.scope&&result.configSha===configSha&&result.sourceCommit===EXPECTED.sourceCommit,'RESULT_BINDING');
   need(result?.finished===true&&result.unsafeClosure===false&&Array.isArray(result.faults)&&result.faults.length===0&&result.captureComplete===true&&result.rawObserverComplete===true&&result.postchecksComplete===true,'RESULT_CLOSURE');
   need(archives['admission.json']?.schemaVersion===1&&archives['admission.json'].sourceCommit===EXPECTED.sourceCommit&&archives['admission.json'].status==='STATIC_ADMISSION_ONLY','ADMISSION_BINDING');
   const pins=result?.files;
   if(need(Array.isArray(pins),'RESULT_FILES')){
    const names=pins.map(pin=>pin?.name),known=names.every(name=>typeof name==='string'&&(FIXED.includes(name)||OBSERVER.test(name)));
    const observers=names.filter(name=>typeof name==='string'&&OBSERVER.test(name)),pids=[...new Set(observers.map(name=>name.match(OBSERVER)[1]))];
    need(known&&new Set(names).size===names.length&&FIXED.every(name=>names.filter(x=>x===name).length===1)&&pids.length===2&&observers.length===4&&pids.every(pid=>['stdout','stderr'].every(stream=>names.includes('observer-'+pid+'.'+stream+'.bin'))),'RESULT_FILES_EXACT');
    for(const pin of pins){
     if(typeof pin?.name!=='string'||!FIXED.includes(pin.name)&&!OBSERVER.test(pin.name))continue;
     const bytes=readPinned(pin.name,p.join(runRoot,pin.name),pin);
     if(bytes!==undefined&&pin.name.endsWith('.json'))archives[pin.name]=attempt('JSON:'+pin.name,()=>JSON.parse(bytes));
     if(bytes!==undefined&&pin.name==='window.png')need(bytes.length>0,'WINDOW_PNG_EMPTY');
    }
   }
   const quitPin=json(p.join(runRoot,'at-product-quit.sha256.json'),'READ:at-product-quit.sha256.json');
   const quit=archives.quit=pinnedJson('at-product-quit.json',quitPin);
   need(quit?.schemaVersion===1&&quit.stage==='will-quit'&&quit.configSha===configSha&&quit.sourceCommit===EXPECTED.sourceCommit,'QUIT_BINDING');
   need(quit?.productWindowClosed===true&&quit.unsafeClosure===false&&completeDiagnostics(quit.capture?.diagnostics),'QUIT_CLOSURE');
   need(completeDiagnostics(archives['capture.json']?.diagnostics),'INITIAL_CAPTURE_INCOMPLETE');
   need(isPrefix(archives['capture.json']?.events,quit?.capture?.events),'CAPTURE_PREFIX');
   need(isPrefix(archives['ipc.json'],quit?.ipc),'IPC_PREFIX');
   need(archives['registrations.json']?.policy===EXPECTED.policy,'REGISTRATIONS_POLICY');
   need(isPrefix(archives['registrations.json']?.items,quit?.registrations),'REGISTRATIONS_PREFIX');
   if(Array.isArray(quit?.capture?.events)&&quit.capture.events.every(event=>event&&typeof event==='object')){
    const spawns=quit.capture.events.filter(event=>event.kind==='spawn'),closes=quit.capture.events.filter(event=>event.kind==='host-close');
    need(spawns.length>0&&new Set(spawns.map(event=>event.transportId)).size===spawns.length&&spawns.length===closes.length&&spawns.every(spawn=>{
     const matches=closes.filter(event=>event.transportId===spawn.transportId&&event.role===spawn.role&&event.pid===spawn.pid);
     return matches.length===1&&matches[0].packet?.exitCode===0&&matches[0].packet.signal===null;
    }),'FINAL_NATIVE_CLOSE');
   }else need(false,'FINAL_CAPTURE_EVENTS');
   const exit=archives['exit.json'];need(exit?.exitCode===0&&exit.signal===null&&exit.error===null,'ELECTRON_EXIT');
   readPinned('electron.log',p.join(runRoot,'electron.log'),exit?.electronLog);
   const native=archives['native-postflight.json'];need(native?.complete===true&&native.error===null&&['','[]'].includes(native.raw),'NATIVE_POSTFLIGHT');
   const afterPin=json(p.join(runRoot,'postquit-checks.sha256.json'),'READ:postquit-checks.sha256.json');
   const after=archives.after=pinnedJson('postquit-checks.json',afterPin),receipt=archives['ui-receipt.json'];
   need(after?.schemaVersion===1&&after.stage==='electron-closed'&&after.configSha===configSha&&after.sourceCommit===EXPECTED.sourceCommit&&after.runRoot===runRoot&&after.workspaceId===receipt?.workspaceId,'POSTQUIT_BINDING');
   need(after?.error===null&&after.checks?.complete===true,'POSTQUIT_COMPLETE');
   current=attempt('POSTQUIT_CURRENT_READ',()=>currentPostchecks(io,runRoot,receipt));
   if(current)need(same(current,after?.checks),'POSTQUIT_CURRENT_MISMATCH');
   need(completion?.schemaVersion===1&&completion.complete===true&&Array.isArray(completion.missingEvidence)&&completion.missingEvidence.length===0,'COMPLETION_INCOMPLETE');
   need(same(completion?.quitArtifact,quitPin)&&same(completion?.postquitArtifact,afterPin),'COMPLETION_PINS');
  }
 }
 const checks=current??archives.after?.checks;
 const residuals={leaseNames:checks?.leaseNames??null,sidecarRuntime:checks?.sidecarRuntime?.names??null,mineruRuntime:checks?.mineruRuntime?.names??null};
 const residualsReadable=Object.values(residuals).every(Array.isArray);
 const postquit={residualsPresent:residualsReadable?Object.values(residuals).some(names=>names.length>0):null,residuals};
 if(runRoot){const completion=archives['completion.json'];need(residualsReadable,'POSTQUIT_RESIDUALS_UNREADABLE');need(completion?.postquitResidualsPresent===postquit.residualsPresent&&same(completion?.postquitResiduals,residuals),'COMPLETION_RESIDUALS');}
 const events=archives.quit?.capture?.events;
 const input={events,aclPackets:Array.isArray(events)?events.filter(event=>event?.kind==='observer-frame').map(event=>event.packet):undefined,uiReceipt:archives['ui-receipt.json'],bindings:{
  config,claim:archives.claim,admission:archives['admission.json'],captureDiagnostics:archives.quit?.capture?.diagnostics,
  result:archives['result.json'],registrations:{policy:archives['registrations.json']?.policy,items:archives.quit?.registrations},
  postchecks:archives['postchecks.json'],ipc:archives.quit?.ipc,uiEvents:archives['ui-events.json'],exit:archives['exit.json'],nativePostflight:archives['native-postflight.json']
 }};
 let evaluated;
 try{evaluated=(await loadEvaluator())(input);}catch(error){missing.add(error.message??'EVALUATOR_UNAVAILABLE');evaluated={schema:'wb08-batch-observation-evaluation-v1',diagnosticOnly:true,coverage:{complete:false},measurements:[],missingEvidence:['EVALUATOR_UNAVAILABLE'],corePredicateObserved:false};}
 const fileClosure={complete:missing.size===0,missingEvidence:[...missing],verifiedPins};
 const evaluation=combineAudit(fileClosure,postquit,evaluated);
 const report={schema:'wb08-batch-cold-audit-v1',diagnosticOnly:true,independentReview:false,provenance:{configPath,configSha,runRoot:runRoot??null,sourceCommit:EXPECTED.sourceCommit,evaluator:{path:EXPECTED.evaluatorPath,rawSha256:EXPECTED.evaluatorSha}},fileClosure,postquit,evaluation,corePredicateObserved:evaluation.corePredicateObserved,missingEvidence:evaluation.missingEvidence,GPassed:false,full:false,WB08:false,WB09:false};
 if(options.audit===true)io.writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 return report;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 auditBatchResult(parseArgs(process.argv.slice(2))).then(report=>{console.log(JSON.stringify(report));process.exitCode=report.fileClosure.complete&&report.corePredicateObserved?0:4;},error=>{console.error(error.message);process.exitCode=1;});
}

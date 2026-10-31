import childProcess from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {readFileSync,writeFileSync,readdirSync,lstatSync} from 'node:fs';
import {join,win32} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {createCapture} from './capture.mjs';
import {startAclRoots} from './acl-roots.mjs';
import {observeIpc,createRawObserverTee} from './passive-ipc.mjs';
import {driveUiFlow,checkUiReceipt,waitForUiResponse} from './ui-flow.mjs';
import {verifyPin,validateConfigShape} from './prepare-scene.mjs';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function captureWindow(window,timeoutMs=60000){return (await waitForUiResponse(()=>window.webContents.capturePage(),timeoutMs,'UI_CAPTURE_TIMEOUT')).toPNG();}
export function assembleUiReceipt(flow,selectionPaths,records){
 const requests=records.filter(x=>x.kind==='request'&&x.value?.action==='route-batch'),start=requests[0]?.value;
 const imported=records.find(x=>x.kind==='reply'&&x.action==='import-files'&&x.value?.ok)?.value?.imports?.documents??[];
 const batches=records.filter(x=>x.kind==='reply'&&['route-batch','route-batch-status'].includes(x.action)&&x.value?.ok&&x.value.parsingBatch).map(x=>x.value.parsingBatch);
 return {...flow,selectionPaths:[...selectionPaths],requestCount:requests.length,workspaceId:start?.workspaceId??null,batchId:start?.requestId??null,mode:start?.mode??null,submittedMaterialIds:start?.materialIds??[],productTimeoutMs:start?.timeoutMs??null,importedDocuments:imported,importMaterialIds:imported.map(x=>x.materialId),terminalBatch:batches.at(-1)??null};
}
// Only explicit Electron bootstrap calls this. Inert Node import never imports Electron.
export async function bootstrap(){
 const {app,dialog}=await import('electron');const configPath=process.env.WB08_OBS_CONFIG,configSha=process.env.WB08_OBS_CONFIG_SHA;
 if(!configPath||!configSha)throw Error('EXPLICIT_CONFIG_REQUIRED');
 const config=validateConfigShape(JSON.parse(verifyPin({path:configPath,rawSha256:configSha})));
 const attempt=JSON.parse(readFileSync(config.attemptMarker));if(attempt.configSha!==configSha||attempt.attempt!==1)throw Error('ATTEMPT_BINDING');
 const launch=JSON.parse(readFileSync(join(config.runRoot,'admission.json'))),selectionPaths=launch.selectionPaths;
 for(const [name,actual] of [['LOCALAPPDATA',join(config.runRoot,'local')],['APPDATA',join(config.runRoot,'roaming')],['TEMP',join(config.runRoot,'compiler-temp')],['TMP',join(config.runRoot,'compiler-temp')]])if(process.env[name]!==actual)throw Error('ISOLATION_ENV:'+name);
 app.setPath('userData',join(config.runRoot,'userdata'));app.setPath('sessionData',join(config.runRoot,'session'));
 const identity=JSON.parse(readFileSync(join(config.sourceRoot,'package.json'))),self=JSON.parse(readFileSync(new URL('./package.json',import.meta.url)));for(const key of ['name','version','productName'])if(identity[key]!==self[key])throw Error('DRIVER_IDENTITY');
 const capture=createCapture({nativePrograms:config.nativePrograms,clock:()=>process.hrtime.bigint()}),originalSpawn=childProcess.spawn,raw=createRawObserverTee(originalSpawn);
 const ipcRecords=[],uiEvents=[],faults=[],registrations=[],known=new Set();let bytes=0,closed=false,window,flow={},observer,loaded=false,finished=false;
 const retain=(target,value)=>{try{const copy=JSON.parse(JSON.stringify(value)),size=Buffer.byteLength(JSON.stringify(copy));if(bytes+size>64*1024*1024||ipcRecords.length+uiEvents.length>20000){if(!faults.includes('MAIN_TRACE_CAPACITY'))faults.push('MAIN_TRACE_CAPACITY');return;}bytes+=size;target.push({...copy,parentNs:process.hrtime.bigint().toString()});}catch{if(!faults.includes('MAIN_TRACE_SERIALIZATION'))faults.push('MAIN_TRACE_SERIALIZATION');}};
 const registerPrepared=events=>{for(const e of events){const key=e.role+'/'+e.jobId;if(e.kind==='stdout-frame'&&e.packet?.event==='prepared'&&!known.has(key)){known.add(key);registrations.push({role:e.role,jobId:e.jobId,sid:e.packet.sid,transportId:e.transportId,pid:e.pid,preparedSequence:e.sequence,parentPreparedNs:e.monotonicNs,registeredAtNs:process.hrtime.bigint().toString()});}}};
 // This adapter starts real observer processes using the original OS spawn; only their raw emit bytes are copied.
 observer=startAclRoots({roots:{ordinary:win32.normalize(config.aclRoots.ordinary),mineru:win32.normalize(config.aclRoots.mineru)},onPacket:(role,packet)=>capture.recordObserver(role,packet),onFault:f=>faults.push(f)}, {spawn:raw.spawn});
 try{await observer.ready;if(faults.length)throw Error('OBSERVER_NOT_READY');
 childProcess.spawn=capture.wrapSpawn(originalSpawn);syncBuiltinESMExports();
 app.on('browser-window-created',(_event,created)=>{if(window){faults.push('UNEXPECTED_WINDOW');return;}window=created;observeIpc(created.webContents.ipc,x=>retain(ipcRecords,x));created.webContents.once('did-finish-load',()=>{loaded=true;});created.on('closed',()=>{closed=true;});});
 const originalDialog=dialog.showOpenDialog;let createDialogs=0,materialDialogs=0;
 dialog.showOpenDialog=function(...args){const options=args.find(a=>a&&typeof a==='object'&&typeof a.title==='string');let paths;
  if(options?.title==='选择发布父目录（将新建 02_Agent脱敏材料）'&&++createDialogs===1)paths=[join(config.runRoot,'publish-parent')];
  else if(options?.title==='选择要安全导入的案件材料'&&++materialDialogs===1)paths=[...selectionPaths];
  else{retain(uiEvents,{kind:'unexpected-dialog',title:options?.title??null});return Reflect.apply(originalDialog,this,args);}
  retain(uiEvents,{kind:'file-dialog-selection',title:options.title,paths});return Promise.resolve({canceled:false,filePaths:paths});};
 await import(pathToFileURL(join(config.sourceRoot,'out/main/index.js')).href);
 const loadDeadline=Date.now()+60000;while(!loaded){if(closed||Date.now()>loadDeadline||faults.length)throw Error('PRODUCTION_WINDOW_NOT_READY');await pause(50);}
 flow=await driveUiFlow(window,{beforeParse(){if(faults.length||!capture.snapshot().diagnostics.complete||!raw.snapshot().complete)throw Error('OBSERVER_FAULT_BEFORE_CLICK');}},x=>retain(uiEvents,x));
 let lastPhaseSequence=0,checkpointInFlight=false;
 const deadline=Date.now()+1200000;
 for(;;){
  const snapshot=capture.snapshot();
  registerPrepared(snapshot.events);
  // Cold optional checkpoint, never on native hooks and never awaited. An outstanding pair is not overlapped.
  if(checkpointInFlight){const acknowledgements=snapshot.events.filter(e=>e.kind==='observer-frame'&&e.packet?.kind==='checkpoint'&&e.packet.label==='phase-'+lastPhaseSequence);if(new Set(acknowledgements.map(e=>e.role)).size===2)checkpointInFlight=false;}
  const phase=snapshot.events.filter(e=>e.kind==='stdout-frame'&&['prepared','exited','cleaned'].includes(e.packet?.event)).at(-1);
  if(phase&&phase.sequence>lastPhaseSequence&&!checkpointInFlight){lastPhaseSequence=phase.sequence;checkpointInFlight=observer.checkpoint('phase-'+lastPhaseSequence);}
  const receipt=assembleUiReceipt(flow,selectionPaths,ipcRecords),terminal=receipt.terminalBatch;
  if(terminal&&!['running','cancelling'].includes(terminal.state)){checkUiReceipt(receipt);finished=true;break;}
  if(closed||Date.now()>deadline)throw Error('UNSAFE_INCOMPLETE_CLOSURE');await pause(200);
 }
 }catch(error){faults.push({code:'DRIVER_FAILURE',message:String(error?.message??error),unsafeClosure:!finished});}
 try{await observer.stop();}catch(error){faults.push({code:'OBSERVER_STOP',message:String(error?.message??error)});}
 const uiReceipt=assembleUiReceipt(flow,selectionPaths,ipcRecords),snapshot=capture.snapshot(),rawSnapshot=raw.snapshot();registerPrepared(snapshot.events);
 let postchecks={complete:false};
 if(finished&&uiReceipt.workspaceId)try{postchecks=collectPostchecks(config,uiReceipt);}catch(error){faults.push({code:'POSTCHECK',message:error.message});}
 if(postchecks.complete!==true)faults.push({code:'POSTCHECK_INCOMPLETE'});
 // All persistence occurs after product terminal or explicit unsafe stop; no per-frame writes.
 const files=[];const save=(name,data)=>{const buffer=Buffer.isBuffer(data)?data:Buffer.from(JSON.stringify(data,null,2)+'\n');writeFileSync(join(config.runRoot,name),buffer,{flag:'wx'});files.push({name,bytes:buffer.length,rawSha256:createHash('sha256').update(buffer).digest('hex')});};
 for(const stream of rawSnapshot.streams){save('observer-'+stream.pid+'.stdout.bin',Buffer.from(stream.stdoutBase64,'base64'));save('observer-'+stream.pid+'.stderr.bin',Buffer.from(stream.stderrBase64,'base64'));}
 save('capture.json',snapshot);save('ipc.json',ipcRecords);save('ui-events.json',uiEvents);save('ui-receipt.json',uiReceipt);save('registrations.json',{policy:'all prepared jobs in captured event order; no duration-dependent selection',items:registrations});save('postchecks.json',postchecks);
 if(window&&!closed)try{save('window.png',await captureWindow(window));}catch(error){faults.push({code:'SCREENSHOT',message:error.message});}
 save('result.json',{schemaVersion:1,scope:config.scope,sourceCommit:config.sourceCommit,configSha,clock:{source:'process.hrtime.bigint',process:'electron-main'},finished,unsafeClosure:!finished,faults,captureComplete:snapshot.diagnostics.complete,rawObserverComplete:rawSnapshot.complete,postchecksComplete:postchecks.complete,files,GPassed:false,WB08:false,WB09:false});
 process.exitCode=finished&&!faults.length&&snapshot.diagnostics.complete&&rawSnapshot.complete&&postchecks.complete?0:4;
 app.once('will-quit',()=>{try{const finalCapture=capture.snapshot();registerPrepared(finalCapture.events);const bytes=Buffer.from(JSON.stringify({schemaVersion:1,stage:'will-quit',configSha,sourceCommit:config.sourceCommit,productWindowClosed:closed&&window?.isDestroyed()===true,capture:finalCapture,ipc:ipcRecords,registrations,unsafeClosure:!finished})+'\n');writeFileSync(join(config.runRoot,'at-product-quit.json'),bytes,{flag:'wx'});writeFileSync(join(config.runRoot,'at-product-quit.sha256.json'),JSON.stringify({bytes:bytes.length,rawSha256:createHash('sha256').update(bytes).digest('hex')})+'\n',{flag:'wx'});}catch(error){process.exitCode=4;console.error('Final quit evidence missing',error);}});
 // Product before-quit lifecycle owns cancellation/drain. Never app.exit/kill owned product processes.
 app.quit();
}
if(process.versions.electron&&process.type==='browser')bootstrap().catch(async error=>{console.error('WB08 bootstrap failed',error);process.exitCode=4;const {app}=await import('electron');app.quit();});

export function collectPostchecks(config,receipt){
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 if(!uuid.test(receipt.workspaceId??''))throw Error('POSTCHECK_WORKSPACE_ID');
 const internal=join(config.runRoot,'local','CaseRedactor','workspaces'),caseRoot=join(internal,receipt.workspaceId);
 const plain=path=>{const info=lstatSync(path);if(info.isSymbolicLink())throw Error('POSTCHECK_REPARSE');return info;};
 for(const path of [config.runRoot,join(config.runRoot,'local'),join(config.runRoot,'local','CaseRedactor'),internal,caseRoot])if(!plain(path).isDirectory())throw Error('POSTCHECK_DIRECTORY');
 const list=path=>{try{if(!plain(path).isDirectory())throw Error('POSTCHECK_DIRECTORY');return {path,names:readdirSync(path)};}catch(error){return {path,error:error.code??error.message};}};
 const sidecarRuntime=list(join(internal,'.sidecar-runtime')),mineruRuntime=list(join(internal,'.mineru-runtime')),audit=list(join(caseRoot,'04_审计与恢复')),routeRecords=[];
 for(const item of receipt.terminalBatch?.items??[]){if(!item.route)continue;const routeJobId=item.route.routeJobId;if(!uuid.test(routeJobId??''))throw Error('POSTCHECK_ROUTE_ID');
  const parent=join(caseRoot,'02_解析中间产物'),dir=join(parent,routeJobId),path=join(dir,'route.json');plain(parent);plain(dir);const info=plain(path);if(!info.isFile()||info.size>1024*1024)throw Error('POSTCHECK_ROUTE_FILE');const raw=readFileSync(path);
  routeRecords.push({path,bytes:raw.length,rawSha256:createHash('sha256').update(raw).digest('hex'),rawBase64:raw.toString('base64'),record:JSON.parse(raw)});
 }
 return {complete:!!audit.names&&!!sidecarRuntime.names&&!!mineruRuntime.names,sidecarRuntime,mineruRuntime,audit,leaseNames:audit.names?.filter(n=>n.startsWith('.path-lease'))??null,routeRecords};
}




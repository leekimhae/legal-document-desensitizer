import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {win32 as p} from 'node:path';
import {auditBatchResult,parseArgs,combineAudit} from './audit-batch-result.mjs';

const SOURCE='7b59e84c4de3c500e41376752c944cc3a1739638';
const POLICY='all prepared jobs in captured event order; no duration-dependent selection';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const pin=bytes=>({bytes:bytes.length,rawSha256:hash(bytes)});
// In-memory archives are deliberately incomplete timing evidence, never a real run receipt.
function fixture(){
 const root='E:\\audit-fixture',runRoot=p.join(root,'run'),configPath=p.join(root,'config.json'),output=p.join(root,'audit.json');
 const files=new Map(),directories=new Map(),writes=[];
 const put=(path,value)=>{files.set(path,Buffer.isBuffer(value)?Buffer.from(value):Buffer.from(JSON.stringify(value)));return files.get(path);};
 const putRun=(name,value)=>put(p.join(runRoot,name),value);
 const read=name=>JSON.parse(files.get(p.join(runRoot,name)).toString());
 const config={schemaVersion:1,scope:'WB08-BATCH-OBS-01',sourceCommit:SOURCE,sourceRoot:'E:\\source',runRoot,attemptMarker:p.join(root,'claim.json')};
 const configSha=hash(put(configPath,config));
 put(config.attemptMarker,{schemaVersion:1,attempt:1,scope:config.scope,sourceCommit:SOURCE,configPath,configSha,claimedAt:'2026-10-31T00:00:00Z'});
 putRun('admission.json',{schemaVersion:1,status:'STATIC_ADMISSION_ONLY',sourceCommit:SOURCE});
 const workspaceId='00000000-0000-4000-8000-000000000001';
 const internal=p.join(runRoot,'local','CaseRedactor','workspaces'),audit=p.join(internal,workspaceId,'04_审计与恢复');
 const ordinary=p.join(internal,'.sidecar-runtime'),mineru=p.join(internal,'.mineru-runtime');
 for(const path of [runRoot,p.join(runRoot,'local'),p.join(runRoot,'local','CaseRedactor'),internal,p.join(internal,workspaceId),audit,ordinary,mineru])directories.set(path,[]);
 const checks={complete:true,sidecarRuntime:{path:ordinary,names:[]},mineruRuntime:{path:mineru,names:[]},audit:{path:audit,names:[]},leaseNames:[],routeRecords:[]};
 const spawn={kind:'spawn',role:'ordinary',transportId:'native-1',pid:101,monotonicNs:'1',sequence:1};
 const closed={...spawn,kind:'host-close',monotonicNs:'2',sequence:2,packet:{exitCode:0,signal:null}};
 const initial={events:[spawn],diagnostics:{complete:true,faults:{}}};
 const ipc=[{kind:'request',parentNs:'1',value:{action:'route-batch'}}],registrations={policy:POLICY,items:[]};
 const ui={schemaVersion:1,workspaceId,terminalBatch:{items:[]}};
 for(const [name,value] of Object.entries({'capture.json':initial,'ipc.json':ipc,'ui-events.json':[],'ui-receipt.json':ui,'registrations.json':registrations,'postchecks.json':checks,'window.png':Buffer.from([137,80,78,71,13,10,26,10]),'observer-201.stdout.bin':Buffer.from('ordinary\n'),'observer-201.stderr.bin':Buffer.alloc(0),'observer-202.stdout.bin':Buffer.from('mineru\n'),'observer-202.stderr.bin':Buffer.alloc(0)}))putRun(name,value);
 const result={schemaVersion:1,scope:config.scope,sourceCommit:SOURCE,configSha,finished:true,unsafeClosure:false,faults:[],captureComplete:true,rawObserverComplete:true,postchecksComplete:true,clock:{source:'process.hrtime.bigint',process:'electron-main'},files:[...files].filter(([path])=>p.dirname(path)===runRoot).map(([path,bytes])=>({name:p.basename(path),...pin(bytes)})).filter(x=>x.name!=='admission.json'),GPassed:false,WB08:false,WB09:false};
 putRun('result.json',result);
 const quit={schemaVersion:1,stage:'will-quit',sourceCommit:SOURCE,configSha,productWindowClosed:true,unsafeClosure:false,capture:{events:[spawn,closed],diagnostics:{complete:true,faults:{}}},ipc:[...ipc,{kind:'reply',parentNs:'3',value:{ok:true}}],registrations:[]};
 const quitPin=pin(putRun('at-product-quit.json',quit));putRun('at-product-quit.sha256.json',quitPin);
 const after={schemaVersion:1,stage:'electron-closed',sourceCommit:SOURCE,configSha,runRoot,workspaceId,checks,error:null};
 const afterPin=pin(putRun('postquit-checks.json',after));putRun('postquit-checks.sha256.json',afterPin);
 putRun('completion.json',{schemaVersion:1,complete:true,missingEvidence:[],quitArtifact:quitPin,postquitArtifact:afterPin,postquitResidualsPresent:false,postquitResiduals:{leaseNames:[],sidecarRuntime:[],mineruRuntime:[]},GPassed:false,WB08:false,WB09:false});
 const log=putRun('electron.log',Buffer.from('diagnostic fixture\n'));putRun('exit.json',{exitCode:0,signal:null,error:null,electronLog:pin(log),GPassed:false,WB08:false,WB09:false});
 putRun('native-postflight.json',{raw:'[]',error:null,complete:true});
 const io={
  readFileSync(path){if(!files.has(path))throw Object.assign(Error('absent '+path),{code:'ENOENT'});return Buffer.from(files.get(path));},
  lstatSync(path){if(!files.has(path)&&!directories.has(path))throw Object.assign(Error('absent '+path),{code:'ENOENT'});return {isSymbolicLink:()=>false,isDirectory:()=>directories.has(path),isFile:()=>files.has(path)};},
  readdirSync(path){if(!directories.has(path))throw Object.assign(Error('absent directory'),{code:'ENOENT'});return [...directories.get(path)];},
  writeFileSync(path,bytes,options){assert.equal(options.flag,'wx');if(files.has(path))throw Object.assign(Error('already exists'),{code:'EEXIST'});writes.push(path);files.set(path,Buffer.from(bytes));}
 };
 const update=(name,change,{repin=false}={})=>{const value=read(name);change(value);const bytes=putRun(name,value);if(repin){const r=read('result.json'),entry=r.files.find(x=>x.name===name);Object.assign(entry,pin(bytes));putRun('result.json',r);}return value;};
 const repinQuit=()=>{const q=pin(files.get(p.join(runRoot,'at-product-quit.json')));putRun('at-product-quit.sha256.json',q);update('completion.json',x=>x.quitArtifact=q);};
 return {files,directories,writes,io,options:{configPath,configSha,output},runRoot,config,putRun,read,update,repinQuit,ordinary,audit};
}
const probe=async f=>auditBatchResult(f.options,{io:f.io});
const missing=(report,code)=>assert.ok(report.missingEvidence.some(x=>x.includes(code)),JSON.stringify(report.missingEvidence));

test('explicit CLI requires absolute config/output and SHA, with audit opt in only',()=>{
 const base=['--config','E:\\config.json','--config-sha','a'.repeat(64),'--output','E:\\audit.json'];
 assert.equal(parseArgs(base).audit,false);assert.equal(parseArgs([...base,'--audit']).audit,true);
 for(const args of [[],base.slice(0,4),[...base,'--retry'],[...base,'--audit','--audit'],['--config','relative',...base.slice(2)],['--config',base[1],'--config-sha','oops',...base.slice(4)]])assert.throws(()=>parseArgs(args));
});
test('valid raw closure remains read only and is distinct from missing timing coverage',async()=>{
 const f=fixture(),before=[...f.files].map(([name,bytes])=>[name,hash(bytes)]),r=await probe(f);
 assert.equal(r.fileClosure.complete,true,JSON.stringify(r.missingEvidence));assert.equal(r.evaluation.schema,'wb08-batch-observation-evaluation-v1');
 assert.equal(r.evaluation.coverage.capturedEvents,2);assert.equal(r.corePredicateObserved,false);assert.equal(r.independentReview,false);
 assert.deepEqual(f.writes,[]);assert.deepEqual([...f.files].map(([name,bytes])=>[name,hash(bytes)]),before);
 for(const k of ['GPassed','full','WB08','WB09'])assert.equal(r[k],false);
});
for(const name of ['capture.json','ipc.json','ui-events.json','ui-receipt.json','registrations.json','postchecks.json','observer-201.stdout.bin','observer-201.stderr.bin','window.png'])test('raw tampering fails closure: '+name,async()=>{
 const f=fixture();f.files.set(p.join(f.runRoot,name),Buffer.from('tampered'));const r=await probe(f);assert.equal(r.fileClosure.complete,false);missing(r,'RAW_PIN:'+name);
});
test('config raw hash is verified before following an alternate runRoot',async()=>{
 const f=fixture();f.files.set(f.options.configPath,Buffer.from(JSON.stringify({...f.config,runRoot:'E:\\other'})));const r=await probe(f);missing(r,'CONFIG_RAW_SHA');assert.equal(r.fileClosure.complete,false);
});
for(const name of ['at-product-quit.sha256.json','postquit-checks.sha256.json'])test('missing final independent pin fails: '+name,async()=>{
 const f=fixture();f.files.delete(p.join(f.runRoot,name));const r=await probe(f);assert.equal(r.fileClosure.complete,false);missing(r,name);
});
for(const [label,change] of [
 ['lost close tail',q=>q.capture.events.pop()],['changed capture prefix',q=>q.capture.events[0].pid=999],
 ['lost IPC tail',q=>q.ipc=[]],['changed IPC prefix',q=>q.ipc[0].parentNs='99'],['unsafe closure',q=>q.unsafeClosure=true]
])test('correctly repinned quit still fails '+label,async()=>{
 const f=fixture();f.update('at-product-quit.json',change);f.repinQuit();const r=await probe(f);assert.equal(r.fileClosure.complete,false);assert.equal(r.corePredicateObserved,false);
});
test('initial registrations cannot be shortened or changed at quit',async()=>{
 const f=fixture();f.update('registrations.json',r=>r.items.push({jobId:'prepared-before-snapshot'}),{repin:true});const r=await probe(f);missing(r,'REGISTRATIONS_PREFIX');
});
for(const [label,change] of [['failed exit',x=>x.exitCode=4],['signal exit',x=>x.signal='SIGTERM'],['launch error',x=>x.error='launch failed']])test(label+' cannot be relabeled as complete',async()=>{
 const f=fixture();f.update('exit.json',change);const r=await probe(f);assert.equal(r.fileClosure.complete,false);missing(r,'ELECTRON_EXIT');
});
test('electron log bytes must match exit.electronLog pin',async()=>{
 const f=fixture();f.files.set(p.join(f.runRoot,'electron.log'),Buffer.from('new log'));missing(await probe(f),'RAW_PIN:electron.log');
});
test('nonzero postquit residuals survive audit and invalidate coverage even if initial postchecks are empty',async()=>{
 const f=fixture();f.directories.set(f.ordinary,['remaining-job.json']);f.directories.set(f.audit,['.path-lease-leftover.json']);
 const after=f.update('postquit-checks.json',x=>{x.checks.sidecarRuntime.names=['remaining-job.json'];x.checks.audit.names=['.path-lease-leftover.json'];x.checks.leaseNames=['.path-lease-leftover.json'];});
 const ap=pin(f.files.get(p.join(f.runRoot,'postquit-checks.json')));f.putRun('postquit-checks.sha256.json',ap);
 f.update('completion.json',x=>{x.postquitArtifact=ap;x.postquitResidualsPresent=true;x.postquitResiduals={leaseNames:after.checks.leaseNames,sidecarRuntime:after.checks.sidecarRuntime.names,mineruRuntime:[]};});
 const before=[...f.files].map(([name,bytes])=>[name,hash(bytes)]),r=await probe(f);
 assert.equal(r.postquit.residualsPresent,true);assert.deepEqual(r.postquit.residuals.sidecarRuntime,['remaining-job.json']);missing(r,'POSTQUIT_RESIDUAL');assert.equal(r.evaluation.coverage.complete,false);assert.equal(r.evaluation.corePredicateObserved,false);
 assert.deepEqual([...f.files].map(([name,bytes])=>[name,hash(bytes)]),before);
});
test('closure/residual gates override an otherwise satisfied timing predicate',()=>{
 const evaluation={schema:'wb08-batch-observation-evaluation-v1',coverage:{complete:true},measurements:[{predicateObserved:true}],missingEvidence:[],corePredicateObserved:true,GPassed:false,full:false,WB08:false,WB09:false};
 for(const [closure,postquit] of [[{complete:false,missingEvidence:['RAW_PIN:window.png']},{residualsPresent:false}],[{complete:true,missingEvidence:[]},{residualsPresent:true}]]){
  const before=JSON.stringify(evaluation),r=combineAudit(closure,postquit,evaluation);assert.equal(r.coverage.complete,false);assert.equal(r.corePredicateObserved,false);assert.equal(JSON.stringify(evaluation),before);
 }
});
test('changed current postquit directory cannot borrow an earlier empty snapshot',async()=>{
 const f=fixture();f.directories.set(f.ordinary,['new-residual.json']);const r=await probe(f);missing(r,'POSTQUIT_CURRENT_MISMATCH');assert.equal(r.corePredicateObserved,false);
});
test('result pins must include every fixed file and exactly two paired observer stdout/stderr streams',async()=>{
 for(const change of [r=>r.files=r.files.filter(x=>x.name!=='window.png'),r=>r.files=r.files.filter(x=>!x.name.startsWith('observer-201.')),r=>r.files.push(r.files[0]),r=>r.files.push({name:'../escape',bytes:1,rawSha256:'a'.repeat(64)})]){
  const f=fixture();f.update('result.json',change);assert.equal((await probe(f)).fileClosure.complete,false);
 }
});
test('policy/source/config/claim/completion bindings are enforced independently of pure timing evaluation',async()=>{
 for(const [name,change,repin] of [['registrations.json',x=>x.policy='pick the longest pair',true],['result.json',x=>x.sourceCommit='other',false],['completion.json',x=>x.complete=false,false],['at-product-quit.json',x=>x.configSha='f'.repeat(64),false]]){
  const f=fixture();f.update(name,change,{repin});if(name==='at-product-quit.json')f.repinQuit();assert.equal((await probe(f)).fileClosure.complete,false);
 }
 const f=fixture();f.files.set(f.config.attemptMarker,Buffer.from(JSON.stringify({configSha:'f'.repeat(64)})));assert.equal((await probe(f)).fileClosure.complete,false);
});
test('only explicit audit writes one new file; collision preserves existing audit',async()=>{
 const f=fixture();await probe(f);assert.equal(f.writes.length,0);
 const r=await auditBatchResult({...f.options,audit:true},{io:f.io});assert.deepEqual(f.writes,[f.options.output]);assert.equal(JSON.parse(f.files.get(f.options.output)).schema,r.schema);
 const first=Buffer.from(f.files.get(f.options.output));await assert.rejects(auditBatchResult({...f.options,audit:true},{io:f.io}),{code:'EEXIST'});assert.deepEqual(f.files.get(f.options.output),first);
});
test('audit output is never allowed inside the raw runRoot',async()=>{
 const f=fixture();await assert.rejects(auditBatchResult({...f.options,output:p.join(f.runRoot,'new-audit.json'),audit:true},{io:f.io}),/OUTPUT_INSIDE_RAW_RUN/);assert.equal(f.writes.length,0);
});
for(const [label,change] of [['events object',q=>q.capture.events={}],['null event',q=>q.capture.events.push(null)],['faults array',q=>q.capture.diagnostics.faults=[]]])test('malformed final '+label+' is reported as missing evidence without throwing',async()=>{
 const f=fixture();f.update('at-product-quit.json',change);f.repinQuit();const r=await probe(f);assert.equal(r.fileClosure.complete,false);assert.equal(r.corePredicateObserved,false);
});
test('raw-pinned malformed config paths fail closed without following them',async()=>{
 const f=fixture(),bytes=Buffer.from(JSON.stringify({...f.config,runRoot:42}));f.files.set(f.options.configPath,bytes);f.options.configSha=hash(bytes);const r=await probe(f);missing(r,'CONFIG_ROOTS');assert.equal(r.fileClosure.complete,false);
});
for(const value of [null,false,0])test('raw-pinned config '+JSON.stringify(value)+' cannot be an empty successful closure',async()=>{
 const f=fixture(),bytes=Buffer.from(JSON.stringify(value));f.files.set(f.options.configPath,bytes);f.options.configSha=hash(bytes);const r=await probe(f);assert.equal(r.fileClosure.complete,false);missing(r,'CONFIG_JSON_SHAPE');
});

// Protocol data follows the independent pure evaluator's documented synthetic fixture;
// all frames, ACL bytes and archives below are generated in memory, without Native or models.
function withCompleteProtocol(f){
 const MATERIALS=[['synthetic-small-scan.pdf',46383,'120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828'],['txt-utf8.txt',116,'0a209987c85512318bb549a2a211e649588d853cb2a3202186ebff67344786ff'],['UI-标题首段同文.txt',49,'71216daf4460e3a7e987a23c6968ecefbbe9bfadd213cb8e5b3bc265b1943907'],['UI-真实标题与重复.txt',75,'f6cf44b2a4221d7453930acf6d40980eb68b79abe527138ae05c163db1284266']];
 const sid=n=>'S-1-15-2-'+n,workspaceId=f.read('ui-receipt.json').workspaceId,roots={ordinary:'E:\\ordinary',mineru:'E:\\mineru'},events=[],sequences={ordinary:0,mineru:0};
 function dacl(sids=[]){
  const aces=sids.map((sid,index)=>{const sub=Number(sid.split('-').at(-1)),raw=Buffer.alloc(24);raw.writeUInt16LE(24,2);raw.writeInt32LE(1,4);raw[8]=1;raw[9]=2;raw.writeUIntBE(15,10,6);raw.writeUInt32LE(2,16);raw.writeUInt32LE(sub,20);return {index,aceType:0,aceFlags:0,sid,accessMask:1,rawBase64:raw.toString('base64')};});
  const raw=Buffer.concat([Buffer.alloc(8),...aces.map(ace=>Buffer.from(ace.rawBase64,'base64'))]);raw[0]=2;raw.writeUInt16LE(raw.length,2);raw.writeUInt16LE(aces.length,4);
  return {daclBase64:raw.toString('base64'),daclSha256:hash(raw),daclSddl:'D:',daclPresent:true,daclNull:false,aces};
 }
 const add=(ms,kind,role,packet={},identity={})=>{const event={monotonicNs:String(BigInt(ms)*1000000n),kind,role,packet,...identity};if(packet.jobId)event.jobId=packet.jobId;events.push(event);return event;};
 const obs=(ms,role,kind,sids=[])=>add(ms,'observer-frame',role,{schema:'acl-roots-v1',role,root:roots[role],kind,sequence:++sequences[role],...(kind==='ready'?{baselineSequence:1}:dacl(sids))},{transportId:'observer-'+role,pid:null});
 for(const role of ['ordinary','mineru']){obs(1,role,'baseline');obs(2,role,'ready');}
 const docs=MATERIALS.map(([name,bytes,sha256],i)=>({materialId:'mat-'+i,name,bytes,sha256,extension:i?'.txt':'.pdf'}));
 const jobs=[{role:'ordinary',id:'o0',mat:0,start:10,prepared:20,exit:100,cleanup:110,cleaned:40110},{role:'ordinary',id:'o1',mat:1,start:12,prepared:22,exit:50,cleanup:51,cleaned:60},{role:'ordinary',id:'o2',mat:2,start:14,prepared:24,exit:52,cleanup:53,cleaned:62},{role:'ordinary',id:'o3',mat:3,start:16,prepared:26,exit:54,cleanup:55,cleaned:64},{role:'mineru',id:'m0',mat:0,start:90,prepared:200,exit:300,cleanup:301,cleaned:400}];
 jobs.forEach((job,index)=>{
  const {role,id}=job,identity={transportId:'native-'+id,pid:101+index};
  const cmd=(ms,type,rest={})=>{const call=add(ms,'stdin-write-call',role,{byteLength:100},identity),returned=add(ms+1,'stdin-write-return',role,{returnValue:true},identity),accepted=add(ms+2,'command-accepted',role,{protocolVersion:1,type,jobId:id,...rest},identity);returned.ref=call;accepted.ref=call;};
  add(job.start-1,'spawn',role,{},identity);cmd(job.start,'host.prepare');add(job.prepared,'stdout-frame',role,{type:'host',event:'prepared',jobId:id,sid:sid(index+1)},identity);
  cmd(job.prepared+3,'request',{requestId:'req-'+id,caseId:workspaceId,method:id==='o0'?'document.pdf-sample':role==='mineru'?'mineru.ocr':'document.convert',params:{inputPath:'E:\\case\\'+docs[job.mat].name,sourceSha256:docs[job.mat].sha256}});
  add(job.exit-2,'stdout-frame',role,{type:'result',jobId:id,requestId:'req-'+id,caseId:workspaceId,result:{sourceSha256:docs[job.mat].sha256}},identity);
  add(job.exit,'stdout-frame',role,{type:'host',event:'exited',jobId:id,treeReaped:true,exitCode:0},identity);cmd(job.cleanup,'host.cleanup');
  add(job.cleaned,'stdout-frame',role,{type:'host',event:'cleaned',jobId:id,runtimeAclRemoved:true,profileDeleted:true},identity);add(job.cleaned+1,'host-close',role,{exitCode:0,signal:null},identity);
 });
 obs(19,'ordinary','notification',[sid(1),sid(2),sid(3),sid(4)]);obs(95,'mineru','notification',[sid(5)]);obs(40200,'ordinary','stopped');obs(40200,'mineru','stopped');
 events.sort((a,b)=>BigInt(a.monotonicNs)<BigInt(b.monotonicNs)?-1:BigInt(a.monotonicNs)>BigInt(b.monotonicNs)?1:0);events.forEach((event,i)=>event.sequence=i+1);for(const event of events)if(event.ref){event.writeCallSequence=event.ref.sequence;delete event.ref;}
 const order=['mat-2','mat-0','mat-3','mat-1'],terminalBatch={batchId:'batch',workspaceId,state:'completed',items:order.map(materialId=>({materialId,state:'succeeded',route:{workspaceId,materialId,mode:'auto',status:'succeeded',routeJobId:'00000000-0000-4000-8000-00000000000'+(Number(materialId.at(-1))+2),attempts:[{jobId:materialId==='mat-0'?'m0':'o'+materialId.at(-1),engine:materialId==='mat-0'?'mineru':'markitdown',engineVersion:materialId==='mat-0'?'3.4.5':'0.1.7',status:'succeeded'}]}}))};
 const ui={schemaVersion:1,clickCount:1,requestCount:1,readyBeforeClick:true,domMaterialIds:order,importDom:docs,recognitionDom:order.map(id=>docs.find(doc=>doc.materialId===id)),selectionPaths:docs.map(doc=>'E:\\inputs\\'+doc.name),workspaceId,batchId:'batch',mode:'auto',submittedMaterialIds:order,productTimeoutMs:840000,importedDocuments:docs,importMaterialIds:docs.map(doc=>doc.materialId),terminalBatch};
 const post=f.read('postchecks.json'),caseRoot=p.join(f.runRoot,'local','CaseRedactor','workspaces',workspaceId),parent=p.join(caseRoot,'02_解析中间产物');f.directories.set(parent,[]);
 post.routeRecords=terminalBatch.items.map(item=>{const record={...item.route,sourceSha256:docs.find(doc=>doc.materialId===item.materialId).sha256},dir=p.join(parent,item.route.routeJobId),path=p.join(dir,'route.json'),raw=Buffer.from(JSON.stringify(record));f.directories.set(dir,[]);f.files.set(path,raw);return {path,...pin(raw),rawBase64:raw.toString('base64'),record};});
 Object.assign(f.config,{sourceRoot:'E:\\scene',aclRoots:roots,runtimeReceipt:{path:'E:\\runtime.json',rawSha256:'a'.repeat(64)},buildReceipt:{path:'E:\\build.json',rawSha256:'b'.repeat(64)}});
 const configBytes=Buffer.from(JSON.stringify(f.config));f.files.set(f.options.configPath,configBytes);f.options.configSha=hash(configBytes);
 const claim=JSON.parse(f.files.get(f.config.attemptMarker));claim.configSha=f.options.configSha;f.files.set(f.config.attemptMarker,Buffer.from(JSON.stringify(claim)));
 f.putRun('admission.json',{schemaVersion:1,status:'STATIC_ADMISSION_ONLY',sourceCommit:SOURCE,selectionPaths:ui.selectionPaths,materials:MATERIALS.map(([name,bytes,rawSha256])=>({name,bytes,rawSha256,path:'E:\\original\\'+name})),runtimeReceipt:{status:'RUNTIME_INPUTS_FULL_RAW_VERIFIED_FOR_DIAGNOSTIC_ONLY',sourceCommit:SOURCE,targetRoot:f.config.sourceRoot,files:30144,bytes:6120074386,pins99:99},buildReceipt:{status:'SOURCE_NATIVE_AND_PRODUCTION_BUILT_FOR_DIAGNOSTIC_ONLY',sourceCommit:SOURCE,sourceRoot:f.config.sourceRoot,nativeExitCode:0,productionExitCode:0}});
 const ipc=[{kind:'reply',action:'import-files',parentNs:'3200000',value:{ok:true,imports:{documents:docs}}},{kind:'request',parentNs:'5000000',value:{action:'route-batch',workspaceId,requestId:'batch',mode:'auto',materialIds:order,timeoutMs:840000}},{kind:'reply',action:'route-batch-status',parentNs:'45000000000',value:{ok:true,parsingBatch:terminalBatch}}];
 const uiEvents=[{kind:'file-dialog-selection',title:'选择要安全导入的案件材料',paths:ui.selectionPaths,parentNs:'3000000'},{kind:'import-dom',rows:docs,parentNs:'3500000'},{kind:'ready-before-click',parentNs:'4000000',snapshot:{parseEnabled:true,recognitionBusy:false,recognitionRows:ui.recognitionDom}},{kind:'ui-click',action:'parse-pending',parentNs:'5000000'}];
 const registrations={policy:POLICY,items:events.filter(event=>event.packet?.event==='prepared').map(event=>({role:event.role,jobId:event.jobId,sid:event.packet.sid,transportId:event.transportId,pid:event.pid,preparedSequence:event.sequence,parentPreparedNs:event.monotonicNs,registeredAtNs:'50000000000'}))},capture={events,diagnostics:{complete:true,faults:{}}};
 for(const [name,value] of Object.entries({'capture.json':capture,'ipc.json':ipc,'ui-events.json':uiEvents,'ui-receipt.json':ui,'registrations.json':registrations,'postchecks.json':post}))f.putRun(name,value);
 f.update('result.json',result=>{result.configSha=f.options.configSha;result.files=result.files.map(entry=>({name:entry.name,...pin(f.files.get(p.join(f.runRoot,entry.name)))}));});
 f.update('at-product-quit.json',quit=>{quit.configSha=f.options.configSha;quit.capture=capture;quit.ipc=ipc;quit.registrations=registrations.items;});f.repinQuit();
 f.update('postquit-checks.json',after=>{after.configSha=f.options.configSha;after.checks=post;});const afterPin=pin(f.files.get(p.join(f.runRoot,'postquit-checks.json')));f.putRun('postquit-checks.sha256.json',afterPin);f.update('completion.json',completion=>completion.postquitArtifact=afterPin);
 return f;
}
test('complete synthetic protocol reaches the unchanged evaluator and measures both parent intervals without promoting G',async()=>{
 const f=withCompleteProtocol(fixture()),before=[...f.files].map(([name,bytes])=>[name,hash(bytes)]),r=await probe(f);
 assert.equal(r.fileClosure.complete,true,JSON.stringify(r.missingEvidence));assert.equal(r.evaluation.coverage.complete,true,JSON.stringify(r.missingEvidence));assert.equal(r.corePredicateObserved,true,JSON.stringify(r.missingEvidence));
 const pair=r.evaluation.measurements.find(row=>row.ordinaryJobId==='o0');assert.equal(pair.exitToCleanedMs,40010);assert.equal(pair.cleanupSendToCleanedMs,40000);assert.equal(pair.conjunction,true);assert.equal(pair.firstAceBeforeCleanup,true);
 for(const gate of ['GPassed','full','WB08','WB09'])assert.equal(r[gate],false);assert.deepEqual([...f.files].map(([name,bytes])=>[name,hash(bytes)]),before);
});

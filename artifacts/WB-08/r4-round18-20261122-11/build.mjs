import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {run,task,networkTask,guestRoot,networkRoot,outputRoot,lock10,steps,budgets} from './plan.mjs';
import {compose,derivedHost,prior,root,repo,priorRun10,releaseProtection,guestProtection,protectedAbsentRoots,candidate,pin,sha,read,json} from './assemble.mjs';
import {hostProtection as previousHost,auditCloseout as previousAudit} from '../r4-round18-20261122-10/build.mjs';
import {snapshotTrees} from '../p3-readiness-verify-20261120/local-tools/prepare.mjs';
const local=n=>path.join(root,n);
const b=f=>fs.readFileSync(f);
const same=(x,y)=>assert.deepEqual(x,y);
export function hostProtection(){
 const prev=previousHost();
 const current=snapshotTrees([priorRun10]);
 const relative=file=>path.relative(priorRun10,file).replaceAll('\\','/');
 const rows=current.files.map(x=>[relative(x.path),x.bytes,x.sha256]).sort((a,b)=>a[0].localeCompare(b[0],'en'));
 return {roots:prev.roots+1,files:prev.files+rows.length,directories:prev.directories+current.directories.length,
  flatEvidenceFiles:prev.flatEvidenceFiles,sha256:sha(json([prev.sha256,rows,current.directories.map(x=>relative(x.path)).sort()])),
  identitySha256:sha(json([prev.identitySha256,current]))};
}
export function auditCloseout(){
 const previous=previousAudit();
 const archived=name=>path.join(priorRun10,name);
 const key=path.relative(repo,priorRun10).replaceAll('\\','/');
 const location='execution-verification.json';
 const committed=execFileSync('git',['show',lock10+':'+key+'/'+location],{cwd:repo,maxBuffer:48*1024*1024});
 same(committed,b(archived(location)));
 const run10=read(archived(location));
 same(run10.overall,'STOPPED_AT_B02_PARSE_UNCLASSIFIED_EXCEPTION');
 same([run10.main.dispatches,run10.main.starts,run10.network.dispatches],[1,1,1]);
 same([run10.main.closeStatus,run10.main.manualCloseConfirmationPending],['CLOSED',false]);
 same([run10.main.fault.stage,run10.main.fault.phase,run10.main.fault.code],['parse','UNKNOWN','R18_UNCLASSIFIED_EXCEPTION']);
 same(run10.completed,['start','create','import','verify-import']);
 same([run10.checkpoints.B01,run10.checkpoints.B02],['PASS','PARSE_STOPPED']);
 same(run10.import,{selected:6,verified:6,receiptCount:1,allSourceReceiptStoredMatch:true});
 same([run10.parse.requestSequence,run10.parse.activationIntentRecorded,run10.parse.intendedActivations,run10.parse.intentToExitMs,
       run10.parse.response,run10.parse.navigationReceipt,run10.parse.ocrVerified],[5,true,1,681,false,false,false]);
 same(run10.network.status,'R18_OFFLINE_CONTEXT_PASS');
 same([run10.protection.host,run10.protection.guest,run10.protection.flatEvidence],['MATCH','MATCH','MATCH']);
 for(const [name,digest] of Object.entries(run10.evidence)){
  assert(!path.isAbsolute(name) && !name.split('/').includes('..'));
  same(sha(b(archived(name))),digest);
 }
 const manifest10=read(archived('manifest.json'));
 same(sha(b(archived('manifest.json'))),run10.manifestSha256);
 for(const branch of ['main','network']){
  const record=run10[branch],dir='state/'+branch+'/';
  same([record.remaining,record.forceUsed],[false,false]);
  same(record.task,branch==='main'?manifest10.task:manifest10.networkTask);
  const xmlSha256=sha(b(archived(dir+'task.xml')));
  same(run10.evidence[dir+'task.xml'],xmlSha256);
  same(record.xmlSha256,xmlSha256);
  same(read(archived(dir+'cleanup.json')),{task:record.task,remaining:false,forceUsed:false,xmlSha256});
 }
 const terminal=read(archived('state/main/result.json')),product=read(archived('state/main/guest-product-bound.json'));
 same(terminal.run,run10.run);same(terminal.fault,run10.main.fault);same(terminal.protectionUnchanged,true);
 same(terminal.closes.length,1);
 const close=terminal.closes[0],exit=close.exitProof;
 same([close.status,close.closeCalls,close.normalCloseRequested,close.forceUsed,close.remainingChecked],['CLOSED',1,true,false,true]);
 same(close.remaining,[]);same(exit,run10.main.exitProof);
 assert(exit.checked&&exit.exited&&exit.source==='GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE');
 same(exit.pid,product.mainPid);same(exit.startedUtc,product.startedUtc);
 assert(Date.parse(exit.exitUtc)>Date.parse(exit.startedUtc));
 const readback=read(archived('state/main/administrative-readback.json'));
 same([readback.guestRootPresent,readback.outputRootPresent],[true,true]);
 same(readback.launchDirectories,['launch-start']);
 assert(readback.files.some(row=>row.name==='step02-activation-intent.json'));
 assert(readback.files.every(row=>!['response-5.json','step02-navigation.json','request-6.json'].includes(row.name)));
 const intent=read(archived('state/main/guest-step02-activation-intent.json'));
 same(intent.workspaceId,run10.preCreate.workspaceId);same([intent.intendedActivations,intent.materialIds.length],[1,6]);
 for(const p of [manifest10.guestRoot,manifest10.networkRoot,manifest10.outputRoot]){
  assert(guestProtection.additionalRoots.includes(p)&&!protectedAbsentRoots.includes(p));
 }
 return {...previous,run10:{commit:lock10,remaining:false,networkRemaining:false,starts:1,closeStatus:'CLOSED',
  sameProcessExitVerified:true,xmlSha256:run10.main.xmlSha256,evidenceBindings:Object.keys(run10.evidence).length}};
}
let activeBindings;
export function makeBindings(){assert(activeBindings);return activeBindings;}
export async function prepareDeployment({lock=false}={}){
 const closeout=auditCloseout(), generated=derivedHost();
 if(lock){assert(!execFileSync('git',['ls-files','--',path.relative(repo,local('manifest.json'))],{cwd:repo,encoding:'utf8'}).trim(),'R18_LOCK_ALREADY_TRACKED');}
 for(const [file,data] of compose())generated.set('payload/runner/'+file,data);
 for(const [file,data] of generated){
  if(lock){assert(!fs.existsSync(local('state'))&&!fs.existsSync(local('authorization.json')));fs.mkdirSync(path.dirname(local(file)),{recursive:true});if(!fs.existsSync(local(file))||!b(local(file)).equals(data))fs.writeFileSync(local(file),data);}
  assert(b(local(file)).equals(data),'closure drift '+file);
 }
 const {taskCommand,quote}=await import('./local-tools/common.mjs');
 const configSha=sha(generated.get('payload/runner/runner-config.json'));
 activeBindings={net:taskCommand(networkTask,networkRoot,'probe.ps1',sha(generated.get('payload/network/probe.ps1'))),
  main:taskCommand(task,guestRoot,'runner.ps1',sha(generated.get('payload/runner/runner.ps1')),' -Root '+quote(guestRoot)+' -ConfigSha '+quote(configSha))};
 for(const subtree of ['payload','auditors','local-tools']){
  const names=snapshotTrees([local(subtree)]).files.map(x=>path.relative(root,x.path).split(path.sep).join('/')).sort();
  same(names,[...generated.keys()].filter(k=>k.startsWith(subtree+'/')).sort());
 }
 const parents=['formal-prerequisites.md','business-remaining.md'];
 const receipt=hostProtection();
 const {identitySha256,...stable}=receipt;
 const g=guestProtection;
 const paths=[...g.directories,...g.files,...prior.installPins].map(x=>x.path).concat(g.additionalRoots,protectedAbsentRoots);
 same(new Set(paths.map(p=>p.toLowerCase())).size,paths.length);
 const counts={additionalRoots:g.additionalRoots.length,protectionPaths:paths.length,flatEvidenceFiles:g.flatEvidenceFiles.length,absentPaths:protectedAbsentRoots.length};
 const files={};
 for(const [name,data] of generated)files[name]=pin(data);
 for(const name of fs.readdirSync(local('src')))files['src/'+name]=pin(b(local('src/'+name)));
 files['inputs/materials/positive/06-全新两页扫描-合成.pdf']=pin(b(local('inputs/materials/positive/06-全新两页扫描-合成.pdf')));
 for(const name of ['assemble.mjs','plan.mjs','build.mjs','driver.mjs','checks.mjs','src/runner.ps1','src/materials.py','inputs/truth/scan.json','inputs/truth/page-1.png','inputs/truth/page-2.png']) files[name]=pin(b(local(name)));
 files['verify-preparation.mjs']=pin(b(local('verify-preparation.mjs')));
 const imports=new Set();
 function track(file){
  if(imports.has(file))return;imports.add(file);
  const data=b(file);
  for(const match of data.toString().matchAll(/^(?:import|export)\s+(?:[\w{},*\s]+?\sfrom\s+)?['"](\.[^'"]+)['"]/gm)){
   const next=path.resolve(path.dirname(file),match[1]);assert(next.startsWith(repo+path.sep));track(next);
  }
 }
 for(const name of generated.keys())if(name.endsWith('.mjs'))track(local(name));
 track(local('driver.mjs'));track(local('build.mjs'));
 const productSources={};for(const file of [...imports].sort())if(!file.startsWith(root))productSources[path.relative(repo,file).replaceAll('\\','/')]=sha(b(file));
 productSources['pnpm-lock.yaml']=sha(b(path.join(repo,'pnpm-lock.yaml')));
 const manifest={run,task,networkTask,guestRoot,networkRoot,outputRoot,install:candidate.install,candidate,admission:Object.fromEntries(parents.map(x=>[x,sha(b(path.resolve(root,'../final-closeout-20261112',x)))])),
  archive:closeout,configSha,bindings:Object.fromEntries(Object.entries(activeBindings).map(([k,v])=>[k,sha(v.script)])),businessSteps:steps,budgets,
  protection:{host:stable,guest:counts},releaseProtection,files,productSources};
 const data=json(manifest),manifestSha256=sha(data);
 if(lock){for(const [f,d] of [['manifest.json',data],['manifest.sha256',Buffer.from(manifestSha256+'\n')]]){
  fs.writeFileSync(local(f),d);}}
 assert(b(local('manifest.json')).equals(data));same(b(local('manifest.sha256')).toString().trim(),manifestSha256);
 return {manifest,manifestSha256,vmActions:0};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const mode=process.argv[2];assert(['lock','preflight','audit-inputs'].includes(mode));
 const {manifest,manifestSha256,vmActions}=await prepareDeployment({lock:mode==='lock'});
 console.log(JSON.stringify({run,task,networkTask,manifestSha256,protection:manifest.protection,archive:manifest.archive,vmActions}));
}

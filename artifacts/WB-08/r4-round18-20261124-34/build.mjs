import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {run,task,networkTask,guestRoot,networkRoot,outputRoot,outputName,lock33,steps,budgets,timing} from './plan.mjs';
import {compose,derivedHost,root,repo,priorRun33,installPins,releaseProtection,
 guestProtection,protectedAbsentRoots,candidate,pin,sha,read,json} from './assemble.mjs';
import {assertCurrentRunnerScripts,verifyRunnerEntry} from './entry-check.mjs';
import {scanFixture} from './scan-fixture.mjs';
import {hostProtection as previousHost,auditCloseout as previousAudit} from '../r4-round18-20261124-33/build.mjs';
import {snapshotTrees} from '../p3-readiness-verify-20261120/local-tools/prepare.mjs';
const local=n=>path.join(root,n);
const b=f=>fs.readFileSync(f);
const same=(x,y)=>assert.deepEqual(x,y);
export function hostProtection(){
 const prev=previousHost();
 const current=snapshotTrees([priorRun33]);
 const relative=file=>path.relative(repo,file).replaceAll('\\','/');
 const rows=current.files.map(x=>[relative(x.path),x.bytes,x.sha256]).sort((a,b)=>a[0].localeCompare(b[0],'en'));
 return {roots:prev.roots+1,files:prev.files+rows.length,directories:prev.directories+current.directories.length,
  flatEvidenceFiles:prev.flatEvidenceFiles,sha256:sha(json([prev.sha256,rows,current.directories.map(x=>relative(x.path)).sort()])),
  identitySha256:sha(json([prev.identitySha256,current]))};
}
export function auditCloseout(){
 const previous=previousAudit();
 const archived=name=>path.join(priorRun33,name);
 const summaryPath=archived('execution-verification.json');
 const index=path.relative(repo,summaryPath).replaceAll('\\','/');
 same(execFileSync('git',['show',lock33+':'+index],{cwd:repo}),b(summaryPath));
 const run33=read(summaryPath), manifest33=read(archived('manifest.json'));
 same(run33.run,manifest33.run);
 same(sha(b(archived('manifest.json'))),run33.manifestSha256);
 same([steps,budgets,timing],[manifest33.businessSteps,manifest33.budgets,manifest33.timing]);
 same(run33.completed,steps.slice(0,56).map(step=>step.id));
 same([run33.main.dispatches,run33.network.dispatches,run33.main.closeStatus,run33.main.closes.map(x=>[x.status,x.forceUsed])],
  [1,1,'CLOSED',[['CLOSED',false]]]);
 same([run33.main.requests,run33.main.checkpointCount,run33.overall,run33.main.status,run33.main.fault.stage,run33.main.fault.phase,
  run33.main.fault.code,run33.main.operatorRequests,run33.main.hostFault],
  [88,56,'STOPPED','STOPPED','step06-confirm-publication','publish-dialog','R18_PUBLISH_DIALOG_NOT_READY',0,'R18_TERMINAL_STOP']);
 same(run33.faultReadback,{request:{run:run33.run,id:'step06-confirm-publication',seq:88},
  responsePresent:false,ackPresent:false,intentPresent:false,quickIntentPresent:false,nextRequestPresent:false});
 const terminal=read(archived('state/main/result.json'));
 same(terminal.closes,[run33.main.initialClose]);
 same([run33.main.initialClose.status,run33.main.initialClose.forceUsed],['UNKNOWN',false]);
 const closeFile=archived('state/main/cooperative-dismiss.json');
 const close=read(closeFile);
 same(close,run33.main.cooperativeClose);
 same([close.status,close.forceUsed,close.normalCloseRequested,close.exitProof.checked,close.exitProof.exited,close.cancelMethod],
  ['CLOSED',false,true,true,true,'WIN32_OWNED_MODAL_WM_CLOSE']);
 const final=read(archived('state/main/final-readback.json'));
 same(final.tasks,[{task:manifest33.task,remaining:false},{task:manifest33.networkTask,remaining:false}]);
 same(final.candidateProcesses,[]);
 const helpers=[['cooperative-close','CLOSE'],['cooperative-dismiss','DISMISS']].map(([stem,label])=>{
  const task=`WB08-R4-ROUND18-${label}-20261124-33`;
  const receipt={task,remaining:false,forceUsed:false,xmlSha256:sha(b(archived('state/main/'+stem+'-task.xml')))};
  same(read(archived('state/main/'+stem+'-task-cleanup.json')),receipt);
  return receipt;
 });
 same(helpers,run33.main.adminTasks);
 same(final.closeTasks,helpers.map(({task,remaining})=>({task,remaining})));
 same([run33.network.status,run33.protection.host,run33.protection.guest,run33.protection.flatEvidence],
  ['R18_OFFLINE_CONTEXT_PASS','MATCH','MATCH','MATCH']);
 const comparison=archived('state/main/protection-comparison.json');
 same(sha(b(comparison)),run33.protection.comparisonSha256);
 same([run33.protection.priorCaseRemovedDirectories,run33.protection.priorCaseRemovedFiles,
  run33.protection.routeRecordsPassed,run33.protection.rawGuestUnchanged],[0,0,false,true]);
 const evidence=Object.entries(run33.evidence);
 const archiveFiles=['authorization.json',...fs.readdirSync(archived('state'),{recursive:true,withFileTypes:true})
  .filter(entry=>entry.isFile()).map(entry=>path.relative(priorRun33,path.join(entry.parentPath,entry.name)).replaceAll('\\','/'))];
 same(evidence.length,1155);
 same(evidence.map(([name])=>name).sort(),archiveFiles.sort());
 for(const [name,digest] of evidence){
  same(sha(b(archived(name))),digest);
 }
 const xmlPins={};
 for(const branch of ['main','network']){
  const dir='state/'+branch+'/';
  const task=branch==='main'?manifest33.task:manifest33.networkTask;
  same(run33[branch].remaining,false);
  same(run33[branch].forceUsed,false);
  const xmlSha256=sha(b(archived(dir+'task.xml')));
  same(xmlSha256,run33[branch].xmlSha256);
  same(read(archived(dir+'cleanup.json')),{task,remaining:false,forceUsed:false,xmlSha256});
  xmlPins[branch]=xmlSha256;
 }
 for(const p of [manifest33.guestRoot,manifest33.networkRoot,manifest33.outputRoot]){
  assert(guestProtection.additionalRoots.includes(p)&&!protectedAbsentRoots.includes(p));
 }
 return {...previous,run33:{commit:lock33,evidenceBindings:evidence.length,remaining:false,networkRemaining:false,
  starts:1,closeStatus:'CLOSED',xmlSha256:xmlPins.main,networkXmlSha256:xmlPins.network,
  initialCloseStatus:'UNKNOWN',cooperativeCloseSha256:sha(b(closeFile)),helperTasks:helpers,
  guestProtection:run33.protection.guest,protectionComparisonSha256:run33.protection.comparisonSha256,
  verificationSha256:sha(b(summaryPath))}};
}
let activeBindings;
export function makeBindings(){assert(activeBindings);return activeBindings;}
export async function prepareDeployment({lock=false}={}){
 const closeout=auditCloseout(), generated=derivedHost();
 if(lock){assert(!execFileSync('git',['ls-files','--',path.relative(repo,local('manifest.json'))],{cwd:repo,encoding:'utf8'}).trim(),'R18_LOCK_ALREADY_TRACKED');}
 const scan=scanFixture(candidate,repo);
 for(const [file,data] of compose(scan))generated.set('payload/runner/'+file,data);
 for(const [file,data] of scan.files)generated.set(file,data);
 const srcFiles=snapshotTrees([local('src')]).files.map(({path:absolute})=>[path.relative(root,absolute).replaceAll('\\','/'),b(absolute)]);
 const scripts=[...srcFiles,...[...generated].filter(([file])=>file.startsWith('payload/runner/'))];
 const scriptsChecked=assertCurrentRunnerScripts(scripts,run);
 same(scriptsChecked,135);
 for(const [file,data] of generated){
  if(lock){assert(!fs.existsSync(local('state'))&&!fs.existsSync(local('authorization.json')));fs.mkdirSync(path.dirname(local(file)),{recursive:true});if(!fs.existsSync(local(file))||!b(local(file)).equals(data))fs.writeFileSync(local(file),data);}
  assert(b(local(file)).equals(data),'closure drift '+file);
 }
 const {taskCommand,quote}=await import('./local-tools/common.mjs');
 const configSha=sha(generated.get('payload/runner/runner-config.json'));
 const runnerConfig=read(local('payload/runner/runner-config.json'));
 const runConfig=read(local('payload/runner/run-config.json'));
 same([runnerConfig.run,runnerConfig.guestRoot,runnerConfig.outputRoot,runnerConfig.install],[run,guestRoot,outputRoot,candidate.install]);
 same(runnerConfig.timing,timing);
 same([runConfig.run,runConfig.guestRunDir,runConfig.bundle,runConfig.outputName,runConfig.install],[run,guestRoot,guestRoot,outputName,candidate.install]);
 same(read(local('payload/runner/版本与素材清单.json')).run,run);
 const runnerEntry={scriptsChecked,...verifyRunnerEntry(local('payload/runner'),{guestRoot,configSha})};
 activeBindings={net:taskCommand(networkTask,networkRoot,'probe.ps1',sha(generated.get('payload/network/probe.ps1'))),
  main:taskCommand(task,guestRoot,'runner.ps1',sha(generated.get('payload/runner/runner.ps1')),' -Root '+quote(guestRoot)+' -ConfigSha '+quote(configSha))};
 for(const subtree of ['payload','auditors','local-tools']){
  const names=snapshotTrees([local(subtree)]).files.map(x=>path.relative(root,x.path).split(path.sep).join('/')).sort();
  same(names,[...generated.keys()].filter(k=>k.startsWith(subtree+'/')).sort());
 }
 const parents=['formal-prerequisites.md','business-remaining.md'];
 const receipt=hostProtection();
 const {identitySha256:_identitySha256,...stable}=receipt;
 const g=guestProtection;
 const paths=[...g.directories,...g.files,...installPins].map(x=>x.path).concat(g.additionalRoots,protectedAbsentRoots);
 same(new Set(paths.map(p=>p.toLowerCase())).size,paths.length);
 const counts={additionalRoots:g.additionalRoots.length,protectionPaths:paths.length,flatEvidenceFiles:g.flatEvidenceFiles.length,absentPaths:protectedAbsentRoots.length};
 const files={};
 for(const [name,data] of generated)files[name]=pin(data);
 for(const [name,data] of srcFiles)files[name]=pin(data);
 for(const name of ['assemble.mjs','plan.mjs','build.mjs','driver.mjs','checks.mjs','entry-check.mjs','scan-fixture.mjs','protection.mjs']) files[name]=pin(b(local(name)));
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
  archive:closeout,scanFixture:scan.receipt,configSha,bindings:Object.fromEntries(Object.entries(activeBindings).map(([k,v])=>[k,sha(v.script)])),businessSteps:steps,budgets,timing,
  protection:{host:stable,guest:counts},releaseProtection,files,productSources};
 const data=json(manifest),manifestSha256=sha(data);
 if(lock){for(const [f,d] of [['manifest.json',data],['manifest.sha256',Buffer.from(manifestSha256+'\n')]]){
  fs.writeFileSync(local(f),d);}}
 assert(b(local('manifest.json')).equals(data));same(b(local('manifest.sha256')).toString().trim(),manifestSha256);
 return {manifest,manifestSha256,runnerEntry,vmActions:0};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const mode=process.argv[2];assert(['lock','preflight','audit-inputs'].includes(mode));
 const {manifest,manifestSha256,runnerEntry,vmActions}=await prepareDeployment({lock:mode==='lock'});
 console.log(JSON.stringify({run,task,networkTask,manifestSha256,protection:manifest.protection,archive:manifest.archive,runnerEntry,vmActions}));
}

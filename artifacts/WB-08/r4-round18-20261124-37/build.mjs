import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {run,task,networkTask,guestRoot,networkRoot,outputRoot,outputName,lock36,priorReleaseWitnessIds,steps,budgets,timing} from './plan.mjs';
import {compose,derivedHost,root,repo,priorRun36,installPins,releaseProtection,
 guestProtection,protectedAbsentRoots,candidate,pin,sha,read,json} from './assemble.mjs';
import {assertCurrentRunnerScripts,verifyRunnerEntry} from './entry-check.mjs';
import {scanFixture} from './scan-fixture.mjs';
import {hostProtection as previousHost,auditCloseout as previousAudit} from '../r4-round18-20261124-36/build.mjs';
import {evaluateB07,verifyWitness} from '../r4-round18-20261124-36/checks.mjs';
import {snapshotTrees} from '../p3-readiness-verify-20261120/local-tools/prepare.mjs';
const local=n=>path.join(root,n);
const b=f=>fs.readFileSync(f);
const same=(x,y)=>assert.deepEqual(x,y);
export function hostProtection(){
 const previous=previousHost();
 const current=snapshotTrees([priorRun36]);
 const relative=file=>path.relative(repo,file).replaceAll('\\','/');
 const rows=current.files.map(file=>[relative(file.path),file.bytes,file.sha256]).sort((a,b)=>a[0].localeCompare(b[0],'en'));
 return {roots:previous.roots+1,files:previous.files+rows.length,directories:previous.directories+current.directories.length,
  flatEvidenceFiles:previous.flatEvidenceFiles,sha256:sha(json([previous.sha256,rows,current.directories.map(file=>relative(file.path)).sort()])),
  identitySha256:sha(json([previous.identitySha256,current]))};
}
export function auditCloseout(){
 const previous=previousAudit();
 const archived=name=>path.join(priorRun36,name);
 const summaryPath=archived('execution-verification.json');
 const index=path.relative(repo,summaryPath).replaceAll('\\','/');
 same(execFileSync('git',['show',lock36+':'+index],{cwd:repo}),b(summaryPath));
 const run36=read(summaryPath), manifest36=read(archived('manifest.json'));
 same(run36.run,manifest36.run);
 same(sha(b(archived('manifest.json'))),run36.manifestSha256);
 same(manifest36.candidate,candidate);
 same(budgets,manifest36.budgets);
 same(timing,{...manifest36.timing,plannedMainMs:timing.plannedMainMs});
 assert(timing.plannedMainMs<=timing.mainExecutionLimitHours*3_600_000);
 same(steps,manifest36.businessSteps.filter(step=>!priorReleaseWitnessIds.includes(step.id)&&!step.id.startsWith('step07-')));
 same(run36.completed,manifest36.businessSteps.slice(0,75).map(step=>step.id));
 same([run36.main.dispatches,run36.network.dispatches,run36.main.closeStatus,
  run36.main.closes.map(close=>[close.status,close.forceUsed])],[1,1,'CLOSED',[['CLOSED',false],['CLOSED',false]]]);
 same([run36.main.requests,run36.main.checkpointCount,run36.overall,run36.main.status,run36.main.fault.stage,run36.main.fault.phase,
  run36.main.fault.code,run36.main.operatorRequests,run36.main.hostFault],
  [94,75,'STOPPED','STOPPED','open-recovery','open-picker','R18_REOPEN_OPEN_PICKER_FAILED',8,'R18_TERMINAL_STOP']);
 same(run36.faultReadback,{request:{run:run36.run,id:'open-recovery',seq:94},
  responsePresent:false,acknowledgementPresent:false,intentPresent:false,nextRequestPresent:false});
 const terminal=read(archived('state/main/result.json'));
 same([terminal.run,terminal.status,terminal.requests,terminal.fault],[run36.run,run36.main.status,run36.main.requests,run36.main.fault]);
 same(terminal.closes.length,2);
 const exits=terminal.closes.map(close=>{
  same([close.status,close.forceUsed,close.closeCalls,close.normalCloseRequested,close.remainingChecked,close.remaining,
   close.exitProof.checked,close.exitProof.exited,close.exitProof.source],
   ['CLOSED',false,1,true,true,[],true,true,'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE']);
  const {pid,startedUtc,exitUtc}=close.exitProof;
  assert(pid>0&&Date.parse(exitUtc)>=Date.parse(startedUtc));
  return {status:'CLOSED',closeCalls:1,forceUsed:false,pid,startedUtc,exitUtc};
 });
 same(run36.main.closes,exits);
 const final=read(archived('state/main/final-readback.json'));
 same(final.tasks,[{task:manifest36.task,remaining:false},{task:manifest36.networkTask,remaining:false}]);
 same([final.run,final.sequence,final.candidateProcesses,final.relatedTasks,final.nextRequestPresent],[run36.run,94,[],[],false]);
 same([run36.network.status,run36.protection.host,run36.protection.guest,run36.protection.flatEvidence],
  ['R18_OFFLINE_CONTEXT_PASS','MATCH','MATCH','MATCH']);
 const comparison=archived('state/main/protection-comparison.json');
 same(sha(b(comparison)),run36.protection.comparisonSha256);
 same([run36.protection.priorCaseRemovedDirectories,run36.protection.priorCaseRemovedFiles,
  run36.protection.routeRecordsPassed,run36.protection.rawGuestUnchanged],[0,0,true,true]);
 const evidence=Object.entries(run36.evidence);
 const archiveFiles=['authorization.json',...fs.readdirSync(archived('state'),{recursive:true,withFileTypes:true})
  .filter(entry=>entry.isFile()).map(entry=>path.relative(priorRun36,path.join(entry.parentPath,entry.name)).replaceAll('\\','/'))];
 same(evidence.length,1548);
 same(evidence.map(([name])=>name).sort(),archiveFiles.sort());
 for(const [name,digest] of evidence){
  same(sha(b(archived(name))),digest);
 }
 const xmlPins={};
 for(const branch of ['main','network']){
  const dir='state/'+branch+'/';
  const task=branch==='main'?manifest36.task:manifest36.networkTask;
  same(run36[branch].remaining,false);
  same(run36[branch].forceUsed,false);
  const xmlSha256=sha(b(archived(dir+'task.xml')));
  same(xmlSha256,run36[branch].xmlSha256);
  same(read(archived(dir+'cleanup.json')),{task,remaining:false,forceUsed:false,xmlSha256});
  xmlPins[branch]=xmlSha256;
 }
 for(const rootPath of [manifest36.guestRoot,manifest36.networkRoot,manifest36.outputRoot]){
  assert(guestProtection.additionalRoots.includes(rootPath)&&!protectedAbsentRoots.includes(rootPath));
 }
 same(run36.main.operatorWitnesses,priorReleaseWitnessIds);
 const priorOperator=archived('state/operator');
 const operatorWitnesses=priorReleaseWitnessIds.map(id=>{
  const record=verifyWitness(priorOperator,id,run36.workspaceId);
  same(record,read(archived('state/main/'+id+'.json')));
  return {id,sha256:run36.evidence['state/operator/'+id+'.json']};
 });
 const v1=read(archived('state/main/publication-v1-verified-pins.json'));
 const b07=evaluateB07(priorOperator,run36.workspaceId);
 same(b07,run36.b07);
 same([b07.status,b07.ui,b07.v1,v1.workspaceId,v1.signature.matches,run36.checkpoints.B06],
  ['BACKEND_UNVERIFIED','VERIFIED',v1.releaseId,run36.workspaceId,1,'PASS']);
 same(run36.checkpoints.B07,b07.status);
 return {...previous,run36:{commit:lock36,evidenceBindings:evidence.length,remaining:false,networkRemaining:false,
  starts:2,closeStatus:'CLOSED',xmlSha256:xmlPins.main,networkXmlSha256:xmlPins.network,
  guestProtection:run36.protection.guest,protectionComparisonSha256:run36.protection.comparisonSha256,
  verificationSha256:sha(b(summaryPath)),priorCoverage:{workspaceId:run36.workspaceId,
   b06:'PASS',b07,operatorWitnesses,v1FilesSha256:run36.evidence['state/main/publication-v1-verified-pins.json']}}};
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

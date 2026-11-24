import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {run,task,networkTask,guestRoot,networkRoot,outputRoot,outputName,lock34,steps,budgets,timing} from './plan.mjs';
import {compose,derivedHost,root,repo,priorRun34,installPins,releaseProtection,
 guestProtection,protectedAbsentRoots,candidate,pin,sha,read,json} from './assemble.mjs';
import {assertCurrentRunnerScripts,verifyRunnerEntry} from './entry-check.mjs';
import {scanFixture} from './scan-fixture.mjs';
import {hostProtection as previousHost,auditCloseout as previousAudit} from '../r4-round18-20261124-34/build.mjs';
import {snapshotTrees} from '../p3-readiness-verify-20261120/local-tools/prepare.mjs';
const local=n=>path.join(root,n);
const b=f=>fs.readFileSync(f);
const same=(x,y)=>assert.deepEqual(x,y);
export function hostProtection(){
 const previous=previousHost();
 const current=snapshotTrees([priorRun34]);
 const relative=file=>path.relative(repo,file).replaceAll('\\','/');
 const rows=current.files.map(file=>[relative(file.path),file.bytes,file.sha256]).sort((a,b)=>a[0].localeCompare(b[0],'en'));
 return {roots:previous.roots+1,files:previous.files+rows.length,directories:previous.directories+current.directories.length,
  flatEvidenceFiles:previous.flatEvidenceFiles,sha256:sha(json([previous.sha256,rows,current.directories.map(file=>relative(file.path)).sort()])),
  identitySha256:sha(json([previous.identitySha256,current]))};
}
export function auditCloseout(){
 const previous=previousAudit();
 const archived=name=>path.join(priorRun34,name);
 const summaryPath=archived('execution-verification.json');
 const index=path.relative(repo,summaryPath).replaceAll('\\','/');
 same(execFileSync('git',['show',lock34+':'+index],{cwd:repo}),b(summaryPath));
 const run34=read(summaryPath), manifest34=read(archived('manifest.json'));
 same(run34.run,manifest34.run);
 same(sha(b(archived('manifest.json'))),run34.manifestSha256);
 same([steps,budgets,timing],[manifest34.businessSteps,manifest34.budgets,manifest34.timing]);
 same(run34.completed,steps.slice(0,28).map(step=>step.id));
 same([run34.main.dispatches,run34.network.dispatches,run34.main.closeStatus,run34.main.closes.map(close=>[close.status,close.forceUsed])],
  [1,1,'CLOSED',[['CLOSED',false]]]);
 same([run34.main.requests,run34.main.checkpointCount,run34.overall,run34.main.status,run34.main.fault.stage,run34.main.fault.phase,
  run34.main.fault.code,run34.main.operatorRequests,run34.main.hostFault],
  [57,28,'STOPPED','STOPPED','step04-enterprise-plan','batch-actor','R18_EDIT_NOT_FOCUSED',0,'R18_TERMINAL_STOP']);
 same(run34.faultReadback,{request:{run:run34.run,id:'step04-enterprise-plan',seq:57},
  responsePresent:false,acknowledgementPresent:false,intentPresent:false,nextRequestPresent:false});
 const terminal=read(archived('state/main/result.json'));
 same([terminal.run,terminal.status,terminal.requests,terminal.fault],[run34.run,run34.main.status,run34.main.requests,run34.main.fault]);
 same(terminal.closes.length,1);
 const [close]=terminal.closes;
 same([close.status,close.forceUsed,close.closeCalls,close.normalCloseRequested,close.remainingChecked,close.remaining,
  close.exitProof.checked,close.exitProof.exited,close.exitProof.source],
  ['CLOSED',false,1,true,true,[],true,true,'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE']);
 const {pid,startedUtc,exitUtc}=close.exitProof;
 assert(pid>0&&Date.parse(exitUtc)>=Date.parse(startedUtc));
 same(run34.main.closes,[{status:'CLOSED',closeCalls:1,forceUsed:false,pid,startedUtc,exitUtc}]);
 const final=read(archived('state/main/final-readback.json'));
 same(final.tasks,[{task:manifest34.task,remaining:false},{task:manifest34.networkTask,remaining:false}]);
 same([final.run,final.sequence,final.candidateProcesses,final.relatedTasks,final.nextRequestPresent],[run34.run,57,[],[],false]);
 same([run34.network.status,run34.protection.host,run34.protection.guest,run34.protection.flatEvidence],
  ['R18_OFFLINE_CONTEXT_PASS','MATCH','MATCH','MATCH']);
 const comparison=archived('state/main/protection-comparison.json');
 same(sha(b(comparison)),run34.protection.comparisonSha256);
 same([run34.protection.priorCaseRemovedDirectories,run34.protection.priorCaseRemovedFiles,
  run34.protection.routeRecordsPassed,run34.protection.rawGuestUnchanged],[0,0,true,true]);
 const evidence=Object.entries(run34.evidence);
 const archiveFiles=['authorization.json',...fs.readdirSync(archived('state'),{recursive:true,withFileTypes:true})
  .filter(entry=>entry.isFile()).map(entry=>path.relative(priorRun34,path.join(entry.parentPath,entry.name)).replaceAll('\\','/'))];
 same(evidence.length,867);
 same(evidence.map(([name])=>name).sort(),archiveFiles.sort());
 for(const [name,digest] of evidence){
  same(sha(b(archived(name))),digest);
 }
 const xmlPins={};
 for(const branch of ['main','network']){
  const dir='state/'+branch+'/';
  const task=branch==='main'?manifest34.task:manifest34.networkTask;
  same(run34[branch].remaining,false);
  same(run34[branch].forceUsed,false);
  const xmlSha256=sha(b(archived(dir+'task.xml')));
  same(xmlSha256,run34[branch].xmlSha256);
  same(read(archived(dir+'cleanup.json')),{task,remaining:false,forceUsed:false,xmlSha256});
  xmlPins[branch]=xmlSha256;
 }
 for(const rootPath of [manifest34.guestRoot,manifest34.networkRoot,manifest34.outputRoot]){
  assert(guestProtection.additionalRoots.includes(rootPath)&&!protectedAbsentRoots.includes(rootPath));
 }
 return {...previous,run34:{commit:lock34,evidenceBindings:evidence.length,remaining:false,networkRemaining:false,
  starts:1,closeStatus:'CLOSED',xmlSha256:xmlPins.main,networkXmlSha256:xmlPins.network,
  guestProtection:run34.protection.guest,protectionComparisonSha256:run34.protection.comparisonSha256,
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

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {run,task,networkTask,guestRoot,networkRoot,outputRoot,outputName,lock13,steps,budgets} from './plan.mjs';
import {compose,derivedHost,prior,root,repo,priorRun13,releaseProtection,guestProtection,protectedAbsentRoots,candidate,pin,sha,read,json} from './assemble.mjs';
import {assertCurrentRunnerScripts,verifyRunnerEntry} from './entry-check.mjs';
import {hostProtection as previousHost,auditCloseout as previousAudit} from '../r4-round18-20261122-13/build.mjs';
import {snapshotTrees} from '../p3-readiness-verify-20261120/local-tools/prepare.mjs';
const local=n=>path.join(root,n);
const b=f=>fs.readFileSync(f);
const same=(x,y)=>assert.deepEqual(x,y);
export function hostProtection(){
 const prev=previousHost();
 const current=snapshotTrees([priorRun13]);
 const relative=file=>path.relative(priorRun13,file).replaceAll('\\','/');
 const rows=current.files.map(x=>[relative(x.path),x.bytes,x.sha256]).sort((a,b)=>a[0].localeCompare(b[0],'en'));
 return {roots:prev.roots+1,files:prev.files+rows.length,directories:prev.directories+current.directories.length,
  flatEvidenceFiles:prev.flatEvidenceFiles,sha256:sha(json([prev.sha256,rows,current.directories.map(x=>relative(x.path)).sort()])),
  identitySha256:sha(json([prev.identitySha256,current]))};
}
export function auditCloseout(){
 const previous=previousAudit();
 const archived=name=>path.join(priorRun13,name);
 const key=path.relative(repo,priorRun13).replaceAll('\\','/');
 const location='execution-verification.json';
 const committed=execFileSync('git',['show',lock13+':'+key+'/'+location],{cwd:repo,maxBuffer:48*1024*1024});
 same(committed,b(archived(location)));
 const run13=read(archived(location));
 same(run13.overall,'STOPPED_AT_MAIN_ENTRY_SCOPE_MISMATCH');
 same([run13.main.dispatches,run13.network.dispatches,run13.main.productStarts,run13.main.operatorRequests],[1,1,0,0]);
 same([run13.main.closeStatus,run13.main.forceUsed,run13.main.closeCalls,run13.main.lastTaskResult],['NOT_STARTED',false,0,1]);
 same(run13.main.terminalReceiptPresent,false);
 same([run13.entry.configRun,run13.entry.guardRun,run13.entry.fault,run13.entry.vmActions],[run13.run,'r4-round18-20261122-12','RUN_SCOPE',0]);
 same(run13.completed,[]);
 same(Object.values(run13.checkpoints),Array(9).fill('NOT_RUN'));
 same(run13.network.status,'R18_OFFLINE_CONTEXT_PASS');
 same([run13.protection.host,run13.protection.guest,run13.protection.flatEvidence],['MATCH','UNOBSERVED','MATCH']);
 for(const [name,digest] of Object.entries(run13.evidence)){
  assert(!path.isAbsolute(name) && !name.split('/').includes('..'));
  same(sha(b(archived(name))),digest);
 }
 const manifest13=read(archived('manifest.json'));
 same(sha(b(archived('manifest.json'))),run13.manifestSha256);
 const xmlPins={};
 for(const branch of ['main','network']){
  const dir='state/'+branch+'/';
  same(run13[branch].remaining,false);
  const task=branch==='main'?manifest13.task:manifest13.networkTask;
  const xmlSha256=sha(b(archived(dir+'task.xml')));
  same(run13.evidence[dir+'task.xml'],xmlSha256);
  same(read(archived(dir+'cleanup.json')),{task,remaining:false,forceUsed:false,xmlSha256});
  xmlPins[branch]=xmlSha256;
 }
 const readback=read(archived('state/main/administrative-readback.json'));
 same([readback.guestRootPresent,readback.outputRootPresent],[true,false]);
 same(readback.launchDirectories,[]);
 same(run13.main.launches,readback.launchDirectories);
 const wait=read(archived('state/main/administrative-wait-readback.json'));
 same([wait.task,wait.state,wait.lastTaskResult],[manifest13.task,'Ready',1]);
 same(wait.files,{'task-dispatch.claim':true,'before.json':false,'ready.json':false,'result.json':false,'launch-start':false,'stop.json':false});
 const close=read(archived('state/main/administrative-closeout.json'));
 same([close.task,close.networkTask,close.closeStatus,close.productStarts,close.closeCalls,close.candidateProcesses],
  [manifest13.task,manifest13.networkTask,'NOT_STARTED',0,0,0]);
 same([close.remaining,close.networkRemaining,close.forceUsed,close.xmlSha256],[false,false,false,xmlPins.main]);
 for(const p of [manifest13.guestRoot,manifest13.networkRoot]){
  assert(guestProtection.additionalRoots.includes(p)&&!protectedAbsentRoots.includes(p));
 }
 assert(protectedAbsentRoots.includes(manifest13.outputRoot)&&!guestProtection.additionalRoots.includes(manifest13.outputRoot));
 return {...previous,run13:{commit:lock13,remaining:false,networkRemaining:false,starts:0,closeStatus:'NOT_STARTED',
  xmlSha256:xmlPins.main,networkXmlSha256:xmlPins.network,evidenceBindings:Object.keys(run13.evidence).length}};
}
let activeBindings;
export function makeBindings(){assert(activeBindings);return activeBindings;}
export async function prepareDeployment({lock=false}={}){
 const closeout=auditCloseout(), generated=derivedHost();
 if(lock){assert(!execFileSync('git',['ls-files','--',path.relative(repo,local('manifest.json'))],{cwd:repo,encoding:'utf8'}).trim(),'R18_LOCK_ALREADY_TRACKED');}
 for(const [file,data] of compose())generated.set('payload/runner/'+file,data);
 const srcFiles=snapshotTrees([local('src')]).files.map(({path:absolute})=>[path.relative(root,absolute).replaceAll('\\','/'),b(absolute)]);
 const scripts=[...srcFiles,...[...generated].filter(([file])=>file.startsWith('payload/runner/'))];
 const scriptsChecked=assertCurrentRunnerScripts(scripts,run);
 for(const [file,data] of generated){
  if(lock){assert(!fs.existsSync(local('state'))&&!fs.existsSync(local('authorization.json')));fs.mkdirSync(path.dirname(local(file)),{recursive:true});if(!fs.existsSync(local(file))||!b(local(file)).equals(data))fs.writeFileSync(local(file),data);}
  assert(b(local(file)).equals(data),'closure drift '+file);
 }
 const {taskCommand,quote}=await import('./local-tools/common.mjs');
 const configSha=sha(generated.get('payload/runner/runner-config.json'));
 const runnerConfig=read(local('payload/runner/runner-config.json'));
 const runConfig=read(local('payload/runner/run-config.json'));
 same([runnerConfig.run,runnerConfig.guestRoot,runnerConfig.outputRoot,runnerConfig.install],[run,guestRoot,outputRoot,candidate.install]);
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
 const {identitySha256,...stable}=receipt;
 const g=guestProtection;
 const paths=[...g.directories,...g.files,...prior.installPins].map(x=>x.path).concat(g.additionalRoots,protectedAbsentRoots);
 same(new Set(paths.map(p=>p.toLowerCase())).size,paths.length);
 const counts={additionalRoots:g.additionalRoots.length,protectionPaths:paths.length,flatEvidenceFiles:g.flatEvidenceFiles.length,absentPaths:protectedAbsentRoots.length};
 const files={};
 for(const [name,data] of generated)files[name]=pin(data);
 for(const [name,data] of srcFiles)files[name]=pin(data);
 files['inputs/materials/positive/06-全新两页扫描-合成.pdf']=pin(b(local('inputs/materials/positive/06-全新两页扫描-合成.pdf')));
 for(const name of ['assemble.mjs','plan.mjs','build.mjs','driver.mjs','checks.mjs','entry-check.mjs','src/runner.ps1','src/materials.py','inputs/truth/scan.json','inputs/truth/page-1.png','inputs/truth/page-2.png']) files[name]=pin(b(local(name)));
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
 return {manifest,manifestSha256,runnerEntry,vmActions:0};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const mode=process.argv[2];assert(['lock','preflight','audit-inputs'].includes(mode));
 const {manifest,manifestSha256,runnerEntry,vmActions}=await prepareDeployment({lock:mode==='lock'});
 console.log(JSON.stringify({run,task,networkTask,manifestSha256,protection:manifest.protection,archive:manifest.archive,runnerEntry,vmActions}));
}

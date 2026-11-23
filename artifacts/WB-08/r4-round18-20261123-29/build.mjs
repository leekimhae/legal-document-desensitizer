import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {run,task,networkTask,guestRoot,networkRoot,outputRoot,outputName,lock28,steps,budgets,timing} from './plan.mjs';
import {compose,derivedHost,root,repo,priorRun28,installPins,releaseProtection,
 guestProtection,protectedAbsentRoots,candidate,pin,sha,read,json} from './assemble.mjs';
import {assertCurrentRunnerScripts,verifyRunnerEntry} from './entry-check.mjs';
import {scanFixture} from './scan-fixture.mjs';
import {hostProtection as previousHost,auditCloseout as previousAudit} from '../r4-round18-20261123-28/build.mjs';
import {snapshotTrees} from '../p3-readiness-verify-20261120/local-tools/prepare.mjs';
const local=n=>path.join(root,n);
const b=f=>fs.readFileSync(f);
const same=(x,y)=>assert.deepEqual(x,y);
export function hostProtection(){
 const prev=previousHost();
 const current=snapshotTrees([priorRun28]);
 const relative=file=>path.relative(repo,file).replaceAll('\\','/');
 const rows=current.files.map(x=>[relative(x.path),x.bytes,x.sha256]).sort((a,b)=>a[0].localeCompare(b[0],'en'));
 return {roots:prev.roots+1,files:prev.files+rows.length,directories:prev.directories+current.directories.length,
  flatEvidenceFiles:prev.flatEvidenceFiles,sha256:sha(json([prev.sha256,rows,current.directories.map(x=>relative(x.path)).sort()])),
  identitySha256:sha(json([prev.identitySha256,current]))};
}
export function auditCloseout(){
 const previous=previousAudit();
 const archived=name=>path.join(priorRun28,name);
 const summaryPath=archived('execution-verification.json');
 const index=path.relative(repo,summaryPath).replaceAll('\\','/');
 same(execFileSync('git',['show',lock28+':'+index],{cwd:repo}),b(summaryPath));
 const run28=read(summaryPath), manifest28=read(archived('manifest.json'));
 same(sha(b(archived('manifest.json'))),run28.manifestSha256);
 same(steps,manifest28.businessSteps);
 same(timing,manifest28.timing);
 same(Object.values(run28.checkpoints),[
  'SETUP_COMPLETE','SETUP_COMPLETE','SETUP_COMPLETE','SETUP_COMPLETE','SETUP_COMPLETE','PARTIAL','NOT_RUN','NOT_RUN','NOT_RUN',
 ]);
 same(run28.completed,steps.slice(0,53).map(step=>step.id));
 same([run28.main.dispatches,run28.network.dispatches,run28.main.closeStatus,run28.main.closes.map(x=>[x.status,x.forceUsed])],
  [1,1,'CLOSED',[['CLOSED',false]]]);
 same([run28.main.requests,run28.main.checkpointCount,run28.main.status,run28.main.fault.stage,run28.main.fault.phase,
  run28.main.fault.code,run28.main.operatorRequests,run28.main.hostFault],
  [71,53,'STOPPED','step06-reviewer','release-ready','R18_ENGINE_WINDOW_CHANGED',0,'R18_TERMINAL_STOP']);
 same(run28.faultReadback,{request:{run:run28.run,id:'step06-reviewer',seq:71},
  responsePresent:false,ackPresent:false,intentPresent:false,quickIntentPresent:false,nextRequestPresent:false});
 const {product}=read(archived('state/main/step01-materials.json'));
 same(product.mainPid,run28.main.closes[0].pid);
 assert(!Object.hasOwn(product,'handle'));
 same([run28.network.status,run28.protection.host,run28.protection.guest,run28.protection.flatEvidence],
  ['R18_OFFLINE_CONTEXT_PASS','MATCH','MATCH','MATCH']);
 const evidence=Object.entries(run28.evidence);
 same(evidence.length,948);
 for(const [name,digest] of evidence){
  assert(!path.isAbsolute(name)&&!name.split('/').includes('..'));
  same(sha(b(archived(name))),digest);
 }
 const xmlPins={};
 for(const branch of ['main','network']){
  const dir='state/'+branch+'/';
  const task=branch==='main'?manifest28.task:manifest28.networkTask;
  same(run28[branch].remaining,false);
  same(run28[branch].forceUsed,false);
  const xmlSha256=sha(b(archived(dir+'task.xml')));
  same(xmlSha256,run28[branch].xmlSha256);
  same(read(archived(dir+'cleanup.json')),{task,remaining:false,forceUsed:false,xmlSha256});
  xmlPins[branch]=xmlSha256;
 }
 for(const p of [manifest28.guestRoot,manifest28.networkRoot,manifest28.outputRoot]){
  assert(guestProtection.additionalRoots.includes(p)&&!protectedAbsentRoots.includes(p));
 }
 return {...previous,run28:{commit:lock28,evidenceBindings:evidence.length,remaining:false,networkRemaining:false,
  starts:1,closeStatus:'CLOSED',xmlSha256:xmlPins.main,networkXmlSha256:xmlPins.network,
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
 same(scriptsChecked,134);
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
 for(const name of ['assemble.mjs','plan.mjs','build.mjs','driver.mjs','checks.mjs','entry-check.mjs','scan-fixture.mjs']) files[name]=pin(b(local(name)));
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

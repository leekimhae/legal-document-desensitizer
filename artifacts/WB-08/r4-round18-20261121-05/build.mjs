import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {run,task,networkTask,guestRoot,networkRoot,outputRoot,portable,lock08,lock01,lock02,run02Execution,lock03,run03Execution,lock04,run04Execution,frozenR17,steps,budgets} from './plan.mjs';
import {compose,derivedHost,prior,root,repo,old,previousFull,previousRun,priorRun03,priorRun04,releaseProtection,guestProtection,protectedAbsentRoots,candidate,pin,sha,read,json} from './assemble.mjs';
import {hostProtection as previousHost} from '../r4-round18-20261121-04/build.mjs';
import {snapshotTrees} from '../p3-readiness-verify-20261120/local-tools/prepare.mjs';
const local=n=>path.join(root,n);
const b=f=>fs.readFileSync(f);
const same=(x,y)=>assert.deepEqual(x,y);
export function hostProtection(){
 const prev=previousHost();
 const current=snapshotTrees([priorRun04]);
 const relative=file=>path.relative(priorRun04,file).replaceAll('\\','/');
 const rows=current.files.map(x=>[relative(x.path),x.bytes,x.sha256]).sort((a,b)=>a[0].localeCompare(b[0],'en'));
 return {roots:prev.roots+1,files:prev.files+rows.length,directories:prev.directories+current.directories.length,
  flatEvidenceFiles:prev.flatEvidenceFiles,sha256:sha(json([prev.sha256,rows,current.directories.map(x=>relative(x.path)).sort()])),
  identitySha256:sha(json([prev.identitySha256,current]))};
}
export function auditCloseout(){
 const archive=read(path.join(old,'execution-verification.json'));
 const key=path.relative(repo,old).replaceAll('\\','/');
 const git=(args)=>execFileSync('git',args,{cwd:repo,maxBuffer:48*1024*1024});
 same(sha(git(['show',lock08+':'+key+'/execution-verification.json'])),sha(b(path.join(old,'execution-verification.json'))));
 for(const [name,digest] of Object.entries(archive.bindings))same(sha(b(path.join(old,name))),digest);
 for(const which of ['network','main']){
  assert(archive[which].remaining===false && archive[which].forceUsed===false && archive[which].dispatches===1);
  const dir=path.join(old,'state',which,...(which==='main'?['received']:[]));
  const cleanup=read(path.join(dir,'cleanup.json'));same(cleanup.remaining,false);same(cleanup.xmlSha256,sha(b(path.join(dir,'task.xml'))));
 }
 same(archive.main.verdict,'PASS');same(archive.main.closeStatus,'CLOSED');same(archive.main.stages.snapshot,'AUDITED_PASS');
 assert(['guest','host','offline'].every(k=>archive.protection[k].unchanged));
 same(sha(b(path.join(repo,'tools/wb08/r4-round17/initial-readiness.ps1'))),frozenR17);
 same(candidate.payloadManifestSha256,portable);same(candidate.pins.length,15);
 const check=read(path.join(old,'candidate-self-check.json'));same(check.portableManifest.sha256,portable);
 for(const f of [...candidate.pins,check.portableManifest]){
  const hit=[...prior.installPins,...prior.protection.files].find(p=>p.path===path.win32.join(candidate.install,f.path));assert(hit);same(hit.bytes,f.bytes);same(hit.sha256,f.sha256);
 }
 const fullKey=path.relative(repo,previousFull).replaceAll('\\','/');
 const at01=name=>path.join(previousFull,name);
 const location='execution-verification.json';
 same(git(['show',lock01+':'+fullKey+'/'+location]),b(at01(location)));
 const full=read(at01(location));
 same(full.verdict,'STOPPED_BEFORE_MAIN_DISPATCH');
 for(const [name,digest] of Object.entries(full.evidence)){
  assert(!path.isAbsolute(name) && !name.split('/').includes('..'));
  same(sha(b(at01(name))),digest);
  same(sha(git(['show',lock01+':'+fullKey+'/'+name])),digest);
 }
 const network=read(at01('state/network/cleanup.json'));
 const readback=read(at01('state/main/administrative-readback.json'));
 same(network.remaining,false);same(network.forceUsed,false);
 same(network.xmlSha256,sha(b(at01('state/network/task.xml'))));
 same(network.task,full.network.task);
 same(full.network.status,'R18_OFFLINE_CONTEXT_PASS');
 same(full.network.dispatches,1);same(full.main.dispatches,0);
 same(full.network.remaining,false);same(full.main.remaining,false);
 same(readback.tasks,[{remaining:false,name:full.main.task},{remaining:false,name:full.network.task}]);
 same(readback.guestRootPresent,false);same(readback.outputRootPresent,false);
 const run02Key=path.relative(repo,previousRun).replaceAll('\\','/');
 const r02=name=>path.join(previousRun,name);
 same(git(['show',run02Execution+':'+run02Key+'/'+location]),b(r02(location)));
 const run02=read(r02(location));
 same(run02.overall,'STOPPED_BEFORE_B01');same(run02.main.dispatches,1);same(run02.main.starts,0);
 same(run02.main.closeStatus,'NOT_STARTED');same(run02.protection.guest,'MATCH');same(run02.protection.host,'MATCH');
 same(run02.network.remaining,false);
 for(const [name,digest] of Object.entries(run02.evidence)){
  assert(!path.isAbsolute(name) && !name.split('/').includes('..'));
  same(sha(b(r02(name))),digest);
 }
 for(const leaf of ['administrative-closeout.json','task.xml','cleanup.json']){
  const relative='closeout/'+leaf;
  same(git(['show',lock02+':'+run02Key+'/'+relative]),b(r02(relative)));
 }
 const admin=read(r02('closeout/administrative-closeout.json'));
 const taskXml=pin(b(r02('closeout/task.xml'))), cleanupPin=pin(b(r02('closeout/cleanup.json')));
 same(admin.run,run02.run);same(admin.manifestSha256,run02.manifestSha256);same(admin.previousCloseStatus,'NOT_STARTED');
 same(admin.task,run02.main.task);same(admin.remaining,false);same(admin.forceUsed,false);
 same([admin.addedLaunches,admin.addedSamples,admin.addedCloseCalls],[0,0,0]);
 same(admin.terminalSha256,run02.evidence['state/main/result.json']);
 same(admin.xmlSha256,taskXml.sha256);same(admin.cleanupSha256,cleanupPin.sha256);
 same(read(r02('closeout/cleanup.json')),{task:admin.task,remaining:false,forceUsed:false,xmlSha256:taskXml.sha256});
 const previousGuest=read(r02('manifest.json')).guestRoot;
 same(admin.guestFiles,[{path:path.win32.join(previousGuest,'task.xml'),...taskXml},{path:path.win32.join(previousGuest,'cleanup.json'),...cleanupPin}]);
 const run03Key=path.relative(repo,priorRun03).replaceAll('\\','/');
 const r03=name=>path.join(priorRun03,name);
 same(git(['show',run03Execution+':'+run03Key+'/'+location]),b(r03(location)));
 const run03=read(r03(location));
 same(run03.overall,'STOPPED_AT_B01_CREATE');same(run03.main.dispatches,1);same(run03.main.starts,1);
 same(run03.main.closeStatus,'UNKNOWN');same(run03.main.forceUsed,false);
 same(run03.protection.guest,'MATCH');same(run03.protection.host,'MATCH');
 same(run03.network.status,'R18_OFFLINE_CONTEXT_PASS');same(run03.network.remaining,false);
 for(const [name,digest] of Object.entries(run03.evidence)){
  assert(!path.isAbsolute(name) && !name.split('/').includes('..'));
  same(sha(b(r03(name))),digest);
 }
 for(const leaf of ['administrative-closeout.json','manual-close-confirmation.json','task.xml','cleanup.json']){
  const relative='closeout/'+leaf;
  same(git(['show',lock03+':'+run03Key+'/'+relative]),b(r03(relative)));
 }
 const admin03=read(r03('closeout/administrative-closeout.json'));
 const xml03=pin(b(r03('closeout/task.xml'))), cleanup03=pin(b(r03('closeout/cleanup.json')));
 const manual03='closeout/manual-close-confirmation.json';
 same(read(r03(manual03)),{run:run03.run,task:run03.main.task,source:'USER_CONFIRMED_THIS_TURN',
  windowClosed:true,originalCloseStatus:'UNKNOWN',forceUsed:false});
 same(admin03.run,run03.run);same(admin03.manifestSha256,run03.manifestSha256);
 same(admin03.task,run03.main.task);same(admin03.previousCloseStatus,'UNKNOWN');
 same([admin03.remaining,admin03.forceUsed,admin03.addedLaunches,admin03.addedSamples,admin03.addedCloseCalls],[false,false,0,0,0]);
 same(admin03.terminalSha256,run03.evidence['state/main/result.json']);
 same(admin03.manualCloseSha256,sha(b(r03(manual03))));
 same(admin03.xmlSha256,xml03.sha256);same(admin03.cleanupSha256,cleanup03.sha256);
 same(read(r03('closeout/cleanup.json')),{task:admin03.task,remaining:false,forceUsed:false,xmlSha256:xml03.sha256});
 const manifest03=read(r03('manifest.json'));
 same(sha(b(r03('manifest.json'))),run03.manifestSha256);
 same(admin03.guestFiles,[{path:path.win32.join(manifest03.guestRoot,'task.xml'),...xml03},
  {path:path.win32.join(manifest03.guestRoot,'cleanup.json'),...cleanup03}]);
 const readback03=read(r03('state/main/administrative-readback.json'));
 same(readback03.outputRootPresent,true);same(readback03.guestRootPresent,true);
 assert(guestProtection.additionalRoots.includes(manifest03.outputRoot));
 const run04Key=path.relative(repo,priorRun04).replaceAll('\\','/');
 const r04=name=>path.join(priorRun04,name);
 same(git(['show',run04Execution+':'+run04Key+'/'+location]),b(r04(location)));
 const run04=read(r04(location));
 same(run04.overall,'STOPPED_AT_B01_CREATE_DIALOG_WAIT');same(run04.main.dispatches,1);same(run04.main.starts,1);
 same(run04.main.closeStatus,'UNKNOWN');same(run04.main.forceUsed,false);
 same(run04.protection.guest,'MATCH');same(run04.protection.host,'MATCH');
 same(run04.network.status,'R18_OFFLINE_CONTEXT_PASS');same(run04.network.remaining,false);
 for(const [name,digest] of Object.entries(run04.evidence)){
  assert(!path.isAbsolute(name) && !name.split('/').includes('..'));
  same(sha(b(r04(name))),digest);
 }
 for(const leaf of ['administrative-closeout.json','manual-close-confirmation.json','task.xml','cleanup.json']){
  const relative='closeout/'+leaf;
  same(git(['show',lock04+':'+run04Key+'/'+relative]),b(r04(relative)));
 }
 const admin04=read(r04('closeout/administrative-closeout.json'));
 const xml04=pin(b(r04('closeout/task.xml'))), cleanup04=pin(b(r04('closeout/cleanup.json')));
 const manual04='closeout/manual-close-confirmation.json';
 same(read(r04(manual04)),{run:run04.run,task:run04.main.task,source:'USER_CONFIRMED_THIS_TURN',
  modalClosed:true,windowClosed:true,originalCloseStatus:'UNKNOWN',forceUsed:false});
 same(admin04.run,run04.run);same(admin04.manifestSha256,run04.manifestSha256);
 same(admin04.task,run04.main.task);same(admin04.previousCloseStatus,'UNKNOWN');
 same([admin04.remaining,admin04.forceUsed,admin04.addedLaunches,admin04.addedSamples,admin04.addedCloseCalls],[false,false,0,0,0]);
 same(admin04.terminalSha256,run04.evidence['state/main/result.json']);
 same(admin04.manualCloseSha256,sha(b(r04(manual04))));
 same(admin04.xmlSha256,xml04.sha256);same(admin04.cleanupSha256,cleanup04.sha256);
 same(read(r04('closeout/cleanup.json')),{task:admin04.task,remaining:false,forceUsed:false,xmlSha256:xml04.sha256});
 const manifest04=read(r04('manifest.json'));
 same(sha(b(r04('manifest.json'))),run04.manifestSha256);
 same(admin04.guestFiles,[{path:path.win32.join(manifest04.guestRoot,'task.xml'),...xml04},
  {path:path.win32.join(manifest04.guestRoot,'cleanup.json'),...cleanup04}]);
 const readback04=read(r04('state/main/administrative-readback.json'));
 same(readback04.outputRootPresent,true);same(readback04.guestRootPresent,true);
 assert(guestProtection.additionalRoots.includes(manifest04.outputRoot));
 return {commit:lock08,verifiedBindings:Object.keys(archive.bindings).length,remaining:false,verdict:'PASS',frozenR17,
  run01:{commit:lock01,networkRemaining:false,mainRemaining:false,mainDispatches:0,evidenceBindings:Object.keys(full.evidence).length},
  run02:{commit:lock02,executionCommit:run02Execution,remaining:false,starts:0,closeStatus:'NOT_STARTED',xmlSha256:taskXml.sha256,
   evidenceBindings:Object.keys(run02.evidence).length},
  run03:{commit:lock03,executionCommit:run03Execution,remaining:false,starts:1,closeStatus:'UNKNOWN',manualCloseConfirmed:true,
   xmlSha256:xml03.sha256,evidenceBindings:Object.keys(run03.evidence).length},
  run04:{commit:lock04,executionCommit:run04Execution,remaining:false,starts:1,closeStatus:'UNKNOWN',manualCloseConfirmed:true,
   xmlSha256:xml04.sha256,evidenceBindings:Object.keys(run04.evidence).length}};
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

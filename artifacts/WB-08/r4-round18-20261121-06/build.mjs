import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {run,task,networkTask,guestRoot,networkRoot,outputRoot,lock05,run05Execution,steps,budgets} from './plan.mjs';
import {compose,derivedHost,prior,root,repo,priorRun05,releaseProtection,guestProtection,protectedAbsentRoots,candidate,pin,sha,read,json} from './assemble.mjs';
import {hostProtection as previousHost,auditCloseout as previousAudit} from '../r4-round18-20261121-05/build.mjs';
import {snapshotTrees} from '../p3-readiness-verify-20261120/local-tools/prepare.mjs';
const local=n=>path.join(root,n);
const b=f=>fs.readFileSync(f);
const same=(x,y)=>assert.deepEqual(x,y);
export function hostProtection(){
 const prev=previousHost();
 const current=snapshotTrees([priorRun05]);
 const relative=file=>path.relative(priorRun05,file).replaceAll('\\','/');
 const rows=current.files.map(x=>[relative(x.path),x.bytes,x.sha256]).sort((a,b)=>a[0].localeCompare(b[0],'en'));
 return {roots:prev.roots+1,files:prev.files+rows.length,directories:prev.directories+current.directories.length,
  flatEvidenceFiles:prev.flatEvidenceFiles,sha256:sha(json([prev.sha256,rows,current.directories.map(x=>relative(x.path)).sort()])),
  identitySha256:sha(json([prev.identitySha256,current]))};
}
export function auditCloseout(){
 const previous=previousAudit();
 const git=args=>execFileSync('git',args,{cwd:repo,maxBuffer:48*1024*1024});
 const location='execution-verification.json';
 const run05Key=path.relative(repo,priorRun05).replaceAll('\\','/');
 const r05=name=>path.join(priorRun05,name);
 same(git(['show',run05Execution+':'+run05Key+'/'+location]),b(r05(location)));
 const run05=read(r05(location));
 same(run05.overall,'STOPPED_AT_B01_CREATE_NATIVE_PATH');same(run05.main.dispatches,1);same(run05.main.starts,1);
 same(run05.main.closeStatus,'UNKNOWN');same(run05.main.forceUsed,false);
 same(run05.protection.guest,'MATCH');same(run05.protection.host,'MATCH');
 same(run05.network.status,'R18_OFFLINE_CONTEXT_PASS');same(run05.network.remaining,false);
 for(const [name,digest] of Object.entries(run05.evidence)){
  assert(!path.isAbsolute(name) && !name.split('/').includes('..'));
  same(sha(b(r05(name))),digest);
 }
 for(const leaf of ['administrative-closeout.json','manual-close-confirmation.json','task.xml','cleanup.json']){
  const relative='closeout/'+leaf;
  same(git(['show',lock05+':'+run05Key+'/'+relative]),b(r05(relative)));
 }
 const admin05=read(r05('closeout/administrative-closeout.json'));
 const xml05=pin(b(r05('closeout/task.xml'))), cleanup05=pin(b(r05('closeout/cleanup.json')));
 const manual05='closeout/manual-close-confirmation.json';
 same(read(r05(manual05)),{run:run05.run,task:run05.main.task,source:'USER_CONFIRMED_THIS_TURN',
  modalClosed:true,windowClosed:true,originalCloseStatus:'UNKNOWN',forceUsed:false});
 same(admin05.run,run05.run);same(admin05.manifestSha256,run05.manifestSha256);
 same(admin05.task,run05.main.task);same(admin05.previousCloseStatus,'UNKNOWN');
 same([admin05.remaining,admin05.forceUsed,admin05.addedLaunches,admin05.addedSamples,admin05.addedCloseCalls],[false,false,0,0,0]);
 same(admin05.terminalSha256,run05.evidence['state/main/result.json']);
 same(admin05.manualCloseSha256,sha(b(r05(manual05))));
 same(admin05.xmlSha256,xml05.sha256);same(admin05.cleanupSha256,cleanup05.sha256);
 same(read(r05('closeout/cleanup.json')),{task:admin05.task,remaining:false,forceUsed:false,xmlSha256:xml05.sha256});
 const manifest05=read(r05('manifest.json'));
 same(sha(b(r05('manifest.json'))),run05.manifestSha256);
 same(admin05.guestFiles,[{path:path.win32.join(manifest05.guestRoot,'task.xml'),...xml05},
  {path:path.win32.join(manifest05.guestRoot,'cleanup.json'),...cleanup05}]);
 const readback05=read(r05('state/main/administrative-readback.json'));
 same(readback05.outputRootPresent,true);same(readback05.guestRootPresent,true);
 assert(guestProtection.additionalRoots.includes(manifest05.outputRoot));
 return {...previous,run05:{commit:lock05,executionCommit:run05Execution,remaining:false,starts:1,closeStatus:'UNKNOWN',manualCloseConfirmed:true,
   xmlSha256:xml05.sha256,evidenceBindings:Object.keys(run05.evidence).length}};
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

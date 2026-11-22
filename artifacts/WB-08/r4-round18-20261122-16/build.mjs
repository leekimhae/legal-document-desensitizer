import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {run,task,networkTask,guestRoot,networkRoot,outputRoot,outputName,install,lock15,steps,budgets} from './plan.mjs';
import {compose,derivedHost,root,repo,priorRun15,repairRoot,repairFiles,installPins,releaseProtection,
 guestProtection,protectedAbsentRoots,candidate,pin,sha,read,json} from './assemble.mjs';
import {assertCurrentRunnerScripts,verifyRunnerEntry} from './entry-check.mjs';
import {hostProtection as previousHost,auditCloseout as previousAudit} from '../r4-round18-20261122-15/build.mjs';
import {snapshotTrees} from '../p3-readiness-verify-20261120/local-tools/prepare.mjs';
const local=n=>path.join(root,n);
const b=f=>fs.readFileSync(f);
const same=(x,y)=>assert.deepEqual(x,y);
export function hostProtection(){
 const prev=previousHost();
 const current=snapshotTrees([priorRun15,repairRoot]);
 const relative=file=>path.relative(repo,file).replaceAll('\\','/');
 const rows=current.files.map(x=>[relative(x.path),x.bytes,x.sha256]).sort((a,b)=>a[0].localeCompare(b[0],'en'));
 return {roots:prev.roots+2,files:prev.files+rows.length,directories:prev.directories+current.directories.length,
  flatEvidenceFiles:prev.flatEvidenceFiles,sha256:sha(json([prev.sha256,rows,current.directories.map(x=>relative(x.path)).sort()])),
  identitySha256:sha(json([prev.identitySha256,current]))};
}
export function auditCloseout(){
 const previous=previousAudit();
 const archived=name=>path.join(priorRun15,name);
 const summaryPath=archived('execution-verification.json');
 const index=path.relative(repo,summaryPath).replaceAll('\\','/');
 same(execFileSync('git',['show',lock15+':'+index],{cwd:repo}),b(summaryPath));
 const run15=read(summaryPath), manifest15=read(archived('manifest.json'));
 same(run15.overall,'STOPPED_AT_B02_MARKITDOWN_ISOLATION_REQUIRED');
 same([run15.checkpoints.B01,run15.parse.navigation,run15.parse.intendedActivations],['PASS','RETURNED_TO_02',1]);
 same([run15.main.dispatches,run15.network.dispatches,run15.main.closeStatus,run15.main.sameProcessExitVerified],[1,1,'CLOSED',true]);
 same([run15.network.status,run15.protection.host,run15.protection.guest,run15.protection.flatEvidence],
  ['R18_OFFLINE_CONTEXT_PASS','MATCH','MATCH','MATCH']);
 same(sha(b(archived('manifest.json'))),run15.manifestSha256);
 for(const [name,digest] of Object.entries(run15.evidence)){
  assert(!path.isAbsolute(name)&&!name.split('/').includes('..'));
  same(sha(b(archived(name))),digest);
 }
 const xmlPins={};
 for(const branch of ['main','network']){
  const dir='state/'+branch+'/';
  const task=branch==='main'?manifest15.task:manifest15.networkTask;
  same(run15[branch].remaining,false);
  same(run15[branch].forceUsed,false);
  const xmlSha256=sha(b(archived(dir+'task.xml')));
  same(read(archived(dir+'cleanup.json')),{task,remaining:false,forceUsed:false,xmlSha256});
  xmlPins[branch]=xmlSha256;
 }
 for(const p of [manifest15.guestRoot,manifest15.networkRoot,manifest15.outputRoot]){
  assert(guestProtection.additionalRoots.includes(p)&&!protectedAbsentRoots.includes(p));
 }
 const repair=read(path.join(repairRoot,'repair.json')), recover=read(path.join(repairRoot,'recover.json'));
 const clean=read(path.join(repairRoot,'cleanup.json'));
 same([repair.status,recover.status,repair.install,recover.install],['PASS','PASS',install,install]);
 same([repair.beforeOwner,repair.afterOwner,repair.ownerChange.exitCode],['BUILTIN\\Administrators','DESKTOP-NTBK127\\小李',0]);
 same(repair.parentAfterOwner,repair.parentBeforeOwner);
 const expected={manifestSha256:candidate.payloadManifestSha256,pins:candidate.pins};
 for(const receipt of [repair,recover]){same(receipt.before,expected);same(receipt.after,expected);}
 same(recover.context.account,repair.afterOwner);
 same([recover.context.admin,recover.context.session],[false,1]);
 same(recover.context.network,[{Name:'Ethernet0',status:'Disconnected'}]);
 same(recover.writeDac.length,16);
 same(new Set(recover.writeDac.map(r=>r.path)).size,16);
 assert(recover.writeDac.every(row=>row.win32===0&&row.owner===repair.afterOwner));
 same(recover.entry.request.installRoot,install);
 same(recover.entry.request.type,'host.recover');
 same(recover.journal.jobId,run15.parse.failedRoutes[0].attempt.jobId);
 same([recover.native.event,recover.native.jobs,recover.exitCode,recover.journalsRemaining,recover.forceUsed],['recovered',1,0,0,false]);
 same(clean,{task:'WB08-CANDIDATE09-ACL-RECOVERY-20261122-01',remaining:false,relatedTasks:0,candidateProcesses:0,
  forceUsed:false,xmlSha256:sha(b(path.join(repairRoot,'task.xml')))});
 return {...previous,run15:{commit:lock15,evidenceBindings:Object.keys(run15.evidence).length,remaining:false,networkRemaining:false,
  starts:1,closeStatus:'CLOSED',xmlSha256:xmlPins.main,networkXmlSha256:xmlPins.network},
  repair09:{owner:repair.afterOwner,writeDacObjects:16,recoveredJobs:1,journalsRemaining:0,
   receipts:Object.fromEntries(repairFiles.map(name=>[name,pin(b(path.join(repairRoot,name)))]))}};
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

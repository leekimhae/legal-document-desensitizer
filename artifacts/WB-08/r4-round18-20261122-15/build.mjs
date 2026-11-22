import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {run,task,networkTask,guestRoot,networkRoot,outputRoot,outputName,install,lock14,deploymentCommit,steps,budgets} from './plan.mjs';
import {compose,derivedHost,root,repo,priorRun14,candidateRoot,receiptPath,installPins,releaseProtection,
 guestProtection,protectedAbsentRoots,candidate,pin,sha,read,json} from './assemble.mjs';
import {assertCurrentRunnerScripts,verifyRunnerEntry} from './entry-check.mjs';
import {hostProtection as previousHost,auditCloseout as previousAudit} from '../r4-round18-20261122-14/build.mjs';
import {snapshotTrees} from '../p3-readiness-verify-20261120/local-tools/prepare.mjs';
import {digestFile} from '../../../tools/portable/zip-write.mjs';
const local=n=>path.join(root,n);
const b=f=>fs.readFileSync(f);
const same=(x,y)=>assert.deepEqual(x,y);
export function hostProtection(){
 const prev=previousHost();
 const current=snapshotTrees([priorRun14,candidateRoot]);
 const archive=path.join(repo,candidate.archive);
 const zip=fs.lstatSync(archive), buildDir=path.dirname(archive), dir=fs.lstatSync(buildDir);
 assert(zip.isFile()&&!zip.isSymbolicLink()&&dir.isDirectory()&&!dir.isSymbolicLink(),'R18_CANDIDATE_09_BUILD_PATH');
 const digest=digestFile(archive);
 same([zip.size,digest],[candidate.bytes,candidate.sha256]);
 current.directories.push({path:buildDir,id:String(dir.ino),mode:dir.mode});
 current.files.push({path:archive,bytes:zip.size,sha256:digest,id:String(zip.ino),mtimeMs:zip.mtimeMs,mode:zip.mode});
 const relative=file=>path.relative(repo,file).replaceAll('\\','/');
 const rows=current.files.map(x=>[relative(x.path),x.bytes,x.sha256]).sort((a,b)=>a[0].localeCompare(b[0],'en'));
 return {roots:prev.roots+3,files:prev.files+rows.length,directories:prev.directories+current.directories.length,
  flatEvidenceFiles:prev.flatEvidenceFiles,sha256:sha(json([prev.sha256,rows,current.directories.map(x=>relative(x.path)).sort()])),
  identitySha256:sha(json([prev.identitySha256,current]))};
}
export function auditCloseout(){
 const previous=previousAudit();
 const committed=(commit,file)=>execFileSync('git',['show',commit+':'+path.relative(repo,file).replaceAll('\\','/')],
  {cwd:repo,maxBuffer:48*1024*1024});
 const archived=name=>path.join(priorRun14,name);
 const summaryPath=archived('execution-verification.json');
 same(committed(lock14,summaryPath),b(summaryPath));
 const run14=read(summaryPath);
 same(run14.overall,'STOPPED_AT_B02_MARKITDOWN_TIMEOUT');
 same([run14.main.dispatches,run14.network.dispatches,run14.main.operatorRequests],[1,1,0]);
 same([run14.checkpoints.B01,run14.parse.navigation,run14.parse.intendedActivations],['PASS','RETURNED_TO_02',1]);
 same([run14.network.status,run14.protection.host,run14.protection.guest,run14.protection.flatEvidence],
  ['R18_OFFLINE_CONTEXT_PASS','MATCH','MATCH','MATCH']);
 for(const [name,digest] of Object.entries(run14.evidence)){
  assert(!path.isAbsolute(name) && !name.split('/').includes('..'));
  same(sha(b(archived(name))),digest);
 }
 const manifest14=read(archived('manifest.json'));
 same(sha(b(archived('manifest.json'))),run14.manifestSha256);
 const xmlPins={};
 for(const branch of ['main','network']){
  const dir='state/'+branch+'/';
  same(run14[branch].remaining,false);
  const task=branch==='main'?manifest14.task:manifest14.networkTask;
  const xmlSha256=sha(b(archived(dir+'task.xml')));
  same(run14.evidence[dir+'task.xml'],xmlSha256);
  same(read(archived(dir+'cleanup.json')),{task,remaining:false,forceUsed:false,xmlSha256});
  xmlPins[branch]=xmlSha256;
 }
 const readback=read(archived('state/main/administrative-readback.json'));
 same([readback.guestRootPresent,readback.outputRootPresent],[true,true]);
 same(run14.main.launches,['launch-start']);
 const close=read(archived('state/main/administrative-closeout.json'));
 same(close,run14.administrativeCloseout);
 same([close.task,close.originalCloseStatus,close.addedProductStarts,close.addedSamples,close.addedCloseCalls,close.addedDispatches],
  [manifest14.task,'UNKNOWN',0,0,0,0]);
 same([close.remaining,close.networkRemaining,close.forceUsed,close.xmlSha256],[false,false,false,xmlPins.main]);
 const manual=read(archived('state/main/manual-close-confirmation.json'));
 same([manual.source,manual.windowClosed,manual.allDialogsClosed],['USER_VISUAL_CONFIRMATION',true,true]);
 same(close.manualConfirmationSha256,sha(b(archived('state/main/manual-close-confirmation.json'))));
 for(const p of [manifest14.guestRoot,manifest14.networkRoot,manifest14.outputRoot]){
  assert(guestProtection.additionalRoots.includes(p)&&!protectedAbsentRoots.includes(p));
 }
 const candidatePath=path.join(candidateRoot,'candidate.json');
 same(read(candidatePath),JSON.parse(committed(deploymentCommit,candidatePath)));
 same(committed(deploymentCommit,receiptPath),b(receiptPath));
 const deployed=read(receiptPath);
 same([candidate.id,candidate.install,candidate.payloadManifestSha256,candidate.pins.length],
  ['paddle-20261122-09',install,'2e00039a5c4b9b270174566d01945634e5bbe3170632d81acd6effd6d8b21e03',15]);
 same([deployed.status,deployed.install,deployed.portableManifestSha256,deployed.archive.sha256,deployed.selfCheck.report.conclusion,
  deployed.context.candidateProcessCount,deployed.context.candidate09TaskCount],
  ['PASS',install,candidate.payloadManifestSha256,candidate.sha256,'PORTABLE-SELF-CHECK-OK',0,0]);
 same(deployed.pins,candidate.pins);
 return {...previous,run14:{commit:lock14,remaining:false,networkRemaining:false,starts:1,closeStatus:'UNKNOWN',
  xmlSha256:xmlPins.main,networkXmlSha256:xmlPins.network,evidenceBindings:Object.keys(run14.evidence).length},
  deployment09:{commit:deploymentCommit,receipt:pin(b(receiptPath)),portableManifestSha256:candidate.payloadManifestSha256,
   boundFiles:candidate.pins.length}};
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

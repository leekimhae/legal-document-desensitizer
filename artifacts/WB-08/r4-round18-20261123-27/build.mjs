import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {run,task,networkTask,guestRoot,networkRoot,outputRoot,outputName,lock26,steps,budgets,timing} from './plan.mjs';
import {compose,derivedHost,root,repo,priorRun26,installPins,releaseProtection,
 guestProtection,protectedAbsentRoots,candidate,pin,sha,read,json} from './assemble.mjs';
import {assertCurrentRunnerScripts,verifyRunnerEntry} from './entry-check.mjs';
import {scanFixture} from './scan-fixture.mjs';
import {hostProtection as previousHost,auditCloseout as previousAudit} from '../r4-round18-20261123-26/build.mjs';
import {snapshotTrees} from '../p3-readiness-verify-20261120/local-tools/prepare.mjs';
const local=n=>path.join(root,n);
const b=f=>fs.readFileSync(f);
const same=(x,y)=>assert.deepEqual(x,y);
export function hostProtection(){
 const prev=previousHost();
 const current=snapshotTrees([priorRun26]);
 const relative=file=>path.relative(repo,file).replaceAll('\\','/');
 const rows=current.files.map(x=>[relative(x.path),x.bytes,x.sha256]).sort((a,b)=>a[0].localeCompare(b[0],'en'));
 return {roots:prev.roots+1,files:prev.files+rows.length,directories:prev.directories+current.directories.length,
  flatEvidenceFiles:prev.flatEvidenceFiles,sha256:sha(json([prev.sha256,rows,current.directories.map(x=>relative(x.path)).sort()])),
  identitySha256:sha(json([prev.identitySha256,current]))};
}
export function auditCloseout(){
 const previous=previousAudit();
 const archived=name=>path.join(priorRun26,name);
 const summaryPath=archived('execution-verification.json');
 const index=path.relative(repo,summaryPath).replaceAll('\\','/');
 same(execFileSync('git',['show',lock26+':'+index],{cwd:repo}),b(summaryPath));
 const run26=read(summaryPath), manifest26=read(archived('manifest.json'));
 same([run26.checkpoints.B01,run26.checkpoints.B02,run26.checkpoints.B03,run26.checkpoints.B04,run26.parse.navigation,run26.parse.intendedActivations],
  ['PASS','PASS','PASS','PARTIAL','RETURNED_TO_02',1]);
 same([run26.group.seq,run26.group.submitted,run26.faultReadback.quickIntentPresent,run26.faultReadback.intentPresent,
  run26.faultReadback.responsePresent,run26.faultReadback.ackPresent,run26.faultReadback.nextRequestPresent],
  [31,true,false,false,true,false,false]);
 same(Object.values(run26.decisions).map(row=>row.seq),[47,48,49,50,51,52]);
 same(['step04-enterprise-apply','step04-email-apply','step04-name-batch-apply'].map(id=>run26.sequence[id]),[54,56,58]);
 same([run26.keep.quickIntentPresent,run26.keep.writeIntentPresent,run26.main.checkpointCount],[true,true,39]);
 same([run26.parse.completedResultsVerified,run26.parse.audit.pages,run26.parse.witnessIds],[6,2,['parse-evidence']]);
 same([run26.main.dispatches,run26.network.dispatches,run26.main.closeStatus,run26.main.closes.map(x=>[x.status,x.forceUsed])],
  [1,1,'CLOSED',[['CLOSED',false]]]);
 same([run26.main.requests,run26.main.status,run26.main.fault.stage,run26.main.fault.phase,run26.main.fault.code,run26.main.operatorRequests],
  [63,'STOPPED','review-evidence','ack','R18_UNCLASSIFIED_EXCEPTION',2]);
 same(run26.main.hostFault,'R18_OPERATOR_EVIDENCE_TIMEOUT');
 same([run26.manual.plan.seq,run26.manual.apply.seq,run26.manual.revoke.seq],[60,61,62]);
 const {plan,apply,revoke}=run26.manual;
 same([plan.readback.ready,plan.readback.materialItemMatches,apply.readback.ruleRowCount,revoke.readback.ruleAlreadyWithdrawn],
  [true,true,1,true]);
 const review=read(archived('state/main/response-63.json'));
 same([review.id,review.seq,review.report.status,review.report.workspaceId],['review-evidence',63,'AWAITING_EVIDENCE',run26.workspaceId]);
 same(run26.lateOperatorConfirmation.witnessAccepted,false);
 same([run26.network.status,run26.protection.host,run26.protection.guest,run26.protection.flatEvidence],
  ['R18_OFFLINE_CONTEXT_PASS','MATCH','MATCH','MATCH']);
 same(sha(b(archived('manifest.json'))),run26.manifestSha256);
 const evidence=Object.entries(run26.evidence);
 same(evidence.length,856);
 for(const [name,digest] of evidence){
  assert(!path.isAbsolute(name)&&!name.split('/').includes('..'));
  same(sha(b(archived(name))),digest);
 }
 const xmlPins={};
 for(const branch of ['main','network']){
  const dir='state/'+branch+'/';
  const task=branch==='main'?manifest26.task:manifest26.networkTask;
  same(run26[branch].remaining,false);
  same(run26[branch].forceUsed,false);
  const xmlSha256=sha(b(archived(dir+'task.xml')));
  same(xmlSha256,run26[branch].xmlSha256);
  same(read(archived(dir+'cleanup.json')),{task,remaining:false,forceUsed:false,xmlSha256});
  xmlPins[branch]=xmlSha256;
 }
 for(const p of [manifest26.guestRoot,manifest26.networkRoot,manifest26.outputRoot]){
  assert(guestProtection.additionalRoots.includes(p)&&!protectedAbsentRoots.includes(p));
 }
 return {...previous,run26:{commit:lock26,evidenceBindings:evidence.length,remaining:false,networkRemaining:false,
  starts:1,closeStatus:'CLOSED',xmlSha256:xmlPins.main,networkXmlSha256:xmlPins.network}};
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

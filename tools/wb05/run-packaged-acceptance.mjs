import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {mkdir,mkdtemp,readFile,writeFile,cp,readdir,rm,stat} from 'node:fs/promises';
import {join,resolve,relative,dirname,basename} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {PROFILES,EXCLUSIONS,ARCHIVE_ROOT} from '../portable/profile.mjs';
import {selectRoots} from '../portable/walk.mjs';
import {runJourneyProcess} from '../portable/journey-process.mjs';
import {packagedFirstOutcome} from '../portable/packaged-release-ipc-report.mjs';
const repo=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),evidence=join(repo,'artifacts/WB-05');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const streamSha=path=>new Promise((done,fail)=>{const hash=createHash('sha256');createReadStream(path).on('data',b=>hash.update(b)).on('error',fail).on('end',()=>done(hash.digest('hex')));});
async function sourceBindings(){const paths=['tools/wb05/run-packaged-acceptance.mjs','tools/portable/profile.mjs','tools/portable/walk.mjs','tools/portable/journey-process.mjs',
  'tools/portable/packaged-release-ipc-report.mjs','tests/fixtures/WB-04/synthetic-small-scan.pdf'];
 const walk=async directory=>{for(const item of await readdir(join(repo,directory),{withFileTypes:true})){const path=`${directory}/${item.name}`;
   if(item.isDirectory())await walk(path);else if(/\.(?:ts|tsx|css|cs|mjs|py|json)$/u.test(item.name))paths.push(path);}};
 for(const directory of ['desktop','python-core/desensitizer_core','tools/portable/journey'])await walk(directory);
 return Object.fromEntries(await Promise.all(paths.sort().map(async path=>[path,sha(await readFile(join(repo,path)))])));}
export function validPackagedWB05(value){
 const names=['extract','first','publish','restart'];return value?.scope==='wb05-packaged-real-ipc-ui'&&value.status==='passed'&&value.productionReady===false&&
  names.every(name=>value.phases.filter(row=>row.name===name&&row.exitCode===0&&!row.signal&&!row.timedOut&&!row.abandoned&&row.launchError===null).length===1)&&
  value.phases.length===4&&value.storageFormat==='activation-v2'&&value.archive.before===value.archive.after&&/^[a-f0-9]{64}$/.test(value.archive.before)&&
  Object.keys(value.packageBindings).length>20&&Object.values(value.packageBindings).every(row=>row.current===row.packaged&&/^[a-f0-9]{64}$/.test(row.current))&&
  Object.keys(value.sourceBindingsBefore).length>100&&JSON.stringify(value.sourceBindingsBefore)===JSON.stringify(value.sourceBindingsAfter)&&
  packagedFirstOutcome(value.phases.find(row=>row.name==='first'),value.fixture,{[value.fixture.source]:value.fixture.sha256}).ok&&
  value.phases.find(row=>row.name==='publish').transcript.checks.signedThroughUi===true&&
  ['persistedPublication','isolatedMaterialRead','revokedLeaseRefused','currentVersionDisplayed'].every(key=>value.phases.find(row=>row.name==='restart').transcript.checks[key]===true)&&
  value.cleanup.absent===true&&value.cleanup.nativeJournalCount===0&&value.cleanup.caseLeaseCount===0;
}
async function main(){
 const runId=randomUUID(),root=await mkdtemp(join(tmpdir(),'wb05-packaged-'));assert.equal(dirname(root),resolve(tmpdir()));assert.match(basename(root),/^wb05-packaged-[A-Za-z0-9]+$/u);
 const archive=resolve('releases/portable/legal-redactor-portable-full-wb05-candidate.zip'),report={scope:'wb05-packaged-real-ipc-ui',runId,status:'running',
   productionReady:false,startedAt:new Date().toISOString(),archive:{path:relative(repo,archive).replaceAll('\\','/'),before:await streamSha(archive),after:null},
   sourceBindingsBefore:await sourceBindings(),sourceBindingsAfter:{},packageBindings:{},phases:[],cleanup:{path:root,absent:false,nativeJournalCount:null,caseLeaseCount:null}};
 const reportPath=join(evidence,`packaged-acceptance-${runId}.json`),save=()=>writeFile(reportPath,JSON.stringify(report,null,2)+'\n');await save();
 const child=async(command,args,env,limitMs,name)=>{console.log(`WB05 packaged phase: ${name}`);const row=await runJourneyProcess(command,args,
   {cwd:root,env,limitMs,name,outputPath:join(evidence,`packaged-${name}-${runId}.log`)});report.phases.push(row);await save();assert.equal(row.exitCode,0,name);assert.equal(row.signal,null);assert.equal(row.timedOut,false);return row;};
 try{
   const unpack=join(root,'package');await mkdir(unpack);await child(join(process.env.SystemRoot,'System32/tar.exe'),['-xf',archive,'-C',unpack],process.env,1800000,'extract');
   const packageRoot=join(unpack,ARCHIVE_ROOT),selected=selectRoots(PROFILES.find(row=>row.id==='full').roots.filter(row=>['app','native','engine'].includes(row.role)),{exclusions:EXCLUSIONS,rootDir:repo}).selected;
   for(const item of selected){const current=sha(await readFile(join(repo,item.path))),packaged=sha(await readFile(join(packageRoot,item.path)));report.packageBindings[item.path]={current,packaged};assert.equal(current,packaged,`package drift ${item.path}`);}
   const local=join(root,'local'),parent=join(root,'case'),firstDriver=join(root,'first-driver'),uiDriver=join(root,'ui-driver'),saved=join(root,'saved.json');
   await mkdir(local);await mkdir(parent);await cp(join(repo,'tools/portable/journey'),firstDriver,{recursive:true});await cp(firstDriver,uiDriver,{recursive:true});
   await cp(join(repo,'tools/portable/journey/release-ui-main.mjs'),join(uiDriver,'main.mjs'));
   const identity=JSON.parse(await readFile(join(packageRoot,'package.json'),'utf8'));await writeFile(join(uiDriver,'package.json'),JSON.stringify({name:identity.name,version:identity.version,type:'module',main:'./main.mjs'}));
   const fixtureSource='tests/fixtures/WB-04/synthetic-small-scan.pdf',bytes=await readFile(join(repo,fixtureSource)),material=join(root,'synthetic-small-scan.pdf');await writeFile(material,bytes);
   const fixture={source:fixtureSource,sha256:sha(bytes),bytes:bytes.length,pages:2};report.fixture=fixture;
   const env={...process.env,LOCALAPPDATA:local};delete env.ELECTRON_RUN_AS_NODE;delete env.ELECTRON_RENDERER_URL;
   const executable=join(packageRoot,'runtime/electron/electron.exe'),firstPath=join(evidence,`packaged-first-${runId}.json`);
   const first=await child(executable,[firstDriver,`--user-data-dir=${join(root,'profile-first')}`,'--disable-gpu'],{...env,T094_PACKAGE:packageRoot,T094_RESULT:firstPath,
     T094_SESSION:'first',T094_CASE_DIR:parent,T094_MATERIALS:JSON.stringify([material]),T094_ROUTE_MODE:'force-mineru',T094_WATCHDOG_MS:'2400000'},2460000,'first');
   first.transcript=JSON.parse(await readFile(firstPath,'utf8'));const assessed=packagedFirstOutcome(first,fixture,{[fixtureSource]:fixture.sha256});assert.equal(assessed.ok,true,assessed.message);
   const workspaceId=first.transcript.workspaceId,caseRoot=join(local,'CaseRedactor/workspaces',workspaceId),config=JSON.parse(await readFile(join(caseRoot,'00_任务配置/versions/00000001.json'),'utf8'));
   assert.equal(config.schemaVersion,2);report.storageFormat='activation-v2';report.workspaceId=workspaceId;
   const catalog=await readFile(join(repo,'contracts/sensitive/category-catalog-v1.json'),'utf8');
   for(const session of ['publish','restart']){const resultPath=join(evidence,`packaged-${session}-${runId}.json`),phase=await child(executable,[uiDriver,`--user-data-dir=${join(root,`profile-${session}`)}`,'--disable-gpu'],
     {...env,WB05_UI:'1',WB04A_UI_PACKAGE:packageRoot,WB04A_UI_RESULT:resultPath,WB04A_UI_SESSION:session,WB04A_UI_SAVED:saved,WB04A_UI_WORKSPACE:workspaceId,
       WB04A_UI_CASE:caseRoot,WB04A_UI_PUBLISH_ROOT:config.publishRoot,WB04A_UI_CATALOG:catalog,WB04A_UI_MATERIALS:JSON.stringify(first.transcript.imported.map(row=>row.materialId)),
       WB04A_UI_SCREENSHOT:join(evidence,`packaged-${session}-${runId}.png`)},session==='publish'?5400000:2700000,session);
     phase.transcript=JSON.parse(await readFile(resultPath,'utf8'));assert.equal(phase.transcript.status,'passed');await save();}
   const paths=[join(local,'CaseRedactor/workspaces/.sidecar-runtime'),join(local,'CaseRedactor/workspaces/.mineru-runtime'),...['first','publish','restart'].map(s=>join(root,`profile-${s}/engine/recovery`))];
   let journalCount=0;for(const path of paths){try{journalCount+=(await readdir(path)).length;}catch(error){if(error.code!=='ENOENT')throw error;}}
   report.cleanup.nativeJournalCount=journalCount;try{await stat(join(caseRoot,'04_审计与恢复/.path-lease.json'));report.cleanup.caseLeaseCount=1;}catch(error){if(error.code!=='ENOENT')throw error;report.cleanup.caseLeaseCount=0;}
   assert.equal(journalCount,0);assert.equal(report.cleanup.caseLeaseCount,0);report.archive.after=await streamSha(archive);report.sourceBindingsAfter=await sourceBindings();
   assert.equal(validPackagedWB05({...report,status:'passed',cleanup:{...report.cleanup,absent:true}}),true);
   await rm(root,{recursive:true,force:true,maxRetries:20,retryDelay:500});report.cleanup.absent=true;report.status='passed';
 }catch(error){report.status='failed';report.failure=String(error?.stack??error);report.archive.after=await streamSha(archive);}
 report.endedAt=new Date().toISOString();await save();if(validPackagedWB05(report))await writeFile(join(evidence,'packaged-acceptance.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({status:report.status,reportPath,cleanup:report.cleanup,failure:report.failure}));if(!validPackagedWB05(report))process.exitCode=1;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();

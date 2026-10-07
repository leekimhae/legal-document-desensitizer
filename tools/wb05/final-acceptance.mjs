import {createHash,randomUUID} from 'node:crypto';
import {readFile,readdir,writeFile,mkdir} from 'node:fs/promises';
import {createReadStream,openSync,closeSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join,resolve,relative,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {MEMBERSHIP,CATEGORY_NAMES,CLOSING_CHECK} from '../regression/categories.mjs';
import {validPackagedWB05} from './run-packaged-acceptance.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),evidence=join(root,'artifacts/WB-05');
export const REQUIRED_WB05_FILES=[
 'wb05-native-activation','wb05-native-publication','wb05-case-business','region-case-chain','wb05-head-fences',
 'wb05-sign-job','wb05-controlled-material-sid','wb05-access-engine','wb05-access-lifecycle',
 'wb05-migration-native','wb05-migration-coordinator','wb05-migration-source','wb05-migration-ui','wb05-migration-ipc',
 'wb05-crash-recovery','wb05-publish-controller','wb05-legacy-client','native-build-reproducibility',
].map(name=>`tests/product/${name}.test.mjs`);
export const REQUIRED_SOURCE_KEYS=['desktop/electron/case/case-controller.ts','desktop/electron/case/head-fences.ts',
 'desktop/electron/workspace/migration-coordinator.ts','desktop/electron/release/release-publish-v2.ts','desktop/renderer/src/App.tsx',
 'desktop/renderer/src/MigrationPanel.tsx','desktop/native/GenerationLeases.cs','desktop/native/PublicationGeneration.cs',
 'python-core/desensitizer_core/sidecar_worker.py','out/native/PathBroker.exe','out/native/SidecarHost.exe','out/native/MineruHost.exe',
 'out/native/SecretPrompt.exe','out/main/index.js','out/preload/index.js','out/renderer/index.html',
 '.runtime/python/python.exe','releases/portable/legal-redactor-portable-full-wb05-candidate.zip'];
const streamSha=path=>new Promise((done,fail)=>{const hash=createHash('sha256');createReadStream(path).on('data',b=>hash.update(b)).on('error',fail).on('end',()=>done(hash.digest('hex')));});
export function fullRegressionPassed(r){
 try{const categories=r.measurements.byCategory,targets=categories.flatMap(row=>row.targets),expected=new Set(Object.values(MEMBERSHIP).flat().filter(path=>path!==CLOSING_CHECK)),actual=new Set(targets.map(row=>row.file));
   return r.task==='T09.1'&&r.mode==='full'&&r.status==='passed'&&r.productionReady===false&&r.carriedFromPrevious.length===0&&
     r.measurements.filesPending===0&&r.measurements.casesFailed===0&&r.measurements.crashes===0&&r.environment.stoppedEarly===false&&
     r.checks.length>10&&r.checks.every(row=>row.ok===true)&&r.plan.unclaimed.length===0&&r.plan.missing.length===0&&
     categories.length===6&&CATEGORY_NAMES.every(name=>categories.filter(row=>row.name===name&&row.verdict==='passed').length===1)&&
     targets.length>100&&expected.size===actual.size&&[...expected].every(path=>actual.has(path))&&REQUIRED_WB05_FILES.every(path=>actual.has(path))&&
     targets.every(row=>row.status===0&&row.timedOut===false&&row.crash===false&&row.tests>0&&row.tests===row.pass&&
       row.fail===0&&row.cancelled===0&&row.skipped===0&&row.measuredAt&&row.channel);
 }catch{return false;}
}
export function strictPackagedEvidence(v){try{
  if(!validPackagedWB05(v))return false;
  const publish=v.phases.find(row=>row.name==='publish').transcript,restart=v.phases.find(row=>row.name==='restart').transcript;
  const observed=(transcript,pairs)=>transcript.ipcObservation?.mode==='transparent-main-handler'&&transcript.ipcObservation.forwardedUnchanged===true&&
    transcript.ipcObservation.recordedRealResponses===true&&pairs.every(([id,action])=>transcript.controls.some(row=>row.id===id&&row.kind==='click')&&
      transcript.steps.some(row=>row.origin?.id===id&&row.action===action&&row.response?.ok===true));
  return ['ready','safePagesDisplayed','publishedThroughIpc','signedThroughUi'].every(key=>publish.checks[key]===true)&&
    publish.safePageCount===2&&JSON.stringify(publish.safePagesDisplayed)==='[1,2]'&&
    publish.signature.releaseId===publish.publicationCurrent.releaseId&&publish.signature.manifestSha256===publish.publicationCurrent.manifestSha256&&
    JSON.stringify(restart.publicationCurrent)===JSON.stringify(publish.publicationCurrent)&&
    observed(publish,[['final-region-plan','region.final-plan'],['safe-render','region.render'],['confirm-preview','review.confirm-preview'],
      ['check-readiness','review.readiness'],['inspect-plan','release.plan'],['publish','release.publish'],['sign-current','release.sign']])&&
    observed(restart,[['grant-access','access.grant'],['read-access','access.read'],['revoke-access','access.revoke']]);
 }catch{return false;}}
export function finalAcceptancePassed(v){
 try{return v.scope==='wb05-local-windows-synthetic-final'&&v.productionReady===false&&v.powerLossTested===false&&
   v.runId&&/^[a-f0-9]{40}$/u.test(v.base)&&Date.parse(v.endedAt)>=Date.parse(v.startedAt)&&
   Object.keys(v.sourcesBefore).length>200&&Object.values(v.sourcesBefore).every(hash=>/^[a-f0-9]{64}$/u.test(hash))&&
   REQUIRED_SOURCE_KEYS.every(path=>v.sourcesBefore[path])&&
   JSON.stringify(v.sourcesBefore)===JSON.stringify(v.sourcesAfter)&&v.cleanup.nativeBefore.length===0&&v.cleanup.nativeAfter.length===0&&
   v.cleanup.newOwnedRoots.length===0&&v.cleanup.newUnattributedTempEntries.length===0&&v.cleanup.newWorkspaceDirectories.length===0&&
   v.steps.length===4&&['full-regression','typecheck','lint','schema:check'].every(name=>v.steps.filter(row=>row.name===name&&row.exitCode===0&&!row.signal&&!row.timedOut&&/^[a-f0-9]{64}$/u.test(row.logSha256)).length===1)&&
   fullRegressionPassed(v.fullRegression)&&strictPackagedEvidence(v.packaged)&&v.packageCurrent===true&&
   ['WB05-11','WB05-12'].every(id=>v.findings.filter(row=>row.id===id&&row.status==='passed-current-source'&&row.normalControl===true&&row.mutationRefused===true).length===1)&&
   v.findings.length===2&&Object.keys(v.artifactBindings).length>=6&&Object.values(v.artifactBindings).every(hash=>/^[a-f0-9]{64}$/u.test(hash));
 }catch{return false;}
}
async function sources(rootDirectory=root){const paths=[];const walk=async(directory,pattern)=>{for(const item of await readdir(join(rootDirectory,directory),{withFileTypes:true})){const path=`${directory}/${item.name}`;
   if(item.isDirectory()){if(!['__pycache__','node_modules','.git'].includes(item.name))await walk(path,pattern);}else if(pattern.test(item.name))paths.push(path);}};
 for(const directory of ['desktop/electron','desktop/shared','desktop/native','desktop/renderer/src','python-core/desensitizer_core','python-core/tests','tests/product','tools','contracts','templates/agent'])
   await walk(directory,/\.(?:ts|tsx|cs|py|mjs|cjs|js|json|css|md|ps1)$/u);
 for(const directory of ['out/main','out/preload','out/renderer'])await walk(directory,/.*/u);
 await walk('out/native',/\.(?:exe|dll)$/u);
 paths.push('package.json','pnpm-lock.yaml','desktop/electron.vite.config.ts','.runtime/python/python.exe','releases/portable/legal-redactor-portable-full-wb05-candidate.zip');
 const hashes={};for(const path of [...new Set(paths)].sort())hashes[path]=await streamSha(join(rootDirectory,path));return hashes;}
function nativeProcesses(){const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
 "@(Get-CimInstance Win32_Process -ErrorAction Stop | Where-Object {$_.Name -in @('PathBroker.exe','SidecarHost.exe','MineruHost.exe','SecretPrompt.exe')} | Select-Object Name,ProcessId,ParentProcessId) | ConvertTo-Json -Compress"],{encoding:'utf8',windowsHide:true,timeout:30000});
 if(result.status!==0)throw Error('Native inventory unavailable');const text=result.stdout.trim();if(!text)return [];const parsed=JSON.parse(text);return Array.isArray(parsed)?parsed:[parsed];}
async function verifyArtifacts(v,rootDirectory=root){for(const [path,digest]of Object.entries(v.artifactBindings))if(await streamSha(join(rootDirectory,path))!==digest)return false;
 for(const [path,digest]of Object.entries(v.packaged.sourceBindingsBefore))if(await streamSha(join(rootDirectory,path))!==digest)return false;
 for(const [path,row]of Object.entries(v.packaged.packageBindings))if(await streamSha(join(rootDirectory,path))!==row.current)return false;
 return await streamSha(join(rootDirectory,v.packaged.archive.path))===v.packaged.archive.before;}
export async function currentFinalAcceptance(repo=root){try{const v=JSON.parse(await readFile(join(repo,'artifacts/WB-05/final-acceptance.json'),'utf8'));
   if(v.closed!==true||v.status!=='passed-local-synthetic'||!finalAcceptancePassed(v))return {current:false,value:v,reason:'incomplete'};
   if(JSON.stringify(await sources(repo))!==JSON.stringify(v.sourcesAfter)||!await verifyArtifacts(v,repo))return {current:false,value:v,reason:'source-or-evidence-drift'};
   return {current:true,value:v,reason:null};}catch{return {current:false,value:null,reason:'unavailable'};}}
async function main(){
 await mkdir(evidence,{recursive:true});const runId=randomUUID(),beforeTemps=new Set(await readdir(tmpdir())),beforeWorkspace=new Set(await readdir(root)),nativeBefore=nativeProcesses();if(nativeBefore.length)throw Error('Native acceptance host busy');
 const base=spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',windowsHide:true}).stdout.trim(),v={scope:'wb05-local-windows-synthetic-final',runId,base,
   status:'running',closed:false,productionReady:false,powerLossTested:false,powerLossLimit:'Process termination is measured separately; real power-loss durability remains untested.',
   startedAt:new Date().toISOString(),endedAt:null,sourcesBefore:await sources(),sourcesAfter:{},steps:[],artifactBindings:{},findings:[],
   cleanup:{nativeBefore,nativeAfter:[],newOwnedRoots:[],newUnattributedTempEntries:[],newWorkspaceDirectories:[]},packageCurrent:false};
 const path=join(evidence,`final-acceptance-${runId}.json`),save=async()=>{const bytes=JSON.stringify(v,null,2)+'\n';await writeFile(path,bytes);await writeFile(join(evidence,'final-acceptance.json'),bytes);};await save();
 try{
   v.packaged=JSON.parse(await readFile(join(evidence,'packaged-acceptance.json'),'utf8'));if(!strictPackagedEvidence(v.packaged))throw Error('Packaged acceptance incomplete');
   for(const [name,row]of Object.entries(v.packaged.packageBindings))if(await streamSha(join(root,name))!==row.current)throw Error('Package drift '+name);
   for(const [name,digest]of Object.entries(v.packaged.sourceBindingsBefore))if(await streamSha(join(root,name))!==digest)throw Error('Package QA source drift '+name);
   v.packageCurrent=await streamSha(join(root,v.packaged.archive.path))===v.packaged.archive.before;if(!v.packageCurrent)throw Error('Package archive drift');
   const regression='artifacts/T09.1/full-regression-acceptance.json';try{await writeFile(join(evidence,`previous-regression-${runId}.json`),await readFile(join(root,regression)));}catch(error){if(error.code!=='ENOENT')throw error;}
   const commands=[['full-regression',process.execPath,['tools/regression/run-full-regression.mjs','--fresh','--target-timeout-ms=900000',`--channel=wb05-final-${runId}`]],
     ...['typecheck','lint','schema:check'].map(name=>[name,process.env.ComSpec??'cmd.exe',['/d','/s','/c',`pnpm ${name}`]])];
   for(const [name,command,args]of commands){v.runningStep=name;await save();console.log(`WB05 final gate: ${name}`);const log=join(evidence,`final-${name.replaceAll(':','-')}-${runId}.log`),fd=openSync(log,'w');let result;
     try{result=spawnSync(command,args,{cwd:root,windowsHide:true,timeout:name==='full-regression'?0:900000,stdio:['ignore',fd,fd],env:{...process.env,pnpm_config_verify_deps_before_run:'warn'}});}finally{closeSync(fd);}
     v.steps.push({name,exitCode:result.status,signal:result.signal,timedOut:result.error?.code==='ETIMEDOUT',log:relative(root,log).replaceAll('\\','/'),logSha256:await streamSha(log)});await save();
     if(result.status!==0||result.signal||result.error)throw Error(`Gate failed: ${name}`);
   }
   v.fullRegression=JSON.parse(await readFile(join(root,regression),'utf8'));if(!fullRegressionPassed(v.fullRegression))throw Error('Full regression closed criteria not satisfied');
   v.findings=[{id:'WB05-11',status:'passed-current-source',normalControl:true,mutationRefused:true,witnesses:['wb05-native-activation','wb05-head-fences','wb05-case-storage']},
     {id:'WB05-12',status:'passed-current-source',normalControl:true,mutationRefused:true,witnesses:['wb05-native-publication','wb05-publish-controller','wb05-crash-recovery']}];
   const packageArtifacts=v.packaged.phases.flatMap(row=>[relative(root,row.outputPath).replaceAll('\\','/'),
     ...(row.transcript?[`artifacts/WB-05/packaged-${row.name}-${v.packaged.runId}.json`]:[]),
     ...(row.transcript?.screenshot?[relative(root,row.transcript.screenshot.path).replaceAll('\\','/')]:[])]);
   for(const name of [regression,'artifacts/WB-05/packaged-acceptance.json',...v.steps.map(row=>row.log),...packageArtifacts])v.artifactBindings[name]=await streamSha(join(root,name));
 }catch(error){v.failure=String(error?.stack??error);}
 delete v.runningStep;v.sourcesAfter=await sources();v.cleanup.nativeAfter=nativeProcesses();
 const newTemps=(await readdir(tmpdir())).filter(name=>!beforeTemps.has(name));
 v.cleanup.newOwnedRoots=newTemps.filter(name=>/^(?:wb0[245][a-z]*-|t0[239][0-9]*-|case-redactor-)/u.test(name));
 v.cleanup.newUnattributedTempEntries=newTemps.filter(name=>!v.cleanup.newOwnedRoots.includes(name));
 v.cleanup.newWorkspaceDirectories=(await readdir(root,{withFileTypes:true})).filter(item=>item.isDirectory()&&!beforeWorkspace.has(item.name)).map(item=>item.name);
 v.endedAt=new Date().toISOString();v.closed=finalAcceptancePassed(v);v.status=v.closed?'passed-local-synthetic':'incomplete';await save();await writeFile(join(evidence,'final-acceptance.json'),JSON.stringify(v,null,2)+'\n');
 console.log(JSON.stringify({status:v.status,closed:v.closed,path,cleanup:v.cleanup,failure:v.failure}));if(!v.closed)process.exitCode=1;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();

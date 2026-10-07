import {createHash} from 'node:crypto';
import {readFile,readdir,writeFile,mkdir} from 'node:fs/promises';
import {openSync,closeSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve,join,relative,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const evidence=join(root,'artifacts/WB-05');
const tests=[
 'wb05-case-storage','wb05-publication-store','wb05-publication-manifest','wb05-private-candidate',
 'wb05-preparer-grant','wb05-prepare-protocol','wb05-publication-plan-binding','wb05-publication-intent',
 'wb05-publish-controller','wb05-publication-status','wb05-publication-recover',
 'release-plan-controller','release-publish-controller','release-rollback-controller','release-adoption-controller',
 'release-adoption-unsafe-outcome','release-discard-controller','release-status-engine-contract',
 'release-publication-lock','path-grants','workspace-store','release-ipc-contract',
].map(name=>`tests/product/${name}.test.mjs`);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function files(directory,extension){const result=[];
 for(const item of await readdir(join(root,directory),{withFileTypes:true})){const path=`${directory}/${item.name}`;
  if(item.isDirectory()){if(item.name!=='__pycache__')result.push(...await files(path,extension));}
  else if(extension.test(item.name))result.push(path);}
 return result;}
async function sources(){const names=new Set([
 ...await files('desktop/electron',/\.ts$/),...await files('desktop/shared',/\.ts$/),...await files('desktop/native',/\.cs$/),
 ...await files('python-core/desensitizer_core',/\.py$/),...await files('tools/windows',/\.mjs$/),...await files('contracts/ipc',/\.json$/),
 ...await files('tests/product',/\.mjs$/),...await files('python-core/tests',/\.py$/),
 ...tests,'tests/product/wb05-prepare-engine.test.mjs','tests/product/fixtures/publication-v2-fixture.mjs','tests/product/wb05-runtime-privacy.mjs',
 'python-core/tests/test_publish_prepare_v2.py','python-core/tests/test_publish_plan_worker.py','python-core/tests/test_publish_sealed_package_worker.py',
 'python-core/tests/test_publish_sealed_case_binding.py','tools/wb05/verify-publication-integration.mjs','tests/product/wb05-publication-integration-proof.test.mjs',
 'package.json','desktop/tsconfig.node.json','desktop/tsconfig.web.json','out/native/PathBroker.exe','out/native/SidecarHost.exe','.runtime/python/python.exe',
 ]);const values={};for(const name of [...names].sort())values[name]=sha(await readFile(join(root,name)));return values;}
function nativeProcesses(){const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
 "@(Get-CimInstance Win32_Process -ErrorAction Stop | Where-Object {$_.Name -in @('PathBroker.exe','SidecarHost.exe','MineruHost.exe')} | Select-Object Name,ProcessId,ParentProcessId) | ConvertTo-Json -Compress"],
 {encoding:'utf8',windowsHide:true,timeout:30000});if(result.status!==0)throw Error('Native process inventory unavailable');
 const text=result.stdout.trim();if(!text)return [];const parsed=JSON.parse(text);return Array.isArray(parsed)?parsed:[parsed];}
function totals(text){const python=text.match(/\bRan (\d+) tests? in /);
 if(python){const tests=Number(python[1]),skipped=Number(text.match(/skipped=(\d+)/)?.[1]??0),ok=/^OK(?: \(skipped=\d+\))?\r?$/m.test(text);
  return {tests,pass:ok?tests-skipped:0,fail:ok?0:1,cancelled:0,skipped,todo:0};}
 const values={};for(const key of ['tests','pass','fail','cancelled','skipped','todo']){
  const matches=[...text.matchAll(new RegExp(`^# ${key} (\\d+)\\r?$`,'gm'))];if(matches.length!==1)return null;values[key]=Number(matches[0][1]);}
 return values;}
export function validPublicationIntegrationProof(value){
 const names=['scoped','isolated-prepare','test_publish_prepare_v2.py','test_publish_plan_worker.py','test_publish_sealed_package_worker.py','test_publish_sealed_case_binding.py','typecheck','lint','schema:check'];
 return value.scope==='publication-integration-development-checkpoint'&&value.closed===false&&value.productionReady===false&&
  ['fullBusinessJourney','signingVerified','controlledAuthorizationVerified','migrationVerified','formalWB051112'].every(key=>value[key]===false)&&
  Number.isFinite(Date.parse(value.startedAt))&&Number.isFinite(Date.parse(value.endedAt))&&Date.parse(value.endedAt)>=Date.parse(value.startedAt)&&
  /^[a-f0-9]{40}$/.test(value.base)&&value.steps.length===names.length&&names.every(name=>value.steps.filter(step=>step.name===name).length===1)&&Object.keys(value.sourcesBefore).length>100&&
  Object.values(value.sourcesBefore).every(hash=>/^[a-f0-9]{64}$/.test(hash))&&
  JSON.stringify(value.sourcesBefore)===JSON.stringify(value.sourcesAfter)&&value.cleanup.newOwnedRoots.length===0&&value.cleanup.nativeProcesses.length===0&&
  value.steps.every(step=>step.exitCode===0&&!step.signal&&(!step.totals||step.totals.tests>0&&step.totals.tests===step.totals.pass&&
   step.totals.fail===0&&step.totals.cancelled===0&&step.totals.skipped===0&&step.totals.todo===0))&&
  names.slice(0,6).every(name=>value.steps.some(step=>step.name===name&&step.totals));
}
async function main(){
 await mkdir(evidence,{recursive:true});const beforeTemps=new Set(await readdir(tmpdir()));
 if(nativeProcesses().length)throw Error('Native acceptance host busy');
 const base=spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',windowsHide:true}).stdout.trim();
 const value={scope:'publication-integration-development-checkpoint',base,startedAt:new Date().toISOString(),endedAt:null,status:'running',
  closed:false,productionReady:false,fullBusinessJourney:false,signingVerified:false,controlledAuthorizationVerified:false,migrationVerified:false,
  formalWB051112:false,steps:[],sourcesBefore:await sources(),sourcesAfter:{},cleanup:{newOwnedRoots:[],nativeProcesses:[]}};
 const destination=join(evidence,'publication-integration-verification.json');
 const save=()=>writeFile(destination,JSON.stringify(value,null,2)+'\n');await save();
 const steps=[['scoped',process.execPath,['--experimental-strip-types','--test','--test-reporter=tap','--test-concurrency=1',...tests,'tests/product/wb05-publication-integration-proof.test.mjs']],
  ['isolated-prepare',process.execPath,['--experimental-strip-types','--test','--test-reporter=tap','--test-concurrency=1','tests/product/wb05-prepare-engine.test.mjs']],
  ...['test_publish_prepare_v2.py','test_publish_plan_worker.py','test_publish_sealed_package_worker.py','test_publish_sealed_case_binding.py'].map(pattern=>
   [pattern,join(root,'.runtime/python/python.exe'),['-X','utf8','-B','-m','unittest','discover','-s','python-core/tests','-p',pattern]]),
  ...['typecheck','lint','schema:check'].map(name=>[name,process.env.ComSpec||'cmd.exe',['/d','/s','/c',`pnpm ${name}`]])];
 for(const [name,command,args]of steps){const log=join(evidence,`publication-integration-${name.replaceAll(':','-')}.log`),fd=openSync(log,'w');
  value.runningStep=name;await save();process.stdout.write(`Starting ${name}\n`);
  let result;try{result=spawnSync(command,args,{cwd:root,windowsHide:true,timeout:900000,stdio:['ignore',fd,fd],env:{...process.env,pnpm_config_verify_deps_before_run:'warn'}});}finally{closeSync(fd);}
  const output=await readFile(log,'utf8');const step={name,command:[command,...args],exitCode:result.status,signal:result.signal,log:relative(root,log).replaceAll('\\','/'),totals:totals(output)};
  value.steps.push(step);await save();process.stdout.write(`${name}: exit ${result.status}\n`);
  if(result.status!==0||result.signal||step.totals&&(step.totals.tests!==step.totals.pass||step.totals.fail||step.totals.cancelled||step.totals.skipped||step.totals.todo))break;
 }
 value.sourcesAfter=await sources();value.cleanup={newOwnedRoots:(await readdir(tmpdir())).filter(name=>!beforeTemps.has(name)&&/^(wb0[45][a-z]*-|t021-|t023-)/.test(name)),nativeProcesses:nativeProcesses()};
 delete value.runningStep;value.endedAt=new Date().toISOString();value.status=validPublicationIntegrationProof(value)?'checks-passed':'incomplete';await save();
 process.stdout.write(JSON.stringify({status:value.status,steps:value.steps.length,sourceFiles:Object.keys(value.sourcesBefore).length,cleanup:value.cleanup})+'\n');
 if(value.status!=='checks-passed')process.exitCode=1;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();

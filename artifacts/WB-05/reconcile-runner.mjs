import { readFileSync, writeFileSync, readdirSync, existsSync, rmSync, rmdirSync } from 'node:fs';
import { resolve, join, dirname, relative, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
const root=process.cwd(),prefix='artifacts/WB-05/reconcile-',sha=x=>createHash('sha256').update(x).digest('hex');
const tests=['wb05-activation-contract','wb05-generation-store','wb05-native-activation','native-path-broker',
  'wb05-mapping-race','native-build-reproducibility','wb05-generation-recovery','wb05-generation-commit',
  'case-idempotency','case-engine-integration','case-engine-refusal-contract','wb05-v2-workspace','wb05-implementation-dashboard']
  .map(x=>`tests/product/${x}.test.mjs`);
const sources=new Set(Object.keys(JSON.parse(readFileSync('artifacts/WB-05/workspace-registration-verification.json')).sourceBindings));
for(const path of tests)sources.add(path);
for(const folder of ['python-core/desensitizer_core','contracts']){
  const p=spawnSync('git',['ls-files',folder],{encoding:'utf8',windowsHide:true});if(p.status!==0)throw Error('tracked sources');
  for(const name of p.stdout.trim().split('\n'))if(name)sources.add(name);
}
sources.add('desktop/native/SecretPrompt.cs');
// Include direct and transitive local imports and builder reference inputs.
const queue=[...sources];for(let i=0;i<queue.length;i++){
  const file=queue[i];if(!/\.(?:ts|tsx|mjs|js)$/.test(file))continue;
  const text=readFileSync(file,'utf8');
  for(const match of text.matchAll(/['"]((?:\.{1,2}\/|references\/|python-core\/|contracts\/)[^'"\r\n]+\.(?:ts|tsx|mjs|js|json|py))['"]/g)){
    const candidate=match[1].startsWith('.')?resolve(dirname(file),match[1]):resolve(match[1]);
    const part=relative(root,candidate).replaceAll('\\','/');
    if(!part.startsWith('../')&&!isAbsolute(part)&&existsSync(candidate)&&!sources.has(part)){sources.add(part);queue.push(part);}
  }
}
const bindings=()=>Object.fromEntries([...sources].sort().map(p=>[p,sha(readFileSync(p))]));
const names=dir=>existsSync(dir)?readdirSync(dir,{withFileTypes:true}).filter(x=>x.isDirectory()).map(x=>x.name):[];
const owned=name=>/^(?:wb05-(?:activation|generations|generation-recovery|generation-commit|mapping-|v2-workspace|board)|wb02-idem-|case-engine-|native-rebuild-|t023-|wb03-page-chunks-|wb04-parent-acl-)/.test(name);
const finalizeOnly=process.argv.includes('--finalize-only');
const initial=finalizeOnly?JSON.parse(readFileSync(prefix+'source-before.json')):null;
const tempBefore=initial?.tempBefore??names(tmpdir()).filter(owned),recoveryRoot=resolve('.runtime/case-engine-recovery'),recoveryBefore=initial?.recoveryBefore??names(recoveryRoot);
function nativeProcesses(){
  const p=spawnSync('powershell.exe',['-NoProfile','-Command',"$p=@(Get-CimInstance Win32_Process -Filter \"name='PathBroker.exe' OR name='SidecarHost.exe' OR name='MineruHost.exe' OR name='SecretPrompt.exe'\" -ErrorAction Stop | Select-Object ProcessId,ParentProcessId,Name); ConvertTo-Json -InputObject $p -Compress"],{encoding:'utf8',windowsHide:true});
  if(p.status!==0)throw Error('ordinary native process inspection failed');return JSON.parse(p.stdout);
}
const nativeBefore=initial?.nativeBefore??nativeProcesses();if(nativeBefore.length)throw Error('native tests require an idle machine');
const startedAt=initial?.startedAt??new Date().toISOString(),before=initial?.sourceBindings??bindings();
if(!finalizeOnly)writeFileSync(prefix+'source-before.json',JSON.stringify({startedAt,sourceBindings:before,tempBefore,recoveryBefore,nativeBefore},null,2)+'\n');
const command=[process.execPath,'--experimental-strip-types','--test','--test-reporter=tap','--test-concurrency=1',...tests];
let output='',exitCode;
if(finalizeOnly){output=readFileSync(prefix+'verified.log','utf8');exitCode=Number(readFileSync(prefix+'verified.exit','utf8'));}
else{const child=spawn(command[0],command.slice(1),{windowsHide:true});
  child.stdout.on('data',x=>{output+=x;});child.stderr.on('data',x=>{output+=x;});
  exitCode=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);});
  writeFileSync(prefix+'verified.log',output);writeFileSync(prefix+'verified.exit',String(exitCode)+'\n');}
const after=bindings(),nativeAfter=nativeProcesses(),newTemps=names(tmpdir()).filter(x=>owned(x)&&!tempBefore.includes(x));
const newRecovery=names(recoveryRoot).filter(x=>!recoveryBefore.includes(x)),cleanupActions=[];
function safeOwned(path,base){const part=relative(resolve(base),resolve(path));if(!part||isAbsolute(part)||part.startsWith('..'))throw Error('cleanup boundary');}
if(exitCode===0&&nativeAfter.length===0){
  // Existing integration tests retain synthetic roots. Only this run's delta is removed.
  for(const name of newTemps){const target=join(tmpdir(),name);safeOwned(target,tmpdir());rmSync(target,{recursive:true,force:true});cleanupActions.push(target);}
  for(const name of newRecovery){const target=join(recoveryRoot,name);safeOwned(target,recoveryRoot);
    if(readdirSync(target).length!==0)throw Error('unrecovered test job');rmdirSync(target);cleanupActions.push(target);}
}
const cleanup={complete:nativeAfter.length===0,inspection:'ordinary-native-read-only',nativeProcesses:nativeAfter,nativeProcessCount:nativeAfter.length,
  ownedTemporaryRootsBefore:tempBefore,newTemporaryRoots:names(tmpdir()).filter(x=>owned(x)&&!tempBefore.includes(x)),
  newRecoveryRoots:names(recoveryRoot).filter(x=>!recoveryBefore.includes(x)),cleanupActions};
cleanup.complete&&=cleanup.newTemporaryRoots.length===0&&cleanup.newRecoveryRoots.length===0;
writeFileSync(prefix+'cleanup.json',JSON.stringify(cleanup,null,2)+'\n');
const count=label=>Number(output.match(new RegExp(`^# ${label} (\\d+)$`,'m'))?.[1]??-1);
const result={task:'WB-05',stage:'container-commit-reconciliation',status:'passed-scoped',baselineCommit:'fefb931',startedAt,generatedAt:new Date().toISOString(),command,finalizationOnly:finalizeOnly,
  testCount:count('tests'),passed:count('pass'),failed:count('fail'),cancelled:count('cancelled'),skipped:count('skipped'),todo:count('todo'),exitCode,
  sourceBindingTiming:'captured-before-tests-and-verified-after-tests',sourceUnchanged:JSON.stringify(before)===JSON.stringify(after),
  sourceBindings:before,sourceBindingsAfter:after,cleanup,productIntegrationComplete:false,rendererV2Enabled:false,dataMigrated:false,closed:false,productionReady:false};
if(exitCode!==0||result.testCount<1||result.passed!==result.testCount||result.failed||result.cancelled||result.skipped||result.todo||!result.sourceUnchanged||!cleanup.complete)result.status='failed-scoped';
writeFileSync(prefix+'verification-draft.json',JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({status:result.status,testCount:result.testCount,passed:result.passed,exitCode,sourceCount:sources.size,sourceUnchanged:result.sourceUnchanged,cleanup}));
process.exitCode=result.status==='passed-scoped'?0:1;

import {createWriteStream,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawn,execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
const sources=['desktop/native/PathBroker.cs','desktop/native/GenerationLeases.cs','desktop/native/PublicationGeneration.cs',
 'tools/windows/build-path-broker.mjs','desktop/electron/paths/native-broker.ts','desktop/shared/activation-contract.ts',
 'desktop/shared/atomic-release-contract.ts','desktop/shared/publication-generation-contract.ts',
 ...['publication-generation-store','publication-snapshot','publication-ownership','publication-manifest'].map(n=>`desktop/electron/release/${n}.ts`),
 ...['publication_v2','atomic_release','agent_access','agent_index'].map(n=>`python-core/desensitizer_core/publish/${n}.py`),
 ...['wb05-native-publication','wb05-publication-store','wb05-publication-manifest','wb05-native-activation','native-path-broker','native-build-reproducibility','wb05-publication-capacity'].map(n=>`tests/product/${n}.test.mjs`),
 ...['test_publication_v2','test_atomic_release','test_agent_access'].map(n=>`python-core/tests/${n}.py`),
 'out/native/PathBroker.exe','artifacts/WB-05/verify-publication-foundation.mjs'];
const hashes=()=>Object.fromEntries(sources.map(p=>[p,createHash('sha256').update(readFileSync(p)).digest('hex')]));
const temps=()=>readdirSync(tmpdir()).filter(n=>['wb05-publication-','wb05-activation-','case-native-','native-repro-','wb05-python-v2-'].some(prefix=>n.startsWith(prefix))).sort();
const processes=()=>execFileSync('powershell',['-NoProfile','-Command',"@(Get-CimInstance Win32_Process -Filter \"Name = 'PathBroker.exe' OR Name = 'SidecarHost.exe' OR Name = 'SecretPrompt.exe'\" | ForEach-Object {$_.ProcessId}) | ConvertTo-Json -Compress"],{encoding:'utf8',windowsHide:true}).trim();
async function run(name,exe,args,cwd){const log=`artifacts/WB-05/publication-final-${name}.log`,stream=createWriteStream(log),child=spawn(exe,args,{cwd,windowsHide:true});
 child.stdout.on('data',b=>stream.write(b));child.stderr.on('data',b=>stream.write(b));
 const exitCode=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',resolve);});await new Promise(resolve=>stream.end(resolve));
 const output=readFileSync(log,'utf8'),totals=Object.fromEntries([...output.matchAll(/^# (tests|pass|fail|cancelled|skipped|todo) (\d+)\r?$/gm)].map(m=>[m[1],Number(m[2])]));
 console.log(JSON.stringify({name,exitCode,totals}));return {name,command:[exe,...args],cwd:cwd??process.cwd(),exitCode,totals,log};}
const before=hashes(),startedAt=new Date().toISOString(),tempsBefore=temps(),processesBefore=processes(),steps=[];
steps.push(await run('scoped',process.execPath,['--experimental-strip-types','--test','--test-reporter=tap','--test-concurrency=1',
 ...['wb05-native-publication','wb05-publication-store','wb05-publication-manifest','wb05-native-activation','native-path-broker','native-build-reproducibility'].map(n=>`tests/product/${n}.test.mjs`)]));
if(steps.at(-1).exitCode===0)steps.push(await run('capacity',process.execPath,['--experimental-strip-types','--test','--test-reporter=tap','--test-concurrency=1','tests/product/wb05-publication-capacity.test.mjs']));
for(const name of ['test_publication_v2','test_atomic_release','test_agent_access']){
 if(steps.at(-1).exitCode!==0)break;
 steps.push(await run(name,process.cwd()+'/.runtime/python/python.exe',['-X','utf8','-B','-m','unittest','discover','-s','tests','-p',name+'.py'],process.cwd()+'/python-core'));
}
const after=hashes(),newOwnedTemps=temps().filter(n=>!tempsBefore.includes(n)),processesAfter=processes();
const passed=steps.length===5&&steps.every(s=>s.exitCode===0)&&JSON.stringify(before)===JSON.stringify(after)&&!newOwnedTemps.length&&processesBefore===processesAfter;
const receipt={scope:'publication foundation scoped development verification; product publishing/signing/UI/migration/formal WB05-11/12 remain pending',base:'ee7996b',startedAt,endedAt:new Date().toISOString(),
 steps,before,after,sourceUnchanged:JSON.stringify(before)===JSON.stringify(after),newOwnedTemps,processesBefore,processesAfter,
 passed,closed:false,productionReady:false,capacity:JSON.parse(readFileSync('artifacts/WB-05/publication-capacity-measurement.json','utf8'))};
writeFileSync('artifacts/WB-05/publication-foundation-verification.json',JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify({passed,sourceUnchanged:receipt.sourceUnchanged,newOwnedTemps,processesBefore,processesAfter}));process.exitCode=passed?0:1;

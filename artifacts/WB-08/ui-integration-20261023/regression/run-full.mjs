import {spawn,execFileSync} from 'node:child_process';
import {createWriteStream,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
const root=process.cwd(),dir=resolve('.task-work/WB08-UI-INTEGRATION-20261023');
const env={...process.env,PYTHONUTF8:'1',PYTHONIOENCODING:'utf-8',PYTHONDONTWRITEBYTECODE:'1',pnpm_config_verify_deps_before_run:'warn'};
for(const key of Object.keys(env))if(['psmodulepath','electron_run_as_node','electron_renderer_url'].includes(key.toLowerCase()))delete env[key];
async function run(label,command){
const startedAt=new Date().toISOString(),stdout=createWriteStream(resolve(dir,label+'.stdout.log')),stderr=createWriteStream(resolve(dir,label+'.stderr.log'));
const child=spawn(env.ComSpec||'C:/Windows/System32/cmd.exe',['/d','/s','/c',command],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
writeFileSync(resolve(dir,label+'-start.json'),JSON.stringify({command,startedAt,pid:child.pid,sourceCommit:execFileSync('git',['rev-parse','HEAD']).toString().trim(),cwd:root},null,2));
child.stdout.pipe(stdout);child.stderr.pipe(stderr);
const result=await new Promise((done,reject)=>{child.once('error',reject);child.once('close',(exitCode,signal)=>done({exitCode,signal}));});
await Promise.all([new Promise(done=>stdout.end(done)),new Promise(done=>stderr.end(done))]);
const receipt={command,startedAt,finishedAt:new Date().toISOString(),pid:child.pid,...result};writeFileSync(resolve(dir,label+'-result.json'),JSON.stringify(receipt,null,2));console.log(JSON.stringify(receipt));return receipt;
}
const full=await run('full-test','pnpm test');
let demo=null;if(full.exitCode!==0)demo=await run('demo-test','pnpm --dir demo test');
writeFileSync(resolve(dir,'regression-result.json'),JSON.stringify({full,demo,scope:'current isolated branch; inherited evidence may fail; no gate promotion'},null,2));
process.exitCode=full.exitCode===0?0:1;

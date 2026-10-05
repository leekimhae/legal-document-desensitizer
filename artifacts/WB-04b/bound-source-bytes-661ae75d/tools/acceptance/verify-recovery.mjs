import { spawn } from 'node:child_process';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),artifacts=join(root,'artifacts/T02.5');
await mkdir(artifacts,{recursive:true});
const jobs=[
  ['native-build',process.execPath,['tools/windows/build-path-broker.mjs']],
  ['typecheck-node',process.execPath,['node_modules/typescript/bin/tsc','--noEmit','-p','desktop/tsconfig.node.json','--composite','false']],
  ['typecheck-web',process.execPath,['node_modules/typescript/bin/tsc','--noEmit','-p','desktop/tsconfig.web.json','--composite','false']],
  ['lint',process.execPath,['node_modules/oxlint/bin/oxlint','desktop','tools','tests/product']],
  ['ipc-schemas',process.execPath,['tools/ipc/export-schemas.mjs','--check']],
  ['agent-exports',process.execPath,['tools/agent/export-policy.mjs','--check']],
  ['build',process.execPath,['node_modules/electron-vite/bin/electron-vite.js','build','--config','desktop/electron.vite.config.ts']],
  ...['security','ipc','shell','workspace','import','recovery'].map(name=>[name+'-window',process.execPath,[`tools/acceptance/run-${name}-window.mjs`]]),
  ['path-grants',process.execPath,['tools/acceptance/run-path-grants.mjs']],
  ['agent-policy',process.execPath,['tools/acceptance/run-agent-policy.mjs']],
  ['python-self-check',join(root,'.runtime/python/python.exe'),['python-core/tests/test_self_check.py']],
  ['node-tests',process.execPath,['--test','--test-reporter=tap','tests/product/*.test.mjs','demo/tests/*.test.mjs']],
];
const from=process.argv[2];
const start=from?jobs.findIndex(([name])=>name===from):0;if(start<0)throw Error('Unknown verification checkpoint');
const checks=from?JSON.parse(await readFile(join(artifacts,'verification.json'))).checks:{};
for(const [name] of jobs.slice(0,start))if(checks[name]?.passed!==true)throw Error('Cannot skip an unverified check: '+name);
for(const [name,command,args] of jobs.slice(start)) {
  const started=Date.now();let output='';
  const code=await new Promise((done,fail)=>{
    const child=spawn(command,args,{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']});let timeout=false;
    const timer=setTimeout(()=>{timeout=true;child.kill();},180000);
    child.stdout.on('data',data=>{output+=data;});child.stderr.on('data',data=>{output+=data;});
    child.once('error',error=>{clearTimeout(timer);fail(error);});child.once('close',code=>{clearTimeout(timer);done(timeout?-1:code);});
  });
  await writeFile(join(artifacts,name+'.log'),output);
  checks[name]={passed:code===0,exitCode:code,elapsedMs:Date.now()-started,log:`artifacts/T02.5/${name}.log`};
  console.log(JSON.stringify({check:name,status:code===0?'passed':'failed'}));
  if(code!==0){console.error(output);await writeFile(join(artifacts,'verification.json'),JSON.stringify({task:'T02.5',status:'failed',checks},null,2)+'\n');process.exit(1);}
}
const evidence=[];const screenshots=[];
for(const file of ['artifacts/T01.2/security-acceptance.json','artifacts/T01.3/ipc-acceptance.json','artifacts/T01.4/shell-acceptance.json','artifacts/T02.1/workspace-acceptance.json','artifacts/T02.2/import-acceptance.json','artifacts/T02.3/path-grants-acceptance.json','artifacts/T02.4/policy-acceptance.json','artifacts/T02.5/recovery-window.json']) {
  const bytes=await readFile(join(root,file)),record=JSON.parse(bytes);evidence.push({file,task:record.task,capturedAt:record.capturedAt,sha256:createHash('sha256').update(bytes).digest('hex')});
  if(record.task==='T02.5')for(const shot of record.screenshots)screenshots.push({...shot,file:'artifacts/T02.5/'+shot.file});
}
const tests=await readFile(join(artifacts,'node-tests.log'),'utf8');
await writeFile(join(artifacts,'verification.json'),JSON.stringify({schemaVersion:1,task:'T02.5',status:'passed',verifiedAt:new Date().toISOString(),nodeTests:{passed:Number(/# pass (\d+)/.exec(tests)?.[1]),failed:Number(/# fail (\d+)/.exec(tests)?.[1])},checks,evidence,screenshots,scope:'Current production build, synthetic process crashes, fresh-process and Electron startup recovery, real AppContainer regression. No completed P07 publishing pipeline, installer, hardware power-loss test or business Job Object host claimed.'},null,2)+'\n');

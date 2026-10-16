import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdir, mkdtemp, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const root=resolve(here,'../../..');
const quote=value=>"'"+value.replaceAll("'","''")+"'";
const run=(program,args,options={})=>new Promise((accept,reject)=>{
  const child=spawn(program,args,{windowsHide:true,...options});let out='',err='';
  child.stdout.on('data',b=>out+=b);child.stderr.on('data',b=>err+=b);
  child.once('error',reject);child.once('close',code=>accept({code,out,err}));
});
test('fixed cancellation script exists before delivery',async()=>{
  const source=await readFile(join(here,'cancel-pending-prompt.ps1'),'utf8').catch(()=>null);
  assert.ok(source,'the bounded cancellation implementation is missing');
});
test('real owned native windows: normal cancel, wrong hash, wrong parent and ambiguous refusal',
  {skip:process.platform!=='win32',timeout:60000},async t=>{
  const production=await readFile(join(here,'cancel-pending-prompt.ps1'),'utf8');
  const temp=await mkdtemp(join(tmpdir(),'wb08-cancel-owned-'));
  const native=join(temp,'out/native/SecretPrompt.exe'),parentScript=join(temp,'parent.mjs');
  await mkdir(dirname(native),{recursive:true});await copyFile(join(root,'out/native/SecretPrompt.exe'),native);
  await writeFile(parentScript,`import {spawn} from 'node:child_process';import{join}from'node:path';
const children=[];for(let i=0;i<Number(process.env.TEST_PROMPT_COUNT);i++){
const c=spawn(join(process.argv[2],'out/native/SecretPrompt.exe'),[],{windowsHide:true,stdio:['ignore','pipe','pipe','pipe']});children.push(c);
c.stdout.resume();c.stderr.resume();c.stdio[3].resume();c.on('close',()=>{if(children.every(x=>x.exitCode!==null))process.exit(0);});}
console.log(JSON.stringify(children.map(c=>c.pid)));process.stdin.resume();process.stdin.on('end',()=>{for(const c of children)if(c.exitCode===null)c.kill();});`);
  const results=[];
  try{for(const scenario of ['normal','wrong-hash','wrong-parent','ambiguous']){
    const parent=spawn(process.execPath,[parentScript,temp],{windowsHide:true,stdio:['pipe','pipe','pipe'],
      env:{...process.env,TEST_PROMPT_COUNT:scenario==='ambiguous'?'2':'1'}});
    const parentDone=new Promise(accept=>parent.once('close',accept));
    const ids=await new Promise((accept,reject)=>{let text='';parent.stdout.on('data',b=>{text+=b;if(text.includes('\n'))accept(JSON.parse(text.trim()));});parent.once('error',reject);});
    try { let source=production.replace("$TargetRoot = 'C:\\Users\\T\\Desktop\\WB08验收\\法律文书脱敏助手-便携版'",'$TargetRoot = '+quote(temp))
      .replace("$ExpectedParentExe = Join-Path $TargetRoot 'runtime\\electron\\electron.exe'",'$ExpectedParentExe = '+quote(process.execPath))
      .replace('$ExpectedParentArguments = @($ExpectedParentExe, $TargetRoot)',
        '$ExpectedParentArguments = @('+[process.execPath,parentScript,temp].map(quote).join(',')+')');
    if(scenario==='wrong-hash')source=source.replace('6816ba24db9aaafc1ee2e6a0206ff021a3a44bf65650661442057525c39095fb','0'.repeat(64));
    if(scenario==='wrong-parent')source=source.replace('$ExpectedParentExe = '+quote(process.execPath),'$ExpectedParentExe = '+quote(native));
    const script=join(temp,scenario+'.ps1');await writeFile(script,'\ufeff'+source);
    const result=await run('powershell.exe',['-NoLogo','-NoProfile','-ExecutionPolicy','Bypass','-File',script]);
    const present=ids.filter(pid=>{try{process.kill(pid,0);return true;}catch{return false;}});
    results.push({scenario,...result,ownedPids:ids,stillPresent:present});
      assert.equal(result.err,'');
      assert.equal(result.code,scenario==='normal'?0:2,result.out);
      assert.equal(present.length,scenario==='normal'?0:ids.length,result.out);
      const expected={normal:'CANCELLED_OWNED_PROMPT','wrong-hash':'REFUSED_HASH','wrong-parent':'REFUSED_PARENT',ambiguous:'REFUSED_CANDIDATE_COUNT'};
      assert.ok(result.out.startsWith(expected[scenario]),result.out);
    }finally{parent.stdin.end();await parentDone;}
    for(const pid of ids)assert.throws(()=>process.kill(pid,0),{code:'ESRCH'},'owned child must be gone after test cleanup');
  }}finally{assert.ok(temp.startsWith(join(tmpdir(),'wb08-cancel-owned-')));await rm(temp,{recursive:true,force:true});}
  t.diagnostic(JSON.stringify(results));
});

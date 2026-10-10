import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {readFile, writeFile, rename, lstat, realpath, readdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {dirname, join, resolve, relative, isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const install='C:/Users/29628/AppData/Local/Temp/wb05-final-temp-g6FkJJ/wb05-packaged-G7RHMq/package/法律文书脱敏助手-便携版';
const host=join(install,'out/native/MineruHost.exe');
const jobs=[{id:'eea8c1e7-8b01-467d-b67f-770002419f25',root:resolve(install,'../../../local/CaseRedactor/workspaces/.mineru-runtime')},
  {id:'c91ea2b7-aceb-43f2-b29c-03c66aa613ab',root:join(here,'owned-recovery')}];
// The helper package's local directory is adjacent to package, not in its parent.
jobs[0].root=resolve(install,'../../local/CaseRedactor/workspaces/.mineru-runtime');
const digest=b=>createHash('sha256').update(b).digest('hex');
export function assertContained(root,target){const part=relative(resolve(root),resolve(target));assert.ok(part&&!isAbsolute(part)&&part!=='..'&&!part.startsWith('..\\')&&!part.startsWith('../'),'path escapes owned runtime');}
export function shortRecoveryPath(original,nonce){assert.match(nonce,/^[a-f0-9]{8}$/,'invalid nonce');const parent=dirname(original);assert.ok(parent.length<248,'runtime parent too long');const target=join(parent,'w6-'+nonce+'.py');assert.ok(target.length<260,'temporary path too long');return target;}
export function framed(value){const b=Buffer.from(JSON.stringify(value)),h=Buffer.alloc(4);h.writeUInt32BE(b.length);return Buffer.concat([h,b]);}
function decode(buffer){let at=0;const events=[];while(at<buffer.length){assert.ok(at+4<=buffer.length);const n=buffer.readUInt32BE(at);at+=4;assert.ok(n>0&&n<=1048576&&at+n<=buffer.length);events.push(JSON.parse(buffer.subarray(at,at+n)));at+=n;}return events;}
async function absent(p){try{await lstat(p);return false;}catch(e){if(e.code!=='ENOENT')throw e;return true;}}
async function identity(p){const s=await lstat(p);assert.ok(s.isFile()&&!s.isSymbolicLink());return {dev:s.dev,ino:s.ino,bytes:s.size,sha256:digest(await readFile(p))};}
async function acl(paths,label){
  const input=join(here,'acl-'+label+'-input.json');await writeFile(input,JSON.stringify({paths}),{flag:'wx'});
  const code=`[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $inputData=[IO.File]::ReadAllText($env:WB06_ACL_INPUT,[Text.Encoding]::UTF8)|ConvertFrom-Json; $result=@($inputData.paths|ForEach-Object { $p=$_; $security=[IO.File]::GetAccessControl($p,[Security.AccessControl.AccessControlSections]::Access); [pscustomobject]@{path=$p;dacl=$security.GetSecurityDescriptorSddlForm([Security.AccessControl.AccessControlSections]::Access)} }); ConvertTo-Json -InputObject $result -Depth 5`;
  const child=spawnSync('C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe',['-NoProfile','-NonInteractive','-Command',code],{windowsHide:true,encoding:'utf8',env:{...process.env,WB06_ACL_INPUT:input}});
  await writeFile(join(here,'acl-'+label+'.log'),(child.stdout??'')+(child.stderr??''),{flag:'wx'});assert.equal(child.status,0);const rows=JSON.parse(child.stdout);assert.deepEqual(rows.map(r=>r.path),paths);return rows;
}
const failureText=error=>String(error?.stack??error);
export async function executeRecoveryPlan(receipt,ops){
  receipt.recovered=false;receipt.restoreFailures=[];receipt.unrestored=[];receipt.success=false;
  try{
    // This immutable plan records every exact target before the first rename.
    await ops.persistPlan(receipt);
    for(const f of receipt.files){
      assert.equal(await ops.absent(f.temporary),true);
      await ops.rename(f.original,f.temporary);f.moved=true;
      await ops.persistProgress(receipt);
      assert.deepEqual(await ops.identity(f.temporary),f.before);
    }
    await ops.recover(receipt);receipt.recovered=true;
  }catch(error){receipt.failure=failureText(error);}
  finally{
    // A failed restore must not prevent attempts on the other owned files.
    for(const f of receipt.files.filter(f=>f.moved)){
      try{
        assert.equal(await ops.absent(f.original),true);
        await ops.rename(f.temporary,f.original);f.moved=false;
        await ops.persistProgress(receipt);
        assert.deepEqual(await ops.identity(f.original),f.before);
      }catch(error){receipt.restoreFailures.push({original:f.original,temporary:f.temporary,error:failureText(error)});}
    }
    receipt.unrestored=receipt.files.filter(f=>f.moved).map(f=>({original:f.original,temporary:f.temporary,before:f.before}));
    receipt.restored=receipt.restoreFailures.length===0&&receipt.unrestored.length===0;
    try{await ops.verifyFinal(receipt);}
    catch(error){receipt.finalVerificationFailure=failureText(error);}
    finally{
      receipt.success=receipt.recovered&&receipt.restored&&!receipt.failure&&!receipt.finalVerificationFailure;
      receipt.endedAt=new Date().toISOString();
      await ops.persistReceipt(receipt);
    }
  }
  return receipt;
}
export async function run(){
  const canonical=await realpath(install);assert.equal(canonical.toLowerCase(),resolve(install).toLowerCase());
  const native=spawnSync('C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe',['-NoProfile','-Command',"@(Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(MineruHost|SidecarHost|PathBroker)\\.exe$' }).Count"],{windowsHide:true,encoding:'utf8'});assert.equal(native.status,0);assert.equal(native.stdout.trim(),'0');
  const inventory=JSON.parse(await readFile(join(here,'path-length-inventory.json'),'utf8'));assert.equal(inventory.longFiles.length,2);
  const runtime=join(install,'.runtime/mineru-3.4.5-cpu');
  const files=[];for(const item of inventory.longFiles){const p=item.path;assertContained(runtime,p);assert.equal(await realpath(dirname(p)),resolve(dirname(p)));const before=await identity(p);assert.equal(before.sha256,item.sha256);assert.equal(before.bytes,item.bytes);const temp=shortRecoveryPath(p,randomUUID().replaceAll('-','').slice(0,8));assert.equal(await absent(temp),true);files.push({original:p,temporary:temp,before,moved:false});}
  const daclBefore=await acl(files.map(f=>f.original),'before');
  const priorProfile=JSON.parse(await readFile(join(here,'profile-before.json'),'utf8'));
  assert.deepEqual(priorProfile.files.map(f=>f.path),files.map(f=>f.original));
  assert.deepEqual(priorProfile.files.map(f=>f.dacl),daclBefore.map(f=>f.dacl));
  for(const file of priorProfile.files)for(const profile of priorProfile.profiles)assert.ok(!file.sids.includes(profile.sid),'owned job ACL requires a different preservation policy');
  const protectedBefore={host:digest(await readFile(host)),lock:digest(await readFile(join(install,'references/mineru/runtime-lock.json')))};
  assert.equal(protectedBefore.host,JSON.parse(await readFile(join(here,'receipt.json'),'utf8')).executableSha256,'original host changed');
  for(const job of jobs){assert.deepEqual(await readdir(job.root),[job.id+'.sidecar.json']);const b=await readFile(join(job.root,job.id+'.sidecar.json'));const value=JSON.parse(b);assert.equal(value.jobId,job.id);assert.equal(value.installKey,'D1AF860AC3C69BFBAFB39385B48C263AF60C169A11821CDDAEA420D4F00B9078');await writeFile(join(here,'journal-before-'+job.id+'.json'),b,{flag:'wx'});}
  const receipt={scope:'approved-original-host-recovery-with-two-reversible-owned-renames',formalAcceptance:false,closed:false,startedAt:new Date().toISOString(),installRoot:install,files,daclBefore,protectedBefore,recoveries:[],restored:false,success:false};
  const persistProgress=value=>writeFile(join(here,'recovery-progress.json'),JSON.stringify(value,null,2)+'\n');
  await executeRecoveryPlan(receipt,{
    absent,identity,rename,persistProgress,
    persistPlan:value=>writeFile(join(here,'rename-plan.json'),JSON.stringify(value,null,2)+'\n',{flag:'wx'}),
    recover:async()=>{
      const during=await acl(files.map(f=>f.temporary),'renamed');assert.deepEqual(during.map(r=>r.dacl),daclBefore.map(r=>r.dacl));receipt.daclRenamed=during;
      const primitiveInput=join(here,'shortened-primitives-input.json');await writeFile(primitiveInput,JSON.stringify({paths:files.map(f=>f.temporary)}),{flag:'wx'});
      const primitive=spawnSync(join(here,'PathPrimitive-v2.exe'),[primitiveInput],{windowsHide:true,encoding:'utf8',env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR??process.env.SystemRoot}});
      await writeFile(join(here,'shortened-primitives.log'),(primitive.stdout??'')+(primitive.stderr??''),{flag:'wx'});assert.equal(primitive.status,0);
      receipt.shortenedPrimitives=JSON.parse(primitive.stdout);assert.deepEqual(receipt.shortenedPrimitives.observations.map(r=>r.path),files.map(f=>f.temporary));
      for(const item of receipt.shortenedPrimitives.observations)for(const field of ['parent','attributes','acl','enumeration'])assert.equal(item[field].ok,true,'shortened native primitive failed');await persistProgress(receipt);
      for(const job of jobs){const child=spawnSync(host,[],{cwd:install,windowsHide:true,timeout:300000,maxBuffer:2097152,env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR??process.env.SystemRoot},input:framed({protocolVersion:1,type:'host.recover',installRoot:install,recoveryRoot:job.root})});
        const output=child.stdout??Buffer.alloc(0),errors=child.stderr??Buffer.alloc(0);
        const row={jobId:job.id,recoveryRoot:job.root,exitCode:child.status,signal:child.signal,error:child.error?.message??null,stdoutSha256:digest(output),stderrBytes:errors.length,events:[],decodeError:null};receipt.recoveries.push(row);
        await writeFile(join(here,'recover-'+job.id+'.stdout.bin'),output,{flag:'wx'});await writeFile(join(here,'recover-'+job.id+'.stderr.log'),errors,{flag:'wx'});
        // Exit metadata is durable even if the raw frame cannot be decoded.
        await persistProgress(receipt);
        try{row.events=decode(output);}catch(error){row.decodeError=failureText(error);await persistProgress(receipt);throw error;}
        await persistProgress(receipt);assert.equal(row.exitCode,0);assert.equal(row.signal,null);assert.equal(row.error,null);assert.equal(row.stderrBytes,0);assert.deepEqual(row.events,[{protocolVersion:1,type:'host',event:'recovered',jobs:1}]);assert.deepEqual(await readdir(job.root),[]);
      }
    },
    verifyFinal:async()=>{
      receipt.daclAfter=await acl(files.map(f=>f.original),'after');
      assert.deepEqual(receipt.daclAfter.map(r=>r.dacl),daclBefore.map(r=>r.dacl));
      receipt.protectedAfter={host:digest(await readFile(host)),lock:digest(await readFile(join(install,'references/mineru/runtime-lock.json')))};assert.deepEqual(receipt.protectedAfter,protectedBefore);
    },
    persistReceipt:value=>writeFile(join(here,'recovery-receipt.json'),JSON.stringify(value,null,2)+'\n',{flag:'wx'}),
  });
  console.log(JSON.stringify({success:receipt.success,restored:receipt.restored,recoveries:receipt.recoveries,failure:receipt.failure??null}));assert.equal(receipt.success,true);
}
if(resolve(process.argv[1]??'')===fileURLToPath(import.meta.url))await run();

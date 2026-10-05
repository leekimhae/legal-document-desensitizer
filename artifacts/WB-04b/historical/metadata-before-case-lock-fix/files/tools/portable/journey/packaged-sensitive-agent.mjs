import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile,writeFile,rm,readdir } from 'node:fs/promises';
import { dirname,join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Instantiate only classes exported by the already raw-bound delivered chunk.
// This QA path measures the delivered Agent grant against an actual AppContainer.
export async function probeSensitiveAgent({packageRoot,ownedRoot,qaRepo,caseRoot,workspaceId,document}){
  const chunks=await readdir(join(packageRoot,'out/main/chunks'));
  const name=chunks.find(n=>/^window-.*\.js$/u.test(n));assert.ok(name);
  const module=await import(pathToFileURL(join(packageRoot,'out/main/chunks',name)).href);
  const find=name=>{const values=Object.values(module).filter(v=>typeof v==='function'&&v.name===name);assert.equal(values.length,1);return values[0];};
  const Store=find('WorkspaceStore'),Grants=find('PathGrantService');
  const store=new Store(dirname(caseRoot),'0.1.0');await store.open(workspaceId);
  const service=new Grants(store),binding={owner:randomUUID(),workspaceId};
  let grant;try{grant=await service.grantAgent(binding,300000);}catch(error){await service.close();throw error;}
  const child=spawn(join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-ExecutionPolicy','Bypass','-File',join(qaRepo,'tools/acceptance/packaged-sensitive-agent.ps1'),
      '-PackageRoot',packageRoot,'-OwnedRoot',ownedRoot],{windowsHide:true,stdio:'pipe'});
  let buffer='',error='',pending;const queued=[];let ended=false;
  const lines=()=>{let end;while((end=buffer.indexOf('\n'))>=0){const line=JSON.parse(buffer.slice(0,end));buffer=buffer.slice(end+1);if(pending){const p=pending;pending=null;p.resolve(line);}else queued.push(line);}};
  child.stdout.on('data',b=>{buffer+=b;try{lines();}catch(e){pending?.reject(e);pending=null;}});child.stderr.on('data',b=>{error+=b;});
  const exit=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',code=>{ended=true;pending?.reject(Error(`probe exit ${code}: ${error}`));resolve(code);});});
  const next=()=>new Promise((resolve,reject)=>{
    if(queued.length)return resolve(queued.shift());if(ended)return reject(Error('probe ended'));
    const timer=setTimeout(()=>{pending=null;reject(Error('Agent probe deadline'));},90000);
    pending={resolve:r=>{clearTimeout(timer);resolve(r);},reject:e=>{clearTimeout(timer);reject(e);}};
  });
  const stage=join(caseRoot,'04_审计与恢复/.recovered-mapping.json.staging');let canary=false;
  try{
    const profile=await next();assert.equal(profile.ok,true);await service.applyAcl(grant.id,binding,profile.sid);
    await writeFile(stage,'synthetic private staging canary',{flag:'wx'});canary=true;
    const rows=[];
    for(const [label,path] of [['recoveryContainer',join(caseRoot,'04_审计与恢复/recovered-mapping.json')],
      ['recoveryStage',stage],['mappingContainer',join(caseRoot,'03_实体与映射/mapping.json')]]){
      assert.ok((await readFile(path)).length>0,'private target must actually exist');
      child.stdin.write(JSON.stringify({op:'probe',paths:[document,path]})+'\n');const row=await next();
      assert.equal(row.ok,true);assert.equal(row.exitCode,0);assert.deepEqual(row.result,{publicationRead:true,privateRead:false});rows.push({label,...row});
    }
    await service.revoke(grant.id,binding);child.stdin.end(JSON.stringify({op:'close'})+'\n');
    assert.equal(await exit,0,error);assert.equal(error,'');return {rows,profileDeleted:true,grantRevoked:true,harnessExit:0};
  }finally{
    const failures=[];
    const attempt=async body=>{try{await body();}catch(error){failures.push(error);}};
    await attempt(()=>service.revoke(grant.id,binding));
    await attempt(async()=>{child.stdin.end();if(!ended){const timer=setTimeout(()=>child.kill(),90000);try{await exit;}finally{clearTimeout(timer);}}});
    if(canary)await attempt(()=>rm(stage));
    await attempt(()=>service.close());
    if(failures.length)throw new AggregateError(failures,'Agent probe cleanup failed');
  }
}

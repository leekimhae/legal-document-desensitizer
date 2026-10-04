import test from 'node:test';
import assert from 'node:assert/strict';
import { sensitiveProjectionOutcome,sensitiveUiActions } from '../../tools/portable/packaged-sensitive-report.mjs';
import { verifySensitiveBootstrap } from '../../tools/portable/journey/verify-sensitive-bootstrap.mjs';
import { mkdtemp,writeFile,readFile,rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
function fixture(){
  const s={signed:{releaseId:'r'},warning:{facts:['a','b','c','d','e']},grant:{grantId:'g'},runIntent:{grantId:'g'},recovered:{recordCount:2},
    vaultReceipt:{recordCount:2},audit:{entries:[]},verification:{ok:true,claims:{tokens:true,envelope:true,binding:true},issues:[]},
    signatureSha256:'a'.repeat(64),recoveredSha256:'b'.repeat(64),screenshot:{sha256:'c'.repeat(64)},
    stages:['sign','seal','warning','confirm','recover','audit-read','audit-verify'].map((name,i)=>({name,startedAt:`2026-10-04T01:00:0${i}.123456Z`,completedAt:`2026-10-04T01:00:0${i}.123457Z`}))};
  const bootstrap={verified:true,manifestSha256:'d'.repeat(64),fileCount:30};
  const publish={bootstrap,sensitive:s,controls:[],steps:[]};
  Object.entries(sensitiveUiActions).forEach(([id,action],i)=>{
    publish.controls.push({id,seq:i+1,kind:'click',before:{found:true,enabled:true,hash:'#publish',tag:'BUTTON'}});
    const key={'release.sign':'signed','recovery.warning':'warning','recovery.confirm':'grant','recovery.run':'recovered','audit.read':'audit','audit.verify':'verification'}[action];
    publish.steps.push({origin:{id,seq:i+1},channel:'caseRelease',action,request:{action},response:{ok:true,result:structuredClone(s[key])}});
  });
  const agentIsolation={harnessExit:0,profileDeleted:true,grantRevoked:true,
    rows:['recoveryContainer','recoveryStage','mappingContainer'].map(label=>({label,ok:true,exitCode:0,result:{publicationRead:true,privateRead:false}}))};
  return {publish,restart:{bootstrap,sensitiveRestart:{oldGrantRefused:true,signatureSha256:s.signatureSha256,recoveredSha256:s.recoveredSha256,agentIsolation}}};
}
test('sensitive package needs real enabled ordered controls, their exact Main results and persisted restart identity',()=>{
  const good=fixture();assert.equal(sensitiveProjectionOutcome(good.publish,good.restart).ok,true);
  for(const mutate of [f=>f.publish.bootstrap.verified=false,f=>f.publish.controls[2].before.enabled=false,f=>f.publish.steps[3].channel='caseActions',
    f=>f.publish.steps.push(f.publish.steps[0]),f=>f.restart.sensitiveRestart.oldGrantRefused=false,f=>f.publish.steps.at(-1).response.result.claims.tokens=false,
    f=>f.publish.steps[3].request.secret='private',f=>f.publish.sensitive.stages[1].startedAt='2026-10-04T01:00:00.123455Z',
    f=>f.restart.sensitiveRestart.recoveredSha256='e'.repeat(64),f=>f.restart.sensitiveRestart.agentIsolation.rows[0].result.privateRead=true,
    f=>f.restart.sensitiveRestart.agentIsolation.rows[1].result.publicationRead=false,f=>f.restart.sensitiveRestart.agentIsolation.profileDeleted=false]){
    const f=fixture();mutate(f);assert.equal(sensitiveProjectionOutcome(f.publish,f.restart).ok,false);
  }
});
test('external package bootstrap refuses any changed delivery/QA bytes before importing product',async t=>{
  const root=await mkdtemp(join(tmpdir(),'wb04b-boot-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const hash=b=>createHash('sha256').update(b).digest('hex'),files={};
  for(let i=0;i<22;i++){const name=`source-${i}.js`;await writeFile(join(root,name),'original\r\n');files[`package:${name}`]=hash('original\r\n');}
  const path=join(root,'manifest.json');await writeFile(path,JSON.stringify({version:1,roots:{package:root},files}));
  const digest=hash(await readFile(path));assert.equal((await verifySensitiveBootstrap(path,digest)).verified,true);
  await writeFile(join(root,'source-0.js'),'original\n');await assert.rejects(verifySensitiveBootstrap(path,digest),/bootstrap drift/u);
  await assert.rejects(verifySensitiveBootstrap(path,'a'.repeat(64)));
});

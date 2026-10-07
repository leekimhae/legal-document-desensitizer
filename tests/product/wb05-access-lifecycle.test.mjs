import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createReleaseAccessController} from '../../desktop/electron/release/release-access-controller.ts';
const workspaceId=randomUUID(),releaseId=randomUUID(),privateSessionId=randomUUID(),digest='a'.repeat(64);
const binding={releaseId,manifestSha256:digest,privateSessionId};
const frame=(action,fields={})=>({protocolVersion:1,requestId:randomUUID(),workspaceId,action,clientToken:randomUUID(),...fields});
const signal=()=>new AbortController().signal;
test('WB05 publication activation retires protected access with PUBLICATION_CHANGED',async()=>{
 let released=0;const controller=createReleaseAccessController({issue:async()=>binding,read:async()=>null,
  readBoundary:async()=>Buffer.from('{}'),release:async()=>{released++;}});
 const granted=await controller.grant(frame('access.grant',{ttlMs:1000}),signal());
 controller.publicationChanged();assert.equal(await controller.reclaim(),true);assert.equal(released,1);
 const result=await controller.read(frame('access.read',{grantId:granted.result.grantId,path:'current.json'}),signal());
 assert.equal(result.error.code,'PUBLICATION_CHANGED');
});
test('WB05 publication change during a read returns its retirement reason after the job exits',async()=>{
 let started;const entered=new Promise(resolve=>started=resolve);
 const controller=createReleaseAccessController({issue:async()=>binding,read:async()=>null,
  readBoundary:async(_input,active)=>{started();await new Promise(resolve=>active.addEventListener('abort',resolve,{once:true}));
   const error=Error('cancel');error.code='CANCELLED';throw error;},release:async()=>{}});
 const granted=await controller.grant(frame('access.grant',{ttlMs:1000}),signal());
 const reading=controller.read(frame('access.read',{grantId:granted.result.grantId,path:'current.json'}),signal());await entered;
 controller.publicationChanged();assert.equal((await reading).error.code,'PUBLICATION_CHANGED');assert.equal(await controller.reclaim(),true);
});
test('WB05 controlled access keeps its protected session private and releases exactly once',async()=>{
 const reads=[],released=[],controller=createReleaseAccessController({issue:async()=>binding,
  readBoundary:async input=>{reads.push(input);return Buffer.from('{}\n');},read:async()=>null,
  release:async input=>{released.push(input);}});
 const granted=await controller.grant(frame('access.grant',{ttlMs:1000}),signal());
 assert.deepEqual(Object.keys(granted.result).sort(),['grantId','releaseId','manifestSha256','ttlMs'].sort());
 const grantId=granted.result.grantId;assert.equal((await controller.read(frame('access.read',{grantId,path:'current.json'}),signal())).ok,true);
 assert.equal(reads[0].privateSessionId,privateSessionId);
 assert.equal((await controller.revoke(frame('access.revoke',{grantId}))).ok,true);assert.equal(released.length,1);
 assert.equal(released[0].workspaceId,workspaceId);assert.equal(released[0].privateSessionId,privateSessionId);
 assert.equal((await controller.revoke(frame('access.revoke',{grantId}))).error.code,'PATH_REVOKED');
 assert.equal(released.length,1);
});
test('WB05 revoke waits for an active read before closing its protected material handles',async()=>{
 let finish,started;const entered=new Promise(resolve=>started=resolve),released=[];
 const controller=createReleaseAccessController({issue:async()=>binding,read:async()=>null,
  readBoundary:async()=>{started();return new Promise(resolve=>finish=resolve);},release:async value=>released.push(value)});
 const granted=await controller.grant(frame('access.grant',{ttlMs:1000}),signal()),grantId=granted.result.grantId;
 const read=controller.read(frame('access.read',{grantId,path:'current.json'}),signal());await entered;
 const revoke=controller.revoke(frame('access.revoke',{grantId}));await Promise.resolve();assert.equal(released.length,0);
 finish(Buffer.from('{}'));assert.equal((await read).error.code,'PATH_REVOKED');assert.equal((await revoke).ok,true);assert.equal(released.length,1);
});
test('WB05 idle expiration reclaims the protected session without another read',async()=>{
 let released=0;const controller=createReleaseAccessController({issue:async()=>binding,read:async()=>null,
  readBoundary:async()=>Buffer.from('{}'),release:async()=>{released++;}});
 await controller.grant(frame('access.grant',{ttlMs:10}),signal());
 await new Promise(resolve=>setTimeout(resolve,60));assert.equal(released,1);assert.equal(await controller.reclaim(),true);
});
test('WB05 cancellation after issuing a session releases it before returning cancellation',async()=>{
 const abort=new AbortController();let released=0;
 const controller=createReleaseAccessController({issue:async()=>{abort.abort();return binding;},read:async()=>null,
  readBoundary:async()=>Buffer.from('{}'),release:async()=>{released++;}});
 assert.equal((await controller.grant(frame('access.grant',{ttlMs:1000}),abort.signal)).error.code,'CANCELLED');assert.equal(released,1);
});
test('WB05 a failed protected-session cleanup closes further access and cannot report reclaimed',async()=>{
 const controller=createReleaseAccessController({issue:async()=>binding,read:async()=>null,readBoundary:async()=>Buffer.from('{}'),
  release:async()=>{const error=Error('cleanup failed');error.code='PATH_RECOVERY';throw error;}});
 const granted=await controller.grant(frame('access.grant',{ttlMs:1000}),signal());
 assert.equal((await controller.revoke(frame('access.revoke',{grantId:granted.result.grantId}))).error.code,'PATH_RECOVERY');
 assert.equal((await controller.grant(frame('access.grant',{ttlMs:1000}),signal())).error.code,'PATH_RECOVERY');
 assert.equal(await controller.reclaim(),false);
});
test('WB05 invalidation while issuing a session reclaims the late result instead of creating a grant',async()=>{
 let finish,entered;const started=new Promise(resolve=>entered=resolve);let released=0;
 const controller=createReleaseAccessController({issue:async()=>{entered();return new Promise(resolve=>finish=resolve);},read:async()=>null,
  readBoundary:async()=>Buffer.from('{}'),release:async()=>{released++;}});
 const grant=controller.grant(frame('access.grant',{ttlMs:1000}),signal());await started;controller.invalidateAll();finish(binding);
 assert.equal((await grant).error.code,'PATH_REVOKED');assert.equal(released,1);assert.equal(await controller.reclaim(),true);
});

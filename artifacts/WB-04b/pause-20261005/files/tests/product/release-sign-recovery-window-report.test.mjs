import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtemp,mkdir,writeFile,readFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,dirname } from 'node:path';
import { exactUtc, timelineOutcome, nativeOutcome, reportOutcome, requiredStages,runners,verifyManifest,verifyEvidence } from '../../tools/acceptance/release-sign-recovery-window-report.mjs';

const runId='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', sha='a'.repeat(64);
function native(phase){
  const base={jobId:runId,at:'2026-10-04T01:00:00.123456Z'};
  return [{...base,type:'host',event:'prepared'},{...base,type:'host',event:'started',pid:300},
    ...(phase==='actions'?['warning','confirmed','secret-required','staged'].map(stage=>({...base,type:'recovery.state',stage})):[]),
    {...base,type:'host',event:'exited',exitCode:0,treeReaped:true},
    {...base,type:'host',event:'cleaned',runtimeAclRemoved:true,profileDeleted:true}];
}
function fixture(){
  const phases=Object.entries(requiredStages).map(([phase,stages],index)=>({phase,pid:100+index,exitCode:0,signal:null,timedOut:false,
    runId,manifestSha256:sha,status:'passed',checks:stages.map(name=>name),
    timeline:stages.flatMap((stage,i)=>[{seq:i*2+1,stage,event:'started',pid:100+index,at:`2026-10-04T01:00:${String(index*10+i).padStart(2,'0')}.123456Z`},
      {seq:i*2+2,stage,event:'completed',pid:100+index,at:`2026-10-04T01:00:${String(index*10+i).padStart(2,'0')}.123457Z`}]),
    artifactPath:`phase-${phase}.json`,artifactSha256:sha,outputPath:`phase-${phase}.log`,outputSha256:sha}));
  return {task:'WB-04b',runId,status:'passed',failure:null,manifestSha256:sha,manifestPath:'manifest.json',phases,
    cleanup:{absent:true,nativeJournalCount:0,caseLeaseCount:0},closing:{exitCode:0,phase:'closing',measurement:false,pid:104,outputPath:'closing.log',outputSha256:sha},sourceHashes:{'x.ts':sha},sourceHashesAfter:{'x.ts':sha}};
}
test('UTC comparison preserves microseconds and permits only equivalent trailing zeros',()=>{
  assert.equal(exactUtc('2026-10-04T01:00:00.123456Z'),exactUtc('2026-10-04T01:00:00.123456000Z'));
  assert.notEqual(exactUtc('2026-10-04T01:00:00.123456Z'),exactUtc('2026-10-04T01:00:00.123457Z'));
  for(const time of ['2026-10-04T01:00:00+00:00','2026-02-30T01:00:00Z','2026-10-04T01:00:00.123456001Z']) assert.throws(()=>exactUtc(time));
});
test('independent raw manifest refuses changed bytes or any different runner before product import',async t=>{
  const root=await mkdtemp(join(tmpdir(),'wb04b-manifest-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const hash=b=>createHash('sha256').update(b).digest('hex'),sources={};
  for(const name of [...runners,...Array.from({length:30},(_,i)=>`source-${i}.ts`)]){
    await mkdir(dirname(join(root,name)),{recursive:true});const raw=Buffer.from('original\r\n');await writeFile(join(root,name),raw);sources[name]=hash(raw);
  }
  const path=join(root,'manifest.json'),manifest={version:1,runners,sources};await writeFile(path,JSON.stringify(manifest));
  const digest=hash(await readFile(path));await verifyManifest(path,digest,root);
  await writeFile(join(root,'source-0.ts'),'original\n');await assert.rejects(verifyManifest(path,digest,root),/source drift/u);
  await writeFile(join(root,'source-0.ts'),'original\r\n');
  await writeFile(path,JSON.stringify({...manifest,runners:[...runners,'other.js']}));await assert.rejects(verifyManifest(path,hash(await readFile(path)),root),/runner/u);
  await assert.rejects(verifyManifest(path,digest,root),/manifest digest/u);
});
test('an assessed report cannot substitute modified raw child output or artifact bytes',async t=>{
  const root=await mkdtemp(join(tmpdir(),'wb04b-evidence-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const hash=b=>createHash('sha256').update(b).digest('hex'),sources={};
  for(const name of [...runners,...Array.from({length:30},(_,i)=>`source-${i}.ts`)]){await mkdir(dirname(join(root,name)),{recursive:true});await writeFile(join(root,name),'source');sources[name]=hash('source');}
  const manifest=Buffer.from(JSON.stringify({version:1,runners,sources}));await writeFile(join(root,'manifest.json'),manifest);
  const r=fixture();r.manifestSha256=hash(manifest);r.sourceHashes=sources;r.sourceHashesAfter={...sources};
  const closing=Buffer.from(JSON.stringify({task:'WB-04b',phase:'closing',measurement:false,pid:104,status:'passed',runId,manifestSha256:r.manifestSha256})+'\n');
  await writeFile(join(root,'closing.log'),closing);r.closing.outputSha256=hash(closing);
  const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),Buffer.alloc(100)]);await writeFile(join(root,'shot.png'),png);
  for(const p of r.phases){p.manifestSha256=r.manifestSha256;p.native=native(p.phase);p.screenshot={path:'shot.png',sha256:hash(png)};
    const raw=Buffer.from(JSON.stringify({task:'WB-04b',...p}));await writeFile(join(root,p.artifactPath),raw);p.artifactSha256=hash(raw);
    const out=Buffer.from(JSON.stringify(JSON.parse(raw))+'\n');await writeFile(join(root,p.outputPath),out);p.outputSha256=hash(out);
  }
  const assessed=await verifyEvidence(r,root,root);assert.equal(assessed.ok,true,assessed.message);
  await writeFile(join(root,'closing.log'),'');assert.equal((await verifyEvidence(r,root,root)).ok,false);
  await writeFile(join(root,'closing.log'),closing);
  await writeFile(join(root,r.phases[1].outputPath),'forged\n');assert.equal((await verifyEvidence(r,root,root)).ok,false);
  await writeFile(join(root,r.phases[2].artifactPath),'{}');assert.equal((await verifyEvidence(r,root,root)).ok,false);
});
test('native proof requires worker exit, tree/ACL/profile cleanup and one uninterrupted recovery job',()=>{
  assert.equal(nativeOutcome(native('actions'),'actions').ok,true);
  for(const mutate of [r=>r.pop(),r=>r.at(-1).profileDeleted=false,r=>r.at(-2).treeReaped=false,
    r=>r.at(-2).exitCode=23,r=>r[3].jobId='another-job',r=>r.splice(4,1),r=>r[2].at='invalid']){
    const rows=native('actions');mutate(rows);assert.equal(nativeOutcome(rows,'actions').ok,false);
  }
  assert.equal(nativeOutcome([],'prepare').ok,false);
});
test('all independently exited phases, ordered stages and separate closing are required',()=>{
  const good=fixture();assert.equal(reportOutcome(good).ok,true);
  for(const mutate of [r=>r.phases.pop(),r=>r.phases.reverse(),r=>r.phases[0].exitCode=23,r=>r.phases[0].timedOut=true,
    r=>r.phases[1].pid=r.phases[0].pid,r=>r.cleanup.absent=false,r=>r.cleanup.nativeJournalCount=1,
    r=>r.sourceHashesAfter['x.ts']='b'.repeat(64),r=>r.closing.measurement=true,r=>r.phases[1].manifestSha256='b'.repeat(64),
    r=>r.phases[1].timeline.pop(),r=>r.phases[1].timeline[1].at=r.phases[1].timeline[0].at.replace('123456','123455')]){
    const r=structuredClone(good);mutate(r);assert.equal(reportOutcome(r).ok,false);
  }
  const phase=good.phases[1];assert.equal(timelineOutcome(phase.timeline,phase.phase,phase.pid).ok,true);
});

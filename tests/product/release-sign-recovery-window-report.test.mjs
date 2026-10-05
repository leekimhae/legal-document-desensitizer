import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtemp,mkdir,writeFile,readFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,dirname } from 'node:path';
import { exactUtc, timelineOutcome, nativeOutcome, reportOutcome, requiredStages,runners,verifyManifest,verifyEvidence } from '../../tools/acceptance/release-sign-recovery-window-report.mjs';
import {metadataAlignmentShape,metadataSources} from '../../tools/acceptance/release-sign-recovery-metadata-alignment.mjs';

test('metadata alignment cannot permit product source substitutions or incomplete closing',()=>{
  const r=fixture();
  const sources=Object.fromEntries(metadataSources.map(name=>[name,'a'.repeat(64)]));
  r.metadataAlignment={kind:'portable-delivery-metadata-only',originalReportPath:`sensitive-window-${r.runId}-closing-repair.json`,originalReportSha256:'a'.repeat(64),
    measuredPinArchivePath:`bound-source-bytes-${r.runId.slice(0,8)}/contracts/release/portable-delivery-v1.json`,priorRepairCheckerArchivePath:`metadata-prior-checker-${r.runId}.mjs`,currentPinSha256:'b'.repeat(64),deliveryArtifactSha256:'c'.repeat(64),packageReportSha256:'d'.repeat(64),sources,
    closing:{pid:999,exitCode:0,signal:null,timedOut:false,outputPath:`sensitive-metadata-closing-${r.runId}.log`,outputSha256:'e'.repeat(64)}};
  assert.equal(metadataAlignmentShape(r).ok,true);
  for(const change of [x=>{x.metadataAlignment.sources['desktop/electron/release/release-controller.ts']='a'.repeat(64)},
    x=>{x.metadataAlignment.measuredPinArchivePath='../unbound.json'},x=>{x.metadataAlignment.kind='product-source-rebinding'},
    x=>{x.metadataAlignment.closing.pid=x.phases[0].pid},x=>{x.metadataAlignment.closing.exitCode=1},
    x=>{x.metadataAlignment.closing.timedOut=true}]){const bad=structuredClone(r);change(bad);assert.equal(metadataAlignmentShape(bad).ok,false);}
  const pending=structuredClone(r);pending.metadataAlignment.closing=null;
  assert.equal(metadataAlignmentShape(pending).ok,false);
  assert.equal(metadataAlignmentShape(pending,{pendingMetadataClosing:true}).ok,true);
});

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
  const checker='tools/acceptance/release-sign-recovery-window-report.mjs',repairRunner='tools/acceptance/run-release-sign-recovery-closing.mjs';
  for(const name of [...runners,checker,...Array.from({length:30},(_,i)=>`source-${i}.ts`)]){await mkdir(dirname(join(root,name)),{recursive:true});await writeFile(join(root,name),'source');sources[name]=hash('source');}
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
  const original={...r,status:'failed',failure:'AssertionError [ERR_ASSERTION]: unexpected native exit\n',
    closing:{phase:'closing',measurement:false,exitCode:null},cleanup:{...r.cleanup,absent:false}};
  const failedRaw=Buffer.from(JSON.stringify(original));await writeFile(join(root,'original-failed.json'),failedRaw);
  await writeFile(join(root,'original-checker.mjs'),'source');
  await writeFile(join(root,checker),'corrected refusal classification');await writeFile(join(root,repairRunner),'closing runner');
  r.checkerRepair={kind:'duplicate-sign-refusal-classification',originalReportPath:'original-failed.json',
    originalReportSha256:hash(failedRaw),archivedCheckerPath:'original-checker.mjs',
    sources:{[checker]:hash('corrected refusal classification'),[repairRunner]:hash('closing runner')}};
  assert.equal((await verifyEvidence(r,root,root)).ok,true);
  await writeFile(join(root,checker),'unbound next edit');assert.equal((await verifyEvidence(r,root,root)).ok,false);
  await writeFile(join(root,checker),'corrected refusal classification');
  await writeFile(join(root,'source-0.ts'),'product change');assert.equal((await verifyEvidence(r,root,root)).ok,false);
  await writeFile(join(root,'source-0.ts'),'source');
  await writeFile(join(root,'original-checker.mjs'),'changed original checker');assert.equal((await verifyEvidence(r,root,root)).ok,false);
  await writeFile(join(root,'original-checker.mjs'),'source');
  await writeFile(join(root,'original-failed.json'),'{}');assert.equal((await verifyEvidence(r,root,root)).ok,false);
  await writeFile(join(root,'original-failed.json'),failedRaw);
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
test('duplicate-sign refusal accepts only one error exit 2 inside its completed bound stage',()=>{
  const rows=native('fault');rows.at(-2).exitCode=2;
  rows.splice(2,0,{jobId:runId,at:rows[0].at,type:'error'});
  const timeline=['started','completed'].map((event,i)=>({stage:'duplicate-sign',event,
    at:i?'2026-10-04T01:00:01Z':'2026-10-04T01:00:00Z'}));
  assert.equal(nativeOutcome(rows,'fault',{timeline}).ok,true);
  assert.equal(nativeOutcome(rows,'fault').ok,false);
  assert.equal(nativeOutcome(rows,'actions',{timeline}).ok,false);
  for(const change of [r=>r.at(-2).exitCode=23,r=>r.splice(2,1),r=>r[1].at='2026-10-04T00:59:59Z',
    r=>r.at(-1).profileDeleted=false]){
    const altered=structuredClone(rows);change(altered);assert.equal(nativeOutcome(altered,'fault',{timeline}).ok,false);
  }
  assert.equal(nativeOutcome([...rows,...rows.map(row=>({...row,jobId:'second'}))],'fault',{timeline}).ok,false);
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

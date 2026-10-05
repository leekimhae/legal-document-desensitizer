import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isAbsolute, resolve, relative } from 'node:path';
import { phaseOutcome as originalPhaseOutcome } from './release-ipc-window-report.mjs';

export const runners=Object.freeze(['tools/acceptance/release-sign-recovery-index.js','out/main/release-sign-recovery-acceptance.js','out/main/release-ipc-acceptance.js']);
export const requiredStages=Object.freeze({prepare:['published-input'],actions:['open','sign','seal','warning','confirm','recover','audit-read','audit-verify'],
  restart:['open','persisted-signature','old-grant','audit-read'],fault:['open','duplicate-sign','bad-manifest','bad-audit','navigation-cancel','cancel-switch']});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fail=message=>({ok:false,message});
export function exactUtc(value){
  const m=/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/u.exec(value);
  if(!m)throw Error('UTC format');
  const base=Date.parse(`${m[1]}Z`);
  if(!Number.isFinite(base)||new Date(base).toISOString().slice(0,19)!==m[1])throw Error('UTC date');
  const fraction=(m[2]??'').padEnd(9,'0');
  if(fraction.slice(6)!=='000')throw Error('UTC submicrosecond precision');
  return BigInt(base)*1000n+BigInt(fraction.slice(0,6));
}
export function timelineOutcome(timeline,phase,pid){
  const expected=requiredStages[phase];
  if(!expected||!Array.isArray(timeline)||timeline.length!==expected.length*2)return fail('stage set');
  let last=-1n;
  try{for(let i=0;i<timeline.length;i++){
    const row=timeline[i],at=exactUtc(row.at);
    if(row.seq!==i+1||row.stage!==expected[Math.floor(i/2)]||row.event!==(i%2?'completed':'started')||row.pid!==pid||at<last)return fail('stage order, PID or time');
    last=at;
  }}catch{return fail('stage timestamp');}
  return {ok:true,message:''};
}
export function nativeOutcome(rows,phase,artifact={}){
  if(!Array.isArray(rows))return fail('missing native transcript');
  const jobs=new Map();
  for(const row of rows){
    if(row.type==='host'&&row.event==='failed')return fail('native host failure');
    if(!row.jobId)continue;
    if(!jobs.has(row.jobId))jobs.set(row.jobId,[]);jobs.get(row.jobId).push(row);
  }
  if(!jobs.size)return fail('no actual native worker');
  let fullRecovery=0,duplicateRefusals=0;
  for(const events of jobs.values()){
    const hosts=events.filter(row=>row.type==='host');
    if(!same(hosts.map(row=>row.event),['prepared','started','exited','cleaned']))return fail('native lifecycle order');
    const [,started,exited,cleaned]=hosts;
    if(!Number.isInteger(started.pid)||started.pid<=0||!Number.isInteger(exited.exitCode)||exited.treeReaped!==true
      ||cleaned.runtimeAclRemoved!==true||cleaned.profileDeleted!==true)return fail('native exit/cleanup');
    const recovery=events.filter(row=>row.type==='recovery.state').map(row=>row.stage);
    if(same(recovery,['warning','confirmed','secret-required','staged']))fullRecovery++;
    const cancelledWarning=phase==='fault'&&same(recovery,['warning','confirmed']);
    let duplicateRefusal=false;
    if(phase==='fault'&&exited.exitCode===2&&events.filter(row=>row.type==='error').length===1){
      const bounds=artifact.timeline?.filter(row=>row.stage==='duplicate-sign');
      try{duplicateRefusal=bounds?.length===2&&bounds[0].event==='started'&&bounds[1].event==='completed'
        &&exactUtc(hosts[0].at)>=exactUtc(bounds[0].at)&&exactUtc(cleaned.at)<=exactUtc(bounds[1].at);}
      catch{duplicateRefusal=false;}
    }
    if(duplicateRefusal&&++duplicateRefusals!==1)return fail('multiple duplicate-sign error exits');
    if(exited.exitCode!==0&&!cancelledWarning&&!duplicateRefusal)return fail('unexpected native exit');
    let previous=-1n;
    try{for(const row of events){const at=exactUtc(row.at);if(at<previous)return fail('native time order');previous=at;}}
    catch{return fail('native timestamp');}
  }
  if(phase==='actions'&&fullRecovery!==1)return fail('recovery must use one continuous native conversation');
  return {ok:true,message:''};
}
export function reportOutcome(r,{pendingClosing=false}={}){
  if(r?.task!=='WB-04b'||r.status!=='passed'||r.failure!==null||!/^[a-f0-9-]{36}$/u.test(r.runId)||!/^[a-f0-9]{64}$/u.test(r.manifestSha256))return fail('report identity/status');
  if(!same(r.phases?.map(p=>p.phase),Object.keys(requiredStages)))return fail('phase set/order');
  if(new Set(r.phases.map(p=>p.pid)).size!==r.phases.length)return fail('independent PID');
  let previous=-1n;
  for(const p of r.phases){
    if(!Number.isInteger(p.pid)||p.pid<=0||p.exitCode!==0||p.signal||p.timedOut||p.status!=='passed'||p.runId!==r.runId||p.manifestSha256!==r.manifestSha256
      ||!same(p.checks,requiredStages[p.phase])||!timelineOutcome(p.timeline,p.phase,p.pid).ok)return fail(`invalid phase ${p.phase}`);
    const start=exactUtc(p.timeline[0].at),end=exactUtc(p.timeline.at(-1).at);
    if(start<previous)return fail('overlapping phase time');previous=end;
    for(const key of ['artifactSha256','outputSha256'])if(!/^[a-f0-9]{64}$/u.test(p[key]))return fail('raw evidence digest');
  }
  if(!r.sourceHashes||!Object.keys(r.sourceHashes).length||!same(r.sourceHashes,r.sourceHashesAfter)
    ||Object.values(r.sourceHashes).some(d=>!/^[a-f0-9]{64}$/u.test(d)))return fail('source drift');
  if(r.cleanup?.absent!==true||r.cleanup.nativeJournalCount!==0||r.cleanup.caseLeaseCount!==0)return fail('cleanup');
  if(r.closing?.phase!=='closing'||r.closing.measurement!==false)return fail('closing');
  if(pendingClosing){if(r.closing.exitCode!==null)return fail('pending closing already supplied');}
  else if(r.closing.exitCode!==0||!Number.isInteger(r.closing.pid)||r.closing.pid<=0||r.phases.some(p=>p.pid===r.closing.pid)
    ||!/^[a-f0-9]{64}$/u.test(r.closing.outputSha256??''))return fail('closing process/output');
  return {ok:true,message:''};
}
function boundPath(root,path){const result=resolve(root,path),rel=relative(root,result);if(!rel||rel.startsWith('..')||isAbsolute(rel)||isAbsolute(path))throw Error('evidence path');return result;}
export async function verifyManifest(path,digest,repo,{checkerArchive,pinArchive}={}){
  const raw=await readFile(path);if(sha(raw)!==digest)throw Error('manifest digest');
  const manifest=JSON.parse(raw);
  if(manifest.version!==1||!same(manifest.runners,runners)||!manifest.sources||Object.keys(manifest.sources).length<30)throw Error('manifest runner/source set');
  for(const runner of runners)if(!Object.hasOwn(manifest.sources,runner))throw Error('unbound runner');
  for(const [name,hash] of Object.entries(manifest.sources)){
    const source=checkerArchive&&name==='tools/acceptance/release-sign-recovery-window-report.mjs'?checkerArchive
      :pinArchive&&name==='contracts/release/portable-delivery-v1.json'?pinArchive:boundPath(repo,name);
    if(!/^[a-f0-9]{64}$/u.test(hash)||sha(await readFile(source))!==hash)throw Error(`source drift: ${name}`);
  }
  return manifest;
}
export async function verifyCheckerRepair(r,artifactRoot,repo,options={}){
  const repair=r.checkerRepair;if(!repair)return {};
  if(repair.kind!=='duplicate-sign-refusal-classification')throw Error('checker repair scope');
  const expected=['tools/acceptance/release-sign-recovery-window-report.mjs','tools/acceptance/run-release-sign-recovery-closing.mjs'].sort();
  if(!same(Object.keys(repair.sources??{}).sort(),expected))throw Error('checker repair source set');
  for(const [name,digest] of Object.entries(repair.sources)){
    const source=name==='tools/acceptance/release-sign-recovery-window-report.mjs'&&options.repairCheckerArchive
      ?options.repairCheckerArchive:boundPath(repo,name);
    if(!/^[a-f0-9]{64}$/u.test(digest)||sha(await readFile(source))!==digest)throw Error('checker repair source drift');
  }
  const raw=await readFile(boundPath(artifactRoot,repair.originalReportPath));
  if(sha(raw)!==repair.originalReportSha256)throw Error('changed original failed report');
  const original=JSON.parse(raw);
  if(original.status!=='failed'||!original.failure?.startsWith('AssertionError [ERR_ASSERTION]: unexpected native exit\n')
    ||original.runId!==r.runId||original.manifestSha256!==r.manifestSha256||!same(original.phases,r.phases)
    ||!same(original.sourceHashes,r.sourceHashes)||!same(original.sourceHashesAfter,r.sourceHashesAfter)
    ||original.closing?.exitCode!==null||original.cleanup?.path!==r.cleanup?.path
    ||original.cleanup.nativeJournalCount!==0||original.cleanup.caseLeaseCount!==0)throw Error('checker repair original measurement');
  return {checkerArchive:boundPath(artifactRoot,repair.archivedCheckerPath)};
}
export async function verifyEvidence(r,artifactRoot,repo,options={}){
  const result=reportOutcome(r,options);if(!result.ok)return result;
  try{
    const repair=await verifyCheckerRepair(r,artifactRoot,repo,options);
    const manifest=await verifyManifest(boundPath(artifactRoot,r.manifestPath),r.manifestSha256,repo,{...repair,pinArchive:options.sourcePinArchive});
    if(!same(manifest.sources,r.sourceHashes))throw Error('manifest/report source mismatch');
    if(!options.pendingClosing){
      const output=await readFile(boundPath(artifactRoot,r.closing.outputPath));
      if(sha(output)!==r.closing.outputSha256)throw Error('changed closing output');
      const lines=output.toString('utf8').split(/\r?\n/u).filter(line=>line.startsWith('{"task":"WB-04b"'));
      if(lines.length!==1)throw Error('closing verdict set');const verdict=JSON.parse(lines[0]);
      if(verdict.phase!=='closing'||verdict.measurement!==false||verdict.status!=='passed'||verdict.pid!==r.closing.pid
        ||verdict.runId!==r.runId||verdict.manifestSha256!==r.manifestSha256)throw Error('closing raw identity');
    }
    for(const p of r.phases){
      const raw=await readFile(boundPath(artifactRoot,p.artifactPath)),out=await readFile(boundPath(artifactRoot,p.outputPath));
      if(sha(raw)!==p.artifactSha256||sha(out)!==p.outputSha256)throw Error('changed raw evidence');
      const artifact=JSON.parse(raw);
      if(!same(artifact.timeline,p.timeline)||!same(artifact.checks,p.checks)||artifact.pid!==p.pid||artifact.runId!==r.runId||artifact.manifestSha256!==r.manifestSha256||artifact.status!=='passed')throw Error('artifact identity');
      if(artifact.preparation){
        const assessed=originalPhaseOutcome(out.toString('utf8'),{code:p.exitCode,signal:p.signal,timedOut:p.timedOut},'publish',r.runId);
        if(!assessed.ok)throw Error('original preparation transcript');
        const original=await readFile(boundPath(repo,relative(repo,artifact.preparation.artifactPath)));
        if(sha(original)!==artifact.preparation.sha256)throw Error('changed preparation artifact');
        const saved=JSON.parse(original);
        if(saved.readings?.pid!==p.pid||!same(saved.checks,assessed.verdict.checks))throw Error('preparation identity/checks');
      }else{
        const native=nativeOutcome(artifact.native,p.phase,artifact);if(!native.ok)throw Error(native.message);
        const lines=out.toString('utf8').split(/\r?\n/u).filter(line=>line.startsWith('{"task":"WB-04b"'));
        if(lines.length!==1||!same(JSON.parse(lines[0]),artifact))throw Error('raw child verdict');
        const shot=await readFile(boundPath(artifactRoot,artifact.screenshot.path));
        if(shot.length<=100||sha(shot)!==artifact.screenshot.sha256||!shot.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error('screenshot');
      }
    }
    if(r.fixture?.mode==='reused-original-initialization'){
      const f=r.fixture,raw=await readFile(boundPath(artifactRoot,f.initializerReportPath));
      if(sha(raw)!==f.initializerReportSha256)throw Error('changed initializer evidence');
      const initial=JSON.parse(raw),p=initial.phases?.[0];
      if(initial.runId!==f.initializerRunId||p?.phase!=='prepare'||p.exitCode!==0||p.status!=='passed'||f.initializationPhaseExit!==0
        ||f.initializerParentExit!==(initial.status==='passed'?0:1))throw Error('initializer exit/scope');
      const checkpoint=await readFile(boundPath(artifactRoot,f.checkpointPath));
      if(sha(checkpoint)!==f.checkpointSha256||Object.keys(JSON.parse(checkpoint).files).length!==f.files)throw Error('changed input checkpoint');
      const originalOut=await readFile(boundPath(artifactRoot,p.outputPath)),originalArtifact=await readFile(boundPath(artifactRoot,p.artifactPath));
      if(sha(originalOut)!==p.outputSha256||sha(originalArtifact)!==p.artifactSha256)throw Error('initializer raw evidence');
      const originalVerdict=originalPhaseOutcome(originalOut.toString('utf8'),{code:p.exitCode,signal:p.signal,timedOut:p.timedOut},'publish',initial.runId);
      if(!originalVerdict.ok)throw Error('initializer process verdict');
      const prepared=JSON.parse(originalArtifact),binding=prepared.preparation;
      if(prepared.pid!==p.pid||prepared.runId!==initial.runId||!binding)throw Error('initializer artifact identity');
      const upstream=await readFile(boundPath(repo,relative(repo,binding.artifactPath))),saved=JSON.parse(upstream);
      if(sha(upstream)!==binding.sha256||saved.runId!==initial.runId||saved.readings?.pid!==p.pid
        ||!same(saved.checks,originalVerdict.verdict.checks))throw Error('initializer upstream evidence');
      // Preserve the historical producer identity. The new, source-bound
      // preparation phase revalidates every published input byte after fixes;
      // the failed initializer parent is never promoted to a current pass.
      const initialManifest=await readFile(boundPath(artifactRoot,initial.manifestPath));
      if(sha(initialManifest)!==initial.manifestSha256||!same(JSON.parse(initialManifest).sources,initial.sourceHashes))throw Error('initializer source identity');
    }
    return {ok:true,message:''};
  }catch(error){return fail(error.message);}
}

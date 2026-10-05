import {createHash} from 'node:crypto';
import {readFile,lstat} from 'node:fs/promises';
import {resolve,relative,isAbsolute} from 'node:path';
import {verifyEvidence} from './release-sign-recovery-window-report.mjs';
import {verifyArchiveIdentity} from '../portable/archive-identity.mjs';
import {packagedSensitiveOutcome} from '../portable/packaged-sensitive-report.mjs';
import {verifyPackagedCheckerRepair,verifyPackagedClosingRecords} from '../portable/packaged-checker-repair.mjs';
const pin='contracts/release/portable-delivery-v1.json';
export const metadataSources=Object.freeze(['tools/acceptance/release-sign-recovery-metadata-alignment.mjs','tools/acceptance/run-release-sign-recovery-metadata-closing.mjs','tools/acceptance/release-sign-recovery-window-report.mjs',
 'tools/portable/packaged-sensitive-report.mjs','tools/portable/packaged-release-ui-report.mjs','tools/portable/packaged-release-ipc-report.mjs','tools/portable/packaged-checker-repair.mjs']);
const sha=b=>createHash('sha256').update(b).digest('hex'),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),hex=/^[a-f0-9]{64}$/u;
const keysEqual=(a,b)=>same(Object.keys(a??{}).sort(),[...b].sort());
function pathIn(base,name){if(typeof name!=='string'||isAbsolute(name)||name.includes('\\')||name.includes('\0'))throw Error('unsafe bound path');const target=resolve(base,name),rel=relative(resolve(base),target);if(rel.startsWith('..')||isAbsolute(rel))throw Error('escaping bound path');return target;}
export async function metadataPackageOutcome(packaged,repo){
 try{
  const verdict=packagedSensitiveOutcome(packaged);if(!verdict.ok)throw Error(verdict.message);
  for(const [file,digest] of Object.entries(packaged.sourceHashes)){
   const raw=await readFile(pathIn(repo,file));
   const normalized=/\.(?:ts|js|mjs|py|cs|json|html|css)$/iu.test(file)?Buffer.from(raw.toString('utf8').replace(/\r\n?/gu,'\n')):raw;
   if(sha(normalized)!==digest)throw Error('metadata peer package source drift');
  }
  if(packaged.checkerRepair?.kind!=='signing-status-control')throw Error('metadata peer package independent repair/closing required');
  const original=await verifyPackagedCheckerRepair(packaged,repo);
  if(original.cleanup.path!==packaged.cleanup.path)throw Error('metadata peer package cleanup identity');
  await verifyPackagedClosingRecords(packaged,repo);
  for(const phase of packaged.phases){
   const raw=await readFile(pathIn(repo,`artifacts/WB-04/packaged-release-ui-${phase.name}-${packaged.runId}.json`));
   if(!same(JSON.parse(raw),phase.transcript))throw Error('metadata peer package raw phase changed');
  }
  try{await lstat(packaged.cleanup.path);throw Error('metadata peer package root remains');}catch(error){if(error.code!=='ENOENT')throw error;}
  return {ok:true,message:'peer package actual sensitive journey, raw evidence and closing verified'};
 }catch(error){return {ok:false,message:error.message};}
}
export function metadataAlignmentShape(r,options={}){
 const m=r.metadataAlignment,fail=message=>({ok:false,message});
 if(!m||!keysEqual(m,['kind','originalReportPath','originalReportSha256','measuredPinArchivePath','priorRepairCheckerArchivePath','currentPinSha256','deliveryArtifactSha256','packageReportSha256','sources','closing'])
  ||m.kind!=='portable-delivery-metadata-only')return fail('metadata alignment scope');
 if(m.originalReportPath!==`sensitive-window-${r.runId}-closing-repair.json`
  ||m.measuredPinArchivePath!==`bound-source-bytes-${r.runId.slice(0,8)}/${pin}`
  ||m.priorRepairCheckerArchivePath!==`metadata-prior-checker-${r.runId}.mjs`)return fail('metadata archive identity');
 if(!['originalReportSha256','currentPinSha256','deliveryArtifactSha256','packageReportSha256'].every(k=>hex.test(m[k]))
  ||!keysEqual(m.sources,metadataSources)||!Object.values(m.sources).every(v=>hex.test(v)))return fail('metadata source set');
 if(options.pendingMetadataClosing&&m.closing===null)return {ok:true,message:'metadata closing pending, no completed pass'};
 const c=m.closing;
 if(!c||!keysEqual(c,['pid','exitCode','signal','timedOut','outputPath','outputSha256'])||!Number.isInteger(c.pid)||c.pid<1
  ||r.phases.some(p=>p.pid===c.pid)||c.pid===r.closing.pid||c.exitCode!==0||c.signal!==null||c.timedOut!==false
  ||c.outputPath!==`sensitive-metadata-closing-${r.runId}.log`||!hex.test(c.outputSha256))return fail('metadata independent closing');
 return {ok:true,message:'metadata alignment structure'};
}
export async function verifyMetadataAlignedEvidence(r,artifactRoot,repo,options={}){
 try{
  const shape=metadataAlignmentShape(r,options);if(!shape.ok)throw Error(shape.message);
  const m=r.metadataAlignment;
  for(const [file,digest] of Object.entries(m.sources))if(sha(await readFile(pathIn(repo,file)))!==digest)throw Error('metadata source drift');
  const originalRaw=await readFile(pathIn(artifactRoot,m.originalReportPath));if(sha(originalRaw)!==m.originalReportSha256)throw Error('metadata original report changed');
  const original=JSON.parse(originalRaw),without=structuredClone(r);delete without.metadataAlignment;
  if(!same(original,without)||original.metadataAlignment||!original.checkerRepair||original.status!=='passed')throw Error('metadata changed measured window');
  const oldPin=await readFile(pathIn(artifactRoot,m.measuredPinArchivePath));if(sha(oldPin)!==r.sourceHashes[pin])throw Error('metadata measured pin archive');
  const priorChecker=await readFile(pathIn(artifactRoot,m.priorRepairCheckerArchivePath));
  if(sha(priorChecker)!==r.checkerRepair.sources['tools/acceptance/release-sign-recovery-window-report.mjs'])throw Error('metadata prior checker archive');
  const newPinRaw=await readFile(pathIn(repo,pin));if(sha(newPinRaw)!==m.currentPinSha256)throw Error('metadata current pin changed');
  const declaration=JSON.parse(newPinRaw);
  const deliveryRaw=await readFile(pathIn(repo,'artifacts/T09.5/release-acceptance.json'));
  if(sha(deliveryRaw)!==m.deliveryArtifactSha256)throw Error('metadata delivery evidence changed');
  const delivery=JSON.parse(deliveryRaw);
  if(delivery.task!=='T09.5'||delivery.status!=='passed'||delivery.checks.length!==66||delivery.checks.some(c=>!c.ok)||delivery.failedCheckIds.length)throw Error('metadata delivery not measured');
  for(const [file,digest] of Object.entries(delivery.sourceSha256))if(sha(Buffer.from((await readFile(pathIn(repo,file),'utf8')).replaceAll('\r\n','\n')))!==digest)throw Error('metadata delivery source drift');
  const packageRaw=await readFile(pathIn(repo,'artifacts/WB-04/packaged-release-ui.json'));
  if(sha(packageRaw)!==m.packageReportSha256)throw Error('metadata delivered UI evidence changed');
  const packaged=JSON.parse(packageRaw);
  const peer=await metadataPackageOutcome(packaged,repo);if(!peer.ok)throw Error(peer.message);
  for(const [file,binding] of Object.entries(packaged.packageBindings))if(binding.packaged!==binding.current||sha(await readFile(pathIn(repo,file)))!==binding.current)throw Error('metadata delivered product changed');
  const full=declaration.profiles.find(p=>p.profile==='full'),measured=delivery.profiles.find(p=>p.profile==='full');
  if(!full||!measured||full.archiveSha256!==packaged.archive.sha256
   ||measured.archiveSha256!==full.archiveSha256||measured.archiveBytes!==full.archiveBytes||measured.entries!==full.entries
   ||measured.unpackedBytes!==full.unpackedBytes||measured.manifestSha256!==full.manifestSha256)throw Error('metadata current actual ZIP disagreement');
  await verifyArchiveIdentity(packaged.archive,pathIn(repo,'releases/portable/legal-redactor-portable-full-0.1.0.zip'));
  // Explicitly archive only the measured licensing pin and the prior QA checker.
  // Every product/build source is still verified against the real current checkout.
  const sourceSet={...r.sourceHashes,...r.checkerRepair.sources};
  for(const [file,digest] of Object.entries(sourceSet)){
   const source=pathIn(repo,file);
   const raw=file===pin?oldPin:file==='tools/acceptance/release-sign-recovery-window-report.mjs'?priorChecker:await readFile(source);
   if(sha(raw)!==digest)throw Error(`metadata forbidden source drift: ${file}`);
  }
  const base=await verifyEvidence(original,artifactRoot,repo,{sourcePinArchive:pathIn(artifactRoot,m.measuredPinArchivePath),repairCheckerArchive:pathIn(artifactRoot,m.priorRepairCheckerArchivePath)});if(!base.ok)throw Error(base.message);
  if(!options.pendingMetadataClosing){
   const raw=await readFile(pathIn(artifactRoot,m.closing.outputPath));if(sha(raw)!==m.closing.outputSha256)throw Error('metadata closing output changed');
   const lines=raw.toString('utf8').split(/\r?\n/u).filter(l=>l.startsWith('{"task":"WB-04b"'));
   if(lines.length!==1)throw Error('metadata closing verdict set');const v=JSON.parse(lines[0]);
   if(v.phase!=='metadata-closing'||v.measurement!==false||v.status!=='passed'||v.pid!==m.closing.pid||v.runId!==r.runId
    ||v.manifestSha256!==r.manifestSha256||v.currentPinSha256!==m.currentPinSha256||v.originalReportSha256!==m.originalReportSha256)throw Error('metadata closing raw identity');
  }
  // Recheck the real checkout and metadata after all read-back work.
  for(const [file,digest] of Object.entries(sourceSet))if(file!==pin&&file!=='tools/acceptance/release-sign-recovery-window-report.mjs'&&sha(await readFile(pathIn(repo,file)))!==digest)throw Error('metadata postcheck product drift');
  for(const [file,digest] of Object.entries(m.sources))if(sha(await readFile(pathIn(repo,file)))!==digest)throw Error('metadata postcheck verifier drift');
  if(sha(await readFile(pathIn(repo,pin)))!==m.currentPinSha256)throw Error('metadata postcheck pin drift');
  return {ok:true,message:'original real window and unchanged current product verified; only licensing pin has independent actual ZIP alignment'};
 }catch(error){return {ok:false,message:error.message};}
}

import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {preflightTable} from './planning.mjs';

const RUN='full16-20261116-01',ARTIFACT='artifacts/WB-08/r4-full-candidate-20261113/'+RUN;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
const write=(file,bytes)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes,{flag:'wx'});};
const relative=(root,file)=>path.relative(root,file).replaceAll('\\','/');

/** New host-only revision: no VM, process, package rebuild, credentials or old-file writes. */
export async function buildHostRevision02({repo=fileURLToPath(new URL('../../../',import.meta.url)),previousRoot,outputRoot,revisionRoot,proofToolFile,dependencyRecords}={}){
 repo=path.resolve(repo);previousRoot=path.resolve(previousRoot??path.join(repo,'.task-work/r16-preparation'));outputRoot=path.resolve(outputRoot??path.join(repo,'.task-work/r16-preparation-hostfix02'));revisionRoot=path.resolve(revisionRoot??path.join(repo,ARTIFACT,'tool-preparation/host-revision-02'));
 if(fs.existsSync(outputRoot)||fs.existsSync(revisionRoot))throw Error('FRESH_HOST_REVISION_REQUIRED');
 const before=preflightTable(previousRoot);
 if(before.table.run!==RUN||before.table.round!==16||before.table.executionScope!=='ROUND_BOUND')throw Error('ROUND16_PREVIOUS_TABLE_REQUIRED');
 proofToolFile=path.resolve(proofToolFile??path.join(repo,'tools/wb08/r4-host/stage-current-proof.mjs'));
 const proofBytes=fs.readFileSync(proofToolFile),copies=[];
 for(const item of before.table.inventory){
  if(path.isAbsolute(item.file)||item.file.split(/[\\/]/u).includes('..'))throw Error('EXPECTED_RELATIVE_ORIGINAL_INVENTORY');
  const bytes=item.file==='stage-current-proof.mjs'?proofBytes:fs.readFileSync(path.join(previousRoot,item.file));
  if(item.file!=='stage-current-proof.mjs'&&(sha(bytes)!==item.sha256||bytes.length!==item.bytes))throw Error('PREVIOUS_SOURCE_CHANGED '+item.file);
  copies.push({file:item.file,bytes});
 }
 if(dependencyRecords===undefined){
  const module=await import(pathToFileURL(proofToolFile));
  if(typeof module.collectAuditorImportClosure!=='function')throw Error('AUDIT_CLOSURE_COLLECTOR_REQUIRED');
  dependencyRecords=module.collectAuditorImportClosure(previousRoot);
 }
 if(!Array.isArray(dependencyRecords)||!dependencyRecords.length)throw Error('AUDIT_CLOSURE_REQUIRED');
 const table=structuredClone(before.table),auditorDependencies=[],seen=new Set();
 table.inventory=table.inventory.map(item=>{const bytes=copies.find(copy=>copy.file===item.file).bytes;return{...item,source:path.join(outputRoot,item.file),bytes:bytes.length,sha256:sha(bytes)};});
 const provenanceFile=path.join(repo,ARTIFACT,'tool-preparation/host-revision-02-source-provenance.json');
 const provenance=fs.existsSync(provenanceFile)?{provenanceFile,provenanceSha256:sha(fs.readFileSync(provenanceFile))}:{provenance:'Current exact import closure frozen for host revision; no claim of a historical Paddle source manifest or verified package tarball.'};
 for(const dependency of dependencyRecords){
  const original=fs.realpathSync(path.resolve(dependency.file??dependency.path)),bytes=fs.readFileSync(original),key=original.toLowerCase();
  if(seen.has(key))throw Error('AUDIT_DEPENDENCY_DUPLICATE');seen.add(key);
  if(bytes.length!==dependency.bytes||sha(bytes)!==dependency.sha256)throw Error('AUDIT_DEPENDENCY_SHA256 '+original);
  const inside=relative(previousRoot,original),internal=!inside.startsWith('../')&&inside!=='..'&&!path.isAbsolute(inside);
  const file=internal?inside:original;
  auditorDependencies.push({file,bytes:bytes.length,sha256:sha(bytes),...provenance});
  if(internal){
   const item=table.inventory.find(row=>row.file===file);if(!item||item.bytes!==bytes.length||item.sha256!==sha(bytes))throw Error('INTERNAL_AUDITOR_NOT_IN_INVENTORY '+file);
  }else{
   table.inventory.push({file,bytes:bytes.length,sha256:sha(bytes),classification:'AUDIT_DEPENDENCY',reason:'Exact current static auditor import closure, frozen before import; provenance distinguishes HEAD source comparison from current zod package pins.',...provenance});
  }
 }
 table.auditorDependencies=auditorDependencies;
 table.hostRevision={revision:2,reason:'Bind proof target to the actual round and pin the complete auditor import closure before import.',previousTableSha256:before.tableSha256,previousSourceManifestSha256:before.table.sourceManifestSha256,stagedSourcesAndArchivesUnchanged:true};
 const tableBytes=json(table),tableSha256=sha(tableBytes),prerequisiteEvidence=[];
 for(const file of [path.join(repo,ARTIFACT,'preflight-binding.json'),path.join(repo,ARTIFACT,'tool-preparation/remote-stage-01/remote-21-dependency-check.json')]){
  if(fs.existsSync(file)){const bytes=fs.readFileSync(file);prerequisiteEvidence.push({file,bytes:bytes.length,sha256:sha(bytes),rerun:false});}
 }
 const originalSourceManifest=path.join(repo,ARTIFACT,'tool-preparation/prepared-tools-manifest.json');
 const sourceManifestBytes=fs.readFileSync(originalSourceManifest);
 if(sha(sourceManifestBytes)!==before.table.sourceManifestSha256)throw Error('ROUND16_SOURCE_MANIFEST_CHANGED');
 const sourceManifest=JSON.parse(sourceManifestBytes);
 for(const row of sourceManifest.rows){const file=relative(previousRoot,row.source),copy=copies.find(candidate=>candidate.file===file);if(!copy||copy.bytes.length!==row.bytes||sha(copy.bytes)!==row.sha256)throw Error('ROUND16_STAGED_SOURCE_CHANGED '+file);}
 const unchangedArchives=copies.filter(row=>row.file.endsWith('.zip')).length;
 if(sourceManifest.rows.length!==195||unchangedArchives!==2)throw Error('EXPECTED_SOURCE_AND_UPLOAD_ARCHIVES');
 // The third archive is the independent 21-tool package, already checked remotely.
 const packages=JSON.parse(fs.readFileSync(path.join(repo,ARTIFACT,'tool-preparation/packages.json'))),archiveRows=[];
 for(const kind of ['step03','helpers','external']){const row=packages[kind],file=path.join(repo,ARTIFACT,'tool-preparation',row.archive),bytes=fs.readFileSync(file);if(bytes.length!==row.bytes||sha(bytes)!==row.sha256)throw Error('ARCHIVE_CHANGED '+kind);archiveRows.push({kind,file,bytes:bytes.length,sha256:sha(bytes)});}
 fs.mkdirSync(outputRoot,{recursive:true});fs.mkdirSync(revisionRoot,{recursive:true});
 for(const copy of copies)write(path.join(outputRoot,copy.file),copy.bytes);
 write(path.join(outputRoot,'call-table.json'),tableBytes);
 write(path.join(outputRoot,'binding.json'),json({schemaVersion:1,authorization:'HOST_ONLY',run:RUN,round:16,sourceManifestSha256:before.table.sourceManifestSha256,sourceManifest:originalSourceManifest,callTableSha256:tableSha256,limits:'Root must provide the already authorized actual session/base/startOnce/guestRoot/install/bundle before use. Existing remote prerequisites are retained without replay.'}));
 const result={status:'ROUND16_HOST_REVISION_02_PREPARED_NOT_BUSINESS',run:RUN,round:16,previousRoot,outputRoot,previousTableSha256:before.tableSha256,callTableSha256:tableSha256,sourceManifestSha256:before.table.sourceManifestSha256,unchangedSourceFiles:195,unchangedPowerShellFiles:copies.filter(row=>row.file.endsWith('.ps1')).length,unchangedArchives:3,archives:archiveRows,changedHostFiles:[{file:'stage-current-proof.mjs',beforeSha256:before.table.inventory.find(row=>row.file==='stage-current-proof.mjs').sha256,afterSha256:sha(proofBytes)}],auditorDependencyFiles:auditorDependencies.length,inventoryFiles:table.inventory.length,prerequisiteEvidence,businessStarted:false,productStarted:false,vmActions:0};
 const after=preflightTable(outputRoot);if(after.tableSha256!==tableSha256)throw Error('REVISION_TABLE_CHANGED');
 write(path.join(revisionRoot,'call-table.json'),tableBytes);write(path.join(revisionRoot,'revision-report.json'),json(result));
 return result;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv.length!==2)throw Error('BUILD_HOST_REVISION_ACCEPTS_NO_ARGUMENTS');
 console.log(JSON.stringify(await buildHostRevision02()));
}

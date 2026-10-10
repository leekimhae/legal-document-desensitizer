import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readFile,writeFile,mkdir,stat} from 'node:fs/promises';
import {join,resolve,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {composeArchive} from '../../../tools/portable/build-portable.mjs';
import * as P from '../../../tools/portable/profile.mjs';
import {readEntry} from '../../../tools/portable/zip-read.mjs';
import {measureArchive} from '../../../tools/release/run-release-acceptance.mjs';
import {analyseArchive,buildLicenseIndex,buildNotice,buildManifest} from '../../../tools/release/build-release-manifest.mjs';
import {BASELINE_GATES,TASK_BOOK,taskBookRow} from '../../../tools/release/manifest.mjs';
import {captureInventory,sha} from '../../WB-06/prepare-fix-20261009/source-inventory.mjs';
import {assertSourceMap,assertArchiveMeasurement,assertDistributionConditions} from './checks.mjs';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
assert.equal(resolve(process.cwd()),repo,'release generator captures repository cwd');
const profile=process.argv[2];assert.ok(['core','full'].includes(profile));
const fixed=process.argv[3]==='fix',prefix=fixed?'fix-':'';
const preflight=JSON.parse(await readFile(join(here,fixed?'fix-candidate.json':'preflight.json'),'utf8'));
const built=JSON.parse(await readFile(join(here,`${prefix}build-${profile}.json`),'utf8'));
assert.equal(built.status,'built');assert.equal(built.exitCode,0);assertSourceMap(await captureInventory(repo),preflight.sourceMap);
const archive=join(repo,built.archive),report={schemaVersion:1,task:'WB-07',runId:preflight.runId,profile,status:'running',
  startedAt:new Date().toISOString(),archive:built.archive,productionReady:false,closed:false,distributionAllowed:false,checks:[]};
const check=(id,fn)=>{try{fn();report.checks.push({id,passed:true});}catch(e){report.checks.push({id,passed:false,error:e.message});}};
const save=()=>writeFile(join(here,`${prefix}verify-${profile}.json`),JSON.stringify(report,null,2)+'\n');await save();
try{
  const measured=measureArchive(archive);
  const portable=JSON.parse(readEntry(archive,P.ARCHIVE_ROOT+'/'+P.MANIFEST_NAME).data.toString('utf8'));
  const expected=composeArchive(profile,{compress:false});
  const relativeName=name=>name.startsWith(P.ARCHIVE_ROOT+'/')?name.slice(P.ARCHIVE_ROOT.length+1):name;
  check('new-archive-is-the-build-result',()=>{assert.equal(measured.sha256,built.archiveSha256);assert.equal(measured.bytes,built.archiveBytes);});
  check('independent-content-crc-size-manifest-and-selection',()=>assertArchiveMeasurement(measured,portable,{profile,version:built.app.version,expectedEntries:expected.entries.map(e=>relativeName(e.name))}));
  check('every-selected-current-payload-matches-independent-read',()=>{for(const e of expected.entries){const actual=measured.digestByPath.get(relativeName(e.name));assert.ok(actual,e.name);assert.equal(actual.sha256,e.sha256,e.name);assert.equal(actual.bytes,e.bytes,e.name);}});
  check('candidate-path-and-version-name',()=>{assert.equal(basename(archive),P.archiveFileFor(profile,built.app.version));assert.equal(dirname(archive),join(repo,preflight.packageDirectory));assert.equal(portable.runtime.electron,built.runtime.electron);assert.equal(portable.runtime.python,built.runtime.python);});
  const analysis=analyseArchive(profile,archive,built.archive);
  const {index,carried}=buildLicenseIndex(analysis),indexText=JSON.stringify(index,null,2)+'\n';
  const indexBytes={bytes:Buffer.byteLength(indexText),sha256:sha(Buffer.from(indexText))};
  const notice=buildNotice(analysis,carried),noticeBytes={bytes:Buffer.byteLength(notice),sha256:sha(Buffer.from(notice))};
  const manifest=buildManifest(analysis,{notice,licenseIndex:index,noticeBytes,indexBytes,carried,taskRow:taskBookRow(readFileSync(join(repo,TASK_BOOK),'utf8'))});
  const folder=join(repo,preflight.packageDirectory,`release-${profile}-${built.app.version}`);await mkdir(folder,{recursive:true});
  for(const [p,content]of [['发布清单.json',JSON.stringify(manifest,null,2)+'\n'],['THIRD_PARTY_NOTICES.md',notice],['licenses/索引.json',indexText]]){await mkdir(dirname(join(folder,p)),{recursive:true});await writeFile(join(folder,p),content);}
  const delivered=[];
  for(const row of carried){const bytes=await readFile(join(repo,row.repoPath)),path=`licenses/组件/${row.componentId}/${row.basename}`;assert.equal(bytes.length,row.bytes);assert.equal(sha(bytes),row.sha256);await mkdir(dirname(join(folder,path)),{recursive:true});await writeFile(join(folder,path),bytes);delivered.push({path,bytes:bytes.length,sha256:sha(bytes)});}
  check('license-originals-and-supplementary-digests',()=>{for(const c of manifest.components){for(const t of [...c.licenseTexts,...c.supplementaryTexts]){if(c.outsideTheArchive)continue;const path=t.path?.startsWith(P.ARCHIVE_ROOT+'/')?t.path.slice(P.ARCHIVE_ROOT.length+1):t.path;const actual=measured.digestByPath.get(path);assert.ok(actual,`${c.id}:${path}`);assert.equal(actual.bytes,t.bytes,`${c.id}:${path}`);assert.equal(actual.sha256,t.sha256,`${c.id}:${path}`);}}assert.deepEqual(analysis.supplementary.unmatched,[]);});
  check('delivered-notice-index-and-carried-originals',()=>{for(const row of [...delivered,{path:'THIRD_PARTY_NOTICES.md',...noticeBytes},{path:'licenses/索引.json',...indexBytes}]){const bytes=readFileSync(join(folder,row.path));assert.equal(bytes.length,row.bytes);assert.equal(sha(bytes),row.sha256);}});
  check('independent-baseline-and-exact-model-set',()=>{for(const gate of BASELINE_GATES){const hits=gate.presence(measured.relatives);const want=gate.expect[profile];const holds=want==='absent'?hits.length===0:hits.length>0;assert.equal(holds,true,gate.id);const recorded=analysis.gates.find(x=>x.id===gate.id);assert.equal(recorded.holds,true,gate.id);if(gate.exactSet&&want==='present'){assert.deepEqual([...hits].sort(),gate.exactSet.names.map(n=>gate.exactSet.prefix+n).sort(),gate.id);}}});
  check('residue-readings-match-independent-name-and-content-scan',()=>{for(const [rows,hits]of [[manifest.residue.nameRules,measured.nameHits],[manifest.residue.contentRules,measured.contentHits]])for(const r of rows){assert.equal(r.files,hits[r.id].length,r.id);assert.equal(r.pathsDigest,sha(Buffer.from([...hits[r.id]].sort().join('\n'))),r.id);assert.equal(r.firstParty,0,r.id);assert.equal(r.unattributed,0,r.id);assert.equal(r.byComponent.reduce((n,x)=>n+x.count,0),r.files,r.id);}});
  const conditions={unknownComponents:manifest.licenseSummary.withoutSpdxId,missingLicenseComponents:manifest.licenseSummary.withoutAnyLicenseEvidence,
    failedGates:analysis.gates.filter(g=>!g.holds).map(g=>g.id),unattributedResidue:[...manifest.residue.nameRules,...manifest.residue.contentRules].filter(x=>x.unattributed).map(x=>x.id),
    firstPartyResidue:[...manifest.residue.nameRules,...manifest.residue.contentRules].filter(x=>x.firstParty).map(x=>x.id)};
  try{assertDistributionConditions(conditions);report.distributionAllowed=true;}catch(e){report.distributionReason=e.message;}
  Object.assign(report,{status:report.checks.every(c=>c.passed)?'technical-verification-passed':'failed',endedAt:new Date().toISOString(),
    archiveBytes:measured.bytes,archiveSha256:measured.sha256,entryCount:measured.entryCount,unpackedBytes:measured.unpackedBytes,contentsDigest:measured.contentsDigest,
    measuredScope:measured.scope,licenseSummary:manifest.licenseSummary,distributionConditions:conditions,
    sourceCount:preflight.sourceCount,inventorySha256:preflight.inventorySha256,
    attachments:preflight.packageDirectory+`/release-${profile}-${built.app.version}`,carried:delivered,
    legacyGeneratorLimitations:{task:'T09.5',shipDate:manifest.shipDate,nameAgreesAtLegacyPathRule:analysis.archive.nameAgrees,canonicalPath:analysis.archive.canonicalPath,
      actualPathVerified:true,requiresWb07OuterReceipt:true},analysisNotes:analysis.notes});
  await writeFile(join(here,`${prefix}analysis-${profile}.json`),JSON.stringify(analysis,null,2)+'\n');
  await writeFile(join(here,`${prefix}payload-${profile}.json`),JSON.stringify(Object.fromEntries(measured.digestByPath),null,2)+'\n');
  assertSourceMap(await captureInventory(repo),preflight.sourceMap);await save();console.log(JSON.stringify({profile,status:report.status,checks:report.checks.length,failed:report.checks.filter(c=>!c.passed),entries:report.entryCount,distributionAllowed:report.distributionAllowed,licenseSummary:report.licenseSummary}));
  if(report.status==='failed')process.exitCode=1;
}catch(e){Object.assign(report,{status:'failed',endedAt:new Date().toISOString(),error:e.stack});await save();throw e;}

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readFile,writeFile,mkdir,readdir} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {composeArchive} from '../../../tools/portable/build-portable.mjs';
import {ARCHIVE_ROOT} from '../../../tools/portable/profile.mjs';
import {analyseArchive,buildLicenseIndex,buildNotice,buildManifest} from '../../../tools/release/build-release-manifest.mjs';
import {TASK_BOOK,taskBookRow} from '../../../tools/release/manifest.mjs';
import {MEMBERSHIP,TEST_ROOTS,CATEGORY_NAMES} from '../../../tools/regression/categories.mjs';
import {captureInventory,sha} from '../../WB-06/prepare-fix-20261009/source-inventory.mjs';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
assert.equal(resolve(process.cwd()),repo);
const prior='artifacts/WB-07/closeout-85314f90-19d4-473c-a70c-a9b5b8e6c0d8';
const load=async p=>JSON.parse(await readFile(join(repo,p),'utf8'));
const preflight=await load('artifacts/WB-07/license-followup-20261010/preflight.json');
const source=await captureInventory(repo);
const expectedChanges=['tools/release/build-release-manifest.mjs','tools/regression/categories.mjs','tests/product/release-supplementary.test.mjs'];
const changed=[...new Set([...Object.keys(source),...Object.keys(preflight.sourceMap)])].filter(p=>source[p]!==preflight.sourceMap[p]).sort();
assert.deepEqual(changed,[...expectedChanges].sort());
for(const row of preflight.preserved){const bytes=await readFile(join(repo,row.path));assert.equal(bytes.length,row.bytes,row.path);assert.equal(sha(bytes),row.sha256,row.path);}
const discovered=[];
async function walk(p){for(const item of await readdir(join(repo,p),{withFileTypes:true})){const next=p+'/'+item.name;if(item.isDirectory())await walk(next);else if(item.isFile()&&(item.name.endsWith('.test.mjs')||/^test_.+\.py$/.test(item.name)))discovered.push(next);}}
for(const p of TEST_ROOTS)await walk(p);
const claimed=new Map();for(const [category,files]of Object.entries(MEMBERSHIP))for(const file of files){assert.ok(CATEGORY_NAMES.includes(category));claimed.set(file,[...(claimed.get(file)??[]),category]);}
assert.deepEqual([...claimed.keys()].sort(),discovered.sort());
assert.deepEqual(claimed.get('tests/product/release-supplementary.test.mjs'),['单元']);
const head=spawnSync('git',['rev-parse','HEAD'],{cwd:repo,encoding:'utf8',windowsHide:true});assert.equal(head.status,0);
const report={task:'WB-07',phase:'supplementary-association',startedAt:new Date().toISOString(),sourceHead:head.stdout.trim(),sourceCount:Object.keys(source).length,inventorySha256:sha(JSON.stringify(source)),changed,categoryFiles:discovered.length,scope:'Reanalyse actual unchanged archives; compare current selected payload SHA/bytes to previously independently CRC-verified payload. No new runtime journey.',profiles:[],closed:false,formalAcceptance:false,distributionAllowed:false,productionReady:false};
for(const profile of ['core','full']){
  const old=await load(prior+'/fix-analysis-'+profile+'.json'),payload=await load(prior+'/fix-payload-'+profile+'.json');
  const current=composeArchive(profile,{compress:false});assert.equal(current.entries.length,Object.keys(payload).length);
  for(const entry of current.entries){const p=entry.name.slice(ARCHIVE_ROOT.length+1);assert.ok(payload[p],p);assert.equal(entry.bytes,payload[p].bytes,p);assert.equal(entry.sha256,payload[p].sha256,p);}
  const analysis=analyseArchive(profile,join(repo,old.archive.path),old.archive.path);
  assert.equal(analysis.archive.bytes,old.archive.bytes);assert.equal(analysis.archive.sha256,old.archive.sha256);assert.equal(analysis.archive.entries,old.archive.entries);
  const {index,carried}=buildLicenseIndex(analysis),indexText=JSON.stringify(index,null,2)+'\n',notice=buildNotice(analysis,carried);
  const indexBytes={bytes:Buffer.byteLength(indexText),sha256:sha(Buffer.from(indexText))},noticeBytes={bytes:Buffer.byteLength(notice),sha256:sha(Buffer.from(notice))};
  const manifest=buildManifest(analysis,{notice,indexBytes,noticeBytes,carried,taskRow:taskBookRow(readFileSync(join(repo,TASK_BOOK),'utf8'))});
  const folder=join(here,'association-release-'+profile);await mkdir(folder,{recursive:true});
  for(const [p,bytes]of [['发布清单.json',JSON.stringify(manifest,null,2)+'\n'],['THIRD_PARTY_NOTICES.md',notice],['licenses/索引.json',indexText]]){await mkdir(dirname(join(folder,p)),{recursive:true});await writeFile(join(folder,p),bytes);}
  for(const row of carried){const bytes=await readFile(join(repo,row.repoPath));assert.equal(bytes.length,row.bytes);assert.equal(sha(bytes),row.sha256);const p=join(folder,'licenses/组件',row.componentId,row.basename);await mkdir(dirname(p),{recursive:true});await writeFile(p,bytes);}
  const resolved=analysis.components.filter(c=>['loguru','tokenizers'].includes(c.name));
  if(profile==='full'){assert.equal(resolved.length,2);for(const c of resolved){assert.equal(c.license,c.name==='loguru'?'MIT':'Apache-2.0');assert.equal(c.supplementary.length,1);assert.equal(c.supplementary[0].agrees,true);assert.equal(c.supplementary[0].usableAsLicenseText,true);assert.equal(c.supplementary[0].version,c.version);}assert.equal(manifest.licenseSummary.withoutSpdxId.length,4);assert.equal(manifest.licenseSummary.withoutAnyLicenseEvidence.length,1);}
  else{assert.deepEqual(manifest.licenseSummary.withoutSpdxId,[]);assert.deepEqual(manifest.licenseSummary.withoutAnyLicenseEvidence,[]);}
  await writeFile(join(here,'association-analysis-'+profile+'.json'),JSON.stringify(analysis,null,2)+'\n');
  report.profiles.push({profile,archive:analysis.archive,selectedPayloadsMatched:current.entries.length,packageBuildSource:'bf3eba37b71fced6e63605201e47f1f4412a8cf2',resolved:resolved.map(c=>({id:c.id,name:c.name,version:c.version,license:c.license,supplementary:c.supplementary})),licenseSummary:manifest.licenseSummary,attachments:'artifacts/WB-07/license-followup-20261010/association-release-'+profile,legacyShipDate:manifest.shipDate});
  console.log(JSON.stringify({profile,selectedPayloadsMatched:current.entries.length,unknown:manifest.licenseSummary.withoutSpdxId,missing:manifest.licenseSummary.withoutAnyLicenseEvidence}));
}
assert.deepEqual(await captureInventory(repo),source);
for(const row of preflight.preserved)assert.equal(sha(await readFile(join(repo,row.path))),row.sha256,row.path);
Object.assign(report,{status:'passed',finishedAt:new Date().toISOString(),exitCode:0,preservedEvidenceMatched:preflight.preserved.length});
await writeFile(join(here,'association-verification.json'),JSON.stringify(report,null,2)+'\n');
await writeFile(join(here,'association-source-map.json'),JSON.stringify(source,null,2)+'\n');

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
const expectedChanges=['tools/release/build-release-manifest.mjs','tools/release/manifest.mjs','tools/regression/categories.mjs','tests/product/release-supplementary.test.mjs',
  'references/release-licenses/sympy/1.14.0/LICENSE','references/release-licenses/sympy/1.14.0/LICENSE-latex.txt','references/release-licenses/sympy/1.14.0/provenance.json'];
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
const report={task:'WB-07',phase:'license-followup',startedAt:new Date().toISOString(),sourceHead:head.stdout.trim(),sourceCount:Object.keys(source).length,inventorySha256:sha(JSON.stringify(source)),changed,categoryFiles:discovered.length,scope:'Reanalyse actual unchanged archives; compare current selected payload SHA/bytes to previously independently CRC-verified payload. No new runtime journey.',profiles:[],closed:false,formalAcceptance:false,distributionAllowed:false,productionReady:false};
const fullNoticeAddition='\n## WB-07 对应构建补充原文与通知\n\n本发布附件在原 ZIP 外补充 pypdfium2 5.10.1 所含 PDFium 7891 的 15 份依赖原文及 builder LICENSE，共 16 份；原字节来自与实际 DLL 一致的官方 Windows 构建，不改写原包中的旧快照。cobble 附带 inflection 的历史 MIT 原文另附，该原文不覆盖 cobble 主包。坐标和原始来源摘要见 licenses/索引.json 的 followupOriginals。\n\nThis software is based in part on the work of the FreeType Team (https://freetype.org/).\n\nThis software is based in part on the work of the Independent JPEG Group.\n\n这两项二进制文档致谢覆盖当前两个 PDFium 构建，完整 FreeType/IJG 原文继续保留。ICU 内部许可范围、LLVM legacy 归属和 cobble 主包版权仍未闭合；完整档不可分发，WB-07 尚未正式收口。\n';
async function followupOriginals(profile){
  if(profile!=='full')return [];
  const builds=await load('artifacts/WB-07/license-followup-20261010/composite-review/build-match-analysis.json');
  const bound=builds.rows.find(row=>row.version==='5.10.1');assert.equal(bound.build,'7891');assert.equal(bound.apiAssetDigest,'sha256:'+bound.sha256);
  const rows=bound.entries.filter(row=>row.name==='LICENSE'||row.name.startsWith('licenses/')).map(row=>({
    componentId:'py-pypdfium2-5.10.1',scope:'PDFium 151.0.7891.0 Windows build originals; aggregate obligations remain unresolved',
    path:'licenses/附加原文/pypdfium2-5.10.1-pdfium-7891/'+row.name,
    sourceFile:'artifacts/WB-07/license-followup-20261010/composite-review/'+row.localFile,
    bytes:row.bytes,sha256:row.sha256,sourceUrl:bound.sourceUrl,sourceArchiveSha256:bound.sha256,
    actualDllSha256:'e66bd5aefc2829f12ef41227f83a6ec6d60673ec77ef64153a05e7ffbae9072e',
    inOriginalArchive:row.agreesWithActual,originalArchiveTextSha256:row.actualSha256??null,
  }));
  assert.equal(rows.length,16);
  rows.push({componentId:'py-cobble-0.1.4',scope:'Only the vendored inflection header/underscore historical copy; cobble main package original/copyright still missing',license:'MIT',
    path:'licenses/附加原文/cobble-0.1.4-inflection/LICENSE',sourceFile:'artifacts/WB-07/license-followup-20261010/cobble-review/frozen-inflection-0.3.1-LICENSE',
    bytes:1062,sha256:'4a3f52ac1012a90db398e4c55f1d1bea501dddafef8a4b3adb7533b1d820e148',sourceUrl:'https://raw.githubusercontent.com/jpvanhal/inflection/663982efaa1a99f677e20c342a7a75dd9c041c8d/LICENSE',inOriginalArchive:false});
  for(const row of rows){const bytes=await readFile(join(repo,row.sourceFile));assert.equal(bytes.length,row.bytes,row.path);assert.equal(sha(bytes),row.sha256,row.path);}
  return rows;
}
for(const profile of ['core','full']){
  const old=await load(prior+'/fix-analysis-'+profile+'.json'),payload=await load(prior+'/fix-payload-'+profile+'.json');
  const current=composeArchive(profile,{compress:false});assert.equal(current.entries.length,Object.keys(payload).length);
  for(const entry of current.entries){const p=entry.name.slice(ARCHIVE_ROOT.length+1);assert.ok(payload[p],p);assert.equal(entry.bytes,payload[p].bytes,p);assert.equal(entry.sha256,payload[p].sha256,p);}
  const analysis=analyseArchive(profile,join(repo,old.archive.path),old.archive.path);
  assert.equal(analysis.archive.bytes,old.archive.bytes);assert.equal(analysis.archive.sha256,old.archive.sha256);assert.equal(analysis.archive.entries,old.archive.entries);
  const {index,carried}=buildLicenseIndex(analysis),extras=await followupOriginals(profile);
  index.followupOriginals=extras;index.followupRule='These originals are additional external release attachments; they do not clear missing main-package evidence or unresolved aggregate conditions.';
  const indexText=JSON.stringify(index,null,2)+'\n',notice=buildNotice(analysis,carried)+(profile==='full'?fullNoticeAddition:'');
  const indexBytes={bytes:Buffer.byteLength(indexText),sha256:sha(Buffer.from(indexText))},noticeBytes={bytes:Buffer.byteLength(notice),sha256:sha(Buffer.from(notice))};
  const manifest=buildManifest(analysis,{notice,indexBytes,noticeBytes,carried,taskRow:taskBookRow(readFileSync(join(repo,TASK_BOOK),'utf8'))});
  manifest.licenseDirectory.followupOriginals=extras;
  manifest.followup={task:'WB-07',at:new Date().toISOString(),sourceInventorySha256:report.inventorySha256,closed:false,distributionAllowed:false,productionReady:false,
    originalPackageBuildSource:'bf3eba37b71fced6e63605201e47f1f4412a8cf2',noticeObligations:profile==='full'?{freeTypeCreditPresent:true,ijgCreditPresent:true}:null};
  const folder=join(here,'release-'+profile);await mkdir(folder,{recursive:true});
  for(const [p,bytes]of [['发布清单.json',JSON.stringify(manifest,null,2)+'\n'],['THIRD_PARTY_NOTICES.md',notice],['licenses/索引.json',indexText]]){await mkdir(dirname(join(folder,p)),{recursive:true});await writeFile(join(folder,p),bytes);}
  for(const row of carried){const bytes=await readFile(join(repo,row.repoPath));assert.equal(bytes.length,row.bytes);assert.equal(sha(bytes),row.sha256);const p=join(folder,'licenses/组件',row.componentId,row.basename);await mkdir(dirname(p),{recursive:true});await writeFile(p,bytes);}
  for(const row of extras){await mkdir(dirname(join(folder,row.path)),{recursive:true});await writeFile(join(folder,row.path),await readFile(join(repo,row.sourceFile)));assert.equal(sha(await readFile(join(folder,row.path))),row.sha256);}
  const resolved=analysis.components.filter(c=>['loguru','tokenizers','sympy'].includes(c.name));
  if(profile==='full'){
    assert.equal(resolved.length,3);for(const c of resolved.filter(row=>row.name!=='sympy')){assert.equal(c.license,c.name==='loguru'?'MIT':'Apache-2.0');assert.equal(c.supplementary.length,1);assert.equal(c.supplementary[0].agrees,true);assert.equal(c.supplementary[0].usableAsLicenseText,true);assert.equal(c.supplementary[0].version,c.version);}
    const sympy=resolved.find(row=>row.name==='sympy');assert.equal(sympy.license,'BSD-3-Clause AND MIT');assert.equal(sympy.reviewedCompositeLicense.originals.length,4);
    assert.deepEqual(manifest.licenseSummary.withoutSpdxId,['py-cobble-0.1.4','py-pypdfium2-5.10.1','py-pypdfium2-5.13.0']);assert.deepEqual(manifest.licenseSummary.withoutAnyLicenseEvidence,['py-cobble-0.1.4']);
    assert.ok(notice.includes('This software is based in part on the work of the FreeType Team (https://freetype.org/).'));
    assert.ok(notice.includes('This software is based in part on the work of the Independent JPEG Group.'));
  }
  else{assert.deepEqual(manifest.licenseSummary.withoutSpdxId,[]);assert.deepEqual(manifest.licenseSummary.withoutAnyLicenseEvidence,[]);}
  for(const component of manifest.components)for(const text of [...component.licenseTexts,...component.supplementaryTexts]){if(component.outsideTheArchive)continue;assert.equal(payload[text.path]?.bytes,text.bytes,text.path);assert.equal(payload[text.path]?.sha256,text.sha256,text.path);}
  await writeFile(join(here,'analysis-'+profile+'.json'),JSON.stringify(analysis,null,2)+'\n');
  report.profiles.push({profile,archive:analysis.archive,selectedPayloadsMatched:current.entries.length,packageBuildSource:'bf3eba37b71fced6e63605201e47f1f4412a8cf2',resolved:resolved.map(c=>({id:c.id,name:c.name,version:c.version,license:c.license,supplementary:c.supplementary,reviewedCompositeLicense:c.reviewedCompositeLicense??null})),licenseSummary:manifest.licenseSummary,attachments:'artifacts/WB-07/license-followup-20261010/release-'+profile,attachmentOriginals:extras.length,legacyShipDate:manifest.shipDate});
  console.log(JSON.stringify({profile,selectedPayloadsMatched:current.entries.length,unknown:manifest.licenseSummary.withoutSpdxId,missing:manifest.licenseSummary.withoutAnyLicenseEvidence}));
}
assert.deepEqual(await captureInventory(repo),source);
for(const row of preflight.preserved)assert.equal(sha(await readFile(join(repo,row.path))),row.sha256,row.path);
Object.assign(report,{status:'passed',finishedAt:new Date().toISOString(),exitCode:0,preservedEvidenceMatched:preflight.preserved.length});
await writeFile(join(here,'verification.json'),JSON.stringify(report,null,2)+'\n');
await writeFile(join(here,'source-map.json'),JSON.stringify(source,null,2)+'\n');

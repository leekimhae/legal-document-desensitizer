import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {sha,blocked,validateOriginals,validateOriginalBytes,assertBlocked} from './attachment-contract.mjs';
import {expandSources} from './prepare-originals.mjs';
import {captureInventory} from '../../WB-06/prepare-fix-20261009/source-inventory.mjs';
import {composeArchive} from '../../../tools/portable/build-portable.mjs';
import {ARCHIVE_ROOT} from '../../../tools/portable/profile.mjs';
import {analyseArchive,buildLicenseIndex,buildNotice,buildManifest} from '../../../tools/release/build-release-manifest.mjs';
import {TASK_BOOK,taskBookRow} from '../../../tools/release/manifest.mjs';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
assert.equal(resolve(process.cwd()),repo);
const rel='artifacts/WB-07/upstream-resolution-20261010',oldRel='artifacts/WB-07/license-followup-20261010';
const load=async path=>JSON.parse(await readFile(join(repo,path),'utf8'));
const preflight=await load(rel+'/preflight.json'),source=await captureInventory(repo);
assert.deepEqual(source,preflight.sourceMap,'source drift');
assert.equal(sha(JSON.stringify(source)),preflight.inventorySha256);
assert.equal(sha(await readFile(join(repo,preflight.priorReceipt.path))),preflight.priorReceipt.sha256);
const prior=await load(preflight.priorReceipt.path),input=await load(rel+'/attachment-originals.json');
assert.equal(input.sourceSupplementData.path,rel+'/pdfium/supplement-originals.json');
const supplementBytes=await readFile(join(repo,input.sourceSupplementData.path));
assert.equal(supplementBytes.length,input.sourceSupplementData.bytes);assert.equal(sha(supplementBytes),input.sourceSupplementData.sha256);
assert.deepEqual(input.originals,expandSources(JSON.parse(supplementBytes),repo),'supplement expansion drift');
const bindings={};
const matches=await load(oldRel+'/composite-review/build-match-analysis.json');
for(const row of matches.rows) {
  const dll=row.entries.find(e=>e.name==='bin/pdfium.dll');
  assert.equal(dll.agreesWithActual,true);assert.equal(dll.sha256,dll.actualSha256);
  assert.equal(row.apiAssetDigest,'sha256:'+row.sha256);
  bindings[row.build]={componentId:'py-pypdfium2-'+row.version,actualDllSha256:dll.actualSha256};
}
validateOriginals(input.originals,bindings);
for(const build of ['7891','7999']) {
  const kinds=input.originals.filter(row=>row.build===build).map(row=>row.kind+'/'+row.basename).sort();
  assert.deepEqual(kinds,['compiler-rt/CREDITS.TXT','compiler-rt/LICENSE.TXT','libcxx/CREDITS.TXT','libcxx/LICENSE.TXT','libcxx/Ryu-notice.txt']);
}
const reportBindings=[];
for(const path of input.scopeReports) {
  assert.ok(path.startsWith(rel+'/') && !path.includes('..'));
  const bytes=await readFile(join(repo,path));reportBindings.push({path,bytes:bytes.length,sha256:sha(bytes)});
}
for(const row of input.originals)validateOriginalBytes(row,await readFile(join(repo,row.sourceFile)));
const head=spawnSync('git',['rev-parse','HEAD'],{cwd:repo,encoding:'utf8',windowsHide:true});assert.equal(head.status,0);
const proof={schemaVersion:1,task:'WB-07',startedAt:new Date().toISOString(),status:'verification-running',sourceHead:head.stdout.trim(),sourceCount:Object.keys(source).length,inventorySha256:preflight.inventorySha256,scopeReports:reportBindings,profiles:[],...blocked};
const addition='\n## WB-07 本轮上游构建范围与 LLVM 原文补充\n\n本轮按官方构建声明、固定源码及 Windows GN 条件核定范围，并在包外保守补充 PDFium 7891/7999 各自 libc++ 与 compiler-rt 的完整 LICENSE.TXT/CREDITS.TXT、libc++ 内 Ryu 源文件完整许可头，共 10 个按构建登记的原文坐标（7 份来源）。Ryu 许可头按原文件 #ifndef 前完整注释块提取，变换方式和源文件坐标明载于索引；逐项版本、revision、来源 URL 和原始摘要见 licenses/索引.json 的 upstreamResolutionOriginals。这些原文没有合并、改写或替换原包中的 llvm-libc.txt。llvm-libc-shared 在所核定 GN 中提供头文件配置；Windows Microsoft ABI 分支不使用 libc++abi。\n\nICU 两个固定 revision 的完整原文与所附 568 行通知仅换行形式不同。继续原样保留全文，包括文件/数据专属章节；所述静态范围不等于取得实际 DLL 的最终链接对象或嵌入数据清单。FreeType/IJG 致谢继续有效。\n\ncobble 的第三方 Conda 0.1.4 包确实包含完整 BSD 候选文本，但具体版权行由第三方配方新增，尚未获维护者确认，不能作为主包上游版权通知登记。完整档尚不可分发；closed=false、formalAcceptance=false、distributionAllowed=false、productionReady=false。\n';
for(const profile of prior.packages) {
  const name=profile.profile,oldManifest=await load(profile.attachments+'/发布清单.json'),index=await load(profile.attachments+'/licenses/索引.json');
  const oldIndexBytes=await readFile(join(repo,profile.attachments,'licenses/索引.json'));
  assert.equal(oldIndexBytes.length,oldManifest.licenseDirectory.indexBytes);assert.equal(sha(oldIndexBytes),oldManifest.licenseDirectory.indexSha256);
  const oldNotice=await readFile(join(repo,profile.attachments,'THIRD_PARTY_NOTICES.md'));
  assert.equal(oldNotice.length,oldManifest.notice.bytes);assert.equal(sha(oldNotice),oldManifest.notice.sha256);
  const payload=await load('artifacts/WB-07/closeout-85314f90-19d4-473c-a70c-a9b5b8e6c0d8/fix-payload-'+name+'.json');
  const selected=composeArchive(name,{compress:false});assert.equal(selected.entries.length,Object.keys(payload).length);
  for(const entry of selected.entries) {
    const path=entry.name.slice(ARCHIVE_ROOT.length+1);
    assert.equal(entry.bytes,payload[path]?.bytes,path);assert.equal(entry.sha256,payload[path]?.sha256,path);
  }
  const analysis=analyseArchive(name,join(repo,profile.archive.path),profile.archive.path);
  for(const key of ['sha256','bytes','entries'])assert.equal(analysis.archive[key],profile.archive[key]);
  const currentIndex=buildLicenseIndex(analysis),rawNotice=buildNotice(analysis,currentIndex.carried);
  const currentManifest=buildManifest(analysis,{notice:rawNotice,indexBytes:{bytes:0,sha256:sha(Buffer.alloc(0))},noticeBytes:{bytes:Buffer.byteLength(rawNotice),sha256:sha(Buffer.from(rawNotice))},carried:currentIndex.carried,taskRow:taskBookRow(await readFile(join(repo,TASK_BOOK),'utf8'))});
  assert.deepEqual(currentManifest.licenseSummary,oldManifest.licenseSummary,'distribution classification changed');
  const rows=name==='full'?input.originals:[];
  index.upstreamResolutionOriginals=rows;
  index.upstreamResolution={at:new Date().toISOString(),scopeReports:reportBindings,rule:'Conservative complete original retention; no blanket LicenseRef classification and no inferred actual final object/data inventory',...blocked};
  const indexBytes=Buffer.from(JSON.stringify(index,null,2)+'\n');
  const notice=Buffer.concat([oldNotice,Buffer.from(name==='full'?addition:'')]);
  const manifest=structuredClone(oldManifest);
  Object.assign(manifest.notice,{bytes:notice.length,sha256:sha(notice)});
  Object.assign(manifest.licenseDirectory,{indexBytes:indexBytes.length,indexSha256:sha(indexBytes),upstreamResolutionOriginals:rows});
  manifest.upstreamResolution={at:new Date().toISOString(),sourceHead:proof.sourceHead,sourceInventorySha256:proof.inventorySha256,sourceCount:proof.sourceCount,originalPackageBuildSource:prior.packageBuildSource,scopeReports:reportBindings,actualBuildMaterialsComplete:false,packagePayloadChanged:false,packageRebuilt:false,...blocked};
  assertBlocked(manifest.upstreamResolution);
  if(name==='full') {
    assert.deepEqual(manifest.licenseSummary.withoutSpdxId,['py-cobble-0.1.4','py-pypdfium2-5.10.1','py-pypdfium2-5.13.0']);
    assert.deepEqual(manifest.licenseSummary.withoutAnyLicenseEvidence,['py-cobble-0.1.4']);
  }
  const folder=join(here,'release-'+name);
  async function save(path,bytes) {const target=join(folder,path);await mkdir(dirname(target),{recursive:true});await writeFile(target,bytes,{flag:'wx'});}
  await save('THIRD_PARTY_NOTICES.md',notice);await save('licenses/索引.json',indexBytes);await save('发布清单.json',JSON.stringify(manifest,null,2)+'\n');
  const oldOriginals=[...manifest.licenseDirectory.carried,...index.followupOriginals];
  for(const row of oldOriginals) {const bytes=await readFile(join(repo,profile.attachments,row.path));validateOriginalBytes(row,bytes);await save(row.path,bytes);}
  for(const row of rows) {const bytes=await readFile(join(repo,row.sourceFile));validateOriginalBytes(row,bytes);await save(row.path,bytes);}
  proof.profiles.push({profile:name,archive:analysis.archive,selectedPayloadsMatched:selected.entries.length,attachments:rel+'/release-'+name,priorExtraOriginals:index.followupOriginals.length,newExtraOriginals:rows.length,licenseSummary:manifest.licenseSummary});
  console.log(JSON.stringify({profile:name,selectedPayloadsMatched:selected.entries.length,extraOriginals:index.followupOriginals.length+rows.length,unknown:manifest.licenseSummary.withoutSpdxId,distributionAllowed:false}));
}
assert.deepEqual(await captureInventory(repo),source);
assert.equal(sha(await readFile(join(repo,preflight.priorReceipt.path))),preflight.priorReceipt.sha256);
Object.assign(proof,{status:'attachments-verified-distribution-blocked',finishedAt:new Date().toISOString(),exitCode:0});
await writeFile(join(here,'attachment-verification.json'),JSON.stringify(proof,null,2)+'\n',{flag:'wx'});

import assert from 'node:assert/strict';
import {createReadStream} from 'node:fs';
import {readFile,writeFile,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {captureInventory,sha} from '../../WB-06/prepare-fix-20261009/source-inventory.mjs';
import {assertSourceMap,assertProcessStep} from './checks.mjs';
import {readEntry} from '../../../tools/portable/zip-read.mjs';
import {ARCHIVE_ROOT,README_NAME} from '../../../tools/portable/profile.mjs';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
const json=async name=>JSON.parse((await readFile(join(here,name),'utf8')).replace(/^\uFEFF/,''));
const old=await json('preflight.json'),candidate=await json('fix-candidate.json');
assertSourceMap(await captureInventory(repo),candidate.sourceMap);
assert.deepEqual(Object.keys(candidate.sourceMap).sort(),Object.keys(old.sourceMap).sort());
const sourceDelta=Object.keys(old.sourceMap).filter(p=>old.sourceMap[p]!==candidate.sourceMap[p]).sort();
assert.deepEqual(sourceDelta,['tests/product/portable-environment.test.mjs','tools/portable/portable-start.mjs']);
const digestFile=async path=>{const hash=createHash('sha256');for await(const chunk of createReadStream(join(repo,path)))hash.update(chunk);return {path,bytes:(await stat(join(repo,path))).size,sha256:hash.digest('hex')};};
const preserved=[];
for(const expected of [...old.preserved,...old.previousArchives]){const actual=await digestFile(expected.path);assert.deepEqual(actual,expected);preserved.push({...actual,agrees:true});}
const packages=[];
for(const profile of ['core','full']){
  const built=await json(`fix-build-${profile}.json`),verified=await json(`fix-verify-${profile}.json`),started=await json(`start-${profile}-fix.json`);
  assert.equal(built.status,'built');assert.equal(built.exitCode,0);assert.equal(built.candidateHead,candidate.candidateHead);assert.equal(built.inventorySha256,candidate.inventorySha256);
  assert.equal(verified.status,'technical-verification-passed');assert.equal(verified.checks.length,8);assert.ok(verified.checks.every(c=>c.passed));
  assert.equal(started.status,'passed');assert.equal(started.cleanup.removed,true);
  assert.equal(started.phases.length,profile==='core'?4:3);
  for(const phase of started.phases){assertProcessStep(phase);assert.equal(phase.abandoned,false);}
  assert.equal(started.selfCheck.conclusion,'PORTABLE-SELF-CHECK-OK');assert.deepEqual(started.selfCheck.problems,[]);
  for(const row of [verified,started]){assert.equal(row.archive,built.archive);assert.equal(row.archiveSha256,built.archiveSha256);}
  const archive=await digestFile(built.archive);assert.equal(archive.bytes,built.archiveBytes);assert.equal(archive.sha256,built.archiveSha256);
  const before=await json(`payload-${profile}.json`),after=await json(`fix-payload-${profile}.json`);
  assert.deepEqual(Object.keys(before).sort(),Object.keys(after).sort());
  const payloadDelta=Object.keys(before).filter(p=>before[p].sha256!==after[p].sha256).sort();
  assert.deepEqual(payloadDelta,['tools/portable-start.mjs','使用说明.txt','便携清单.json']);
  const oldBuild=await json(`build-${profile}.json`);
  const beforeReadme=readEntry(join(repo,oldBuild.archive),ARCHIVE_ROOT+'/'+README_NAME).data.toString('utf8');
  const afterReadme=readEntry(join(repo,built.archive),ARCHIVE_ROOT+'/'+README_NAME).data.toString('utf8');
  assert.equal(afterReadme,beforeReadme.replaceAll(String(oldBuild.totals.unpackedBytes),String(built.totals.unpackedBytes)), 'usage text may only update measured unpacked byte totals');
  assert.equal(after['tools/portable-start.mjs'].sha256,candidate.sourceMap['tools/portable/portable-start.mjs']);
  packages.push({profile,...archive,entryCount:verified.entryCount,unpackedBytes:verified.unpackedBytes,payloadDelta,
    candidateHead:built.candidateHead,inventorySha256:built.inventorySha256,usageTextChange:'only three occurrences of measured unpacked byte total',
    independentTechnicalChecks:{passed:8,total:8},runtimePhases:{passed:started.phases.length,total:started.phases.length},
    selfCheck:started.selfCheck.conclusion,cleanup:started.cleanup,distributionAllowed:verified.distributionAllowed,
    distributionConditions:verified.distributionConditions,attachments:verified.attachments,
    receipts:[`fix-build-${profile}.json`,`fix-verify-${profile}.json`,`start-${profile}-fix.json`]});
}
const staticSteps=await json('fix-static.json');assert.equal(staticSteps.length,4);for(const step of staticSteps)assertProcessStep(step);
const license=await json('fix-license-reconciliation.json');assert.equal(license.distributionAllowed,false);
const upstream=await json('upstream-cobble/provenance.json');
const cleanup=await json('final-cleanup.json');assert.equal(cleanup.processCount,0);assert.equal(cleanup.tempRootCount,0);assert.equal(cleanup.checkedNative,true);
const evidenceTests=await readFile(join(here,'root-pure-checks-final.log'),'utf8');assert.match(evidenceTests,/tests 171\s/);assert.match(evidenceTests,/pass 171\s/);for(const key of ['fail','cancelled','skipped','todo'])assert.match(evidenceTests,new RegExp(key+' 0(?:\\s|$)'));
const productTests=await readFile(join(here,'product-launcher-native-green.log'),'utf8');assert.match(productTests,/tests 4/);assert.match(productTests,/pass 4/);for(const key of ['fail','cancelled','skipped','todo'])assert.match(productTests,new RegExp(key+' 0(?:\\s|$)'));
const previousFailures=[];
for(const name of ['start-core.json','start-full.json']){const record=await json(name);assert.equal(record.status,'failed');const bytes=await readFile(join(here,name));previousFailures.push({path:name,sha256:sha(bytes),status:record.status,error:record.error});}
const report={schemaVersion:1,task:'WB-07',runId:candidate.runId,at:new Date().toISOString(),status:'technical-passed-distribution-blocked',
  technicalPassed:true,currentSourceMatchesCandidate:true,formalAcceptance:false,closed:false,distributionAllowed:false,productionReady:false,powerLossTested:false,
  candidateHead:candidate.candidateHead,acceptedHistoricalSourceHead:old.acceptedSourceHead,sourceCount:candidate.sourceCount,inventorySha256:candidate.inventorySha256,
  sourceDelta,unchangedHistoricalSourceCount:candidate.sourceCount-sourceDelta.length,packages,staticSteps,
  tests:{affectedProduct:{passed:4,total:4,log:'product-launcher-native-green.log'},evidenceChecks:{passed:171,total:171,log:'root-pure-checks-final.log'}},
  preserved,previousFailures,cleanup,
  remainingGates:{upstreamOriginalAndCopyright:license.sourceCopyrightGap,compositeTerms:license.compositeTermsPending,
    generatorSupplementaryAssociation:license.verifiedOriginalsPreviouslyUnassociated},
  upstreamCobbleEvidence:{path:'upstream-cobble/provenance.json',sha256:sha(Buffer.from(await readFile(join(here,'upstream-cobble/provenance.json'),'utf8'))),available:true},
  scope:'本机 Windows 分档重建、完整 ZIP 独立读包、仓库外中文目录包内自检，以及包内 Electron + T011_SMOKE 生产页面 did-finish-load 后退出；完整包分发许可未通过',
  limitations:['WB-06 回执为历史已验收来源；本轮新来源仅运行受影响回归、静态构建及分档包验证，未宣称完整 fresh 回归通过',
    '生产启动直调包内 Electron；未调用 .cmd 或无参数 launcher 用户入口，不包含 WB-08 干净机器、普通用户断网完整律师旅程与 GUI 全流程验收',
    '精简档 OCR 拒绝探针只调用包内适配器，不宣称 Renderer/IPC 缺失通道已验收',
    '旧发布生成器日期及默认路径规则保留，实际日期/候选来源/包路径由本回执绑定',
    '组合许可及 cobble 上游缺文未解决，两个补充原文已核实在包内但旧生成器未正确关联']};
assertSourceMap(await captureInventory(repo),candidate.sourceMap);
await writeFile(join(here,'final-acceptance.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({status:report.status,sourceCount:report.sourceCount,unchanged:report.unchangedHistoricalSourceCount,packages:packages.map(p=>({profile:p.profile,bytes:p.bytes,sha256:p.sha256,entries:p.entryCount,runtimePhases:p.runtimePhases,distributionAllowed:p.distributionAllowed})),preserved:preserved.length,cleanup}));

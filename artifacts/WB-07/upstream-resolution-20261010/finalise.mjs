import assert from 'node:assert/strict';
import {readFile,writeFile,stat} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {captureInventory} from '../../WB-06/prepare-fix-20261009/source-inventory.mjs';
import {digestFile} from '../../../tools/portable/zip-write.mjs';
import {sha,blocked,assertBlocked,validateOriginals,validateOriginalBytes} from './attachment-contract.mjs';
import {expandSources} from './prepare-originals.mjs';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..'),rel='artifacts/WB-07/upstream-resolution-20261010';
assert.equal(resolve(process.cwd()),repo);
const load=async path=>JSON.parse(await readFile(join(repo,path),'utf8'));
const preflight=await load(rel+'/preflight.json'),proof=await load(rel+'/attachment-verification.json');
assert.equal(proof.status,'attachments-verified-distribution-blocked');assert.equal(proof.exitCode,0);assertBlocked(proof);
const checks=[],check=(id,fn)=>{fn();checks.push({id,passed:true});};
check('source-candidate-byte-identity',()=>{assert.equal(proof.sourceCount,1323);assert.equal(proof.inventorySha256,preflight.inventorySha256);});
assert.deepEqual(await captureInventory(repo),preflight.sourceMap);
const prior=await load(preflight.priorReceipt.path),preserved=[];
for(const row of [...prior.preserved,{...preflight.priorReceipt,bytes:(await stat(join(repo,preflight.priorReceipt.path))).size}]) {
  const file=join(repo,row.path);assert.equal((await stat(file)).size,row.bytes,row.path);assert.equal(digestFile(file),row.sha256,row.path);
  preserved.push({...row,agrees:true});
}
check('protected-historical-evidence-and-three-old-archives',()=>assert.equal(preserved.length,13));
for(const row of proof.scopeReports)validateOriginalBytes({...row,path:row.path},await readFile(join(repo,row.path)));
check('scope-report-raw-byte-bindings',()=>assert.equal(proof.scopeReports.length,5));
const supplement=await readFile(join(here,'pdfium/supplement-originals.json')),input=await load(rel+'/attachment-originals.json');
check('seven-source-to-ten-build-coordinate-binding',()=>{assert.equal(supplement.length,input.sourceSupplementData.bytes);assert.equal(sha(supplement),input.sourceSupplementData.sha256);assert.deepEqual(input.originals,expandSources(JSON.parse(supplement),repo));});
const bindings={'7891':{componentId:'py-pypdfium2-5.10.1',actualDllSha256:'e66bd5aefc2829f12ef41227f83a6ec6d60673ec77ef64153a05e7ffbae9072e'},'7999':{componentId:'py-pypdfium2-5.13.0',actualDllSha256:'fb898a1f5ace57805834f390407500bdb6ef93eff326a252ad334a8aae809d8e'}};
validateOriginals(input.originals,bindings);
for(const row of input.originals)validateOriginalBytes(row,await readFile(join(repo,row.sourceFile)));
check('frozen-url-version-dll-and-original-integrity',()=>assert.equal(input.originals.length,10));
for(const row of proof.profiles) {
  const manifest=await load(row.attachments+'/发布清单.json'),index=await load(row.attachments+'/licenses/索引.json');
  const notice=await readFile(join(repo,row.attachments,manifest.notice.path)),indexBytes=await readFile(join(repo,row.attachments,manifest.licenseDirectory.index));
  check(row.profile+'-notice-index-digests',()=>{validateOriginalBytes({...manifest.notice,path:manifest.notice.path},notice);assert.equal(indexBytes.length,manifest.licenseDirectory.indexBytes);assert.equal(sha(indexBytes),manifest.licenseDirectory.indexSha256);});
  check(row.profile+'-candidate-source-archive-and-gates',()=>{assert.deepEqual(manifest.archive,row.archive);assert.equal(index.archiveSha256,row.archive.sha256);assert.equal(manifest.upstreamResolution.sourceInventorySha256,proof.inventorySha256);assertBlocked(manifest.upstreamResolution);assertBlocked(index.upstreamResolution);assert.equal(manifest.upstreamResolution.packagePayloadChanged,false);assert.equal(manifest.upstreamResolution.packageRebuilt,false);});
  assert.deepEqual(index.upstreamResolutionOriginals,manifest.licenseDirectory.upstreamResolutionOriginals);
  assert.deepEqual(index.followupOriginals,manifest.licenseDirectory.followupOriginals);
  const originals=[...manifest.licenseDirectory.carried,...index.followupOriginals,...index.upstreamResolutionOriginals];
  for(const original of originals)validateOriginalBytes(original,await readFile(join(repo,row.attachments,original.path)));
  check(row.profile+'-all-external-originals-read-back',()=>{assert.equal(index.followupOriginals.length,row.profile==='full'?17:0);assert.equal(index.upstreamResolutionOriginals.length,row.profile==='full'?10:0);assert.equal(manifest.licenseDirectory.carried.length,row.profile==='full'?4:3);});
  if(row.profile==='full')check('full-unresolved-components-stay-blocked',()=>{assert.deepEqual(manifest.licenseSummary.withoutSpdxId,['py-cobble-0.1.4','py-pypdfium2-5.10.1','py-pypdfium2-5.13.0']);assert.deepEqual(manifest.licenseSummary.withoutAnyLicenseEvidence,['py-cobble-0.1.4']);assert.ok(notice.toString().includes('Ryu'));assert.ok(!notice.toString().includes('Copyright 2024 [mwilliamson]'));});
}
const cobble=await load(rel+'/cobble/verification.json'),cobbleProv=await load(rel+'/cobble/provenance.json');
check('cobble-evidence-tests-and-unresolved-rightsholder-notice',()=>{assert.ok(cobble.runs.every(row=>row.exitCode===0));assert.equal(cobble.runs.find(row=>row.script==='test-evidence.py').passed,13);assert.equal(cobble.documentHashBindings.checkExitCode,0);assert.equal(cobbleProv.findings.condaCandidate.actualPackageTextLocated,true);assert.equal(cobbleProv.findings.condaCandidate.authorConfirmedCopyrightAndVersionBinding,false);assert.equal(cobble.externalMessagesSent,false);});
for(const [path,countKey,total]of [['pdfium/offline-assertions.json','assertions',97],['pdfium/icu-scope/offline-assertions.json','count',66]]) {
  const assertions=await load(rel+'/'+path);check(path,()=>{assert.equal(assertions[countKey],total);assert.equal(assertions.passed,total);assert.equal(assertions.failed,0);});
}
const testLog=await readFile(join(here,'attachment-contract-final-test.log'),'utf8');
check('attachment-contract-seven-positive-negative-tests',()=>{for(const [field,value]of [['tests',7],['pass',7],['fail',0],['cancelled',0],['skipped',0],['todo',0]])assert.match(testLog,new RegExp(field+' '+value+'\\r?\\n'));});
const review=await load(rel+'/independent-review.json');
check('independent-upstream-and-attachment-review',()=>{assert.equal(review.status,'reviewed-no-unresolved-implementation-findings');assert.equal(review.distributionAllowed,false);assert.equal(review.plannedPublicRoutesInvestigated,true);});
const receipt={schemaVersion:1,task:'WB-07',at:new Date().toISOString(),status:'public-upstream-evidence-and-attachments-verified-distribution-blocked',sourceCommit:proof.sourceHead,packageBuildSource:prior.packageBuildSource,sourceCount:proof.sourceCount,inventorySha256:proof.inventorySha256,checks,exitCode:0,packages:proof.profiles,preserved,
  tests:{cobble:13,attachmentContract:7,pdfiumOfflineAssertions:97,icuOfflineAssertions:66,navigation:{status:'pending'}},independentReview:rel+'/independent-review.json',
  completed:['Public upstream history/issues/third-party package investigation with immutable original captures','ICU complete source/license correspondence and conservative full-notice retention','Windows declared GN/LLVM component distinctions and source-license mapping','10 LLVM build-specific notice/credits coordinates added outside unchanged archives','Updated NOTICE, license indexes, release manifests; actual ZIP/selected payload source binding checked'],
  remainingGates:[{id:'cobble-rightsholder-original-notice',requires:'Rightsholder original or explicit confirmation of full BSD notice, actual copyright and applicability to 0.1.4 / a4f92a3462303c1402c8c55e3b5a45fa3bc2fa37',evidence:rel+'/cobble/report.md'},
    {id:'pdfium-complete-build-license-attestation',requires:'Official complete component/license/notice attestation bound to actual 7891/7999 DLL hashes, or actual build inputs/library/header/data map sufficient to establish full conservative notice coverage; per-optimized-object disclosure is not mandatory',evidence:rel+'/pdfium/report.md'}],
  unsentRequests:[rel+'/cobble/maintainer-request-draft.md',rel+'/pdfium/upstream-materials-request-draft.md'],externalMessagesSent:false,githubPushPerformed:false,productCodeChanged:false,packagePayloadChanged:false,packageRebuilt:false,newRuntimeJourneyStarted:false,
  scope:'Evidence/attachment integrity and expected distribution blockade verified. Actual unchanged ZIP identities and current selected payload compared with prior independent CRC payload; no new per-member CRC, product whole regression, native runtime journey or production acceptance.',...blocked};
assertBlocked(receipt);
const text=()=>JSON.stringify(receipt,null,2)+'\n';
await writeFile(join(here,'receipt-before-navigation.json'),text(),{flag:'wx'});
await writeFile(join(here,'final-receipt.json'),text(),{flag:'wx'});
const nav=spawnSync(process.execPath,['--test','tests/product/project-navigation.test.mjs'],{cwd:repo,encoding:'utf8',windowsHide:true});
await writeFile(join(here,'final-navigation.log'),(nav.stdout??'')+(nav.stderr??''),{flag:'wx'});
assert.equal(nav.error,undefined);assert.equal(nav.status,0,nav.stdout+nav.stderr);
check('navigation-three-checks',()=>{for(const [field,value]of [['tests',3],['pass',3],['fail',0],['cancelled',0],['skipped',0],['todo',0]])assert.match(nav.stdout,new RegExp(field+' '+value+'\\r?\\n'));});
receipt.tests.navigation={status:'passed',passed:3,exitCode:0};
assert.deepEqual(await captureInventory(repo),preflight.sourceMap);
await writeFile(join(here,'final-receipt.json'),text());
console.log(JSON.stringify({status:receipt.status,checks:checks.length,protected:preserved.length,sourceCount:proof.sourceCount,extraOriginals:27,navigation:3,closed:false,distributionAllowed:false}));

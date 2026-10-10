import assert from 'node:assert/strict';
import {readFile,writeFile,readdir,stat} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {digestFile} from '../../../tools/portable/zip-write.mjs';
import {captureInventory,sha} from '../../WB-06/prepare-fix-20261009/source-inventory.mjs';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
const load=async p=>JSON.parse(await readFile(join(repo,p),'utf8'));
const rel='artifacts/WB-07/license-followup-20261010';
const proof=await load(rel+'/verification.json'),source=await load(rel+'/source-map.json');
assert.equal(proof.status,'passed');assert.equal(proof.exitCode,0);assert.deepEqual(await captureInventory(repo),source);
assert.equal(sha(JSON.stringify(source)),proof.inventorySha256);assert.equal(Object.keys(source).length,1323);
const head=spawnSync('git',['rev-parse','HEAD'],{cwd:repo,encoding:'utf8',windowsHide:true});assert.equal(head.status,0);
const checks=[],check=(id,fn)=>{fn();checks.push({id,passed:true});};
const baseline=await load('artifacts/WB-07/closeout-85314f90-19d4-473c-a70c-a9b5b8e6c0d8/final-acceptance.json');
const before=await load(rel+'/preflight.json'),preserved=[];
for(const row of [...before.preserved,...baseline.preserved]){
  if(preserved.some(item=>item.path===row.path))continue;
  const path=join(repo,row.path);assert.equal((await stat(path)).size,row.bytes,row.path);
  assert.equal(digestFile(path),row.sha256,row.path);preserved.push({...row,agrees:true});
}
check('protected-historical-receipts-contract-and-three-old-archives',()=>assert.equal(preserved.length,12));
for(const profile of proof.profiles){
  const manifest=await load(profile.attachments+'/发布清单.json'),index=await load(profile.attachments+'/licenses/索引.json');
  const notice=await readFile(join(repo,profile.attachments,'THIRD_PARTY_NOTICES.md'));
  check(profile.profile+'-notice-index-and-package-identities',()=>{
    assert.equal(sha(notice),manifest.notice.sha256);assert.equal(notice.length,manifest.notice.bytes);
    assert.equal(sha(JSON.stringify(source)),manifest.followup.sourceInventorySha256);
    assert.equal(manifest.archive.sha256,profile.archive.sha256);assert.equal(manifest.archive.bytes,profile.archive.bytes);
    assert.equal(index.archiveSha256,profile.archive.sha256);assert.equal(digestFile(join(repo,profile.archive.path)),profile.archive.sha256);
    assert.equal(manifest.followup.closed,false);assert.equal(manifest.followup.distributionAllowed,false);
  });
  const indexBytes=await readFile(join(repo,profile.attachments,'licenses/索引.json'));
  check(profile.profile+'-index-byte-binding',()=>{assert.equal(indexBytes.length,manifest.licenseDirectory.indexBytes);assert.equal(sha(indexBytes),manifest.licenseDirectory.indexSha256);});
  assert.deepEqual(index.followupOriginals,manifest.licenseDirectory.followupOriginals);
  for(const row of [...manifest.licenseDirectory.carried,...index.followupOriginals]){
    const bytes=await readFile(join(repo,profile.attachments,row.path));assert.equal(bytes.length,row.bytes,row.path);assert.equal(sha(bytes),row.sha256,row.path);
  }
  check(profile.profile+'-raw-external-originals',()=>assert.equal(index.followupOriginals.length,profile.profile==='full'?17:0));
  if(profile.profile==='full')check('full-remains-blocked-and-sympy-is-exact',()=>{
    assert.deepEqual(manifest.licenseSummary.withoutSpdxId,['py-cobble-0.1.4','py-pypdfium2-5.10.1','py-pypdfium2-5.13.0']);
    assert.deepEqual(manifest.licenseSummary.withoutAnyLicenseEvidence,['py-cobble-0.1.4']);
    const sympy=manifest.components.find(row=>row.id==='py-sympy-1.14.0');assert.equal(sympy.license,'BSD-3-Clause AND MIT');assert.equal(sympy.reviewedCompositeLicense.originals.length,4);
  });
}
const statics=await load(rel+'/composite-static-gates.json');check('four-native-static-gates',()=>{assert.deepEqual(statics.map(row=>row.gate),['lint','typecheck','schema:check','build']);assert.ok(statics.every(row=>row.exitCode===0));});
for(const [file,total]of [['composite-green.log',19],['final-navigation.log',3]]){
  const log=await readFile(join(here,file),'utf8');check(file,()=>{for(const [field,value]of [['tests',total],['pass',total],['fail',0],['cancelled',0],['skipped',0]])assert.match(log,new RegExp(field+' '+value+'\\r?\\n'));});
}
const leftoverFixtures=(await readdir(tmpdir())).filter(name=>name.startsWith('wb07-release-supplementary-'));
check('focused-test-temp-cleanup',()=>assert.deepEqual(leftoverFixtures,[]));
assert.deepEqual(await captureInventory(repo),source);
const receipt={schemaVersion:1,task:'WB-07',at:new Date().toISOString(),status:'license-followup-verified-distribution-blocked',sourceCommit:head.stdout.trim(),associationCommit:'373f5f027fe2f0cc0c13dc86bff4e416d20f5971',packageBuildSource:'bf3eba37b71fced6e63605201e47f1f4412a8cf2',sourceCount:Object.keys(source).length,inventorySha256:proof.inventorySha256,changedFromPreviousWb07:proof.changed,
  checks,exitCode:0,packages:proof.profiles.map(row=>({profile:row.profile,archive:row.archive,selectedPayloadsMatched:row.selectedPayloadsMatched,attachments:row.attachments,extraOriginals:row.attachmentOriginals,licenseSummary:row.licenseSummary})),
  preserved,tests:{focused:19,independentFocused:19,navigation:3},staticGates:statics,
  resolved:['loguru-0.7.3 MIT verified supplementary association','tokenizers-0.22.2 Apache-2.0 verified supplementary association','sympy-1.14.0 BSD-3-Clause AND MIT exact originals in both runtimes','PDFium 7891/7999 DLL/build binding','7891 complete originals delivered outside unchanged ZIP','FreeType/IJG binary documentation credits','vendored inflection historical MIT original'],
  remainingGates:[{id:'cobble-main-original-copyright',versions:['0.1.4'],requires:'Upstream full BSD-2-Clause original and actual copyright for commit a4f92a3462303c1402c8c55e3b5a45fa3bc2fa37; author/template or vendored MIT does not suffice',evidence:rel+'/cobble-review/review.md'},
    {id:'pdfium-internal-license-scope',versions:['pypdfium2 5.10.1 / PDFium 7891','pypdfium2 5.13.0 / PDFium 7999'],requires:'Official build-provider license manifest bound to both actual DLL SHA values: precise PDFium/ICU/LLVM/toolchain revisions, Windows GN source/dependency and embedded ICU data listing, linked runtime objects or response-file-to-license mapping. LicenseRef only indexes evidence.',evidence:rel+'/attachment-independent-review.json'}],
  cleanup:{focusedTestTempDirectories:0,newRuntimeJourneyProcessesStarted:false},priorTechnicalPayloadStillMatches:true,
  closed:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,powerLossTested:false,advanceToWb08:false,
  scope:'Release-generator focused regression, exact upstream/static evidence, current payload consistency and external attachment verification. Prior runtime checks retain their original source/scope; no new whole-regression/native product journey or production acceptance.',
  previousFailures:['association-category-assumption-failure.log','followup-original-count-failure.log','static-lint-sandbox-failure.log','association-red.log','association-red-confirmed.log','association-green.log','composite-red.log'].map(file=>rel+'/'+file)};
await writeFile(join(here,'final-receipt.json'),JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify({status:receipt.status,checks:checks.length,preserved:preserved.length,sourceCommit:receipt.sourceCommit,sourceCount:receipt.sourceCount,closed:false,distributionAllowed:false}));

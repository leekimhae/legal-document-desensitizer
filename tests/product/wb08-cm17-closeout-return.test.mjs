import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
const root=fileURLToPath(new URL('../..',import.meta.url));
const A=resolve(root,'artifacts/WB-08/target-continue-20261112/raw-return-01');
const bytes=p=>readFileSync(resolve(A,p));
const json=p=>JSON.parse(bytes(p).toString('utf8').replace(/^\uFEFF/,''));
const sha=b=>createHash('sha256').update(b).digest('hex');
const r=json('returned-records-receipt.json');
const signature=json('controls/signature-audit-result.json');
const mapping=json('controls/mapping-audit-final.json');
const ws='36f12f6c-caab-43a4-afe8-70a4ab965483';
const release='e4464c6c-8601-4a68-a554-bbda9b676e8c';
const fingerprint=(x,field)=>sha(Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(x).filter(([key])=>key!==field).sort(([a],[b])=>a<b?-1:a>b?1:0))))).slice(0,32);

test('returned ZIP is retained with the exact uploaded bytes',()=>{
 const raw=bytes('original-return.zip');assert.equal(raw.length,89469);
 assert.equal(sha(raw),'21992ce83d3010652cf33fb136c8554dbc6cf3ef56bb06200572fea39dc10a6a');
 assert.equal(r.archive.rawSha256,sha(raw));assert.equal(json('intake.json').source.rawSha256,sha(raw));
});

test('legacy name decoding is scoped to the one current workspace without rewriting the ZIP',()=>{
 const inv=json('zip-inventory-gbk.json');assert.equal(inv.entries,165);assert.equal(inv.files,63);assert.equal(inv.directories,102);assert.equal(inv.uncompressedBytes,116137);assert.equal(inv.allMemberCrcsValid,true);
 assert.match(inv.workspacePrefix,new RegExp(ws+'/$'));
 assert.equal(new Set(inv.members.map(x=>x.name.toLowerCase())).size,165);
 for(const row of inv.members.filter(x=>!x.directory)){assert.ok(row.name.startsWith(inv.workspacePrefix));assert.ok(row.filenameRawHex.length>0);assert.match(row.rawSha256,/^[a-f0-9]{64}$/);}
 assert.equal(json('zip-inventory.json').status,'ZIP_CRC_AND_SCOPED_PATHS_VERIFIED_NOT_CONTENT_ACCEPTANCE');
});

test('previous case continuity preserves originals and all older journal bytes',()=>{
 const c=json('snapshot-comparison.json');assert.equal(c.workspaceId,ws);assert.equal(c.previous.caseFiles,47);assert.equal(c.previous.outsideCaseFiles,3);assert.equal(c.current.caseFiles,63);assert.equal(c.current.outsideCaseFiles,0);
 assert.equal(c.unchangedFiles,45);assert.equal(c.changedFiles.length,2);assert.equal(c.newFiles.length,16);assert.deepEqual(c.removedFiles,[]);assert.equal(c.coreImmutableFilesUnchanged,10);assert.equal(c.singleTxtOriginalUnchanged,true);
 const j=json('journal-continuity.json').journalContinuity;assert.deepEqual(j.map(x=>x.appendedRows),[4,2]);for(const row of j){assert.equal(row.oldBytesPreservedAsExactPrefix,true);assert.equal(row.allLinesClosedJsonObjects,true);}
});

test('the returned signature fingerprint independently recomputes and matches the exact UI record',()=>{
 const s=signature.signatureLedger;assert.equal(s.records,1);assert.equal(s.fieldCount,18);assert.equal(s.bytes,954);assert.equal(s.rawSha256,'5e765385a7977d2c9d210720058f879d47c09cb420b631e6ac9126c11ec7a763');
 assert.equal(s.record.workspaceId,ws);assert.equal(s.record.releaseId,release);assert.equal(s.record.reviewer,'WB08-test-001');assert.equal(s.record.signedAt,'2026-11-12T01:27:33.200Z');
 assert.equal(fingerprint(s.record,'recordDigest'),'23204378f74b7e482611ee87ccb8da6f');assert.equal(s.record.recordDigest,fingerprint(s.record,'recordDigest'));assert.equal(r.signature.recordDigest,s.record.recordDigest);
});

test('the returned recovery audit fingerprint and all visible fields recompute',()=>{
 const a=signature.recoveryAudit;assert.equal(a.records,1);assert.equal(a.fieldCount,13);assert.equal(a.bytes,418);assert.equal(a.rawSha256,'8d350154db0e392dcd538b2efa946ecd848b628a06c2a73ba17e4e4e3bf41fed');
 assert.equal(a.record.caseId,ws);assert.equal(a.record.actor,'WB08-test-001');assert.equal(a.record.action,'mapping-recovered');assert.equal(a.record.outcome,'succeeded');assert.equal(a.record.recordCount,4);assert.equal(a.record.occurredAt,'2026-11-12T01:59:39.905586Z');
 assert.equal(fingerprint(a.record,'entryDigest'),'75cda81ea2322c53196184cd6e27693b');assert.equal(a.record.entryDigest,fingerprint(a.record,'entryDigest'));
});

test('the publication reference uses the separate historical correct archive and does not claim a fresh target read',()=>{
 const p=signature.publicationBinding.crosscheck;assert.equal(sha(bytes('controls/baseline-c1c30fb2/previous-publication.zip')),'ca702289c404f2dca84343e10cad70a4d5b81e4395e50e3f4ea68aaccc90bd64');
 assert.equal(p.manifestRawSha256,'3958b81dea0190b4e76ca516d9951fd9d33755537bf482fcb3764ae4c98d10f2');assert.equal(p.successorLinks,1);assert.equal(p.signatureHeadDigestMatchesArchivedActivation,true);assert.equal(p.allThreeMaterialSizesAndRawHashesMatch,true);
 assert.notEqual(signature.publicationBinding.publicationEpochId,signature.publicationBinding.caseStorageEpochId);assert.equal(p.currentTargetPublicationFilesystemRead,false);assert.equal(p.sourcePlanPreimageRecomputed,false);assert.equal(p.structuredIndexPreimageRecomputed,false);
});

test('mapping recovery values are scoped to four original decisions with cryptographic limits retained',()=>{
 assert.equal(mapping.status,'PASS');assert.deepEqual(mapping.counts,{passed:44,total:44});assert.equal(mapping.checks.every(x=>x.passed),true);assert.equal(mapping.metadata.caseId,ws);assert.equal(mapping.metadata.recordCount,4);assert.equal(mapping.metadata.valueCount,4);assert.deepEqual(mapping.metadata.categoryCounts,{email:1,name:2,organization:1});
 assert.equal(mapping.metadata.recoveryRawSha256,'81937c812c867866823fc76afdc518f514b3aa859758190c2a7fabaeae2375a8');assert.equal(mapping.productInvoked,false);assert.equal(mapping.decryptionInvoked,false);assert.equal(mapping.plaintextValuesEmitted,false);assert.equal(r.recovery.decryptionOrGcmTagRecomputed,false);assert.equal(r.recovery.originalRecoveryGrantRequestReconstructed,false);
});

test('initial verifier failures remain raw historical evidence instead of becoming product passes',()=>{
 assert.equal(json('controls/mapping-audit.json').status,'FAIL');assert.equal(json('controls/mapping-audit-attempt-02.json').status,'FAIL');assert.ok(existsSync(resolve(A,'controls/mapping-audit-first-attempt.json')));
 assert.equal(sha(bytes('controls/mapping-audit.json')),sha(bytes('controls/mapping-audit-attempt-02.json')));assert.equal(json('controls/mapping-audit.json').checks.some(x=>!x.passed),true);assert.deepEqual(mapping.metadata.sourcePlanDigestFieldsInCurrentCaseAppendLedger,[]);
 assert.equal(Object.keys(signature.negativeControls).length,7);assert.equal(Object.values(signature.negativeControls).every(Boolean),true);
});

test('all receipt references retain exact hashes and no overall gates are promoted',()=>{
 for(const pin of r.references){const raw=bytes(pin.path);assert.equal(raw.length,pin.bytes);assert.equal(sha(raw),pin.rawSha256,pin.path);}
 assert.equal(r.status,'PASS_SCOPED_RETURNED_COPY_SIGNATURE_MAPPING_AND_RECOVERY_RECORDS');assert.equal(r.scope,'single-TXT-original-target-returned-copy-only');assert.equal(r.case.workspaceId,ws);assert.equal(r.case.releaseId,release);
 for(const [key,value] of Object.entries(r.gates))assert.equal(value,false,key);
 for(const [key,value] of Object.entries(r.actions))assert.equal(value,false,key);
 for(const [key,value] of Object.entries(r.limits))assert.equal(value,false,key);
 assert.equal(r.signature.ledgerHasPredecessorHashChain,false);assert.equal(r.audit.ledgerHasPredecessorHashChain,false);assert.equal(r.signature.unforgeableAuthenticationVerified,false);
});

test('prior dirty fingerprints and authoritative remainder are preserved within their stated scope',()=>{
 const p=json('preexisting-preservation.json');assert.equal(p.coveredByPriorBaseline,24);assert.equal(p.deletedStillAbsent,2);assert.equal(p.allCoveredEntriesMatch,true);
 for(const row of p.rows){const file=resolve(root,row.path);if(row.expectedSha256===null)assert.equal(existsSync(file),false);else assert.equal(sha(readFileSync(file)),row.expectedSha256,row.path);}
 assert.equal(p.otherPreexistingDirtySource.initialRawSha256Captured,false);assert.equal(p.otherPreexistingDirtySource.unchangedBytesNotIndependentlyClaimed,true);
 const before=bytes('record-preimages/产品设计与分阶段任务书.md').toString('utf8').split('\n');const after=readFileSync(resolve(root,'docs/产品设计与分阶段任务书.md'),'utf8');assert.ok(after.endsWith(before.slice(3).join('\n')),'new status entries may be prepended; the historical remainder must retain its original bytes');
});

test('current records report raw closeout and keep deferred work and missing lifecycle tests explicit',()=>{
 const doc=readFileSync(resolve(root,'docs/verification/WB08-原机接续验收-20261112.md'),'utf8');assert.match(doc,/返回副本链限范围收尾/);assert.match(doc,/返回副本核验/);assert.match(doc,/未重做口令解密|未重做解密/);assert.match(doc,/撤销后真实拒读及CM23/);assert.match(doc,/WB08-UI-03.*待修/);assert.match(doc,/G\/full/);assert.match(doc,/原ZIP未重打包/);
 const oldReceipt=JSON.parse(readFileSync(resolve(root,'artifacts/WB-08/target-continue-20261112/receipt.json'),'utf8').replace(/^\uFEFF/,''));assert.equal(oldReceipt.signature.ledgerIndependentlyVerified,false,'historical UI receipt must remain unchanged');
});

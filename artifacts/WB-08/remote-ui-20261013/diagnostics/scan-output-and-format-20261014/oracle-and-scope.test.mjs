import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {ocrDocumentSchema,ocrResultSchema,ocrQualitySchema} from '../../../../../desktop/shared/ocr-contract.ts';
import {routeRecordSchema} from '../../../../../desktop/shared/routing-contract.ts';
const dir=fileURLToPath(new URL('.',import.meta.url)),root=resolve(dir,'../../../../..');
const json=path=>JSON.parse(readFileSync(path,'utf8'));
const receipt=json(resolve(dir,'receipt.json')),ocr=json(resolve(dir,'ocr.json'));
const complete=json(resolve(dir,'ocr-complete.json')),route=json(resolve(dir,'route.json'));
const sha=raw=>createHash('sha256').update(raw).digest('hex');

test('received JSON satisfies current contracts and every OCR line matches the independent fixed synthetic oracle',()=>{
 ocrDocumentSchema.parse(ocr);ocrResultSchema.parse(complete.result);
 ocrQualitySchema.parse(complete.result.quality);routeRecordSchema.parse(route);
 const oracle=json(resolve(root,'tests/fixtures/WB-04/synthetic-small-scan.json'));
 const pdf=readFileSync(resolve(root,'artifacts/WB-08/preparation-20261011/fixtures/mixed/synthetic-small-scan.pdf'));
 assert.equal(pdf.length,46383);assert.equal(sha(pdf),oracle.sha256);assert.equal(route.sourceSha256,oracle.sha256);
 assert.deepEqual(ocr.pages.map(p=>ocr.blocks.filter(b=>b.page===p.page).map(b=>b.text)),oracle.content);
 assert.deepEqual(receipt.scan.fixedOracleContent,oracle.content);
 assert.equal(receipt.scan.exactSyntheticTextMatched,true);
 assert.equal(receipt.scan.groundTruthVerificationPerformed,true);
 assert.equal(receipt.scan.physicalImageCoordinateAlignmentVerified,false);
 const forged=structuredClone(route);forged.artifact.jobId=route.routeJobId;
 assert.equal(routeRecordSchema.safeParse(forged).success,false);
});

test('merged table remains a prepared refusal fixture, while normal tables have a positive oracle',()=>{
 const cases=json(resolve(root,'tests/fixtures/T03.3/cases.json')).cases;
 const merged=cases.find(c=>c.id==='docx-merged-table');
 const raw=readFileSync(resolve(root,'artifacts/WB-08/preparation-20261011/fixtures/mixed/docx-merged-table.docx'));
 assert.equal(raw.length,1755);assert.equal(sha(raw),merged.sha256);
 assert.equal(merged.category,'exception');assert.equal(merged.error,'UNSUPPORTED_DOCX_STRUCTURE');
 const normal=cases.find(c=>c.id==='docx-structure');
 assert.ok(normal.contains.includes('| 名称 | 金额 |'));
 assert.ok(normal.contains.includes('| 费用 | 100 |'));
 assert.equal(receipt.mergedFixtureScope.expectedNegative,true);
 assert.equal(receipt.mergedFixtureScope.guidanceCorrected,true);
 assert.equal(receipt.mergedFixtureScope.mergedCellSupport,false);
 assert.equal(receipt.mergedFixtureScope.targetFailureRawRouteReceived,false);
 assert.equal(receipt.formatUiObservations[1].errorCode,'INTERNAL_ERROR');
});

test('new scoped observation preserves old failures and never promotes the original ledger or acceptance gates',()=>{
 const observed=json(resolve(dir,'../../observed-run.json'));
 assert.equal(observed.scanOcrUiRetestObservation.status,'UI_COMPLETED_PENDING_ARTIFACTS');
 assert.equal(observed.currentCandidateObservation.ocrStatus,'UI_FAILED');
 assert.equal(observed.scanOutputArtifactObservation.rawThreeJsonBindingVerified,true);
 assert.equal(observed.scanOutputArtifactObservation.syntheticTextOracleMatched,true);
 assert.equal(observed.scanOutputArtifactObservation.ocrItemFullyAccepted,false);
 for(const value of Object.values(observed.gates))assert.equal(value,false);
 for(const row of receipt.formatUiObservations)assert.equal(row.accepted,false);
});

test('local refusal reproduction records its narrow scope, missing raw streams and expected worker failure exit',()=>{
 const local=json(resolve(dir,'merged-fixture-local-reproduction.json'));
 assert.equal(local.capturedSummaryOnly,true);assert.equal(local.reexecutedForArchival,false);
 assert.equal(local.classification.structureRefusalExpected,true);
 assert.equal(local.classification.externalInternalErrorMatchesExistingT033Scope,true);
 assert.equal(local.classification.expandMergedTableCapability,false);
 assert.equal(local.classification.targetNegativeFixtureFullyAccepted,false);
 const unit=local.checks.find(c=>c.name==='two-fixture-adapter-regressions');
 assert.equal(unit.processExitCode,0);assert.equal(unit.reportedTests,2);
 const pipe=local.checks.find(c=>c.name==='real-private-worker-pipe');
 assert.equal(pipe.outerProbeExitCode,0);assert.equal(pipe.workerExitCode,2);
 assert.equal(pipe.terminal.error.code,'INTERNAL_ERROR');assert.deepEqual(pipe.outputDirectoryNames,[]);
 for(const key of ['nativeHostExecuted','modelExecuted','realWindowExecuted','rawStreamsRetained'])assert.equal(pipe[key],false);
 assert.equal(pipe.ownedTemporaryDirectoryCleanup,true);
 assert.equal(local.checks.find(c=>c.name==='initial-default-temp-setup-attempt').productExecutionStarted,false);
});

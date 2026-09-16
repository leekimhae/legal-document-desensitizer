import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {ocrDocumentSchema,ocrQualityReportSchema} from '../../desktop/shared/ocr-contract.ts';
import {routeSummarySchema} from '../../desktop/shared/routing-contract.ts';

const sha=value=>createHash('sha256').update(value).digest('hex');
test('quality acceptance refuses to relabel previous passes through resume',()=>{
 const result=spawnSync(process.execPath,['tools/acceptance/run-mineru-quality.mjs','--resume'],{encoding:'utf8',windowsHide:true});
 assert.notEqual(result.status,0);
 assert.match(result.stderr,/Resume is disabled/);
});
test('real pinned-model quality evidence binds current source and both public and stored reports',async()=>{
 const evidence=JSON.parse(await readFile('artifacts/T04.5/ocr-quality-acceptance.json','utf8'));
 assert.equal(evidence.status,'passed');
 assert.equal(evidence.task,'T04.5');
 assert.equal(evidence.syntheticOnly,true);
 assert.equal(evidence.productionReady,false);
 assert.equal(evidence.temporaryRemoved,true);
 assert.equal(evidence.mineruWorkerStarts,1,'the MinerU worker starts exactly once on the successful path');
 assert.ok(evidence.mineruWorkerPeakWorkingSetMiB>0,'the scored decode must be measured on the real MinerU worker');
 for(const [path,hash] of Object.entries(evidence.sourceSha256)) assert.equal(sha((await readFile(path,'utf8')).replace(/\r\n/g,'\n')),hash,path);

 const summary=routeSummarySchema.parse(evidence.summary);
 assert.equal(summary.status,'succeeded');
 assert.equal(summary.finalEngine,'mineru');
 assert.equal(summary.sample.preferredEngine,'mineru','a scan-only PDF must still be routed to MinerU');
 assert.deepEqual(summary.quality,ocrQualityReportSchema.parse(evidence.quality));

 const quality=summary.quality;
 assert.equal(quality.policyVersion,'ocr-quality-v1');
 assert.equal(quality.pageCount,summary.sample.pageCount);
 assert.equal(quality.pages.length,quality.pageCount);
 assert.equal(quality.totalChars,quality.pages.reduce((sum,page)=>sum+page.chars,0));
 assert.equal(quality.totalBadChars,quality.pages.reduce((sum,page)=>sum+page.badChars,0));
 assert.equal(quality.blankRatePermille,Math.floor(quality.blankPages.length*1000/quality.pageCount));
 assert.equal(quality.garbledRatePermille,quality.totalChars===0?0:Math.floor(quality.totalBadChars*1000/quality.totalChars));
 assert.ok(quality.lowConfidencePages.every(page=>page>=1&&page<=quality.pageCount));
 assert.ok(quality.lowConfidencePages.every(page=>quality.pages[page-1].chars>0));

 // The stored record carries the router's own per-page baseline.  The public report
 // repeats that baseline; it must not re-measure the page on its own.
 const stored=JSON.parse(await readFile('artifacts/T04.5/output/route.json','utf8'));
 assert.deepEqual(quality.sampleComparison.map(item=>item.page),summary.sample.samplePages);
 assert.deepEqual(quality.sampleComparison.map(item=>item.sample),
  stored.sample.pages.map(({chars,badChars,imageCoveragePermille,reasons})=>({chars,badChars,imageCoveragePermille,reasons})),
  'the comparison must repeat the stored routing baseline');
 assert.deepEqual(quality.sampleComparison.map(item=>item.ocr.chars),summary.sample.samplePages.map(page=>quality.pages[page-1].chars));
 for(const item of quality.sampleComparison) assert.ok(['recovered','ocr-thin','ocr-empty','both-empty','consistent'].includes(item.verdict));

 // Confidence is the model's own log-probabilities or an explicit, enumerable reason.
 assert.equal(quality.confidence.totalBlocks,quality.pages.reduce((sum,page)=>sum+page.confidence.totalBlocks,0));
 assert.equal(quality.confidence.scoredBlocks,quality.pages.reduce((sum,page)=>sum+page.confidence.scoredBlocks,0));
 assert.equal(quality.confidence.available,evidence.confidenceMeasured);
 if(quality.confidence.available){
  // A block with no recognised text (a picture) cannot carry log-probabilities, so it
  // stays visible as an unscored block instead of being scored as a confident zero:
  // `0 < scoredBlocks <= totalBlocks` is the invariant the schema itself enforces.
  assert.ok(quality.confidence.scoredBlocks>0,'a scored run must score at least one block');
  assert.ok(quality.confidence.scoredBlocks<=quality.confidence.totalBlocks,'a text-free block cannot be scored');
  assert.ok(quality.pages.every(page=>page.confidence.scoredBlocks<=page.confidence.totalBlocks));
  assert.ok(quality.confidence.tokenCount>0);
  assert.ok(quality.confidence.meanLogprobMilli<=0);
  assert.ok(quality.confidence.minLogprobMilli<=quality.confidence.meanLogprobMilli);
  assert.ok(quality.confidence.perplexityMilli>=1000);
 }else assert.ok(['LOGPROBS_UNAVAILABLE','MODEL_GENERATE_UNAVAILABLE','SCORED_OUTPUT_UNAVAILABLE','SCORED_PATCH_FAILED'].includes(quality.confidence.reason));

 // The stored record is the receipt for the published report; the artifact is not.
 assert.deepEqual(stored.quality,quality);
 const receipt=ocrDocumentSchema.parse(JSON.parse(await readFile('artifacts/T04.5/output/ocr.json','utf8')));
 assert.equal(receipt.pageCount,quality.pageCount);
 assert.equal(quality.confidence.totalBlocks,receipt.blocks.length,'the report measures every block');
 assert.equal(quality.confidence.scoredBlocks,receipt.blocks.filter(block=>block.text.length>0).length,
  'every text-bearing block is scored');
 assert.equal(JSON.stringify(receipt).includes('ocr-quality-v1'),false,'the measured report must stay out of the re-hashed artifact');

 // Measurements only: no path, no recognised text in either public shape.
 const serialized=JSON.stringify([summary,quality]);
 assert.doesNotMatch(serialized,/[A-Za-z]:[\\/]|document\.md|ocr\.json|pages\/|crops\//);
 assert.equal(quality.sampleComparison.some(item=>'text' in item.ocr||'text' in item.sample),false);
});

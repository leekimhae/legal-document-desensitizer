import assert from 'node:assert/strict';
import {readFileSync,copyFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),path='region-source-refusal.png',sourcePath='C:/Users/29628/AppData/Local/Temp/codex-clipboard-bdd3445f-515c-4c67-a9b6-d355ee361eef.png',raw=readFileSync(sourcePath),out=resolve(dir,path);
assert.ok(!existsSync(out));assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');copyFileSync(sourcePath,out);assert.deepEqual(readFileSync(out),raw);
const asset={sourcePath,path,bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex'),width:raw.readUInt32BE(16),height:raw.readUInt32BE(20),sourceAndCopyByteEqual:true};
const receipt={schemaVersion:1,receivedDate:'2026-10-15',scope:'received-ocr-coordinate-suggestion-source-refusal-with-bounded-local-mixed-source-probe',assets:[asset],
 ui:{sectionTitle:'核对 OCR 坐标与安全图片',errorCode:'SENSITIVE_REGION_SOURCE_UNAVAILABLE',errorMessage:'本案缺少可与解析回执核对的 OCR 页图来源，不能规划图片区域。',enabledButtons:['生成 OCR 坐标建议','重算最终遮挡计划','复核就绪检查'],disabledButtons:['生成安全图片','核对当前文本预览','确认当前文本预览'],coordinateSuggestionsShown:false,finalPlanShown:false,safeImageResultsShown:false},
 coordinateSuggestionRefusalUiVerified:true,localMixedSourceBlockerReproduced:true,
 localProof:'local-proof.json',localProofScope:'real-ocrSource-selection-and-source-extracted-handler-with-explicit-dependency-stubs',
 targetRawResolveVerified:false,targetRawRouteAndOcrBindingVerified:false,targetFirstRefusalDocumentVerified:false,targetEngineStartOrCleanupVerified:false,
 ocrPageImageLossConfirmed:false,ocrEngineRerunFailureConfirmed:false,safeImageGenerationFailureConfirmed:false,
 productFixApplied:false,targetRetestPassed:false,globalCleanupVerified:false,
 functionalAcceptance:false,cleanEnvironmentVerified:false,offlineAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false,
 nextAction:'preserve-positive-case-and-request-its-parsed-artifact-directory-and-committed-resolution-receipt-without-retrying-or-reparsing'};
writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(asset));

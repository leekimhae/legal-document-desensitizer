import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import {readFileSync} from 'node:fs';
import { routeEngineVersions, routeSummarySchema } from '../../desktop/shared/routing-contract.ts';
import { routeEngineLabel } from '../../desktop/shared/route-engine-label.ts';

test('new OCR routes state the actual Paddle backend version while legacy routes stay readable',()=>{
 assert.equal(routeEngineVersions.mineru,'paddleocr-3.7.0');
 const route={schemaVersion:1,policyVersion:'pdf-route-v1',workspaceId:randomUUID(),materialId:randomUUID(),routeJobId:randomUUID(),completedAt:new Date().toISOString(),durationMs:1,mode:'force-mineru',status:'failed',finalEngine:null,errorCode:'TIMEOUT',failureStage:'engine',productionReady:false,sample:null,quality:null};
 for(const version of ['3.4.5','paddleocr-3.7.0'])assert.ok(routeSummarySchema.safeParse({...route,attempts:[{engine:'mineru',engineVersion:version,durationMs:1,status:'failed',jobId:randomUUID(),errorCode:'TIMEOUT'}]}).success);
 assert.equal(routeSummarySchema.safeParse({...route,attempts:[{engine:'mineru',engineVersion:'0.1.7',durationMs:1,status:'failed',jobId:randomUUID(),errorCode:'TIMEOUT'}]}).success,false);
});
test('engine labels distinguish old MinerU history from current PaddleOCR',()=>{
 assert.equal(routeEngineLabel('mineru','3.4.5'),'MinerU');
 assert.equal(routeEngineLabel('mineru','paddleocr-3.7.0'),'PaddleOCR');
 assert.equal(routeEngineLabel('mineru'),'PaddleOCR');
 assert.equal(routeEngineLabel('markitdown','0.1.7'),'MarkItDown');
});
test('Paddle source authorization preserves the synthetic-only allowlist and current two-page scan',()=>{
 const policy=JSON.parse(readFileSync(new URL('../../references/paddle/ocr-policy.json',import.meta.url),'utf8'));
 const prior=JSON.parse(readFileSync(new URL('../../references/mineru/ocr-policy.json',import.meta.url),'utf8'));
 assert.deepEqual(policy.allowedSourceSha256,[...prior.allowedSourceSha256,'b5d6b2c4bc61950080effe98cd9b85dbe0e154f7d989e8ac875aaa4feb5296ba']);
 assert.equal(policy.productionReady,false);
 assert.equal(policy.scope,'synthetic-ocr-only');
 assert.ok(policy.allowedSourceSha256.includes('b5d6b2c4bc61950080effe98cd9b85dbe0e154f7d989e8ac875aaa4feb5296ba'));
});

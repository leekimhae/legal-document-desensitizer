import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,copyFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {validateReport} from './validate-report.mjs';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..');
const input='C:/Users/29628/Desktop/WB08-parsed-source-repair-707c4fc76e0948fabd32d34b04486555.json';
const raw=readFileSync(input),sha=bytes=>createHash('sha256').update(bytes).digest('hex');
assert.ok(raw.length<=65536);
const contractRaw=readFileSync(resolve(root,'artifacts/WB-08/parsed-source-fix-20261014/repair-bundle/repair-contract.json'));
const contract=JSON.parse(contractRaw.toString('utf8'));
const validation=validateReport(JSON.parse(raw.toString('utf8')),contract,sha(contractRaw));
const output=resolve(dir,'target-report.json');assert.ok(!existsSync(output));copyFileSync(input,output);
assert.deepEqual(readFileSync(output),raw);
const receipt={schemaVersion:1,scope:'received-target-five-file-repair-receipt',sourcePath:input,
 raw:{path:'target-report.json',bytes:raw.length,sha256:sha(raw)},runId:'707c4fc76e0948fabd32d34b04486555',
 productSourceCommit:contract.productSourceCommit,contractSha256:sha(contractRaw),validation,
 userOperationOnT:true,assistantDirectTargetControl:false,functionalAcceptance:false,cleanEnvironmentVerified:false,
 offlineAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false};
writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify(receipt));

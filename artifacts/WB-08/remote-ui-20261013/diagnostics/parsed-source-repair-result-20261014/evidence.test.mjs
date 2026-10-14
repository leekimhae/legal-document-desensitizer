import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateReport} from './validate-report.mjs';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..');
const read=p=>readFileSync(resolve(dir,p)),sha=b=>createHash('sha256').update(b).digest('hex');
const raw=read('target-report.json'),report=JSON.parse(raw),receipt=JSON.parse(read('receipt.json'));
const contractRaw=readFileSync(resolve(root,'artifacts/WB-08/parsed-source-fix-20261014/repair-bundle/repair-contract.json'));
const contract=JSON.parse(contractRaw);
test('received target receipt retains exact original bytes and candidate contract/source/target hashes',()=>{
 assert.equal(raw.length,2195);assert.equal(sha(raw),'00a1db3183e4f4effd4c2e675f2fcf91fc1492a804aa1a7bc6958f665eaee31d');
 assert.deepEqual(receipt.raw,{path:'target-report.json',bytes:raw.length,sha256:sha(raw)});
 assert.equal(receipt.productSourceCommit,'8928b9db54222c7786527ba0407b16af180a3782');
 assert.equal(sha(contractRaw),'c503cd0ba075b45d82b652e2f274a34e0f5b1b64141559b551c46feb9fb0ba55');
 assert.deepEqual(validateReport(report,contract,sha(contractRaw)),receipt.validation);
});
test('mismatched identity incomplete update duplicate/missing target and promoted gates are rejected',()=>{
 const mutations=[r=>r.productSourceCommit='a'.repeat(40),r=>r.contractSha256='b'.repeat(64),r=>r.baseZipSha256='c'.repeat(64),
  r=>r.localSynthetic=true,r=>r.accountScopeVerified=false,r=>r.stage='APPLY',r=>r.code='STATE_MIXED',r=>r.applied=false,
  r=>r.counts.prerequisitesVerified=4,r=>r.counts.written=4,r=>r.counts.verified=4,r=>r.counts.rolledBack=1,
  r=>r.hashes[3].sha256='d'.repeat(64),r=>r.hashes.pop(),r=>r.hashes[4]=r.hashes[0],r=>r.backupRetained=false,
  r=>r.rollbackAttempted=true,r=>r.functionalAcceptance=true,r=>r.distributionAllowed=true,r=>r.productionReady=true];
 for(const mutate of mutations){const invalid=structuredClone(report);mutate(invalid);assert.throws(()=>validateReport(invalid,contract,sha(contractRaw)));}
});
test('a matched updater receipt never becomes whole install functional clean offline or cleanup acceptance',()=>{
 for(const key of ['functionalAcceptance','cleanEnvironmentVerified','offlineAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09Ready'])assert.equal(receipt[key],false);
 for(const key of ['wholeInstallIntegrityVerified','patchedNormalEntryFunctionalRetestPassed','globalCleanupVerified'])assert.equal(receipt.validation[key],false);
 assert.equal(receipt.userOperationOnT,true);assert.equal(receipt.assistantDirectTargetControl,false);
 const observed=JSON.parse(read('../../observed-run.json'));
 assert.equal(observed.parsedSourceRepairObservation.rawSha256,sha(raw));
 assert.equal(observed.parsedSourceRepairObservation.appliedReceiptMatched,true);
 assert.equal(observed.parsedSourceRepairObservation.normalEntryRetestPassed,false);
 for(const flag of Object.values(observed.gates))assert.equal(flag,false);
 assert.equal(observed.steps.find(s=>s.id==='text-pdf-route').status,'FAILED');
});
test('current instructions preserve negative case and ask for positive-case category state before scan',()=>{
 const guide=read('next-step.md').toString();
 for(const name of ['docx-structure.docx','text-chinese.pdf','synthetic-small-scan.pdf','doc-08.txt'])assert.ok(guide.includes(name));
 assert.ok(guide.includes('读取类别与本案识别状态')&&guide.includes('默认选择未改变时')&&guide.includes('旧负例案保留'));
 const docs=readFileSync(resolve(root,'docs/verification/WB-08-验收.md'),'utf8');assert.ok(docs.includes('707c4fc7')&&docs.includes('补丁后真实功能复验尚未执行'));
 for(const path of ['README.md','docs/WorkBuddy交付收口任务书.md','docs/产品设计与分阶段任务书.md'])assert.ok(readFileSync(resolve(root,path),'utf8').includes('distributionAllowed=false'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {verifyClosure} from '../../tools/wb08/p2-readiness/prepare.mjs';

const base=path.resolve('artifacts/WB-08/p2-readiness-20261117/p2-readiness-diag-20261117-01');
const read=name=>JSON.parse(fs.readFileSync(path.join(base,name),'utf8'));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
test('the stopped P2 cannot be reported as a UIA sample, product start or successful offline diagnosis',()=>{
 const r=read('transport-resume-01/received/result.json');
 assert.equal(r.status,'FAIL');assert.equal(r.error.stage,'ADMISSION');assert.equal(r.error.code,'P2_ALL_ADAPTERS_DISCONNECTED_REQUIRED');assert.equal(r.starts,0);assert.equal(r.samples,0);
 for(const name of ['anchor','verdict','close'])assert.equal(r[name],null);
 assert.equal(r.protection.beforeVerified,false);assert.equal(r.protection.afterVerified,false);
 const summary=read('result-summary.json');assert.equal(summary.rootCauseClassification,'UNKNOWN_NO_UIA_SAMPLE');assert.equal(summary.nextStageAllowed,false);
 assert.deepEqual(summary.network,[{name:'Ethernet0',status:'Up'}]);
});
test('transport continuation preserves the exact frozen tool manifest and both negative checks',()=>{
 const original=verifyClosure(path.join(base,'tools')),continuation=verifyClosure(path.join(base,'transport-resume-01/tools'));
 assert.equal(original.manifestSha256,continuation.manifestSha256);assert.equal(original.files,6);
 const preflight=read('host-preflight.json');assert.equal(original.manifestSha256,preflight.manifestSha256);assert.equal(preflight.negativeTests.length,2);assert.ok(preflight.negativeTests.every(row=>row.rejected));
});
test('supplemental protection is ordinary and stays separate from the failed diagnostic',()=>{
 const p=read('admission-closeout/admission-closeout.json'),config=read('tools/config.json');
 assert.equal(p.status,'NO_START_OLD_PROTECTION_VERIFIED');assert.equal(p.context.identity,String.raw`DESKTOP-NTBK127\小李`);assert.equal(p.context.session,1);assert.equal(p.context.elevated,false);assert.match(p.context.psVersion,/^5\.1\./u);assert.equal(p.context.apartment,'STA');assert.equal(p.context.effectivePolicy,'Restricted');assert.equal(p.context.processPolicy,null);assert.equal(p.context.scopes.length,5);assert.ok(p.context.scopes.every(row=>row.policy==='Undefined'));
 assert.equal(p.protection.directories.length,197);assert.equal(p.protection.files.length,651);assert.equal(p.protection.installPins.length,5);assert.deepEqual(p.candidateProcesses,[]);
 const pins=new Map(config.protection.files.map(row=>[row.path.toLowerCase(),row]));for(const row of p.protection.files){const expected=pins.get(row.path.toLowerCase());assert.ok(expected);assert.equal(row.sha256,expected.sha256);assert.equal(row.bytes,expected.bytes);}
 const before=read('host-before.json'),after=read('host-after.json');assert.equal(after.unchanged,true);assert.equal(after.beforeSha256,sha(Buffer.from(JSON.stringify(before))));assert.equal(after.afterSha256,after.beforeSha256);assert.equal(after.directories,498);assert.equal(after.files,6635);
});
test('only the two owned metadata tasks were removed and their saved XML hashes match',()=>{
 const c=read('admission-closeout/no-start-task-cleanup.json');assert.equal(c.productStarts,0);assert.equal(c.uiaSamples,0);assert.equal(c.forceUsed,false);
 assert.deepEqual(c.tasks.map(row=>row.name),['WB08-P2-READINESS-DIAG-20261117-01','WB08-P2-ADMISSION-CLOSEOUT-20261117-01']);
 for(const row of c.tasks){assert.equal(row.remaining,false);assert.equal(sha(fs.readFileSync(path.join(base,'admission-closeout',row.xml))),row.xmlSha256);}
});

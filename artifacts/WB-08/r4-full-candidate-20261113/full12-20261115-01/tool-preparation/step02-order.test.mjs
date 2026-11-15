import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const source=readFileSync('.task-work/r4-full12/step02-activate.ps1','utf8');
test('R12 submits parse once and never enters 03 before a current scan',()=>{
 assert.equal((source.match(/Invoke-StepElement \$parse\b/gu)??[]).length,1);
 assert.ok(!source.includes('^复核结果'));
 assert.ok(!source.includes('Invoke-StepElement $review'));
 assert.match(source,/USER_ORDER_SCAN_BEFORE_03/u);
 assert.match(source,/status='NOT_EXECUTED'/u);
 assert.ok(source.indexOf("Save-StepEvidence 'step02-activation-intent.json'")<source.indexOf('Invoke-StepElement $parse'));
});

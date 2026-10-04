import test from 'node:test';
import assert from 'node:assert/strict';
import {assertHistoricalField,assertHistoricalRecords} from '../../.runtime/historical-time-representation-20261004-a7.mjs';
const before='2026-10-03T09:54:42.1247300+08:00',after='2026-10-03T09:54:42.12473+08:00';
test('observed PowerShell trailing zeros roundtrip preserves exact fractional instant',()=>assertHistoricalField('completedAt',after,before));
test('unchanged raw timestamp remains accepted',()=>assertHistoricalField('startedAt',before,before));
test('changed microsecond is rejected despite same Date millisecond',()=>assert.throws(()=>assertHistoricalField('completedAt',before.replace('1247300','1247310'),before)));
test('changed second is rejected',()=>assert.throws(()=>assertHistoricalField('completedAt',after.replace(':42.',':43.'),before)));
test('changed zone is rejected even if same UTC instant',()=>assert.throws(()=>assertHistoricalField('completedAt','2026-10-03T01:54:42.12473Z',before)));
test('non-time string fields cannot use representation allowance',()=>assert.throws(()=>assertHistoricalField('log',after,before)));
test('exit codes remain strictly typed',()=>assert.throws(()=>assertHistoricalField('exitCode','0',0)));
test('invalid representation is rejected',()=>assert.throws(()=>assertHistoricalField('completedAt','2026-10-03 09:54:42.12473+08:00',before)));

const original=[{name:'gate',startedAt:before,exitCode:0,logSha256:'original'}];test('record comparison permits only representation change',()=>assertHistoricalRecords([{...original[0],startedAt:after}],original,'record'));
for(const [name,delta]of [['changed exit',{exitCode:1}],['changed log digest',{logSha256:'tampered'}],['unexpected field',{extra:'value'}],['changed exact time',{startedAt:before.replace('1247300','1247310')}]] )test(name,()=>assert.throws(()=>assertHistoricalRecords([{...original[0],...delta}],original,'record')));

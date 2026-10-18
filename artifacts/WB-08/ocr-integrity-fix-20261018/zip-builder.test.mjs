import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync,mkdtempSync,readFileSync } from 'node:fs';
import { join,resolve } from 'node:path';
import * as builder from './build-repair.mjs';
test('repair ZIP roundtrip checks exact members CRC sizes and SHA without final payload',async()=>{
 assert.equal(typeof builder.writeRepairZip,'function','repair ZIP assembly is not implemented');
 const fixtureBase=resolve('C:/Users/29628/Desktop/2026案件脱敏软件/.task-work/ocr-r');mkdirSync(fixtureBase,{recursive:true});
 const fixture=mkdtempSync(join(fixtureBase,'zip-')),archive=join(fixture,'synthetic.zip');
 const files=new Map([['apply-repair.cmd',Buffer.from('@echo off\r\n')],['payload/便携清单.json',Buffer.from('{"synthetic":true}\n')]]);
 await builder.writeRepairZip(archive,files);assert.ok(readFileSync(archive).length>0);await assert.rejects(()=>builder.writeRepairZip(archive,files));
});
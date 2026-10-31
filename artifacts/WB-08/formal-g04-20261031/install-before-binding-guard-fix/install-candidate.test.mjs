import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {SOURCE,HEAD,OUTPUT,RECORD,safeName,validateBuildReceipt} from './install-candidate.mjs';
const main='E:/CodexData/Projects/2026案件脱敏软件';
const original=JSON.parse(fs.readFileSync(main+'/.task-work/ISOLATION-ROOT-20261031-03/build-record-01/receipt.json'));
const fixture=()=>({...structuredClone(original),sourceRoot:SOURCE,sourceCommit:HEAD,outputRoot:OUTPUT,recordRoot:RECORD,records:original.records.map(row=>({...row,path:path.join(RECORD,path.basename(row.path))}))});
test('only this new source commit and separately built output qualify for a fresh install',()=>{
  assert.equal(validateBuildReceipt(fixture()).members.length,33);
  assert.throws(()=>validateBuildReceipt(original),/BUILD_SOURCE_AND_OUTPUT/);
  for(const key of ['sourceRoot','sourceCommit','outputRoot','recordRoot']){const r=fixture();r[key]='C:/old';assert.throws(()=>validateBuildReceipt(r),/BUILD_SOURCE_AND_OUTPUT/);}
});
test('configuration and complete build record index are mandatory',()=>{
  for(const mutate of [r=>r.originalConfigRawSha256='0'.repeat(64),r=>r.sourceFileCount=0,r=>r.records.pop(),r=>r.records[0].path='C:/wrong/config-binding.json']){const r=fixture();mutate(r);assert.throws(()=>validateBuildReceipt(r),/BUILD_CONFIG|BUILD_RECORDS/);}
});
test('all 33 names and Native helpers are mandatory, unique and path bounded',()=>{
  for(const mutate of [r=>r.members.pop(),r=>r.members[0].relative='../escape.exe',r=>r.members[0].relative=r.members[1].relative,r=>r.members.find(x=>x.relative==='native/SidecarHost.exe').relative='native/wrong.exe']){const r=fixture();mutate(r);assert.throws(()=>validateBuildReceipt(r),/BUILD_MEMBER|MEMBER_PATH/);}
});
test('bad pins, runtime execution claims or a non-static build cannot be silently installed',()=>{
  for(const mutate of [r=>r.members[0].bytes=-1,r=>r.members[0].rawSha256='bad',r=>r.appExecuted=true,r=>r.GCount=1,r=>r.nativeCompilerOnly=false,r=>r.status='passed']){const r=fixture();mutate(r);assert.throws(()=>validateBuildReceipt(r),/MEMBER_PIN|BUILD_EXECUTION|BUILD_STATUS/);}
});
test('Windows path aliases, streams and special names cannot become output members',()=>{
  for(const name of ['C:/escape','/absolute','a\\b','a/../b','a//b','a/name.','a/name ','a/x:y','a/NUL.txt'])assert.throws(()=>safeName(name),/MEMBER_PATH/);
  assert.equal(safeName('native/SidecarHost.exe'),'native/sidecarhost.exe');
});

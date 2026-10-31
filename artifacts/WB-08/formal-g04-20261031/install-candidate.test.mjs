import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {SOURCE,HEAD,OUTPUT,RECORD,safeName,validateBuildReceipt,verifyBindingTables} from './install-candidate.mjs';
const main='E:/CodexData/Projects/2026案件脱敏软件';
const original=JSON.parse(fs.readFileSync(main+'/.task-work/ISOLATION-ROOT-20261031-03/build-record-01/receipt.json'));
const fixture=()=>({...structuredClone(original),sourceRoot:SOURCE,sourceCommit:HEAD,outputRoot:OUTPUT,recordRoot:RECORD,records:original.records.map(row=>({...row,path:path.join(RECORD,path.basename(row.path))}))});
function tables(){
  const old='E:/CodexData/Home/worktrees/wb08-rg64-current-02/2026案件脱敏软件';
  const oldRecord=main+'/.task-work/ISOLATION-ROOT-20261031-03/build-record-01';
  const get=name=>JSON.parse(fs.readFileSync(oldRecord+'/'+name));
  const remap=file=>path.win32.resolve(file).toLowerCase().startsWith(path.win32.resolve(old).toLowerCase()+'\\')?path.join(SOURCE,path.win32.relative(old,file)):file;
  const t={sources:get('source-before.json'),tools:get('tools-before.json'),modules:get('module-members.json'),graph:get('module-graph.json')};
  t.sources.find(row=>row.relative==='tests/product/sidecar-prepare-drain.test.mjs').rawSha256='a70e7bb1d4671e0f270cf045b20599a4881a4eac4b5f8692c16d10a14d317b16';
  t.sources.find(row=>row.relative==='tools/regression/categories.mjs').rawSha256='07233e1b29a1156d9d8f0f0309a09e0c4ab79cbdbfb9eaf1ff7fbd89f4a80715';
  for(const row of [...t.tools,...t.modules])row.path=remap(row.path);
  const adapter=t.tools.find(row=>row.path.endsWith('build-runner-03.mjs'));
  adapter.path=main+'/artifacts/WB-08/formal-g04-20261031/build-runner.mjs';adapter.rawSha256='8d49d36d1ddd007c1ba5bcda4f58ddccd73ea59f63a42b241aa4db08175bd804';
  for(const target of Object.values(t.graph))for(const key of ['parsed','emitted'])target[key]=target[key].map(remap);
  return t;
}
test('only this new source commit and separately built output qualify for a fresh install',()=>{
  assert.equal(validateBuildReceipt(fixture()).members.length,33);
  assert.throws(()=>validateBuildReceipt(original),/BUILD_SOURCE_AND_OUTPUT/);
  for(const key of ['sourceRoot','sourceCommit','outputRoot','recordRoot']){const r=fixture();r[key]='C:/old';assert.throws(()=>validateBuildReceipt(r),/BUILD_SOURCE_AND_OUTPUT/);}
});
test('configuration and complete build record index are mandatory',()=>{
  for(const mutate of [r=>r.originalConfigRawSha256='0'.repeat(64),r=>r.sourceFileCount=0,r=>r.records.pop(),r=>r.records[0].path='C:/wrong/config-binding.json']){const r=fixture();mutate(r);assert.throws(()=>validateBuildReceipt(r),/BUILD_CONFIG|BUILD_RECORDS/);}
});
test('record names, bytes and SHA must bind the same complete nine-file index before installation',()=>{
  for(const mutate of [r=>r.records[0].name='wrong.json',r=>r.records[0].bytes=-1,r=>r.records[0].rawSha256='bad']){const r=fixture();mutate(r);assert.throws(()=>validateBuildReceipt(r),/BUILD_RECORDS/);}
});
test('the installer refuses empty compiled output members before claiming its destination',()=>{
  const r=fixture();r.members[0].bytes=0;assert.throws(()=>validateBuildReceipt(r),/MEMBER_PIN/);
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
test('all current source, tool and module raw pins are consumed before an install can claim its destination',()=>{
  const t=tables(),seen=[];assert.equal(verifyBindingTables(t,(file,row)=>seen.push({file,row})),true);
  assert.equal(seen.length,1363+32+314);
  assert(seen.some(row=>path.win32.resolve(row.file)===path.win32.resolve(SOURCE,'desktop/electron/sidecar/supervisor.ts')));
});
test('source and tool omissions or changed reviewed repair pins fail closed before file copying',()=>{
  for(const mutate of [t=>t.sources.pop(),t=>t.sources[0].relative=t.sources[1].relative,t=>t.sources.find(row=>row.relative==='desktop/electron/sidecar/supervisor.ts').rawSha256='0'.repeat(64),t=>t.tools.pop(),t=>t.tools.find(row=>row.path.endsWith('build-runner.mjs')).rawSha256='0'.repeat(64)]){
    const t=tables();mutate(t);assert.throws(()=>verifyBindingTables(t,()=>{}),/SOURCE_TABLE|REVIEWED_SOURCE_PIN|TOOLS_TABLE|REVIEWED_ADAPTER_PIN/);
  }
});
test('the real emitted module graph must contain the exact reviewed supervisor',()=>{
  for(const mutate of [t=>t.modules.pop(),t=>t.graph.main.emitted=[],t=>t.modules.find(row=>row.path.endsWith('supervisor.ts')).rawSha256='0'.repeat(64)]){
    const t=tables();mutate(t);assert.throws(()=>verifyBindingTables(t,()=>{}),/MODULE_TABLE|SUPERVISOR_NOT_EMITTED|MODULE_REPAIR_PIN/);
  }
});
test('current source, tool or dependency-module raw drift propagates as rejection before installation',()=>{
  for(const group of ['sources','tools','modules']){const t=tables(),selected=t[group][0],file=group==='sources'?path.join(SOURCE,selected.relative):selected.path;
    assert.throws(()=>verifyBindingTables(t,current=>{if(path.win32.resolve(current)===path.win32.resolve(file))throw Error('CURRENT_RAW_DRIFT');}),/CURRENT_RAW_DRIFT/);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {registerPrepareDrain,TEST} from './regression-membership.mjs';
const BASE='E:/CodexData/Home/worktrees/wb08-rg64-current-02/2026案件脱敏软件';
const original=fs.readFileSync(path.join(BASE,'tools/regression/categories.mjs'),'utf8');
const base=await import(pathToFileURL(path.join(BASE,'tools/regression/categories.mjs')).href);
const updated=registerPrepareDrain(original);
const next=await import('data:text/javascript;base64,'+Buffer.from(updated).toString('base64'));

test('the new repair test is added exactly once to unit tests and all old category membership is retained',()=>{
  assert.deepEqual(next.CATEGORY_NAMES,base.CATEGORY_NAMES);
  assert.deepEqual(next.KNOWN_RED_REGISTER,base.KNOWN_RED_REGISTER);
  assert.deepEqual(next.MALICIOUS_KINDS,base.MALICIOUS_KINDS);
  for(const name of base.CATEGORY_NAMES){
    const old=base.MEMBERSHIP[name],now=next.MEMBERSHIP[name];
    assert(!old.includes(TEST));
    assert.deepEqual(now.filter(file=>file!==TEST),old,name);
    assert.equal(now.filter(file=>file===TEST).length,name==='单元'?1:0,name);
  }
  assert.equal(updated.replace(`    '${TEST}',${original.includes('\r\n')?'\r\n':'\n'}`,''),original);
});
test('registration refuses duplicates and missing or ambiguous anchors without creating another entry',()=>{
  assert.throws(()=>registerPrepareDrain(updated),/FRESH_REGISTRATION_REQUIRED/);
  assert.throws(()=>registerPrepareDrain('export const MEMBERSHIP={};'),/EXACT_SINGLE_UNIT_ANCHOR_REQUIRED/);
  assert.throws(()=>registerPrepareDrain(original+"\n    'tests/product/sidecar-protocol.test.mjs',"),/EXACT_SINGLE_UNIT_ANCHOR_REQUIRED/);
  assert.throws(()=>registerPrepareDrain(null),/FRESH_REGISTRATION_REQUIRED/);
});
test('the complete three-root test inventory has exactly one old omission and none after registration',()=>{
  const found=[];
  function walk(dir){for(const entry of fs.readdirSync(path.join(BASE,dir),{withFileTypes:true})){
    const rel=dir+'/'+entry.name;
    assert(!entry.isSymbolicLink(),rel);
    if(entry.isDirectory())walk(rel);
    else if((dir.startsWith('python-core/tests')&&/^test_.*\.py$/.test(entry.name))||/\.test\.(?:mjs|js|cjs|ts)$/.test(entry.name))found.push(rel);
  }}
  for(const root of base.TEST_ROOTS)walk(root);
  const old=new Set(Object.values(base.MEMBERSHIP).flat()),now=new Set(Object.values(next.MEMBERSHIP).flat());
  assert.deepEqual(found.filter(file=>!old.has(file)).sort(),[TEST]);
  assert.deepEqual(found.filter(file=>!now.has(file)),[]);
  assert.deepEqual([...now].filter(file=>!found.includes(file)),[]);
});

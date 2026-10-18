import assert from 'node:assert/strict';
import test from 'node:test';
import {readdir,access} from 'node:fs/promises';
import {MEMBERSHIP,TEST_ROOTS} from '../../tools/regression/categories.mjs';

test('every current test file belongs to a regression category without stale declarations',async()=>{
 const discovered=[];
 async function walk(directory){for(const entry of await readdir(directory,{withFileTypes:true})){
  if(['node_modules','__pycache__'].includes(entry.name))continue;
  const file=directory+'/'+entry.name;
  if(entry.isDirectory())await walk(file);
  else if(/\.test\.mjs$|(?:^|\/)test_[^/]+\.py$/.test(file))discovered.push(file);
 }}
 for(const root of TEST_ROOTS)await walk(root);
 const declared=new Set(Object.values(MEMBERSHIP).flat());
 assert.deepEqual(discovered.filter(file=>!declared.has(file)),[],'new suites must participate in full regression');
 for(const files of Object.values(MEMBERSHIP))assert.equal(new Set(files).size,files.length,'duplicates within a category');
 for(const file of declared)await access(file);
});

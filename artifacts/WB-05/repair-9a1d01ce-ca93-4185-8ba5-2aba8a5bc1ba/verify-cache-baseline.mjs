import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
const path='tools/regression/run-isolated-wb05-final.mjs';
const repaired=readFileSync(path);
const baseline=spawnSync('git',['show','cf23d0bfcb07679c100fe872519af4115fae4eee:'+path]);assert.equal(baseline.status,0);
const env={...process.env};delete env.TORCHINDUCTOR_CACHE_DIR;
try{
 writeFileSync(path,baseline.stdout);
 const test=spawnSync(process.execPath,['--test','--test-reporter=tap','--test-name-pattern=isolated launcher creates','tests/product/regression-file-budget.test.mjs'],{env,windowsHide:true,encoding:'utf8',timeout:30000});
 const output=test.stdout+test.stderr;
 writeFileSync('artifacts/WB-05/repair-9a1d01ce-ca93-4185-8ba5-2aba8a5bc1ba/cache-native-baseline-red.log',output);
 assert.equal(test.status,1);assert.match(output,/missing owned cache/);assert.doesNotMatch(output,/EPERM/);
 console.log('Native baseline: expected failure proves missing owned cache.');
}finally{writeFileSync(path,repaired);}
assert.deepEqual(readFileSync(path),repaired);

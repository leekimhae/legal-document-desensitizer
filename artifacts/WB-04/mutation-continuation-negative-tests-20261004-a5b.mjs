import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,unlink} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
const bootstrap='.runtime/reviewed-bootstrap-20261004-a5b.mjs';
const run=()=>spawnSync(process.execPath,[bootstrap,'check'],{encoding:'utf8',windowsHide:true});
const failures=[
 ['205 source candidate drift','artifacts/WB-04/workspace-mutation-candidate-20261004-a5.json'],
 ['original 204 source candidate drift','artifacts/WB-04/workspace-test-candidate-20261004-a4.json'],
 ['actual measured child stdout drift','artifacts/WB-04/fresh-transcript-20261004-a4c/0001.stdout.log'],
 ['measured test drift','tests/product/findings-list-window.test.mjs'],
 ['current coordinator manifest drift','artifacts/WB-04/workspace-test-runner-snapshots-20261004-a5b.json'],
 ['old coordinator snapshot drift','artifacts/WB-04/workspace-test-binding-20261004-a4c.mjs.snapshot'],
];
for(const [name,path]of failures)test(name,async()=>{const original=await readFile(path);try{await writeFile(path,Buffer.concat([original,Buffer.from('\n\n')]));const result=run();assert.equal(result.signal,null);assert.equal(result.error,undefined);assert.notEqual(result.status,0,name);}finally{await writeFile(path,original);}assert.equal(run().status,0,'Restored exact baseline must pass');});
test('new discovered test is refused',async()=>{const path='tests/product/wb04a-unclaimed-probe-20261004-a5.test.mjs';await writeFile(path,'// temporary discovery probe\n',{flag:'wx'});try{const r=run();assert.notEqual(r.status,0);assert.equal(r.signal,null);}finally{await unlink(path);}assert.equal(run().status,0);});

 test('old validator is refused before evaluating its module',async()=>{const path='.runtime/acceptance-coordinator-contract-20261004-a4c.mjs',marker='artifacts/WB-04/forbidden-import-probe-20261004-a5b.txt',original=await readFile(path);try{await writeFile(path,"import {writeFileSync} from 'node:fs';writeFileSync('"+marker+"','UNTRUSTED IMPORT EXECUTED',{flag:'wx'});export const verifyRunnerManifest=()=>{};export const verifyTranscriptRows=()=>{};export const orderedTargets=()=>[];\n");const r=run();assert.notEqual(r.status,0);await assert.rejects(readFile(marker),{code:'ENOENT'},'Pre-import refusal must prevent top-level side effect');}finally{await writeFile(path,original);}assert.equal(run().status,0);});

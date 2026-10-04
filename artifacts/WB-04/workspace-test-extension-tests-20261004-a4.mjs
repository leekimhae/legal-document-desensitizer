import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile,writeFile,rm} from 'node:fs/promises';
const guard=()=>spawnSync(process.execPath,['.runtime/workspace-test-binding-20261004-a4.mjs','--check'],{encoding:'utf8',timeout:20000});
const baseline=JSON.parse(await readFile('artifacts/WB-04/workspace-test-extension-baseline-20261004-a4.json','utf8'));
const results=[];
async function probe(name,path,replacement,expected){
 const before=await readFile(path);
 try{await writeFile(path,replacement);const result=guard();assert.notEqual(result.status,0,name);assert.match(result.stderr,expected,name);results.push({name,actualExitCode:result.status,caught:true});}
 finally{await writeFile(path,before);}
 assert.equal(guard().status,0,'Restoration after '+name);
}
assert.equal(guard().status,0);
const witness=baseline.inputs.find(i=>i.path==='python-core/tests/test_publication_history_witness.py');
await probe('reverting only the bound test fix is rejected',witness.path,await readFile(witness.snapshot),/Current test-overlay source drift/u);
const candidate='artifacts/WB-04/workspace-test-candidate-20261004-a4.json';
await probe('candidate-byte drift is rejected',candidate,Buffer.concat([await readFile(candidate),Buffer.from('\n')]),/Test overlay candidate drift/u);
await probe('before-snapshot drift is rejected',witness.snapshot,Buffer.concat([await readFile(witness.snapshot),Buffer.from('\n')]),/Before snapshot drift/u);
const product='desktop/native/SidecarHost.cs';
await probe('an original product input remains frozen',product,Buffer.concat([await readFile(product),Buffer.from('\n// acceptance guard negative control\n')]),/Current test-overlay source drift/u);
const observer='.runtime/regression-transcript-20261004-a4.mjs';
await probe('new executable coordinator drift is rejected',observer,Buffer.concat([await readFile(observer),Buffer.from('\n// negative control\n')]),/A4 runner changed/u);
const unbound='tests/product/wb04a-unbound-negative-20261004-a4.test.mjs';
try{await writeFile(unbound,'// unbound source negative control\n',{flag:'wx'});const result=guard();assert.notEqual(result.status,0);assert.match(result.stderr,/Unbound additional source/u);results.push({name:'unknown additional source is rejected',actualExitCode:result.status,caught:true});}
finally{await rm(unbound,{force:true});}
assert.equal(guard().status,0);
await writeFile('artifacts/WB-04/workspace-test-extension-tests-20261004-a4.json',JSON.stringify({task:'WB-04a',status:'passed',checks:results.length,allChangesRestored:true,results},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({status:'passed',checks:results.length,allChangesRestored:true}));

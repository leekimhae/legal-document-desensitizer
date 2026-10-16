import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {ROOT,HERE,BUNDLE,hash,fingerprint,jsonBytes,writeNewOrEqual} from './asset-model.mjs';
const expected='ffd060c7e7bba45f43b5c2b1f501908d1161be46';
const snapshot=JSON.parse(readFileSync(resolve(HERE,'source-snapshot.json'))),binding=JSON.parse(readFileSync(resolve(HERE,'contract-source-binding.json')));
const contractRaw=readFileSync(resolve(BUNDLE,'repair-contract.json')),contract=JSON.parse(contractRaw);
assert.equal(binding.sourceCommit,expected);assert.equal(binding.sourceFinalized,true);assert.equal(contract.productSourceCommit,expected);assert.equal(contract.finalized,true);assert.deepEqual(fingerprint(contractRaw),binding.contract);
for(const pin of snapshot.entries){const raw=readFileSync(resolve(ROOT,pin.path));assert.equal(hash(raw),pin.sha256,pin.path);assert.equal(hash(Buffer.from(raw.toString('utf8').replaceAll('\r\n','\n'))),pin.lfSha256,pin.path);}
for(const args of [['merge-base','--is-ancestor',expected,'HEAD'],['diff','--quiet',expected,'--',...snapshot.entries.map(row=>row.path)]]){const result=spawnSync('git',args,{cwd:ROOT,windowsHide:true,encoding:'utf8'});assert.equal(result.status,0,result.stderr);}
const report={schemaVersion:1,sourceCommit:expected,sourceFiles:snapshot.entries.length,currentRawAndLfHashesMatch:true,trackedSourceCommitDiff:false,sourceCommitIsAncestor:true,contractFingerprint:fingerprint(contractRaw),contractBindingVerified:true,actualTargetRun:false,functionalAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false};
writeNewOrEqual(resolve(HERE,'source-bind-recheck.json'),jsonBytes(report));console.log(JSON.stringify(report));

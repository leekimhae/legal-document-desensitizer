import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {auditCurrentStep03} from './audit-current-step03.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const [adapter,output]=process.argv.slice(2);
if(!adapter||!output)throw Error('USAGE: node verify-real-step03-samples.mjs derived-r12-snapshot-capture.json new-report.json');
const base=path.resolve('artifacts/WB-08/r4-full-candidate-20261113');
const inputs=new Map(),read=p=>{const b=fs.readFileSync(p);inputs.set(path.resolve(p),hash(b));return b;};
const r12=path.join(base,'full12-20261115-01'),r09=path.join(base,'full09-20261114-01');
const tests=[];
const result12=auditCurrentStep03({captureBytes:read(adapter),settledBytes:read(path.join(r12,'step02-settled-originals.json')),proofBytes:read(path.join(r12,'step01-materials.json')),
 snapshotManifestBytes:read(path.join(r12,'protection-and-snapshot.json')),compatibility:{run:'full12-20261115-01',kind:'closed-snapshot'},
 paths:{capture:path.resolve(adapter),settled:path.join(r12,'step02-settled-originals.json'),proof:path.join(r12,'step01-materials.json')}});
assert.equal(result12.resources.scan.kind,'none');assert.equal(result12.resources.resolve.kind,'none');assert.equal(result12.sourceBindings.length,6);assert.equal(result12.currentScanProof,null);assert.equal(result12.admissionAllowed,false);assert.equal(result12.step3Pass,false);
tests.push({name:'real R12 closed 31-file snapshot + original six latest routes derives None without proof',status:'PASS',run:result12.run,workspaceId:result12.workspaceId,resources:Object.fromEntries(Object.entries(result12.resources).map(([k,v])=>[k,v.kind])),sourceBindings:result12.sourceBindings,proofProduced:false});
const result09=auditCurrentStep03({captureBytes:read(path.join(r09,'raw-review-after-split.json')),settledBytes:read(path.join(r09,'step02-settled-originals.json')),proofBytes:read(path.join(r09,'step01-materials.json')),
 compatibility:{run:'full09-20261114-01',kind:'legacy-capture'},paths:{capture:path.join(r09,'raw-review-after-split.json'),settled:path.join(r09,'step02-settled-originals.json'),proof:path.join(r09,'step01-materials.json')}});
assert.equal(result09.resources.scan.kind,'current');assert.equal(result09.resources.resolve.kind,'current');assert.equal(result09.guardFacts.scanView.stale,false);assert.equal(result09.sourceBindings.length,6);assert.equal(result09.currentScanProof,null);assert.equal(result09.admissionAllowed,false);assert.equal(result09.step3Pass,false);
tests.push({name:'real R09 successful scan and two resolve generations bind ledger, schema, policy and six independently decoded sources',status:'PASS',run:result09.run,workspaceId:result09.workspaceId,scanSequence:result09.resources.scan.sequence,resolveSequence:result09.resources.resolve.sequence,mentions:result09.guardFacts.resolveReceipt.stats.mentionCount,ledgerRows:result09.ledgerRows,sourceBindings:result09.sourceBindings,proofProduced:false});
for(const [p,digest]of inputs)assert.equal(hash(fs.readFileSync(p)),digest,'original evidence bytes changed');
const report={status:'VERIFIED_COMPATIBILITY_TESTS',tests,originalInputs:[...inputs].map(([p,sha256])=>({path:p,sha256,unchanged:true})),businessActions:0,vmActions:0,step3Pass:false,
 limits:['Historical verification only; neither sample can emit a R13 admission proof.','R12 adapter is explicitly derived from the closed snapshot, not original capture-review/IPC.','R09 old capture has no live directory inventory; only saved chains are audited and unrecorded successors are not declared absent.']};
fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({status:report.status,tests:tests.length,originalInputs:inputs.size,output,proofsProduced:0}));

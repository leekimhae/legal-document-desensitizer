import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
import {buildHostRevision02} from '../../tools/wb08/r4-host/build-host-revision.mjs';
import {preflightTable} from '../../tools/wb08/r4-host/planning.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url)),sha=bytes=>createHash('sha256').update(bytes).digest('hex');
test('host revision preserves all staged inputs and source pins while replacing only its proof helper and adding audit closure pins',async t=>{
 const fixture=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-host-revision-'));t.after(()=>fs.rmSync(fixture,{recursive:true,force:true}));
 const outputRoot=path.join(fixture,'root'),revisionRoot=path.join(fixture,'evidence'),proofToolFile=path.join(fixture,'proof.mjs'),dependency=path.join(fixture,'audit-dependency.ts');
 fs.writeFileSync(proofToolFile,'// inert revised helper fixture\n');fs.writeFileSync(dependency,'export const verified = true;\n');
 const bytes=fs.readFileSync(dependency),records=[{file:dependency,bytes:bytes.length,sha256:sha(bytes)}],previousRoot=path.join(repo,'.task-work/r16-preparation');
 const before=preflightTable(previousRoot),result=await buildHostRevision02({repo,outputRoot,revisionRoot,proofToolFile,dependencyRecords:records});
 const after=preflightTable(outputRoot);assert.equal(after.table.sourceManifestSha256,before.table.sourceManifestSha256);assert.equal(after.calls,before.calls);assert.equal(after.stagedCalls,before.stagedCalls);
 assert.notEqual(after.tableSha256,before.tableSha256);assert.equal(result.unchangedSourceFiles,195);assert.equal(result.unchangedArchives,3);assert.equal(result.businessStarted,false);assert.equal(result.vmActions,0);
 for(const item of before.table.inventory)if(item.file!=='stage-current-proof.mjs')assert.equal(sha(fs.readFileSync(path.join(outputRoot,item.file))),item.sha256,item.file);
 assert.equal(after.table.auditorDependencies.length,1);assert.ok(after.table.inventory.some(item=>item.file===dependency&&item.classification==='AUDIT_DEPENDENCY'));
 assert.equal(JSON.parse(fs.readFileSync(path.join(outputRoot,'binding.json'))).authorization,'HOST_ONLY');assert.equal(preflightTable(previousRoot).tableSha256,before.tableSha256);
 await assert.rejects(buildHostRevision02({repo,outputRoot,revisionRoot,proofToolFile,dependencyRecords:records}),/FRESH_HOST_REVISION_REQUIRED/u);
});
test('host revision rejects a changed audit dependency before creating new output',async t=>{
 const fixture=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-host-revision-'));t.after(()=>fs.rmSync(fixture,{recursive:true,force:true}));
 const outputRoot=path.join(fixture,'root'),revisionRoot=path.join(fixture,'evidence'),proofToolFile=path.join(fixture,'proof.mjs'),dependency=path.join(fixture,'audit-dependency.ts');
 fs.writeFileSync(proofToolFile,'// inert\n');fs.writeFileSync(dependency,'changed');
 await assert.rejects(buildHostRevision02({repo,outputRoot,revisionRoot,proofToolFile,dependencyRecords:[{file:dependency,bytes:7,sha256:'0'.repeat(64)}]}),/AUDIT_DEPENDENCY_SHA256/u);assert.equal(fs.existsSync(outputRoot),false);assert.equal(fs.existsSync(revisionRoot),false);
});

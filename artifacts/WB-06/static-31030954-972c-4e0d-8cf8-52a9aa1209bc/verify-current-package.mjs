import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
const {verifyCurrentV2Package}=await import(pathToFileURL(join(repo,'tools/wb05/current-package-evidence.mjs')).href);
const startedAt=new Date().toISOString(),report=await verifyCurrentV2Package(repo);
const status=JSON.parse(await readFile(join(here,'status.json'),'utf8'));
assert.equal(status.status,'checks-passed');assert.equal(status.closed,false);assert.equal(status.sourcesEqual,true);
assert.equal(status.sourceCount,1319);assert.equal(status.steps.length,4);assert.deepEqual(status.cleanup.nativeAfter,[]);
for(const step of status.steps){assert.equal(step.exitCode,0);assert.equal(step.isolated.childExitCode,0);assert.equal(step.isolated.removed,true);assert.equal(step.isolated.managedCacheRemoved,true);}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const proof={task:'WB-06',scope:'read-only current package binding after static build; not new package acceptance',startedAt,endedAt:new Date().toISOString(),packageRunId:report.runId,sourceBindingCount:Object.keys(report.sourceBindingsBefore).length,payloadBindingCount:Object.keys(report.packageBindings).length,archive:report.archive,verified:true,staticStatusSha256:sha(await readFile(join(here,'status.json'))),packageReceiptSha256:sha(await readFile(join(repo,'artifacts/WB-05/packaged-acceptance.json'))),closed:false,productionReady:false};
await writeFile(join(here,'current-package-verification.json'),JSON.stringify(proof,null,2)+'\n');
console.log(JSON.stringify({packageRunId:proof.packageRunId,sourceBindings:proof.sourceBindingCount,payloadBindings:proof.payloadBindingCount,verified:true,closed:false}));

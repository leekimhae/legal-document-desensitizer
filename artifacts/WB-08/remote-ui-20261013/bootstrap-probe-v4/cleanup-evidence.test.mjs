import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
const directory=fileURLToPath(new URL('.',import.meta.url));
const json=path=>JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''));
test('native cleanup evidence binds the tested helper and preserves the first failure',()=>{
 const receipt=json(resolve(directory,'../diagnostics/bootstrap-v4-cleanup-validation.json'));
 const baseline=json(resolve(directory,'../diagnostics/bootstrap-v4-cleanup-before-account-validation.json'));
 assert.equal(createHash('sha256').update(readFileSync(resolve(directory,'../diagnostics/bootstrap-v4-cleanup-before-account.ps1'))).digest('hex'),baseline.helperSha256);
 assert.equal(createHash('sha256').update(readFileSync(join(directory,'cleanup-existing.ps1'))).digest('hex'),receipt.helperSha256);
 const records={};
 for(const entry of receipt.records){
  const bytes=readFileSync(join(directory,entry.path));
  assert.equal(bytes.length,entry.bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),entry.sha256);
  records[entry.kind]=JSON.parse(bytes.toString('utf8'));
 }
 assert.equal(records.firstFailure.failureCode,'PROFILE_IDENTITY');
 assert.equal(records.firstFailure.cleanupComplete,false);
 for(const kind of ['present','absent']){
  const record=records[kind];
  assert.equal(record.localSynthetic,true);assert.equal(record.status,'cleanup-complete');
  assert.equal(record.accountScopeVerified,true);
  assert.equal(record.cleanupComplete,true);assert.equal(record.ownedProcessCount,0);
  assert.equal(record.deleteHResult,0);assert.equal(record.profileDirectoryResult,'confirmed-absent');
  for(const flag of ['originalRuntimeTouched','otherProcessesKilled','aclRestorationAsserted','caseAccessed'])assert.equal(record[flag],false);
 }
 assert.equal(records.present.profileResult,'removed');assert.equal(records.present.ownedRootResult,'removed');
 assert.equal(records.absent.profileResult,'already-absent');assert.equal(records.absent.ownedRootResult,'already-absent');
 assert.equal(records.absent.folderHResult,null);
 const fixture=json(join(directory,'native-cleanup-fixture.json'));
 assert.equal(existsSync(fixture.root),false);
 for(const flag of ['targetCleanupVerified','functionalAcceptance','distributionAllowed','productionReady'])assert.equal(receipt[flag],false);
});

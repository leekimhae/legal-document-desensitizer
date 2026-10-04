import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

test('T02.3 real AppContainer evidence binds minimum access, expiry, cleanup and production sources', async()=>{
  const root=new URL('../..',import.meta.url);
  const evidence=JSON.parse(await readFile(new URL('artifacts/T02.3/path-grants-acceptance.json',root)));
  assert.equal(evidence.schemaVersion,1);assert.equal(evidence.task,'T02.3');assert.equal(evidence.status,'passed');
  assert.equal(evidence.journalRemoved,true);assert.equal(evidence.temporaryRemoved,true);
  const names=['sourceRead','sourceWrite','publicationRead','publicationWrite','otherCaseRead','mappingRead','configurationRead',
    'sourceExecute','sourceChangeAcl','publicationDelete','outputWrite','outputRead','outputExecute','outputChangeAcl','existingOutputRead','existingOutputWrite'];
  for(const mode of ['module','agent','revocation','expiry']){
    assert.deepEqual(Object.keys(evidence.checks[mode]).sort(),[...names].sort());
    for(const [name,value] of Object.entries(evidence.checks[mode])){
      const expected=mode==='module'?['sourceRead','outputWrite','outputRead','existingOutputRead','existingOutputWrite'].includes(name):mode==='agent'&&name==='publicationRead';
      assert.equal(value,expected,`${mode}: ${name}`);
    }
  }
  for(const mode of ['moduleCleanup','agentCleanup','expiryCleanup'])assert.deepEqual(evidence.checks[mode],{ok:true,profileDeleted:true,runtimeAclRestored:true});
  for (const mode of ['agentDeniedrecoveryContainer', 'agentDeniedrecoveryStage', 'agentDeniedmappingContainer']) {
    assert.equal(evidence.checks[mode].publicationRead, true, `${mode}: live positive control`);
    assert.equal(evidence.checks[mode].mappingRead, false, `${mode}: actual private-file denial`);
  }
  for(const file of ['desktop/native/PathBroker.cs','desktop/electron/paths/native-broker.ts','desktop/electron/paths/path-grant-service.ts',
    'desktop/electron/import/source-path.ts','desktop/electron/import/source-copy.ts','desktop/electron/workspace/layout.ts',
    'tools/windows/path-acl-harness.ps1','python-core/tests/path_grants_probe.py','tools/acceptance/run-path-grants.mjs'])assert.ok(evidence.sourceSha256[file],file);
  for(const [file,expected] of Object.entries(evidence.sourceSha256)){
    const source=(await readFile(new URL(file,root),'utf8')).replace(/\r\n/g,'\n');
    assert.equal(createHash('sha256').update(source).digest('hex'),expected,`${file}: stale acceptance`);
  }
  assert.match(evidence.nativeBinarySha256,/^[a-f0-9]{64}$/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { withNativePaths } from '../../desktop/electron/paths/native-broker.ts';
import { commitReplace } from '../../desktop/electron/case/commit-store.ts';
import { bytesDigest, canonicalJson } from '../../desktop/electron/case/commit-container.ts';
import { inspectMigration, migrateLegacyWorkspace } from '../../desktop/electron/workspace/migration-coordinator.ts';
import { withRegisteredCaseStorage, readCaseContainerBytes } from '../../desktop/electron/case/case-storage.ts';
import { verifyContainer } from '../../desktop/electron/case/commit-container.ts';

test('WB05 actual isolated migration reencrypts and reauthenticates stored target with fresh identity and no inherited review', {timeout:360000}, async t=>{
  const root=await mkdtemp(join(tmpdir(),'wb05-migration-native-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const internal=join(root,'internal'),parent=join(root,'old'),target=join(root,'target');await mkdir(internal);await mkdir(parent);await mkdir(target);
  const store=new WorkspaceStore(internal,'0.1.0'),old=await store.create(parent,'旧映射合成案'),caseRoot=join(internal,old.workspaceId);
  const generated=spawnSync(resolve('.runtime/python/python.exe'),['-X','utf8','-B','tests/product/fixtures/migration-envelope.py',old.workspaceId],{encoding:'utf8',windowsHide:true});
  assert.equal(generated.status,0,generated.stderr);const fixture=JSON.parse(generated.stdout);
  await writeFile(join(caseRoot,'03_实体与映射/vault-passphrase.json'),Buffer.from(fixture.recordBase64,'base64'));
  const digest=bytesDigest(Buffer.from(canonicalJson(fixture.envelope)));
  const outcome=await withNativePaths(broker=>commitReplace(broker,{caseRoot,workspaceId:old.workspaceId,action:'vault.seal',token:randomUUID(),requestId:randomUUID(),
    requestDigest:digest,body:async()=>({payload:fixture.envelope,resultPayload:fixture.receipt,inputDigest:digest,stableDigest:digest})}));
  assert.equal(outcome.kind,'committed');const source=await readFile(join(caseRoot,'03_实体与映射/mapping.json'));
  store.activateProductStoragePolicy();const view=await inspectMigration(store,old.workspaceId),collected=[];
  const deps={store,installRoot:process.cwd(),recoveryRoot:join(root,'recovery'),collectSecret:async purpose=>{
    const value=Buffer.from(purpose==='migration-source'?'WB05-OLD-SYNTHETIC-PASSWORD':'WB05-NEW-SYNTHETIC-PASSWORD');collected.push(value);return value;
  }};
  const result=await migrateLegacyWorkspace(deps,{workspaceId:old.workspaceId,clientToken:randomUUID(),sourceDigest:view.sourceDigest},target,new AbortController().signal)
    .catch(error=>{throw error.cause??error;});
  assert.equal(result.receipt.mappingAuthenticated,true);assert.equal(collected.length,3);assert.ok(collected.every(value=>value.every(byte=>byte===0)));
  const context=await store.storageContext(result.workspace.workspaceId);
  await withRegisteredCaseStorage(context,async broker=>{
    const value=verifyContainer(await readCaseContainerBytes(broker,context.caseRoot,'vault.seal'));assert.equal(value.ok,true);
    assert.equal(value.container.payload.caseId,result.workspace.workspaceId);assert.notEqual(value.container.payload.salt,fixture.envelope.salt);
    assert.notEqual(value.container.payload.nonce,fixture.envelope.nonce);assert.notEqual(value.container.payload.tag,fixture.envelope.tag);
    for(const action of ['scan.run','resolve.run','region.render','review.confirm-preview'])assert.equal(await readCaseContainerBytes(broker,context.caseRoot,action),null);
  });
  assert.deepEqual(await readFile(join(caseRoot,'03_实体与映射/mapping.json')),source);
  assert.doesNotMatch(JSON.stringify(result),/SYNTHETIC_ONLY_MIGRATION|PASSWORD|ciphertext|saltHex|caseRoot/);
  assert.equal((await readdir(join(root,'recovery'))).length,0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { importSelected } from '../../desktop/electron/import/import-store.ts';
import { seedSyntheticAgentRelease } from '../../tools/acceptance/synthetic-agent-release.mjs';
import { publicationLogPaths } from '../../desktop/electron/paths/publisher-paths.ts';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'wb05-migration-inspect-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const internal = join(root, 'internal'), publish = join(root, 'publish'); await mkdir(internal); await mkdir(publish);
  const store = new WorkspaceStore(internal, '0.1.0'), created = await store.create(publish, '旧格式合成案');
  const caseRoot = join(internal, created.workspaceId); store.activateProductStoragePolicy();
  return { root, store, id: created.workspaceId, caseRoot };
}
const api = () => import('../../desktop/electron/workspace/migration-source.ts');
test('WB05 migration passive source snapshot protects exact configuration and retains old identity', async t => {
  const f = await fixture(t), { withLegacyMigrationSource } = await api();
  const path = join(f.caseRoot, '00_任务配置/current.json'), before = await readFile(path);
  const reading = await withLegacyMigrationSource(f.store, f.id, async source => {
    assert.equal(source.workspaceId, f.id); assert.equal(source.mapping, null);
    await assert.rejects(writeFile(path, 'changed')); await source.verify();
    return source.view;
  });
  assert.equal(reading.sourceWorkspaceId, f.id); assert.equal(reading.originals, 0);
  assert.deepEqual(reading.legacyState,{hasScan:false,hasResolution:false,hasRegion:false,hasPreviewConfirmation:false,policy:null});
  assert.deepEqual(reading.legacyPublications,[]);
  assert.deepEqual(await readFile(path), before);
});
test('WB05 migration and legacy product open preserve pending recovery without repairing it', async t => {
  const f = await fixture(t), { withLegacyMigrationSource } = await api();
  const path = join(f.caseRoot, '04_审计与恢复/.transaction.json'), before = Buffer.from('{"pending":true}\n');
  await writeFile(path, before);
  await assert.rejects(f.store.open(f.id), { code: 'WORKSPACE_RECOVERY' });
  await assert.rejects(withLegacyMigrationSource(f.store, f.id, () => { throw Error('must not run'); }));
  await f.store.recover(); assert.deepEqual(await readFile(path), before);
});
test('WB05 migration refuses a source receipt whose original bytes disagree', async t => {
  const f = await fixture(t), { withLegacyMigrationSource } = await api();
  const compat = new WorkspaceStore(f.store.internalRoot, '0.1.0'), path = join(f.root, 'source.txt');
  await writeFile(path, 'synthetic original'); const view = await importSelected(compat, f.id, [path]);
  const doc = view.documents[0], stored = join(f.caseRoot, '01_原始材料', view.lastBatch.batchId, `${doc.materialId}.txt`);
  const { chmod } = await import('node:fs/promises'); await chmod(stored, 0o600); await writeFile(stored, 'wrong');
  await assert.rejects(withLegacyMigrationSource(f.store, f.id, () => { throw Error('must not run'); }));
  assert.equal((await readFile(stored)).toString(), 'wrong');
});

test('WB05 migration validates signed legacy publication and its scoped sibling journals as old history', async t => {
  const f = await fixture(t), { withLegacyMigrationSource } = await api();
  const { publishRoot } = await f.store.importContext(f.id), releaseId = randomUUID(), documentId = randomUUID();
  const directory = join(publishRoot, 'versions', releaseId), sha = bytes => createHash('sha256').update(bytes).digest('hex');
  const report = JSON.parse(execFileSync('.runtime/python/python.exe', ['-X','utf8','-B','-c',
    `import sys,json\nsys.path.insert(0,'python-core')\nfrom desensitizer_core.publish import safe_markdown as sm\nprint(json.dumps(sm.sanitize([{'documentId':'${documentId}','path':'versions/${releaseId}/documents/${documentId}.md','markdown':'synthetic material'}],'${releaseId}'),ensure_ascii=False))`],
    { encoding:'utf8',windowsHide:true }));
  const seed = await seedSyntheticAgentRelease(directory, releaseId, {
    [`documents/${documentId}.md`]:'synthetic material','safety-report.json':JSON.stringify(report) });
  const manifest = JSON.parse(seed.manifest); manifest.provenance.reportDigest = report.reportDigest;
  const manifestBytes = Buffer.from(JSON.stringify(manifest)), manifestSha256 = sha(manifestBytes);
  await writeFile(join(directory,'manifest.json'),manifestBytes);
  await writeFile(join(publishRoot,'current.json'),JSON.stringify({schemaVersion:1,releaseId,manifestSha256}));
  const logs = await publicationLogPaths(publishRoot);
  await writeFile(logs.journal,JSON.stringify({schemaVersion:1,releaseVersion:'atomic-release-v1',state:'committed',releaseId,staging:null}));
  await writeFile(logs.ledger,JSON.stringify({schemaVersion:1,releaseVersion:'atomic-release-v1',entries:[
    {kind:'published',releaseId,previousReleaseId:null,manifestDigest:manifestSha256}]}));
  const calculation = JSON.parse(execFileSync('.runtime/python/python.exe',['-X','utf8','-B','-c',
    "import sys,json\nsys.path.insert(0,'python-core')\nfrom desensitizer_core.sidecar_worker import case_signature\nprint(json.dumps(case_signature({'params':json.load(sys.stdin)})['receipt'],ensure_ascii=False))"],
    {encoding:'utf8',windowsHide:true,input:JSON.stringify({manifestBase64:manifestBytes.toString('base64'),manifestSha256,
      report,materialReadings:manifest.entries.map(({path,byteSize,digest})=>({path,byteSize,digest})),
      reviewer:'synthetic-reviewer',signedAt:'2026-10-07T12:00:00Z',correlationId:randomUUID(),ledgerBase64:null})}));
  const signaturePath = join(f.caseRoot,'04_审计与恢复/release-signatures.jsonl');
  await writeFile(signaturePath,calculation.line);
  const view = await withLegacyMigrationSource(f.store,f.id,async source=>{
    assert.equal(source.files.filter(file=>file.domain==='publication-control').length,2);
    await assert.rejects(writeFile(logs.ledger,'changed'));await source.verify();return source.view;
  });
  assert.equal(view.publications,1);assert.equal(view.signatures,1);
  assert.deepEqual(view.signatureHistory,[{sourceWorkspaceId:f.id,format:'release-signature-v1',releaseId,
    reviewer:'synthetic-reviewer',signedAt:'2026-10-07T12:00:00Z',manifestSha256,recordDigest:calculation.record.recordDigest}]);
  assert.equal(await readFile(signaturePath,'utf8'),calculation.line);
  assert.deepEqual(view.legacyPublications,[{releaseId,manifestSha256,entryCount:manifest.entries.length,
    byteCount:manifest.entries.reduce((total,entry)=>total+entry.byteSize,0)}]);
  const {exportLegacyPublication}=await import('../../desktop/electron/workspace/legacy-history-export.ts');
  const parent=join(f.root,'export');await mkdir(parent);
  const input={workspaceId:f.id,sourceDigest:view.sourceDigest,releaseId};
  await assert.rejects(exportLegacyPublication(f.store,{...input,sourceDigest:'0'.repeat(64)},parent,new AbortController().signal),
    {code:'MIGRATION_SOURCE_CHANGED'});
  assert.deepEqual(await readdir(parent),[]);
  await writeFile(join(directory,'PRIVATE-EXTRA.txt'),'not in the allowset');
  const receipt=await exportLegacyPublication(f.store,input,parent,new AbortController().signal);
  assert.deepEqual(receipt,{sourceWorkspaceId:f.id,releaseId,manifestSha256,files:manifest.entries.length+1,
    bytes:manifestBytes.length+manifest.entries.reduce((total,entry)=>total+entry.byteSize,0),verified:true});
  const exported=join(parent,`旧格式发布-${releaseId}`);
  assert.deepEqual(await readFile(join(exported,'manifest.json')),manifestBytes);
  for(const entry of manifest.entries)assert.deepEqual(await readFile(join(exported,entry.path)),await readFile(join(directory,entry.path)));
  await assert.rejects(readFile(join(exported,'PRIVATE-EXTRA.txt')),{code:'ENOENT'});
  await assert.rejects(exportLegacyPublication(f.store,input,parent,new AbortController().signal));
  assert.equal(await readFile(signaturePath,'utf8'),calculation.line);
  await writeFile(logs.ledger,JSON.stringify({schemaVersion:1,releaseVersion:'atomic-release-v1',entries:[
    {kind:'published',releaseId,previousReleaseId:null,manifestDigest:'f'.repeat(64)}]}));
  await assert.rejects(withLegacyMigrationSource(f.store,f.id,()=>assert.fail('changed history must refuse')));
});

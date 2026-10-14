import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { importSelected } from '../../desktop/electron/import/import-store.ts';
import { RouteRecordStore } from '../../desktop/electron/sidecar/route-record-store.ts';
import { caseDocuments, EngineRefusal } from '../../desktop/electron/case/engine-session.ts';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const digest = (body) => createHash('sha256').update(body).digest('hex');
async function fixture(t, body = Buffer.from('合成案件\n费用 100\n')) {
  const root = await mkdtemp(join(repo, '.route-parsed-native-'));
  let fixtureReady=false;
  t.after(async () => {
    assert.equal(dirname(resolve(root)), resolve(repo));
    await rm(root, { recursive: true }); assert.equal(existsSync(root), false);
    t.diagnostic(`ownedFixtureRemoved=true; realStorageBrokerTestScope=true; fixtureReady=${fixtureReady}; noSidecarModelGUI=true; root=${root}`);
  });
  await mkdir(join(root, 'internal')); await mkdir(join(root, 'publish'));
  const store = new WorkspaceStore(join(root, 'internal'), '0.1.0');
  const workspace = await store.create(join(root, 'publish'), '合成解析正文');
  const source = join(root, 'source.docx');
  await writeFile(source, await readFile(join(repo, 'tests/fixtures/T03.3/docx-structure.docx')));
  const imported = await importSelected(store, workspace.workspaceId, [source]);
  assert.equal(imported.documents.length, 1);
  const material = imported.documents[0], parent = join(store.internalRoot, workspace.workspaceId, '02_解析中间产物');
  const jobId = randomUUID(), job = join(parent, jobId), path = join(job, 'document.md');
  await mkdir(job); await writeFile(path, body);
  const record = { schemaVersion: 1, policyVersion: 'pdf-route-v1', workspaceId: workspace.workspaceId,
    materialId: material.materialId, routeJobId: randomUUID(), sourceSha256: material.sha256,
    mode: 'force-markitdown', sample: null,
    attempts: [{ engine: 'markitdown', engineVersion: '0.1.7', durationMs: 10, status: 'succeeded', jobId }],
    status: 'succeeded', finalEngine: 'markitdown', artifact: { jobId, output: 'document.md', sha256: digest(body), bytes: body.length },
    productionReady: false, completedAt: '2026-10-14T03:27:11.608Z', durationMs: 20 };
  const records = new RouteRecordStore(store); await records.commit(record);
  fixtureReady=true;
  return { store, workspace, material, records, record, parent, job, path, body };
}

test('native parsed source Main call reads successful DOCX Markdown through real storage and broker', async (t) => {
  const f = await fixture(t); const source = await f.records.parsedTextSource(f.workspace.workspaceId, f.material.materialId);
  assert.equal(source.sourceSha256, f.material.sha256);
  assert.equal(source.material.text, f.body.toString('utf8'));
  assert.deepEqual(await caseDocuments(f.store, f.workspace.workspaceId),
    [{ documentId: f.material.materialId, text: f.body.toString('utf8') }]);
});
test('native parsed source rejects matching-size digest tampering extra members and invalid UTF8', async (t) => {
  const f = await fixture(t);
  await writeFile(f.path, Buffer.alloc(f.body.length, 65));
  await assert.rejects(f.records.parsedTextSource(f.workspace.workspaceId, f.material.materialId), { code: 'INVALID_RESPONSE' });
  await writeFile(f.path, f.body); const extra = join(f.job, 'unexpected.txt'); await writeFile(extra, 'unexpected');
  await assert.rejects(f.records.parsedTextSource(f.workspace.workspaceId, f.material.materialId), { code: 'INVALID_RESPONSE' });
  await rm(extra);
  const invalid = await fixture(t, Buffer.from([0xff]));
  await assert.rejects(invalid.records.parsedTextSource(invalid.workspace.workspaceId, invalid.material.materialId), { code: 'INVALID_RESPONSE' });
});
test('native latest failed parsed route refuses Main input instead of using earlier success', async (t) => {
  const f = await fixture(t);
  const failed = { ...f.record, routeJobId: randomUUID(), completedAt: '2026-10-14T04:27:11.608Z',
    attempts: [{ engine: 'markitdown', engineVersion: '0.1.7', durationMs: 10, status: 'failed', jobId: null, errorCode: 'INTERNAL_ERROR' }],
    status: 'failed', finalEngine: null, errorCode: 'INTERNAL_ERROR', failureStage: 'engine' };
  delete failed.artifact; await f.records.commit(failed);
  await assert.rejects(caseDocuments(f.store, f.workspace.workspaceId),
    (error) => error instanceof EngineRefusal && error.code === 'SENSITIVE_TEXT_INVALID');
});
test('native parsed source reads larger Markdown across a UTF8 chunk boundary', async (t) => {
  const body = Buffer.from('a'.repeat(1048575) + '合成正文'); const f = await fixture(t, body);
  const source = await f.records.parsedTextSource(f.workspace.workspaceId, f.material.materialId);
  assert.equal(source.material.text, body.toString('utf8')); assert.equal(source.sourceSha256, f.material.sha256);
});
test('native parsed OCR source preserves validated two-page stored OCR within its transaction', async (t) => {
  const root=await mkdtemp(join(repo,'.route-parsed-native-'));
  t.after(async()=>{assert.equal(dirname(resolve(root)),resolve(repo));await rm(root,{recursive:true});
    assert.equal(existsSync(root),false);t.diagnostic(`ownedFixtureRemoved=true; realStorageBrokerTestScope=true; storedOCRReadOnly=true; noSidecarModelGUI=true; root=${root}`);});
  await mkdir(join(root,'internal'));await mkdir(join(root,'publish'));
  const store=new WorkspaceStore(join(root,'internal'),'0.1.0');
  const workspace=await store.create(join(root,'publish'),'合成已存OCR正文');
  const source=join(root,'source.pdf');
  await writeFile(source,await readFile(join(repo,'tests/fixtures/WB-04/synthetic-small-scan.pdf')));
  const imported=await importSelected(store,workspace.workspaceId,[source]),material=imported.documents[0];
  assert.ok(material);
  const archive=join(repo,'artifacts/WB-08/remote-ui-20261013/diagnostics/ir-archive-review-20261014');
  const manifest=JSON.parse(await readFile(join(archive,'manifest.json'),'utf8'));
  const readMember=async(relative)=>{const item=manifest.members.find(member=>member.relativePath===relative&&!member.directory);
    assert.ok(item);const bytes=await readFile(join(archive,'members',relative));assert.equal(bytes.length,item.bytes);assert.equal(digest(bytes),item.sha256);return bytes;};
  const original=JSON.parse(await readMember('dccf7b40-2813-4efa-9101-55e6ea2ff733/route.json'));
  assert.equal(original.sourceSha256,material.sha256);assert.equal(original.finalEngine,'mineru');
  const originalJob=original.artifact.jobId,jobId=randomUUID(),routeJobId=randomUUID();
  const directory=join(store.internalRoot,workspace.workspaceId,'02_解析中间产物',jobId);await mkdir(directory);
  for(const item of manifest.members.filter(member=>member.relativePath.startsWith(originalJob+'/')&&!member.directory)){
    const child=item.relativePath.slice(originalJob.length+1);
    assert.match(child,/^(?:ocr(?:-complete)?\.json|document\.md|pages\/page-\d{4}\.png)$/);
    if(child==='ocr-complete.json')continue;
    const path=join(directory,child);await mkdir(dirname(path),{recursive:true});await writeFile(path,await readMember(item.relativePath));
  }
  const receipt=JSON.parse(await readMember(`${originalJob}/ocr-complete.json`));
  await writeFile(join(directory,'ocr-complete.json'),JSON.stringify({...receipt,workspaceId:workspace.workspaceId,
    materialId:material.materialId,jobId})+'\n');
  const record={...original,workspaceId:workspace.workspaceId,materialId:material.materialId,routeJobId,
    attempts:original.attempts.map(attempt=>({...attempt,jobId:attempt.jobId===originalJob?jobId:attempt.jobId})),
    artifact:{...original.artifact,jobId}};
  const records=new RouteRecordStore(store);await records.commit(record);
  const ocr=JSON.parse(await readMember(`${originalJob}/ocr.json`));
  const expected=ocr.pages.flatMap(page=>ocr.blocks.filter(block=>block.page===page.page).map(block=>block.text)).join('\n');
  const direct=await records.ocrSource(workspace.workspaceId,material.materialId);
  const parsed=await records.parsedTextSource(workspace.workspaceId,material.materialId);
  assert.equal(direct.material.text,expected);assert.equal(parsed.material.text,expected);
  assert.equal(parsed.routeJobId,routeJobId);assert.equal(parsed.material.pages.length,2);
  assert.deepEqual(await caseDocuments(store,workspace.workspaceId),[{documentId:material.materialId,text:expected}]);
});

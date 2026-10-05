import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { dirname, join, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { importSelected } from '../../desktop/electron/import/import-store.ts';
import { SidecarService } from '../../desktop/electron/sidecar/service.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const corpusRoot = join(root, 'tests/fixtures/T03.3');
const corpus = JSON.parse(await readFile(join(corpusRoot, 'cases.json'), 'utf8'));
const smokeCases = Object.fromEntries(corpus.cases.filter((sample) => sample.smoke).map((sample) => [sample.format, sample]));
assert.deepEqual(Object.keys(smokeCases).sort(), ['docx', 'html', 'txt']);
const temporary = await mkdtemp(join(root, '.t03.2-service-smoke-'));
function assertOwnedTemporary() {
  const own = relative(root, resolve(temporary));
  assert.ok(!isAbsolute(own) && /^\.t03\.2-service-smoke-[a-zA-Z0-9]+$/.test(own));
}
assertOwnedTemporary();
const sentinels = { txt: 'T032_SYNTHETIC_PRIVATE_TEXT_合成内容', html: 'T032 SYNTHETIC PRIVATE HTML',
  docx: 'Local document evidence', pdf: 'Local PDF evidence' };
const evidence = { schemaVersion: 1, task: 'T03.2', status: 'passed', syntheticOnly: true,
  capturedAt: new Date().toISOString(), formats: {}, limitations: [
    'Crash recovery and forced process-tree termination are exercised by the separate native acceptance.',
    'This runner observes absent case/native journals and the service cleanup handshake; it does not independently inspect the Windows profile registry.',
  ] };
let service, caseRoot, internal, stage = 'setup', failure, lastProgress;
function safeFailure(error) {
  const code = error?.code;
  return typeof code === 'string' && /^[A-Z_]{1,64}$/.test(code) ? code : 'ACCEPTANCE_FAILED';
}
async function cleanupEvidence() {
  assert.deepEqual(await readdir(join(caseRoot, '04_审计与恢复')), [], 'case lease journal remains');
  assert.deepEqual(await readdir(join(internal, '.sidecar-runtime')), [], 'native cleanup journal remains');
  return { caseJournalAbsent: true, nativeJournalAbsent: true, serviceWaitedForNativeCleanup: true };
}
async function jobs() { return (await readdir(join(caseRoot, '02_解析中间产物'))).sort(); }
async function rejectedJob(material, code, options, timeoutMs) {
  const before = await jobs();
  const started = performance.now();
  await assert.rejects(service.convert({ workspaceId: workspace.workspaceId, materialId: material.materialId, timeoutMs }, options),
    (error) => error?.code === code);
  const created = (await jobs()).filter((id) => !before.includes(id));
  assert.equal(created.length, 1, 'one private job directory must be allocated');
  assert.deepEqual(await readdir(join(caseRoot, '02_解析中间产物', created[0])), [], 'cancelled job published output');
  return { code, noOutput: true, elapsedMs: Math.round(performance.now() - started), cleanup: await cleanupEvidence() };
}
let workspace;
try {
  internal = join(temporary, '内部');
  const publication = join(temporary, '发布'), fixtures = join(temporary, 'fixtures');
  await Promise.all([mkdir(internal), mkdir(publication), mkdir(fixtures)]);
  // Reuse the existing synthetic PDF generator without importing any
  // installed parser or providing a production worker test-mode argument.
  const fixtureCode = String.raw`import importlib.util,sys
from pathlib import Path
root=Path(sys.argv[2]); out=Path(sys.argv[1])
spec=importlib.util.spec_from_file_location("synthetic_fixtures",root/"python-core/tests/test_markitdown_adapter.py")
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
(out/"source.pdf").write_bytes(module.pdf())
`;
  const generated = spawnSync(join(root, '.runtime/python/python.exe'), ['-I', '-B', '-c', fixtureCode, fixtures, root],
    { windowsHide: true, encoding: 'utf8', timeout: 10000 });
  assert.equal(generated.status, 0, 'synthetic fixture generation failed');
  assert.equal(generated.stdout + generated.stderr, '', 'fixture generator emitted diagnostics');
  for (const [format, sample] of Object.entries(smokeCases)) {
    const bytes = await readFile(join(corpusRoot, sample.file));
    assert.equal(hash(bytes), sample.sha256);
    await writeFile(join(fixtures, `source.${format}`), bytes);
  }
  const store = new WorkspaceStore(internal, '0.1.0');
  workspace = await store.create(publication, 'T03.2 合成侧车验收');
  caseRoot = join(internal, workspace.workspaceId);
  const imported = await importSelected(store, workspace.workspaceId, Object.keys(sentinels).map((format) => join(fixtures, `source.${format}`)));
  assert.equal(imported.documents.length, 4);
  assert.deepEqual(imported.lastBatch.rejected, []);
  const materials = Object.fromEntries(imported.documents.map((document) => [document.extension.slice(1), document]));
  service = new SidecarService(store);
  stage = 'initial-recovery';
  await service.recover();
  await cleanupEvidence();
  for (const format of ['txt', 'docx', 'html', 'pdf']) {
    stage = `convert-${format}`;
    const material = materials[format], progress = [];
    const result = await service.convert({ workspaceId: workspace.workspaceId, materialId: material.materialId, timeoutMs: 30000 },
      { onProgress: (name, percent) => { assert.ok(Number.isInteger(percent)); progress.push(name); lastProgress = name; } });
    assert.deepEqual(Object.keys(result).sort(), ['bytes', 'jobId', 'materialId', 'output', 'sha256', 'sourceSha256']);
    assert.equal(result.materialId, material.materialId);
    assert.equal(result.output, 'document.md');
    const raw = JSON.stringify(result);
    for (const sentinel of Object.values(sentinels)) assert.ok(!raw.includes(sentinel), 'private content appeared in Main result');
    for (const privatePath of [temporary, internal, caseRoot, fixtures]) assert.ok(!raw.includes(privatePath), 'private path appeared in Main result');
    const content = await readFile(join(caseRoot, '02_解析中间产物', result.jobId, 'document.md'));
    assert.ok(content.toString('utf8').includes(sentinels[format]), 'converted private content missing');
    assert.equal(content.length, result.bytes);
    assert.equal(hash(content), result.sha256);
    assert.equal(result.sourceSha256, material.sha256);
    assert.equal(hash(await readFile(join(fixtures, `source.${format}`))), material.sha256);
    assert.deepEqual(progress, ['starting', 'checking', 'converting']);
    evidence.formats[format] = { metadataOnly: true, sourceHashVerified: true, outputHashVerified: true, privateContentVerified: true,
      bytes: result.bytes, sha256: result.sha256, progress, cleanup: await cleanupEvidence() };
    const sample = smokeCases[format];
    if (sample) {
      const markdown = content.toString('utf8');
      if (sample.expected) assert.equal(markdown, await readFile(join(corpusRoot, sample.expected), 'utf8'));
      for (const text of sample.contains ?? []) assert.ok(markdown.includes(text), 'structure missing');
      for (const text of sample.absent ?? []) assert.ok(!markdown.includes(text), 'excluded content retained');
      evidence.formats[format].regression = { caseId: sample.id, sourceSha256: sample.sha256, structureAndEncodingVerified: true };
    }
    console.log(JSON.stringify({ task: 'T03.2', check: stage, status: 'passed' }));
  }
  stage = 'cancel-running-conversion';
  const abort = new AbortController(); let triggered = false;
  evidence.cancellation = await rejectedJob(materials.txt, 'CANCELLED', { signal: abort.signal,
    onProgress: (name) => { if (name === 'converting') { triggered = true; abort.abort(); } } }, 30000);
  assert.equal(triggered, true);
  evidence.cancellation.triggeredAt = 'converting';
  console.log(JSON.stringify({ task: 'T03.2', check: stage, status: 'passed' }));
  stage = 'deadline';
  evidence.timeout = await rejectedJob(materials.txt, 'TIMEOUT', {}, 1);
  console.log(JSON.stringify({ task: 'T03.2', check: stage, status: 'passed' }));
  stage = 'repeat-clean-recovery';
  const beforeRecovery = await jobs();
  await service.recover();
  await service.recover();
  assert.deepEqual(await jobs(), beforeRecovery);
  await cleanupEvidence();
  evidence.recovery = { cleanRecovery: true, idempotent: true, jobsPreserved: true };
  stage = 'pdf-quality-mineru-handoff';
  const mixed = await readFile(join(root, 'tests/fixtures/T03.4/mixed-pages.pdf'));
  await writeFile(join(fixtures, 'mixed.pdf'), mixed);
  const mixedImport = await importSelected(store, workspace.workspaceId, [join(fixtures, 'mixed.pdf')]);
  assert.deepEqual(mixedImport.lastBatch.rejected, []);
  const mixedMaterial = mixedImport.documents.find((material) => material.name === 'mixed.pdf');
  assert.ok(mixedMaterial);
  const fallback = await service.convert({workspaceId:workspace.workspaceId, materialId:mixedMaterial.materialId, timeoutMs:30000});
  assert.equal(fallback.output, 'mineru-request.json');
  assert.deepEqual(await readdir(join(caseRoot, '02_解析中间产物', fallback.jobId)), ['mineru-request.json']);
  const requests = await service.pendingMineru(workspace.workspaceId);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].quality.pageCount, 2);
  assert.ok(requests[0].quality.reasons.includes('NO_TEXT_LAYER'));
  assert.equal(requests[0].sourceSha256, hash(mixed));
  assert.equal(requests[0].state, 'pending-runtime');
  assert.ok(!JSON.stringify(requests).includes('Local PDF evidence'));
  await service.close(); service = new SidecarService(store); await service.recover();
  assert.deepEqual(await service.pendingMineru(workspace.workspaceId), requests);
  evidence.pdfRouting = {mixedPageDetected:true, noMarkdown:true, sourceHashVerified:true, metadataOnly:true,
    pendingEngine:'mineru', state:'pending-runtime', restartPreserved:true, jobId:fallback.jobId,
    requestHash:fallback.sha256, cleanup:await cleanupEvidence()};
  console.log(JSON.stringify({task:'T03.4', check:stage, status:'passed'}));
  stage = 'close';
  await service.close();
  service = undefined;
  const sources = ['desktop/electron/sidecar/mineru-handoff.ts', 'desktop/shared/pdf-routing-contract.ts',
    'desktop/electron/import/file-kind.ts', 'desktop/electron/import/source-copy.ts', 'desktop/electron/sidecar/service.ts', 'desktop/electron/sidecar/supervisor.ts',
    'desktop/electron/sidecar/host-transport.ts', 'desktop/electron/ipc/sidecar-codec.ts', 'desktop/electron/ipc/strict-json.ts',
    'desktop/shared/sidecar-contract.ts', 'desktop/native/SidecarHost.cs', 'desktop/electron/paths/path-grant-service.ts',
    'desktop/electron/paths/native-broker.ts', 'desktop/native/PathBroker.cs',
    'python-core/desensitizer_core/sidecar_worker.py', 'python-core/desensitizer_core/markitdown_adapter.py',
    'python-core/desensitizer_core/markitdown_runtime.py', 'tools/windows/build-sidecar-host.mjs',
    'tools/acceptance/run-sidecar-service.mjs'];
  evidence.sourceSha256 = Object.fromEntries(await Promise.all(sources.map(async (file) => [file, hash((await readFile(join(root, file), 'utf8')).replace(/\r\n/g, '\n'))])));
  evidence.nativeBinarySha256 = Object.fromEntries(await Promise.all(['SidecarHost.exe', 'PathBroker.exe'].map(async (file) =>
    [file, hash(await readFile(join(root, 'out/native', file)))])));
  evidence.corpusSha256 = Object.fromEntries(await Promise.all(['cases.json', ...corpus.cases.flatMap((sample) =>
    [sample.file, ...(sample.expected ? [sample.expected] : [])])].map(async (file) =>
    [file, hash(await readFile(join(corpusRoot, file)))])));
  const pdfCorpus = JSON.parse(await readFile(join(root,'tests/fixtures/T03.4/cases.json'),'utf8'));
  evidence.pdfCorpusSha256 = Object.fromEntries(await Promise.all(['cases.json',...pdfCorpus.cases.map((sample)=>sample.file)].map(async(file)=>
    [file,hash(await readFile(join(root,'tests/fixtures/T03.4',file)))])));
} catch (error) {
  failure = { stage, code: safeFailure(error), lastProgress };
} finally {
  if (service) {
    try { await service.recover(); await service.close(); service = undefined; }
    catch { failure ??= { stage: 'failure-cleanup', code: 'RECOVERY_FAILED' }; }
  }
  if (!service) {
    assertOwnedTemporary();
    await rm(temporary, { recursive: true, force: true });
  }
}
if (failure) {
  console.error(JSON.stringify({ task: 'T03.2', status: 'failed', ...failure, syntheticWorkspaceRetained: Boolean(service) }));
  process.exitCode = 1;
} else {
  evidence.temporaryRemoved = true;
  await mkdir(join(root, 'artifacts/T03.2'), { recursive: true });
  await writeFile(join(root, 'artifacts/T03.2/sidecar-service-acceptance.json'), JSON.stringify(evidence, null, 2) + '\n');
  await mkdir(join(root, 'artifacts/T03.3'), { recursive: true });
  await writeFile(join(root, 'artifacts/T03.3/office-service-acceptance.json'), JSON.stringify({ ...evidence,
    task: 'T03.3', compatibilityTask: 'T03.2' }, null, 2) + '\n');
  await mkdir(join(root,'artifacts/T03.4'),{recursive:true});
  await writeFile(join(root,'artifacts/T03.4/pdf-routing-acceptance.json'),JSON.stringify({...evidence,task:'T03.4'},null,2)+'\n');
  console.log(JSON.stringify({ task: 'T03.2', status: 'passed', formats: Object.keys(evidence.formats), cancellation: true, timeout: true, cleanup: true }));
}

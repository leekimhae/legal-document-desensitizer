// Run by the unpacked Electron binary in Node mode. Only use exports already
// present in the hash-verified package.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync} from 'node:fs';
import {join, basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

const [install, work] = process.argv.slice(2);
const candidate = JSON.parse(readFileSync(new URL('./candidate.json', import.meta.url)));
const phases = ['prepare','prepared','grant-applied','started','worker-terminal','exited','cleaned'];
const inputs = [
  ['01-同名甲-合成.txt','2add9ce65f44b66be2245d8a9685d22379b7b0f45f87b1d41af138e24537a1a2'],
  ['02-同名乙-合成.txt','f4ead3ba0e708c876cfdce4c86fbacc3e6d5aca961f33e02206a25d7e54a2650'],
];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const readJson = file => JSON.parse(readFileSync(file,'utf8'));
const readNames = dir => existsSync(dir) ? readdirSync(dir) : [];
const elapsed = start => Math.round(performance.now() - start);
function pinned(relative) {
  const pin = candidate.pins.find(row => row.path === relative);
  assert.ok(pin, 'missing candidate pin');
  const bytes = readFileSync(join(install,relative));
  assert.deepEqual([bytes.length, sha(bytes)], [pin.bytes, pin.sha256]);
  return bytes;
}

assert.equal(realpathSync(process.execPath), realpathSync(join(install,'runtime/electron/electron.exe')));
assert.equal(sha(readFileSync(join(install,'便携清单.json'))), candidate.payloadManifestSha256);
for (const pin of candidate.pins) pinned(pin.path);
// Use the same built exports and chunk that the package's normal batch smoke entry imports.
const entry = pinned('out/main/paddle-smoke.js').toString('utf8');
const binding = entry.match(/^import \{ ([^}\n]+) \} from "\.\/(chunks\/parsing-batch-service-[\w-]+\.js)";$/m);
assert.ok(binding);
const chunk = 'out/main/' + binding[2];
const bundle = pinned(chunk);
const module = await import(pathToFileURL(join(install,chunk)).href);
function exported(name) {
  const token = binding[1].split(', ').map(pair => pair.split(' as ')).find(([key, alias]) => (alias ?? key) === name);
  assert.equal(typeof module[token?.[0]], 'function', 'missing compiled export ' + name);
  return module[token[0]];
}
const WorkspaceStore = exported('WorkspaceStore'), ParsingBatchService = exported('ParsingBatchService');
const importSelected = exported('importSelected');
function traces(directory) {
  return readNames(directory).map(file => ({
    job:file.replace(/\.jsonl$/, ''),
    rows:readFileSync(join(directory,file),'utf8').trim().split('\n').map(line => JSON.parse(line)),
  }));
}
function checkTrace(rows, code) {
  for (const [index,row] of rows.entries()) {
    assert.deepEqual(Object.keys(row).sort(), ['code','elapsedMs','event','firstExpiredPhase','phase']);
    assert.ok(phases.includes(row.phase));
    assert.ok(Number.isInteger(row.elapsedMs) && row.elapsedMs >= (rows[index - 1]?.elapsedMs ?? 0));
    assert.equal(row.firstExpiredPhase, null);
    assert.ok(row.code === null || row.code === code);
  }
  assert.equal(rows.at(-1).event,'final');
  assert.equal(rows.at(-1).code,code);
}

async function runPair(cancel) {
  const root = join(work,cancel ? 'close-test' : 'convert-test');
  const internal = join(root,'workspaces'), publish = join(root,'publish');
  mkdirSync(root); mkdirSync(internal); mkdirSync(publish);
  const store = new WorkspaceStore(internal,'0.1.0');
  const workspace = await store.createV2(publish,'Synthetic pair');
  const files = inputs.map(([name,digest]) => {
    const bytes = readFileSync(new URL('../r4-round18-20261122-14/payload/runner/materials/positive/' + name,import.meta.url));
    assert.equal(sha(bytes), digest);
    const file = join(root,name);
    writeFileSync(file,bytes,{flag:'wx'});
    return file;
  });
  const {documents} = await importSelected(store,workspace.workspaceId,files);
  assert.equal(documents.length,2);
  const batch = new ParsingBatchService(store);
  const journal = join(internal,'.sidecar-runtime'), diagnostics = join(root,'markitdown-diagnostics');
  const start = performance.now();
  let closeMs, preparingJob;
  try {
    const {batchId} = batch.start({workspaceId:workspace.workspaceId, materialIds:documents.map(d => d.materialId),
      mode:'auto', timeoutMs:840000});
    if (cancel) {
      // The native journal is written before verification/grants. Both Main
      // traces must still be at prepare when close() is invoked.
      for (;;) {
        const jobs = traces(diagnostics), active = readNames(journal).filter(file => file.endsWith('.sidecar.json'));
        if (jobs.length === 2 && active.length === 1 && jobs.every(job => job.rows.length === 1 && job.rows[0].phase === 'prepare')) {
          preparingJob = basename(active[0],'.sidecar.json');
          assert.ok(jobs.some(job => job.job === preparingJob));
          break;
        }
        assert.equal(batch.status(workspace.workspaceId,batchId).state,'running');
        assert.ok(elapsed(start) < 60000,'prepare barrier timeout');
        await delay(25);
      }
      const closeAt = performance.now();
      await batch.close();
      closeMs = elapsed(closeAt);
      assert.ok(closeMs < 25000, 'close took '+closeMs+' ms');
    } else await batch.drain();
    const batchMs = elapsed(start);
    const {items,state} = batch.status(workspace.workspaceId,batchId);
    assert.equal(state,cancel ? 'cancelled' : 'completed');
    assert.deepEqual(items.map(i => i.state),Array(2).fill(cancel ? 'cancelled' : 'succeeded'));
    const jobs = traces(diagnostics);
    assert.equal(jobs.length,2);
    for (const job of jobs) {
      checkTrace(job.rows,cancel ? 'CANCELLED' : null);
      const reached = job.rows.filter(r => r.event === 'reached').map(r => r.phase);
      const expected = cancel ? (job.job === preparingJob ? ['prepare','prepared','cleaned'] : ['prepare']) : phases;
      assert.deepEqual(reached,expected);
    }
    const caseRoot = join(internal,workspace.workspaceId);
    if (!cancel) {
      for (const item of items) {
        const route = readJson(join(caseRoot,'02_解析中间产物',item.route.routeJobId,'route.json'));
        const document = documents.find(d => d.materialId === item.materialId);
        assert.equal(route.sourceSha256,document.sha256);
        assert.deepEqual([route.finalEngine,route.artifact.output],['markitdown','document.md']);
        const markdown = readFileSync(join(caseRoot,'02_解析中间产物',route.artifact.jobId,'document.md'));
        assert.ok(markdown.length > 0);
        assert.deepEqual([sha(markdown),markdown.length],[route.artifact.sha256,route.artifact.bytes]);
        assert.ok(jobs.some(job => job.job === route.artifact.jobId));
      }
    }
    assert.equal(batch.requiresRecovery,false);
    assert.deepEqual(readdirSync(journal),[]);
    assert.equal(readdirSync(join(caseRoot,'04_审计与恢复')).filter(s => s.startsWith('.path-lease')).length,0);
    await store.open(workspace.workspaceId);
    return {state,states:items.map(i => i.state),batchMs,attemptMs:items.map(i => i.route.attempts[0].durationMs),
      ...(cancel ? {closeMs,closeBarrier:{nativeJournals:1,jobsStillPreparing:2}} : {outputHashesVerified:2}),
      traces:jobs.map(job => job.rows),remainingJournals:0,remainingLeases:0,reopened:true};
  } finally { await batch.close(); }
}

const converted = await runPair(false), closed = await runPair(true);
for (const pin of candidate.pins) pinned(pin.path);
console.log(JSON.stringify({id:candidate.id,productCommit:candidate.productCommit,archiveSha256:candidate.sha256,
  manifestSha256:candidate.payloadManifestSha256,chunk,chunkSha256:sha(bundle),packagedElectron:process.versions.electron,
  inputSha256:inputs.map(([,digest]) => digest),converted,closed,vmActions:0}));

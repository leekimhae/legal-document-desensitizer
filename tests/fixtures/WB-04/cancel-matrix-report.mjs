import { readFile } from 'node:fs/promises';
const contract = JSON.parse(await readFile('contracts/publish/atomic-release-v1.json', 'utf8'));
const digest = 'a'.repeat(64), id = '11111111-2222-4333-8444-555555555555';
const oldId = '99999999-2222-4333-8444-555555555555';
const current = (releaseId) => ({ releaseId, manifestSha256: digest });
const relation = previousReleaseId => ({manifestSha256:digest,previousReleaseId});
const events = () => [{ event: 'started', pid: 101 }, { event: 'exited', treeReaped: true },
  { event: 'cleaned', runtimeAclRemoved: true, profileDeleted: true }];
function makeRow(index, firstPublication = false, candidateId = id, baseline) {
  const prior = baseline?.pointer.releaseId ?? (firstPublication ? null : oldId);
  const priorVersions = baseline?.versions ?? (firstPublication ? {} : { [oldId]: digest });
  const priorRelations = baseline?.publishedRelations ?? (firstPublication ? {} : { [oldId]: relation(null) });
  const facts = { publishedRelations: { ...priorRelations, ...(index === 7 ? { [candidateId]: relation(prior) } : {}) },
    pointerSha256: digest, pointer: current(index < 5 ? prior : candidateId),
    versions: { ...priorVersions, ...(index < 3 ? {} : { [candidateId]: digest }) },
    stagingCount: index < 3 ? 1 : 0, nativeJournalCount: 0, caseLeaseAbsent: true, derivedPackageCount: 0 };
  return { index, checkpoint: contract.checkpoints[index], releaseId: candidateId, cancelPid: 100,
    workspaceId: firstPublication ? (index === 3 ? '33333333-2222-4333-8444-555555555555' : '44444444-2222-4333-8444-555555555555') : oldId,
    before: { ...structuredClone(facts), publishedRelations: priorRelations, pointer: current(prior), versions: priorVersions }, after: structuredClone(facts),
    response: { ok: false, error: { code: 'ISOLATION_REQUIRED' } },
    ...(index < 7 ? { interruptionGate: { code: 'IDEMPOTENCY_INDETERMINATE',
      before: digest, after: digest, nativeJobsStarted: 0 } } : {}),
    job: { jobId: candidateId, triggered: 1, stages: contract.checkpoints.slice(0, index + 1), events: events() },
    restart: { pid: 200, before: digest, after: digest, facts: structuredClone(facts),
      status: { current: index < 5 ? (prior ? current(prior) : null) : current(candidateId), unclaimed: index >= 3 && index < 5 ? [candidateId] : [] } },
    discard: { before: structuredClone(facts), after: { ...structuredClone(facts), stagingCount: 0,
      publishedRelations: { ...priorRelations, ...(index >= 5 ? { [candidateId]: relation(prior) } : {}) } },
      response: { ok: true, result: { pointerRepaired: false,
        actions: index === 5 || index === 6 ? [`recorded-publication:${candidateId}`] : ['nothing-to-do'] } } },
    ...(firstPublication ? { discardedRestart: { pid: 300, before: digest, after: digest,
      facts: { ...structuredClone(facts), stagingCount: 0 }, status: { current: null, unclaimed: [candidateId] } } } : {}) };
}
function orderedRows() {
  const rows=[];
  for(let index=0;index<8;index++) {
    const candidate=index===5?id:`${String(index+1).padStart(8,'0')}-2222-4333-8444-555555555555`;
    rows.push(makeRow(index,false,candidate,index===0?undefined:rows[index-1].discard.after));
  }
  return rows;
}
const good = () => ({ status: 'passed', failure: null, runId: id, engineContract: contract,
  compiledSha256: digest,
  sourceHashes: { product: digest, 'desktop/electron/case/region-artifact-store.ts': digest,
    'desktop/electron/workspace/recovery-io.ts': digest },
  sourceHashesAfter: { product: digest, 'desktop/electron/case/region-artifact-store.ts': digest,
    'desktop/electron/workspace/recovery-io.ts': digest },
  runtime: { originalWorkerSha256: digest, pausedWorkerSha256: 'b'.repeat(64) },
  cleanup: { absent: true, nativeJournalCount: 0, caseLeaseCount: 0 },
  phases: ['prepare-first-3', 'first-cancel-3', 'first-observe-3', 'first-discarded-restart-3',
    'prepare-first-4', 'first-cancel-4', 'first-observe-4', 'first-discarded-restart-4', 'prepare', 'seed',
    ...contract.checkpoints.flatMap((_, index) => [`cancel-${index}`, `observe-${index}`])]
    .map((phase) => ({ phase, pid: phase === 'seed' ? 50 : phase.includes('discarded') ? 300
      : phase.includes('observe') ? 200 : phase.includes('cancel') ? 100 : 400,
    exitCode: 0, signal: null, timedOut: false, reviewedCasePrepared: true })),
  seed: { runId: id, workspaceId: oldId, pid: 50, confirmed: { ok: true },
    planned: { ok: true, result: { releaseId: oldId, publishable: true } },
    response: { ok: true, result: { current: current(oldId) } },
    statusAnswer: { ok: true, result: { current: current(oldId) } },
    facts: { publishedRelations: { [oldId]: relation(null) }, pointerSha256: digest, pointer: current(oldId), versions: { [oldId]: digest },
      stagingCount: 0, nativeJournalCount: 0, caseLeaseAbsent: true, derivedPackageCount: 0 },
    job: { jobId: oldId, triggered: 0, stages: contract.checkpoints, events: events() } },
  firstPublicationRows: [makeRow(3, true), makeRow(4, true)],
  rows: orderedRows() });


export { contract, digest, id, oldId, current, good };

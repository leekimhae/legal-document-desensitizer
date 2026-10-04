const sha = /^[a-f0-9]{64}$/u, uuid = /^[a-f0-9-]{36}$/u;
const mapEqual = (a, b) => a && b && JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
const originalVersionsPreserved = (before, after) => before && after &&
  Object.entries(before).every(([id, digest]) => sha.test(digest) && after[id] === digest);
const nativeReclaimed = (job) => job?.events?.some(e => e.event === 'started' && Number.isInteger(e.pid) && e.pid > 0) &&
  job.events.some(e => e.event === 'exited' && e.treeReaped === true) &&
  job.events.some(e => e.event === 'cleaned' && e.runtimeAclRemoved === true && e.profileDeleted === true);
const cleanFacts = (facts) => facts?.nativeJournalCount === 0 && facts.caseLeaseAbsent === true &&
  facts.derivedPackageCount === 0;
const usableCurrent = (facts) => uuid.test(facts?.pointer?.releaseId ?? '') &&
  sha.test(facts.pointer.manifestSha256 ?? '') && sha.test(facts.versions?.[facts.pointer.releaseId] ?? '');
const validRelations = relations => relations && typeof relations === 'object' && !Array.isArray(relations) &&
  Object.entries(relations).every(([id, relation]) => uuid.test(id) && relation &&
    Object.keys(relation).sort().join(',') === 'manifestSha256,previousReleaseId' &&
    sha.test(relation.manifestSha256) && (relation.previousReleaseId === null || uuid.test(relation.previousReleaseId)));
const relationsPreserved = (before, after) => validRelations(before) && validRelations(after) &&
  Object.entries(before).every(([id, relation]) => JSON.stringify(after[id]) === JSON.stringify(relation));
export function cancelMatrixOutcome(report) {
  const fail = (message) => ({ ok: false, message });
  const checkpoints = report?.engineContract?.checkpoints;
  if (report?.status !== 'passed' || report.failure != null || !Array.isArray(checkpoints) ||
      checkpoints.length !== 8 || new Set(checkpoints).size !== 8 || report.rows?.length !== 8 ||
      report.rows.some((row, index) => row?.index !== index))
    return fail('eight engine-defined checkpoints did not complete');
  const phaseNames = ['prepare-first-3', 'first-cancel-3', 'first-observe-3', 'first-discarded-restart-3',
    'prepare-first-4', 'first-cancel-4', 'first-observe-4', 'first-discarded-restart-4', 'prepare', 'seed',
    ...checkpoints.flatMap((_, index) => [`cancel-${index}`, `observe-${index}`])];
  if (JSON.stringify(report.phases?.map(p => p.phase)) !== JSON.stringify(phaseNames) ||
      report.phases.filter(p => p.phase.startsWith('prepare')).some(p => p.reviewedCasePrepared !== true) ||
      report.phases.some((phase) => phase.exitCode !== 0 || phase.signal !== null || phase.timedOut !== false))
    return fail('preparation, cancellation or restart process incomplete');
  const seed = report.seed, seedId = seed?.facts?.pointer?.releaseId;
  if (!seed || seed.runId !== report.runId || !uuid.test(seed.workspaceId) ||
      seed.pid !== report.phases.find(p => p.phase === 'seed').pid || !Number.isInteger(seed.pid) || seed.pid < 1 ||
      seed.confirmed?.ok !== true || seed.planned?.ok !== true || seed.planned.result?.publishable !== true ||
      seed.planned.result.releaseId !== seedId || seed.response?.ok !== true || seed.statusAnswer?.ok !== true ||
      seed.response.result?.current?.releaseId !== seedId || seed.statusAnswer.result?.current?.releaseId !== seedId ||
      seed.response.result.current.manifestSha256 !== seed.facts.pointer.manifestSha256 ||
      seed.statusAnswer.result.current.manifestSha256 !== seed.facts.pointer.manifestSha256 ||
      !usableCurrent(seed.facts) || !cleanFacts(seed.facts) || seed.facts.stagingCount !== 0 ||
      !validRelations(seed.facts.publishedRelations) ||
      seed.facts.publishedRelations[seedId]?.manifestSha256 !== seed.facts.pointer.manifestSha256 ||
      !uuid.test(seed.job?.jobId ?? '') || seed.job.triggered !== 0 || !nativeReclaimed(seed.job) ||
      JSON.stringify(seed.job.stages) !== JSON.stringify(checkpoints))
    return fail('real baseline publication or native cleanup incomplete');
  const firstRows = report.firstPublicationRows;
  if (firstRows?.length !== 2 || firstRows[0].index !== 3 || firstRows[1].index !== 4 ||
      firstRows[0].workspaceId === firstRows[1].workspaceId || firstRows.some(r => r.workspaceId === seed.workspaceId))
    return fail('independent first-publication checkpoints incomplete');
  for (const [row, firstPublication] of [...report.rows.map(row => [row, false]), ...firstRows.map(row => [row, true])]) {
    const index = row.index, id = row.releaseId;
    const prefix = firstPublication ? 'first-' : '';
    if (row.cancelPid !== report.phases.find(p => p.phase === `${prefix}cancel-${index}`)?.pid ||
        row.restart?.pid !== report.phases.find(p => p.phase === `${prefix}observe-${index}`)?.pid)
      return fail(`${index + 1}: row did not bind the actual child processes`);
    if (firstPublication) {
      if (!uuid.test(row.workspaceId) || row.before?.pointer?.releaseId !== null ||
          !row.before.versions || Object.keys(row.before.versions).length !== 0 ||
          Object.keys(row.after?.versions ?? {}).length !== 1 ||
          row.restart?.status?.current !== null || row.restart.facts.pointer?.releaseId !== null)
        return fail(`${index + 1}: first-publication case was not empty or startup adopted its only candidate`);
    } else if (row.workspaceId !== seed.workspaceId || !usableCurrent(row.before) ||
        !originalVersionsPreserved(seed.facts.versions, row.before.versions) ||
        index < 5 && (row.restart?.status?.current?.releaseId !== row.before.pointer.releaseId ||
          row.restart.status.current.manifestSha256 !== row.before.pointer.manifestSha256))
      return fail(`${index + 1}: existing usable publication baseline missing or lost`);
    if (row.index !== index || row.checkpoint !== checkpoints[index] || !uuid.test(id) ||
        !uuid.test(row.job?.jobId) || row.job.triggered !== 1 ||
        JSON.stringify(row.job.stages) !== JSON.stringify(checkpoints.slice(0, index + 1)))
      return fail(`${index + 1}: cancellation did not stop at the actual checkpoint`);
    if (!nativeReclaimed(row.job))
      return fail(`${index + 1}: native tree, runtime permissions or profile not reclaimed`);
    if (index < 7 && (row.interruptionGate?.code !== 'IDEMPOTENCY_INDETERMINATE' ||
        !sha.test(row.interruptionGate.before) ||
        row.interruptionGate.before !== row.interruptionGate.after ||
        row.interruptionGate.nativeJobsStarted !== 0))
      return fail(`${index + 1}: unresolved intent did not block a new writer without publication changes`);
    for (const facts of [row.after, row.restart?.facts, row.discard?.after]) {
      if (!cleanFacts(facts))
        return fail(`${index + 1}: native or case recovery remains`);
    }
    if (!firstPublication) {
      const baseline = index === 0 ? seed.facts : report.rows[index - 1]?.discard?.after;
      if (!mapEqual(baseline?.publishedRelations, row.before?.publishedRelations) ||
          !mapEqual(baseline?.versions, row.before?.versions) ||
          baseline?.pointerSha256 !== row.before?.pointerSha256 ||
          !relationsPreserved(seed.facts.publishedRelations, row.before?.publishedRelations))
        return fail(`${index + 1}: prior completed case history/versions were lost between child processes`);
    }
    if (!originalVersionsPreserved(row.before?.versions, row.after?.versions) ||
        !mapEqual(row.after.versions, row.restart.facts.versions) ||
        !mapEqual(row.restart.facts.versions, row.discard?.before?.versions) ||
        !mapEqual(row.discard?.before?.versions, row.discard.after.versions))
      return fail(`${index + 1}: an existing version changed or disappeared`);
    if (!relationsPreserved(row.before?.publishedRelations, row.after?.publishedRelations) ||
        !mapEqual(row.after.publishedRelations, row.restart.facts.publishedRelations) ||
        !mapEqual(row.restart.facts.publishedRelations, row.discard.before.publishedRelations) ||
        !relationsPreserved(row.discard.before.publishedRelations, row.discard.after.publishedRelations))
      return fail(`${index + 1}: published history disappeared or changed during restart/cleanup`);
    const historyBefore = row.discard.before.publishedRelations;
    const historyAfter = row.discard.after.publishedRelations;
    const recorded = row.discard.response?.result?.actions?.filter(action => action.startsWith('recorded-publication:'));
    if (!Array.isArray(recorded)) return fail(`${index + 1}: history action receipt is missing`);
    if (index < 5) {
      if (historyAfter[id] || !mapEqual(historyBefore, historyAfter) || recorded.length !== 0)
        return fail(`${index + 1}: an unapplied candidate became published history`);
    } else {
      const relation = historyAfter[id];
      if (relation?.manifestSha256 !== row.discard.after.pointer.manifestSha256 ||
          relation.previousReleaseId !== row.before.pointer.releaseId ||
          Object.keys(historyAfter).some(key => key !== id && !historyBefore[key]) ||
          (historyBefore[id] ? recorded.length !== 0 : recorded.length !== 1 || recorded[0] !== `recorded-publication:${id}`))
        return fail(`${index + 1}: applied publication lost its actual digest/predecessor or bookkeeping receipt`);
    }
    const code = row.response?.ok === false ? row.response.error?.code : null;
    const current = row.restart.status?.current?.releaseId ?? null;
    if (!sha.test(row.restart.before) || row.restart.before !== row.restart.after ||
        row.cancelPid === row.restart.pid || current !== row.restart.facts.pointer?.releaseId ||
        row.after.pointerSha256 !== row.restart.facts.pointerSha256)
      return fail(`${index + 1}: fresh startup altered evidence or disagreed with the pointer`);
    if (index < 3) {
      if (row.after.versions[id] || row.after.pointerSha256 !== row.before.pointerSha256 ||
          !['CANCELLED', 'ISOLATION_REQUIRED'].includes(code) ||
          code === 'CANCELLED' && row.after.stagingCount !== 0 ||
          code === 'ISOLATION_REQUIRED' && row.after.stagingCount < 1)
        return fail(`${index + 1}: cancellation was acknowledged without verified staging cleanup`);
    } else if (index < 5) {
      if (code !== 'ISOLATION_REQUIRED' || !sha.test(row.after.versions[id]) || current === id ||
          row.after.pointerSha256 !== row.before.pointerSha256 ||
          !row.restart.status.unclaimed?.includes(id))
        return fail(`${index + 1}: formed, unswitched version was concealed or cancelled`);
    } else if (current !== id || !sha.test(row.after.versions[id]) || code === 'CANCELLED' ||
        !(code === 'ISOLATION_REQUIRED' || row.response?.ok === true && row.response.result?.current?.releaseId === id))
      return fail(`${index + 1}: committed publication was misreported as cancelled`);
    if (row.discard.response?.ok !== true || row.discard.response.result?.pointerRepaired !== false ||
        row.discard.after.stagingCount !== 0 ||
        row.discard.before.pointerSha256 !== row.discard.after.pointerSha256)
      return fail(`${index + 1}: explicit discard changed the pointer or failed staging cleanup`);
    if (firstPublication) {
      const again = row.discardedRestart;
      if (!again || again.pid !== report.phases.find(p => p.phase === `first-discarded-restart-${index}`)?.pid ||
          again.pid === row.cancelPid || again.pid === row.restart.pid || !sha.test(again.before) ||
          again.before !== again.after || again.status?.current !== null || again.facts?.pointer?.releaseId !== null ||
          !again.status.unclaimed?.includes(id) || !cleanFacts(again.facts) || again.facts.stagingCount !== 0 ||
          again.facts.pointerSha256 !== row.discard.after.pointerSha256 ||
          !mapEqual(again.facts.publishedRelations, row.discard.after.publishedRelations) ||
          !mapEqual(again.facts.versions, row.discard.after.versions))
        return fail(`${index + 1}: fresh post-discard startup adopted or changed the sole candidate`);
    }
  }
  if (report.cleanup?.caseLeaseCount !== 0) return fail('Incomplete case permission recovery; preserve the acceptance tree');
  if (report.cleanup?.absent !== true || report.cleanup.nativeJournalCount !== 0 ||
      !sha.test(report.runtime?.originalWorkerSha256) || !sha.test(report.runtime?.pausedWorkerSha256) ||
      report.runtime.originalWorkerSha256 === report.runtime.pausedWorkerSha256 ||
      !sha.test(report.compiledSha256) || !report.sourceHashes || !report.sourceHashesAfter ||
      !sha.test(report.sourceHashes['desktop/electron/case/region-artifact-store.ts'] ?? '') ||
      !sha.test(report.sourceHashes['desktop/electron/workspace/recovery-io.ts'] ?? '') ||
      !mapEqual(report.sourceHashes, report.sourceHashesAfter)) return fail('cleanup or source binding incomplete');
  return { ok: true, message: '' };
}

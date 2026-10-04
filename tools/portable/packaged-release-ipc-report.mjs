const sha = /^[a-f0-9]{64}$/u;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
const lastAttempt = (route) => Array.isArray(route?.attempts) ? route.attempts.at(-1) : null;

/** Prove business completion before a first-session receipt can authorize publication. */
export function packagedFirstOutcome(first, fixture, sourceHashes) {
  const fail = (message) => ({ ok: false, message });
  if (first?.name !== 'first' || !Number.isInteger(first.pid) || first.pid <= 0
    || first.exitCode !== 0 || first.signal != null || first.timedOut !== false
    || first.abandoned !== false || first.launchError !== null)
    return fail('first import/OCR application process did not exit cleanly');
  const initial = first.transcript;
  if (initial?.identityMatchesPackage !== true || initial.phase !== 'completed' || !initial.workspaceId
    || !Array.isArray(initial.imported) || initial.imported.length !== 1
    || !Array.isArray(initial.routes) || initial.routes.length !== initial.imported.length)
    return fail('real first import/OCR continuity missing');
  if (fixture?.source !== 'tests/fixtures/WB-04/synthetic-small-scan.pdf'
    || !sha.test(fixture.sha256 ?? '') || !Number.isInteger(fixture.bytes) || fixture.bytes <= 0
    || fixture.pages !== 2 || sourceHashes?.[fixture.source] !== fixture.sha256)
    return fail('positive import fixture is not bound to the two-page scan');
  const steps = Array.isArray(initial.steps) ? initial.steps : [];
  const importSteps = steps.filter((step) => step?.step === 'import-files');
  const documents = importSteps?.[0]?.response?.imports?.documents;
  if (importSteps?.length !== 1 || importSteps[0].ok !== true || importSteps[0].response?.ok !== true
    || !Array.isArray(documents) || documents.length !== initial.imported.length)
    return fail('actual import IPC receipt is absent or failed');
  const imported = documents[0], summaryImport = initial.imported[0];
  if (!imported?.materialId || imported.materialId !== summaryImport?.materialId
    || imported.sha256 !== fixture.sha256 || imported.bytes !== fixture.bytes
    || summaryImport.sha256 !== imported.sha256 || summaryImport.bytes !== imported.bytes)
    return fail('actual imported positive fixture differs from bound scan');
  const routeSteps = steps.filter((step) => step?.step === 'route-material');
  if (routeSteps?.length !== documents.length) return fail('actual routes do not cover every imported fixture');
  for (let index = 0; index < routeSteps.length; index += 1) {
    const step = routeSteps[index], actual = step.response?.route, summary = initial.routes[index];
    const attempt = lastAttempt(actual);
    if (step.ok !== true || step.response?.ok !== true || actual?.status !== 'succeeded'
      || actual.finalEngine !== 'mineru' || actual.errorCode != null
      || attempt?.engine !== 'mineru' || attempt.status !== 'succeeded'
      || !uuid.test(attempt.jobId ?? '') || attempt.errorCode != null) {
      const code = actual?.errorCode ?? step.response?.error?.code ?? step.error?.code ?? attempt?.errorCode ?? 'none';
      return fail(`first route ${actual?.materialId ?? imported.materialId}: status=${actual?.status ?? 'missing'}, `
        + `finalEngine=${actual?.finalEngine ?? 'none'}, jobId=${attempt?.jobId ?? 'none'}, errorCode=${code}`);
    }
    if (actual.workspaceId !== initial.workspaceId || actual.materialId !== documents[index].materialId
      || summary?.materialId !== actual.materialId || summary.status !== actual.status
      || summary.finalEngine !== actual.finalEngine || lastAttempt(summary)?.jobId !== attempt.jobId)
      return fail('actual MinerU route differs from the imported case or route summary');
    const quality = actual.quality;
    if (quality?.pageCount !== fixture.pages || !Array.isArray(quality.pages) || quality.pages.length !== fixture.pages
      || quality.pages.some((page, pageIndex) => page?.page !== pageIndex + 1)
      || summary.quality?.pageCount !== quality.pageCount || summary.quality.pagesScored !== quality.pages.length)
      return fail('actual MinerU OCR quality did not measure both fixture pages');
  }
  return { ok: true, message: 'actual imported fixture and two-page MinerU route verified' };
}

export function packagedReleaseOutcome(report) {
  const fail = (message) => ({ ok: false, message });
  if (report?.status !== 'passed' || report.ipcConnected !== true
    || !/^[a-f0-9]{64}$/u.test(report.archive?.sha256 ?? '')
    || report.archive.sha256After !== report.archive.sha256) return fail('journey or archive evidence incomplete');
  if (!Object.keys(report.sourceHashes ?? {}).length
    || !/^[a-f0-9]{64}$/u.test(report.sourceHashes['desktop/electron/case/region-artifact-store.ts'] ?? '')
    || !/^[a-f0-9]{64}$/u.test(report.sourceHashes['desktop/electron/workspace/recovery-io.ts'] ?? '')
    || JSON.stringify(report.sourceHashes) !== JSON.stringify(report.sourceHashesAfter)) return fail('source binding drift');
  const bindings = Object.values(report.packageBindings ?? {});
  if (!bindings.length || bindings.some((item) => !/^[a-f0-9]{64}$/u.test(item.packaged ?? '')
    || item.packaged !== item.current)) return fail('delivered code differs from current build');
  if (report.phases?.length !== 3 || new Set(report.phases.map((p) => p.pid)).size !== 3
    || report.phases.some((p) => !Number.isInteger(p.pid) || p.pid <= 0
      || p.exitCode !== 0 || p.timedOut || p.abandoned !== false || p.launchError !== null))
    return fail('three clean independent application processes required');
  const [first, publish, restart] = report.phases;
  if (first.name !== 'first' || publish.name !== 'publish' || restart.name !== 'restart') return fail('phase order changed');
  const firstVerdict = packagedFirstOutcome(first, report.fixture, report.sourceHashes);
  if (!firstVerdict.ok) return firstVerdict;
  const initial = first.transcript;
  const pageCount = initial.routes[0].quality?.pageCount;
  if (publish.transcript?.safePageCount !== pageCount
    || JSON.stringify(publish.transcript?.safePagesDisplayed) !== JSON.stringify(Array.from({ length: pageCount }, (_, index) => index + 1)))
    return fail('not every real OCR page was safely displayed');
  for (const phase of [publish, restart]) {
    const t = phase.transcript;
    if (t?.status !== 'passed' || t.identity?.matches !== true || t.directEngineInvocation !== false
      || !bindings.some((item) => item.packaged === t.packageEntry?.sha256)) return fail('delivered application entry was not proved');
    if (t.workspaceId !== initial.workspaceId || !initial.workspaceId
      || JSON.stringify(t.materialIds) !== JSON.stringify(initial.imported.map((item) => item.materialId)))
      return fail('review/publication/restart changed case or imported material');
    if (!t.publicationCurrent?.releaseId || t.checks?.currentVersionDisplayed !== true
      || t.publicationPage?.hash !== '#publish'
      || !t.publicationPage?.visibleText?.includes(`当前版本：${t.publicationCurrent.releaseId}`))
      return fail('delivered publication page did not display its current version');
  }
  if (JSON.stringify(publish.transcript.publicationCurrent) !== JSON.stringify(restart.transcript.publicationCurrent))
    return fail('visible publication changed after restart');
  for (const key of ['openedSameCase', 'realOcrReviewed', 'safePagesDisplayed', 'ready', 'publishedThroughIpc'])
    if (publish.transcript.checks?.[key] !== true) return fail(`publish missing ${key}`);
  for (const key of ['openedSameCase', 'persistedPublication', 'isolatedMaterialRead', 'revokedLeaseRefused'])
    if (restart.transcript.checks?.[key] !== true) return fail(`restart missing ${key}`);
  for (const action of ['scan.run', 'resolve.run', 'review.decide', 'review.confirm-preview', 'release.plan', 'release.publish'])
    if (!publish.transcript.steps.some((s) => s.action === action && s.response?.ok === true
      && s.channel === (action.startsWith('release.') ? 'caseRelease' : 'caseActions'))) return fail(`missing delivered IPC ${action}`);
  for (const action of ['release.status', 'access.grant', 'access.read', 'access.revoke'])
    if (!restart.transcript.steps.some((s) => s.channel === 'caseRelease' && s.action === action
      && s.response?.ok === true)) return fail(`missing delivered IPC ${action}`);
  if (!restart.transcript.steps.some((s) => s.channel === 'caseRelease' && s.action === 'access.read'
    && s.response?.ok === false && s.response.error?.code === 'PATH_REVOKED')) return fail('revoked lease refusal absent');
  if (report.cleanup?.absent !== true || report.cleanup.nativeJournalCount !== 0
    || report.cleanup.caseLeaseCount !== 0) return fail('cleanup is incomplete');
  return { ok: true, message: 'delivered import/OCR/review/publication/restart/access IPC and cleanup verified' };
}

import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { packagedReleaseUiOutcome, requiredUiSources, UI_CONFIRM_MESSAGE } from '../../tools/portable/packaged-release-ui-report.mjs';

const digest = 'b'.repeat(64), fixtureDigest = 'c'.repeat(64);
const releaseId = '11111111-2222-4333-8444-555555555555';
const materialId = '22222222-2222-4333-8444-555555555555';
const documentId = '22eb3a58-3889-4407-be35-b679cd59d307';
const grantId = '33333333-2222-4333-8444-555555555555';
const jobId = '44444444-2222-4333-8444-555555555555';
const fixtureSource = 'tests/fixtures/WB-04/synthetic-small-scan.pdf';
const channels = { caseActions: 'case-redactor:case:v1', caseRelease: 'case-redactor:release:v1', caseWorkspace: 'case-redactor:workspace:v1' };
const path = `versions/${releaseId}/documents/${documentId}.md`;
const current = { releaseId, manifestSha256: digest };
const image = Buffer.from('synthetic safe page');
const imageDigest = createHash('sha256').update(image).digest('hex');
const previewDigest = createHash('sha256').update(JSON.stringify({ contextDigest: digest, preview: { text: 'synthetic preview' } })).digest('hex');
const sourceHashes = Object.fromEntries(requiredUiSources.map((name) => [name, name === fixtureSource ? fixtureDigest : digest]));
sourceHashes['desktop/electron/case/region-artifact-store.ts'] = digest;
sourceHashes['desktop/electron/workspace/recovery-io.ts'] = digest;
sourceHashes['desktop/renderer/src/WorkspacePanel.tsx'] = digest;
const bindingNames = ['out/main/index.js', 'out/preload/index.js', 'out/renderer/index.html', 'out/native/SidecarHost.exe', 'out/native/PathBroker.exe',
  'out/native/MineruHost.exe', 'python-core/desensitizer_core/sidecar_worker.py',
  'python-core/desensitizer_core/publish/atomic_release.py', 'python-core/desensitizer_core/publish/agent_access.py'];

test('actual UI refuses bounded recovery IO omitted from both snapshots', () => {
  const report = sample(); assert.equal(packagedReleaseUiOutcome(report).ok, true);
  delete report.sourceHashes['desktop/electron/workspace/recovery-io.ts'];
  delete report.sourceHashesAfter['desktop/electron/workspace/recovery-io.ts'];
  assert.equal(packagedReleaseUiOutcome(report).ok, false);
});
test('actual UI refuses a region artifact source omitted from both snapshots', () => {
  const report = sample(); assert.equal(packagedReleaseUiOutcome(report).ok, true);
  delete report.sourceHashes['desktop/electron/case/region-artifact-store.ts'];
  delete report.sourceHashesAfter['desktop/electron/case/region-artifact-store.ts'];
  assert.equal(packagedReleaseUiOutcome(report).ok, false);
});

function sample() {
  const report = { runId: jobId, status: 'passed', ipcConnected: true, uiConnected: true, archive: { sha256: digest, sha256After: digest },
    fixture: { source: fixtureSource, sha256: fixtureDigest, bytes: 123, pages: 2 },
    sourceHashes: { ...sourceHashes }, sourceHashesAfter: { ...sourceHashes },
    packageBindings: Object.fromEntries(bindingNames.map((name) => [name, { packaged: digest, current: digest }])),
    phases: [], cleanup: { path: join(tmpdir(), 'wb04a-packaged-ui-test'), absent: true, nativeJournalCount: 0, caseLeaseCount: 0 } };
  const imported = [{ materialId, sha256: fixtureDigest, bytes: 123 }];
  const route = { workspaceId: 'case-1', materialId, status: 'succeeded', finalEngine: 'mineru',
    attempts: [{ engine: 'mineru', status: 'succeeded', jobId }], quality: { pageCount: 2, pages: [{ page: 1 }, { page: 2 }] } };
  report.phases.push({ name: 'first', pid: 1, exitCode: 0, signal: null, timedOut: false, abandoned: false, launchError: null,
    transcript: { identityMatchesPackage: true, phase: 'completed', workspaceId: 'case-1', imported,
      routes: [{ ...route, quality: { pageCount: 2, pagesScored: 2 } }],
      steps: [{ step: 'import-files', ok: true, response: { ok: true, imports: { documents: structuredClone(imported) } } },
        { step: 'route-material', ok: true, response: { ok: true, route } }] } });
  let requestSerial = 0;
  function transcript(phase) {
    return { session: phase, pid: phase === 'publish' ? 2 : 3, status: 'passed', identity: { matches: true }, workspaceId: 'case-1', materialIds: [materialId], directEngineInvocation: false,
      packageEntry: { sha256: digest }, publicationCurrent: { ...current },
      publicationPage: { hash: '#publish', visibleText: `当前版本：${releaseId}` },
      ipcObservation: { mode: 'transparent-main-handler', forwardedUnchanged: true, recordedRealResponses: true,
        registeredChannels: Object.values(channels) },
      controls: [], steps: [], dialogs: [], dom: {},
      checks: phase === 'publish' ? { openedSameCase: true, realOcrReviewed: true, safePagesDisplayed: true, ready: true,
        publishedThroughIpc: true, currentVersionDisplayed: true } : { openedSameCase: true, persistedPublication: true,
        isolatedMaterialRead: true, revokedLeaseRefused: true, currentVersionDisplayed: true } };
  }
  function control(t, id, label, hash = '#publish', kind = 'click', value = undefined) {
    const seq = t.controls.length + 1;
    const selector = hash === '#review' ? '[data-region-plan] button' : '[data-release-panel] button';
    const tag = kind === 'input' ? 'INPUT' : kind === 'change' ? 'SELECT' : 'BUTTON';
    const item = { seq, id, kind, selector, label, value, before: { found: true, enabled: true, hash, tag, label }, after: { hash } };
    t.controls.push(item); return { seq, id, kind, selector };
  }
  function step(t, action, result, origin, extra = {}, channel = action.startsWith('release.') || action.startsWith('access.') ? 'caseRelease' : 'caseActions') {
    const requestId = `${String(++requestSerial).padStart(8, '0')}-2222-4333-8444-555555555555`;
    const item = { channel, ipcChannel: channels[channel], action,
      request: { protocolVersion: 1, requestId, action, ...(channel === 'caseWorkspace' ? {} : { workspaceId: 'case-1' }), ...extra },
      response: { protocolVersion: 1, requestId, ok: true, result }, origin };
    t.steps.push(item); return item;
  }
  const publish = transcript('publish'); publish.safePageCount = 2; publish.safePagesDisplayed = [1, 2];
  for (const action of ['scan.run', 'resolve.run', 'review.decide']) step(publish, action, {}, { kind: 'bridge-preparation', id: action });
  step(publish, 'region.final-plan', { publishable: true, planDigest: digest, contextDigest: digest,
    materials: [{ documentId: materialId, pages: [{ page: 1 }, { page: 2 }] }] },
  control(publish, 'final-region-plan', '重算最终遮挡计划', '#review'));
  step(publish, 'region.render', { planDigest: digest, renderDigest: digest, contextDigest: digest,
    pages: [{ documentId: materialId, page: 1, sha256: imageDigest }, { documentId: materialId, page: 2, sha256: imageDigest }] },
  control(publish, 'safe-render', '生成安全图片', '#review'), { planDigest: digest });
  publish.safePageDisplays = [];
  for (const page of [1, 2]) {
    step(publish, 'region.page', { documentId: materialId, page, renderDigest: digest, sha256: imageDigest,
      image: image.toString('base64'), bytes: image.length }, control(publish, `safe-page-${page}`, `第 ${page} 页`, '#review'),
    { renderDigest: digest, documentId: materialId, page });
    publish.safePageDisplays.push({ documentId: materialId, page, sha256: imageDigest, domSha256: imageDigest, renderDigest: digest,
      hash: '#review', complete: true,
      naturalWidth: 100, naturalHeight: 200 });
  }
  step(publish, 'review.preview', { text: 'synthetic preview' }, control(publish, 'inspect-preview', '核对当前文本预览', '#review'));
  step(publish, 'review.confirm-preview', { previewDigest, contextDigest: digest, renderDigest: digest },
    control(publish, 'confirm-preview', '确认当前文本预览', '#review'), { expectedPreviewDigest: previewDigest, clientToken: jobId });
  step(publish, 'review.readiness', { ready: true, previewDigest, contextDigest: digest, renderDigest: digest, blockers: [] },
    control(publish, 'check-readiness', '复核就绪检查', '#review'), { expectedPreviewDigest: previewDigest });
  const plan = step(publish, 'release.plan', { publishable: true, releaseId, planDigest: digest, blockers: [] },
    control(publish, 'inspect-plan', '检查发布计划'), { expectedPreviewDigest: previewDigest });
  control(publish, 'reviewer', '复核人标识', '#publish', 'input', 'synthetic-reviewer');
  const publishOrigin = control(publish, 'publish', '发布当前计划');
  step(publish, 'release.publish', { current: { ...current }, reached: ['done'] }, publishOrigin,
    { releaseId, planDigest: digest, expectedPreviewDigest: previewDigest, reviewer: 'synthetic-reviewer', clientToken: jobId });
  publish.dialogs.push({ kind: 'native-confirm', message: UI_CONFIRM_MESSAGE, buttons: ['OK', 'Cancel'], response: 0, confirmed: true,
    origin: { ...publishOrigin } });
  publish.dom = { previewConfirmed: { hash: '#review', visibleText: '已记录这版文本预览的人工确认；发布前仍会核验案件变化。' },
    plan: { hash: '#publish', visibleText: `待发布版本 ${plan.response.result.releaseId}；计划摘要` },
    publication: { hash: '#publish', visibleText: `当前版本：${releaseId}` } };
  const restart = transcript('restart');
  step(restart, 'release.status', { current: { ...current }, versions: [releaseId], unclaimed: [], issues: [] },
    control(restart, 'read-status', '读取发布状态'));
  step(restart, 'access.grant', { ...current, grantId, ttlMs: 300000 },
    control(restart, 'grant-access', '授权读取当前版本'), { ttlMs: 300000, clientToken: jobId });
  const listed = step(restart, 'list-imports', {}, control(restart, 'list-materials', '列出已导入材料'), {}, 'caseWorkspace');
  delete listed.response.result; listed.response.workspace = { workspaceId: 'case-1' };
  listed.response.imports = { documents: [{ materialId, name: 'synthetic.pdf' }] };
  control(restart, 'select-material', '选择要读取的内容', '#publish', 'change', path);
  step(restart, 'access.read', { documentId, path: `documents/${documentId}.md`, digest, byteSize: 100,
    heading: 'safe synthetic heading', paragraphs: ['safe synthetic paragraph'] }, control(restart, 'read-access', '读取授权材料'), { grantId, path });
  step(restart, 'access.revoke', { revoked: true }, control(restart, 'revoke-access', '撤销授权'), { grantId, clientToken: jobId });
  const revoked = step(restart, 'access.read', {}, { kind: 'revocation-probe', id: 'revoked-read-probe' }, { grantId, path });
  delete revoked.response.result; revoked.response.ok = false; revoked.response.error = { code: 'PATH_REVOKED' };
  restart.materialRead = { path, documentId, digest, byteSize: 100 };
  restart.dom = { accessGranted: { hash: '#publish', visibleText: `授权版本：${releaseId}` },
    materialRead: { hash: '#publish', visibleText: 'safe synthetic heading\n\nsafe synthetic paragraph', readText: 'safe synthetic heading\n\nsafe synthetic paragraph' },
    revoked: { hash: '#publish', visibleText: '授权已撤销。', readControlPresent: false } };
  for (const [index, t] of [publish, restart].entries()) {
    t.dom.workspacePublication = { panelPresent: true, hash: '#publish',
      badgeText: '工作区已创建', publicationHintText: '发布状态：请在“发布给 Agent”查看',
      workspaceIdText: `工作区编号：${t.workspaceId}`,
      visibleText: `本地工作区工作区已创建合成案件内部区：6 个固定分区发布状态：请在“发布给 Agent”查看配置清单：第 1 版工作区编号：${t.workspaceId}` };
    report.phases.push({ name: index === 0 ? 'publish' : 'restart', pid: index + 2,
      exitCode: 0, signal: null, timedOut: false, abandoned: false, launchError: null, transcript: t });
  }
  return report;
}

const pub = (r) => r.phases[1].transcript;
const restart = (r) => r.phases[2].transcript;
const action = (t, name) => t.steps.find((s) => s.action === name);
const refuse = (mutate) => { const report = sample(); mutate(report); const verdict = packagedReleaseUiOutcome(report); assert.equal(verdict.ok, false, verdict.message); };

test('accepts neutral workspace card evidence for both publication and restart without mutating it', () => {
  const report = sample(), before = structuredClone(report), verdict = packagedReleaseUiOutcome(report);
  assert.equal(verdict.ok, true, verdict.message);
  assert.deepEqual(report, before);
});
test('requires WorkspacePanel source binding in the real UI producer sources', () => {
  assert.ok(requiredUiSources.includes('desktop/renderer/src/WorkspacePanel.tsx'));
  refuse((r) => {
    delete r.sourceHashes['desktop/renderer/src/WorkspacePanel.tsx'];
    delete r.sourceHashesAfter['desktop/renderer/src/WorkspacePanel.tsx'];
  });
});
test('refuses either missing workspace card snapshot or a missing real card', () => {
  for (const phase of [pub, restart]) {
    refuse((r) => { delete phase(r).dom.workspacePublication; });
    refuse((r) => { phase(r).dom.workspacePublication.panelPresent = false; });
  }
});
test('refuses old workspace publication badge or hint and wrong publication route', () => {
  for (const phase of [pub, restart]) for (const mutate of [
    (dom) => { dom.badgeText = '尚未发布'; dom.visibleText += '尚未发布'; },
    (dom) => { dom.publicationHintText = '发布状态：尚未发布'; dom.visibleText += '发布状态：尚未发布'; },
    (dom) => { dom.visibleText += '尚未发布'; },
    (dom) => { dom.hash = '#review'; },
  ]) refuse((r) => { mutate(phase(r).dom.workspacePublication); });
});
test('binds the workspace card identifier to its actual transcript case', () => {
  for (const phase of [pub, restart]) refuse((r) => {
    const dom = phase(r).dom.workspacePublication;
    dom.workspaceIdText = '工作区编号：other-case'; dom.visibleText = dom.visibleText.replace('case-1', 'other-case');
  });
});
test('refuses workspace fields detached from the actual visible card text', () => {
  for (const phase of [pub, restart]) for (const field of ['badgeText', 'publicationHintText', 'workspaceIdText']) {
    refuse((r) => {
      const dom = phase(r).dom.workspacePublication;
      dom.visibleText = dom.visibleText.replace(dom[field], 'unrelated visible field');
    });
    refuse((r) => { delete phase(r).dom.workspacePublication[field]; });
  }
});
test('refuses a bad restart workspace card even when publication card is correct', () => {
  refuse((r) => { restart(r).dom.workspacePublication.publicationHintText = '发布状态：尚未发布'; });
});
test('refuses historical UI payload without workspace evidence while retaining its raw passed status', () => {
  const report = sample();
  delete pub(report).dom.workspacePublication; delete restart(report).dom.workspacePublication;
  delete report.sourceHashes['desktop/renderer/src/WorkspacePanel.tsx'];
  delete report.sourceHashesAfter['desktop/renderer/src/WorkspacePanel.tsx'];
  const before = structuredClone(report);
  assert.equal(packagedReleaseUiOutcome(report).ok, false);
  assert.equal(report.status, 'passed'); assert.deepEqual(report, before);
});

function nullDigestObservation(report) {
  const transcript = pub(report), plan = action(transcript, 'release.plan');
  const requestId = '55555555-2222-4333-8444-555555555555';
  const row = { channel: 'caseActions', ipcChannel: channels.caseActions, action: 'review.readiness',
    origin: { ...plan.origin },
    request: { protocolVersion: 1, requestId, action: 'review.readiness', workspaceId: 'case-1', expectedPreviewDigest: null },
    response: { protocolVersion: 1, requestId, ok: true, result: {
      ready: false, blockers: ['PREVIEW_NOT_CONFIRMED'], previewDigest, contextDigest: digest, renderDigest: digest,
    } } };
  transcript.steps.splice(transcript.steps.indexOf(plan), 0, row);
  return row;
}

test('plan inspection preserves the fail-closed null-digest observation before the bound plan', () => {
  const report = sample(); nullDigestObservation(report);
  const verdict = packagedReleaseUiOutcome(report);
  assert.equal(verdict.ok, true, verdict.message);
});

test('null-digest observations cannot conceal extra blockers, digest drift or unexpected readiness', () => {
  for (const mutate of [
    (row) => { row.response.result.ready = true; row.response.result.blockers = []; },
    (row) => { row.response.result.blockers.push('IMAGE_STALE'); },
    (row) => { row.response.result.previewDigest = 'a'.repeat(64); },
    (row) => { row.response.result.contextDigest = 'a'.repeat(64); },
    (row) => { row.response.result.renderDigest = 'a'.repeat(64); },
    (row) => { row.request.expectedPreviewDigest = 'a'.repeat(64); },
  ]) {
    const report = sample(); mutate(nullDigestObservation(report));
    assert.equal(packagedReleaseUiOutcome(report).ok, false);
  }
});

function bindPublishedDocument(report, documentId) {
  const t = restart(report), fullPath = `versions/${releaseId}/documents/${documentId}.md`;
  t.controls.find((control) => control.id === 'select-material').value = fullPath;
  const read = action(t, 'access.read'); read.request.path = fullPath;
  read.response.result.path = `documents/${documentId}.md`; read.response.result.documentId = documentId;
  Object.assign(t.materialRead, { path: fullPath, documentId });
  t.steps.find((step) => step.origin?.id === 'revoked-read-probe').request.path = fullPath;
}

test('actual material reading uses the version-scoped published document ID', () => {
  const report = sample();
  // Hand-checked WB04a-safe-document-v1 vector for the literal release/import IDs.
  bindPublishedDocument(report, '22eb3a58-3889-4407-be35-b679cd59d307');
  const verdict = packagedReleaseUiOutcome(report);
  assert.equal(verdict.ok, true, verdict.message);
});

test('a document ID from another publication identity cannot satisfy the material read', () => {
  const report = sample(); bindPublishedDocument(report, '99999999-2222-4333-8444-555555555555');
  assert.equal(packagedReleaseUiOutcome(report).ok, false);
});

test('accepts complete actual UI controls, native confirmation, raw IPC pairs and visible material/revocation', () => {
  const report = sample(), before = structuredClone(report), verdict = packagedReleaseUiOutcome(report);
  assert.equal(verdict.ok, true, verdict.message);
  assert.deepEqual(report, before, 'report validation must not mutate raw evidence');
});
test('refuses a bridge-only critical action even with successful summary checks', () => {
  for (const [phase, name] of [['publish', 'review.confirm-preview'], ['publish', 'release.plan'], ['publish', 'release.publish'],
    ['restart', 'release.status'], ['restart', 'access.grant'], ['restart', 'access.read'], ['restart', 'access.revoke'], ['restart', 'list-imports']])
    refuse((r) => { action(phase === 'publish' ? pub(r) : restart(r), name).origin = { kind: 'bridge-preparation', id: name }; });
});
test('requires found enabled matching DOM control facts and observer forwarding evidence', () => {
  for (const mutate of [(r) => { pub(r).controls[0].before.enabled = false; }, (r) => { pub(r).controls[0].before.found = false; },
    (r) => { pub(r).controls[0].before.hash = '#publish'; }, (r) => { pub(r).controls[0].before.tag = 'DIV'; },
    (r) => { pub(r).controls[0].selector = 'fake'; }, (r) => { pub(r).controls[1].seq = pub(r).controls[0].seq; },
    (r) => { pub(r).ipcObservation.forwardedUnchanged = false; }, (r) => { delete restart(r).ipcObservation; },
    (r) => { pub(r).controls[0].before.label = 'invented'; }]) refuse(mutate);
});
test('requires raw request/response identity, case, protocol and real handler channel', () => {
  for (const mutate of [(r) => { action(pub(r), 'release.publish').request.workspaceId = 'other'; },
    (r) => { action(pub(r), 'release.publish').response.requestId = jobId; },
    (r) => { action(pub(r), 'release.publish').request.protocolVersion = 2; },
    (r) => { action(pub(r), 'release.publish').response.protocolVersion = 2; },
    (r) => { action(pub(r), 'release.publish').request.action = 'release.status'; },
    (r) => { action(pub(r), 'release.publish').ipcChannel = 'fake'; }]) refuse(mutate);
});
test('binds preview witness, plan, reviewer input, and current published version', () => {
  for (const mutate of [(r) => { action(pub(r), 'release.plan').request.expectedPreviewDigest = 'e'.repeat(64); },
    (r) => { action(pub(r), 'release.publish').request.planDigest = 'e'.repeat(64); },
    (r) => { action(pub(r), 'release.publish').request.releaseId = grantId; },
    (r) => { pub(r).controls.find((c) => c.id === 'reviewer').value = 'other'; },
    (r) => { pub(r).controls.find((c) => c.id === 'reviewer').kind = 'click'; },
    (r) => { action(pub(r), 'release.publish').response.result.current.manifestSha256 = 'e'.repeat(64); },
    (r) => { action(pub(r), 'release.plan').response.result.publishable = false; },
    (r) => { action(pub(r), 'release.plan').response.result.blockers = ['ISOLATION_REQUIRED']; }]) refuse(mutate);
});
test('requires the actual affirmative native prompt paired to the publication click', () => {
  for (const mutate of [(r) => { pub(r).dialogs = []; }, (r) => { pub(r).dialogs[0].message = 'replacement'; },
    (r) => { pub(r).dialogs[0].response = 1; }, (r) => { pub(r).dialogs[0].confirmed = false; },
    (r) => { pub(r).dialogs[0].origin.seq = 999; }, (r) => { pub(r).dialogs[0].buttons = ['OK']; }]) refuse(mutate);
});
test('requires actual DOM review, plan, publication, grant, material, and revoked states', () => {
  for (const mutate of [(r) => { delete pub(r).dom.previewConfirmed; }, (r) => { pub(r).dom.plan.visibleText = grantId; },
    (r) => { pub(r).dom.publication.visibleText = '尚未发布'; }, (r) => { restart(r).dom.accessGranted.visibleText = grantId; },
    (r) => { restart(r).dom.materialRead.readText = 'invented'; }, (r) => { restart(r).dom.materialRead.visibleText = ''; },
    (r) => { restart(r).dom.revoked.readControlPresent = true; }, (r) => { restart(r).dom.revoked.visibleText = 'pending'; }]) refuse(mutate);
});
test('requires selected imported material and exact same-version grant/raw manifest read binding', () => {
  for (const mutate of [(r) => { action(restart(r), 'access.grant').response.result.releaseId = jobId; },
    (r) => { action(restart(r), 'access.grant').response.result.manifestSha256 = 'e'.repeat(64); },
    (r) => { action(restart(r), 'access.grant').request.ttlMs = 600000; },
    (r) => { restart(r).controls.find((c) => c.id === 'select-material').value = 'current.json'; },
    (r) => { action(restart(r), 'list-imports').response.imports.documents = []; },
    (r) => { action(restart(r), 'access.read').request.grantId = jobId; },
    (r) => { action(restart(r), 'access.read').response.result.documentId = jobId; },
    (r) => { restart(r).materialRead.digest = 'e'.repeat(64); },
    (r) => { restart(r).materialRead.byteSize += 1; }]) refuse(mutate);
});

test('verifies new display envelopes without duplicating aliases or removing genuine repeated headings', () => {
  for (const [headingOrigin, readText] of [
    ['first-paragraph', 'same text\n\nsecond paragraph'],
    ['markdown', 'same text\n\nsame text\n\nsecond paragraph'],
  ]) {
    const report = sample(), t = restart(report), read = action(t, 'access.read');
    const material = { ...read.response.result, heading:'same text', paragraphs:['same text', 'second paragraph'] };
    read.response.result = { material, headingOrigin };
    t.dom.materialRead = { hash:'#publish', visibleText:readText, readText };
    const before = structuredClone(report), verdict = packagedReleaseUiOutcome(report);
    assert.equal(verdict.ok, true, verdict.message);
    assert.deepEqual(report, before, 'historical and current raw receipts remain immutable');
    t.dom.materialRead.readText = 'same text\n\nwrong text';
    assert.equal(packagedReleaseUiOutcome(report).ok, false);
  }
});

test('refuses inconsistent or open display envelopes in actual UI reports', () => {
  for (const patch of [{ headingOrigin:'none' }, { headingOrigin:'invalid' },
    { extra:'private' }, { material:null }]) {
    const report = sample(), read = action(restart(report), 'access.read');
    read.response.result = { material:read.response.result, headingOrigin:'markdown', ...patch };
    assert.equal(packagedReleaseUiOutcome(report).ok, false);
  }
});
test('requires revoke success before an explicitly labeled stale-grant negative probe', () => {
  for (const mutate of [(r) => { action(restart(r), 'access.revoke').response.result.revoked = false; },
    (r) => { restart(r).steps.at(-1).origin.kind = 'bridge-preparation'; },
    (r) => { restart(r).steps.at(-1).request.grantId = jobId; },
    (r) => { restart(r).steps.at(-1).request.path = 'current.json'; },
    (r) => { const t = restart(r); const probe = t.steps.pop(); t.steps.unshift(probe); }]) refuse(mutate);
});
test('requires complete app/native/engine and current UI observer/source bindings', () => {
  for (const name of requiredUiSources) refuse((r) => { delete r.sourceHashes[name]; delete r.sourceHashesAfter[name]; });
  for (const name of bindingNames) refuse((r) => { delete r.packageBindings[name]; });
});
test('retains the actual fresh OCR, all pages, process, archive and cleanup safeguards', () => {
  for (const mutate of [(r) => { r.phases[0].transcript.steps[1].response.route.status = 'failed'; },
    (r) => { pub(r).safePagesDisplayed = [1, 1]; }, (r) => { r.phases[2].signal = 'SIGTERM'; },
    (r) => { r.cleanup.absent = false; }, (r) => { r.cleanup.nativeJournalCount = 1; },
    (r) => { r.archive.sha256After = 'e'.repeat(64); }, (r) => { r.uiConnected = false; },
    (r) => { r.cleanup.path = join(tmpdir(), 'wb04a-packaged-ipc-old'); },
    (r) => { pub(r).session = 'restart'; }, (r) => { restart(r).pid = 99; }]) refuse(mutate);
});
test('requires real final plan, safe render, both loaded page payloads, text preview, and readiness controls', () => {
  for (const mutate of [(r) => { action(pub(r), 'region.final-plan').origin.kind = 'bridge-preparation'; },
    (r) => { action(pub(r), 'region.render').origin.kind = 'bridge-preparation'; },
    (r) => { action(pub(r), 'review.preview').origin.kind = 'bridge-preparation'; },
    (r) => { action(pub(r), 'review.readiness').origin.kind = 'bridge-preparation'; },
    (r) => { action(pub(r), 'region.final-plan').response.result.materials[0].pages.pop(); },
    (r) => { action(pub(r), 'region.render').response.result.pages.pop(); },
    (r) => { pub(r).safePageDisplays[1].page = 1; },
    (r) => { pub(r).safePageDisplays[0].complete = false; },
    (r) => { pub(r).safePageDisplays[0].naturalWidth = 0; },
    (r) => { action(pub(r), 'region.page').response.result.image = 'ZmFrZQ=='; },
    (r) => { action(pub(r), 'review.readiness').response.result.ready = false; },
    (r) => { action(pub(r), 'review.confirm-preview').response.result.renderDigest = 'e'.repeat(64); }]) refuse(mutate);
});
test('accepts repeated real UI status and product readiness helpers while refusing extra bridge successes', () => {
  const report = sample(), t = restart(report);
  const original = action(t, 'release.status'), duplicated = structuredClone(original);
  duplicated.origin.seq = t.controls.length + 1;
  const duplicatedControl = structuredClone(t.controls[0]); duplicatedControl.seq = duplicated.origin.seq;
  t.controls.push(duplicatedControl); t.steps.push(duplicated);
  const helper = structuredClone(action(pub(report), 'review.readiness'));
  helper.origin = structuredClone(action(pub(report), 'release.plan').origin);
  helper.request.expectedPreviewDigest = null;
  helper.response.result.ready = false; helper.response.result.blockers = ['PREVIEW_NOT_CONFIRMED'];
  pub(report).steps.push(helper);
  const imports = structuredClone(action(t, 'list-imports'));
  imports.origin = { id: 'open-case', kind: 'click' }; t.steps.unshift(imports);
  const verdict = packagedReleaseUiOutcome(report); assert.equal(verdict.ok, true, verdict.message);
  for (const name of ['release.plan', 'release.publish', 'review.confirm-preview']) refuse((r) => {
    const extra = structuredClone(action(pub(r), name)); extra.origin = { id: name, kind: 'synthetic-preparation' }; pub(r).steps.push(extra);
  });
});
test('signing status requires its actual enabled signing-tab button, not an extra bridge success',()=>{
  const report=sample(),publish=pub(report),source=action(restart(report),'release.status');
  const row=structuredClone(source),control=structuredClone(restart(report).controls[0]);
  control.seq=publish.controls.length+1;control.id='sign-status';control.selector='[data-release-tab="sign"] button';
  control.label='读取当前版本';control.before.label=control.label;
  row.origin={seq:control.seq,id:control.id,kind:'click',selector:control.selector};
  publish.controls.push(control);publish.steps.push(row);
  const verdict=packagedReleaseUiOutcome(report);assert.equal(verdict.ok,true,verdict.message);
  for(const mutate of [r=>pub(r).controls.at(-1).before.enabled=false,r=>pub(r).controls.at(-1).label='读取发布状态',
    r=>pub(r).steps.at(-1).origin.kind='synthetic-preparation',r=>pub(r).controls.at(-1).selector='button']){
    const changed=structuredClone(report);mutate(changed);assert.equal(packagedReleaseUiOutcome(changed).ok,false);
  }
});

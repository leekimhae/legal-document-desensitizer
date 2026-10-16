import { packagedReleaseOutcome } from './packaged-release-ipc-report.mjs';
import { createHash } from 'node:crypto';
import { basename, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';

export const UI_CONFIRM_MESSAGE = '确认发布当前已复核的安全材料？发布后 Agent 可按授权读取。';
export const requiredUiSources = Object.freeze([
  'tools/portable/run-packaged-release-ui.mjs',
  'tools/portable/journey/release-ui-main.mjs',
  'tools/portable/packaged-release-ui-report.mjs',
  'tools/portable/journey/ui-ipc-observer.mjs',
  'tools/portable/journey/ui-controls.mjs',
  'tools/portable/journey/capture-page.mjs',
  'tools/portable/packaged-release-ipc-report.mjs',
  'tools/portable/journey/main.mjs',
  'tools/portable/journey-process.mjs',
  'tools/portable/archive-identity.mjs',
  'tools/portable/profile.mjs',
  'tools/portable/walk.mjs',
  'desktop/renderer/src/App.tsx',
  'desktop/renderer/src/WorkspacePanel.tsx',
  'desktop/renderer/src/RegionPlanPanel.tsx',
  'desktop/renderer/src/ReleasePanel.tsx',
  'desktop/renderer/src/publication-view.ts',
  'desktop/renderer/src/ImageRegionPanel.tsx',
  'desktop/renderer/src/release.css',
  'desktop/electron/main.ts',
  'desktop/electron/window.ts',
  'desktop/electron/preload.ts',
  'desktop/shared/case-contract.ts',
  'desktop/shared/release-contract.ts',
  'desktop/shared/workspace-contract.ts',
  'desktop/shared/final-region-contract.ts',
  'desktop/shared/region-render-contract.ts',
  'desktop/shared/review-context.ts',
  'desktop/shared/review-readiness-contract.ts',
  'desktop/shared/decision-contract.ts',
  'desktop/electron/case/register.ts',
  'desktop/electron/case/case-controller.ts',
  'desktop/electron/case/region-artifact-store.ts',
  'desktop/electron/case/engine-session.ts',
  'desktop/electron/release/register.ts',
  'desktop/electron/release/release-plan-controller.ts',
  'desktop/electron/release/release-publish-controller.ts',
  'desktop/electron/release/release-access-controller.ts',
  'desktop/electron/workspace/register.ts',
  'desktop/electron/paths/path-grant-service.ts',
  'desktop/electron/paths/path-recovery.ts',
  'desktop/electron/workspace/recovery-io.ts',
  'contracts/sensitive/category-catalog-v1.json',
  'tools/portable/make-packaged-ipc-fixture.py',
  'references/mineru/ocr-policy.json',
  'tests/fixtures/WB-04/synthetic-small-scan.pdf',
  'tests/fixtures/WB-04/synthetic-small-scan.json',
]);

export const requiredUiPackageBindings = Object.freeze([
  'out/main/index.js', 'out/preload/index.js', 'out/renderer/index.html', 'out/native/SidecarHost.exe',
  'out/native/PathBroker.exe', 'out/native/MineruHost.exe',
  'python-core/desensitizer_core/sidecar_worker.py',
  'python-core/desensitizer_core/publish/atomic_release.py',
  'python-core/desensitizer_core/publish/agent_access.py',
]);
const sha = /^[a-f0-9]{64}$/u;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
const ipcChannels = Object.freeze({ caseActions: 'case-redactor:case:v1',
  caseRelease: 'case-redactor:release:v1', caseWorkspace: 'case-redactor:workspace:v1' });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Independent verification of the version-scoped safe document identity.
// Imported material IDs never name published documents directly.
function publishedDocumentId(releaseId, materialId) {
  const source = Buffer.from(materialId, 'utf8'), length = Buffer.alloc(4);
  length.writeUInt32BE(source.length);
  const bytes = createHash('sha256').update(Buffer.from(`WB04a-safe-document-v1\0${releaseId}`))
    .update(length).update(source).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40; bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
const canonical = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.keys(value).sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
};

/** Require observable product controls as well as actual delivered Main receipts. */
export function packagedReleaseUiOutcome(report) {
  const require = (condition, message) => { if (!condition) throw new Error(message); };
  try {
    const common = packagedReleaseOutcome(report);
    if (!common.ok) return common;
    require(report.uiConnected === true, 'real UI journey is not identified');
    require(uuid.test(report.runId ?? '') && typeof report.cleanup.path === 'string'
      && dirname(resolve(report.cleanup.path)) === resolve(tmpdir())
      && /^wb04a-packaged-ui-[A-Za-z0-9]+$/u.test(basename(report.cleanup.path)),
    'UI journey is not bound to its fresh owned external root');
    for (const path of requiredUiSources)
      require(sha.test(report.sourceHashes[path] ?? ''), `UI journey source binding missing: ${path}`);
    for (const path of requiredUiPackageBindings)
      require(sha.test(report.packageBindings[path]?.packaged ?? ''), `UI delivered binding missing: ${path}`);
    require(report.phases.every((phase) => phase.signal == null), 'UI application process terminated by signal');
    const initial = report.phases[0].transcript;
    const publish = report.phases[1].transcript, restart = report.phases[2].transcript;
    const workspaceId = initial.workspaceId, materialId = initial.imported[0].materialId;
    const current = publish.publicationCurrent;
    require(uuid.test(current.releaseId) && sha.test(current.manifestSha256 ?? ''), 'published pointer is incomplete');

    for (const [index, t] of [publish, restart].entries()) {
      require(t.session === report.phases[index + 1].name && t.pid === report.phases[index + 1].pid,
        'UI transcript identity differs from its real process');
      const workspaceDom = t.dom?.workspacePublication;
      require(workspaceDom?.panelPresent === true && workspaceDom.hash === '#publish'
        && typeof workspaceDom.visibleText === 'string', `actual workspace card missing for ${t.session}`);
      require(typeof workspaceDom.badgeText === 'string' && workspaceDom.badgeText.trim() === '工作区已创建'
        && typeof workspaceDom.publicationHintText === 'string'
        && workspaceDom.publicationHintText.trim() === '发布状态：请在“发布给 Agent”查看',
      `workspace card publication wording is misleading for ${t.session}`);
      require(t.workspaceId === workspaceId && typeof workspaceDom.workspaceIdText === 'string'
        && workspaceDom.workspaceIdText.trim() === `工作区编号：${t.workspaceId}`,
      `workspace card changed case for ${t.session}`);
      require(!workspaceDom.visibleText.includes('尚未发布')
        && [workspaceDom.badgeText, workspaceDom.publicationHintText, workspaceDom.workspaceIdText]
          .every((text) => workspaceDom.visibleText.includes(text)),
      `workspace card fields differ from actual visible text for ${t.session}`);
      const observed = t.ipcObservation;
      require(observed?.mode === 'transparent-main-handler' && observed.forwardedUnchanged === true
        && observed.recordedRealResponses === true
        && same([...new Set(observed.registeredChannels ?? [])].sort(), Object.values(ipcChannels).sort()),
      'transparent delivered Main handler observation missing');
      require(Array.isArray(t.controls) && Array.isArray(t.steps), 'UI controls or observed receipts missing');
      const sequences = t.controls.map((control) => control.seq);
      require(sequences.every((seq) => Number.isInteger(seq) && seq > 0)
        && new Set(sequences).size === sequences.length, 'UI control sequence is invalid or duplicated');
      for (const step of t.steps) {
        require(ipcChannels[step.channel] === step.ipcChannel && step.ipcChannel != null,
          `actual Main IPC channel missing for ${step.action}`);
        const request = step.request, response = step.response;
        require(request?.action === step.action && request.protocolVersion === 1 && uuid.test(request.requestId ?? '')
          && response?.protocolVersion === 1 && response.requestId === request.requestId
          && typeof response.ok === 'boolean', `raw IPC request/response pairing invalid for ${step.action}`);
        if (step.channel !== 'caseWorkspace') require(request.workspaceId == null || request.workspaceId === workspaceId,
          `raw IPC request changed case for ${step.action}`);
      }
    }

    const controlFor = (t, origin, { id, label, kind = 'click', hash = '#publish', tag = 'BUTTON' }) => {
      const control = t.controls.find((candidate) => candidate.seq === origin?.seq);
      require(control?.id === id && origin.id === id && origin.kind === kind && control.kind === kind
        && typeof control.selector === 'string' && control.selector.length > 0 && origin.selector === control.selector
        && typeof control.label === 'string' && control.label.includes(label) && control.label === control.before?.label
        && control.before?.found === true && control.before.enabled === true
        && control.before.tag === tag && control.before.hash === hash
        && control.after?.hash === hash, `actual enabled UI control missing for ${id}`);
      return control;
    };
    const actual = (t, action, proof, channel = action.startsWith('release.') || action.startsWith('access.') ? 'caseRelease' : 'caseActions') => {
      const matches = t.steps.filter((step) => step.action === action && step.response?.ok === true && step.origin?.id === proof.id);
      require(matches.length === 1 || (action === 'release.status' && matches.length >= 1), `actual successful UI receipt required for ${action}/${proof.id}`);
      const step = matches[0]; require(step.channel === channel, `wrong UI channel for ${action}`);
      for (const match of matches) {
        if (channel !== 'caseWorkspace') require(match.request.workspaceId === workspaceId, `critical UI request changed case for ${action}`);
        controlFor(t, match.origin, proof);
      }
      return step;
    };
    const snapshot = (t, name, hash, text) => {
      const dom = t.dom?.[name];
      require(dom?.hash === hash && typeof dom.visibleText === 'string' && dom.visibleText.includes(text),
        `actual DOM state missing for ${name}`);
      return dom;
    };
    const ordered = (...controls) => require(controls.every((control, index) => index === 0
      || controls[index - 1].seq < control.seq), 'critical UI controls are out of order');
    const criticalOrigins = { 'region.final-plan': 'final-region-plan', 'region.render': 'safe-render',
      'review.preview': 'inspect-preview', 'review.confirm-preview': 'confirm-preview',
      'release.plan': 'inspect-plan', 'release.publish': 'publish', 'access.grant': 'grant-access',
      'access.read': 'read-access', 'access.revoke': 'revoke-access' };
    for (const t of [publish, restart]) for (const step of t.steps.filter((row) => row.response.ok && criticalOrigins[row.action])) {
      require(step.origin?.id === criticalOrigins[step.action], `critical ${step.action} used a bridge or unrelated control`);
    }

    const finalPlan = actual(publish, 'region.final-plan', { id: 'final-region-plan', label: '重算最终遮挡计划', hash: '#review' });
    const render = actual(publish, 'region.render', { id: 'safe-render', label: '生成安全图片', hash: '#review' });
    const preview = actual(publish, 'review.preview', { id: 'inspect-preview', label: '核对当前文本预览', hash: '#review' });
    const confirmed = actual(publish, 'review.confirm-preview', { id: 'confirm-preview', label: '确认当前文本预览', hash: '#review' });
    const readiness = actual(publish, 'review.readiness', { id: 'check-readiness', label: '复核就绪检查', hash: '#review' });
    require(finalPlan.response.result?.publishable === true && sha.test(finalPlan.response.result.planDigest ?? '')
      && Array.isArray(finalPlan.response.result.materials) && finalPlan.response.result.materials.length === 1
      && finalPlan.response.result.materials[0].documentId === materialId
      && same(finalPlan.response.result.materials[0].pages?.map((page) => page.page), [1, 2]), 'final UI region plan lacks both OCR pages');
    require(render.request.planDigest === finalPlan.response.result.planDigest
      && render.response.result?.planDigest === finalPlan.response.result.planDigest
      && sha.test(finalPlan.response.result.contextDigest ?? '')
      && render.response.result.contextDigest === finalPlan.response.result.contextDigest
      && sha.test(render.response.result.renderDigest ?? '')
      && same(render.response.result.pages?.map((page) => [page.documentId, page.page]), [[materialId, 1], [materialId, 2]]),
    'real UI safe render does not cover the imported two-page final plan');
    require(preview.response.result != null, 'actual UI text preview missing');
    require(Array.isArray(publish.safePageDisplays) && publish.safePageDisplays.length === 2, 'actual safe image DOM displays missing');
    const pageSteps = publish.steps.filter((step) => step.action === 'region.page' && step.response?.ok === true);
    require(pageSteps.length === 2, 'each safe OCR page requires its real UI page IPC receipt');
    for (const page of [1, 2]) {
      const step = pageSteps.find((item) => item.request.page === page);
      require(step && step.channel === 'caseActions', `real UI safe page receipt missing: ${page}`);
      controlFor(publish, step.origin, { id: `safe-page-${page}`, label: `第 ${page} 页`, hash: '#review' });
      const result = step.response.result, metadata = render.response.result.pages.find((item) => item.page === page);
      require(step.request.documentId === materialId && step.request.renderDigest === render.response.result.renderDigest
        && result?.documentId === materialId && result.page === page && result.renderDigest === step.request.renderDigest
        && result.sha256 === metadata.sha256 && sha.test(result.sha256 ?? '')
        && Number.isInteger(result.bytes) && result.bytes > 0 && typeof result.image === 'string',
      `safe page differs from actual render: ${page}`);
      const image = Buffer.from(result.image, 'base64');
      require(image.length === result.bytes && createHash('sha256').update(image).digest('hex') === result.sha256,
        `actual safe page payload is unbound: ${page}`);
      const displayed = publish.safePageDisplays.find((item) => item.page === page);
      require(displayed?.documentId === materialId && displayed.sha256 === result.sha256
        && displayed.domSha256 === result.sha256 && displayed.renderDigest === result.renderDigest && displayed.hash === '#review'
        && displayed.complete === true && displayed.naturalWidth > 0 && displayed.naturalHeight > 0,
      `actual safe image was not loaded in the renderer: ${page}`);
    }
    const witness = confirmed.response.result;
    const previewDigest = createHash('sha256').update(canonical({ preview: preview.response.result,
      contextDigest: finalPlan.response.result.contextDigest })).digest('hex');
    require(sha.test(witness?.previewDigest ?? '') && sha.test(witness.contextDigest ?? '') && sha.test(witness.renderDigest ?? '')
      && confirmed.request.expectedPreviewDigest === witness.previewDigest
      && witness.previewDigest === previewDigest
      && witness.renderDigest === render.response.result.renderDigest, 'actual confirmed UI preview witness differs');
    require(readiness.response.result?.ready === true && same(readiness.response.result.blockers, [])
      && readiness.request.expectedPreviewDigest === witness.previewDigest
      && readiness.response.result.previewDigest === witness.previewDigest
      && readiness.response.result.contextDigest === witness.contextDigest
      && readiness.response.result.renderDigest === witness.renderDigest, 'actual UI readiness differs from reviewed preview');

    const plan = actual(publish, 'release.plan', { id: 'inspect-plan', label: '检查发布计划' });
    const published = actual(publish, 'release.publish', { id: 'publish', label: '发布当前计划' });
    const planResult = plan.response.result;
    require(planResult?.publishable === true && same(planResult.blockers, []) && planResult.releaseId === current.releaseId
      && sha.test(planResult.planDigest ?? '') && plan.request.expectedPreviewDigest === witness.previewDigest,
    'real UI release plan is not bound to the confirmed preview');
    const reviewers = publish.controls.filter((control) => control.id === 'reviewer');
    require(reviewers.length === 1, 'reviewer UI input is absent or ambiguous');
    const reviewer = controlFor(publish, reviewers[0], { id: 'reviewer', label: '复核人标识', kind: 'input', tag: 'INPUT' });
    require(typeof reviewer.value === 'string' && reviewer.value.trim().length > 0
      && published.request.reviewer === reviewer.value.trim()
      && published.request.releaseId === planResult.releaseId && published.request.planDigest === planResult.planDigest
      && published.request.expectedPreviewDigest === witness.previewDigest && same(published.response.result?.current, current),
    'real UI publication differs from its plan or typed reviewer');
    ordered(finalPlan.origin, render.origin, ...pageSteps.map((step) => step.origin), preview.origin,
      confirmed.origin, readiness.origin, plan.origin, reviewer, published.origin);
    const dialogs = publish.dialogs?.filter((dialog) => dialog.kind === 'native-confirm') ?? [];
    require(dialogs.length === 1 && dialogs[0].message === UI_CONFIRM_MESSAGE && dialogs[0].confirmed === true
      && dialogs[0].response === 0 && Array.isArray(dialogs[0].buttons) && dialogs[0].buttons.length >= 2
      && same(dialogs[0].origin, published.origin), 'original affirmative native publication confirmation missing');
    snapshot(publish, 'previewConfirmed', '#review', '已记录这版文本预览的人工确认');
    snapshot(publish, 'plan', '#publish', `待发布版本 ${current.releaseId}`);
    snapshot(publish, 'publication', '#publish', `当前版本：${current.releaseId}`);

    const status = actual(restart, 'release.status', { id: 'read-status', label: '读取发布状态' });
    require(same(status.response.result?.current, current), 'real restarted UI status differs from publication');
    for (const t of [publish, restart]) for (const step of t.steps.filter((row) => row.action === 'release.status' && row.response.ok)) {
      const id = step.origin?.id;
      const signingStatus=t===publish&&id==='sign-status';
      require(id === 'read-status' || (t === publish && id === 'publish') || signingStatus, 'publication status was obtained without its actual UI control');
      const control=controlFor(t, step.origin, { id, label: signingStatus?'读取当前版本':id === 'publish' ? '发布当前计划' : '读取发布状态' });
      if(signingStatus)require(control.selector==='[data-release-tab="sign"] button','signing status control must belong to signing tab');
      require(same(step.response.result?.current, current), 'actual UI status current version differs');
    }
    for (const step of publish.steps.filter((row) => row.action === 'review.readiness' && row.response.ok)) {
      const id = step.origin?.id;
      require(id === 'check-readiness' || id === 'inspect-plan', 'readiness was obtained without its actual UI control');
      controlFor(publish, step.origin, { id, label: id === 'inspect-plan' ? '检查发布计划' : '复核就绪检查',
        hash: id === 'inspect-plan' ? '#publish' : '#review' });
      const view = step.response.result;
      require(view?.previewDigest === witness.previewDigest && view.contextDigest === witness.contextDigest
        && view.renderDigest === witness.renderDigest, 'actual UI readiness lost the confirmed preview');
      if (id === 'inspect-plan' && step.request.expectedPreviewDigest === null) {
        require(view.ready === false && same(view.blockers, ['PREVIEW_NOT_CONFIRMED']),
          'null-digest UI observation did not remain fail-closed');
      } else {
        require(step.request.expectedPreviewDigest === witness.previewDigest && view.ready === true
          && same(view.blockers, []), 'actual UI readiness lost the confirmed preview');
      }
    }
    const grant = actual(restart, 'access.grant', { id: 'grant-access', label: '授权读取当前版本' });
    const granted = grant.response.result;
    require(uuid.test(granted?.grantId ?? '') && granted.releaseId === current.releaseId
      && granted.manifestSha256 === current.manifestSha256 && grant.request.ttlMs === 300000 && granted.ttlMs === 300000,
    'actual UI grant is not fixed to the displayed published version');
    const listed = actual(restart, 'list-imports', { id: 'list-materials', label: '列出已导入材料' }, 'caseWorkspace');
    require(listed.response.workspace?.workspaceId === workspaceId && Array.isArray(listed.response.imports?.documents)
      && listed.response.imports.documents.some((document) => document.materialId === materialId),
    'actual UI imported material list does not contain the case material');
    const selections = restart.controls.filter((control) => control.id === 'select-material');
    require(selections.length === 1, 'actual UI material selection missing or ambiguous');
    const selection = controlFor(restart, selections[0], { id: 'select-material', label: '选择要读取的内容', kind: 'change', tag: 'SELECT' });
    const read = actual(restart, 'access.read', { id: 'read-access', label: '读取授权材料' });
    const documentId = publishedDocumentId(current.releaseId, materialId);
    const materialPath = `versions/${current.releaseId}/documents/${documentId}.md`, relativePath = `documents/${documentId}.md`;
    const rawMaterial = read.response.result, bound = restart.materialRead;
    // Historical canonical rows remain byte-for-byte evidence. New producers
    // carry an explicit display envelope; never infer its origin from equality.
    const display = rawMaterial != null && (Object.hasOwn(rawMaterial, 'material')
      || Object.hasOwn(rawMaterial, 'headingOrigin'));
    const document = display ? rawMaterial.material : rawMaterial;
    if (display) {
      require(same(Object.keys(rawMaterial).sort(), ['headingOrigin', 'material'])
        && document != null && same(Object.keys(document).sort(),
          ['byteSize', 'digest', 'documentId', 'heading', 'paragraphs', 'path']),
      'actual safe material display envelope is not closed');
      require(Array.isArray(document.paragraphs) && document.paragraphs.length <= 512
        && document.paragraphs.every((paragraph) => typeof paragraph === 'string'),
      'actual safe material display paragraphs are invalid');
      require(rawMaterial.headingOrigin === 'none' ? document.heading === null && document.paragraphs.length === 0
        : rawMaterial.headingOrigin === 'markdown' ? typeof document.heading === 'string'
          : rawMaterial.headingOrigin === 'first-paragraph' && document.paragraphs.length > 0
            && document.paragraphs[0].length > 0 && document.heading === document.paragraphs[0],
      'actual safe material heading origin is inconsistent');
    }
    require(selection.value === materialPath && read.request.path === materialPath && read.request.grantId === granted.grantId
      && document?.path === relativePath && document.documentId === documentId && sha.test(document.digest ?? '')
      && Number.isInteger(document.byteSize) && document.byteSize > 0
      && bound?.path === materialPath && bound.documentId === documentId && bound.digest === document.digest
      && bound.byteSize === document.byteSize, 'real UI read differs from selected imported material or immutable manifest');
    require((typeof document.heading === 'string' || (display && rawMaterial.headingOrigin === 'none')) && Array.isArray(document.paragraphs)
      && document.paragraphs.every((paragraph) => typeof paragraph === 'string'), 'actual safe material content missing');
    const readText = display ? (rawMaterial.headingOrigin === 'markdown'
      ? [document.heading, ...document.paragraphs] : document.paragraphs).join('\n\n')
      : [document.heading, ...document.paragraphs].filter(Boolean).join('\n\n');
    require(readText.length > 0, 'actual safe material is empty');
    snapshot(restart, 'accessGranted', '#publish', `授权版本：${current.releaseId}`);
    const readDom = snapshot(restart, 'materialRead', '#publish', readText);
    require(readDom.readText === readText, 'renderer safe material text differs from actual granted read');
    const revoked = actual(restart, 'access.revoke', { id: 'revoke-access', label: '撤销授权' });
    require(revoked.request.grantId === granted.grantId && revoked.response.result?.revoked === true,
      'actual UI did not revoke the read grant');
    const probeSteps = restart.steps.filter((step) => step.action === 'access.read' && step.response.ok === false);
    require(probeSteps.length === 1, 'one explicit stale-grant refusal probe required');
    const probe = probeSteps[0];
    require(probe.origin?.kind === 'revocation-probe' && probe.origin.id === 'revoked-read-probe'
      && probe.channel === 'caseRelease' && probe.request.grantId === granted.grantId
      && probe.request.path === materialPath && probe.response.error?.code === 'PATH_REVOKED'
      && restart.steps.indexOf(probe) > restart.steps.indexOf(revoked), 'stale-grant probe did not follow actual UI revocation');
    ordered(status.origin, grant.origin, listed.origin, selection, read.origin, revoked.origin);
    const revokedDom = snapshot(restart, 'revoked', '#publish', '授权已撤销。');
    require(revokedDom.readControlPresent === false, 'revoked UI still exposes the read control');
    return { ok: true, message: 'fresh delivered OCR, real UI review/publication/access controls, restarted material read and revocation verified' };
  } catch (error) {
    return { ok: false, message: error?.message ?? 'invalid UI journey evidence' };
  }
}

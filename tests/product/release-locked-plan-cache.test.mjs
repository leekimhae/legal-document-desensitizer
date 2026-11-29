import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { uuidSchema } from '../../desktop/shared/ipc-contract.ts';
import { canonicalDecision } from '../../desktop/electron/review/decision-journal.ts';
import { EngineRefusal } from '../../desktop/electron/case/engine-session.ts';
import { registeredCaseStorage } from '../../desktop/electron/case/case-storage.ts';
import { textOnlyPageBinding } from '../../desktop/electron/case/region-artifact-store.ts';
import { finalRegionPlanSchema, verifyFinalRegionPlanDigests } from '../../desktop/shared/final-region-contract.ts';
import { buildSensitivePreview } from '../../desktop/shared/preview-contract.ts';
import { deriveReadiness, readinessPreviewDigest, REVIEW_READINESS_BLOCKERS } from '../../desktop/shared/review-readiness-contract.ts';
import { runPublicationInLock, runPublicationWithOutcome, PublicationLockError } from '../../desktop/electron/release/publication-lock.ts';
import { verifyReleasePlanJob, cleanupReleasePlanJob } from '../../desktop/electron/release/plan-job-cleanup.ts';
import { previewClearedDocuments } from './fixtures/preview-case.mjs';

// Execute the private production functions and both public lock methods. Only
// disk/worker boundaries are controlled; cache wiring, plan validation, readiness,
// witness rechecks and publication/cleanup ordering are production code.
const source = await readFile(new URL('../../desktop/electron/case/case-controller.ts', import.meta.url), 'utf8');
const tree = ts.createSourceFile('case-controller.ts', source, ts.ScriptTarget.Latest, true);
const declarations = new Map();
function visit(node) {
  if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isMethodDeclaration(node)) && node.name)
    declarations.set(node.name.getText(tree), node);
  ts.forEachChild(node, visit);
}
visit(tree);
function executable(name) {
  const node = declarations.get(name);
  assert.ok(node, `production declaration ${name} exists`);
  let text = node.getText(tree).replace(/^export\s+/u, '');
  if (ts.isMethodDeclaration(node)) text = text.replace(/^async /u, 'async function ');
  return ts.transpileModule(text, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None,
  } }).outputText;
}
const CaseRefusal = new Function(executable('CaseRefusal') + '\nreturn CaseRefusal;')();
const functions = ['finalPlanInLock', 'reviewReadinessInLock', 'committedPreviewWitnessInLock', 'previewWitnessInLock',
  'preparePublishSafeTextInLock', 'withReleasePlanSnapshot', 'withPublicationLock'];
const sha256 = text => createHash('sha256').update(text).digest('hex');
const digest = value => sha256(canonicalDecision(value));
const documentIds = new Map(previewClearedDocuments.map((document, index) =>
  [document.documentId, `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`]));
const receipt = JSON.parse(await readFile(new URL('./fixtures/preview-cleared-receipt.json', import.meta.url), 'utf8'),
  (key, value) => key === 'documentId' ? documentIds.get(value) ?? value : value);
const documents = previewClearedDocuments.map(document =>
  ({ ...document, documentId: documentIds.get(document.documentId) }));
const caseDocuments = documents.map((document, index) => ({ ...document,
  sourceKind: index === 0 ? 'ocr' : 'verified-text', sourceSha256: sha256(document.text),
  routeJobId: `20000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
  jobId: `30000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}` }));
const materials = [{ ...documents[0], pages: [{ page: 1, width: 1, height: 1,
  channels: 4, imageSha256: '5'.repeat(64), blocks: [] }] }];
function workerPlan(revision = 'initial', textOnly = false) {
  const plan = { finalRegionVersion: 'sensitive-final-regions-v1', resolutionVersion: 'sensitive-resolution-v1',
    sourceDigest: '1'.repeat(64), resolutionDigest: '2'.repeat(64),
    decisionDigest: sha256(revision), manualDigest: '4'.repeat(64),
    fill: [0, 0, 0, 255], publishable: true, blockers: [],
    materials: textOnly ? [] : [{ documentId: documents[0].documentId, pages: [{ page: 1, width: 1, height: 1,
      imageSha256: '5'.repeat(64), boxes: [] }] }] };
  plan.contextDigest = digest({ sourceDigest: plan.sourceDigest, resolutionDigest: plan.resolutionDigest,
    decisionDigest: plan.decisionDigest, manualDigest: plan.manualDigest });
  return { ...plan, planDigest: digest(plan) };
}

async function fixture({ textOnly = false } = {}) {
  const workspaceId = randomUUID(), releaseId = randomUUID();
  const caseRoot = join(process.cwd(), '.workbuddy', 'memory-cache-case');
  const jobRoot = join(caseRoot, '02_解析中间产物', randomUUID());
  const identity = 'memory-job-identity';
  const state = { revision: 'initial', jobs: [], manualReads: 0, cleaned: 0, published: 0,
    poison: null, duringSafeText: null, duringBind: null, witnessReads: 0, omitTextDocument: false };
  const region = () => ({ payload: { sourceKind: 'ocr-verified', materials: textOnly ? [] : materials,
    caseDocuments: textOnly ? caseDocuments.map(doc => ({ ...doc, sourceKind: 'verified-text' })) : caseDocuments, receipt,
    decision: { revision: state.revision }, manualDraft: { rules: [] } }, sources: [] });
  const plan = workerPlan('initial', textOnly);
  const manifest = { workspaceId, contextDigest: plan.contextDigest, planDigest: plan.planDigest,
    renderDigest: '6'.repeat(64), pages: [] };
  const preview = buildSensitivePreview(documents, receipt);
  const previewDigest = await readinessPreviewDigest(preview, plan.contextDigest);
  const reportDigest = sha256('memory-safe-report');
  const safeFiles = [...preview.documents.map(document => ({ name: `documents/${document.documentId}.md`,
    body: document.agent.text })), { name: 'safety-report.json', body: canonicalDecision({ releaseId,
    reportDigest }) }].map(({ name, body }) => ({ name,
    bytes: Buffer.byteLength(body), sha256: sha256(body), identity: `memory-file-${name}` }));
  const policy = { enabled: [] }, scan = { fixture: 'scan' }, resolution = { fixture: 'resolution' };
  const reading = await deriveReadiness({ policyDigest: digest(policy), scanDigest: digest(scan),
    resolutionDigest: digest(resolution), finalContextDigest: plan.contextDigest,
    previewDigest, renderDigest: (textOnlyPageBinding(plan) ?? manifest).renderDigest,
    imageState: textOnly ? 'not-required' : 'current', sourceProblem: null,
    planBlockers: [], expectedPreviewDigest: previewDigest });
  const witness = { ...reading };
  const broker = {
    async inspect(path) { return { identity: path === jobRoot ? identity : 'case-identity', directory: true }; },
    async remove(path) { assert.equal(path, jobRoot); state.cleaned++; },
  };
  const bindings = {
    sha256, canonical: canonicalDecision, finalRegionPlanSchema, verifyFinalRegionPlanDigests, textOnlyPageBinding,
    CaseRefusal, EngineRefusal, PublicationLockError, REVIEW_READINESS_BLOCKERS, uuidSchema,
    regionFinalInputInLock: async () => { state.manualReads++; return region(); },
    engineDeps: () => ({}),
    runCaseJob: async (_deps, input) => {
      state.jobs.push(input.action);
      if (input.action === 'region.final-plan') {
        if (state.poison === 'throw') throw new EngineRefusal('SENSITIVE_REGION_OUTPUT_INVALID');
        const value = workerPlan(input.regionStage.payload.decision.revision, textOnly || state.poison === 'omit-pages');
        if (state.poison === 'digest') value.planDigest = '0'.repeat(64);
        if (state.poison === 'schema') value.extra = true;
        return { receipt: value };
      }
      assert.equal(input.action, 'publish.safe-text');
      await state.duringSafeText?.();
      return { outputDirectory: jobRoot, outputIdentity: identity, raw: {} };
    },
    readPolicyInLock: async () => policy,
    readCommitted: async (_broker, _root, action) => textOnly && action === 'region.render' ? { kind: 'none' } : ({ kind: 'ok', container: {
      payload: action === 'region.render' ? manifest : action === 'scan.run' ? scan : resolution,
    } }),
    readCaseLedger: async () => ({ ok: true, rows: [] }),
    registeredCaseStorage,
    verifyPreviewWitnessRecord: () => { state.witnessReads++; return witness; },
    parseRegionManifest: value => value,
    verifyRegionManifest: async () => manifest,
    RegionArtifactError: class extends Error {},
    buildSensitivePreview, readinessPreviewDigest, deriveReadiness,
    readinessSourceProblem: () => null,
    verifySafeTextPackage: async () => ({ packagePath: join(jobRoot, 'publish-safe-text'),
      packageIdentity: 'memory-package-identity', jobIdentity: identity,
      documentDirectoryIdentity: 'memory-documents-identity', releaseId,
      contextDigest: plan.contextDigest, reportDigest,
      files: state.omitTextDocument ? safeFiles.filter(file =>
        file.name !== `documents/${documents[1].documentId}.md`) : safeFiles }),
    recheckSafeTextPackage: async () => {}, verifyReleasePlanJob, cleanupReleasePlanJob,
    bindSafePages: async () => { await state.duringBind?.(); return []; },
    runPublicationInLock, runPublicationWithOutcome,
    deps: { scanTimeoutMs: 1, session: { permits: () => true, snapshot: () => ({ workspaceId }), sameEpoch: () => true } },
    running: new Set(), caseRootOf: async () => caseRoot,
    publicationScopeLock: async (_root, _workspace, _scope, action) => action(broker),
  };
  const factory = new Function(...Object.keys(bindings), functions.map(executable).join('\n')
    + `\nreturn { ${functions.join(', ')} };`);
  const api = factory(...Object.values(bindings));
  const publish = async () => { state.published++; return { releaseId, manifestSha256: '7'.repeat(64) }; };
  const run = mode => mode === 'plan'
    ? api.withReleasePlanSnapshot({ workspaceId, releaseId }, publish)
    : api.withPublicationLock({ workspaceId, releaseId, expectedContextDigest: plan.contextDigest }, publish,
      async () => ({ releaseId, manifestSha256: '7'.repeat(64) }));
  return { api, state, region, broker, caseRoot, workspaceId, plan, manifest, witness, run };
}

for (const mode of ['plan', 'publish']) {
  test(`${mode} accepts the confirmed verified-text-only case with no region.render job or manifest`, async () => {
    const f = await fixture({ textOnly: true });
    await f.run(mode);
    assert.equal(f.state.published, 1);
    assert.ok(f.state.jobs.includes('publish.safe-text'));
    assert.equal(f.state.jobs.includes('region.render'), false);
    assert.match(f.witness.renderDigest, /^[a-f0-9]{64}$/u);
  });
  test(`${mode} deduplicates only final-plan jobs and discards the cache after each lock`, async () => {
    const f = await fixture();
    for (let attempt = 1; attempt <= 2; attempt++) {
      await f.run(mode);
      assert.equal(f.state.jobs.filter(action => action === 'region.final-plan').length, 4 * attempt);
      assert.equal(f.state.jobs.filter(action => action === 'publish.safe-text').length, attempt);
      assert.equal(f.state.manualReads, (mode === 'plan' ? 6 : 5) * attempt,
        'A-min still reads every manual/region input');
      assert.equal(f.state.witnessReads, 2 * attempt);
      assert.equal(f.state.cleaned, attempt);
      assert.equal(f.state.published, attempt);
    }
  });
  test(`${mode} recomputes after safe-text work and refuses changed source with cleanup`, async () => {
    const f = await fixture();
    f.state.duringSafeText = () => { f.state.revision = 'changed-during-job'; };
    await assert.rejects(f.run(mode), error => error.code === 'SENSITIVE_RELEASE_PLAN_STALE');
    assert.equal(f.state.published, 0);
    assert.equal(f.state.cleaned, 1);
  });
  test(`${mode} recomputes the final witness and refuses image/preview drift with cleanup`, async () => {
    const f = await fixture();
    f.state.duringBind = () => { f.state.revision = 'changed-before-final-witness'; };
    await assert.rejects(f.run(mode), error => error.code === 'SENSITIVE_RELEASE_PLAN_STALE'
      && error.blockers.includes('IMAGE_STALE') && error.blockers.includes('PREVIEW_STALE'));
    assert.equal(f.state.witnessReads, 2);
    assert.equal(f.state.published, 0);
    assert.equal(f.state.cleaned, 1);
  });
  test(`${mode} refuses a safe-text package missing a verified-text document with cleanup`, async () => {
    const f = await fixture();
    f.state.omitTextDocument = true;
    await assert.rejects(f.run(mode), error => error.code === 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
    assert.equal(f.state.published, 0);
    assert.equal(f.state.cleaned, 1);
  });
}

test('cache keys cover canonical payloads and still read fresh inputs on every unstaged call', async () => {
  const f = await fixture(), cache = new Map();
  const invoke = staged => f.api.finalPlanInLock(f.broker, f.caseRoot, f.workspaceId, staged, cache);
  assert.deepEqual(await invoke(), f.plan);
  const reordered = f.region();
  reordered.payload = Object.fromEntries(Object.entries(reordered.payload).reverse());
  assert.deepEqual(await invoke(reordered), f.plan);
  assert.equal(f.state.jobs.length, 1);
  for (const field of ['policy', 'scan', 'receipt', 'decision', 'materials', 'manualDraft', 'caseDocuments']) {
    const changed = f.region();
    changed.payload[field] = { changed: field };
    // The worker boundary needs a revision only; changes to decision use another valid value.
    if (field === 'decision') changed.payload.decision.revision = 'changed';
    if (field === 'materials') changed.payload.materials = materials.map(material => ({ ...material, text: 'changed text' }));
    if (field === 'caseDocuments') changed.payload.caseDocuments = caseDocuments.map((document, index) =>
      index === 1 ? { ...document, routeJobId: '40000000-0000-4000-8000-000000000002' } : document);
    await invoke(changed);
  }
  assert.equal(f.state.jobs.length, 8, 'every payload change, including verified-text provenance, must miss');
  await invoke();
  assert.equal(f.state.manualReads, 2, 'cache must not skip the manual.state/input read');
  assert.equal(f.state.jobs.length, 8);
});

for (const poison of ['throw', 'schema', 'digest', 'omit-pages']) {
  test(`a ${poison} failure is never cached`, async () => {
    const f = await fixture(), cache = new Map();
    f.state.poison = poison;
    await assert.rejects(f.api.finalPlanInLock(f.broker, f.caseRoot, f.workspaceId, f.region(), cache));
    assert.equal(cache.size, 0);
    f.state.poison = null;
    assert.deepEqual(await f.api.finalPlanInLock(f.broker, f.caseRoot, f.workspaceId, f.region(), cache), f.plan);
    assert.equal(cache.size, 1);
    assert.equal(f.state.jobs.length, 2);
  });
}

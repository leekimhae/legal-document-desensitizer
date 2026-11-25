import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Snapshot verifier, NOT a signer or an execution-admission tool. No product/tool imports.
export const INDEX_PATH = 'contracts/acceptance/wb09-candidate-09-handoff-index.json';
const repo = fileURLToPath(new URL('../../../', import.meta.url));
export const IDENTITY = Object.freeze({
  candidate: 'paddle-20261122-09',
  productSourceCommit: '35d420c971d8abcc2ef9ee9efdf7cc2119b46d32',
  originalZipSha256: '52781ff2c5d5bd03bb05abb3200695f8f16b4bf033dd76290b4a740177080d30',
  originalZipBytes: 553912983,
  portableManifestSha256: '2e00039a5c4b9b270174566d01945634e5bbe3170632d81acd6effd6d8b21e03',
});
export const INPUTS = Object.freeze({
  licenseAudit: 'artifacts/WB-08/c05-wb07-20261125/composition-license-audit.json',
  formalPreflight: 'contracts/acceptance/wb08-c04-formal-preflight.json',
  engineApplicability: 'contracts/acceptance/wb08-c04-engine-applicability.json',
  candidateReceipt: 'artifacts/WB-08/paddle-20261122-09/candidate.json',
});
// These four preserved inputs cannot be replaced by a self-consistent forged index.
// Explicit raw-byte pins: Git LF blobs and existing Windows CRLF checkouts only.
// No normalization of arbitrary evidence, JSON serialization or historical writes.
const inputDigests = Object.freeze({
  licenseAudit: ['5cee20cf9cc36643d82da2acae16a5113f81bf71ca64d691b1537f14c31eb28f'],
  formalPreflight: ['39e6d535363abc1d41fde2717626ab8a28912eb3a2a506f8dc050e3d4ad15fb1',
    '4d57bf38dfc5a6c6fbccd1847742465d9f634869243f7dcba215700f5403d5a9'],
  engineApplicability: ['29755a32fbecca794fe8f848ee4d6183348929c5c42257b48328615f7efc8946',
    'ba23312e924cd2cfa4b98234264111f9413018bd19e80773eb332ebaa7e33a9c'],
  candidateReceipt: ['aa3655551b37b828f8e5af46137a2b7417f24a013ab8b739f780f7d3031eceb3',
    'af30b0af0da2965c7b5ddfeef34fa0d8e3e476566026aed5f86103902776aadf'],
});
export const UNKNOWN_GROUPS = Object.freeze([
  'PDFIUM_7999_COMPOSITION', 'PDFIUM_8149_COMPOSITION', 'COBBLE_MAIN_LICENSE',
  'MARKITDOWN_NOTICE_DELIVERY', 'PADDLE_MODEL_LICENSE_BINDING', 'MAGIKA_MODEL_NOTICE_DELIVERY',
  'RUNTIME_NATIVE_COMPOSITION', 'NATIVE_PREREQUISITES', 'FINAL_NOTICE_OBLIGATIONS',
]);
export const TRACK_STATES = Object.freeze({
  C01: { b07: 'BACKEND_UNVERIFIED' },
  C02: { b09: 'POSTCHECK_UNVERIFIED', realEtw: 'B09_ETW_START_5' },
  C03: {
    network: 'NETWORK_UNVERIFIED', realDpi: 'INSUFFICIENT_EVIDENCE',
    chineseInstallation: 'KNOWN_LIMITATION_ORIGINAL_REQUIREMENT_UNMET', originalRequirementMet: false,
    environment: { machine: 'DESKTOP-NTBK127', pythonVersion: '3.10.11', status: 'DEVELOPMENT_DEPENDENCIES_OBSERVED' },
    auxiliaryOperations: 'INSUFFICIENT_EVIDENCE',
  },
  C04: {
    gAllowed: false, fullAllowed: false, starts: { init: 0, g: 0, full: 0 },
    owningGeneration: 'UNBOUND', producerAndResources: 'UNBOUND', c01c02Dependencies: 'NOT_CLEARED',
    formalPermission: 'UNVERIFIED', formalGAuthorization: 'ABSENT', formalGResult: 'NOT_RUN', formalFullAuthorization: 'ABSENT',
  },
  C05: {
    internalCandidateEvaluation: { eligible: true, status: 'ELIGIBLE_FOR_INTERNAL_EVALUATION' },
    externalDistribution: { distributionAllowed: false, status: 'BLOCKED', unknownGroups: [...UNKNOWN_GROUPS] },
    productionCaseUse: { productionReady: false, status: 'NOT_AUTHORIZED' },
  },
});
export const LIMITATIONS = Object.freeze([
  { id: 'CHINESE_INSTALL', status: 'KNOWN_LIMITATION_ORIGINAL_REQUIREMENT_UNMET', originalRequirementMet: false, requiredInstallPath: 'ASCII' },
  { id: 'GUEST_DEVELOPMENT_DEPENDENCIES', status: 'DEVELOPMENT_DEPENDENCIES_OBSERVED', machine: 'DESKTOP-NTBK127', pythonVersion: '3.10.11', cleanEnvironmentVerified: false },
  { id: 'APPLICATION_NETWORK', status: 'NETWORK_UNVERIFIED', nativeBoundary: 'NATIVE_NO_DIRECT_SEND_TESTED' },
  { id: 'REAL_DPI', status: 'INSUFFICIENT_EVIDENCE', scales: [125, 150], sizes: ['960x640', '1366x768', '1920x1080'] },
  { id: 'AUXILIARY_OPERATIONS', status: 'INSUFFICIENT_EVIDENCE' },
  { id: 'POWER_LOSS', status: 'NOT_VERIFIED' },
  { id: 'PADDLE_LOGPROBS', status: 'LOGPROBS_UNAVAILABLE', scoredBlocks: 0 },
  { id: 'LICENSE_COMPOSITION', status: 'UNKNOWN', groups: [...UNKNOWN_GROUPS] },
]);
export const OPEN_GATES = Object.freeze([
  'C01_B07_BACKEND', 'C02_B09_POSTCHECK', 'C02_REAL_ETW', 'C03_APPLICATION_NETWORK', 'C03_REAL_DPI',
  'C03_CHINESE_INSTALL', 'C03_CLEAN_ENVIRONMENT', 'C03_AUXILIARY_OPERATIONS',
  'C04_FORMAL_G', 'C04_SAME_VERSION_FULL', 'C05_DISTRIBUTION_LICENSE', 'PRODUCTION_AUTHORIZATION', 'WB09_INDEPENDENT_REVIEW',
].map(id => ({ id, status: 'OPEN' })));

// All entries are repository-relative files. Historical files' internal/external paths
// are opaque evidence, NOT recursively followed. No ZIP/VM/safe-mirror access occurs.
export const REFERENCE_GROUPS = Object.freeze({
  baseline: {
    report: ['docs/verification/WB08-R4-候选09完整复测37-20261124.md', 'docs/verification/WB08-候选09离线构建验证-20261122.md'],
    tool: ['artifacts/WB-08/r4-round18-20261124-37/checks.mjs', 'artifacts/WB-08/r4-round18-20261124-37/assemble.mjs'],
    test: ['tests/product/wb08-r4-round18-37-verify.test.mjs'],
    artifact: ['artifacts/WB-08/r4-round18-20261124-37/execution-verification.json', 'artifacts/WB-08/r4-round18-20261124-37/manifest.json', INPUTS.candidateReceipt],
  },
  C01: {
    report: ['docs/verification/WB08-C01-B07-v2接力修复与客机部署-20261125.md', 'docs/verification/WB08-C01-B07客机实测结果-20261125.md'],
    tool: ['tools/wb08/b07-probe/run.mjs', 'tools/wb08/b07-probe/run-b07-v2.ps1', 'tools/wb08/b07-probe/evidence.mjs'],
    test: ['tests/product/wb08-b07-probe.test.mjs', 'tests/product/wb08-c01-b07-v2-prep.test.mjs'],
    artifact: ['artifacts/WB-08/c01-b07-guest-result-20261125/evidence-manifest.json', 'artifacts/WB-08/c01-b07-guest-v2-prep-20261125/evidence-manifest.json'],
  },
  C02: {
    report: ['docs/verification/WB08-C02-B09-本机契约与采证设计-20261124.md', 'docs/verification/WB08-C02-P2-全程事件适配器与分段ACL基线-20261124.md'],
    tool: ['tools/wb08/b09/verify-postcheck.mjs', 'tools/wb08/b09/process-recorder.ps1', 'tools/wb08/b09/evidence-assembler.mjs', 'tools/wb08/b09/capture-state.ps1'],
    test: ['tests/product/wb08-b09-postcheck.test.mjs', 'tests/product/wb08-b09-adapters.test.mjs'],
    artifact: ['artifacts/WB-08/r4-round18-20261124-37/state/main/postcheck-final.raw.json'],
  },
  C03: {
    report: ['docs/verification/WB08-C03-环境与界面本机准备-20261124.md', 'docs/verification/WB08-C03-P3-证据包校验-20261125.md', 'docs/verification/WB08-客机串行第1站-环境盘点与B07前置-20261125.md'],
    tool: ['tools/wb08/c03/verify-evidence-pack.mjs', 'tools/wb08/c03/env-inventory.ps1', 'tools/wb08/c03/app-network.ps1', 'tools/wb08/c03/capture.mjs'],
    test: ['tests/product/wb08-c03-evidence-pack.test.mjs', 'tests/product/wb08-c03-environment-network.test.mjs', 'tests/product/wb08-c03-ui-evidence.test.mjs'],
    artifact: ['artifacts/WB-08/c03-c01-guest-s1-20261125/evidence-manifest.json', 'artifacts/WB-08/c03-c01-guest-s1-20261125/environment.json', 'artifacts/WB-08/c03-c01-guest-s1-20261125/firewall-inspect.json'],
  },
  C04: {
    report: ['docs/verification/WB08-C04-P3-严格G接线与准入工具-20261124.md', 'docs/verification/WB08-C04-P4-PaddleOCR门禁落地与前置闭环-20261125.md'],
    tool: ['tools/wb08/c04-formal/preflight.mjs', 'tools/wb08/c04-formal/formal-g.mjs', 'tools/wb08/c04-formal/formal-reader.mjs', 'tools/wb08/c04-formal/permission-preflight.ps1'],
    test: ['tests/product/wb08-c04-formal-harness.test.mjs', 'tests/product/wb08-c04-preflight.test.mjs'],
    artifact: [INPUTS.formalPreflight, INPUTS.engineApplicability, 'artifacts/WB-08/c04-preflight-20261124/inventory.json', 'artifacts/WB-08/c04-preflight-20261124/validation.json'],
  },
  C05: {
    report: ['docs/verification/WB08-C05-WB07许可与组成核查-20261125.md', 'docs/verification/WB08-C05-P2-候选09交付说明与运维回滚手册草案-20261125.md'],
    tool: ['tools/wb08/c05-wb07/audit-license-composition.mjs', 'tools/wb08/c05-wb07/verify-handoff-index.mjs'],
    test: ['tests/product/wb08-c05-wb07-license.test.mjs', 'tests/product/wb08-c05-handoff-index.test.mjs'],
    artifact: [INPUTS.licenseAudit],
  },
  authority: {
    report: ['docs/WorkBuddy交付收口任务书.md', 'docs/superpowers/plans/2026-11-24-wb08-wb09-closeout.md', 'artifacts/WB-08/final-closeout-20261112/formal-prerequisites.md', 'artifacts/WB-08/final-closeout-20261112/business-remaining.md'],
  },
});

const hash = data => createHash('sha256').update(data).digest('hex');
function keys(value, expected, label) {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value), label);
  assert.deepEqual(Object.keys(value).sort(), [...expected].sort(), label);
}
function under(root, path) {
  const result = relative(root, path);
  assert.ok(result !== '' && result !== '..' && !result.startsWith('..' + sep) && !isAbsolute(result), 'PATH_ESCAPE');
}
export function safeRelativePath(path) {
  assert.ok(typeof path === 'string' && path.length > 0 && path.length < 500, 'UNSAFE_REFERENCE_PATH');
  assert.ok(!isAbsolute(path) && !/[\\:%?#]/u.test(path) && ![...path].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127), 'UNSAFE_REFERENCE_PATH');
  for (const part of path.split('/')) {
    assert.ok(part && part !== '.' && part !== '..' && !/[. ]$/u.test(part)
      && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part), 'UNSAFE_REFERENCE_PATH');
  }
  return path;
}
async function repositoryFile(root, path) {
  safeRelativePath(path);
  let target = root;
  const parts = path.split('/');
  for (let i = 0; i < parts.length; i++) {
    target = resolve(target, parts[i]); under(root, target);
    const stat = await lstat(target);
    assert.ok(!stat.isSymbolicLink(), 'REFERENCE_LINK_REFUSED');
    under(root, await realpath(target));
    assert.ok(i === parts.length - 1 ? stat.isFile() : stat.isDirectory(), 'REFERENCE_NOT_REGULAR_FILE');
  }
  return target;
}

export async function verifyHandoffIndex(index, { repoRoot = repo } = {}) {
  const root = await realpath(resolve(repoRoot));
  keys(index, ['schemaVersion', 'kind', 'snapshotDate', 'identity', 'wb09', 'baseline', 'tracks', 'knownLimitations', 'openGates', 'inputs', 'references', 'referenceGroups'], 'INDEX_SCHEMA');
  assert.equal(index.schemaVersion, 1, 'INDEX_SCHEMA');
  assert.equal(index.kind, 'WB09_CANDIDATE_09_HANDOFF_DRAFT', 'INDEX_SCHEMA');
  assert.equal(index.snapshotDate, '2026-11-25', 'SNAPSHOT_DATE');
  assert.deepEqual(index.identity, IDENTITY, 'CANDIDATE_09_IDENTITY_DRIFT');
  // A signed/green index is always refused by this draft snapshot, even if someone
  // deletes all self-reported blockers. A future signoff requires a new reviewed contract.
  assert.deepEqual(index.wb09, { status: 'DRAFT_PENDING_INDEPENDENT_REVIEW', wb09Signed: false,
    independentFinalReview: { status: 'PENDING', reviewer: 'INDEPENDENT_CODEX' } }, 'WB09_PREMATURE_SIGNOFF');
  assert.deepEqual(index.baseline, { r4: 'R4-37', completedCheckpoints: 96, plannedCheckpoints: 96,
    scope: 'PLANNED_CHECKPOINTS_ONLY_NOT_FORMAL_ACCEPTANCE', b07Planned: 0, b09: 'POSTCHECK_UNVERIFIED' }, 'BASELINE_SCOPE');
  assert.deepEqual(index.tracks, TRACK_STATES, 'TRACK_STATUS_OR_LICENSE_CONTRADICTION');
  assert.deepEqual(index.knownLimitations, LIMITATIONS, 'REQUIRED_KNOWN_LIMITATION_OMITTED_OR_CHANGED');
  assert.deepEqual(index.openGates, OPEN_GATES, 'OPEN_GATE_OMITTED_OR_CHANGED');
  assert.deepEqual(index.inputs, INPUTS, 'PRESERVED_INPUT_BINDING');
  assert.deepEqual(index.referenceGroups, REFERENCE_GROUPS, 'REQUIRED_REFERENCE_OMITTED_OR_CHANGED');
  assert.ok(Array.isArray(index.references), 'REFERENCES_REQUIRED');
  const expectedPaths = [...new Set(Object.values(REFERENCE_GROUPS).flatMap(group => Object.values(group).flat()))].sort();
  assert.deepEqual(index.references.map(row => row.path).sort(), expectedPaths, 'REFERENCE_SET_MISMATCH');
  for (const row of index.references) {
    keys(row, ['path'], 'REFERENCE_SCHEMA');
    await repositoryFile(root, row.path);
  }
  const input = {};
  for (const [role, path] of Object.entries(INPUTS)) {
    const data = await readFile(await repositoryFile(root, path));
    assert.ok(inputDigests[role].includes(hash(data)), 'PRESERVED_INPUT_DIGEST_DRIFT: ' + role);
    input[role] = JSON.parse(data.toString('utf8'));
  }
  const { licenseAudit: audit, formalPreflight: preflight, engineApplicability: engine, candidateReceipt: candidate } = input;
  assert.deepEqual({ candidate: engine.candidate, productSourceCommit: audit.identity.productCommit,
    originalZipSha256: audit.identity.zipSha256, originalZipBytes: audit.identity.zipBytes,
    portableManifestSha256: audit.identity.manifestSha256 }, index.identity, 'AUDIT_IDENTITY_DRIFT');
  assert.deepEqual([engine.approval.productCommit, engine.approval.archiveSha256, engine.approval.archiveBytes, engine.approval.manifestSha256],
    [IDENTITY.productSourceCommit, IDENTITY.originalZipSha256, IDENTITY.originalZipBytes, IDENTITY.portableManifestSha256], 'C04_IDENTITY_DRIFT');
  assert.deepEqual([candidate.id, candidate.productCommit, candidate.sha256, candidate.bytes, candidate.payloadManifestSha256],
    Object.values(IDENTITY), 'CANDIDATE_RECEIPT_IDENTITY_DRIFT');
  // Preflight has no direct ZIP identity: bind its approved engine/date to the
  // SHA-pinned applicability approval and candidate receipt used by its reader.
  assert.equal(preflight.kind, 'WB08_C04_CANDIDATE_09_READ_ONLY_INPUTS', 'C04_PREFLIGHT_KIND');
  assert.deepEqual(preflight.admission.engine, { status: 'APPROVED', engineMode: engine.approval.engineMode,
    approvedOn: engine.approval.approvedOn }, 'C04_PREFLIGHT_ENGINE_BINDING');
  const { gAllowed, fullAllowed, ...admission } = index.tracks.C04;
  assert.equal(gAllowed, false); assert.equal(fullAllowed, false);
  const { engine: approvedEngine, ...preservedAdmission } = preflight.admission;
  assert.equal(approvedEngine.status, 'APPROVED');
  assert.deepEqual(admission, preservedAdmission, 'C04_PREFLIGHT_ADMISSION_DRIFT');
  for (const role of ['internalCandidateEvaluation', 'externalDistribution', 'productionCaseUse']) {
    const actual = index.tracks.C05[role], source = audit.qualifications[role];
    for (const key of Object.keys(actual).filter(key => key !== 'unknownGroups')) {
      assert.deepEqual(actual[key], source[key], 'C05_P1_QUALIFICATION_CONTRADICTION: ' + key);
    }
  }
  assert.deepEqual(audit.unknowns.map(row => ({ id: row.id, status: row.status })),
    UNKNOWN_GROUPS.map(id => ({ id, status: 'UNKNOWN' })), 'C05_UNKNOWN_GROUPS');
  assert.deepEqual(audit.qualifications.externalDistribution.blockers, UNKNOWN_GROUPS, 'C05_DISTRIBUTION_BLOCKERS');
  return { status: 'DRAFT_INDEX_CONSISTENT_NOT_SIGNED', referencesChecked: index.references.length,
    openGates: index.openGates.length, wb09Signed: false, independentFinalReview: 'PENDING',
    distributionAllowed: false, productionReady: false, gAllowed: false, fullAllowed: false };
}

export async function verifyRepositoryIndex({ repoRoot = repo } = {}) {
  const root = await realpath(resolve(repoRoot));
  const path = await repositoryFile(root, INDEX_PATH);
  return verifyHandoffIndex(JSON.parse(await readFile(path, 'utf8')), { repoRoot: root });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    assert.equal(process.argv.length, 2, 'NO_ARGUMENTS_SUPPORTED');
    console.log(JSON.stringify(await verifyRepositoryIndex(), null, 2));
  } catch (error) {
    console.error(JSON.stringify({ status: 'HANDOFF_INDEX_REFUSED', reason: error.code ?? 'INVALID_INDEX' }));
    process.exitCode = 1;
  }
}

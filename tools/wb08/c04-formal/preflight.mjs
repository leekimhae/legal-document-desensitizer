import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PADDLE_C09, PADDLE_OBSERVER_PATHS } from './applicability.mjs';
import { currentRootPattern } from './current-generation.mjs';
import { absent, keys, logicalName, metadataLimit, parseJson, plainPath, readPinned, sha256, under, validPin } from './pinned-files.mjs';
import { readCandidate09 } from './repair-admission.mjs';

const repo = resolve(import.meta.dirname, '../../..');
const specPath = 'contracts/acceptance/wb08-c04-formal-preflight.json';
const roles = ['ordinary', 'mineru'];
const ordinarySid = /^S-1-5-21-(?:[0-9]+-){3}[0-9]+$/u;
const jobSid = /^S-1-15-2-(?:[0-9]+-){6}[0-9]+$/u;
export const PERMISSION_PROBE = 'tools/wb08/c04-formal/permission-preflight.ps1';

export async function inspectBudget(originRoot, scope) {
  assert.ok(typeof scope?.runId === 'string' && /^[a-zA-Z0-9-]{1,80}$/u.test(scope.runId)
    && currentRootPattern.test(scope.generationRoot), 'NEW_C04_SCOPE_REQUIRED');
  assert.ok((await plainPath(originRoot)).isDirectory(), 'ORIGIN_ROOT_REQUIRED');
  const job = scope.job ?? 'g';
  assert.ok(job === 'g' || job === 'full', 'C04_BUDGET_JOB_REQUIRED');
  const dir = scope.generationRoot.slice(0, -'/generation'.length);
  const once = scope.once, output = scope.output;
  assert.ok(once === dir + '/' + job + '.once.json' && output === dir + '/execution', 'FIXED_C04_BUDGET_PATHS_REQUIRED');
  const paths = { generation: scope.generationRoot, once, output };
  const absentFlags = Object.fromEntries(await Promise.all(Object.entries(paths).map(async ([key, path]) =>
    [key, await absent(under(originRoot, path))])));
  return { runId: scope.runId, job, fresh: Object.values(absentFlags).every(Boolean), absent: absentFlags,
    onceState: absentFlags.once ? 'ABSENT' : 'PRESENT_NO_REUSE', maxStarts: 1, gAllowed: false, fullAllowed: false };
}

export function verifyPermissionPreflight(witness, expected) {
  assert.ok(witness?.schemaVersion === 1 && witness.kind === 'c04-acl-readonly-preflight'
    && witness.runId === expected.runId && witness.originRoot === expected.originRoot
    && witness.scriptSha256 === expected.scriptSha256 && sha256(expected.scriptSha256)
    && witness.accessCheck === 'READ_CONTROL_AND_WATCH_PARENT', 'PREFLIGHT_BINDING');
  assert.ok(witness.elevated === false && witness.tokenSid === expected.tokenSid && ordinarySid.test(expected.tokenSid),
    'ORDINARY_TOKEN_REQUIRED');
  assert.ok(keys(witness.roles, roles) && keys(expected.roots, roles) && keys(expected.jobSids, roles)
    && new Set(Object.values(expected.jobSids)).size === 2 && Object.values(expected.roots).every(path => typeof path === 'string')
    && new Set(Object.values(expected.roots).map(path => process.platform === 'win32' ? path.toLowerCase() : path)).size === 2,
  'DUAL_PERMISSION_REQUIRED');
  for (const role of roles) {
    const row = witness.roles[role];
    assert.ok(keys(row, ['target', 'daclSha256', 'parentWatchOpened', 'readControl', 'jobSidAbsent', 'expectedSid'])
      && row.target === expected.roots[role] && resolve(row.target) === row.target
      && row.expectedSid === expected.jobSids[role] && jobSid.test(row.expectedSid)
      && sha256(row.daclSha256) && row.parentWatchOpened === true && row.readControl === true
      && row.jobSidAbsent === true, 'DUAL_PERMISSION_REQUIRED: ' + role);
  }
  return true;
}

async function inspectInput(path, pin) {
  try {
    const result = await readPinned(path, pin);
    return { status: 'READY', path, bytes: result.bytes, sha256: result.sha256 };
  } catch (error) {
    return { status: error.code === 'ENOENT' ? 'MISSING' : error.code === 'ERR_ASSERTION' ? 'REFUSED' : 'UNREADABLE',
      path, reason: error.message };
  }
}

export async function auditCandidate09Preflight({ originRoot = repo, safeMirror,
  archiveRoot = resolve(originRoot, '../orca-wb08-smoke'), permissionEvidence } = {}) {
  const spec = parseJson((await readPinned(under(originRoot, specPath), undefined, { bufferLimit: 65536 })).data);
  assert.equal(spec.kind, 'WB08_C04_CANDIDATE_09_READ_ONLY_INPUTS');
  const { admission, localPermissionObservation } = spec;
  assert.deepEqual(admission.engine, { status: 'APPROVED', engineMode: PADDLE_C09.engineMode, approvedOn: PADDLE_C09.approvedOn },
    'CANDIDATE_09_ENGINE_DECISION_REQUIRED');
  assert.ok(safeMirror === undefined || safeMirror === spec.safeMirror, 'UNREGISTERED_SAFE_MIRROR');
  safeMirror = spec.safeMirror;
  const budget = await inspectBudget(originRoot, spec.draft);
  const samples = await Promise.all(spec.samples.map(async ({ format, path, originalPaths, generator, ...pin }) => {
    const paths = path ? [under(originRoot, path)] : originalPaths;
    const observations = await Promise.all(paths.map(path => inspectInput(path, pin)));
    const problem = observations.find(row => row.status === 'REFUSED' || row.status === 'UNREADABLE');
    const result = { format, expectedSha256: pin.sha256,
      status: problem?.status ?? (observations.some(row => row.status === 'READY') ? 'READY' : 'MISSING'), observations };
    if (generator) {
      const source = await inspectInput(under(originRoot, generator.path), { bytes: generator.sourceBytes, sha256: generator.sourceSha256 });
      result.generator = { ...generator, bytes: pin.bytes, outputSha256: pin.sha256, sourceStatus: source.status };
      if (result.status === 'MISSING' && source.status === 'READY') result.status = 'REPRODUCIBLE_NOT_STAGED';
    }
    return result;
  }));
  const lockEntries = await Promise.all(Object.entries(spec.locks).map(async ([engine, pin]) =>
    [engine, parseJson((await readPinned(under(originRoot, pin.path), pin, { bufferLimit: metadataLimit })).data)]));
  const { markitdown, mineru } = Object.fromEntries(lockEntries);
  const ownerPin = spec.safeMirrorOwner;
  const ownerPath = under(dirname(safeMirror), ownerPin.path);
  const safeMirrorOwner = await inspectInput(ownerPath, ownerPin);
  if (safeMirrorOwner.status === 'READY') {
    const owner = parseJson((await readPinned(ownerPath, ownerPin, { bufferLimit: 16384 })).data);
    assert.ok(owner.head === ownerPin.sourceHead && owner.root === safeMirror, 'SAFE_MIRROR_OWNER_BINDING');
  }
  const packaging = mineru.artifacts.filter(wheel => /^wheels\/packaging-[^/]+\.whl$/u.test(wheel.path));
  assert.equal(markitdown.artifacts.length, 35, 'ORIGINAL_MARKITDOWN_WHEEL_COUNT');
  assert.equal(packaging.length, 1, 'ORIGINAL_MINERU_PACKAGING_WHEEL_COUNT');
  const wheelPins = [
    ...markitdown.artifacts.map(wheel => ({ engine: 'markitdown', pin: wheel,
      path: '.runtime/markitdown-wheelhouse/' + logicalName(wheel.filename) })),
    ...packaging.map(wheel => ({ engine: 'mineru-lock-only', pin: wheel, path: '.runtime/mineru-artifacts/' + wheel.path })),
  ];
  const wheels = await Promise.all(wheelPins.map(async ({ engine, path, pin }) =>
    ({ engine, ...(await inspectInput(under(safeMirror, path), pin)) })));
  const candidate = await readCandidate09(originRoot);
  const candidateZip = await inspectInput(under(archiveRoot, candidate.archive), candidate);
  const fixedZip = await inspectInput(under(safeMirror, spec.fixedZip.path), spec.fixedZip);
  const localProbe = await inspectInput(under(originRoot, PERMISSION_PROBE), { sha256: localPermissionObservation.scriptSha256 });
  const dualPermission = { status: admission.formalPermission, localSynthetic: { ...localPermissionObservation, sourceStatus: localProbe.status } };
  if (localProbe.status !== 'READY') dualPermission.localSynthetic.status = 'CURRENT_PROBE_PIN_UNVERIFIED';
  if (permissionEvidence !== undefined) {
    const { path, pin, expected } = permissionEvidence;
    assert.ok(validPin(pin) && expected.runId === spec.draft.runId && expected.originRoot === originRoot, 'PREFLIGHT_BINDING');
    const formalTargets = Object.fromEntries(Object.entries(PADDLE_OBSERVER_PATHS).map(([role, target]) => [role, under(originRoot, target)]));
    assert.deepEqual(expected.roots, formalTargets, 'PREFLIGHT_FORMAL_TARGETS_REQUIRED');
    for (const target of Object.values(formalTargets)) assert.ok((await plainPath(target)).isDirectory(), 'PREFLIGHT_FORMAL_TARGETS_REQUIRED');
    await readPinned(under(originRoot, PERMISSION_PROBE), { sha256: expected.scriptSha256 });
    const witness = parseJson((await readPinned(under(originRoot, path), pin, { bufferLimit: 65536 })).data);
    verifyPermissionPreflight(witness, expected);
    dualPermission.status = 'READ_ONLY_WITNESS_VERIFIED';
  }
  const gBlockers = [];
  if (admission.formalGAuthorization !== 'APPROVED') gBlockers.push('NO_FORMAL_G_AUTHORIZATION');
  if (admission.owningGeneration !== 'BOUND') gBlockers.push('OWNING_GENERATION_NOT_BOUND');
  if (admission.producerAndResources !== 'BOUND') gBlockers.push('PADDLE_C09_PRODUCER_AND_RESOURCES_NOT_BOUND');
  if (admission.c01c02Dependencies !== 'CLEARED') gBlockers.push('C01_C02_DEPENDENCIES_NOT_CLEARED');
  if (!budget.fresh) gBlockers.push('C04_SCOPE_ALREADY_PRESENT');
  const missingSamples = samples.filter(row => row.status !== 'READY');
  if (missingSamples.length === 1 && missingSamples[0].status === 'REPRODUCIBLE_NOT_STAGED') gBlockers.push('ORIGINAL_PDF_NOT_STAGED');
  else if (missingSamples.length > 0) gBlockers.push('ORIGINAL_FOUR_FORMATS_INCOMPLETE');
  if (safeMirrorOwner.status !== 'READY' || wheels.some(row => row.status !== 'READY')
    || fixedZip.status !== 'READY' || candidateZip.status !== 'READY') gBlockers.push('PINNED_OFFLINE_INPUTS_INCOMPLETE');
  if (dualPermission.status !== 'READ_ONLY_WITNESS_VERIFIED') gBlockers.push('DUAL_PERMISSION_UNVERIFIED');
  const fullBlockers = [];
  if (admission.formalGResult !== 'PASSED_SAME_VERSION') fullBlockers.push('SAME_VERSION_FORMAL_G_NOT_PASSED');
  if (admission.formalFullAuthorization !== 'APPROVED') fullBlockers.push('NO_FORMAL_FULL_AUTHORIZATION');
  return { kind: spec.kind, originRoot, samples, safeMirrorOwner, wheels, fixedZip, candidateZip, dualPermission,
    admission: { ...admission, formalPermission: dualPermission.status }, starts: admission.starts, originalLimits: spec.originalLimits, budget,
    gBlockers, fullBlockers, blockers: [...gBlockers, ...fullBlockers], gAllowed: false, fullAllowed: false };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 2, 'NO_EXECUTION_FLAGS');
  const archiveRoot = process.env.WB08_PADDLE_ARCHIVE_ROOT;
  const result = await auditCandidate09Preflight({ archiveRoot: archiveRoot ? resolve(archiveRoot) : undefined });
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

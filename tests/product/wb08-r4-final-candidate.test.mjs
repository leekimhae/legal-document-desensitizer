import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { measureBuffer } from '../../tools/portable/zip-write.mjs';
import { writeStreamZip } from '../../tools/portable/stream-zip.mjs';

const moduleUrl = new URL('../../tools/wb08/build-r4-final-candidate.mjs', import.meta.url);
const realManifestSha = '8f2c89c6503b1bbc540ee4b7c3f10d2ee502bcf148aad215f50cb0308aa4d997';
const paths = ['out/native/MineruHost.exe', 'references/mineru/ocr-policy.json', '使用说明.txt', '便携清单.json'];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const pin = bytes => ({ bytes: bytes.length, sha256: sha(bytes) });
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
function manifest(entries) {
  let bytes = 0, raw;
  for (let n = 0; n < 16; n++) {
    raw = json({ schemaVersion: 1, selfDigestExcluded: paths[3], declaredEntries: entries.length + 1,
      declaredBytes: bytes, entries });
    const next = entries.reduce((total, row) => total + row.bytes, raw.length);
    if (bytes === next) return raw;
    bytes = next;
  }
  throw Error('FIXTURE_MANIFEST_DID_NOT_CONVERGE');
}
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'wb08-r4-map-')), baseRoot = join(dir, 'base'), overlayRoot = join(dir, 'overlay');
  const old = new Map([[paths[0], Buffer.from('old-host')], [paths[1], Buffer.from('old-policy')],
    [paths[2], Buffer.from('old-readme')], ['unchanged.bin', Buffer.from('same binary\0bytes')]]);
  const after = new Map([[paths[0], Buffer.from('new-host')], [paths[1], Buffer.from('new-policy')], [paths[2], Buffer.from('new-readme')]]);
  const rows = [...old].map(([path, data]) => ({ path, role: path.endsWith('.exe') ? 'native' : 'basis', ...measureBuffer(data, 'store') }));
  const cleanRows = rows.map(({ path, role, bytes, sha256 }) => ({ path, role, bytes, sha256 }));
  const beforeManifest = manifest(cleanRows); old.set(paths[3], beforeManifest);
  const afterManifest = manifest(cleanRows.map(row => after.has(row.path) ? { ...row, ...pin(after.get(row.path)) } : row));
  after.set(paths[3], afterManifest);
  const write = (root, files) => { for (const [path, data] of files) { const full = join(root, path); mkdirSync(dirname(full), { recursive: true }); writeFileSync(full, data); } };
  write(baseRoot, old); write(overlayRoot, after);
  const originalRows = [...rows, { path: paths[3], role: 'generated', ...measureBuffer(beforeManifest, 'store') }]
    .map(row => ({ path: row.path, role: row.role, bytes: row.bytes, crc: row.crc, sha256: row.sha256 }));
  const component = { entries: paths.map(path => ({ path, before: pin(old.get(path)), after: pin(after.get(path)) })) };
  return { dir, baseRoot, overlayRoot, originalRows, beforeManifest, afterManifest, component,
    expectedCount: 5, expectedBytes: JSON.parse(afterManifest).declaredBytes, old, after };
}

test('fixed CLI refuses no-argument build before inspecting carrier sources', async () => {
  const module = await import(moduleUrl);
  assert.throws(() => module.runCli([]), /ACTUAL_NOMODEL_AND_INDEPENDENT_REVIEW_REQUIRED/);
  for (const args of [['--root', 'x'], ['--build'], ['--prepare', 'x']]) {
    assert.throws(() => module.runCli(args), /FIXED_R4_COMMAND_REQUIRED/);
  }
});

test('mapped software streams and pins every source without copying the base tree', async () => {
  const { prepareMappedSoftware, verifyWrittenZip } = await import(moduleUrl);
  const f = fixture(), before = [...f.old].map(([path, data]) => [path, sha(data)]);
  const mapped = await prepareMappedSoftware(f);
  assert.equal(mapped.rows.length, 5);
  assert.deepEqual(mapped.changedPaths, paths);
  assert.equal(mapped.rows.find(row => row.path === 'unchanged.bin').source, join(f.baseRoot, 'unchanged.bin'));
  for (const path of paths) assert.equal(mapped.rows.find(row => row.path === path).source, join(f.overlayRoot, path));
  const entries = mapped.rows.map(row => ({ ...row, name: 'WB08终测-20261112/软件/法律文书脱敏助手-便携版/' + row.path }));
  const output = join(f.dir, 'tiny.zip'); await writeStreamZip({ output, entries });
  const checked = await verifyWrittenZip({ zipPath: output, entries, evidenceDirectory: join(f.dir, 'verified') });
  assert.equal(checked.status, 'R4_FULL_CARRIER_READBACK_PASS_NOT_ACCEPTANCE');
  assert.equal(checked.members, 5);
  assert.equal(checked.sha256, sha(readFileSync(output)));
  assert.equal(checked.productionReady, false);
  for (const [path, digest] of before) assert.equal(sha(readFileSync(join(f.baseRoot, path))), digest);
});

test('source/overlay drift, metadata drift and extra files fail closed before ZIP creation', async () => {
  const { prepareMappedSoftware } = await import(moduleUrl);
  for (const mode of ['base', 'overlay', 'record', 'extra', 'manifest']) {
    const f = fixture();
    if (mode === 'base') writeFileSync(join(f.baseRoot, 'unchanged.bin'), 'drift');
    if (mode === 'overlay') writeFileSync(join(f.overlayRoot, paths[0]), 'drift');
    if (mode === 'record') f.originalRows[0].sha256 = 'f'.repeat(64);
    if (mode === 'extra') writeFileSync(join(f.baseRoot, 'foreign.bin'), 'foreign');
    if (mode === 'manifest') f.afterManifest = Buffer.from('unexpected');
    await assert.rejects(prepareMappedSoftware(f), /PIN|MANIFEST|SOURCE|TREE/);
    assert.equal(existsSync(join(f.dir, 'tiny.zip')), false);
  }
});

test('independent ZIP verification refuses forged member contents and existing evidence', async () => {
  const { verifyWrittenZip } = await import(moduleUrl);
  const dir = mkdtempSync(join(tmpdir(), 'wb08-r4-verify-')), data = Buffer.from('correct');
  const entries = [{ name: 'root/file.txt', data, ...measureBuffer(data, 'store') }], zipPath = join(dir, 'tiny.zip');
  await writeStreamZip({ output: zipPath, entries });
  await assert.rejects(verifyWrittenZip({ zipPath, entries: [{ ...entries[0], sha256: '0'.repeat(64) }], evidenceDirectory: join(dir, 'bad') }), /READBACK/);
  const existing = join(dir, 'existing'); mkdirSync(existing);
  await assert.rejects(verifyWrittenZip({ zipPath, entries, evidenceDirectory: existing }), /NEW_EVIDENCE/);
});

test('public process guard is explicit and never creates a candidate', () => {
  const child = spawnSync(process.execPath, [fileURLToPath(moduleUrl)], { encoding: 'utf8', timeout: 10000 });
  assert.equal(child.status, 1);
  assert.match(child.stderr, /ACTUAL_NOMODEL_AND_INDEPENDENT_REVIEW_REQUIRED/);
});

function gateFixture() {
  const task = 'WB08-R4-FULL-CANDIDATE-20261113', root = 'C:\\WB08独立验收-R4-20261113\\WB08终测-20261112\\软件\\法律文书脱敏助手-便携版';
  const sid = 'S-1-5-21-2495684262-3924623351-999977332-1001';
  const token = { identity: 'DESKTOP-NTBK127\\小李', userProfile: 'C:\\Users\\小李', sessionId: 1,
    userInteractive: true, tokenElevation: false, isInRoleAdministrator: false, tokenIntegrityRid: 8192, sid, targetUserSid: sid };
  const pins = Object.fromEntries(['assemblerSha256', 'metadataModuleSha256', 'entryManifestSha256', 'outerRecordsSha256',
    'softwareRecordsSha256', 'preparationSha256', 'deploymentReceiptSha256', 'nativeReceiptSha256', 'independentReviewSha256'].map((name, i) => [name, sha(Buffer.from(String(i)))]));
  return { pins, approval: { schemaVersion: 1, task, approvedForFullCarrierBuild: true, sourceManifestSchemaChanged: false, modelBudgetChanged: false, ...pins },
    deployment: { status: 'DEPLOYED_NOMODEL_PACKAGECHECK_PASS', softwareRoot: root,
      componentManifestSha256: '7ff815b18515ec9895c8ab44335e318b3db8a5d1c8499386629ed8eabcc262d6',
      sourceZipSha256: 'a4fe930a5a6374fb5a2f4f547302660b579814cd6aeb521a7d5bc0c41962578a', extractedFiles: 30475, overlayFiles: 4,
      mainProcess: { naturalExit: true, captureComplete: true, exitCode: 0, stderrBytes: 0 },
      packageCheck: { passed: true, report: { counts: { verifiedEntries: 30447 } } },
      softwareTotals: { files: 30448, bytes: 3848758592 }, nativeLifecycleInvoked: false, ocrInvoked: false,
      identity: token, ownerReadback: Array.from({ length: 15 }, () => ({ ownerSid: sid })) },
    native: { status: 'PASS_NATIVE_ISOLATION_PREFLIGHT_ONLY', candidateScope: 'r4-component', noModelOnly: true,
      completeCandidate: false, cleanup: true, candidate: { installRoot: root, softwareManifestSha256: realManifestSha },
      candidatePinAudit: { hostSha256: '4869a86fed6234e89ae17f010722ab517a6551ea54f713e687309567691e1789', policySha256: '88ad3e0ff803fc115108a4aec9072d1485b1b3c898cf835dc6670e30096950c6' },
      token, outcome: { passed: true, cleanupConfirmed: true, naturalHostExit: true, hostExitCode: 0, forcedTermination: false } },
    review: { schemaVersion: 1, task, reviewed: true, blockingFindings: 0, ...pins } };
}

test('actual NoModel plus independent review and separate Root pins are all mandatory', async () => {
  const { validateBuildGate } = await import(moduleUrl);
  assert.equal(validateBuildGate(gateFixture()), true);
  const changes = [
    f => { f.approval.approvedForFullCarrierBuild = false; }, f => { f.approval.modelBudgetChanged = true; },
    f => { f.approval.sourceManifestSchemaChanged = true; }, f => { f.approval.entryManifestSha256 = 'f'.repeat(64); },
    f => { f.deployment.status = 'PENDING'; }, f => { f.deployment.mainProcess.naturalExit = false; },
    f => { f.deployment.packageCheck.report.counts.verifiedEntries--; }, f => { f.deployment.ownerReadback.pop(); },
    f => { f.deployment.identity.tokenElevation = true; }, f => { f.deployment.ocrInvoked = true; },
    f => { f.native.status = 'FAIL_NATIVE_ISOLATION_PREFLIGHT'; }, f => { f.native.status = 'STARTING'; },
    f => { f.native.cleanup = false; }, f => { f.native.outcome.cleanupConfirmed = false; },
    f => { f.native.outcome.naturalHostExit = false; }, f => { f.native.candidate.softwareManifestSha256 = '0'.repeat(64); },
    f => { f.native.candidatePinAudit.hostSha256 = 'f'.repeat(64); }, f => { f.native.token.sessionId = 0; },
    f => { f.review.reviewed = false; }, f => { f.review.blockingFindings = 1; },
    f => { f.review.softwareRecordsSha256 = '0'.repeat(64); },
  ];
  for (const change of changes) { const f = gateFixture(); change(f); assert.throws(() => validateBuildGate(f)); }
});

test('R4 path rules use its actual expanded root and reject Windows aliases', async () => {
  const { assertR4Names } = await import(moduleUrl);
  for (const names of [['../escape'], ['root/a:stream'], ['root/NUL.txt'], ['root/a', 'root/A'], ['root/a', 'root/a/b'], ['root/' + 'x'.repeat(250)]]) {
    assert.throws(() => assertR4Names(names));
  }
  assertR4Names(['WB08终测-20261112/软件/法律文书脱敏助手-便携版/out/native/MineruHost.exe']);
});

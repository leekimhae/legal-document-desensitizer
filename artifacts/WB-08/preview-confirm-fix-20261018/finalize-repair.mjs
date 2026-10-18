import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measureBuffer, writeArchive } from '../../../tools/portable/zip-write.mjs';
import { readCentralDirectory, readEntry } from '../../../tools/portable/zip-read.mjs';
import { BASE_MANIFEST_SHA, BASE_PRODUCT_COMMIT, DEFAULT_SOURCE_ROOT, HERE, MAIN_PATHS, PATHS, PURPOSE, SCOPE, TASK_ROOT, readBaseline } from './build-repair.mjs';

export const SOURCE_HEAD = '20b56243bff53b72ff29b73a6261448e18130cbd';
export const CANDIDATE_MANIFEST_SHA = 'ccdb7576a1f440c46162d97ed1a9fb12f93cb657819d04b571d878fd77479e2e';
export const WINDOW_CHUNK_SHA = '15b6f9387aa3a2c6f7d504981199ac65ff0a0bfb4b682cbc12fddbcad46ac43a';
export const PROFILE = 'WB08_PREVIEW_CONFIRM_MAIN_STATUS_ONLY';
export const VERIFICATION_SCOPE = 'main-readiness-negative-empty-case-and-repair-installer';
export const ARCHIVE_NAME = 'WB08-preview-confirm-repair-20b56243.zip';
export const ZIP_MEMBERS = ['apply-repair.ps1', 'apply-repair.cmd', 'repair-prerequisites.json', 'repair-contract.json', 'README.txt', ...PATHS.map(path => 'payload/' + path)];
const CHECKS = ['portableSelfCheck', 'actualElectronEmptyProbe', 'installerRegression', 'mappedPayloadHandlers', 'physicalPackagePins'];
const GATES = ['functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady'];
const LIMITATIONS = {
  oldRegionChain: 'NOT_COMPLETED_EXTRA_SCOPE',
  actualPositiveConfirmation: 'NOT_PROVEN_BY_EMPTY_CASE_PROBE',
  wholeUiAcceptance: 'NOT_ESTABLISHED_BY_THIS_PROFILE',
  targetMachineRetest: 'PENDING',
  signatureRetest: 'PENDING',
};
const hash = raw => createHash('sha256').update(raw).digest('hex');
const fingerprint = raw => ({ bytes: raw.length, sha256: hash(raw) });
const jsonRaw = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const FINAL_README = Buffer.from('WB08 预览确认提示修复补丁\r\n\r\n'
  + '目标：C:\\Users\\T\\Desktop\\WB08-1018简化\\法律文书脱敏助手-便携版\r\n'
  + '1. 正常关闭卷宗工作台及关联窗口，再双击 apply-repair.cmd。\r\n'
  + '2. 等待结果 APPLIED 或 ALREADY_APPLIED，Repair exit code 为 0。\r\n'
  + '3. 重新打开原工作区，按主任务给定步骤复测；现有工作区、解析结果、决定与已发布版本保留，无需重新解析。\r\n'
  + '若出现其他代码，请保留本工具、报告及备份目录；不要手动覆盖或删除备份。\r\n\r\n'
  + '只替换四个 Main 文件、使用说明与便携清单，清单最后写入；保留 C3 OCR/Python/native。\r\n'
  + '本轮范围包括就绪状态与确认记录绑定、安装器回归、本地包自检和本地空案未确认阻断。\r\n'
  + '本地空案结果不能证明实际案件的确认正例或完整界面验收；T 电脑、签署与完整旧区域长链另行记录。\r\n'
  + '本补丁不包含 OCR 提速或图片遮挡范围调整，不提升整体功能、正式验收、分发或生产门禁。\r\n');

function shape(value, keys, code) {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value), code);
  assert.deepEqual(Object.keys(value).sort(), keys.toSorted(), code);
}
function plain(file) {
  const absolute = resolve(file);
  for (let current = absolute; ; current = dirname(current)) { if (existsSync(current)) assert.equal(lstatSync(current).isSymbolicLink(), false, 'PATH_REPARSE'); if (current === dirname(current)) break; }
  return absolute;
}
function inside(file, root) { return file === root || file.startsWith(root + sep); }
function readPlain(file) {
  file = plain(file); const stat = lstatSync(file); assert.ok(stat.isFile() && stat.size <= 33554432, 'FILE_BUDGET'); return readFileSync(file);
}
function writeOwned(file, raw) {
  file = plain(file); assert.ok(inside(file, resolve(HERE)), 'OUTPUT_SCOPE'); mkdirSync(dirname(file), { recursive: true });
  if (existsSync(file)) assert.deepEqual(readFileSync(file), raw, 'EXISTING_ARTIFACT_DIFFERS: ' + file); else writeFileSync(file, raw, { flag: 'wx' });
}
function assertPin(pin, code) {
  shape(pin, ['bytes', 'sha256'], code); assert.ok(Number.isSafeInteger(pin.bytes) && pin.bytes >= 0 && pin.bytes <= 33554432, code); assert.match(pin.sha256, /^[a-f0-9]{64}$/, code);
}
function assertMemberMap(files) {
  assert.ok(files instanceof Map, 'ZIP_MEMBER_MAP'); assert.deepEqual([...files.keys()].sort(), ZIP_MEMBERS.toSorted(), 'ZIP_MEMBER_SET');
  for (const [name, raw] of files) { assert.ok(!name.startsWith('/') && !name.includes('\\') && !name.includes(':') && !name.split('/').some(part => part === '..' || part === '.' || part === ''), 'ZIP_MEMBER_PATH'); assert.ok(Buffer.isBuffer(raw) && raw.length > 0 && raw.length <= 33554432, 'ZIP_MEMBER_BYTES'); }
}
function draftContext(input) {
  assertMemberMap(input.files); assert.ok(Buffer.isBuffer(input.draftReceiptRaw) && Buffer.isBuffer(input.baseManifestRaw), 'DRAFT_INPUTS');
  assert.equal(hash(input.baseManifestRaw), BASE_MANIFEST_SHA, 'DRAFT_BASE');
  const receipt = JSON.parse(input.draftReceiptRaw), contract = JSON.parse(input.files.get('repair-contract.json'));
  assert.equal(receipt.schemaVersion, 1, 'DRAFT_RECEIPT'); assert.equal(receipt.finalized, false, 'DRAFT_RECEIPT'); assert.equal(receipt.zipCreated, false, 'DRAFT_RECEIPT');
  assert.equal(receipt.mainSource.sourceHead, SOURCE_HEAD, 'DRAFT_SOURCE'); assert.equal(receipt.retainedC3Runtime.sourceCommit, BASE_PRODUCT_COMMIT, 'DRAFT_RUNTIME'); assert.equal(receipt.retainedC3Runtime.baselineManifest.sha256, BASE_MANIFEST_SHA, 'DRAFT_RUNTIME');
  assert.equal(contract.finalized, false, 'DRAFT_ALREADY_PROMOTED'); assert.equal(contract.productSourceCommit, SOURCE_HEAD, 'DRAFT_SOURCE'); assert.equal(contract.purpose, PURPOSE, 'DRAFT_PURPOSE'); assert.equal(contract.verificationScope, SCOPE, 'DRAFT_SCOPE');
  for (const key of ['functionalAcceptance', 'distributionAllowed', 'productionReady']) assert.equal(contract[key], false, 'DRAFT_GATE');
  assert.deepEqual(contract.entries.map(row => row.path), PATHS, 'DRAFT_ENTRIES'); assert.equal(contract.prerequisites.length, 106, 'DRAFT_PREREQUISITES');
  assert.deepEqual(JSON.parse(input.files.get('repair-prerequisites.json')), contract.prerequisites, 'DRAFT_PREREQUISITES');
  assert.deepEqual(receipt.package.entries, contract.entries, 'DRAFT_ENTRIES'); assert.deepEqual(receipt.retainedC3Runtime.prerequisites, contract.prerequisites, 'DRAFT_PREREQUISITES');
  for (const row of contract.entries) assert.deepEqual(fingerprint(input.files.get('payload/' + row.path)), row.next, 'DRAFT_PAYLOAD: ' + row.path);
  const manifestRaw = input.files.get('payload/便携清单.json'), manifest = JSON.parse(manifestRaw), base = JSON.parse(input.baseManifestRaw);
  assert.equal(hash(manifestRaw), CANDIDATE_MANIFEST_SHA, 'DRAFT_MANIFEST'); assert.equal(hash(input.files.get('payload/' + MAIN_PATHS[1])), WINDOW_CHUNK_SHA, 'DRAFT_WINDOW');
  assert.equal(manifest.declaredEntries, 30449, 'DRAFT_COUNT'); assert.equal(manifest.declaredBytes, 3847362547, 'DRAFT_TOTAL'); assert.equal(manifest.declaredBytes, manifest.entries.reduce((sum, row) => sum + row.bytes, 0) + manifestRaw.length, 'DRAFT_TOTAL');
  assert.deepEqual(manifest.entries.map(row => row.path), base.entries.map(row => row.path), 'DRAFT_ENTRY_SET');
  for (let index = 0; index < base.entries.length; index++) if (![...MAIN_PATHS, '使用说明.txt'].includes(base.entries[index].path)) assert.deepEqual(manifest.entries[index], base.entries[index], 'DRAFT_RETAINED_C3');
  return { sourceHead: SOURCE_HEAD, baseManifestSha256: BASE_MANIFEST_SHA, candidateManifestSha256: CANDIDATE_MANIFEST_SHA, windowChunkSha256: WINDOW_CHUNK_SHA, helperScriptSha256: hash(input.files.get('apply-repair.ps1')), draftReceipt: fingerprint(input.draftReceiptRaw), draftFiles: ZIP_MEMBERS.map(path => ({ path, ...fingerprint(input.files.get(path)) })) };
}
export function readDraftInputs() {
  const files = new Map(ZIP_MEMBERS.map(name => [name, readPlain(join(HERE, 'repair-bundle', name))]));
  const input = { files, draftReceiptRaw: readPlain(join(HERE, 'draft-receipt.json')), baseManifestRaw: readBaseline().raw }; draftContext(input); return input;
}
export function receiptTemplate(input) {
  const context = draftContext(input), common = () => ({ exitCode: null, evidence: [] });
  return { schemaVersion: 1, sourceHead: context.sourceHead, verificationScope: VERIFICATION_SCOPE, baseManifestSha256: context.baseManifestSha256, candidateManifestSha256: context.candidateManifestSha256, draftReceipt: context.draftReceipt, draftFiles: context.draftFiles,
    checks: {
      portableSelfCheck: { ...common(), conclusion: 'PORTABLE-SELF-CHECK-OK', manifestSha256: context.candidateManifestSha256 },
      actualElectronEmptyProbe: { ...common(), scope: 'empty-case-negative-only', runtime: 'electron', ready: false, blockers: ['PREVIEW_NOT_CONFIRMED'], freshDigestEchoBlocked: null, positiveConfirmationProven: false, manifestSha256: context.candidateManifestSha256, windowChunkSha256: context.windowChunkSha256 },
      installerRegression: { ...common(), passed: null, failed: 0, skipped: 0, cancelled: 0, helperScriptSha256: context.helperScriptSha256 },
      mappedPayloadHandlers: { ...common(), passed: null, failed: 0, skipped: 0, cancelled: 0, windowChunkSha256: context.windowChunkSha256 },
      physicalPackagePins: { ...common(), verified: null, mismatched: 0, missing: 0, manifestSha256: context.candidateManifestSha256 },
    }, limitations: { ...LIMITATIONS }, functionalAcceptance: false, formalAcceptance: false, distributionAllowed: false, productionReady: false };
}
export function verifyRootReceipt(receipt, input, readEvidence) {
  const expected = receiptTemplate(input);
  shape(receipt, Object.keys(expected), 'VERIFICATION_SHAPE'); assert.equal(receipt.schemaVersion, 1, 'VERIFICATION_SCHEMA');
  for (const key of ['sourceHead', 'verificationScope', 'baseManifestSha256', 'candidateManifestSha256']) assert.equal(receipt[key], expected[key], 'VERIFICATION_BINDING: ' + key);
  assert.deepEqual(receipt.draftReceipt, expected.draftReceipt, 'VERIFICATION_DRAFT_RECEIPT'); assert.deepEqual(receipt.draftFiles, expected.draftFiles, 'VERIFICATION_DRAFT_FILES');
  for (const key of GATES) assert.equal(receipt[key], false, 'VERIFICATION_GATE');
  assert.deepEqual(receipt.limitations, LIMITATIONS, 'VERIFICATION_LIMITATIONS'); shape(receipt.checks, CHECKS, 'VERIFICATION_CHECKS');
  const evidence = [];
  for (const key of CHECKS) {
    const check = receipt.checks[key], template = expected.checks[key]; shape(check, Object.keys(template), 'VERIFICATION_CHECK_SHAPE: ' + key); assert.equal(check.exitCode, 0, 'VERIFICATION_EXIT: ' + key);
    for (const field of Object.keys(template)) if (!['exitCode', 'evidence', 'passed', 'verified', 'blockers', 'freshDigestEchoBlocked'].includes(field)) assert.deepEqual(check[field], template[field], 'VERIFICATION_RESULT: ' + key + '.' + field);
    if (key === 'installerRegression') assert.equal(check.passed, 29, 'VERIFICATION_INSTALLER_COUNT');
    if (key === 'mappedPayloadHandlers') assert.equal(check.passed, 17, 'VERIFICATION_HANDLER_COUNT');
    if (key === 'physicalPackagePins') assert.equal(check.verified, 112, 'VERIFICATION_PIN_COUNT');
    if (key === 'actualElectronEmptyProbe') { assert.ok(Array.isArray(check.blockers) && check.blockers.includes('PREVIEW_NOT_CONFIRMED') && new Set(check.blockers).size === check.blockers.length && check.blockers.every(value => typeof value === 'string'), 'VERIFICATION_EMPTY_BLOCKERS'); assert.equal(check.freshDigestEchoBlocked, true, 'VERIFICATION_FRESH_DIGEST_ECHO'); }
    assert.ok(Array.isArray(check.evidence) && check.evidence.length > 0 && check.evidence.length <= 8, 'EVIDENCE_REQUIRED: ' + key);
    const seen = new Set();
    for (const pin of check.evidence) {
      shape(pin, ['path', 'bytes', 'sha256'], 'EVIDENCE_SHAPE'); assert.equal(typeof pin.path, 'string', 'EVIDENCE_PATH'); assert.ok(/^[A-Za-z]:[\\/]/.test(pin.path), 'EVIDENCE_ABSOLUTE_PATH'); assert.equal(seen.has(pin.path), false, 'EVIDENCE_DUPLICATE'); seen.add(pin.path);
      assertPin({ bytes: pin.bytes, sha256: pin.sha256 }, 'EVIDENCE_PIN');
      const raw = readEvidence(pin.path); assert.ok(Buffer.isBuffer(raw), 'EVIDENCE_UNAVAILABLE'); assert.deepEqual(fingerprint(raw), { bytes: pin.bytes, sha256: pin.sha256 }, 'EVIDENCE_CHANGED'); evidence.push({ check: key, ...pin });
    }
  }
  return { profile: PROFILE, verificationScope: VERIFICATION_SCOPE, sourceHead: SOURCE_HEAD, checksVerified: CHECKS.length, evidenceFilesVerified: evidence.length, evidence, actualPositiveConfirmationProven: false, wholeUiAcceptance: false, targetMachineRetest: 'PENDING', signatureRetest: 'PENDING', oldRegionChain: LIMITATIONS.oldRegionChain, functionalAcceptance: false, formalAcceptance: false, distributionAllowed: false, productionReady: false };
}
export function composeFinalFiles(input, verificationReceipt, readEvidence) {
  const summary = verifyRootReceipt(verificationReceipt, input, readEvidence), contract = JSON.parse(input.files.get('repair-contract.json')); contract.finalized = true;
  const files = new Map(ZIP_MEMBERS.map(name => [name, Buffer.from(input.files.get(name))])); files.set('repair-contract.json', jsonRaw(contract)); files.set('README.txt', Buffer.from(FINAL_README)); assertMemberMap(files); return { files, summary };
}
export function buildZipPlan(files) { assertMemberMap(files); return ZIP_MEMBERS.map(name => ({ name, ...measureBuffer(files.get(name), 'deflate') })); }
export function assertArchiveReadback(readback, files) {
  assertMemberMap(files); assert.deepEqual(readback.names.toSorted(), ZIP_MEMBERS.toSorted(), 'ZIP_CENTRAL_MEMBERS'); assert.equal(new Set(readback.names).size, ZIP_MEMBERS.length, 'ZIP_CENTRAL_DUPLICATE');
  assert.deepEqual(readback.entries.map(row => row.name).toSorted(), ZIP_MEMBERS.toSorted(), 'ZIP_READ_MEMBERS');
  for (const row of readback.entries) { const raw = files.get(row.name); assert.equal(row.crcAgrees, true, 'ZIP_CRC'); assert.equal(row.sizeAgrees, true, 'ZIP_SIZE_FLAG'); assert.equal(row.size, raw.length, 'ZIP_SIZE'); assert.equal(row.sha256, hash(raw), 'ZIP_SHA'); }
  return { members: ZIP_MEMBERS.length, crcSizeShaVerified: true };
}
function evidenceReader(file) {
  file = plain(file); const roots = [resolve(HERE), resolve(TASK_ROOT), resolve(DEFAULT_SOURCE_ROOT, '.task-work/WB08-PREVIEW-CONFIRM-01')]; assert.ok(roots.some(root => inside(file, root)), 'EVIDENCE_ROOT_SCOPE'); return readPlain(file);
}
export function verifyOnly(verificationPath) {
  assert.equal(typeof verificationPath, 'string', 'ROOT_VERIFICATION_RECEIPT_REQUIRED'); const input = readDraftInputs(), verificationRaw = evidenceReader(verificationPath), receipt = JSON.parse(verificationRaw); const summary = verifyRootReceipt(receipt, input, evidenceReader);
  return { input, receipt, verificationRaw, summary };
}
export async function finalizeRepair({ verificationPath }) {
  // No output is written until the complete root receipt and all evidence pins pass.
  const verified = verifyOnly(verificationPath), final = composeFinalFiles(verified.input, verified.receipt, evidenceReader);
  const archive = plain(join(HERE, ARCHIVE_NAME)), finalRoot = plain(join(HERE, 'final-bundle')); assert.equal(existsSync(archive), false, 'ZIP_ALREADY_EXISTS');
  for (const [name, raw] of final.files) writeOwned(join(finalRoot, name), raw);
  for (const [name, raw] of final.files) assert.deepEqual(readPlain(join(finalRoot, name)), raw, 'FINAL_BUNDLE_CHANGED');
  await writeArchive(archive, buildZipPlan(final.files));
  const readback = { names: readCentralDirectory(archive).map(row => row.name), entries: ZIP_MEMBERS.map(name => { const row = readEntry(archive, name); return { name, size: row.bytes, sha256: row.sha256, crcAgrees: row.crcAgrees, sizeAgrees: row.sizeAgrees }; }) };
  const zipCheck = assertArchiveReadback(readback, final.files);
  assert.deepEqual(evidenceReader(verificationPath), verified.verificationRaw, 'ROOT_VERIFICATION_RECEIPT_CHANGED'); verifyRootReceipt(verified.receipt, verified.input, evidenceReader);
  const identity = { schemaVersion: 1, status: 'SCOPED_MAIN_REPAIR_FINALIZED_ZIP_VERIFIED_T_RETEST_PENDING', profile: PROFILE, sourceHead: SOURCE_HEAD, retainedRuntimeSourceCommit: BASE_PRODUCT_COMMIT, baseManifestSha256: BASE_MANIFEST_SHA, candidateManifestSha256: CANDIDATE_MANIFEST_SHA, finalBundle: finalRoot, archive: { path: archive, ...fingerprint(readPlain(archive)), ...zipCheck }, rootVerificationReceipt: { path: resolve(verificationPath), ...fingerprint(verified.verificationRaw) }, checks: final.summary, finalFiles: ZIP_MEMBERS.map(path => ({ path, ...fingerprint(final.files.get(path)) })), draftPreserved: true, actualPositiveConfirmationProvenByEmptyProbe: false, wholeUiAcceptance: false, targetMachineRetested: false, signatureRetested: false, functionalAcceptance: false, formalAcceptance: false, distributionAllowed: false, productionReady: false };
  writeOwned(join(HERE, 'delivery-identity.json'), jsonRaw(identity)); return identity;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2); assert.ok(['--receipt-template', '--verify-only', '--finalize'].includes(args[0]), 'Explicit receipt-template, verify-only or finalize mode required');
  if (args[0] === '--receipt-template') { assert.equal(args.length, 1, 'CLI_ARGUMENT'); console.log(JSON.stringify(receiptTemplate(readDraftInputs()), null, 2)); }
  else { assert.equal(args.length, 3, 'CLI_ARGUMENT'); assert.equal(args[1], '--verification-receipt', 'CLI_ARGUMENT'); if (args[0] === '--verify-only') { const result = verifyOnly(args[2]); console.log(JSON.stringify({ status: 'ROOT_RECEIPT_VERIFIED_NO_OUTPUT_WRITTEN', ...result.summary, finalized: false, zipCreated: false }, null, 2)); } else console.log(JSON.stringify(await finalizeRepair({ verificationPath: args[2] }), null, 2)); }
}

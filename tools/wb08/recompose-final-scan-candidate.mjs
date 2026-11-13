// Fixed WB08 carrier recomposition. Large members are never inflated or buffered:
// their original local records are copied in 64 KiB chunks and bound to A4's SHA.
// Only the five reviewed metadata payloads (each <= 16 MiB) are recompressed.
import { openSync, closeSync, readSync, writeSync, fstatSync, lstatSync, realpathSync,
  existsSync, fsyncSync, linkSync } from 'node:fs';
import { resolve, dirname, parse } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { inflateRawSync, deflateRawSync } from 'node:zlib';
import { crc32 } from '../portable/zip-write.mjs';

const ROOT = 'WB08终测-20261112';
const REPAIR_ROOT = 'WB08扫描修复-20261113';
const CHUNK = 64 * 1024, SMALL = 16 * 1024 * 1024, CENTRAL_MAX = 64 * 1024 * 1024;
const BINARY_SOURCE = '5c1108ac230d6e3c8e6edec9a8ff2bd92559b485';
const POLICY_SOURCE = '6198d27791c2227a76ec73244a928d80972f00d3';
const OLD_SOURCES = ['a31356d5a034ae732074a6e086319a4122213510d0e828f0631bd5995e0fb7b3',
  'cfd79f35299dab470e990ffb69e958ac75f3ce225a9650e82d214f43a26ea52c',
  '120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828'];
const SCAN_SOURCE = 'b5d6b2c4bc61950080effe98cd9b85dbe0e154f7d989e8ac875aaa4feb5296ba';
export const PRODUCTION_BLOCKER = 'BLOCKED_NATIVE_POLICY_PIN';
const PATHS = ['软件/法律文书脱敏助手-便携版/references/mineru/ocr-policy.json',
  '软件/法律文书脱敏助手-便携版/便携清单.json', '软件/法律文书脱敏助手-便携版/使用说明.txt',
  '工具/授权负例/probe-main.cjs', '版本与素材清单.json'];
const AUDITED = [
  [341, 'bbb3184e1699223fcf89f365fa46859a234a1baa113becd52094fc46da80b8cb', 415, '88ad3e0ff803fc115108a4aec9072d1485b1b3c898cf835dc6670e30096950c6'],
  [7230805, '893ad2cb831c5ff881b55f8cde501c24c610b06e08b741ef86aaf6406d7dd8f4', 7230805, '2dd31d0e2b206e110f3850288fae002cedb15f56923d1f8fce70b2a7f66976b6'],
  [2405, '415466a03069657a1627cf5bdb9c4e0d64c24835443b13aeac8f25e06fe79265', 2405, '4e57c338e3719dab59930f1e9de990104f18791369d5af49f26a4bca96f8b274'],
  [4528, '9119afcc0c8443d6691cb9237ee04cd1a534ae9b9445e1baf62489b709454287', 4528, 'eee1d2e37d120fc09206cb8959715089f6d1df6ee499a174c110a93b73490c2f'],
  [6830, 'd5543eaf637e60e5a4344388da81d9432ca57b6d7e779348c885f4c554eaf4b8', 7252, '9f7f0e33acee180ee620cd8682868ef7f8c49d70e1f34cc97342dce139c3962e'],
];
function freeze(value) {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}
// Historical five-payload pins are retained for audit, NOT executable release
// approval: the unchanged native Host still pins the previous OCR-policy SHA.
export const FIXED_CONTRACT = freeze({
  base: { bytes: 2352511633, entries: 30475, sha256: 'a4fe930a5a6374fb5a2f4f547302660b579814cd6aeb521a7d5bc0c41962578a' },
  repair: { bytes: 1455264, entries: 9, sha256: 'dc014e21996eadc7284fa53e52634a140a0ee94600434b128b724b1c822972cc' },
  repairManifest: { bytes: 2200, sha256: '537e817fb66487a2b48509667e39b7d99f78d0e3f809ebc3de73e78d50c76513' },
  entries: PATHS.map((path, i) => ({ path, before: { bytes: AUDITED[i][0], sha256: AUDITED[i][1] },
    after: { bytes: AUDITED[i][2], sha256: AUDITED[i][3] }, payload: path })),
});

function fail(code) { throw Error(code); }
function hash(data) { return createHash('sha256').update(data).digest('hex'); }
function equal(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function checkPin(data, pin, label) {
  if (!pin || data.length !== pin.bytes || hash(data) !== pin.sha256) fail(`${label}_PIN_MISMATCH`);
}
function snapshot(fd) {
  const stat = fstatSync(fd, { bigint: true });
  if (!stat.isFile()) fail('INPUT_NOT_REGULAR_FILE');
  return ['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs'].map((key) => String(stat[key])).join(':');
}
function readAt(fd, at, length) {
  if (!Number.isSafeInteger(length) || length < 0 || length > CENTRAL_MAX) fail('BOUNDED_READ_LIMIT');
  const result = Buffer.alloc(length);
  for (let done = 0; done < length;) {
    const n = readSync(fd, result, done, length - done, at + done);
    if (!n) fail('SHORT_READ');
    done += n;
  }
  return result;
}
function hashRange(fd, at, length, consume) {
  const buffer = Buffer.allocUnsafe(CHUNK);
  for (let done = 0; done < length;) {
    const n = readSync(fd, buffer, 0, Math.min(CHUNK, length - done), at + done);
    if (!n) fail('SHORT_READ');
    consume(buffer.subarray(0, n)); done += n;
  }
}
function hashFileDescriptor(fd, size) {
  const sha = createHash('sha256'); hashRange(fd, 0, size, (data) => sha.update(data)); return sha.digest('hex');
}
function safeName(name) {
  if (!name || /[\\<>:"|?*]/u.test(name)
      || [...name].some((letter) => letter.codePointAt(0) < 32 || letter.codePointAt(0) === 127)) fail('ZIP_UNSAFE_PATH');
  for (const part of name.split('/')) {
    if (!part || part === '.' || part === '..' || /[. ]$/u.test(part)
        || /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part)) fail('ZIP_UNSAFE_PATH');
  }
}

// Deliberately supports only the exact classic, no-extra-field ZIP writer used
// by these two reviewed inputs. Unsupported encodings are rejected, not guessed.
function archive(fd, expected, root) {
  const size = Number(fstatSync(fd).size);
  if (size !== expected.bytes || size < 22 || size >= 0xffffffff) fail('ARCHIVE_SIZE_PIN_MISMATCH');
  const end = readAt(fd, size - 22, 22);
  if (end.readUInt32LE(0) !== 0x06054b50 || end.readUInt16LE(4) || end.readUInt16LE(6)
      || end.readUInt16LE(20) || end.readUInt16LE(8) !== end.readUInt16LE(10)) fail('ZIP_EOCD_UNSUPPORTED');
  const count = end.readUInt16LE(10), centralBytes = end.readUInt32LE(12), centralAt = end.readUInt32LE(16);
  if (count !== expected.entries || count >= 0xffff || centralBytes > CENTRAL_MAX
      || centralAt + centralBytes !== size - 22) fail('ZIP_DIRECTORY_PIN_MISMATCH');
  const directory = readAt(fd, centralAt, centralBytes), entries = [], names = new Set();
  let pos = 0, nextLocal = 0;
  for (let i = 0; i < count; i++) {
    if (pos + 46 > directory.length || directory.readUInt32LE(pos) !== 0x02014b50) fail('ZIP_DIRECTORY_TRUNCATED');
    const nameLength = directory.readUInt16LE(pos + 28), extra = directory.readUInt16LE(pos + 30), comment = directory.readUInt16LE(pos + 32);
    if (!nameLength || extra || comment || directory.readUInt16LE(pos + 34) || pos + 46 + nameLength > directory.length) fail('ZIP_FIELDS_UNSUPPORTED');
    const record = Buffer.from(directory.subarray(pos, pos + 46 + nameLength));
    const nameBuffer = record.subarray(46), name = nameBuffer.toString('utf8');
    if (!Buffer.from(name).equals(nameBuffer)) fail('ZIP_NAME_ENCODING');
    safeName(name);
    if (!name.startsWith(`${root}/`)) fail('ZIP_ROOT_MISMATCH');
    const key = name.toUpperCase();
    if (names.has(key)) fail('ZIP_DUPLICATE_PATH');
    names.add(key);
    const flags = record.readUInt16LE(8), method = record.readUInt16LE(10), crc = record.readUInt32LE(16);
    const packed = record.readUInt32LE(20), bytes = record.readUInt32LE(24), localAt = record.readUInt32LE(42);
    const attributes = record.readUInt32LE(38), kind = attributes >>> 16 & 0xf000;
    if ((flags !== 0 && flags !== 0x800) || (!flags && [...name].some((letter) => letter.codePointAt(0) > 127))
        || ![0, 8].includes(method) || (kind !== 0 && kind !== 0x8000)
        || (attributes & 0x10) || record.readUInt16LE(6) > 20
        || [packed, bytes, localAt].includes(0xffffffff) || localAt !== nextLocal) fail('ZIP_FORMAT_UNSUPPORTED');
    const header = readAt(fd, localAt, 30);
    if (header.readUInt32LE(0) !== 0x04034b50 || header.readUInt16LE(6) !== flags
        || header.readUInt16LE(8) !== method || header.readUInt32LE(14) !== crc
        || header.readUInt32LE(18) !== packed || header.readUInt32LE(22) !== bytes
        || header.readUInt16LE(26) !== nameLength || header.readUInt16LE(28)) fail('ZIP_LOCAL_CENTRAL_MISMATCH');
    const localName = readAt(fd, localAt + 30, nameLength);
    if (!localName.equals(nameBuffer)) fail('ZIP_LOCAL_CENTRAL_MISMATCH');
    const localHeader = Buffer.concat([header, localName]), dataAt = localAt + localHeader.length;
    nextLocal = dataAt + packed;
    if (nextLocal > centralAt || (method === 0 && packed !== bytes)) fail('ZIP_RANGE_INVALID');
    entries.push({ name, record, localHeader, localAt, dataAt, packed, bytes, method, crc });
    pos += record.length;
  }
  if (pos !== directory.length || nextLocal !== centralAt) fail('ZIP_UNREFERENCED_BYTES');
  // Reject file/child aliases as well as exact/case aliases on Windows extraction.
  for (const name of names) {
    const parts = name.split('/');
    while (parts.length > 1) { parts.pop(); if (names.has(parts.join('/'))) fail('ZIP_FILE_DIRECTORY_COLLISION'); }
  }
  return { entries, size, directory, end, centralAt };
}
function smallEntry(fd, entry) {
  if (!entry || entry.bytes > SMALL || entry.packed > SMALL) fail('SMALL_ENTRY_LIMIT');
  const packed = readAt(fd, entry.dataAt, entry.packed);
  const data = entry.method === 0 ? packed : inflateRawSync(packed, { maxOutputLength: SMALL });
  if (data.length !== entry.bytes || crc32(data) !== entry.crc) fail('ZIP_PAYLOAD_INTEGRITY');
  return data;
}
function policyGuard(before, after) {
  const expected = (sources) => ({ schemaVersion: 1, scope: 'synthetic-ocr-only', productionReady: false, allowedSourceSha256: sources });
  const normalize = (data) => {
    const value = JSON.parse(data.toString('utf8'));
    if (Object.keys(value).sort().join(',') !== 'allowedSourceSha256,productionReady,schemaVersion,scope') fail('POLICY_SCOPE_DRIFT');
    return { schemaVersion: value.schemaVersion, scope: value.scope, productionReady: value.productionReady, allowedSourceSha256: value.allowedSourceSha256 };
  };
  if (!equal(normalize(before), expected(OLD_SOURCES)) || !equal(normalize(after), expected([...OLD_SOURCES, SCAN_SOURCE]))) fail('POLICY_SCOPE_DRIFT');
}
function existingRegular(path) {
  const absolute = resolve(path), stat = lstatSync(absolute, { bigint: true });
  if (!stat.isFile() || stat.isSymbolicLink()) fail('INPUT_NOT_REGULAR_FILE');
  return { path: realpathSync(absolute), identity: `${stat.dev}:${stat.ino}` };
}
function outputPaths(outputZip, inputs) {
  const output = resolve(outputZip), paths = [output, `${output}.partial`, `${output}.receipt.json`, `${output}.receipt.json.partial`];
  for (const path of paths) {
    if (inputs.some((input) => input.path.toUpperCase() === path.toUpperCase())) fail('INPUT_OUTPUT_OVERLAP');
    if (existsSync(path)) fail('NEW_OUTPUT_REQUIRED');
    let parent = dirname(path);
    while (parent !== parse(parent).root) {
      if (lstatSync(parent).isSymbolicLink()) fail('OUTPUT_REPARSE_POINT');
      parent = dirname(parent);
    }
    if (realpathSync(dirname(path)).toUpperCase() !== dirname(path).toUpperCase()) fail('OUTPUT_PATH_ALIAS');
  }
  return { output, partial: paths[1], report: paths[2], reportPartial: paths[3] };
}
function assertStable(input, fd, initial) {
  const now = existingRegular(input.path);
  if (now.identity !== input.identity || snapshot(fd) !== initial) fail('INPUT_CHANGED_DURING_RECOMPOSITION');
  const check = openSync(input.path, 'r');
  try { if (snapshot(check) !== initial) fail('INPUT_CHANGED_DURING_RECOMPOSITION'); } finally { closeSync(check); }
}
function writeAll(fd, data, position) {
  for (let done = 0; done < data.length;) {
    const n = writeSync(fd, data, done, data.length - done, position === undefined ? null : position + done);
    if (!n) fail('SHORT_WRITE');
    done += n;
  }
}
function identity(stat) { return `${stat.dev}:${stat.ino}`; }
function assertOwnedPath(fd, path, ownedIdentity, bytes, label) {
  const held = fstatSync(fd, { bigint: true });
  let named;
  try { named = lstatSync(path, { bigint: true }); } catch { fail(`${label}_IDENTITY_CHANGED`); }
  if (!named.isFile() || named.isSymbolicLink() || identity(held) !== ownedIdentity
      || identity(named) !== ownedIdentity) fail(`${label}_IDENTITY_CHANGED`);
  if (held.size !== BigInt(bytes) || named.size !== BigInt(bytes)) fail(`${label}_CONTENT_MISMATCH`);
}
function verifyOwnedFile(fd, path, ownedIdentity, pin, label) {
  assertOwnedPath(fd, path, ownedIdentity, pin.bytes, label);
  // Reopen the actual final name, then prove this is still the inode we created.
  // Hashing the original write handle alone would miss a final-path exchange.
  const reader = openSync(path, 'r');
  try {
    if (identity(fstatSync(reader, { bigint: true })) !== ownedIdentity) fail(`${label}_IDENTITY_CHANGED`);
    const initial = snapshot(reader);
    if (hashFileDescriptor(reader, pin.bytes) !== pin.sha256) fail(`${label}_CONTENT_MISMATCH`);
    if (snapshot(reader) !== initial || snapshot(fd) !== initial) fail(`${label}_CHANGED_DURING_PUBLICATION`);
    assertOwnedPath(fd, path, ownedIdentity, pin.bytes, label);
    return initial;
  } finally { closeSync(reader); }
}

/** Import API takes fixture pins for small synthetic tests; the public CLI has no overrides. */
export function recomposeCandidate({ baseZip, repairZip, outputZip, contract = FIXED_CONTRACT, onProgress = () => {} }) {
  // Also block default or cloned A4 pins through imports. Tiny fixture contracts
  // remain useful, but this five-path scope cannot repair the native Host.
  if (contract.base?.sha256 === FIXED_CONTRACT.base.sha256) fail(PRODUCTION_BLOCKER);
  if (!equal(contract.entries?.map(({ path, payload }) => ({ path, payload })), PATHS.map((path) => ({ path, payload: path })))) fail('FIXED_REPAIR_SCOPE');
  const baseInput = existingRegular(baseZip), repairInput = existingRegular(repairZip);
  if (baseInput.identity === repairInput.identity) fail('INPUT_ALIAS');
  const output = outputPaths(outputZip, [baseInput, repairInput]);
  let baseFd, repairFd, outFd, reportFd;
  try {
    baseFd = openSync(baseInput.path, 'r'); repairFd = openSync(repairInput.path, 'r');
    const baseSnapshot = snapshot(baseFd), repairSnapshot = snapshot(repairFd);
    const base = archive(baseFd, contract.base, ROOT), repair = archive(repairFd, contract.repair, REPAIR_ROOT);
    if (hashFileDescriptor(repairFd, repair.size) !== contract.repair.sha256) fail('REPAIR_ARCHIVE_PIN_MISMATCH');
    const expectedRepair = new Set([`${REPAIR_ROOT}/repair-manifest.json`, ...['00-使用说明.txt', '01-修复扫描配置.cmd', 'final-ocr-policy-repair.ps1'].map((name) => `${REPAIR_ROOT}/${name}`), ...PATHS.map((path) => `${REPAIR_ROOT}/payload/${path}`)]);
    if (repair.entries.length !== expectedRepair.size || repair.entries.some((entry) => !expectedRepair.has(entry.name))) fail('REPAIR_MEMBER_SET_MISMATCH');
    const repairMap = new Map(repair.entries.map((entry) => [entry.name, entry]));
    const manifestBytes = smallEntry(repairFd, repairMap.get(`${REPAIR_ROOT}/repair-manifest.json`));
    checkPin(manifestBytes, contract.repairManifest, 'REPAIR_MANIFEST');
    const manifest = JSON.parse(manifestBytes.toString('utf8'));
    if (!equal(manifest, { schemaVersion: 1, task: 'WB08-FINAL-OCR-POLICY-FIX-20261113', entries: contract.entries })) fail('REPAIR_MANIFEST_SCOPE_DRIFT');
    const baseMap = new Map(base.entries.map((entry) => [entry.name, entry])), payloads = new Map();
    let oldPolicy;
    for (const change of manifest.entries) {
      const before = smallEntry(baseFd, baseMap.get(`${ROOT}/${change.path}`));
      const after = smallEntry(repairFd, repairMap.get(`${REPAIR_ROOT}/payload/${change.payload}`));
      checkPin(before, change.before, 'BEFORE_PAYLOAD'); checkPin(after, change.after, 'AFTER_PAYLOAD');
      if (change.path === PATHS[0]) oldPolicy = before;
      payloads.set(`${ROOT}/${change.path}`, after);
    }
    policyGuard(oldPolicy, payloads.get(`${ROOT}/${PATHS[0]}`));
    if (manifest.entries.some((entry) => entry.before.sha256 === entry.after.sha256)) fail('REPAIR_NOT_A_CHANGE');
    outFd = openSync(output.partial, 'wx+');
    const outputIdentity = identity(fstatSync(outFd, { bigint: true }));
    const sourceSha = createHash('sha256'), outputSha = createHash('sha256'), unchangedSha = createHash('sha256');
    const central = [];
    let offset = 0, changed = 0;
    const emit = (data) => { writeAll(outFd, data); outputSha.update(data); offset += data.length; if (offset >= 0xffffffff) fail('ZIP64_REQUIRED'); };
    for (const [i, entry] of base.entries.entries()) {
      const directory = Buffer.from(entry.record); directory.writeUInt32LE(offset, 42);
      const after = payloads.get(entry.name);
      if (after) {
        hashRange(baseFd, entry.localAt, entry.localHeader.length + entry.packed, (data) => sourceSha.update(data));
        const packed = entry.method === 0 ? after : deflateRawSync(after, { level: 9 }), crc = crc32(after);
        const header = Buffer.from(entry.localHeader);
        header.writeUInt32LE(crc, 14); header.writeUInt32LE(packed.length, 18); header.writeUInt32LE(after.length, 22);
        directory.writeUInt32LE(crc, 16); directory.writeUInt32LE(packed.length, 20); directory.writeUInt32LE(after.length, 24);
        emit(header); emit(packed); changed++;
      } else {
        hashRange(baseFd, entry.localAt, entry.localHeader.length + entry.packed, (data) => { sourceSha.update(data); unchangedSha.update(data); emit(data); });
      }
      central.push(directory); onProgress({ entries: i + 1, total: base.entries.length, outputBytes: offset });
    }
    const tail = readAt(baseFd, base.centralAt, base.directory.length + 22);
    if (!tail.equals(Buffer.concat([base.directory, base.end]))) fail('INPUT_DIRECTORY_CHANGED');
    sourceSha.update(tail);
    if (sourceSha.digest('hex') !== contract.base.sha256) fail('BASE_ARCHIVE_PIN_MISMATCH');
    if (changed !== 5) fail('EXACTLY_FIVE_CHANGES_REQUIRED');
    if (hashFileDescriptor(repairFd, repair.size) !== contract.repair.sha256) fail('REPAIR_CHANGED_DURING_RECOMPOSITION');
    assertStable(baseInput, baseFd, baseSnapshot); assertStable(repairInput, repairFd, repairSnapshot);
    const centralAt = offset, centralBytes = Buffer.concat(central), end = Buffer.from(base.end);
    end.writeUInt32LE(centralBytes.length, 12); end.writeUInt32LE(centralAt, 16);
    emit(centralBytes); emit(end); fsyncSync(outFd);
    const outputPin = { bytes: offset, entries: base.entries.length, sha256: outputSha.digest('hex') };
    // Keep the write handle alive throughout publication. Path checks are made
    // both sides of the exclusive link; no path-based unlink can delete a file
    // that another process substituted after the check.
    assertOwnedPath(outFd, output.partial, outputIdentity, offset, 'OUTPUT');
    linkSync(output.partial, output.output);
    assertOwnedPath(outFd, output.partial, outputIdentity, offset, 'OUTPUT');
    const verifiedOutput = verifyOwnedFile(outFd, output.output, outputIdentity, outputPin, 'OUTPUT');
    const receipt = { schemaVersion: 1, task: 'WB08-FINAL-SCAN-CARRIER-20261113',
      binarySourceCommit: BINARY_SOURCE, policySourceCommit: POLICY_SOURCE, archiveRoot: ROOT,
      candidate: { before: contract.base, after: outputPin },
      repairArchive: contract.repair, repairManifest: contract.repairManifest,
      softwareManifest: { before: manifest.entries[1].before, after: manifest.entries[1].after },
      changedEntries: manifest.entries, unchangedEntries: base.entries.length - 5,
      unchangedLocalRecordsSha256: unchangedSha.digest('hex'), inputsUnchanged: true,
      publicationSourcesRetained: true,
      functionalAcceptance: false, offlineAcceptance: false, independentEnvironmentAcceptance: false,
      formalAcceptance: false, distributionAllowed: false, productionReady: false };
    const reportData = Buffer.from(`${JSON.stringify(receipt, null, 2)}\n`), reportPin = { bytes: reportData.length, sha256: hash(reportData) };
    reportFd = openSync(output.reportPartial, 'wx+');
    const reportIdentity = identity(fstatSync(reportFd, { bigint: true }));
    writeAll(reportFd, reportData); fsyncSync(reportFd);
    verifyOwnedFile(reportFd, output.reportPartial, reportIdentity, reportPin, 'RECEIPT');
    if (snapshot(outFd) !== verifiedOutput) fail('OUTPUT_CHANGED_DURING_PUBLICATION');
    assertOwnedPath(outFd, output.partial, outputIdentity, offset, 'OUTPUT');
    assertOwnedPath(outFd, output.output, outputIdentity, offset, 'OUTPUT');
    linkSync(output.reportPartial, output.report);
    const verifiedReport = verifyOwnedFile(reportFd, output.report, reportIdentity, reportPin, 'RECEIPT');
    if (snapshot(outFd) !== verifiedOutput) fail('OUTPUT_CHANGED_DURING_PUBLICATION');
    assertOwnedPath(outFd, output.partial, outputIdentity, offset, 'OUTPUT');
    assertOwnedPath(outFd, output.output, outputIdentity, offset, 'OUTPUT');
    assertOwnedPath(reportFd, output.reportPartial, reportIdentity, reportPin.bytes, 'RECEIPT');
    assertOwnedPath(reportFd, output.report, reportIdentity, reportPin.bytes, 'RECEIPT');
    if (snapshot(reportFd) !== verifiedReport) fail('RECEIPT_CHANGED_DURING_PUBLICATION');
    assertStable(baseInput, baseFd, baseSnapshot); assertStable(repairInput, repairFd, repairSnapshot);
    // Retain both owned publication sources as hard links, including on success.
    // They cost no second payload copy and avoid a check/unlink race entirely.
    return receipt;
  } catch (error) {
    if (reportFd !== undefined) {
      // Invalidate only OUR receipt inode through the still-open handle. This
      // preserves any foreign path and leaves the preceding bytes as evidence.
      // A published owned receipt can no longer parse as a successful JSON file.
      try {
        const marker = Buffer.from(`\n${JSON.stringify({ status: 'RECOMPOSITION_FAILED', error: error.message })}\n`);
        writeAll(reportFd, marker, Number(fstatSync(reportFd).size)); fsyncSync(reportFd);
      } catch { /* Preserve the original error and all files on I/O failure. */ }
    }
    throw error;
  } finally {
    if (reportFd !== undefined) closeSync(reportFd);
    if (outFd !== undefined) closeSync(outFd);
    if (baseFd !== undefined) closeSync(baseFd);
    if (repairFd !== undefined) closeSync(repairFd);
  }
}

export function runFixedCli(args = process.argv.slice(2)) {
  if (args.length) fail('NO_CLI_OVERRIDES_ALLOWED');
  // No path resolution, input reads or partial creation until a separately
  // reviewed Host rebuild, payload scope, manifests and source pins replace R3.
  fail(PRODUCTION_BLOCKER);
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { runFixedCli(); } catch (error) { process.stderr.write(`${error.message}\n`); process.exitCode = 1; }
}

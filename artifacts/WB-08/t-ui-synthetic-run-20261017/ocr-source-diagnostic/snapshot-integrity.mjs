// Read-only inspection of the received synthetic diagnostic ZIP. No extraction,
// product execution, case writes, or full-text output occurs in this module.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inflateRawSync, inflateSync } from 'node:zlib';
import { z } from 'zod';
import { readCentralDirectory, readEntry } from '../../../../tools/portable/zip-read.mjs';
import { crc32 } from '../../../../tools/portable/zip-write.mjs';
import { strictJson } from '../../../../desktop/electron/ipc/strict-json.ts';
import { uuidSchema } from '../../../../desktop/shared/ipc-contract.ts';
import { routeRecordSchema } from '../../../../desktop/shared/routing-contract.ts';
import { ocrArtifacts, ocrDocumentSchema, ocrResultSchema } from '../../../../desktop/shared/ocr-contract.ts';
import { pdfSampleResultSchema } from '../../../../desktop/shared/pdf-routing-contract.ts';
import { assertSnapshotEnvelope } from './zip-envelope.mjs';

const repo = fileURLToPath(new URL('../../../../', import.meta.url));
const workspaceId = '9228e43e-f276-4161-aeba-64d01d699ab6';
const parsed = '02_解析中间产物/';
const maxArchive = 40 * 1024 * 1024, maxMember = 20 * 1024 * 1024;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const decode = bytes => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
const json = bytes => strictJson(decode(bytes));
const canonical = value => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item);
const completionSchema = z.strictObject({ schemaVersion: z.literal(1), workspaceId: uuidSchema,
  materialId: uuidSchema, jobId: uuidSchema, result: ocrResultSchema });
const fixturePins = [
  { name: 'synthetic-small-scan.pdf', bytes: 46383,
    sha256: '120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828',
    source: 'tests/fixtures/WB-04/synthetic-small-scan.pdf' },
  { name: 'txt-utf8.txt', bytes: 116,
    sha256: '0a209987c85512318bb549a2a211e649588d853cb2a3202186ebff67344786ff',
    source: 'tests/fixtures/T03.3/txt-utf8.txt' },
  { name: 'UI-真实标题与重复.txt', bytes: 75,
    sha256: 'f6cf44b2a4221d7453930acf6d40980eb68b79abe527138ae05c163db1284266',
    source: 'artifacts/WB-08/t-ui-synthetic-inputs-20261017/package/01-首轮正例-仅这4件/UI-真实标题与重复.txt' },
  { name: 'UI-标题首段同文.txt', bytes: 49,
    sha256: '71216daf4460e3a7e987a23c6968ecefbbe9bfadd213cb8e5b3bc265b1943907',
    source: 'artifacts/WB-08/t-ui-synthetic-inputs-20261017/package/01-首轮正例-仅这4件/UI-标题首段同文.txt' },
];

function safeName(original) {
  const name = original.replaceAll('\\', '/');
  assert.ok(name && !name.startsWith('/') && !name.includes(':')
    && ![...name].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127), 'Unsafe ZIP path');
  const parts = (name.endsWith('/') ? name.slice(0, -1) : name).split('/');
  assert.ok(parts.every(part => part && !['.', '..'].includes(part) && !/[ .]$/u.test(part)
    && !/[<>"|?*]/u.test(part) && !/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/iu.test(part)), 'Unsafe Windows ZIP path');
  return name;
}

function inspectZip(path, raw) {
  // Supplement the shared reader with raw names/flags/local-header agreement and
  // bounded inflation. The shared reader still supplies the independent CRC/SHA.
  const { eocd, count, start } = assertSnapshotEnvelope(raw);
  const entries = readCentralDirectory(path);
  assert.equal(entries.length, count);
  const members = [], files = new Map(), seen = new Map(); let at = start, total = 0;
  for (const entry of entries) {
    assert.ok(at + 46 <= eocd && raw.readUInt32LE(at) === 0x02014b50, 'ZIP central header');
    const flags = raw.readUInt16LE(at + 8), n = raw.readUInt16LE(at + 28), extra = raw.readUInt16LE(at + 30), comment = raw.readUInt16LE(at + 32);
    assert.ok(at + 46 + n + extra + comment <= eocd, 'ZIP central name bounds');
    const originalBytes = raw.subarray(at + 46, at + 46 + n), original = decode(originalBytes), name = safeName(original);
    assert.equal(entry.name, original);
    assert.ok(entry.utf8Flag || originalBytes.every(byte => byte < 128), 'Unflagged non-ASCII ZIP name');
    assert.ok((flags & ~0x080e) === 0 && [0, 8].includes(entry.method), 'Encrypted/unsupported ZIP entry');
    const key = name.replace(/\/$/u, '').toLowerCase(); assert.ok(!seen.has(key), 'Normalized ZIP name collision');
    const directory = name.endsWith('/'), mode = (entry.externalAttributes >>> 16) & 0xf000;
    assert.ok([0, 0x4000, 0x8000].includes(mode) && !(entry.externalAttributes & 0x400), 'Unsafe ZIP entry type');
    assert.ok(mode === 0 || directory === (mode === 0x4000), 'ZIP entry type/name mismatch');
    assert.ok(entry.bytes <= maxMember && entry.compressedBytes <= maxArchive && (!directory || entry.bytes === 0), 'ZIP member size limit');
    const local = entry.localOffset;
    assert.ok(local + 30 <= start && raw.readUInt32LE(local) === 0x04034b50, 'ZIP local header');
    assert.equal(raw.readUInt16LE(local + 6), flags, 'ZIP local flags mismatch');
    assert.equal(raw.readUInt16LE(local + 8), entry.method, 'ZIP local method mismatch');
    const localNameBytes = raw.readUInt16LE(local + 26), localExtra = raw.readUInt16LE(local + 28);
    const dataStart = local + 30 + localNameBytes + localExtra;
    assert.ok(dataStart + entry.compressedBytes <= start, 'ZIP member data bounds');
    assert.ok(raw.subarray(local + 30, local + 30 + localNameBytes).equals(originalBytes), 'ZIP local name mismatch');
    if (!(flags & 8)) {
      assert.equal(raw.readUInt32LE(local + 14), entry.crc);
      assert.equal(raw.readUInt32LE(local + 18), entry.compressedBytes);
      assert.equal(raw.readUInt32LE(local + 22), entry.bytes);
    }
    const compressed = raw.subarray(dataStart, dataStart + entry.compressedBytes);
    const bounded = entry.method === 8 ? inflateRawSync(compressed, { maxOutputLength: maxMember }) : compressed;
    assert.equal(bounded.length, entry.bytes, 'ZIP inflated size mismatch');
    const read = readEntry(path, original);
    assert.ok(read.crcAgrees && read.sizeAgrees && read.data.equals(bounded), 'ZIP reader CRC/size/bytes disagreement');
    total += read.bytes; assert.ok(total <= maxArchive, 'ZIP total output limit');
    seen.set(key, directory);
    members.push({ originalName: original, name, directory, utf8Flag: entry.utf8Flag, bytes: read.bytes,
      compressedBytes: entry.compressedBytes, crc32: read.crc.toString(16).padStart(8, '0'), sha256: read.sha256 });
    if (!directory) files.set(name, read.data);
    at += 46 + n + extra + comment;
  }
  assert.equal(at, eocd);
  for (const member of members) {
    const parts = member.name.replace(/\/$/u, '').split('/');
    for (let index = 1; index < parts.length; index++)
      assert.ok(seen.get(parts.slice(0, index).join('/').toLowerCase()) !== false, 'File shadows a ZIP directory');
  }
  return { members, files, total };
}

function inspectPng(bytes, expected) {
  assert.ok(bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')), 'PNG signature');
  let at = 8; const types = [], compressed = [];
  while (at < bytes.length) {
    assert.ok(at + 12 <= bytes.length, 'Truncated PNG chunk');
    const size = bytes.readUInt32BE(at), type = bytes.subarray(at + 4, at + 8), end = at + 12 + size;
    assert.ok(end <= bytes.length && /^[A-Za-z]{4}$/u.test(type.toString('ascii')), 'PNG chunk bounds/type');
    assert.equal(crc32(bytes.subarray(at + 4, at + 8 + size), 0), bytes.readUInt32BE(at + 8 + size), 'PNG chunk CRC');
    const name = type.toString('ascii'); types.push(name);
    if (name === 'IDAT') compressed.push(bytes.subarray(at + 8, at + 8 + size));
    at = end;
  }
  assert.equal(at, bytes.length);
  assert.equal(types[0], 'IHDR'); assert.equal(types.at(-1), 'IEND');
  assert.equal(types.filter(type => type === 'IHDR').length, 1); assert.equal(types.filter(type => type === 'IEND').length, 1);
  assert.equal(bytes.readUInt32BE(8), 13, 'PNG IHDR length');
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20), color = bytes[25];
  assert.ok(width > 0 && width <= 2400 && height > 0 && height <= 2400 && bytes[24] === 8 && [2, 6].includes(color)
    && bytes[26] === 0 && bytes[27] === 0 && bytes[28] === 0, 'PNG unsupported format');
  assert.equal(width, expected.width); assert.equal(height, expected.height);
  const channels = color === 2 ? 3 : 4, rowBytes = width * channels + 1, expectedBytes = rowBytes * height;
  const rows = inflateSync(Buffer.concat(compressed), { maxOutputLength: expectedBytes + 1 });
  assert.equal(rows.length, expectedBytes, 'PNG inflated rows length');
  for (let row = 0; row < height; row++) assert.ok(rows[row * rowBytes] <= 4, 'PNG row filter');
  return { width, height, channels, bitDepth: 8, chunkCrcAndInflatedRowsValid: true };
}

function textIdentity(text) {
  return { textLength: text.length, unicodeCodePoints: [...text].length,
    utf8Bytes: Buffer.byteLength(text, 'utf8'), sha256: digest(Buffer.from(text, 'utf8')) };
}

export function inspectSnapshot(zipPath) {
  const path = resolve(zipPath), info = lstatSync(path);
  assert.ok(info.isFile() && !info.isSymbolicLink() && info.size <= maxArchive, 'Archive file/size limit');
  const raw = readFileSync(path), { members, files, total } = inspectZip(path, raw);
  const get = name => { assert.ok(files.has(name), `Missing snapshot member: ${name}`); return files.get(name); };
  const checkArtifact = (root, artifact) => {
    const bytes = get(root + artifact.path);
    assert.equal(bytes.length, artifact.bytes, 'Artifact size mismatch'); assert.equal(digest(bytes), artifact.sha256, 'Artifact SHA mismatch');
    return bytes;
  };
  const pins = fixturePins.map(pin => {
    const bytes = readFileSync(resolve(repo, pin.source));
    assert.equal(bytes.length, pin.bytes, 'Local fixture size drift'); assert.equal(digest(bytes), pin.sha256, 'Local fixture SHA drift');
    return { ...pin, localSourceBytesVerified: true };
  });
  const pinBySha = new Map(pins.map(pin => [pin.sha256, pin]));
  const routeFiles = [...files.keys()].filter(name => name.endsWith('/route.json')).sort();
  assert.equal(routeFiles.length, 4, 'Expected four route records');
  const routeRecords = routeFiles.map(name => {
    const record = routeRecordSchema.parse(json(get(name)));
    assert.equal(name, `${parsed}${record.routeJobId}/route.json`); assert.equal(record.workspaceId, workspaceId);
    assert.equal(record.status, 'succeeded'); assert.ok(pinBySha.has(record.sourceSha256), 'Unexpected fixture source');
    assert.equal(members.filter(member => member.name.startsWith(`${parsed}${record.routeJobId}/`) && member.name !== `${parsed}${record.routeJobId}/`).length, 1, 'Unexpected route directory child');
    assert.ok(record.artifact); const artifact = record.artifact;
    const bytes = checkArtifact(`${parsed}${artifact.jobId}/`, { path: artifact.output, ...artifact });
    return { record, artifact, bytes };
  });
  assert.equal(new Set(routeRecords.map(item => item.record.materialId)).size, 4);
  assert.equal(new Set(routeRecords.map(item => item.record.sourceSha256)).size, 4);
  const derivedTexts = [], routes = []; let ocr = null;
  for (const { record, artifact, bytes } of routeRecords) {
    const root = `${parsed}${artifact.jobId}/`, pin = pinBySha.get(record.sourceSha256);
    routes.push({ schemaValid: true, fixture: pin.name, sourcePinMatched: true, record,
      artifactActual: { bytes: bytes.length, sha256: digest(bytes) } });
    if (record.finalEngine === 'markitdown') {
      assert.equal([...files.keys()].filter(name => name.startsWith(root)).length, 1);
      assert.equal(members.filter(member => member.name.startsWith(root) && member.name !== root).length, 1);
      assert.equal(bytes.length, pin.bytes); assert.equal(digest(bytes), pin.sha256);
      derivedTexts.push({ documentId: record.materialId, fixture: pin.name, sourceKind: 'verified-text',
        routeJobId: record.routeJobId, jobId: artifact.jobId, ...textIdentity(decode(bytes)) });
      continue;
    }
    assert.equal(ocr, null, 'Expected one OCR source');
    const doc = ocrDocumentSchema.parse(json(bytes)), receipt = completionSchema.parse(json(get(root + 'ocr-complete.json')));
    assert.equal(receipt.workspaceId, workspaceId); assert.equal(receipt.materialId, record.materialId); assert.equal(receipt.jobId, artifact.jobId);
    assert.equal(receipt.result.sourceSha256, record.sourceSha256); assert.equal(doc.sourceSha256, record.sourceSha256);
    assert.equal(receipt.result.bytes, artifact.bytes); assert.equal(receipt.result.sha256, artifact.sha256);
    assert.equal(receipt.result.pageCount, doc.pageCount); assert.equal(doc.pageCount, 2);
    const { sampleComparison: _comparison, ...quality } = record.quality;
    assert.equal(canonical(quality), canonical(receipt.result.quality), 'Route/completion quality mismatch');
    const artifacts = ocrArtifacts(doc), expectedFiles = ['ocr.json', 'ocr-complete.json', ...artifacts.map(item => item.path)].sort();
    assert.deepEqual([...files.keys()].filter(name => name.startsWith(root)).map(name => name.slice(root.length)).sort(), expectedFiles);
    for (const member of members.filter(item => item.name.startsWith(root) && item.directory && item.name !== root))
      assert.ok(['pages/', 'crops/'].includes(member.name.slice(root.length)), 'Unexpected OCR directory');
    for (const item of artifacts) checkArtifact(root, item);
    const pages = doc.pages.map(page => ({ page: page.page, ...inspectPng(get(root + page.image.path), page),
      path: root + page.image.path, bytes: page.image.bytes, sha256: page.image.sha256,
      blocks: doc.blocks.filter(block => block.page === page.page).length }));
    // Match RouteRecordStore.readOcrSourceAt: page order first, then each page's
    // existing block order, joined by LF. This is not Markdown-derived text.
    const actual = textIdentity(doc.pages.flatMap(page => doc.blocks.filter(block => block.page === page.page).map(block => block.text)).join('\n'));
    derivedTexts.push({ documentId: record.materialId, fixture: pin.name, sourceKind: 'ocr',
      routeJobId: record.routeJobId, jobId: artifact.jobId, ...actual });
    ocr = { documentSchemaValid: true, completionSchemaValid: true, documentId: record.materialId,
      routeJobId: record.routeJobId, jobId: artifact.jobId, sourceSha256: doc.sourceSha256,
      ocrJson: { bytes: bytes.length, sha256: digest(bytes) }, completion: { bytes: get(root + 'ocr-complete.json').length, sha256: digest(get(root + 'ocr-complete.json')) },
      markdown: { ...doc.markdown, ...textIdentity(decode(get(root + doc.markdown.path))) },
      blocks: doc.blocks.length, actualDerivedText: actual, pages };
  }
  assert.ok(ocr, 'Missing OCR source');
  const samples = [...files.keys()].filter(name => name.endsWith('/pdf-sample.json'));
  assert.equal(samples.length, 1); const sample = pdfSampleResultSchema.parse(json(get(samples[0])));
  assert.equal(canonical(sample), canonical(routeRecords.find(item => item.record.finalEngine === 'mineru').record.sample));
  // Detect replacement during the separate shared-reader reads; this is not an
  // assertion about target-machine live identity, ACLs, or original import bytes.
  assert.ok(readFileSync(path).equals(raw), 'Archive changed during inspection');
  return { schemaVersion: 1, scope: 'received-synthetic-snapshot-offline-integrity-only', passed: true,
    archive: { path, name: basename(path), bytes: raw.length, sha256: digest(raw) },
    safety: { passed: true, memberCount: members.length, fileCount: files.size,
      directoryCount: members.filter(item => item.directory).length,
      originalBackslashMembers: members.filter(item => item.originalName.includes('\\')).length,
      totalUnpackedBytes: total, noExtraction: true, pathTypeCollisionLimitsLocalHeadersCrcAndShaChecked: true },
    members, fixtures: { allFourSourcePinsMatched: true, pins }, workspaceId, routes, derivedTexts, ocr,
    sample: { path: samples[0], schemaValid: true, matchesOcrRoute: true },
    boundaries: { targetAclVerified: false, targetImportedOriginalBytesVerified: false,
      liveTargetStateVerified: false, refusalBranchVerified: false, nativeStarted: false,
      productModified: false, functionalAcceptance: false, formalAcceptance: false,
      cleanEnvironmentVerified: false, distributionAllowed: false, productionReady: false } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    assert.equal(process.argv.length, 3, 'Usage: node snapshot-integrity.mjs <diagnostic.zip>');
    const result = inspectSnapshot(process.argv[2]);
    console.log(JSON.stringify({ passed: result.passed, archive: result.archive,
      members: result.safety.memberCount, routeSchemasValid: result.routes.length,
      allFourSourcePinsMatched: result.fixtures.allFourSourcePinsMatched,
      ocrDerivedText: result.ocr.actualDerivedText, pages: result.ocr.pages.map(({ page, width, height, bytes, sha256 }) => ({ page, width, height, bytes, sha256 })),
      scope: result.scope }, null, 2));
  } catch { console.error(JSON.stringify({ passed: false, error: 'SNAPSHOT_INTEGRITY_REFUSED' })); process.exitCode = 1; }
}

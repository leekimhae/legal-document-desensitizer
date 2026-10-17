// Read-only ZIP diagnosis. No extraction, product execution, or full-text output.
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { crc32, inflateRawSync } from 'node:zlib';
import { z } from 'zod';
import { readCentralDirectory } from '../../../../tools/portable/zip-read.mjs';
import { strictJson } from '../../../../desktop/electron/ipc/strict-json.ts';
import { verifyContainer } from '../../../../desktop/electron/case/commit-container.ts';
import { ACTIVATION_MAX_CHAIN, parseActivation, parseFormat } from '../../../../desktop/shared/activation-contract.ts';
import { uuidSchema } from '../../../../desktop/shared/ipc-contract.ts';
import { ocrDocumentSchema, ocrResultSchema } from '../../../../desktop/shared/ocr-contract.ts';
import { compareRouteSummaries, routeRecordSchema } from '../../../../desktop/shared/routing-contract.ts';
import { sensitiveResolutionReceiptSchema } from '../../../../desktop/shared/sensitive-contract.ts';
import { assertSnapshotEnvelope } from './zip-envelope.mjs';

const MAX_ZIP = 16 * 1024 ** 2;
const MAX_MEMBER = 2 * 1024 ** 2;
const MAX_TOTAL = 32 * 1024 ** 2;
const sha = value => createHash('sha256').update(value).digest('hex');
const decode = bytes => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
const completionSchema = z.strictObject({ schemaVersion: z.literal(1), workspaceId: uuidSchema,
  materialId: uuidSchema, jobId: uuidSchema, result: ocrResultSchema });

function fail(code) {
  throw new Error(`RESOLUTION_DIAGNOSTIC_${code}`);
}

function checked(callback, code) {
  try { return callback(); } catch { fail(code); }
}

function safeName(name) {
  const normal = name.replaceAll('\\', '/');
  const parts = normal.replace(/\/$/, '').split('/');
  if (!normal || normal.startsWith('/') || normal.includes('\0') || parts.some(part =>
    !part || part === '.' || part === '..' || part.includes(':'))) fail('ZIP_MEMBER_NAME');
  return normal;
}

async function openArchive(zipPath) {
  const info = await stat(zipPath);
  if (!info.isFile() || info.size < 22 || info.size > MAX_ZIP) fail('ZIP_SIZE');
  const raw = await readFile(zipPath);
  if (raw.length !== info.size) fail('ZIP_CHANGED');
  assertSnapshotEnvelope(raw);
  const listing = checked(() => readCentralDirectory(zipPath), 'ZIP_DIRECTORY');
  if (listing.length === 0 || listing.length > 256) fail('ZIP_MEMBER_COUNT');
  const entries = new Map();
  let total = 0;
  for (const entry of listing) {
    const name = safeName(entry.name);
    if (entries.has(name)) fail('ZIP_DUPLICATE_MEMBER');
    total += entry.bytes;
    if (entry.bytes > MAX_MEMBER || entry.compressedBytes > MAX_ZIP || total > MAX_TOTAL
        || ![0, 8].includes(entry.method)) fail('ZIP_MEMBER_LIMIT');
    entries.set(name, entry);
  }
  const cache = new Map();
  function read(name) {
    if (cache.has(name)) return cache.get(name);
    const entry = entries.get(name);
    if (!entry || name.endsWith('/')) fail('MISSING_MEMBER');
    const at = entry.localOffset;
    if (at < 0 || at + 30 > raw.length || raw.readUInt32LE(at) !== 0x04034b50) fail('ZIP_LOCAL_HEADER');
    const flags = raw.readUInt16LE(at + 6);
    const method = raw.readUInt16LE(at + 8);
    const nameLength = raw.readUInt16LE(at + 26);
    const extraLength = raw.readUInt16LE(at + 28);
    const start = at + 30 + nameLength + extraLength;
    if ((flags & 1) !== 0 || method !== entry.method || start > raw.length
        || start + entry.compressedBytes > raw.length) fail('ZIP_LOCAL_HEADER');
    const localName = checked(() => decode(raw.subarray(at + 30, at + 30 + nameLength)), 'ZIP_LOCAL_NAME');
    if (localName !== entry.name) fail('ZIP_LOCAL_NAME');
    const compressed = raw.subarray(start, start + entry.compressedBytes);
    const bytes = checked(() => method === 8
      ? inflateRawSync(compressed, { maxOutputLength: MAX_MEMBER }) : compressed, 'ZIP_INFLATE');
    if (bytes.length !== entry.bytes || crc32(bytes) !== entry.crc) fail('ZIP_MEMBER_INTEGRITY');
    cache.set(name, bytes);
    return bytes;
  }
  function json(name) {
    return checked(() => strictJson(decode(read(name))), 'JSON_INVALID');
  }
  return { entries, read, json, raw };
}

function artifactBytes(archive, path, artifact) {
  const bytes = archive.read(path);
  if (bytes.length !== artifact.bytes || sha(bytes) !== artifact.sha256) fail('ARTIFACT_BINDING');
  return bytes;
}

/** Inspect only the supplied snapshot; this does not attest the running case. */
export async function inspectResolution(zipPath) {
  const archive = await openArchive(zipPath);
  const anchors = [...archive.entries.keys()].filter(name => /(?:^|\/)storage-format\.v2\.json$/.test(name));
  if (anchors.length !== 1) fail('FORMAT_ANCHOR');
  const anchorPath = anchors[0];
  const prefix = anchorPath.slice(0, -'storage-format.v2.json'.length);
  const anchor = archive.read(anchorPath);
  const format = checked(() => parseFormat(anchor), 'FORMAT_INVALID');
  if (format.rootRole !== 'case') fail('FORMAT_ROLE');
  const branches = [`${prefix}resolve/`, `${prefix}04_审计与恢复/state-v2/resolve/`]
    .filter(branch => [...archive.entries.keys()].some(name => name.startsWith(`${branch}successors/`)));
  if (branches.length !== 1) fail('RESOLVE_BRANCH');
  const branch = branches[0];
  const genesisDigest = sha(`WB05-GENESIS\n${sha(anchor)}\nresolve`);
  let headDigest = genesisDigest;
  let sequence = 0;
  let current = null;
  let previousObjectDigest = null;
  const chain = [];
  const visited = new Set();
  for (;;) {
    const name = `${branch}successors/next-${headDigest}.json`;
    if (!archive.entries.has(name)) break;
    if (sequence >= ACTIVATION_MAX_CHAIN) fail('CHAIN_LIMIT');
    const bytes = archive.read(name);
    const record = checked(() => parseActivation(bytes), 'ACTIVATION_INVALID');
    if (record.workspaceId !== format.workspaceId || record.epochId !== format.epochId
        || record.resourceKey !== 'resolve' || record.predecessorDigest !== headDigest
        || record.sequence !== sequence + 1 || record.object.kind !== 'container') fail('ACTIVATION_BINDING');
    previousObjectDigest = current?.object.sha256 ?? null;
    current = record;
    headDigest = sha(bytes);
    sequence = record.sequence;
    visited.add(name);
    chain.push({ sequence, headDigest, generationId: record.object.generationId,
      action: record.object.containerAction });
  }
  if (!current) fail('RESOLVE_EMPTY');
  const containerPath = `${branch}objects/${current.object.generationId}/container.json`;
  const bytes = artifactBytes(archive, containerPath, current.object);
  const verdict = verifyContainer(bytes);
  if (!verdict.ok) fail('CONTAINER_INVALID');
  const container = verdict.container;
  if (container.action !== current.object.containerAction || container.operationId !== current.operationId
      || container.requestDigest !== current.requestDigest || container.preStateDigest !== previousObjectDigest)
    fail('CONTAINER_BINDING');
  const receipt = checked(() => sensitiveResolutionReceiptSchema.parse(container.payload), 'RESOLUTION_RECEIPT');
  if (new Set(receipt.documents.map(document => document.documentId)).size !== receipt.documents.length)
    fail('DUPLICATE_DOCUMENT');

  const parsedPrefix = `${prefix}02_解析中间产物/`;
  const routes = [];
  for (const name of archive.entries.keys()) {
    if (!name.startsWith(parsedPrefix) || !/^[^/]+\/route\.json$/.test(name.slice(parsedPrefix.length))) continue;
    const route = checked(() => routeRecordSchema.parse(archive.json(name)), 'ROUTE_INVALID');
    if (route.workspaceId !== format.workspaceId
        || name !== `${parsedPrefix}${route.routeJobId}/route.json`) fail('ROUTE_BINDING');
    routes.push(route);
  }
  routes.sort(compareRouteSummaries);
  const documents = receipt.documents.map(bound => {
    const route = routes.find(candidate => candidate.materialId === bound.documentId);
    if (!route || route.status !== 'succeeded' || !route.artifact) fail('SOURCE_ROUTE_UNAVAILABLE');
    const jobId = route.artifact.jobId;
    const jobPrefix = `${parsedPrefix}${jobId}/`;
    let text;
    let sourceKind;
    if (route.finalEngine === 'markitdown' && route.artifact.output === 'document.md') {
      text = checked(() => decode(artifactBytes(archive, `${jobPrefix}document.md`, route.artifact)), 'TEXT_INVALID');
      sourceKind = 'verified-text';
    } else if (route.finalEngine === 'mineru' && route.artifact.output === 'ocr.json') {
      artifactBytes(archive, `${jobPrefix}ocr.json`, route.artifact);
      const completion = checked(() => completionSchema.parse(archive.json(`${jobPrefix}ocr-complete.json`)), 'OCR_COMPLETION');
      const result = completion.result;
      if (completion.workspaceId !== format.workspaceId || completion.materialId !== bound.documentId
          || completion.jobId !== jobId || result.sourceSha256 !== route.sourceSha256
          || result.sha256 !== route.artifact.sha256 || result.bytes !== route.artifact.bytes) fail('OCR_COMPLETION_BINDING');
      const doc = checked(() => ocrDocumentSchema.parse(archive.json(`${jobPrefix}ocr.json`)), 'OCR_DOCUMENT');
      if (doc.sourceSha256 !== route.sourceSha256 || doc.pageCount !== result.pageCount) fail('OCR_DOCUMENT_BINDING');
      // Exact Main projection in RouteRecordStore.readOcrSourceAt: page order,
      // then the original block order on each page, with one LF between blocks.
      text = doc.pages.flatMap(page => doc.blocks.filter(block => block.page === page.page)
        .map(block => block.text)).join('\n');
      sourceKind = 'ocr';
    } else fail('SOURCE_ENGINE');
    const textSHA = sha(text);
    const lengthMismatch = text.length !== bound.textLength;
    const shaMismatch = textSHA !== bound.textSha256;
    const scalars = Array.from(text);
    const nonBmpCodePoints = [...new Set(scalars.filter(char => char.codePointAt(0) > 0xffff)
      .map(char => `U+${char.codePointAt(0).toString(16).toUpperCase()}`))];
    return { documentId: bound.documentId, sourceKind, jobId, routeJobId: route.routeJobId,
      textSHA, receiptSHA: bound.textSha256, receiptLength: bound.textLength,
      codePoints: scalars.length, utf16Length: text.length,
      mismatch: lengthMismatch || shaMismatch, lengthMismatch, shaMismatch, nonBmpCodePoints };
  });
  return {
    zip: { bytes: archive.raw.length, sha256: sha(archive.raw), memberCount: archive.entries.size },
    binding: { workspaceId: format.workspaceId, epochId: format.epochId,
      formatDigest: sha(anchor), genesisDigest, headDigest, sequence,
      generationId: current.object.generationId, containerDigest: sha(bytes),
      containerSelfDigest: container.containerSha256, containerAction: container.action,
      terminalSuccessorPresent: false, chain,
      unreachableSuccessorCount: [...archive.entries.keys()].filter(name =>
        name.startsWith(`${branch}successors/next-`) && name.endsWith('.json') && !visited.has(name)).length },
    documents,
    limitations: [
      'Snapshot selection and terminal successor absence are verified only within this ZIP.',
      'No running workspace registration or expected format digest was supplied.',
      'Imports, original materials, and actual running product bytes are not verified.',
      'Filesystem identity, ACL, path, lease, and concurrent mutation checks are not reproduced.',
      'Historical attempt directories, OCR images/crops, and quality reports are not fully validated here.',
      'A text mismatch proves the current Main text comparison would reject if earlier source checks succeed.',
      'This diagnosis does not establish the first rejection in the observed run or product acceptance.',
    ],
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length !== 3) {
    console.error(JSON.stringify({ error: 'RESOLUTION_DIAGNOSTIC_EXPECT_ZIP_PATH' }));
    process.exitCode = 2;
  } else {
    try { console.log(JSON.stringify(await inspectResolution(process.argv[2]))); }
    catch (error) {
      const code = /^RESOLUTION_DIAGNOSTIC_[A-Z_]+$/.test(error?.message ?? '')
        ? error.message : 'RESOLUTION_DIAGNOSTIC_INVALID_INPUT';
      console.error(JSON.stringify({ error: code }));
      process.exitCode = 1;
    }
  }
}

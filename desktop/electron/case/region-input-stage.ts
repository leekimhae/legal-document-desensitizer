import { createHash } from 'node:crypto';
import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import {
  SENSITIVE_REGION_MAX_CASE_PAGES, SENSITIVE_REGION_MAX_DOCUMENTS, SENSITIVE_REGION_MAX_IMAGE_BYTES,
  SENSITIVE_REGION_MAX_INDEX_BYTES, SENSITIVE_REGION_MAX_JOB_INPUT_BYTES,
  SENSITIVE_REGION_MAX_PAGES,
} from '../../shared/region-contract.ts';
import { NativePathBroker, PathError } from '../paths/native-broker.ts';

const CHUNK = 1024 * 1024;
const SHA = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export interface RegionSourceFile {
  documentId: string; page: number; path: string; anchor: string;
  anchorIdentity: string; identity: string; bytes: number; sha256: string;
}
/** No caller-supplied paths. The isolated worker reconstructs this already
 * granted original from the batch and material IDs, then checks its handle and SHA. */
export interface RegionTextInspection {
  documentId: string; batchId: string; extension: string;
  identity: string; bytes: number; sha256: string;
}
export interface RegionStagePayload {
  sourceKind: 'ocr-verified';
  caseDocuments: Array<{ documentId: string; text: string; sourceKind: 'ocr' | 'verified-text';
    sourceSha256: string; routeJobId: string | null; jobId: string | null }>;
  materials: Array<{ documentId: string; text: string; pages: Array<{
    page: number; imageSha256: string; width: number; height: number;
    channels: number; blocks: unknown[];
  }> }>;
  receipt: unknown; decision: unknown; manualDraft: unknown;
}
export interface RegionIndexReference {
  indexSha256: string; indexBytes: number; indexIdentity: string;
}

export class RegionStageError extends Error {
  readonly code: 'RESOURCE_LIMIT' | 'SENSITIVE_REGION_SOURCE_UNAVAILABLE' | 'ISOLATION_REQUIRED';
  constructor(code: 'RESOURCE_LIMIT' | 'SENSITIVE_REGION_SOURCE_UNAVAILABLE' | 'ISOLATION_REQUIRED') {
    super(code);
    this.code = code;
  }
}

const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

async function writeIndex(broker: NativePathBroker, directory: string, identity: string,
  body: Buffer): Promise<RegionIndexReference> {
  const path = join(directory, 'index.json');
  await broker.writeNew(path, body.subarray(0, CHUNK), { anchor: directory, anchorIdentity: identity });
  let info = await broker.inspect(path, { anchor: directory, anchorIdentity: identity });
  const prefix = createHash('sha256').update(body.subarray(0, CHUNK));
  for (let offset = CHUNK; offset < body.length; offset += CHUNK) {
    info = await broker.append(path, body.subarray(offset, offset + CHUNK), {
      anchor: directory, anchorIdentity: identity, identity: info.identity,
      expectedBytes: offset, expectedDigest: prefix.copy().digest('hex'),
    });
    prefix.update(body.subarray(offset, offset + CHUNK));
  }
  if (info.bytes !== body.length || await broker.hash(path,
    { anchor: directory, anchorIdentity: identity, identity: info.identity,
      maxBytes: SENSITIVE_REGION_MAX_INDEX_BYTES }) !== sha(body))
    throw new RegionStageError('SENSITIVE_REGION_SOURCE_UNAVAILABLE');
  return { indexSha256: sha(body), indexBytes: body.length, indexIdentity: info.identity };
}

export async function removeRegionInput(broker: NativePathBroker, outputDirectory: string,
  outputIdentity: string, _reference?: RegionIndexReference): Promise<void> {
  const directory = join(outputDirectory, 'region-input');
  const info = await broker.inspect(directory,
    { anchor: outputDirectory, anchorIdentity: outputIdentity });
  if (!info.directory) throw new RegionStageError('ISOLATION_REQUIRED');
  await broker.remove(directory, { anchor: outputDirectory,
    anchorIdentity: outputIdentity, identity: info.identity });
}

/** Reap raw copies from killed jobs; safe outputs and audit files are untouched.
 *  Every deletion is fenced by the currently observed parent and child IDs. */
export async function recoverRegionInputs(broker: NativePathBroker,
  caseRoot: string, signal?: AbortSignal): Promise<number> {
  signal?.throwIfAborted();
  const caseInfo = await broker.inspect(caseRoot);
  const jobsRoot = join(caseRoot, '02_解析中间产物');
  const jobsInfo = await broker.inspect(jobsRoot,
    { anchor: caseRoot, anchorIdentity: caseInfo.identity });
  if (!caseInfo.directory || !jobsInfo.directory)
    throw new RegionStageError('ISOLATION_REQUIRED');
  const names = (await readdir(jobsRoot)).filter((name) => UUID.test(name));
  if (names.length > 4096) throw new RegionStageError('RESOURCE_LIMIT');
  let removed = 0;
  for (const name of names) {
    signal?.throwIfAborted();
    const job = join(jobsRoot, name);
    const jobInfo = await broker.inspect(job,
      { anchor: jobsRoot, anchorIdentity: jobsInfo.identity });
    if (!jobInfo.directory) throw new RegionStageError('ISOLATION_REQUIRED');
    const raw = join(job, 'region-input');
    try { await lstat(raw); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    signal?.throwIfAborted();
    await removeRegionInput(broker, job, jobInfo.identity);
    removed++;
  }
  return removed;
}

export async function stageRegionInput(broker: NativePathBroker, outputDirectory: string,
  outputIdentity: string, payload: RegionStagePayload,
  sources: readonly RegionSourceFile[], textInspections: readonly RegionTextInspection[] = []): Promise<RegionIndexReference> {
  if (payload.sourceKind !== 'ocr-verified' || !Array.isArray(payload.materials)
      || payload.materials.length > SENSITIVE_REGION_MAX_DOCUMENTS)
    throw new RegionStageError('SENSITIVE_REGION_SOURCE_UNAVAILABLE');
  const documents = payload.caseDocuments;
  if (!Array.isArray(documents) || documents.length < 1 || documents.length > SENSITIVE_REGION_MAX_DOCUMENTS)
    throw new RegionStageError('SENSITIVE_REGION_SOURCE_UNAVAILABLE');
  const ids = new Set<string>();
  for (const document of documents) {
    if (!document || Object.keys(document).sort().join(',') !== 'documentId,jobId,routeJobId,sourceKind,sourceSha256,text'
        || typeof document.documentId !== 'string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(document.documentId)
        || ids.has(document.documentId) || typeof document.text !== 'string'
        || !['ocr', 'verified-text'].includes(document.sourceKind)
        || typeof document.sourceSha256 !== 'string' || !SHA.test(document.sourceSha256)
        || !((document.jobId === null && document.routeJobId === null && document.sourceKind === 'verified-text')
          || (typeof document.jobId === 'string' && UUID.test(document.jobId)
            && typeof document.routeJobId === 'string' && UUID.test(document.routeJobId))))
      throw new RegionStageError('SENSITIVE_REGION_SOURCE_UNAVAILABLE');
    ids.add(document.documentId);
  }
  const ocrDocuments = documents.filter(document => document.sourceKind === 'ocr');
  if (ocrDocuments.length !== payload.materials.length || ocrDocuments.some((document, index) =>
    document.documentId !== payload.materials[index].documentId || document.text !== payload.materials[index].text))
    throw new RegionStageError('SENSITIVE_REGION_SOURCE_UNAVAILABLE');
  const expected = payload.materials.flatMap((material, materialIndex) => {
    if (!Array.isArray(material.pages) || material.pages.length < 1
        || material.pages.length > SENSITIVE_REGION_MAX_PAGES)
      throw new RegionStageError('RESOURCE_LIMIT');
    return material.pages.map((page, pageIndex) => ({ material, materialIndex,
      page, pageIndex }));
  });
  if (expected.length > SENSITIVE_REGION_MAX_CASE_PAGES) throw new RegionStageError('RESOURCE_LIMIT');
  if (expected.length !== sources.length) throw new RegionStageError('SENSITIVE_REGION_SOURCE_UNAVAILABLE');
  const directory = join(outputDirectory, 'region-input');
  let created = false;
  try {
    const directoryInfo = await broker.mkdir(directory,
      { anchor: outputDirectory, anchorIdentity: outputIdentity });
    created = true;
    const files = [];
    let total = 0;
    for (const [index, item] of expected.entries()) {
      const source = sources[index];
      if (source.documentId !== item.material.documentId || source.page !== item.pageIndex + 1
          || item.page.page !== item.pageIndex + 1 || source.sha256 !== item.page.imageSha256
          || !SHA.test(source.sha256))
        throw new RegionStageError('SENSITIVE_REGION_SOURCE_UNAVAILABLE');
      if (!Number.isInteger(source.bytes) || source.bytes < 1
          || source.bytes > SENSITIVE_REGION_MAX_IMAGE_BYTES)
        throw new RegionStageError('RESOURCE_LIMIT');
      total += source.bytes;
      if (total > SENSITIVE_REGION_MAX_JOB_INPUT_BYTES) throw new RegionStageError('RESOURCE_LIMIT');
      const name = `page-${String(item.materialIndex + 1).padStart(4, '0')}-${String(item.pageIndex + 1).padStart(4, '0')}.png`;
      const copied = await broker.copyNew(source.path, join(directory, name), {
        anchor: source.anchor, anchorIdentity: source.anchorIdentity, identity: source.identity,
        destinationAnchor: directory, destinationAnchorIdentity: directoryInfo.identity,
        expectedSha256: source.sha256, maxBytes: SENSITIVE_REGION_MAX_IMAGE_BYTES,
      });
      if (copied.bytes !== source.bytes) throw new RegionStageError('SENSITIVE_REGION_SOURCE_UNAVAILABLE');
      files.push({ documentId: source.documentId, page: source.page, name,
        bytes: copied.bytes, sha256: copied.sha256, identity: copied.identity });
    }
    const index = { version: 'region-input-v2', sourceKind: 'ocr-verified-files', caseDocuments: documents,
      materials: payload.materials, receipt: payload.receipt, decision: payload.decision,
      manualDraft: payload.manualDraft, pages: files,
      ...(textInspections.length ? {textInspections} : {}) };
    const body = Buffer.from(JSON.stringify(index), 'utf8');
    if (body.length < 1 || body.length > SENSITIVE_REGION_MAX_INDEX_BYTES
        || total + body.length > SENSITIVE_REGION_MAX_JOB_INPUT_BYTES)
      throw new RegionStageError('RESOURCE_LIMIT');
    return await writeIndex(broker, directory, directoryInfo.identity, body);
  } catch (error) {
    if (created) {
      try { await removeRegionInput(broker, outputDirectory, outputIdentity); }
      catch { throw new RegionStageError('ISOLATION_REQUIRED'); }
    }
    if (error instanceof RegionStageError) throw error;
    if (error instanceof PathError && error.code === 'PATH_LIMIT') throw new RegionStageError('RESOURCE_LIMIT');
    throw new RegionStageError('SENSITIVE_REGION_SOURCE_UNAVAILABLE');
  }
}

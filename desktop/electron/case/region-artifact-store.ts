import { createHash } from 'node:crypto';
import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { finalRegionPlanSchema, verifyFinalRegionPlanDigests, type FinalRegionPlan } from '../../shared/final-region-contract.ts';
import { SENSITIVE_REGION_MAX_JOB_OUTPUT_BYTES,
  SENSITIVE_REGION_MAX_OUTPUT_BYTES, SENSITIVE_REGION_MAX_RECEIPT_BYTES, regionBoxPixelCount } from '../../shared/region-contract.ts';
import { regionManifestSchema, regionWorkerReceiptSchema,
  type RegionManifest } from '../../shared/region-render-contract.ts';
import { NativePathBroker, PathError, type NativeInfo } from '../paths/native-broker.ts';

const CHUNK = 1024 * 1024;
const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const canonical = (value: unknown): string => JSON.stringify(value, (_key, item) =>
  item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item as Record<string, unknown>)
      .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item);
const digest = (value: unknown) => sha(Buffer.from(canonical(value), 'utf8'));

export class RegionArtifactError extends Error {
  readonly code: 'SENSITIVE_REGION_OUTPUT_INVALID' | 'SENSITIVE_REGION_MANIFEST_TAMPERED';
  constructor(code: RegionArtifactError['code'], cause?: unknown) {
    super(code, { cause }); this.code = code;
  }
}

function checked<T>(body: () => T, code: RegionArtifactError['code']): T {
  try { return body(); } catch { throw new RegionArtifactError(code); }
}

async function present(path: string): Promise<boolean> {
  try { await lstat(path); return true; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

async function ensureDirectory(broker: NativePathBroker, path: string,
  anchor: string, anchorIdentity: string): Promise<NativeInfo> {
  const check = { anchor, anchorIdentity };
  if (await present(path)) {
    const info = await broker.inspect(path, check);
    if (!info.directory) throw new RegionArtifactError('SENSITIVE_REGION_MANIFEST_TAMPERED');
    return info;
  }
  const info = await broker.mkdir(path, check);
  if (!info.directory) throw new RegionArtifactError('SENSITIVE_REGION_MANIFEST_TAMPERED');
  return info;
}

async function pageInfo(broker: NativePathBroker, path: string, parent: string,
  parentIdentity: string, expected: { bytes: number; sha256: string; width: number;
    height: number }, code: RegionArtifactError['code']): Promise<NativeInfo> {
  try {
    const check = { anchor: parent, anchorIdentity: parentIdentity };
    const info = await broker.inspect(path, check);
    if (info.directory || info.bytes !== expected.bytes || info.bytes < 33
        || info.bytes > SENSITIVE_REGION_MAX_OUTPUT_BYTES) throw new RegionArtifactError(code);
    const exact = { ...check, identity: info.identity,
      maxBytes: SENSITIVE_REGION_MAX_OUTPUT_BYTES };
    const header = await broker.readPrefix(path, 33, exact);
    if (!header.subarray(0, 8).equals(PNG_SIGNATURE)
        || header.readUInt32BE(8) !== 13 || header.toString('ascii', 12, 16) !== 'IHDR'
        || header.readUInt32BE(16) !== expected.width
        || header.readUInt32BE(20) !== expected.height
        || header[24] !== 8 || ![2, 6].includes(header[25])
        || await broker.hash(path, exact) !== expected.sha256) throw new RegionArtifactError(code);
    return info;
  } catch (error) {
    if (error instanceof RegionArtifactError) throw error;
    if (code === 'SENSITIVE_REGION_OUTPUT_INVALID')
      throw new RegionArtifactError(code, error);
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT')
      throw new RegionArtifactError(code, error);
    if (error instanceof PathError && error.code === 'PATH_IO') {
      // PATH_IO also represents access and other native failures. Only an
      // independently observed missing owned PNG is an artifact blocker.
      let missing: boolean;
      try { missing = !(await present(path)); } catch { throw error; }
      if (missing) throw new RegionArtifactError(code, error);
    }
    throw error;
  }
}

function manifestDigest(manifest: Omit<RegionManifest, 'renderDigest'>): string {
  return digest(manifest);
}

/** For a verified case with no raster sources, the witness binds that fact
 * to this exact final plan. No image job or empty on-disk manifest is needed. */
export function textOnlyPageBinding(plan: FinalRegionPlan) {
  if (plan.materials.length !== 0) return null;
  return { planDigest: plan.planDigest, contextDigest: plan.contextDigest, pages: [],
    renderDigest: digest({ kind: 'verified-text-only', planDigest: plan.planDigest }) };
}

export function parseRegionManifest(raw: unknown): RegionManifest {
  const manifest = checked(() => regionManifestSchema.parse(raw),
    'SENSITIVE_REGION_MANIFEST_TAMPERED');
  const { renderDigest, ...body } = manifest;
  if (manifestDigest(body) !== renderDigest)
    throw new RegionArtifactError('SENSITIVE_REGION_MANIFEST_TAMPERED');
  return manifest;
}

/** Validates the complete isolated worker product before copying any page into
 * the internal candidate area. The caller owns the case lock and ledger commit. */
export async function stageRegionProduct(broker: NativePathBroker, caseRoot: string,
  workspaceId: string, job: string, jobIdentity: string, rawPlan: unknown,
  rawReceipt: unknown): Promise<RegionManifest> {
  const code = 'SENSITIVE_REGION_OUTPUT_INVALID';
  const plan = checked(() => finalRegionPlanSchema.parse(rawPlan), code);
  if (!await verifyFinalRegionPlanDigests(plan) || !plan.publishable)
    throw new RegionArtifactError(code);
  const receipt = checked(() => regionWorkerReceiptSchema.parse(rawReceipt), code);
  if (receipt.planDigest !== plan.planDigest || receipt.contextDigest !== plan.contextDigest)
    throw new RegionArtifactError(code);
  const planned = plan.materials.flatMap((material, materialIndex) =>
    material.pages.map((page, pageIndex) => ({ material, materialIndex, page, pageIndex })));
  if (planned.length !== receipt.pages.length) throw new RegionArtifactError(code);
  const output = join(job, 'region-output');
  let outputInfo: NativeInfo;
  try {
    outputInfo = await broker.inspect(output, { anchor: job, anchorIdentity: jobIdentity });
    if (!outputInfo.directory) throw Error();
    const expectedNames = new Set(['receipt.json', ...planned.map(({ materialIndex, pageIndex }) =>
      `page-${String(materialIndex + 1).padStart(4, '0')}-${String(pageIndex + 1).padStart(4, '0')}.png`)]);
    const observedNames = await readdir(output);
    if (observedNames.length !== expectedNames.size
        || observedNames.some((name) => !expectedNames.has(name))) throw Error();
    const path = join(output, 'receipt.json');
    const anchor = { anchor: output, anchorIdentity: outputInfo.identity };
    const info = await broker.inspect(path, anchor);
    const expected = Buffer.from(canonical(receipt), 'utf8');
    if (info.directory || info.bytes !== expected.length || info.bytes > SENSITIVE_REGION_MAX_RECEIPT_BYTES)
      throw Error();
    const check = { ...anchor, identity: info.identity };
    if (info.bytes <= CHUNK) {
      if (!(await broker.read(path, { ...check, maxBytes: CHUNK })).equals(expected)) throw Error();
    } else {
      for (let offset = 0; offset < info.bytes; offset += CHUNK) {
        const part = expected.subarray(offset, offset + CHUNK);
        const bytes = await broker.readChunk(path, offset, part.length,
          { ...check, maxBytes: SENSITIVE_REGION_MAX_RECEIPT_BYTES });
        if (!bytes.equals(part)) throw Error();
      }
    }
  } catch { throw new RegionArtifactError(code); }

  const pages: RegionManifest['pages'] = [];
  let total = 0;
  const verified: Array<{ source: string; info: NativeInfo; sha256: string }> = [];
  for (const [index, { material, materialIndex, page, pageIndex }] of planned.entries()) {
    const item = receipt.pages[index];
    const name = `page-${String(materialIndex + 1).padStart(4, '0')}-${String(pageIndex + 1).padStart(4, '0')}.png`;
    if (item.documentId !== material.documentId || item.page !== page.page
        || item.name !== name || item.boxCount !== page.boxes.length
        || item.boxPixelCount !== regionBoxPixelCount(page.boxes)
        || (item.boxCount === 0 && item.sha256 !== page.imageSha256))
      throw new RegionArtifactError(code);
    total += item.bytes;
    if (total > SENSITIVE_REGION_MAX_JOB_OUTPUT_BYTES) throw new RegionArtifactError(code);
    const source = join(output, name);
    const info = await pageInfo(broker, source, output, outputInfo.identity,
      { bytes: item.bytes, sha256: item.sha256, width: page.width, height: page.height }, code);
    verified.push({ source, info, sha256: item.sha256 });
    const { name: _name, ...metadata } = item;
    pages.push({ ...metadata, width: page.width, height: page.height,
      sourceSha256: page.imageSha256 });
  }

  try {
    const rootInfo = await broker.inspect(caseRoot);
    const candidate = join(caseRoot, '05_发布暂存');
    const candidateInfo = await broker.inspect(candidate,
      { anchor: caseRoot, anchorIdentity: rootInfo.identity });
    if (!candidateInfo.directory) throw Error();
    const region = join(candidate, 'regions');
    const regionInfo = await ensureDirectory(broker, region, candidate, candidateInfo.identity);
    const pageRoot = join(region, 'pages');
    const pageRootInfo = await ensureDirectory(broker, pageRoot, region, regionInfo.identity);
    for (const [index, item] of verified.entries()) {
      const destination = join(pageRoot, `${item.sha256}.png`);
      if (await present(destination)) {
        await pageInfo(broker, destination, pageRoot, pageRootInfo.identity,
          { bytes: receipt.pages[index].bytes,
            sha256: item.sha256, width: pages[index].width,
            height: pages[index].height },
          'SENSITIVE_REGION_MANIFEST_TAMPERED');
      } else {
        await broker.copyNew(item.source, destination,
          { anchor: output, anchorIdentity: outputInfo.identity, identity: item.info.identity,
            destinationAnchor: pageRoot, destinationAnchorIdentity: pageRootInfo.identity,
            expectedSha256: item.sha256, maxBytes: SENSITIVE_REGION_MAX_OUTPUT_BYTES });
      }
    }
  } catch (error) {
    if (error instanceof RegionArtifactError) throw error;
    throw new RegionArtifactError(code, error);
  }
  const body = { version: 'region-manifest-v1' as const, workspaceId,
    planDigest: plan.planDigest, contextDigest: plan.contextDigest, pages };
  return checked(() => regionManifestSchema.parse({ ...body,
    renderDigest: manifestDigest(body) }), code);
}

async function storedPage(broker: NativePathBroker, caseRoot: string,
  item: RegionManifest['pages'][number]): Promise<{ path: string; info: NativeInfo;
  pageRoot: string; pageRootIdentity: string }> {
  const code = 'SENSITIVE_REGION_MANIFEST_TAMPERED';
  const rootInfo = await broker.inspect(caseRoot);
  const candidate = join(caseRoot, '05_发布暂存');
  const candidateInfo = await broker.inspect(candidate,
    { anchor: caseRoot, anchorIdentity: rootInfo.identity });
  const region = join(candidate, 'regions');
  const regionInfo = await broker.inspect(region,
    { anchor: candidate, anchorIdentity: candidateInfo.identity });
  const pageRoot = join(region, 'pages');
  const pageRootInfo = await broker.inspect(pageRoot,
    { anchor: region, anchorIdentity: regionInfo.identity });
  const path = join(pageRoot, `${item.sha256}.png`);
  const info = await pageInfo(broker, path, pageRoot, pageRootInfo.identity,
    item, code);
  return { path, info, pageRoot, pageRootIdentity: pageRootInfo.identity };
}

export async function verifyRegionManifest(broker: NativePathBroker,
  caseRoot: string, raw: unknown): Promise<RegionManifest> {
  const manifest = parseRegionManifest(raw);
  for (const item of manifest.pages) await storedPage(broker, caseRoot, item);
  return manifest;
}

export async function readRegionPage(broker: NativePathBroker, caseRoot: string,
  raw: unknown, documentId: string, number: number): Promise<Buffer> {
  const manifest = parseRegionManifest(raw);
  const item = manifest.pages.find((page) => page.documentId === documentId
    && page.page === number);
  if (!item) throw new RegionArtifactError('SENSITIVE_REGION_MANIFEST_TAMPERED');
  const { path, info, pageRoot, pageRootIdentity } = await storedPage(broker, caseRoot, item);
  try {
    const chunks: Buffer[] = [];
    for (let offset = 0; offset < item.bytes; offset += 1024 * 1024)
      chunks.push(await broker.readChunk(path, offset,
        Math.min(1024 * 1024, item.bytes - offset),
        { anchor: pageRoot, anchorIdentity: pageRootIdentity,
          identity: info.identity, maxBytes: SENSITIVE_REGION_MAX_OUTPUT_BYTES }));
    const bytes = Buffer.concat(chunks);
    if (bytes.length !== item.bytes || sha(bytes) !== item.sha256) throw Error();
    return bytes;
  } catch { throw new RegionArtifactError('SENSITIVE_REGION_MANIFEST_TAMPERED'); }
}

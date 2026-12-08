import { createHash } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { PUBLISH_MAX_FILE_BYTES } from '../../shared/atomic-release-contract.ts';
import { safeTextEngineResultSchema } from '../../shared/sidecar-contract.ts';
import type { NativePathBroker } from '../paths/native-broker.ts';

const MAX_FILE_BYTES = PUBLISH_MAX_FILE_BYTES;

/** Main keeps this reference inside the case lock. No OCR, decisions, manual
 * rules, safe Markdown or report body is returned to the release controller. */
export interface SafeTextPackageReference {
  packagePath: string;
  packageIdentity: string;
  jobIdentity: string;
  documentDirectoryIdentity: string;
  releaseId: string;
  contextDigest: string;
  reportDigest: string;
  files: Array<{ name: string; bytes: number; sha256: string; identity: string }>;
}

export class SafeTextPackageError extends Error {
  readonly code = 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT';
  constructor() { super('SENSITIVE_PUBLISH_CANDIDATE_DRIFT'); }
}

function drift(): never { throw new SafeTextPackageError(); }

async function namesMatch(path: string, expected: readonly string[]): Promise<void> {
  const found = await readdir(path);
  if (found.length !== expected.length ||
      found.some((name) => !expected.includes(name))) drift();
}

/** A report digest is an internal field, not its file SHA-256. Check that the
 * sealed file itself carries the receipt's release and report IDs. */
async function verifyReport(broker: Pick<NativePathBroker, 'read' | 'readBounded'>,
  packagePath: string, packageIdentity: string,
  report: SafeTextPackageReference['files'][number], releaseId: string,
  reportDigest: string): Promise<void> {
  const path = join(packagePath, 'safety-report.json');
  const check = {
    anchor: packagePath, anchorIdentity: packageIdentity,
    identity: report.identity };
  const bytes = report.bytes <= 1024 * 1024 ? await broker.read(path, check)
    : await broker.readBounded(path, { ...check, maxBytes: MAX_FILE_BYTES });
  if (bytes.length !== report.bytes ||
      createHash('sha256').update(bytes).digest('hex') !== report.sha256) drift();
  let parsed: unknown;
  try { parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { drift(); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
      (parsed as Record<string, unknown>).releaseId !== releaseId ||
      (parsed as Record<string, unknown>).reportDigest !== reportDigest) drift();
}

async function inspectPackage(broker: Pick<NativePathBroker, 'inspect' | 'hash' | 'read' | 'readBounded'>,
  reference: SafeTextPackageReference): Promise<void> {
  const outputPath = dirname(reference.packagePath);
  const packageInfo = await broker.inspect(reference.packagePath,
    { anchor: outputPath, anchorIdentity: reference.jobIdentity,
      identity: reference.packageIdentity });
  if (!packageInfo.directory || packageInfo.identity !== reference.packageIdentity) drift();
  const documentsPath = join(reference.packagePath, 'documents');
  const documentsInfo = await broker.inspect(documentsPath,
    { anchor: reference.packagePath, anchorIdentity: reference.packageIdentity,
      identity: reference.documentDirectoryIdentity });
  if (!documentsInfo.directory ||
      documentsInfo.identity !== reference.documentDirectoryIdentity) drift();

  const documents = reference.files.slice(0, -1);
  await namesMatch(reference.packagePath, ['documents', 'safety-report.json']);
  await namesMatch(documentsPath, documents.map((item) => item.name.slice('documents/'.length)));
  for (const item of reference.files) {
    const isDocument = item.name.startsWith('documents/');
    const anchor = isDocument ? documentsPath : reference.packagePath;
    const anchorIdentity = isDocument
      ? reference.documentDirectoryIdentity : reference.packageIdentity;
    const path = join(reference.packagePath, item.name);
    const info = await broker.inspect(path,
      { anchor, anchorIdentity, identity: item.identity });
    if (info.directory || info.identity !== item.identity || info.bytes !== item.bytes ||
        info.bytes > MAX_FILE_BYTES || await broker.hash(path,
          { anchor, anchorIdentity, identity: item.identity,
            maxBytes: MAX_FILE_BYTES }) !== item.sha256) drift();
  }
  await verifyReport(broker, reference.packagePath, reference.packageIdentity,
    reference.files.at(-1)!, reference.releaseId, reference.reportDigest);
  // Reject an extra child created while we were hashing, and a swapped parent
  // that made readdir and broker.inspect observe different directory trees.
  await namesMatch(reference.packagePath, ['documents', 'safety-report.json']);
  await namesMatch(documentsPath, documents.map((item) => item.name.slice('documents/'.length)));
  const after = await broker.inspect(reference.packagePath,
    { anchor: outputPath, anchorIdentity: reference.jobIdentity,
      identity: reference.packageIdentity });
  if (!after.directory || after.identity !== reference.packageIdentity) drift();
}

/** Validate the case sidecar's small receipt and every on-disk output before
 * anything is made readable to the publisher. Paths are derived from the job;
 * neither the worker nor a caller may pick a file elsewhere in the case. */
export async function verifySafeTextPackage(
  broker: Pick<NativePathBroker, 'inspect' | 'hash' | 'read' | 'readBounded'>,
  outputDirectory: string, outputIdentity: string,
  expected: { releaseId: string; contextDigest: string }, raw: unknown,
): Promise<SafeTextPackageReference> {
  try {
    const result = safeTextEngineResultSchema.safeParse(raw);
    if (!result.success || result.data.receipt.releaseId !== expected.releaseId ||
        result.data.receipt.contextDigest !== expected.contextDigest) drift();
    const packagePath = join(outputDirectory, 'publish-safe-text');
    const packageInfo = await broker.inspect(packagePath,
      { anchor: outputDirectory, anchorIdentity: outputIdentity });
    if (!packageInfo.directory) drift();
    const documentsInfo = await broker.inspect(join(packagePath, 'documents'),
      { anchor: packagePath, anchorIdentity: packageInfo.identity });
    if (!documentsInfo.directory) drift();
    const reference: SafeTextPackageReference = {
      packagePath, packageIdentity: packageInfo.identity,
      jobIdentity: outputIdentity, documentDirectoryIdentity: documentsInfo.identity,
      releaseId: result.data.receipt.releaseId,
      contextDigest: result.data.receipt.contextDigest,
      reportDigest: result.data.receipt.reportDigest,
      files: result.data.receipt.files.map((item) => ({ ...item, identity: '' })),
    };
    for (const item of reference.files) {
      const document = item.name.startsWith('documents/');
      const path = join(packagePath, item.name);
      const info = await broker.inspect(path, { anchor: document
        ? join(packagePath, 'documents') : packagePath,
      anchorIdentity: document ? documentsInfo.identity : packageInfo.identity });
      if (info.directory) drift();
      item.identity = info.identity;
    }
    await inspectPackage(broker, reference);
    return reference;
  } catch { return drift(); }
}

/** Revalidate before handing the reference to a publisher grant. The publisher
 * repeats these checks at actual read, closing a later write/swap window. */
export async function recheckSafeTextPackage(
  broker: Pick<NativePathBroker, 'inspect' | 'hash' | 'read' | 'readBounded'>,
  reference: SafeTextPackageReference): Promise<void> {
  try { await inspectPackage(broker, reference); }
  catch { drift(); }
}

/** Exactly the wire subset later passed to `publish.publish`. */
export function publisherSafeTextReference(reference: SafeTextPackageReference) {
  return { packagePath: reference.packagePath,
    packageIdentity: reference.packageIdentity,
    contextDigest: reference.contextDigest,
    files: reference.files.map(({ name, bytes, sha256, identity }) =>
      ({ name, bytes, sha256, identity })) };
}

/** The grant validator uses a strict schema. Keep Main-only job and documents
 * identities in the internal reference; pass only its named grant fields. */
export function publisherGrantSafeTextReference(reference: SafeTextPackageReference) {
  return { ...publisherSafeTextReference(reference),
    releaseId: reference.releaseId, reportDigest: reference.reportDigest };
}

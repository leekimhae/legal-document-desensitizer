/* eslint-disable no-control-regex -- Intentionally reject binary control characters in text files. */
import { open, unlink, chmod, type FileHandle } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { extname, join } from 'node:path';
import { extensionSchema, importLimits, type SourceRecord } from '../../shared/import-contract.ts';
import { inspectSource, sameFile, refuse, displayName } from './source-path.ts';
import { decodeTextChunk, identifyFile, textDecoders } from './file-kind.ts';
import { withNativePaths, type NativePathBroker } from '../paths/native-broker.ts';

export interface Candidate { path: string; selectionRoot: string; relativeSource: string }
export async function hashHandle(handle: FileHandle, size: number, alive: () => boolean, consume?: (bytes: Buffer) => Promise<void>): Promise<string> {
  const hash = createHash('sha256'); const buffer = Buffer.alloc(65536); let offset = 0;
  while (offset < size) {
    if (!alive()) refuse('IMPORT_CANCELLED');
    const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, size - offset), offset);
    if (!bytesRead) refuse('IMPORT_CHANGED');
    const bytes = buffer.subarray(0, bytesRead); hash.update(bytes); if (consume) await consume(bytes); offset += bytesRead;
  }
  if ((await handle.read(buffer, 0, 1, offset)).bytesRead !== 0) refuse('IMPORT_CHANGED');
  return hash.digest('hex');
}
export async function verifyStoredFile(path: string, size: number, expected: string, alive: () => boolean,
  broker?: NativePathBroker): Promise<void> {
  const before = await inspectSource(path,broker);
  if (!before.isFile() || before.size !== BigInt(size) || (before.mode & 0o222n) !== 0n) refuse('IMPORT_INTEGRITY');
  if (!alive()) refuse('IMPORT_CANCELLED');
  const actual = broker ? await broker.hash(path, {maxBytes:size}) : await withNativePaths(native => native.hash(path, {maxBytes:size}));
  if (!alive()) refuse('IMPORT_CANCELLED');
  if (actual !== expected || !sameFile(before, await inspectSource(path,broker))) refuse('IMPORT_INTEGRITY');
}

export async function copySource(candidate: Candidate, destination: string, importedAt: string, alive: () => boolean, maxBytes = importLimits.fileBytes, checkpoint:(point:string)=>Promise<void> = async()=>{}): Promise<SourceRecord> {
  const extension = extensionSchema.safeParse(extname(candidate.path).toLowerCase());
  if (!extension.success) refuse('IMPORT_TYPE');
  const before = await inspectSource(candidate.path);
  if (!before.isFile()) refuse('IMPORT_PATH');
  if (before.size > BigInt(importLimits.fileBytes)) refuse('FILE_TOO_LARGE');
  if (before.size < 1n || before.size > BigInt(maxBytes)) refuse('IMPORT_LIMIT');
  const source = await open(candidate.path, 'r');
  const materialId = randomUUID(); const final = join(destination, `${materialId}${extension.data}`);
  const temporary = join(destination, `.${materialId}.tmp`);
  let ownTemporary = false; let ownFinal = false; let committed = false;
  try {
    if (!sameFile(before, await source.stat({ bigint: true })) || !sameFile(before, await inspectSource(candidate.path))) refuse('IMPORT_CHANGED');
    const bytes = Number(before.size); const mime = await identifyFile(source, extension.data, bytes);
    const output = await open(temporary, 'wx', 0o600); ownTemporary = true;
    let decoders: TextDecoder[] | undefined;
    const checkText = mime.startsWith('text/');
    let sha256: string;
    try {
      sha256 = await hashHandle(source, bytes, alive, async (chunk) => {
        if (checkText) {
          decoders ??= textDecoders(chunk,extension.data);
          decodeTextChunk(decoders,chunk,true);
        }
        await output.writeFile(chunk);
      });
      if(decoders)decodeTextChunk(decoders,undefined,false);
      await output.sync();
    } finally { await output.close(); }
    await checkpoint('import:copy:flushed');
    if (!sameFile(before, await source.stat({ bigint: true })) || !sameFile(before, await inspectSource(candidate.path))) refuse('IMPORT_CHANGED');
    const sourceSha256 = await hashHandle(source, bytes, alive);
    if (sourceSha256 !== sha256 || !sameFile(before, await source.stat({ bigint: true })) || !sameFile(before, await inspectSource(candidate.path))) refuse('IMPORT_CHANGED');
    const destinationStat = await inspectSource(destination); if (!destinationStat.isDirectory()) refuse('IMPORT_COLLISION');
    if (!alive()) refuse('IMPORT_CANCELLED');
    try { await withNativePaths((broker) => broker.moveNew(temporary,final)); ownFinal = true; ownTemporary = false; }
    catch (error) { if ((error as {code?:string}).code === 'PATH_COLLISION') refuse('IMPORT_COLLISION'); throw error; }
    await checkpoint('import:copy:promoted');
    await chmod(final, 0o444);
    await verifyStoredFile(final, bytes, sha256, alive);
    committed = true;
    return { materialId, name: displayName(candidate.path), bytes, sha256, sourceSha256, extension: extension.data, mime, importedAt,
      sourcePath: candidate.path, selectionRoot: candidate.selectionRoot, relativeSource: candidate.relativeSource,
      sourceIdentity: { device: before.dev.toString(), inode: before.ino.toString(), mtimeNs: before.mtimeNs.toString(), ctimeNs: before.ctimeNs.toString() } };
  } finally {
    await source.close();
    if (ownTemporary) await unlink(temporary);
    if (ownFinal && !committed) { await chmod(final, 0o600); await unlink(final); }
  }
}

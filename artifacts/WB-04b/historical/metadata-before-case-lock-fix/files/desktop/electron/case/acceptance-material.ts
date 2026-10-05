import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';

/** WB-03.  Preparing a material for a case that already exists.
 *
 *  Moved out of `case-acceptance.ts` so the window board and any point-cast write the
 *  *identical* receipt.  The reason is a defect class rather than tidiness: two copies of a
 *  fixture are two things that can disagree, and the disagreement is invisible until a
 *  product check refuses the result - which is how a `sourcePath` spelled one way in one
 *  place and another way in the other went unnoticed until it was investigated.
 *
 *  The bytes are the real ones: the receipt's `bytes` and `sha256` are verified against the
 *  file on every read, so they have to be the real readings of the real file. */
export async function prepareCaseMaterial(caseRoot: string, workspaceId: string, text: string | Buffer,
  appVersion: string, extension: '.txt' | '.pdf' = '.txt', sequence = 1): Promise<string> {
  const batchId = randomUUID();
  const materialId = randomUUID();
  const bytes = typeof text === 'string' ? Buffer.from(text, 'utf8') : text;
  const sha256 = (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex');
  const materialDir = join(caseRoot, '01_原始材料', batchId);
  await mkdir(materialDir, { recursive: true });
  const materialPath = join(materialDir, `${materialId}${extension}`);
  await writeFile(materialPath, bytes);
  // The imported copy is read-only once promoted, and `verifyStoredFile` refuses a
  // stored file that is still writable.
  await chmod(materialPath, 0o444);
  const stamp = new Date().toISOString();
  await mkdir(join(caseRoot, '00_任务配置', 'imports'), { recursive: true });
  await writeFile(join(caseRoot, '00_任务配置', 'imports', `${batchId}.json`), JSON.stringify({
    schemaVersion: 1, workspaceId, batchId, sequence, importedAt: stamp, appVersion,
    files: [{ materialId, name: `材料${extension}`, bytes: bytes.length, sha256: sha256(bytes),
      extension, importedAt: stamp, sourcePath: `C:////source////材料${extension}`,
      selectionRoot: 'C:////source', relativeSource: `材料${extension}`, sourceSha256: sha256(bytes),
      mime: extension === '.pdf' ? 'application/pdf' : 'text/plain',
      sourceIdentity: { device: '1', inode: '1', mtimeNs: '1', ctimeNs: '1' } }],
    rejected: [],
  }) + '\n');
  return materialId;
}

// Synchronous Node equivalent of renderer/publication-view.ts publishedMaterialPath.
import { createHash } from 'node:crypto';
export function publishedMaterialPath(releaseId, sourceId) {
  if (typeof releaseId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(releaseId)) throw new Error('B09_RELEASE_ID');
  if (typeof sourceId !== 'string') throw new Error('B09_MATERIAL_ID');
  const prefix=Buffer.from(`WB04a-safe-document-v1\0${releaseId}`), source=Buffer.from(sourceId,'utf8');
  const size=Buffer.alloc(4);size.writeUInt32BE(source.length);
  const bytes=createHash('sha256').update(prefix).update(size).update(source).digest().subarray(0,16);
  bytes[6]=(bytes[6]&0x0f)|0x40;bytes[8]=(bytes[8]&0x3f)|0x80;
  const hex=bytes.toString('hex'),id=`${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  return `versions/${releaseId}/documents/${id}.md`;
}

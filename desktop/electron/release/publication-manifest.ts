import { PUBLISH_MAX_MANIFEST_BYTES } from '../../shared/publication-limits.ts';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { canonicalBytes, ActivationError } from '../../shared/activation-contract.ts';
import { PUBLICATION_V2, publicationManifestSchema, type PublicationManifest } from '../../shared/publication-generation-contract.ts';
import { strictJson } from '../ipc/strict-json.ts';

const sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
export const publicationContentDigest=(entries:PublicationManifest['entries'])=>sha(canonicalBytes(entries));
const inputSchema=z.strictObject({workspaceId:publicationManifestSchema.shape.workspaceId,
  epochId:publicationManifestSchema.shape.epochId,releaseId:publicationManifestSchema.shape.releaseId,
  entries:publicationManifestSchema.shape.entries,provenance:publicationManifestSchema.shape.provenance});
export function buildPublicationManifest(raw:unknown):PublicationManifest{
  const input=inputSchema.parse(raw),entries=[...input.entries].sort((a,b)=>Buffer.compare(Buffer.from(a.path),Buffer.from(b.path)));
  return checked({...input,schemaVersion:2,releaseVersion:PUBLICATION_V2,entries,
    counts:{entryCount:entries.length,byteCount:entries.reduce((sum,entry)=>sum+entry.byteSize,0)},contentDigest:publicationContentDigest(entries)});
}
function checked(raw:unknown):PublicationManifest{
  const manifest=publicationManifestSchema.parse(raw);
  if(manifest.contentDigest!==publicationContentDigest(manifest.entries))throw new ActivationError('OBJECT_INCOMPLETE');
  return manifest;
}
export function publicationManifestBytes(raw:unknown):Uint8Array{
  const bytes=canonicalBytes(checked(raw));if(bytes.length>PUBLISH_MAX_MANIFEST_BYTES)throw new ActivationError('OBJECT_INCOMPLETE');return bytes;
}
export function parsePublicationManifest(bytes:Uint8Array):PublicationManifest{
  try{
    if(bytes.length>PUBLISH_MAX_MANIFEST_BYTES)throw new ActivationError('OBJECT_INCOMPLETE');
    const raw=strictJson(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),manifest=checked(raw);
    if(!Buffer.from(publicationManifestBytes(manifest)).equals(Buffer.from(bytes)))throw new ActivationError('OBJECT_INCOMPLETE');return manifest;
  }catch{throw new ActivationError('OBJECT_INCOMPLETE');}
}

import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { NativePathBroker } from '../paths/native-broker.ts';
import { exists } from '../workspace/recovery-io.ts';
import { ActivationError, CASE_RESOURCE_KEYS, canonicalBytes } from '../../shared/activation-contract.ts';
import { CASE_CONTAINER_MAX_BYTES } from '../../shared/case-storage-limits.ts';

export const generationIdSchema = z.uuid().refine(value => value === value.toLowerCase());
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const identity = z.string().regex(/^[0-9a-f]{8}:[0-9a-f]{16}$/);
export const candidateBindingSchema = z.strictObject({ workspaceId:generationIdSchema,epochId:generationIdSchema,
  resourceKey:z.enum(CASE_RESOURCE_KEYS),predecessorDigest:digest,operationId:generationIdSchema,generationId:generationIdSchema,
  tokenDigest:digest,requestDigest:digest,objectSha256:digest,objectBytes:z.number().int().min(1).max(CASE_CONTAINER_MAX_BYTES) });
export type CandidateBinding = z.infer<typeof candidateBindingSchema>;
const ownershipSchema = z.strictObject({ schemaVersion:z.literal(2),binding:candidateBindingSchema,
  rootIdentity:identity,directoryIdentity:identity,fileIdentity:identity,operationDirectoryIdentity:identity });
const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
function uncertain(): never { throw new ActivationError('OUTCOME_UNCERTAIN'); }
export const generationPaths = (root:string,binding:CandidateBinding) => {
  const state = join(root,'04_审计与恢复/state-v2');
  const directory = join(state,binding.resourceKey,'objects',binding.generationId);
  const operationDirectory = join(state,'operations',binding.operationId);
  return { directory,file:join(directory,'container.json'),operationDirectory,ownership:join(operationDirectory,'candidate.json') };
};

export async function recordGenerationOwnership(broker:NativePathBroker,root:string,rootIdentity:string,
  supplied:CandidateBinding,directoryIdentity:string,fileIdentity:string) {
  const binding=candidateBindingSchema.parse(supplied),paths=generationPaths(root,binding);
  const check={anchor:root,anchorIdentity:rootIdentity};
  const operation=await broker.mkdir(paths.operationDirectory,check);
  const bytes=Buffer.from(canonicalBytes(ownershipSchema.parse({schemaVersion:2,binding,rootIdentity,
    directoryIdentity,fileIdentity,operationDirectoryIdentity:operation.identity})));
  const file=await broker.createHeldFile(paths.ownership,bytes,check);
  if(file.sha256!==sha(bytes)||file.bytes!==bytes.length){await broker.releaseHeld(file.leaseId);uncertain();}
  return {directory:paths.operationDirectory,directoryIdentity:operation.identity,path:paths.ownership,...file};
}

export interface OwnedCandidate { cleanup():Promise<void>; close():Promise<void> }
/** Caller has proved this intent is unactivated. No name is an ownership proof. */
export async function inspectOwnedCandidate(broker:NativePathBroker,root:string,rootIdentity:string,
  supplied:CandidateBinding):Promise<OwnedCandidate|null> {
  const binding=candidateBindingSchema.parse(supplied),paths=generationPaths(root,binding);
  const check={anchor:root,anchorIdentity:rootIdentity},held:string[]=[];
  let closed=false,cleaned=false;
  const close=async()=>{if(closed)return;closed=true;let failure:unknown;
    for(const lease of held.reverse()){try{await broker.releaseHeld(lease);}catch(error){failure??=error;}}
    if(failure)throw failure;};
  try {
    if(!await exists(paths.operationDirectory)) {if(await exists(paths.directory))uncertain();return null;}
    const owner=await broker.tryReadHeldFile(paths.ownership,check);if(!owner.present)uncertain();held.push(owner.file.leaseId);
    if(sha(owner.data)!==owner.file.sha256||owner.data.length>4096)uncertain();
    const record=ownershipSchema.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(owner.data)));
    if(!owner.data.equals(Buffer.from(canonicalBytes(record)))||record.rootIdentity!==rootIdentity||!isDeepStrictEqual(record.binding,binding))uncertain();
    await broker.inspect(paths.operationDirectory,{...check,identity:record.operationDirectoryIdentity});
    const directoryPresent=await exists(paths.directory);
    let filePresent=false;
    if(directoryPresent){await broker.inspect(paths.directory,{...check,identity:record.directoryIdentity});
      const object=await broker.tryOpenHeldFile(paths.file,{...check,maxBytes:CASE_CONTAINER_MAX_BYTES});
      if(object.present){held.push(object.file.leaseId);filePresent=true;
        if(object.file.identity!==record.fileIdentity||object.file.bytes!==binding.objectBytes||object.file.sha256!==binding.objectSha256)uncertain();}}
    return {close,cleanup:async()=>{if(cleaned)return;cleaned=true;await close();
      if(filePresent)await broker.remove(paths.file,{...check,identity:record.fileIdentity});
      if(directoryPresent)await broker.remove(paths.directory,{...check,identity:record.directoryIdentity},true);
      await broker.remove(paths.ownership,{...check,identity:owner.file.identity});
      await broker.remove(paths.operationDirectory,{...check,identity:record.operationDirectoryIdentity},true);
    }};
  } catch {await close();uncertain();}
}

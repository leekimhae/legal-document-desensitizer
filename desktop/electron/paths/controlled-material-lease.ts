import {randomUUID,createHash} from 'node:crypto';
import {join} from 'node:path';
import {z} from 'zod';
import {uuidSchema} from '../../shared/ipc-contract.ts';
import {agentMaterialParamsSchema} from '../../shared/sidecar-contract.ts';
import type {V2StorageContext} from '../workspace/v2-workspace.ts';
import type {PublicationGenerationStore,PublicationHead} from '../release/publication-generation-store.ts';
import {publicationManifestBytes} from '../release/publication-manifest.ts';
import {NativePathBroker,PathError,type HeldFile} from './native-broker.ts';
import {SANDBOX_IDENTITY_PATTERN} from '../platform.ts';
import {exists} from '../workspace/recovery-io.ts';
const identity=z.string().regex(/^[a-f0-9]{8}:[a-f0-9]{16}$/u),digest=z.string().regex(/^[a-f0-9]{64}$/u);
const bindingSchema=z.strictObject({owner:uuidSchema,workspaceId:uuidSchema,jobId:uuidSchema});
export const controlledMaterialLeaseSchema=z.strictObject({schemaVersion:z.literal(13),role:z.literal('controlled-agent-material'),
 grantId:uuidSchema,binding:bindingSchema,sid:z.string().regex(SANDBOX_IDENTITY_PATTERN),
 caseRootIdentity:identity,publicationRootIdentity:identity,epochId:uuidSchema,headDigest:digest,manifestSha256:digest,
 releaseId:uuidSchema,documentId:uuidSchema,directoryIdentities:z.tuple([identity,identity,identity]),fileIdentity:identity});
type Record=z.infer<typeof controlledMaterialLeaseSchema>;
const sha=(bytes:Uint8Array|string)=>createHash('sha256').update(bytes).digest('hex');
const fail=(code:'PATH_DENIED'|'PATH_CHANGED'|'PATH_RECOVERY'|'PATH_COLLISION'|'PATH_LIMIT'='PATH_RECOVERY'):never=>{throw new PathError(code);};
const seenSids=new Set<string>();
type Resource={path:string;identity:string;anchor:string;anchorIdentity:string};
function targets(context:V2StorageContext,record:Record):Array<{resource:Resource;access:'anchor'|'read'}>{
 if(record.binding.workspaceId!==context.workspaceId||record.caseRootIdentity!==context.case.rootIdentity||
   record.publicationRootIdentity!==context.publication.rootIdentity||record.epochId!==context.publication.epochId)return fail();
 const paths=[context.publishRoot,join(context.publishRoot,'versions'),join(context.publishRoot,'versions',record.releaseId),
  join(context.publishRoot,'versions',record.releaseId,'documents')];
 const ids=[record.publicationRootIdentity,...record.directoryIdentities];
 return [...paths.map((path,index)=>({resource:{path,identity:ids[index],anchor:path,anchorIdentity:ids[index]},access:'anchor' as const})),
  {resource:{path:join(paths[3],record.documentId+'.md'),identity:record.fileIdentity,anchor:paths[3],anchorIdentity:ids[3]},access:'read'}];
}
/** Recovery only removes this job's SID from independently derived targets.
 * No current-head election, directory enumeration or material deletion occurs. */
export async function reclaimControlledMaterialAcl(broker:NativePathBroker,context:V2StorageContext,raw:Record):Promise<void>{
 const record=controlledMaterialLeaseSchema.parse(raw),plan=targets(context,record);
 await broker.inspect(context.caseRoot,{identity:context.case.rootIdentity});
 for(const target of plan){const info=await broker.inspect(target.resource.path,target.resource);
  if(info.directory!==(target.access==='anchor'))return fail();}
 for(const target of [...plan].reverse())await broker.recoverAcl(target.resource.path,record.sid,target.resource);
 for(const target of plan)await broker.checkAclAbsent(target.resource.path,record.sid,target.resource);
}
export async function createControlledMaterialLease(scope:{context:V2StorageContext;broker:NativePathBroker;
 publication:PublicationGenerationStore;head:PublicationHead},rawBinding:z.infer<typeof bindingSchema>,rawReference:z.infer<typeof agentMaterialParamsSchema>){
 const {context,broker,publication,head}=scope,binding=bindingSchema.parse(rawBinding),reference=agentMaterialParamsSchema.parse(rawReference);
 if(binding.workspaceId!==context.workspaceId||head.epochId!==context.publication.epochId||!head.manifest||
   head.manifest.releaseId!==reference.releaseId)return fail('PATH_DENIED');
 const match=/^documents\/([a-f0-9-]{36})\.md$/u.exec(reference.relativePath);if(!match||!uuidSchema.safeParse(match[1]).success)return fail('PATH_DENIED');
 const expectedPath=join(context.publishRoot,'versions',reference.releaseId,'documents',match[1]+'.md');
 if(reference.filePath!==expectedPath)return fail('PATH_DENIED');
 const entry=head.manifest.entries.find(row=>row.path===reference.relativePath);
 if(!entry||entry.digest!==reference.sourceSha256||entry.byteSize!==reference.sourceBytes)return fail('PATH_CHANGED');
 const actual=await publication.read(head.leaseId,reference.relativePath);if(sha(actual)!==entry.digest||actual.length!==entry.byteSize)return fail('PATH_CHANGED');
 const rootInfo=await broker.inspect(context.publishRoot,{identity:context.publication.rootIdentity});if(!rootInfo.directory)return fail('PATH_CHANGED');
 const directories:string[]=[];for(const path of [join(context.publishRoot,'versions'),join(context.publishRoot,'versions',reference.releaseId),join(context.publishRoot,'versions',reference.releaseId,'documents')]){
  const info=await broker.inspect(path,{anchor:context.publishRoot,anchorIdentity:context.publication.rootIdentity});if(!info.directory)return fail('PATH_CHANGED');directories.push(info.identity);}
 const file=await broker.inspect(expectedPath,{anchor:context.publishRoot,anchorIdentity:context.publication.rootIdentity,identity:reference.fileIdentity});
 if(file.directory||file.bytes!==entry.byteSize)return fail('PATH_CHANGED');
 const journal=join(context.caseRoot,'04_审计与恢复','.path-lease.json'),check={anchor:context.caseRoot,anchorIdentity:context.case.rootIdentity};
 let record:Record|undefined,pinned:HeldFile|undefined,locked=false,closed=false,cleanup:Promise<void>|undefined;
 async function revoke():Promise<void>{
  if(cleanup)return cleanup;closed=true;
  cleanup=(async()=>{try{if(record){await reclaimControlledMaterialAcl(broker,context,record);
     if(!pinned)return fail();const file=pinned;pinned=undefined;await broker.releaseHeld(file.leaseId);
     await broker.remove(journal,{...check,identity:file.identity});}}
   finally{if(pinned){await broker.releaseHeld(pinned.leaseId);pinned=undefined;}if(locked){locked=false;await broker.lock(context.caseRoot,'acl',true);}}})();
  return cleanup;
 }
 return {revoke,async apply(sid:string):Promise<void>{
  if(closed||record||seenSids.has(sid)||!SANDBOX_IDENTITY_PATTERN.test(sid))return fail('PATH_DENIED');
  if(seenSids.size>=4096)return fail('PATH_LIMIT');seenSids.add(sid);
  await broker.lock(context.caseRoot,'acl');locked=true;
  try{
   if(await exists(journal))return fail('PATH_RECOVERY');
   const payload=controlledMaterialLeaseSchema.parse({schemaVersion:13,role:'controlled-agent-material',grantId:randomUUID(),binding,sid,
    caseRootIdentity:context.case.rootIdentity,publicationRootIdentity:context.publication.rootIdentity,epochId:head.epochId,headDigest:head.headDigest,
    manifestSha256:sha(publicationManifestBytes(head.manifest)),releaseId:reference.releaseId,
    documentId:match[1],directoryIdentities:directories,fileIdentity:reference.fileIdentity});
   const bytes=Buffer.from(JSON.stringify({payload,sha256:sha(JSON.stringify(payload))})+'\n');if(bytes.length>8192)return fail('PATH_LIMIT');
   await broker.writeNew(journal,bytes,check);
   const held=await broker.tryReadHeldFile(journal,check);if(!held.present||!held.data.equals(bytes))return fail();pinned=held.file;record=payload;
   for(const target of targets(context,payload))await broker.acl(target.resource.path,sid,target.access,false,target.resource);
  }catch(error){try{await revoke();}catch{return fail('PATH_RECOVERY');}throw error;}
 }};
}

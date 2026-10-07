import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {uuidSchema} from '../../shared/ipc-contract.ts';
import {releaseStatusViewSchema,RELEASE_LIST_MAX} from '../../shared/release-actions-contract.ts';
import {ActivationError} from '../../shared/activation-contract.ts';
import type {NativePathBroker} from '../paths/native-broker.ts';
import type {V2StorageContext} from '../workspace/v2-workspace.ts';
import {PublicationGenerationStore} from './publication-generation-store.ts';
import {publicationManifestBytes} from './publication-manifest.ts';

/** A passive projection of protected authority. Merely finding a version on
 * disk never makes it published and never starts recovery or election. */
export async function readPublicationStatusV2(broker:NativePathBroker,context:V2StorageContext){
 const storage=await PublicationGenerationStore.open(broker,context),head=await storage.resolveHead();
 try{
  const history=storage.activationHistory(head.leaseId),activated=new Set(history.map(item=>item.releaseId));
  const names=await broker.listNames(join(context.publishRoot,'versions'),{anchor:context.publishRoot,anchorIdentity:context.publication.rootIdentity});
  if(names.length>RELEASE_LIST_MAX)throw new ActivationError('CHAIN_LIMIT');
  const versions:string[]=[],issues:string[]=[];
  for(const name of names){
   if(!uuidSchema.safeParse(name).success){issues.push('stray:UNRECOGNISED_VERSION');continue;}
   const info=await broker.inspect(join(context.publishRoot,'versions',name),{anchor:context.publishRoot,anchorIdentity:context.publication.rootIdentity});
   if(!info.directory)throw new ActivationError('OBJECT_INCOMPLETE');versions.push(name);
  }
  if([...activated].some(id=>!versions.includes(id)))issues.push('ledger:SENSITIVE_PUBLISH_VERSION_MISSING');
  const current=head.manifest?{releaseId:head.manifest.releaseId,manifestSha256:createHash('sha256').update(publicationManifestBytes(head.manifest)).digest('hex')}:null;
  return releaseStatusViewSchema.parse({current,signing:current&&head.manifest?{...current,safetyReportDigest:head.manifest.provenance.reportDigest}:null,
   versions:versions.sort(),unclaimed:versions.filter(id=>!activated.has(id)).sort(),issues:[...new Set(issues)]});
 }finally{await storage.releaseHead(head.leaseId);}
}

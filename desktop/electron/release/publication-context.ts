import {z} from 'zod';
import {NativePathBroker} from '../paths/native-broker.ts';
import type {WorkspaceStore} from '../workspace/workspace-store.ts';
import {PublicationGenerationStore,type PublicationHead} from './publication-generation-store.ts';
import type {V2StorageContext} from '../workspace/v2-workspace.ts';
export type ReleaseWorkspaceStore=Pick<WorkspaceStore,'importContext'>&Partial<Pick<WorkspaceStore,'businessContext'>>;
export const publicationDependencySchema=z.strictObject({workspaceId:z.uuid(),epochId:z.uuid(),headDigest:z.string().regex(/^[a-f0-9]{64}$/)});
export type PublicationDependency=z.infer<typeof publicationDependencySchema>;
export async function releaseBusinessContext(store:ReleaseWorkspaceStore,id:string):Promise<{caseRoot:string;publishRoot:string;storage?:V2StorageContext}>{
  // Absence exists only for legacy test adapters. A registered-context refusal
  // never falls through to an old path reader.
  return store.businessContext?await store.businessContext(id):await store.importContext(id);
}
export async function withPublicationSnapshot<T>(store:ReleaseWorkspaceStore|undefined,id:string,
  operation:(scope:{dependency:PublicationDependency;storage:PublicationGenerationStore;head:PublicationHead;context:V2StorageContext;broker:NativePathBroker}|null)=>Promise<T>):Promise<T>{
  if(!store)return operation(null);const context=await releaseBusinessContext(store,id);
  if(!context.storage)return operation(null);
  const broker=new NativePathBroker();let storage:PublicationGenerationStore|undefined,head:PublicationHead|undefined;
  try{storage=await PublicationGenerationStore.open(broker,context.storage);head=await storage.resolveHead();
    return await operation({dependency:{workspaceId:id,epochId:head.epochId,headDigest:head.headDigest},storage,head,context:context.storage,broker});
  }finally{try{if(storage&&head)await storage.releaseHead(head.leaseId);}finally{await broker.close();}}
}

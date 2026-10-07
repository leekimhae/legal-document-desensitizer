import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {NativePathBroker} from '../../../desktop/electron/paths/native-broker.ts';
import {WorkspaceStore} from '../../../desktop/electron/workspace/workspace-store.ts';
import {withRegisteredCaseStorage,withFinalCaseFences} from '../../../desktop/electron/case/case-storage.ts';
import {PublicationGenerationStore} from '../../../desktop/electron/release/publication-generation-store.ts';
import {openPublicationIntentV2} from '../../../desktop/electron/release/publication-intent-v2.ts';
import {publicationManifestBytes} from '../../../desktop/electron/release/publication-manifest.ts';
import {migrateLegacyWorkspace} from '../../../desktop/electron/workspace/migration-coordinator.ts';
const spec=JSON.parse(await readFile(process.argv[2],'utf8'));
const sha=b=>createHash('sha256').update(b).digest('hex');
async function pause(phase){process.send({phase,pid:process.pid});await new Promise(()=>{});}
if(spec.kind==='migration'){
 const store=new WorkspaceStore(spec.internal,'0.1.0');store.activateProductStoragePolicy();
 await migrateLegacyWorkspace({store,installRoot:process.cwd(),recoveryRoot:spec.recovery,
   checkpoint:async phase=>{if(phase===spec.phase)await pause(phase);}},spec.input,spec.target,new AbortController().signal);
}else{
 const original=NativePathBroker.prototype.commitPublicationHeld;
 NativePathBroker.prototype.commitPublicationHeld=async function(...args){
   if(spec.phase==='before-activation')await pause(spec.phase);
   const result=await original.apply(this,args);if(spec.phase==='after-activation')await pause(spec.phase);return result;};
 await withRegisteredCaseStorage(spec.context,async broker=>{
   const storage=await PublicationGenerationStore.open(broker,spec.context),head=await storage.resolveHead();
   const request={protocolVersion:1,requestId:randomUUID(),action:'release.publish',workspaceId:spec.context.workspaceId,
     releaseId:spec.manifest.releaseId,clientToken:spec.token,planDigest:sha('credential'),expectedPreviewDigest:sha('preview')};
   const intent=await openPublicationIntentV2(broker,spec.context,storage,head,request);
   await intent.begin(storage.candidateBinding(head.leaseId,spec.manifest,intent.metadata),
     {current:{releaseId:spec.manifest.releaseId,manifestSha256:sha(publicationManifestBytes(spec.manifest))},reached:[]},sha('context'));
   await withFinalCaseFences(broker,spec.context,leases=>storage.commit(head.leaseId,{sourceRoot:spec.source,manifest:spec.manifest,...intent.metadata},leases));
 });
}
throw Error('expected crash checkpoint was not reached');

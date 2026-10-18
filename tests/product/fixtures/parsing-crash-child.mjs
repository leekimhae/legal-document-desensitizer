import {randomUUID} from 'node:crypto';
import {WorkspaceStore} from '../../../desktop/electron/workspace/workspace-store.ts';
import {withParsingSession} from '../../../desktop/electron/workspace/parsing-session.ts';
import {PathGrantService} from '../../../desktop/electron/paths/path-grant-service.ts';
const [root,id,...materials]=process.argv.slice(2),store=new WorkspaceStore(root,'0.1.0');
await withParsingSession(store,id,async scoped=>{
 for(let index=0;index<materials.length;index++){
  const service=new PathGrantService(scoped),binding={owner:randomUUID(),workspaceId:id,jobId:randomUUID()};
  const grant=await service.grantModule(binding,[materials[index]]);
  await service.applyAcl(grant.id,binding,`S-1-15-2-${121+index}-221-321-421-521-621-721`);
 }
 // Deliberate Main crash: native brokers lose stdin and release their mutexes;
 // persisted journals and ACLs must be reclaimed by the next Main instance.
 process.stdout.write('BATCH_LEASES_PERSISTED\n',()=>process.exit(0));
 await new Promise(()=>{});
});

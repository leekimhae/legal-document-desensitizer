import { join } from 'node:path';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { importSelected, listImports } from '../../desktop/electron/import/import-store.ts';
import { PathGrantService } from '../../desktop/electron/paths/path-grant-service.ts';
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { seedSyntheticAgentRelease } from './synthetic-agent-release.mjs';

const [root,operation,id,point]=process.argv.slice(2);
const store=new WorkspaceStore(join(root,'internal'),'0.1.0',{checkpoint:async(name)=>{
  if(name===point){process.send({point:name});await new Promise(resolve=>process.once('message',resolve));}
}});
try {
  if(operation==='create')await store.create(join(root,'publish'),'synthetic');
  else if(operation==='configuration')await store.saveConfiguration(id,1,'after');
  else if(operation==='import')await importSelected(store,id,[join(root,'source.txt')]);
  else if(operation==='acl' || operation==='acl-module' || operation==='acl-publisher' || operation==='acl-publisher-safe') {
    const service=new PathGrantService(store),binding={workspaceId:id,owner:randomUUID(),...(operation!=='acl'?{jobId:randomUUID()}:{})};
    try{
      const safePage=Buffer.from('synthetic current safe page');
      const safeDigest=createHash('sha256').update(safePage).digest('hex');
      if(operation==='acl-publisher-safe'){
        const pages=join(root,'internal',id,'05_发布暂存','regions','pages');
        await mkdir(pages,{recursive:true});await writeFile(join(pages,`${safeDigest}.png`),safePage);
      }
      if(operation==='acl'){
        // This recovery probe is about the Agent ACL journal. Agent grants now
        // require a pinned published version, so seed the smallest synthetic
        // version the grant service can validate before stopping at acl:applied.
        const {publishRoot}=await store.importContext(id),releaseId=randomUUID();
        const version=join(publishRoot,'versions',releaseId);
        const {manifestSha256}=await seedSyntheticAgentRelease(version,releaseId);
        await writeFile(join(publishRoot,'current.json'),JSON.stringify({schemaVersion:1,
          releaseId,manifestSha256})+'\n');
      }
      const grant=operation==='acl'?await service.grantAgent(binding)
        :operation.startsWith('acl-publisher')?await service.grantPublisher(binding,randomUUID(),300000,
          operation==='acl-publisher-safe'?[safeDigest]:[])
        :await service.grantModule(binding,[(await listImports(store,id)).documents[0].materialId]);
      if(operation==='acl-module')await service.write(grant.id,binding,'unfinished.txt',Buffer.from('synthetic partial output'));
      await service.applyAcl(grant.id,binding,'S-1-15-2-125-225-325-425-525-625-725');
    }finally{await service.close();}
  } else if(operation==='recover')await store.recover();
  else throw Error('Unknown operation');
  process.send({done:true});process.disconnect();
} catch(error){process.send({error:error.code??error.message});process.disconnect();process.exitCode=1;}

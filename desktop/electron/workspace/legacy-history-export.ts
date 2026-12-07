import { dirname, join, relative, isAbsolute } from 'node:path';
import { z } from 'zod';
import { legacyExportReceiptSchema } from '../../shared/migration-contract.ts';
import { releaseManifestSchema } from '../../shared/atomic-release-contract.ts';
import { safeMarkdownReportSchema } from '../../shared/safe-markdown-contract.ts';
import { bytesDigest, canonicalJson } from '../case/commit-container.ts';
import { strictJson } from '../ipc/strict-json.ts';
import { SidecarError } from '../sidecar/supervisor.ts';
import { withLegacyMigrationSource } from './migration-source.ts';
import { assertDisjoint, plainDirectory, WorkspaceError } from './layout.ts';
import type { WorkspaceStore } from './workspace-store.ts';

/** Passive legacy read: no salt creation, recovery, decrypting, signature, or source write. */
export async function exportLegacyPublication(store:WorkspaceStore,input:{workspaceId:string;sourceDigest:string;releaseId:string},
  targetParent:string,signal:AbortSignal){
  z.uuid().parse(input.workspaceId);z.uuid().parse(input.releaseId);z.string().regex(/^[a-f0-9]{64}$/u).parse(input.sourceDigest);
  const checked=()=>{if(signal.aborted)throw new SidecarError('CANCELLED');};checked();
  const parent=await plainDirectory(targetParent);assertDisjoint(store.internalRoot,parent);
  return withLegacyMigrationSource(store,input.workspaceId,async source=>{
    if(source.view.sourceDigest!==input.sourceDigest)throw new WorkspaceError('MIGRATION_SOURCE_CHANGED');
    assertDisjoint(source.publishRoot,parent);checked();
    const broker=source.broker,prefix=`versions/${input.releaseId}/`;
    const fileOf=(path:string)=>{const file=source.files.find(row=>row.domain==='publication'&&row.relative===prefix+path);
      if(!file)throw new WorkspaceError('WORKSPACE_RECOVERY');return file;};
    const manifestFile=fileOf('manifest.json'),manifest=releaseManifestSchema.parse(strictJson(
      (await broker.readHeldFile(manifestFile.leaseId)).toString('utf8')));
    const report=safeMarkdownReportSchema.parse(strictJson((await broker.readHeldFile(fileOf('safety-report.json').leaseId)).toString('utf8')));
    const {reportDigest,...body}=report;
    if(manifest.releaseId!==input.releaseId||report.releaseId!==input.releaseId||reportDigest!==manifest.provenance.reportDigest||
      bytesDigest(Buffer.from(canonicalJson(body)))!==reportDigest||!report.stats.converged||report.stats.refusedReferenceCount!==0)
      throw new WorkspaceError('WORKSPACE_RECOVERY');
    const selected=[manifestFile,...manifest.entries.map(entry=>fileOf(entry.path))];
    if(selected.length>2048)throw new WorkspaceError('MIGRATION_LIMIT');
    const parentCheck={anchor:parent,anchorIdentity:(await broker.inspect(parent)).identity};
    const root=join(parent,`旧格式发布-${input.releaseId}`);await broker.mkdir(root,parentCheck);
    const check={anchor:root,anchorIdentity:(await broker.inspect(root,parentCheck)).identity},dirs=new Set([root]),leases:string[]=[];
    const ensure=async(path:string):Promise<void>=>{
      if(dirs.has(path))return;
      const rel=relative(root,path);if(isAbsolute(rel)||rel==='..'||rel.startsWith('..\\'))throw new WorkspaceError('WORKSPACE_INVALID');
      await ensure(dirname(path));await broker.mkdir(path,check);dirs.add(path);
    };
    try{
      for(const file of selected){checked();const path=file.relative.slice(prefix.length),destination=join(root,...path.split('/'));
        await ensure(dirname(destination));
        const copied=await broker.copySourceNew(file.path,destination,{anchor:source.publishRoot,
          anchorIdentity:(await broker.inspect(source.publishRoot)).identity,identity:file.identity,expectedSha256:file.sha256,
          destinationAnchor:root,destinationAnchorIdentity:check.anchorIdentity,maxBytes:Math.max(1,file.bytes)});
        if(copied.bytes!==file.bytes)throw new WorkspaceError('WORKSPACE_RECOVERY');
        const held=await broker.holdSourceFile(destination,{...check,identity:copied.identity,expectedBytes:file.bytes,expectedSha256:file.sha256});
        leases.push(held.leaseId);
      }
      checked();await source.verify();
      return legacyExportReceiptSchema.parse({sourceWorkspaceId:input.workspaceId,releaseId:input.releaseId,
        manifestSha256:manifestFile.sha256,files:selected.length,bytes:selected.reduce((total,file)=>total+file.bytes,0),verified:true});
    }finally{for(const lease of leases.reverse())await broker.releaseHeld(lease);}
  });
}

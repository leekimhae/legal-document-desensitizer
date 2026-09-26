import { join } from 'node:path';
import { opendir, readdir } from 'node:fs/promises';
import { z } from 'zod';
import { uuidSchema } from '../../shared/ipc-contract.ts';
import { SENSITIVE_REGION_MAX_DOCUMENTS, SENSITIVE_REGION_MAX_PAGES } from '../../shared/region-contract.ts';
import { importReceiptSchema } from '../../shared/import-contract.ts';
import { SALT_FILE_RELATIVE } from '../case/passphrase-record.ts';
import { cleanAtomicTemps, exists, readRecord, recoveryFailed, removeOwned } from '../workspace/recovery-io.ts';
import { readPlainFile } from '../workspace/layout.ts';
import { NativePathBroker } from './native-broker.ts';
import { publicationLogPaths, publisherPaths } from './publisher-paths.ts';

const identity=z.string().regex(/^[0-9a-f]{8}:[0-9a-f]{16}$/);
const resource=z.strictObject({path:z.string().max(1024),identity,anchor:z.string().max(1024),anchorIdentity:identity,sha256:z.string().regex(/^[0-9a-f]{64}$/).optional()});
const leaseV2=z.strictObject({schemaVersion:z.literal(2),grantId:uuidSchema,
  binding:z.strictObject({owner:uuidSchema,workspaceId:uuidSchema,jobId:uuidSchema.optional()}),
  // The ceiling is 64 materials plus the three fixed reaches: the case root, the
  // job's output directory and the passphrase record a seal also names.
  sid:z.string().regex(/^S-1-15-2(?:-\d+){7}$/),targets:z.array(z.strictObject({resource,access:z.enum(['read','output','anchor'])})).min(1).max(67)});
const leaseV3=z.strictObject({schemaVersion:z.literal(3),role:z.literal('publisher'),grantId:uuidSchema,
  binding:z.strictObject({owner:uuidSchema,workspaceId:uuidSchema,jobId:uuidSchema}),
  sid:z.string().regex(/^S-1-15-2(?:-\d+){7}$/),releaseId:uuidSchema,
  rootKey:z.string().regex(/^[a-f0-9]{64}$/),
  targets:z.array(z.strictObject({resource,access:z.enum(['anchor','output','publish-parent','publish-file'])})).min(2).max(8),
  // Only digest + file identity are journalled for each safe page. Absolute paths
  // are reconstructed under the fixed content-addressed page directory; this
  // keeps the 1280-page ceiling within the journal's bounded read size.
  safePages:z.array(z.strictObject({sha256:z.string().regex(/^[a-f0-9]{64}$/),identity}))
    .min(1).max(SENSITIVE_REGION_MAX_DOCUMENTS*SENSITIVE_REGION_MAX_PAGES).optional()});
const safePageRef=z.strictObject({sha256:z.string().regex(/^[a-f0-9]{64}$/),identity});
const safeTextFileRef=z.strictObject({name:z.string().min(1).max(80),bytes:z.number().int().min(0).max(1048576),
  sha256:z.string().regex(/^[a-f0-9]{64}$/),identity});
const leaseV6=z.strictObject({schemaVersion:z.literal(6),role:z.literal('publisher-safe-text'),grantId:uuidSchema,
  binding:z.strictObject({owner:uuidSchema,workspaceId:uuidSchema,jobId:uuidSchema}),
  sid:z.string().regex(/^S-1-15-2(?:-\d+){7}$/),releaseId:uuidSchema,
  rootKey:z.string().regex(/^[a-f0-9]{64}$/),caseJobId:uuidSchema,
  safeTextAnchorIdentities:z.tuple([identity,identity,identity,identity,identity]),
  safeTextFileIdentities:z.array(identity).min(2).max(65),
  // The writer keeps the detailed names for audit, while recovery derives the
  // fixed package from caseJobId and can clear ACLs if this detail is omitted.
  safeText:z.strictObject({contextDigest:z.string().regex(/^[a-f0-9]{64}$/),
    reportDigest:z.string().regex(/^[a-f0-9]{64}$/),files:z.array(safeTextFileRef).min(2).max(65)}).optional(),
  targets:z.array(z.strictObject({resource,access:z.enum(['anchor','output','publish-parent','publish-file'])})).min(2).max(12),
  safePages:z.array(safePageRef).min(1).max(SENSITIVE_REGION_MAX_DOCUMENTS*SENSITIVE_REGION_MAX_PAGES).optional()});
const leaseV4=z.strictObject({schemaVersion:z.literal(4),role:z.literal('inspector'),grantId:uuidSchema,
  binding:z.strictObject({owner:uuidSchema,workspaceId:uuidSchema,jobId:uuidSchema}),
  sid:z.string().regex(/^S-1-15-2(?:-\d+){7}$/),rootKey:z.string().regex(/^[a-f0-9]{64}$/),
  targets:z.array(z.strictObject({resource,access:z.enum(['read','publish-list'])})).min(2).max(4)});
const leaseV5=z.strictObject({schemaVersion:z.literal(5),role:z.literal('agent'),grantId:uuidSchema,
  binding:z.strictObject({owner:uuidSchema,workspaceId:uuidSchema}),
  sid:z.string().regex(/^S-1-15-2(?:-\d+){7}$/),releaseId:uuidSchema,
  manifestSha256:z.string().regex(/^[a-f0-9]{64}$/),
  targets:z.array(z.strictObject({resource,access:z.enum(['anchor','read'])})).length(3)});
const leaseSchema=z.union([leaseV2,leaseV3,leaseV4,leaseV5,leaseV6]);
const MAX_SAFE_PAGE_RECOVERY_SCAN=4096;
const MAX_SAFE_TEXT_RECOVERY_SCAN=256;

type RecoveryReach={path:string;anchor:string;anchorIdentity:string;identity:string};

async function scanPublisherSafeText(broker:NativePathBroker,caseRoot:string,caseIdentity:string,
  caseJobId:string,anchorIdentities:readonly string[],fileIdentities:readonly string[]) {
  try {
    if(anchorIdentities.length!==5 || anchorIdentities[0]!==caseIdentity
      || new Set(fileIdentities).size!==fileIdentities.length)recoveryFailed();
    const anchors:RecoveryReach[]=[{path:caseRoot,anchor:caseRoot,
      anchorIdentity:caseIdentity,identity:caseIdentity}];
    let anchor=caseRoot,anchorIdentity=caseIdentity;
    for(const [index,part] of ['02_解析中间产物',caseJobId,'publish-safe-text','documents'].entries()){
      const path=join(anchor,part);
      const info=await broker.inspect(path,{anchor,anchorIdentity,identity:anchorIdentities[index+1]});
      if(!info.directory || info.identity!==anchorIdentities[index+1])recoveryFailed();
      anchors.push({path,anchor:path,anchorIdentity:info.identity,identity:info.identity});
      anchor=path;anchorIdentity=info.identity;
    }
    const packageDirectory=anchors[3],documents=anchors[4],files:RecoveryReach[]=[];
    async function collect(directory:RecoveryReach,skipDocuments:boolean){
      const entries=await opendir(directory.path);
      for await(const entry of entries){
        if(files.length>=MAX_SAFE_TEXT_RECOVERY_SCAN)recoveryFailed();
        if(skipDocuments && entry.name==='documents' && entry.isDirectory())continue;
        if(!entry.isFile())recoveryFailed();
        const path=join(directory.path,entry.name);
        const info=await broker.inspect(path,{anchor:directory.path,anchorIdentity:directory.identity});
        if(info.directory)recoveryFailed();
        files.push({path,anchor:directory.path,anchorIdentity:directory.identity,identity:info.identity});
      }
    }
    await collect(packageDirectory,true);
    await collect(documents,false);
    const found=new Set(files.map(file=>file.identity));
    if(fileIdentities.some(expected=>!found.has(expected)))recoveryFailed();
    files.sort((left,right)=>left.path.localeCompare(right.path));
    return {anchors,files};
  } catch { recoveryFailed(); }
}

async function scanSafePages(broker:NativePathBroker,path:string,identity:string){
  const files:Array<{path:string;anchor:string;anchorIdentity:string;identity:string}>=[];
  const directory=await opendir(path);
  for await(const entry of directory){
    if(files.length>=MAX_SAFE_PAGE_RECOVERY_SCAN || !/^[a-f0-9]{64}\.png$/.test(entry.name)
      || !entry.isFile())recoveryFailed();
    const file=join(path,entry.name);
    const info=await broker.inspect(file,{anchor:path,anchorIdentity:identity});
    if(info.directory)recoveryFailed();
    files.push({path:file,anchor:path,anchorIdentity:identity,identity:info.identity});
  }
  return files.sort((a,b)=>a.path.localeCompare(b.path));
}

export async function recoverPathLease(broker:NativePathBroker,root:string,id:string,context:()=>Promise<{publishRoot:string}>):Promise<number> {
  const journal=join(root,'04_审计与恢复/.path-lease.json');
  // An alive broker owns this mutex throughout its ACL lease. PID reuse and
  // elapsed time are never evidence that permissions can be revoked.
  await broker.lock(root,'acl');
  try {
    await cleanAtomicTemps(broker,journal);if(!await exists(journal))return 0;
    const lease=await readRecord(journal,leaseSchema);if(lease.binding.workspaceId!==id)recoveryFailed();
    const {publishRoot}=await context(),caseIdentity=(await broker.inspect(root)).identity;
    const allowed=new Map<string,{access:'read'|'output'|'anchor'|'publish-parent'|'publish-list'|'publish-file';anchor:string;anchorIdentity:string;sha256?:string}>();
    const dynamic: Array<{path:string;anchor:string;anchorIdentity:string;identity:string}> = [];
    const inspectorLogs=new Set<string>();
    let safeDirectory:{path:string;identity:string}|undefined;
    let safePageSnapshot:Awaited<ReturnType<typeof scanSafePages>>|undefined;
    let safeTextSnapshot:Awaited<ReturnType<typeof scanPublisherSafeText>>|undefined;
    if (lease.schemaVersion===3 || lease.schemaVersion===6) {
      const names=await publisherPaths(publishRoot,lease.binding.jobId,lease.releaseId);
      if(names.rootKey!==lease.rootKey)recoveryFailed();
      const parentIdentity=(await broker.inspect(names.parent)).identity;
      const rootIdentity=(await broker.inspect(publishRoot)).identity;
      allowed.set(names.parent,{access:'publish-parent',anchor:names.parent,anchorIdentity:parentIdentity});
      allowed.set(publishRoot,{access:'output',anchor:publishRoot,anchorIdentity:rootIdentity});
      for(const path of [names.journal,names.ledger])
        allowed.set(path,{access:'publish-file',anchor:names.parent,anchorIdentity:parentIdentity});
      const safePages=lease.safePages??[];
      if(safePages.length){
        let anchor=root,anchorIdentity=caseIdentity;
        allowed.set(root,{access:'anchor',anchor:root,anchorIdentity:caseIdentity});
        for(const part of ['05_发布暂存','regions','pages']){
          const path=join(anchor,part);
          const info=await broker.inspect(path,{anchor,anchorIdentity});
          if(!info.directory)recoveryFailed();
          allowed.set(path,{access:'anchor',anchor:path,anchorIdentity:info.identity});
          anchor=path;anchorIdentity=info.identity;
        }
        const seenPages=new Set<string>();
        for(const item of safePages){
          if(seenPages.has(item.sha256))recoveryFailed();
          seenPages.add(item.sha256);
        }
        // The checksum detects corruption, not a rechecksummed omission.
        // Purge this job SID from every page in the fixed directory, so a
        // forged valid digest cannot leave the originally granted page behind.
        safeDirectory={path:anchor,identity:anchorIdentity};
        safePageSnapshot=await scanSafePages(broker,anchor,anchorIdentity);
        dynamic.push(...safePageSnapshot);
      }
      if(lease.schemaVersion===6){
        const expectedIds=lease.safeTextFileIdentities;
        if(lease.safeText){
          const files=lease.safeText.files;
          if(files.length!==expectedIds.length || files.some((file,index)=>file.identity!==expectedIds[index])
            || files.at(-1)?.name!=='safety-report.json'
            || new Set(files.map(file=>file.name)).size!==files.length
            || files.slice(0,-1).some(file=>!file.name.startsWith('documents/')
              || !file.name.endsWith('.md')
              || !uuidSchema.safeParse(file.name.slice('documents/'.length,-'.md'.length)).success))recoveryFailed();
        }
        safeTextSnapshot=await scanPublisherSafeText(broker,root,caseIdentity,lease.caseJobId,
          lease.safeTextAnchorIdentities,expectedIds);
        for(const item of safeTextSnapshot.anchors)
          allowed.set(item.path,{access:'anchor',anchor:item.path,anchorIdentity:item.identity});
        // The independent caseJobId and identity lists remain after a journal
        // detail omission. Scan every file in that fixed package, then anchors
        // from leaf to root, rather than trusting a list of paths in the journal.
        dynamic.push(...safeTextSnapshot.files,...[...safeTextSnapshot.anchors].reverse());
      }
      if(lease.targets.filter(target=>target.access==='publish-parent').length!==1
        || lease.targets.filter(target=>target.access==='output').length!==1
        || lease.targets.filter(target=>target.access==='publish-file').length>2
        || (lease.schemaVersion===3
          ? lease.targets.filter(target=>target.access==='anchor').length!==(safePages.length?4:0)
          : lease.targets.filter(target=>target.access==='anchor').length>(safePages.length?8:5)))recoveryFailed();
      for(const path of [names.version,names.staging,names.ledgerNext,names.journalNext,
                         names.ledger,names.journal]) {
        if(!await exists(path))continue;
        const anchor=path===names.version?publishRoot:names.parent;
        const anchorIdentity=path===names.version?rootIdentity:parentIdentity;
        const info=await broker.inspect(path,{anchor,anchorIdentity});
        dynamic.push({path,anchor,anchorIdentity,identity:info.identity});
      }
    } else if(lease.schemaVersion===4) {
      const names=await publicationLogPaths(publishRoot);
      if(names.rootKey!==lease.rootKey)recoveryFailed();
      const parentIdentity=(await broker.inspect(names.parent)).identity;
      const rootIdentity=(await broker.inspect(publishRoot)).identity;
      allowed.set(names.parent,{access:'publish-list',anchor:names.parent,anchorIdentity:parentIdentity});
      allowed.set(publishRoot,{access:'read',anchor:publishRoot,anchorIdentity:rootIdentity});
      for(const path of [names.journal,names.ledger]) {
        allowed.set(path,{access:'read',anchor:names.parent,anchorIdentity:parentIdentity});
        inspectorLogs.add(path);
      }
      if(lease.targets.filter(target=>target.access==='publish-list').length!==1
        || lease.targets.filter(target=>target.resource.path===publishRoot && target.access==='read').length!==1)recoveryFailed();
    } else if(lease.schemaVersion===5) {
      const publication=(await broker.inspect(publishRoot));
      if(!publication.directory)recoveryFailed();
      const versions=join(publishRoot,'versions');
      const versionsInfo=await broker.inspect(versions,{anchor:publishRoot,anchorIdentity:publication.identity});
      if(!versionsInfo.directory)recoveryFailed();
      const agentVersion=join(versions,lease.releaseId);
      allowed.set(publishRoot,{access:'anchor',anchor:publishRoot,anchorIdentity:publication.identity});
      allowed.set(versions,{access:'anchor',anchor:versions,anchorIdentity:versionsInfo.identity});
      allowed.set(agentVersion,{access:'read',anchor:versions,anchorIdentity:versionsInfo.identity});
      if(lease.targets.filter(target=>target.access==='anchor').length!==2
        || lease.targets.filter(target=>target.access==='read').length!==1)recoveryFailed();
    } else if(lease.binding.jobId) {
      const receipts=join(root,'00_任务配置/imports');
      if(!await exists(receipts))recoveryFailed();
      await broker.inspect(receipts);
      for(const name of await readdir(receipts)) {
        if(!uuidSchema.safeParse(name.slice(0,-5)).success || !name.endsWith('.json'))recoveryFailed();
        const receipt=importReceiptSchema.parse(JSON.parse((await readPlainFile(join(receipts,name))).toString('utf8')));
        if(receipt.workspaceId!==id || receipt.batchId+'.json'!==name)recoveryFailed();
        for(const file of receipt.files)allowed.set(join(root,'01_原始材料',receipt.batchId,file.materialId+file.extension),{access:'read',anchor:root,anchorIdentity:caseIdentity,sha256:file.sha256});
      }
      const output=join(root,'02_解析中间产物',lease.binding.jobId);
      allowed.set(output,{access:'output',anchor:output,anchorIdentity:(await broker.inspect(output)).identity});
      // The case root is granted `anchor` so the job can open it and pass through
      // it; it is never granted `read`, which would add inheritable rules and hand
      // the job the whole tree. The passphrase record is listed whenever a journal
      // could name it - its path is fixed by the layout, so allowing it here does
      // not let a journal invent a target, only decline to ask for one.
      allowed.set(root,{access:'anchor',anchor:root,anchorIdentity:caseIdentity});
      allowed.set(join(root,...SALT_FILE_RELATIVE.split('/')),{access:'read',anchor:root,anchorIdentity:caseIdentity});
      if(lease.targets.filter(target=>target.access==='output').length!==1
        || lease.targets.filter(target=>target.access==='anchor').length!==1
        || lease.targets.filter(target=>target.access==='read').length<1)recoveryFailed();
    } else {
      allowed.set(publishRoot,{access:'read',anchor:publishRoot,anchorIdentity:(await broker.inspect(publishRoot)).identity});
      if(lease.targets.length!==1)recoveryFailed();
    }
    const seen=new Set<string>();
    // Validate the complete plan before any mutation. Checksum is for corruption;
    // it never authorizes a path supplied by a journal.
    for(const target of lease.targets) {
      const r=target.resource,expected=allowed.get(r.path);
      if(!expected || seen.has(r.path) || target.access!==expected.access || r.anchor!==expected.anchor || r.anchorIdentity!==expected.anchorIdentity || r.sha256!==expected.sha256)recoveryFailed();
      seen.add(r.path);
      if(!(((lease.schemaVersion===3 || lease.schemaVersion===6) && target.access==='publish-file')
        || (lease.schemaVersion===4 && inspectorLogs.has(r.path)))) {
        try { await broker.inspect(r.path,{identity:r.identity,anchor:r.anchor,anchorIdentity:r.anchorIdentity}); }
        catch(error) { if(lease.schemaVersion===5 || lease.schemaVersion===6)recoveryFailed();throw error; }
      }
    }
    if(lease.schemaVersion===4) for(const target of lease.targets) {
      const path=target.resource.path;
      if(!inspectorLogs.has(path) || !await exists(path))continue;
      const anchor=target.resource.anchor,anchorIdentity=target.resource.anchorIdentity;
      const info=await broker.inspect(path,{anchor,anchorIdentity});
      if(info.directory)recoveryFailed();
      dynamic.push({path,anchor,anchorIdentity,identity:info.identity});
    }
    let failed=false;
    for(const item of dynamic)
      try{await broker.recoverAcl(item.path,lease.sid,{identity:item.identity,anchor:item.anchor,anchorIdentity:item.anchorIdentity});}catch{failed=true;}
    for(const target of [...lease.targets].reverse()) {
      if(((lease.schemaVersion===3 || lease.schemaVersion===6) && target.access==='publish-file')
        || (lease.schemaVersion===4 && inspectorLogs.has(target.resource.path)))continue;
      try{const r=target.resource;await broker.recoverAcl(r.path,lease.sid,{identity:r.identity,anchor:r.anchor,anchorIdentity:r.anchorIdentity});}catch{failed=true;}
    }
    if(failed)recoveryFailed();
    if(safeDirectory && safePageSnapshot){
      const current=await scanSafePages(broker,safeDirectory.path,safeDirectory.identity);
      if(current.length!==safePageSnapshot.length || current.some((item,index)=>
        item.path!==safePageSnapshot![index].path || item.identity!==safePageSnapshot![index].identity))recoveryFailed();
      for(const item of current)
        await broker.checkAclAbsent(item.path,lease.sid,{identity:item.identity,
          anchor:item.anchor,anchorIdentity:item.anchorIdentity});
    }
    if(safeTextSnapshot && lease.schemaVersion===6){
      const current=await scanPublisherSafeText(broker,root,caseIdentity,lease.caseJobId,
        lease.safeTextAnchorIdentities,lease.safeTextFileIdentities);
      if(current.files.length!==safeTextSnapshot.files.length
        || current.files.some((item,index)=>item.path!==safeTextSnapshot!.files[index].path
          || item.identity!==safeTextSnapshot!.files[index].identity))recoveryFailed();
      for(const item of [...current.files,...current.anchors]) {
        try {await broker.checkAclAbsent(item.path,lease.sid,{identity:item.identity,
          anchor:item.anchor,anchorIdentity:item.anchorIdentity});}
        catch {recoveryFailed();}
      }
    }
    await removeOwned(broker,journal,root);return 1;
  } finally {await broker.lock(root,'acl',true);}
}

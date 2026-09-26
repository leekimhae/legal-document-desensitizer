import { join } from 'node:path';
import { readdir } from 'node:fs/promises';
import { z } from 'zod';
import { uuidSchema } from '../../shared/ipc-contract.ts';
import { importReceiptSchema } from '../../shared/import-contract.ts';
import { SALT_FILE_RELATIVE } from '../case/passphrase-record.ts';
import { cleanAtomicTemps, exists, readRecord, recoveryFailed, removeOwned } from '../workspace/recovery-io.ts';
import { readPlainFile } from '../workspace/layout.ts';
import { NativePathBroker } from './native-broker.ts';
import { publisherPaths } from './publisher-paths.ts';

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
  targets:z.array(z.strictObject({resource,access:z.enum(['output','publish-parent','publish-file'])})).min(2).max(4)});
const leaseSchema=z.union([leaseV2,leaseV3]);

export async function recoverPathLease(broker:NativePathBroker,root:string,id:string,context:()=>Promise<{publishRoot:string}>):Promise<number> {
  const journal=join(root,'04_审计与恢复/.path-lease.json');
  // An alive broker owns this mutex throughout its ACL lease. PID reuse and
  // elapsed time are never evidence that permissions can be revoked.
  await broker.lock(root,'acl');
  try {
    await cleanAtomicTemps(broker,journal);if(!await exists(journal))return 0;
    const lease=await readRecord(journal,leaseSchema);if(lease.binding.workspaceId!==id)recoveryFailed();
    const {publishRoot}=await context(),caseIdentity=(await broker.inspect(root)).identity;
    const allowed=new Map<string,{access:'read'|'output'|'anchor'|'publish-parent'|'publish-file';anchor:string;anchorIdentity:string;sha256?:string}>();
    const dynamic: Array<{path:string;anchor:string;anchorIdentity:string;identity:string}> = [];
    if (lease.schemaVersion===3) {
      const names=await publisherPaths(publishRoot,lease.binding.jobId,lease.releaseId);
      if(names.rootKey!==lease.rootKey)recoveryFailed();
      const parentIdentity=(await broker.inspect(names.parent)).identity;
      const rootIdentity=(await broker.inspect(publishRoot)).identity;
      allowed.set(names.parent,{access:'publish-parent',anchor:names.parent,anchorIdentity:parentIdentity});
      allowed.set(publishRoot,{access:'output',anchor:publishRoot,anchorIdentity:rootIdentity});
      for(const path of [names.journal,names.ledger])
        allowed.set(path,{access:'publish-file',anchor:names.parent,anchorIdentity:parentIdentity});
      if(lease.targets.filter(target=>target.access==='publish-parent').length!==1
        || lease.targets.filter(target=>target.access==='output').length!==1
        || lease.targets.filter(target=>target.access==='publish-file').length>2)recoveryFailed();
      for(const path of [names.version,names.staging,names.ledgerNext,names.journalNext,
                         names.ledger,names.journal]) {
        if(!await exists(path))continue;
        const anchor=path===names.version?publishRoot:names.parent;
        const anchorIdentity=path===names.version?rootIdentity:parentIdentity;
        const info=await broker.inspect(path,{anchor,anchorIdentity});
        dynamic.push({path,anchor,anchorIdentity,identity:info.identity});
      }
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
      if(lease.schemaVersion!==3 || target.access!=='publish-file')
        await broker.inspect(r.path,{identity:r.identity,anchor:r.anchor,anchorIdentity:r.anchorIdentity});
    }
    let failed=false;
    for(const item of dynamic)
      try{await broker.recoverAcl(item.path,lease.sid,{identity:item.identity,anchor:item.anchor,anchorIdentity:item.anchorIdentity});}catch{failed=true;}
    for(const target of [...lease.targets].reverse()) {
      if(lease.schemaVersion===3 && target.access==='publish-file')continue;
      try{const r=target.resource;await broker.recoverAcl(r.path,lease.sid,{identity:r.identity,anchor:r.anchor,anchorIdentity:r.anchorIdentity});}catch{failed=true;}
    }
    if(failed)recoveryFailed();
    await removeOwned(broker,journal,root);return 1;
  } finally {await broker.lock(root,'acl',true);}
}

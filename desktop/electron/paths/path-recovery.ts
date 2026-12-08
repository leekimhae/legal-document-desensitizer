import { basename, dirname, join } from 'node:path';
import { lstat, opendir, readdir } from 'node:fs/promises';
import { z } from 'zod';
import { uuidSchema } from '../../shared/ipc-contract.ts';
import { PUBLISH_MAX_ENTRIES, PUBLISH_MAX_FILE_BYTES, PUBLISH_MAX_SAFE_PAGES, PUBLISH_STAGING_PREFIX, releaseManifestSchema } from '../../shared/atomic-release-contract.ts';
import { importReceiptSchema } from '../../shared/import-contract.ts';
import { SALT_FILE_RELATIVE } from '../case/passphrase-record.ts';
import { cleanAtomicTemps, digest, exists, readRecord, recoveryFailed, removeOwned } from '../workspace/recovery-io.ts';
import { readPlainFile } from '../workspace/layout.ts';
import { NativePathBroker, PathError } from './native-broker.ts';
import { SANDBOX_IDENTITY_PATTERN } from '../platform.ts';
import { publicationLogPaths, publisherPaths } from './publisher-paths.ts';
import { containedRecoveryLeaseSchema, reclaimContainedRecoveryAcl } from './contained-recovery-lease.ts';
import {privateCandidateOwnershipSchema,cleanupPrivatePublicationCandidate} from '../release/private-publication-candidate.ts';
import type {V2StorageContext} from '../workspace/v2-workspace.ts';
import {controlledMaterialLeaseSchema,reclaimControlledMaterialAcl} from './controlled-material-lease.ts';

const identity=z.string().regex(/^[0-9a-f]{8}:[0-9a-f]{16}$/);
const resource=z.strictObject({path:z.string().max(1024),identity,anchor:z.string().max(1024),anchorIdentity:identity,sha256:z.string().regex(/^[0-9a-f]{64}$/).optional()});
const leaseV2=z.strictObject({schemaVersion:z.literal(2),grantId:uuidSchema,
  binding:z.strictObject({owner:uuidSchema,workspaceId:uuidSchema,jobId:uuidSchema.optional()}),
  // The ceiling is 64 materials plus the three fixed reaches: the case root, the
  // job's output directory and the passphrase record a seal also names.
  sid:z.string().regex(SANDBOX_IDENTITY_PATTERN),targets:z.array(z.strictObject({resource,access:z.enum(['read','output','anchor'])})).min(1).max(67)});
const leaseV3=z.strictObject({schemaVersion:z.literal(3),role:z.literal('publisher'),grantId:uuidSchema,
  binding:z.strictObject({owner:uuidSchema,workspaceId:uuidSchema,jobId:uuidSchema}),
  sid:z.string().regex(SANDBOX_IDENTITY_PATTERN),releaseId:uuidSchema,
  rootKey:z.string().regex(/^[a-f0-9]{64}$/),
  targets:z.array(z.strictObject({resource,access:z.enum(['anchor','output','publish-parent','publish-file','read'])})).min(2).max(9),
  // Only digest + file identity are journalled for each safe page. Absolute paths
  // are reconstructed under the fixed content-addressed page directory; this
  // keeps the page references within the journal's bounded read size.
  safePages:z.array(z.strictObject({sha256:z.string().regex(/^[a-f0-9]{64}$/),identity}))
    .min(1).max(PUBLISH_MAX_SAFE_PAGES).optional()});
const safePageRef=z.strictObject({sha256:z.string().regex(/^[a-f0-9]{64}$/),identity});
const safeTextFileRef=z.strictObject({name:z.string().min(1).max(80),bytes:z.number().int().min(0).max(PUBLISH_MAX_FILE_BYTES),
  sha256:z.string().regex(/^[a-f0-9]{64}$/),identity});
const leaseV6=z.strictObject({schemaVersion:z.literal(6),role:z.literal('publisher-safe-text'),grantId:uuidSchema,
  binding:z.strictObject({owner:uuidSchema,workspaceId:uuidSchema,jobId:uuidSchema}),
  sid:z.string().regex(SANDBOX_IDENTITY_PATTERN),releaseId:uuidSchema,
  rootKey:z.string().regex(/^[a-f0-9]{64}$/),caseJobId:uuidSchema,
  safeTextAnchorIdentities:z.tuple([identity,identity,identity,identity,identity]),
  safeTextFileIdentities:z.array(identity).min(2).max(65),
  // The writer keeps the detailed names for audit, while recovery derives the
  // fixed package from caseJobId and can clear ACLs if this detail is omitted.
  safeText:z.strictObject({contextDigest:z.string().regex(/^[a-f0-9]{64}$/),
    reportDigest:z.string().regex(/^[a-f0-9]{64}$/),files:z.array(safeTextFileRef).min(2).max(65)}).optional(),
  targets:z.array(z.strictObject({resource,access:z.enum(['anchor','output','publish-parent','publish-file'])})).min(2).max(12),
  safePages:z.array(safePageRef).min(1).max(PUBLISH_MAX_SAFE_PAGES).optional()});
const leaseV4=z.strictObject({schemaVersion:z.literal(4),role:z.literal('inspector'),grantId:uuidSchema,
  binding:z.strictObject({owner:uuidSchema,workspaceId:uuidSchema,jobId:uuidSchema}),
  sid:z.string().regex(SANDBOX_IDENTITY_PATTERN),rootKey:z.string().regex(/^[a-f0-9]{64}$/),
  targets:z.array(z.strictObject({resource,access:z.enum(['read','publish-list'])})).min(2).max(PUBLISH_MAX_ENTRIES+4)});
const leaseV5=z.strictObject({schemaVersion:z.literal(5),role:z.literal('agent'),grantId:uuidSchema,
  binding:z.strictObject({owner:uuidSchema,workspaceId:uuidSchema}),
  sid:z.string().regex(SANDBOX_IDENTITY_PATTERN),releaseId:uuidSchema,
  manifestSha256:z.string().regex(/^[a-f0-9]{64}$/),
  targets:z.array(z.strictObject({resource,access:z.enum(['anchor','read'])})).length(3)});
const leaseV7=z.strictObject({schemaVersion:z.literal(7),role:z.literal('agent-files'),grantId:uuidSchema,
  binding:z.strictObject({owner:uuidSchema,workspaceId:uuidSchema}),
  sid:z.string().regex(SANDBOX_IDENTITY_PATTERN),releaseId:uuidSchema,
  manifestSha256:z.string().regex(/^[a-f0-9]{64}$/),
  directoryIdentities:z.array(z.strictObject({name:z.enum(['assets','documents','tables']),identity})).max(3),
  fileIdentities:z.array(identity).min(3).max(PUBLISH_MAX_ENTRIES+1),
  targets:z.array(z.strictObject({resource,access:z.literal('anchor')})).min(3).max(6)});
const leaseV8=z.strictObject({schemaVersion:z.literal(8),role:z.literal('planner-safe-text'),grantId:uuidSchema,
  binding:z.strictObject({owner:uuidSchema,workspaceId:uuidSchema,jobId:uuidSchema}),
  sid:z.string().regex(SANDBOX_IDENTITY_PATTERN),releaseId:uuidSchema,caseJobId:uuidSchema,
  safeTextAnchorIdentities:z.tuple([identity,identity,identity,identity,identity]),
  safeTextFileIdentities:z.array(identity).min(2).max(65),
  safeText:z.strictObject({contextDigest:z.string().regex(/^[a-f0-9]{64}$/),
    reportDigest:z.string().regex(/^[a-f0-9]{64}$/),files:z.array(safeTextFileRef).min(2).max(65)}),
  targets:z.array(z.strictObject({resource,access:z.literal('anchor')})).min(5).max(8),
  safePages:z.array(safePageRef).min(1).max(PUBLISH_MAX_SAFE_PAGES).optional()});
const leaseV9=z.strictObject({schemaVersion:z.literal(9),role:z.literal('publisher-recovery'),
  grantId:uuidSchema,
  binding:z.strictObject({owner:uuidSchema,workspaceId:uuidSchema,jobId:uuidSchema}),
  sid:z.string().regex(SANDBOX_IDENTITY_PATTERN),releaseId:uuidSchema,
  rootKey:z.string().regex(/^[a-f0-9]{64}$/),
  targets:z.array(z.strictObject({resource,access:z.enum(['output','publish-parent','publish-file','publish-staging-remove','read'])}))
    .min(2).max(2*PUBLISH_MAX_ENTRIES+7)});
const leaseV11=leaseV8.extend({schemaVersion:z.literal(11),role:z.literal('preparer-safe-text'),candidateIdentity:identity,
  targets:z.array(z.strictObject({resource,access:z.enum(['anchor','output'])})).min(8).max(10)});
const leaseV12=leaseV11.extend({schemaVersion:z.literal(12),privateCandidate:privateCandidateOwnershipSchema});
const leaseSchema=z.union([leaseV2,leaseV3,leaseV4,leaseV5,leaseV6,leaseV7,leaseV8,leaseV9,containedRecoveryLeaseSchema,leaseV11,leaseV12,controlledMaterialLeaseSchema]);
// Match the Native broker's single-read ceiling. Reject oversized UTF-8 records
// before a journal or an ACE exists; ordinary workspace records stay at 256 KiB.
export const PATH_LEASE_MAX_BYTES=1024*1024;
const PUBLISH_LEASE_MAX_BYTES=8*1024*1024;
function pathLeaseMaxBytes(payload: unknown): number {
  const version = (payload as { schemaVersion?: number } | null)?.schemaVersion;
  return version !== undefined && [3, 4, 6, 7, 8, 9, 11, 12].includes(version)
    ? PUBLISH_LEASE_MAX_BYTES : PATH_LEASE_MAX_BYTES;
}
export function serializePathLease(payload: unknown): string {
  const serialized=JSON.stringify({payload,sha256:digest(JSON.stringify(payload))})+'\n';
  if(Buffer.byteLength(serialized,'utf8')>pathLeaseMaxBytes(payload))throw new PathError('PATH_LIMIT');
  return serialized;
}
const MAX_SAFE_PAGE_RECOVERY_SCAN=4096;
const MAX_SAFE_TEXT_RECOVERY_SCAN=256;
const MAX_AGENT_RECOVERY_SCAN=PUBLISH_MAX_ENTRIES+8;

type RecoveryReach={path:string;anchor:string;anchorIdentity:string;identity:string};

async function scanAgentVersion(broker:NativePathBroker,version:RecoveryReach){
  const directories:RecoveryReach[]=[],files:RecoveryReach[]=[];
  async function visit(parent:RecoveryReach,depth:number){
    if(depth>1)recoveryFailed();
    const opened=await opendir(parent.path);
    for await(const entry of opened){
      if(directories.length+files.length>=MAX_AGENT_RECOVERY_SCAN)recoveryFailed();
      const path=join(parent.path,entry.name);
      const info=await broker.inspect(path,{anchor:parent.path,anchorIdentity:parent.identity});
      const item={path,anchor:parent.path,anchorIdentity:parent.identity,identity:info.identity};
      if(info.directory&&entry.isDirectory()){directories.push(item);await visit(item,depth+1);}
      else if(!info.directory&&entry.isFile())files.push(item);
      else recoveryFailed();
    }
  }
  await visit(version,0);
  directories.sort((left,right)=>left.path.localeCompare(right.path));
  files.sort((left,right)=>left.path.localeCompare(right.path));
  return {directories,files};
}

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

export async function recoverPathLease(broker:NativePathBroker,root:string,id:string,context:()=>Promise<{publishRoot:string;storage?:V2StorageContext}>):Promise<number> {
  // An alive broker owns this mutex throughout its ACL lease. PID reuse and
  // elapsed time are never evidence that permissions can be revoked.
  await broker.lock(root,'acl');
  try {
    const directory=join(root,'04_审计与恢复');
    try { await broker.inspect(directory); }
    catch (error) {
      // The broker reports missing paths as PATH_IO. Preserve ENOENT for
      // journal readers that distinguish a deleted audit tree from other I/O failures.
      if (error instanceof PathError && error.code === 'PATH_IO') await lstat(directory);
      throw error;
    }
    const entries=await readdir(directory);
    const names=entries.filter(name=>name.startsWith('.path-lease-'));
    if(names.length>256||names.some(name=>!name.endsWith('.json')||!uuidSchema.safeParse(name.slice(12,-5)).success))recoveryFailed();
    for(const entry of entries.filter(name=>name.startsWith('..path-lease-'))){
      const match=/^\.(\.path-lease-([0-9a-f-]{36})\.json)\.([0-9a-f-]{36})\.tmp$/.exec(entry);
      if(!match||!uuidSchema.safeParse(match[2]).success||!uuidSchema.safeParse(match[3]).success)recoveryFailed();
      await cleanAtomicTemps(broker,join(directory,match[1]));
    }
    let recovered=await recoverOnePathLease(broker,root,id,context,join(directory,'.path-lease.json'));
    for(const name of names.sort())recovered+=await recoverOnePathLease(broker,root,id,context,join(directory,name),name.slice(12,-5));
    return recovered;
  }finally{await broker.lock(root,'acl',true);}
}
async function recoverOnePathLease(broker:NativePathBroker,root:string,id:string,context:()=>Promise<{publishRoot:string;storage?:V2StorageContext}>,journal:string,grantId?:string):Promise<number>{
    await cleanAtomicTemps(broker,journal);if(!await exists(journal))return 0;
    const caseIdentity=(await broker.inspect(root)).identity;
    const raw=await broker.readBounded(journal,
      {anchor:root,anchorIdentity:caseIdentity,maxBytes:PUBLISH_LEASE_MAX_BYTES});
    const lease=await readRecord(journal,leaseSchema,async()=>raw);
    if(raw.length>pathLeaseMaxBytes(lease))recoveryFailed();
    if(lease.binding.workspaceId!==id)recoveryFailed();
    if(grantId&&(lease.grantId!==grantId||lease.schemaVersion!==2||!lease.binding.jobId))recoveryFailed();
    if(lease.schemaVersion===10){
      await reclaimContainedRecoveryAcl(broker,root,lease);
      await removeOwned(broker,journal,root);return 1;
    }
    const {publishRoot,storage}=await context();
    if(lease.schemaVersion===13){
      if(!storage||storage.caseRoot!==root||storage.publishRoot!==publishRoot||storage.workspaceId!==id)recoveryFailed();
      try{await reclaimControlledMaterialAcl(broker,storage,lease);}catch{recoveryFailed();}
      await removeOwned(broker,journal,root);return 1;
    }
    let missingCandidate:string|undefined;
    if(lease.schemaVersion===12&&(!storage||storage.caseRoot!==root||storage.workspaceId!==id||storage.case.rootIdentity!==caseIdentity||
      lease.privateCandidate.jobId!==lease.binding.jobId))recoveryFailed();
    const allowed=new Map<string,{access:'read'|'output'|'anchor'|'publish-parent'|'publish-list'|'publish-file'|'publish-staging-remove';anchor:string;anchorIdentity:string;sha256?:string}>();
    const dynamic: Array<{path:string;anchor:string;anchorIdentity:string;identity:string}> = [];
    const inspectorLogs=new Set<string>();
    let safeDirectory:{path:string;identity:string}|undefined;
    let safePageSnapshot:Awaited<ReturnType<typeof scanSafePages>>|undefined;
    let safeTextSnapshot:Awaited<ReturnType<typeof scanPublisherSafeText>>|undefined;
    let agentSnapshot:Awaited<ReturnType<typeof scanAgentVersion>>|undefined;
    if (lease.schemaVersion===3 || lease.schemaVersion===6) {
      const names=await publisherPaths(publishRoot,lease.binding.jobId,lease.releaseId);
      if(names.rootKey!==lease.rootKey)recoveryFailed();
      const parentIdentity=(await broker.inspect(names.parent)).identity;
      const rootIdentity=(await broker.inspect(publishRoot)).identity;
      allowed.set(names.parent,{access:'publish-parent',anchor:names.parent,anchorIdentity:parentIdentity});
      allowed.set(publishRoot,{access:'output',anchor:publishRoot,anchorIdentity:rootIdentity});
      if(lease.schemaVersion===3)
        allowed.set(names.version,{access:'read',anchor:publishRoot,anchorIdentity:rootIdentity});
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
        || lease.targets.filter(target=>target.access==='read').length>1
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
    } else if(lease.schemaVersion===9) {
      const names=await publisherPaths(publishRoot,lease.binding.jobId,lease.releaseId);
      if(names.rootKey!==lease.rootKey)recoveryFailed();
      const parentIdentity=(await broker.inspect(names.parent)).identity;
      const rootIdentity=(await broker.inspect(publishRoot)).identity;
      allowed.set(names.parent,{access:'publish-parent',anchor:names.parent,
        anchorIdentity:parentIdentity});
      allowed.set(publishRoot,{access:'output',anchor:publishRoot,
        anchorIdentity:rootIdentity});
      allowed.set(names.version,{access:'read',anchor:publishRoot,
        anchorIdentity:rootIdentity});
      // Version paths are independently derived from this publication root.
      // A missing journal target cannot leave a recovery SID on a version.
      const versionReads=new Set<string>();
      const versions=join(publishRoot,'versions');
      if(await exists(versions)){
        const container=await broker.inspect(versions,{anchor:publishRoot,anchorIdentity:rootIdentity});
        if(!container.directory)recoveryFailed();
        const entries=await opendir(versions);let count=0;
        for await(const entry of entries){
          if(count++>=PUBLISH_MAX_ENTRIES || !entry.isDirectory() || !uuidSchema.safeParse(entry.name).success)recoveryFailed();
          const path=join(versions,entry.name);
          const version=await broker.inspect(path,{anchor:publishRoot,anchorIdentity:rootIdentity});
          if(!version.directory)recoveryFailed();
          allowed.set(path,{access:'read',anchor:publishRoot,anchorIdentity:rootIdentity});
          versionReads.add(path);
          dynamic.push({path,anchor:publishRoot,anchorIdentity:rootIdentity,identity:version.identity});
        }
      }
      for(const path of [names.journal,names.ledger,names.journalNext,names.ledgerNext])
        allowed.set(path,{access:'publish-file',anchor:names.parent,
          anchorIdentity:parentIdentity});
      const prefix=PUBLISH_STAGING_PREFIX+names.rootKey+'-';
      for(const target of lease.targets){
        const path=target.resource.path,name=basename(path);
        if(dirname(path)===names.parent&&name.startsWith(prefix)
          &&uuidSchema.safeParse(name.slice(prefix.length)).success
          &&join(names.parent,name)===path)
          allowed.set(path,{access:'publish-staging-remove',anchor:names.parent,
            anchorIdentity:parentIdentity});
      }
      if(lease.targets.filter(target=>target.resource.path===names.parent&&
          target.access==='publish-parent').length!==1
        ||lease.targets.filter(target=>target.resource.path===publishRoot&&
          target.access==='output').length!==1)recoveryFailed();
      const parentEntries=await opendir(names.parent);
      let stageCount=0,entryCount=0;
      for await(const entry of parentEntries){
        if(!entry.name.startsWith(prefix))continue;
        if(++stageCount>PUBLISH_MAX_ENTRIES||!entry.isDirectory()
          ||!uuidSchema.safeParse(entry.name.slice(prefix.length)).success)recoveryFailed();
        const path=join(names.parent,entry.name);
        const info=await broker.inspect(path,{anchor:names.parent,
          anchorIdentity:parentIdentity});
        if(!info.directory)recoveryFailed();
        const stage={path,anchor:names.parent,anchorIdentity:parentIdentity,
          identity:info.identity};
        const scanned=await scanAgentVersion(broker,stage);
        entryCount+=scanned.files.length+scanned.directories.length;
        if(entryCount>MAX_AGENT_RECOVERY_SCAN)recoveryFailed();
        dynamic.push(...scanned.files,...scanned.directories.reverse(),stage);
      }
      for(const path of [names.version,names.ledgerNext,names.journalNext,
                          names.ledger,names.journal]){
        if(versionReads.has(path))continue;
        if(!await exists(path))continue;
        const anchor=path===names.version?publishRoot:names.parent;
        const anchorIdentity=path===names.version?rootIdentity:parentIdentity;
        const info=await broker.inspect(path,{anchor,anchorIdentity});
        dynamic.push({path,anchor,anchorIdentity,identity:info.identity});
      }
    } else if(lease.schemaVersion===8||lease.schemaVersion===11||lease.schemaVersion===12) {
      const pageRefs=lease.safePages??[];
      if(pageRefs.length){
        let anchor=root,anchorIdentity=caseIdentity;
        allowed.set(root,{access:'anchor',anchor:root,anchorIdentity:caseIdentity});
        for(const part of ['05_发布暂存','regions','pages']){
          const path=join(anchor,part),info=await broker.inspect(path,{anchor,anchorIdentity});
          if(!info.directory)recoveryFailed();
          allowed.set(path,{access:'anchor',anchor:path,anchorIdentity:info.identity});
          anchor=path;anchorIdentity=info.identity;
        }
        if(new Set(pageRefs.map(item=>item.sha256)).size!==pageRefs.length)recoveryFailed();
        safeDirectory={path:anchor,identity:anchorIdentity};
        safePageSnapshot=await scanSafePages(broker,anchor,anchorIdentity);
        const byPath=new Map(safePageSnapshot.map(item=>[item.path,item.identity]));
        if(pageRefs.some(item=>byPath.get(join(anchor,`${item.sha256}.png`))!==item.identity))recoveryFailed();
        dynamic.push(...safePageSnapshot);
      }
      const files=lease.safeText.files,expectedIds=lease.safeTextFileIdentities;
      if(files.length!==expectedIds.length||files.some((file,index)=>file.identity!==expectedIds[index])
        || files.at(-1)?.name!=='safety-report.json'
        || new Set(files.map(file=>file.name)).size!==files.length
        || files.slice(0,-1).some(file=>!file.name.startsWith('documents/')
          || !file.name.endsWith('.md')
          || !uuidSchema.safeParse(file.name.slice('documents/'.length,-'.md'.length)).success))recoveryFailed();
      safeTextSnapshot=await scanPublisherSafeText(broker,root,caseIdentity,lease.caseJobId,
        lease.safeTextAnchorIdentities,expectedIds);
      for(const item of safeTextSnapshot.anchors)
        allowed.set(item.path,{access:'anchor',anchor:item.path,anchorIdentity:item.identity});
      dynamic.push(...safeTextSnapshot.files);
      if(lease.schemaVersion===11||lease.schemaVersion===12){
        let anchor=root,anchorIdentity=caseIdentity;
        for(const part of ['05_发布暂存','publication-candidates',lease.binding.jobId]){
          const path=join(anchor,part);
          if(lease.schemaVersion===12&&part===lease.binding.jobId&&!await exists(path)){
            try{await cleanupPrivatePublicationCandidate(broker,storage!,lease.privateCandidate);}catch{recoveryFailed();}
            missingCandidate=path;allowed.set(path,{access:'output',anchor:path,anchorIdentity:lease.candidateIdentity});break;
          }
          const info=await broker.inspect(path,{anchor,anchorIdentity});
          if(!info.directory)recoveryFailed();
          const candidate=part===lease.binding.jobId;
          if(candidate&&info.identity!==lease.candidateIdentity)recoveryFailed();
          allowed.set(path,{access:candidate?'output':'anchor',anchor:path,anchorIdentity:info.identity});
          if(candidate){const scanned=await scanAgentVersion(broker,{path,identity:info.identity,anchor:path,anchorIdentity:info.identity});
            dynamic.push(...scanned.files,...scanned.directories.reverse());}
          anchor=path;anchorIdentity=info.identity;
        }
        if(lease.targets.length!==(pageRefs.length?10:8))recoveryFailed();
      }else if(lease.targets.length!==(pageRefs.length?8:5))recoveryFailed();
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
      // Inspector reads are also applied directly to protected version roots.
      // Re-derive the bounded UUID directory set from the publication root;
      // journal paths alone never authorize recovery outside that set.
      const versions=join(publishRoot,'versions');
      if(await exists(versions)){
        const container=await broker.inspect(versions,{anchor:publishRoot,anchorIdentity:rootIdentity});
        if(!container.directory)recoveryFailed();
        const entries=await opendir(versions);let count=0;
        for await(const entry of entries){
          if(count++>=PUBLISH_MAX_ENTRIES || !entry.isDirectory() || !uuidSchema.safeParse(entry.name).success)recoveryFailed();
          const path=join(versions,entry.name);
          const version=await broker.inspect(path,{anchor:versions,anchorIdentity:container.identity});
          if(!version.directory)recoveryFailed();
          allowed.set(path,{access:'read',anchor:versions,anchorIdentity:container.identity});
          // Old inspector logs may predate direct reads, or omit a target.
          // Recover this SID from every independently checked version anyway.
          dynamic.push({path,anchor:versions,anchorIdentity:container.identity,identity:version.identity});
        }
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
    } else if(lease.schemaVersion===7) {
      const publication=await broker.inspect(publishRoot);
      if(!publication.directory)recoveryFailed();
      const versions=join(publishRoot,'versions');
      const versionsInfo=await broker.inspect(versions,{anchor:publishRoot,anchorIdentity:publication.identity});
      if(!versionsInfo.directory)recoveryFailed();
      const versionPath=join(versions,lease.releaseId);
      const versionInfo=await broker.inspect(versionPath,{anchor:versions,anchorIdentity:versionsInfo.identity});
      if(!versionInfo.directory)recoveryFailed();
      const version={path:versionPath,anchor:versions,anchorIdentity:versionsInfo.identity,identity:versionInfo.identity};
      allowed.set(publishRoot,{access:'anchor',anchor:publishRoot,anchorIdentity:publication.identity});
      allowed.set(versions,{access:'anchor',anchor:versions,anchorIdentity:versionsInfo.identity});
      allowed.set(versionPath,{access:'anchor',anchor:versions,anchorIdentity:versionsInfo.identity});
      const manifestPath=join(versionPath,'manifest.json');
      const manifestBytes=await broker.readBounded(manifestPath,{anchor:versionPath,anchorIdentity:versionInfo.identity,maxBytes:PUBLISH_MAX_FILE_BYTES});
      if(digest(manifestBytes)!==lease.manifestSha256)recoveryFailed();
      const manifest=releaseManifestSchema.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(manifestBytes)));
      if(manifest.releaseId!==lease.releaseId||manifest.entries.length>PUBLISH_MAX_ENTRIES)recoveryFailed();
      const expectedNames=[...manifest.entries.map(entry=>entry.path),'manifest.json'];
      const directoryNames=[...new Set(expectedNames.filter(name=>name.includes('/')).map(name=>name.split('/')[0]))].sort();
      if(lease.directoryIdentities.length!==directoryNames.length
        || lease.directoryIdentities.some((entry,index)=>entry.name!==directoryNames[index])
        || lease.fileIdentities.length!==expectedNames.length
        || new Set(lease.fileIdentities).size!==lease.fileIdentities.length)recoveryFailed();
      for(const item of lease.directoryIdentities){
        const path=join(versionPath,item.name);
        const info=await broker.inspect(path,{anchor:versionPath,anchorIdentity:versionInfo.identity,identity:item.identity});
        if(!info.directory)recoveryFailed();
        allowed.set(path,{access:'anchor',anchor:path,anchorIdentity:item.identity});
      }
      agentSnapshot=await scanAgentVersion(broker,version);
      const filesByPath=new Map(agentSnapshot.files.map(item=>[item.path,item.identity]));
      if(expectedNames.some((name,index)=>filesByPath.get(join(versionPath,...name.split('/')))!==lease.fileIdentities[index])
        || lease.directoryIdentities.some(item=>!agentSnapshot!.directories.some(found=>
          found.path===join(versionPath,item.name)&&found.identity===item.identity)))recoveryFailed();
      dynamic.push(...agentSnapshot.files,...[...agentSnapshot.directories].reverse());
      if(lease.targets.length!==3+directoryNames.length)recoveryFailed();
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
      if(r.path===missingCandidate){if(r.identity!==(lease.schemaVersion===12?lease.candidateIdentity:null))recoveryFailed();continue;}
      if(!(((lease.schemaVersion===3 || lease.schemaVersion===6 || lease.schemaVersion===9)
          && target.access==='publish-file')
        || (lease.schemaVersion===9 && target.access==='output' &&
          target.resource.path!==publishRoot)
        || (lease.schemaVersion===4 && inspectorLogs.has(r.path)))) {
        try { await broker.inspect(r.path,{identity:r.identity,anchor:r.anchor,anchorIdentity:r.anchorIdentity}); }
        catch(error) { if(lease.schemaVersion===5 || lease.schemaVersion===6 || lease.schemaVersion===8||lease.schemaVersion===11||lease.schemaVersion===12)recoveryFailed();throw error; }
      }
    }
    if(lease.schemaVersion===4) for(const path of inspectorLogs) {
      if(!await exists(path))continue;
      const expected=allowed.get(path);
      if(!expected)recoveryFailed();
      const {anchor,anchorIdentity}=expected;
      const info=await broker.inspect(path,{anchor,anchorIdentity});
      if(info.directory)recoveryFailed();
      dynamic.push({path,anchor,anchorIdentity,identity:info.identity});
    }
    let failed=false;
    if((lease.schemaVersion===11||lease.schemaVersion===12)&&!missingCandidate){
      const candidate=lease.targets.find(item=>item.access==='output')!.resource;
      await broker.recoverAcl(candidate.path,lease.sid,{identity:candidate.identity,anchor:candidate.anchor,anchorIdentity:candidate.anchorIdentity});
    }
    for(const item of dynamic)
      try{await broker.recoverAcl(item.path,lease.sid,{identity:item.identity,anchor:item.anchor,anchorIdentity:item.anchorIdentity});}catch{failed=true;}
    for(const target of [...lease.targets].reverse()) {
      if(target.resource.path===missingCandidate)continue;
      if(((lease.schemaVersion===3 || lease.schemaVersion===6 || lease.schemaVersion===9)
          && target.access==='publish-file')
        || (lease.schemaVersion===9 && target.access==='output' &&
          target.resource.path!==publishRoot)
        || (lease.schemaVersion===4 && inspectorLogs.has(target.resource.path)))continue;
      try{const r=target.resource;await broker.recoverAcl(r.path,lease.sid,{identity:r.identity,anchor:r.anchor,anchorIdentity:r.anchorIdentity});}catch{failed=true;}
    }
    if(failed)recoveryFailed();
    if(lease.schemaVersion===9 || lease.schemaVersion===4){
      for(const item of dynamic)
        try{await broker.checkAclAbsent(item.path,lease.sid,{identity:item.identity,
          anchor:item.anchor,anchorIdentity:item.anchorIdentity});}
        catch{recoveryFailed();}
      for(const target of lease.targets){
        if(target.access==='publish-file'||target.resource.path!==publishRoot&&
          target.access==='output'||lease.schemaVersion===4&&inspectorLogs.has(target.resource.path))continue;
        const r=target.resource;
        try{await broker.checkAclAbsent(r.path,lease.sid,{identity:r.identity,
          anchor:r.anchor,anchorIdentity:r.anchorIdentity});}
        catch{recoveryFailed();}
      }
    }
    if(safeDirectory && safePageSnapshot){
      const current=await scanSafePages(broker,safeDirectory.path,safeDirectory.identity);
      if(current.length!==safePageSnapshot.length || current.some((item,index)=>
        item.path!==safePageSnapshot![index].path || item.identity!==safePageSnapshot![index].identity))recoveryFailed();
      for(const item of current)
        await broker.checkAclAbsent(item.path,lease.sid,{identity:item.identity,
          anchor:item.anchor,anchorIdentity:item.anchorIdentity});
    }
    if(safeTextSnapshot && (lease.schemaVersion===6 || lease.schemaVersion===8||lease.schemaVersion===11||lease.schemaVersion===12)){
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
    if(lease.schemaVersion===11||lease.schemaVersion===12)for(const item of dynamic)
      await broker.checkAclAbsent(item.path,lease.sid,{identity:item.identity,anchor:item.anchor,anchorIdentity:item.anchorIdentity});
    if(agentSnapshot&&lease.schemaVersion===7){
      const versionPath=join(publishRoot,'versions',lease.releaseId);
      const version=lease.targets.find(target=>target.resource.path===versionPath)?.resource;
      if(!version)recoveryFailed();
      const current=await scanAgentVersion(broker,{path:version.path,anchor:version.anchor,
        anchorIdentity:version.anchorIdentity,identity:version.identity});
      for(const kind of ['files','directories'] as const){
        const before=agentSnapshot[kind],after=current[kind];
        if(after.length!==before.length||after.some((item,index)=>
          item.path!==before[index].path||item.identity!==before[index].identity))recoveryFailed();
        for(const item of after)await broker.checkAclAbsent(item.path,lease.sid,
          {anchor:item.anchor,anchorIdentity:item.anchorIdentity,identity:item.identity});
      }
    }
    if(lease.schemaVersion===12)try{await cleanupPrivatePublicationCandidate(broker,storage!,lease.privateCandidate);}catch{recoveryFailed();}
    await removeOwned(broker,journal,root);return 1;
}

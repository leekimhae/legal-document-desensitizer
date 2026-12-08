import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {z} from 'zod';
import { PUBLISH_MAX_ENTRIES } from '../../shared/publication-limits.ts';
import type {NativePathBroker} from '../paths/native-broker.ts';
import type {V2StorageContext} from '../workspace/v2-workspace.ts';
import {ActivationError,canonicalBytes} from '../../shared/activation-contract.ts';
import {strictJson} from '../ipc/strict-json.ts';
import type {ReleasePlanJobInput} from './release-plan-controller.ts';
import {exists} from '../workspace/recovery-io.ts';
const identity=z.string().regex(/^[a-f0-9]{8}:[a-f0-9]{16}$/),digest=z.string().regex(/^[a-f0-9]{64}$/);
const name=z.string().regex(/^(safety-report\.json|案件材料索引\.md|documents\/[a-f0-9-]{36}\.md|assets\/[a-f0-9]{64}\.png)$/);
export const privateCandidateOwnershipSchema=z.strictObject({jobId:z.uuid(),journalIdentity:identity,sha256:digest});
export type PrivateCandidateOwnership=z.infer<typeof privateCandidateOwnershipSchema>;
const journalSchema=z.strictObject({schemaVersion:z.literal(1),workspaceId:z.uuid(),epochId:z.uuid(),caseIdentity:identity,
 jobId:z.uuid(),releaseId:z.uuid(),candidateIdentity:identity,directories:z.array(z.strictObject({name:z.enum(['documents','assets']),identity})).min(1).max(2),
 files:z.array(z.strictObject({name,identity})).min(3).max(PUBLISH_MAX_ENTRIES)});
const sha=(body:Uint8Array)=>createHash('sha256').update(body).digest('hex');
function refuse():never{throw new ActivationError('OUTCOME_UNCERTAIN');}
const paths=(context:V2StorageContext,jobId:string)=>({candidate:join(context.caseRoot,'05_发布暂存','publication-candidates',jobId),
 journal:join(context.caseRoot,'05_发布暂存','publication-ownership',jobId+'.json')});
const rootCheck=(context:V2StorageContext)=>({anchor:context.caseRoot,anchorIdentity:context.case.rootIdentity});

/** Before any worker gets write reach, Main CNEWs every permitted leaf. A
 * complete, immutable ownership receipt is emitted only after actual IDs are
 * known. A crash in an unrecorded CNEW gap leaves unknown objects untouched. */
export async function createPrivatePublicationCandidate(broker:NativePathBroker,context:V2StorageContext,jobId:string,
 candidate:{path:string;identity:string},input:ReleasePlanJobInput){
 z.uuid().parse(jobId);const target=paths(context,jobId),check=rootCheck(context);
 if(candidate.path!==target.candidate||input.workspaceId!==context.workspaceId||input.safeText.releaseId!==input.releaseId)refuse();
 await broker.inspect(candidate.path,{...check,identity:candidate.identity});
 if((await broker.listNames(candidate.path,check)).length)refuse();
 const names=[...input.safeText.files.map(file=>file.name),...input.safePages.map(page=>`assets/${page.sha256}.png`),'案件材料索引.md'];
 if(names.length>PUBLISH_MAX_ENTRIES||new Set(names).size!==names.length)refuse();names.forEach(value=>name.parse(value));
 const journalDirectory=join(context.caseRoot,'05_发布暂存','publication-ownership');
 if(await exists(journalDirectory))await broker.inspect(journalDirectory,check);else await broker.mkdir(journalDirectory,check);
 if((await broker.listNames(journalDirectory,check)).length>=4096)throw new ActivationError('CHAIN_LIMIT');
 const existing=await broker.tryReadHeldFile(target.journal,check);if(existing.present){await broker.releaseHeld(existing.file.leaseId);refuse();}
 const directories: Array<{name:'documents'|'assets';identity:string}>=[],files:Array<{name:string;identity:string}>=[];
 for(const directory of ['documents',...(input.safePages.length?['assets']:[])] as const){
  const info=await broker.mkdir(join(candidate.path,directory),check);directories.push({name:directory as 'documents'|'assets',identity:info.identity});}
 for(const value of names){const file=await broker.createHeldFile(join(candidate.path,value),Buffer.alloc(0),check);
  try{files.push({name:value,identity:file.identity});}finally{await broker.releaseHeld(file.leaseId);}}
 const bytes=Buffer.from(canonicalBytes(journalSchema.parse({schemaVersion:1,workspaceId:context.workspaceId,epochId:context.case.epochId,
  caseIdentity:context.case.rootIdentity,jobId,releaseId:input.releaseId,candidateIdentity:candidate.identity,directories,files})));
 const journal=await broker.createHeldFile(target.journal,bytes,check);
 try{return {candidate:{...candidate,files},ownership:{jobId,journalIdentity:journal.identity,sha256:sha(bytes)}};}
 finally{await broker.releaseHeld(journal.leaseId);}
}

/** Contents may be partial, but names and IDs must still be Main's originals.
 * Keep the bounded ownership receipt for restart/idempotent cleanup. Unknown
 * names, swapped identities and malformed receipts cause no inferred deletion. */
export async function cleanupPrivatePublicationCandidate(broker:NativePathBroker,context:V2StorageContext,supplied:PrivateCandidateOwnership){
 const owner=privateCandidateOwnershipSchema.parse(supplied),target=paths(context,owner.jobId),check=rootCheck(context),held:string[]=[];
 try{
  const receipt=await broker.tryReadHeldFile(target.journal,check);if(!receipt.present)refuse();held.push(receipt.file.leaseId);
  if(receipt.file.identity!==owner.journalIdentity||receipt.file.sha256!==owner.sha256||sha(receipt.data)!==owner.sha256)refuse();
  const journal=journalSchema.parse(strictJson(receipt.data.toString('utf8')));
  if(!receipt.data.equals(Buffer.from(canonicalBytes(journal)))||journal.workspaceId!==context.workspaceId||journal.epochId!==context.case.epochId||
   journal.caseIdentity!==context.case.rootIdentity||journal.jobId!==owner.jobId||new Set(journal.files.map(file=>file.name)).size!==journal.files.length)refuse();
  if(!await exists(target.candidate))return;
  const root=await broker.inspect(target.candidate,{...check,identity:journal.candidateIdentity});
  if(!root.directory)refuse();
  const expected=new Map<string,Set<string>>([[target.candidate,new Set()]]),presentFiles:Array<{path:string;identity:string}>=[],presentDirs:Array<{path:string;identity:string}>=[];
  for(const directory of journal.directories){const path=join(target.candidate,directory.name);
   if(await exists(path)){await broker.inspect(path,{...check,identity:directory.identity});presentDirs.push({path,identity:directory.identity});
    expected.get(target.candidate)!.add(directory.name);expected.set(path,new Set());}}
  for(const file of journal.files){const path=join(target.candidate,file.name);if(!await exists(path))continue;
   const read=await broker.tryReadHeldFile(path,check);
   if(!read.present)continue;held.push(read.file.leaseId);if(read.file.identity!==file.identity)refuse();
   const split=file.name.lastIndexOf('/'),parent=split<0?target.candidate:join(target.candidate,file.name.slice(0,split));
   if(!expected.has(parent))refuse();expected.get(parent)!.add(file.name.slice(split+1));presentFiles.push({path,identity:file.identity});}
  for(const [path,names]of expected){const actual=await broker.listNames(path,check);if(actual.length!==names.size||actual.some(value=>!names.has(value)))refuse();}
  // Release checked read handles before identity-checked deletion. The Native
  // remove request rechecks leaf/ancestors and never follows a replacement.
  for(const id of held.splice(1).reverse())await broker.releaseHeld(id);
  for(const file of presentFiles.reverse())await broker.remove(file.path,{...check,identity:file.identity});
  for(const directory of presentDirs.reverse())await broker.remove(directory.path,{...check,identity:directory.identity},true);
  await broker.remove(target.candidate,{...check,identity:journal.candidateIdentity},true);
 }finally{let failure:unknown;for(const id of held.reverse())try{await broker.releaseHeld(id);}catch(error){failure??=error;}if(failure)throw failure;}
}

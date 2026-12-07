import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { importLimits } from '../../shared/import-contract.ts';
import { migrationViewSchema, migrationReceiptSchema, type MigrationView } from '../../shared/migration-contract.ts';
import { bytesDigest, canonicalJson, verifyContainer } from '../case/commit-container.ts';
import { newSaltRecord, saltRecordText, SALT_FILE_RELATIVE } from '../case/passphrase-record.ts';
import { newReviewSaltRecord, reviewSaltText, REVIEW_SALT_RELATIVE } from '../case/review-salt.ts';
import { nativeSecretPrompt } from '../case/secret-prompt.ts';
import { withRegisteredCaseStorage, readCaseContainerBytes } from '../case/case-storage.ts';
import { commitReplace } from '../case/commit-store.ts';
import { CaseGenerationStore } from '../case/generation-store.ts';
import {beginCaseHeadFences,type CaseFenceSnapshot} from '../case/head-fences.ts';
import type {CaseResourceKey} from '../../shared/activation-contract.ts';
import { NativePathBroker } from '../paths/native-broker.ts';
import { strictJson } from '../ipc/strict-json.ts';
import { SidecarError } from '../sidecar/supervisor.ts';
import { WorkspaceStore } from './workspace-store.ts';
import { WorkspaceError, assertDisjoint, plainDirectory } from './layout.ts';
import { exists } from './recovery-io.ts';
import { createV2MigrationCandidate, completeV2Migration, type V2StorageContext } from './v2-workspace.ts';
import { runMigrationCalculation, migrationEnvelopeSchema, type MigrationEngineDeps, type MigrationEncrypted } from './migration-engine.ts';
import { withLegacyMigrationSource, type LegacyMigrationSource } from './migration-source.ts';

const digest = z.string().regex(/^[a-f0-9]{64}$/u), identity = z.string().regex(/^[a-f0-9]{8}:[a-f0-9]{16}$/u);
const relative = z.string().min(1).max(2048).refine(value => value.split('/').every(part=>
  // eslint-disable-next-line no-control-regex -- Migration paths reject control characters in every component.
  part.length>0&&!/[\\:\x00-\x1f]/u.test(part)&&part!=='.'&&part!=='..'&&!/[. ]$/u.test(part)));
const historyRow = z.strictObject({ domain:z.enum(['case','publication','publication-control']),relative,bytes:z.number().int().min(0).max(32 * 1024 ** 2),sha256:digest });
const originalRow = historyRow.extend({bytes:z.number().int().min(0).max(importLimits.fileBytes)});
const provenanceSchema=z.strictObject({schemaVersion:z.literal(1),operationId:z.uuid(),sourceWorkspaceId:z.uuid(),targetWorkspaceId:z.uuid(),
  sourceDigest:digest,sourceSummary:migrationViewSchema,createdAt:z.iso.datetime(),
  history:z.array(historyRow).min(1).max(4096),originals:z.array(originalRow).max(256),
  mappingAuthenticated:z.boolean(),mappingHeadDigest:digest.nullable(),policyHeadDigest:digest.nullable(),
  excludedDerivedState:z.tuple([z.literal('scan'),z.literal('resolve'),z.literal('decisions'),z.literal('region'),z.literal('preview-confirmation'),z.literal('publication'),z.literal('signatures')])});
const intentSchema=z.strictObject({schemaVersion:z.literal(1),clientToken:z.uuid(),operationId:z.uuid(),sourceWorkspaceId:z.uuid(),
  targetWorkspaceId:z.uuid(),sourceDigest:digest,targetParent:z.string().min(1).max(32767),targetParentIdentity:identity});
const encode=(value:unknown)=>Buffer.from(`${canonicalJson(value)}\n`);
const parse=(bytes:Buffer):unknown=>strictJson(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes));
export class MigrationPendingError extends WorkspaceError {
  readonly operationId:string;
  constructor(operationId:string,cause?:unknown){
    super(cause instanceof SidecarError&&cause.code==='SENSITIVE_VAULT_AUTH_FAILED'?'SENSITIVE_VAULT_AUTH_FAILED':'MIGRATION_INDETERMINATE');
    this.operationId=operationId;this.cause=cause;
  }
}
export interface MigrationDeps extends MigrationEngineDeps {
  store:WorkspaceStore;collectSecret?:(purpose:'migration-source'|'migration-target'|'migration-confirm',signal:AbortSignal)=>Promise<Buffer|null>;
  calculation?:typeof runMigrationCalculation;checkpoint?:(phase:string)=>Promise<void>;
}
function checked(signal:AbortSignal):void{if(signal.aborted)throw new SidecarError('CANCELLED');}
async function readProvenance(store:WorkspaceStore,workspaceId:string){
  const context=await store.storageContext(workspaceId),broker=new NativePathBroker();
  try{
    const check={anchor:context.caseRoot,anchorIdentity:context.case.rootIdentity},root=join(context.caseRoot,'04_审计与恢复/migration');
    if(!await exists(join(root,'provenance.json')))return null;
    const held=await broker.tryReadHeldFile(join(root,'provenance.json'),check);if(!held.present)throw new WorkspaceError('WORKSPACE_RECOVERY');
    const proof=provenanceSchema.parse(parse(held.data));
    if(proof.targetWorkspaceId!==workspaceId||proof.sourceWorkspaceId===workspaceId||proof.sourceSummary.sourceWorkspaceId!==proof.sourceWorkspaceId||
      proof.sourceSummary.sourceDigest!==proof.sourceDigest)throw new WorkspaceError('WORKSPACE_RECOVERY');
    for(const file of proof.history){
      const path=join(root,'history',proof.sourceWorkspaceId,file.domain,...file.relative.split('/'));
      const info=await broker.inspect(path,check);
      if(info.directory||!info.readonly||info.bytes!==file.bytes||await broker.hash(path,{...check,identity:info.identity,maxBytes:Math.max(1,file.bytes)})!==file.sha256)
        throw new WorkspaceError('WORKSPACE_RECOVERY');
    }
    return {proof,sha256:bytesDigest(held.data)};
  }finally{await broker.close();}
}
export async function inspectMigration(store:WorkspaceStore,workspaceId:string):Promise<MigrationView|null>{
  if(await store.storageFormat(workspaceId)==='legacy-v1')return withLegacyMigrationSource(store,workspaceId,async source=>{
    const root=join(store.internalRoot,'.migrations'),pendingOperations:NonNullable<MigrationView['pendingOperations']>=[];
    if(await exists(root)){
      const check={anchor:store.internalRoot,anchorIdentity:(await source.broker.inspect(store.internalRoot)).identity};
      for(const name of (await source.broker.listNames(root,check)).sort()){
        if(!z.uuid().safeParse(name).success)throw new WorkspaceError('WORKSPACE_RECOVERY');
        const intent=intentSchema.parse(parse(await source.broker.read(join(root,name,'intent.json'),check)));
        if(intent.clientToken!==name)throw new WorkspaceError('WORKSPACE_RECOVERY');
        if(intent.sourceWorkspaceId!==workspaceId)continue;
        if(pendingOperations.length>=64)throw new WorkspaceError('MIGRATION_LIMIT');
        let registered=false;
        try{const value=await readProvenance(store,intent.targetWorkspaceId);registered=!!value&&value.proof.operationId===intent.operationId;}
        catch{/* Kept for explicit reconciliation; inspection never registers or deletes it. */}
        pendingOperations.push({operationId:intent.operationId,targetWorkspaceId:intent.targetWorkspaceId,state:registered?'registered':'needs-reconcile'});
      }
    }return migrationViewSchema.parse({...source.view,pendingOperations});
  });
  return (await readProvenance(store,workspaceId))?.proof.sourceSummary??null;
}
function receiptOf(proof:z.infer<typeof provenanceSchema>,sha256:string){return migrationReceiptSchema.parse({operationId:proof.operationId,
  sourceWorkspaceId:proof.sourceWorkspaceId,targetWorkspaceId:proof.targetWorkspaceId,provenanceSha256:sha256,
  originals:proof.originals.length,historyFiles:proof.history.length,mappingAuthenticated:proof.mappingAuthenticated,requiresNewReview:true});}
/** Explicit sidecopy. No active review/publication state is adopted from history. */
export async function migrateLegacyWorkspace(deps:MigrationDeps,input:{workspaceId:string;clientToken:string;sourceDigest:string},
  publishParent:string,signal:AbortSignal){
  z.uuid().parse(input.workspaceId);z.uuid().parse(input.clientToken);digest.parse(input.sourceDigest);checked(signal);
  const parent=await plainDirectory(publishParent);assertDisjoint(deps.store.internalRoot,parent);
  const outcome=await withLegacyMigrationSource(deps.store,input.workspaceId,async source=>{
    if(source.view.sourceDigest!==input.sourceDigest)throw new WorkspaceError('MIGRATION_SOURCE_CHANGED');
    assertDisjoint(source.publishRoot,parent);
    const broker=source.broker,internal=deps.store.internalRoot,check={anchor:internal,anchorIdentity:(await broker.inspect(internal)).identity};
    const journalParent=join(internal,'.migrations');
    if(!await exists(journalParent))await broker.mkdir(journalParent,check);
    const journal=join(journalParent,input.clientToken);
    if(await exists(journal)){
      const raw=await broker.tryReadHeldFile(join(journal,'intent.json'),check);if(!raw.present)throw new WorkspaceError('WORKSPACE_RECOVERY');
      const intent=intentSchema.parse(parse(raw.data));
      if(intent.clientToken!==input.clientToken||intent.sourceWorkspaceId!==input.workspaceId||intent.sourceDigest!==input.sourceDigest||
        intent.targetParent!==parent||intent.targetParentIdentity!==(await broker.inspect(parent)).identity)throw new WorkspaceError('WORKSPACE_CONFLICT');
      try{
        const reading=await readProvenance(deps.store,intent.targetWorkspaceId);
        if(!reading||reading.proof.operationId!==intent.operationId||reading.proof.sourceDigest!==intent.sourceDigest)throw Error();
        return {targetWorkspaceId:intent.targetWorkspaceId,receipt:receiptOf(reading.proof,reading.sha256)};
      }catch(error){throw new MigrationPendingError(intent.operationId,error);}
    }
    let oldSecret:Buffer|null=null,newSecret:Buffer|null=null,confirm:Buffer|null=null;
    const collect=deps.collectSecret??((purpose,requestSignal)=>nativeSecretPrompt({signal:requestSignal,purpose}));
    try{
      if(source.mapping){
        oldSecret=await collect('migration-source',signal);checked(signal);if(!oldSecret?.length)throw new SidecarError('CANCELLED');
        newSecret=await collect('migration-target',signal);checked(signal);if(!newSecret?.length)throw new SidecarError('CANCELLED');
        confirm=await collect('migration-confirm',signal);checked(signal);
        if(!confirm||!confirm.equals(newSecret))throw new WorkspaceError('SENSITIVE_MIGRATION_INVALID');
        confirm.fill(0);confirm=null;
      }
      await source.verify();checked(signal);
      const intent=intentSchema.parse({schemaVersion:1,clientToken:input.clientToken,sourceDigest:input.sourceDigest,operationId:randomUUID(),sourceWorkspaceId:input.workspaceId,
        targetWorkspaceId:randomUUID(),targetParent:parent,targetParentIdentity:(await broker.inspect(parent)).identity});
      // The input workspaceId is a public request key, not part of the private journal shape.
      await broker.mkdir(journal,check);await broker.writeNew(join(journal,'intent.json'),encode(intent),check);
      try{
        const manifest=await createV2MigrationCandidate(broker,internal,parent,`${source.caseLabel.slice(0,70)}（迁移副本）`,deps.store.appVersion,
          intent.operationId,deps.checkpoint??(async()=>{}),intent.targetWorkspaceId);
        const target:V2StorageContext={caseRoot:join(internal,manifest.workspaceId),publishRoot:manifest.publishRoot,workspaceId:manifest.workspaceId,
          case:manifest.storage.case,publication:manifest.storage.publication};
        const targetCheck={anchor:target.caseRoot,anchorIdentity:target.case.rootIdentity},ownedDirs=new Set<string>([target.caseRoot]);
        const ensure=async(path:string):Promise<void>=>{
          if(ownedDirs.has(path))return;
          if(path===target.caseRoot||!path.startsWith(target.caseRoot+'\\'))throw new WorkspaceError('WORKSPACE_INVALID');
          await ensure(dirname(path));
          if(!await exists(path))await broker.mkdir(path,targetCheck);else await broker.inspect(path,targetCheck);
          ownedDirs.add(path);
        };
        const targetLeases:string[]=[];
        const writeProtected=async(path:string,bytes:Buffer)=>{
          const created=await broker.createHeldFile(path,bytes,targetCheck);
          // The creation handle also has WRITE/DELETE access; a second deny-write
          // reader cannot coexist with it on Windows. Authenticate only after
          // reopening the same identity and exact bytes as a readonly lease.
          await broker.releaseHeld(created.leaseId);
          targetLeases.push((await broker.holdFile(path,{...targetCheck,identity:created.identity,
            expectedBytes:created.bytes,expectedSha256:created.sha256})).leaseId);
        };
        const copy=async(file:LegacyMigrationSource['files'][number],destination:string)=>{
          checked(signal);await ensure(dirname(destination));
          const anchor=file.domain==='case'?source.caseRoot:file.domain==='publication'?source.publishRoot:dirname(source.publishRoot);
          const copied=await broker.copySourceNew(file.path,destination,{anchor,anchorIdentity:(await broker.inspect(anchor)).identity,
            identity:file.identity,destinationAnchor:target.caseRoot,destinationAnchorIdentity:target.case.rootIdentity,expectedSha256:file.sha256,maxBytes:Math.max(1,file.bytes)});
          if(copied.bytes!==file.bytes)throw new WorkspaceError('WORKSPACE_RECOVERY');
          const held=await broker.holdSourceFile(destination,{...targetCheck,identity:copied.identity,expectedBytes:file.bytes,expectedSha256:file.sha256});
          targetLeases.push(held.leaseId);
        };
        const history=source.files.filter(file=>!file.original),originals=source.files.filter(file=>file.original);
        for(const file of history)await copy(file,join(target.caseRoot,'04_审计与恢复/migration/history',source.workspaceId,file.domain,...file.relative.split('/')));
        for(const file of originals)await copy(file,join(target.caseRoot,...file.relative.split('/')));
        for(const old of source.receipts){
          const receipt={...old,workspaceId:target.workspaceId,appVersion:deps.store.appVersion,importedAt:new Date().toISOString()};
          const destination=join(target.caseRoot,'00_任务配置/imports',`${receipt.batchId}.json`);await ensure(dirname(destination));
          await writeProtected(destination,encode(receipt));
        }
        const salt=newSaltRecord(),saltBytes=Buffer.from(saltRecordText(salt));
        await writeProtected(join(target.caseRoot,...SALT_FILE_RELATIVE.split('/')),saltBytes);
        await writeProtected(join(target.caseRoot,...REVIEW_SALT_RELATIVE.split('/')),Buffer.from(reviewSaltText(newReviewSaltRecord())));
        await deps.checkpoint?.('migration:copied');checked(signal);
        let encrypted:MigrationEncrypted|null=null;
        const params=source.mapping?{oldCaseId:source.workspaceId,newCaseId:target.workspaceId,mode:'reencrypt' as const,
          envelopeBase64:encode(source.mapping.payload).toString('base64'),oldSaltRecordBase64:source.oldSalt!.toString('base64'),
          newSaltRecordBase64:saltBytes.toString('base64'),targetEnvelopeBase64:null}:null;
        const calculation=deps.calculation??runMigrationCalculation;
        if(params){
          const result=await calculation(deps,params,oldSecret!,newSecret!,signal);
          if(!('envelope' in result))throw new SidecarError('INVALID_RESPONSE');encrypted=result;
        }
        const targetLedgerFacts:Record<string,string>={};
        await withRegisteredCaseStorage(target,async engineBroker=>{
          for(const [action,payload,resultPayload] of [
            ...(source.policy?[['policy.set',source.policy.payload,{revision:1,policyDigest:bytesDigest(Buffer.from(canonicalJson(source.policy.payload)))}]]:[]),
            ...(encrypted?[['vault.seal',encrypted.envelope,encrypted.receipt]]:[]),
          ] as Array<['policy.set'|'vault.seal',Record<string,unknown>,Record<string,unknown>]>) {
            const result=await commitReplace(engineBroker,{caseRoot:target.caseRoot,workspaceId:target.workspaceId,action,token:randomUUID(),requestId:randomUUID(),
              requestDigest:bytesDigest(encode({operationId:intent.operationId,action})),body:async()=>({payload,resultPayload,
                inputDigest:bytesDigest(encode({sourceDigest:input.sourceDigest,action})),stableDigest:bytesDigest(encode(resultPayload))})});
            if(result.kind!=='committed')throw new WorkspaceError('WORKSPACE_RECOVERY');
          }
          for(const name of ['.idempotency.v2.jsonl','.idempotency.append.v2.jsonl']){
            const read=await broker.tryReadHeldFile(join(target.caseRoot,'04_审计与恢复/state-v2',name),targetCheck);
            if(!read.present)throw new WorkspaceError('WORKSPACE_RECOVERY');targetLeases.push(read.file.leaseId);targetLedgerFacts[name]=read.file.sha256;
          }
        });
        const generations=await CaseGenerationStore.open(broker,target.caseRoot,target.workspaceId,target.case.rootIdentity,target.case.formatSha256);
        const mappingHead=await generations.resolveHead('mapping'),policyHead=await generations.resolveHead('policy');
        const headDigests:Record<string,string>={mapping:mappingHead.headDigest,policy:policyHead.headDigest};
        for(const key of ['scan','resolve','region','preview-confirmation'] as const){const head=await generations.resolveHead(key);
          if(head.sequence!==0)throw new WorkspaceError('WORKSPACE_RECOVERY');headDigests[key]=head.headDigest;}
        if(source.policy){
          const actual=policyHead.bytes?verifyContainer(policyHead.bytes):null;
          if(policyHead.sequence!==1||!actual?.ok||canonicalJson(actual.container.payload)!==canonicalJson(source.policy.payload))throw new WorkspaceError('WORKSPACE_RECOVERY');
        }else if(policyHead.sequence!==0)throw new WorkspaceError('WORKSPACE_RECOVERY');
        if(!encrypted&&mappingHead.sequence!==0)throw new WorkspaceError('WORKSPACE_RECOVERY');
        if(encrypted&&mappingHead.sequence!==1)throw new WorkspaceError('WORKSPACE_RECOVERY');
        if(params&&encrypted)await withRegisteredCaseStorage(target,async engineBroker=>{
          const raw=await readCaseContainerBytes(engineBroker,target.caseRoot,'vault.seal');
          if(!raw||!mappingHead.bytes?.equals(raw))throw new WorkspaceError('WORKSPACE_RECOVERY');
          const stored=verifyContainer(raw);if(!stored.ok)throw new WorkspaceError('WORKSPACE_RECOVERY');
          const envelope=migrationEnvelopeSchema.parse(stored.container.payload);
          if(bytesDigest(encode(envelope))!==bytesDigest(encode(encrypted!.envelope)))throw new WorkspaceError('WORKSPACE_RECOVERY');
          const actualSalt=await broker.read(join(target.caseRoot,...SALT_FILE_RELATIVE.split('/')),targetCheck);
          await calculation(deps,{...params,mode:'verify',newSaltRecordBase64:actualSalt.toString('base64'),
            targetEnvelopeBase64:encode(envelope).toString('base64')},oldSecret!,newSecret!,signal);
        });
        oldSecret?.fill(0);newSecret?.fill(0);oldSecret=null;newSecret=null;
        const rows=source.files.map(({domain,relative,bytes,sha256})=>({domain,relative,bytes,sha256}));
        const proof=provenanceSchema.parse({schemaVersion:1,operationId:intent.operationId,sourceWorkspaceId:source.workspaceId,targetWorkspaceId:target.workspaceId,
          sourceDigest:source.view.sourceDigest,sourceSummary:source.view,createdAt:new Date().toISOString(),
          history:rows.filter((_,index)=>!source.files[index].original),originals:rows.filter((_,index)=>source.files[index].original),mappingAuthenticated:!!encrypted,
          mappingHeadDigest:encrypted?mappingHead.headDigest:null,policyHeadDigest:source.policy?policyHead.headDigest:null,
          excludedDerivedState:['scan','resolve','decisions','region','preview-confirmation','publication','signatures']});
        const provenance=encode(proof);if(provenance.length>1048576)throw new SidecarError('RESOURCE_LIMIT');
        const provenancePath=join(target.caseRoot,'04_审计与恢复/migration/provenance.json');await ensure(dirname(provenancePath));
        await writeProtected(provenancePath,provenance);
        await source.verify();await deps.checkpoint?.('migration:verified');checked(signal);
        const expected:CaseFenceSnapshot={heads:headDigests as Record<CaseResourceKey,string>,ledgerSha256:targetLedgerFacts['.idempotency.v2.jsonl'],appendSha256:targetLedgerFacts['.idempotency.append.v2.jsonl']};
        const fences=await beginCaseHeadFences(broker,target,expected);
        try{await deps.checkpoint?.('migration:reserved');checked(signal);
        await completeV2Migration(broker,target.caseRoot,manifest,{schemaVersion:1,workspaceId:target.workspaceId,operationId:intent.operationId,
          sourceWorkspaceId:source.workspaceId,provenanceSha256:bytesDigest(provenance),mappingHeadDigest:proof.mappingHeadDigest,policyHeadDigest:proof.policyHeadDigest,verified:true},
          [...source.files.map(file=>file.leaseId),...targetLeases,...fences.leases],()=>fences.close());
        }finally{await fences.close();}
        await deps.checkpoint?.('migration:registered');
        for(const lease of targetLeases)await broker.releaseHeld(lease);
        return {targetWorkspaceId:target.workspaceId,receipt:receiptOf(proof,bytesDigest(provenance))};
      }catch(error){throw new MigrationPendingError(intent.operationId,error);}
    }finally{oldSecret?.fill(0);newSecret?.fill(0);confirm?.fill(0);}
  });
  try{return {workspace:await deps.store.open(outcome.targetWorkspaceId),receipt:outcome.receipt};}
  catch(error){throw new MigrationPendingError(outcome.receipt.operationId,error);}
}

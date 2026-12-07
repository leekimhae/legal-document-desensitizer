import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { ACTIVATION_PROTOCOL, actionResource } from '../../shared/activation-contract.ts';
import { CASE_LEDGER_MAX_BYTES } from '../../shared/case-storage-limits.ts';
import { candidateBindingSchema } from './generation-recovery.ts';
import { ledgerRowSchema, buildRow, rowSelfDigest, IDEMPOTENCY_MAX_ROWS, type LedgerRow } from './idempotency-ledger.ts';
import { canonicalJson, verifyContainer, type CommitContainer } from './commit-container.ts';

const digest=z.string().regex(/^[0-9a-f]{64}$/);
const inlineResultMaxBytes=64*1024;
const referenceActions=new Set(['scan.run','resolve.run','resolve.decide']);
export const generationResultDigest=(canonical:string):string=>createHash('sha256').update(canonical).digest('hex');
export const generationLedgerRowSchema=ledgerRowSchema.extend({schemaVersion:z.literal(3),
  protocol:z.literal(ACTIVATION_PROTOCOL),commitKind:z.literal('replace'),binding:candidateBindingSchema,
  activationDigest:digest.nullable(),resultPayloadSha256:digest.optional(),
  startedAt:z.iso.datetime(),settledAt:z.iso.datetime().nullable()});
export type GenerationRow=z.infer<typeof generationLedgerRowSchema>;
export class GenerationLedgerError extends Error { readonly code='IDEMPOTENCY_LEDGER_INVALID';constructor(){super('IDEMPOTENCY_LEDGER_INVALID');} }
function invalid():never{throw new GenerationLedgerError();}
export function buildGenerationRow(input:Omit<GenerationRow,'rowSha256'>|GenerationRow):GenerationRow {
  return generationLedgerRowSchema.parse({...input,rowSha256:rowSelfDigest(input)});
}
export const serializeGenerationRow=(row:GenerationRow):string=>canonicalJson(row)+'\n';
export function legacyAdmissionRow(row:GenerationRow):LedgerRow {
  const {protocol:_protocol,binding:_binding,activationDigest:_activationDigest,resultPayloadSha256:_resultPayloadSha256,...legacy}=row;
  return buildRow({...legacy,schemaVersion:2});
}
const immutable=['token','workspaceId','action','operationId','requestDigest','inputDigest','preStateDigest','preStateBytes',
  'commitKind','intendedWriteBytes','intendedWriteDigest','requestId','startedAt','binding'] as const;
export function parseGenerationLedger(bytes:Buffer):GenerationRow[] {
  if(bytes.length===0)return [];
  if(bytes.length>CASE_LEDGER_MAX_BYTES||bytes[bytes.length-1]!==10)invalid();
  let text:string;try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}catch{invalid();}
  const lines=text.slice(0,-1).split('\n');if(lines.length>IDEMPOTENCY_MAX_ROWS)invalid();
  const rows:GenerationRow[]=[],pending=new Map<string,GenerationRow>(),settled=new Set<string>();
  for(const line of lines){let row:GenerationRow;
    try{row=generationLedgerRowSchema.parse(JSON.parse(line));}catch{invalid();}
    if(serializeGenerationRow(row)!==line+'\n'||row.rowSha256!==rowSelfDigest(row)||row.seq!==rows.length+1||
      row.workspaceId!==row.binding.workspaceId||row.binding.resourceKey!==actionResource(row.action)||
      row.requestDigest!==row.binding.requestDigest||row.operationId!==row.binding.operationId||
      row.intendedWriteDigest!==row.binding.objectSha256||row.intendedWriteBytes!==row.binding.objectBytes)invalid();
    if(row.resultPayloadSha256!==undefined&&(row.state!=='committed'||!referenceActions.has(row.action)||
      Object.keys(row.resultPayload).length!==0))invalid();
    if(row.state==='pending'){
      if(pending.has(row.operationId)||row.activationDigest!==null||row.settledAt!==null||row.artifactBytes!==null||row.artifactDigest!==null||
        row.stableDigest!==null||Object.keys(row.acceptedResult).length||Object.keys(row.resultPayload).length)invalid();
      pending.set(row.operationId,row);
    }else{
      const first=pending.get(row.operationId);
      if(!first||settled.has(row.operationId)||row.settledAt===null||immutable.some(key=>!isDeepStrictEqual(first[key],row[key]))||Object.keys(row.acceptedResult).length)invalid();
      if(row.state==='committed'){
        if(row.activationDigest===null||row.artifactDigest!==row.intendedWriteDigest||row.artifactBytes!==row.intendedWriteBytes||row.stableDigest===null)invalid();
      }else if(row.activationDigest!==null||row.artifactBytes!==null||row.artifactDigest!==null||row.stableDigest!==null||Object.keys(row.resultPayload).length)invalid();
      settled.add(row.operationId);
    }
    rows.push(row);
  }
  return rows;
}
export function settledGenerationRow(row:GenerationRow,seq:number,
  activation:{headDigest:string;bytes:Buffer;container?:CommitContainer}|null):GenerationRow {
  if(activation){
    const verified=activation.container?{ok:true as const,container:activation.container}:verifyContainer(activation.bytes);
    if(!verified.ok)invalid();
    const {resultPayload,stableDigest}=verified.container;
    // The activation already binds these bytes to this operation. Referencing
    // the checked original keeps large receipts out of the append-only ledger.
    const canonical=referenceActions.has(row.action)?canonicalJson(resultPayload):'';
    const result=Buffer.byteLength(canonical)>inlineResultMaxBytes
      ? {resultPayload:{},resultPayloadSha256:generationResultDigest(canonical)} : {resultPayload};
    return buildGenerationRow({...row,seq,state:'committed',activationDigest:activation.headDigest,
      artifactBytes:activation.bytes.length,artifactDigest:row.intendedWriteDigest,...result,
      stableDigest,settledAt:new Date().toISOString()});}
  return buildGenerationRow({...row,seq,state:'abandoned',settledAt:new Date().toISOString()});
}

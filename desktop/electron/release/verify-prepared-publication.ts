import {createHash} from 'node:crypto';
import { PUBLISH_MAX_FILE_BYTES } from '../../shared/publication-limits.ts';
import {join} from 'node:path';
import type {NativePathBroker} from '../paths/native-broker.ts';
import type {V2StorageContext} from '../workspace/v2-workspace.ts';
import type {ReleasePlanJobInput} from './release-plan-controller.ts';
import {verifiedReleasePlanReceipt} from './release-plan-controller.ts';
import {publishPlanReceiptSchema} from '../../shared/sidecar-contract.ts';
import {buildPublicationManifest,publicationManifestBytes} from './publication-manifest.ts';
import {verifyPublicationNames} from './publication-snapshot.ts';
import {SidecarError} from '../sidecar/supervisor.ts';
const sha=(body:Uint8Array)=>createHash('sha256').update(body).digest('hex');
/** The prepare answer is a byte plan, never activation evidence. Main binds
 * actual candidate facts to the independently computed, read-only plan. Native
 * repeats these facts from protected source handles when constructing output. */
export async function verifyPreparedPublication(broker:NativePathBroker,context:V2StorageContext,
  input:ReleasePlanJobInput,prepared:{jobId:string;candidate:{path:string;identity:string};receipt:unknown},planned:unknown){
  const receipt=publishPlanReceiptSchema.parse(planned),answer=publishPlanReceiptSchema.parse(prepared.receipt);
  const provenance=verifiedReleasePlanReceipt(input,receipt);
  if(JSON.stringify(answer)!==JSON.stringify(receipt)||input.workspaceId!==context.workspaceId||
    prepared.candidate.path!==join(context.caseRoot,'05_发布暂存','publication-candidates',prepared.jobId))
    throw new SidecarError('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
  const check={anchor:context.caseRoot,anchorIdentity:context.case.rootIdentity};
  const info=await broker.inspect(prepared.candidate.path,{...check,identity:prepared.candidate.identity});
  if(!info.directory)throw new SidecarError('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
  const entries=[...input.safeText.files.map(file=>({path:file.name,byteSize:file.bytes,digest:file.sha256})),
    ...input.safePages.map(page=>({path:`assets/${page.sha256}.png`,byteSize:page.bytes,digest:page.sha256}))];
  const indexPath=join(prepared.candidate.path,'案件材料索引.md'),indexInfo=await broker.inspect(indexPath,check);
  const indexDigest=await broker.hash(indexPath,{...check,identity:indexInfo.identity,maxBytes:PUBLISH_MAX_FILE_BYTES});
  const index=await broker.holdFile(indexPath,{...check,identity:indexInfo.identity,expectedBytes:indexInfo.bytes,expectedSha256:indexDigest});
  try{if(index.bytes!==receipt.indexBytes)throw new SidecarError('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
    entries.push({path:'案件材料索引.md',byteSize:index.bytes,digest:index.sha256});
    await verifyPublicationNames(broker,prepared.candidate.path,entries.map(entry=>entry.path),check);
    for(const entry of entries){const path=join(prepared.candidate.path,entry.path),fact=await broker.inspect(path,check);
      const held=await broker.holdFile(path,{...check,identity:fact.identity,expectedBytes:entry.byteSize,expectedSha256:entry.digest});
      try{if(held.bytes!==entry.byteSize||held.sha256!==entry.digest)throw new SidecarError('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');}
      finally{await broker.releaseHeld(held.leaseId);}}
    const manifest=buildPublicationManifest({workspaceId:context.workspaceId,epochId:context.publication.epochId,
      releaseId:input.releaseId,entries,provenance});
    if(manifest.contentDigest!==receipt.candidateContentDigest||sha(publicationManifestBytes(manifest))!==receipt.manifestDigest)
      throw new SidecarError('SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
    return manifest;
  }finally{await broker.releaseHeld(index.leaseId);}
}

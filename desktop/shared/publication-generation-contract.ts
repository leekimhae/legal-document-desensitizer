import { z } from 'zod';
import { releaseManifestSchema, ATOMIC_RELEASE_VERSION, publishReleaseIdRefusal,
  PUBLISH_MAX_ENTRIES } from './atomic-release-contract.ts';
import { uuidSchema } from './ipc-contract.ts';

const digest=z.string().regex(/^[0-9a-f]{64}$/u);
export const PUBLICATION_V2='wb05-publication-v2';
export const publicationManifestSchema=z.strictObject({
  ...releaseManifestSchema.shape,schemaVersion:z.literal(2),releaseVersion:z.literal(PUBLICATION_V2),
  workspaceId:uuidSchema,epochId:uuidSchema,
  releaseId:z.string().refine(value=>publishReleaseIdRefusal(value)===null),
  entries:releaseManifestSchema.shape.entries.max(PUBLISH_MAX_ENTRIES),
  provenance:z.strictObject({sourcePlanDigest:digest,indexDigest:digest,reportDigest:digest}),
}).superRefine((manifest,context)=>{
  const {workspaceId:_workspace,epochId:_epoch,...legacy}=manifest;
  const checked=releaseManifestSchema.safeParse({...legacy,schemaVersion:1,releaseVersion:ATOMIC_RELEASE_VERSION});
  if(!checked.success)for(const issue of checked.error.issues)context.addIssue({code:'custom',path:issue.path,message:'Invalid publication material manifest'});
  const aliases=new Set<string>();for(const entry of manifest.entries){
    const folded=entry.path.replace(/[A-Z]/gu,char=>char.toLowerCase());
    if(aliases.has(folded))context.addIssue({code:'custom',path:['entries'],message:'Duplicate Windows material alias'});aliases.add(folded);
  }
  // Existing index/report provenance hashes describe validated semantic records.
  // Actual bytes are independently bound by the exact material entry digests.
});
export type PublicationManifest=z.infer<typeof publicationManifestSchema>;

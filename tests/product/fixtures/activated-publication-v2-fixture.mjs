import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {publicationV2Fixture,sha} from './publication-v2-fixture.mjs';
import {PublicationGenerationStore} from '../../../desktop/electron/release/publication-generation-store.ts';
import {buildPublicationManifest,publicationManifestBytes} from '../../../desktop/electron/release/publication-manifest.ts';
export async function activatedPublicationV2Fixture(t,options={}){
 const f=await publicationV2Fixture(t,options),context=f.context.storage,source=join(context.caseRoot,'05_发布暂存','access-source');
 await mkdir(join(source,'documents'),{recursive:true});
 for(const file of f.input.safeText.files)await writeFile(join(source,file.name),await readFile(join(f.input.safeText.packagePath,file.name)));
 await writeFile(join(source,'案件材料索引.md'),'abc');
 const manifest=buildPublicationManifest({workspaceId:context.workspaceId,epochId:context.publication.epochId,releaseId:f.input.releaseId,
  entries:[...f.input.safeText.files.map(file=>({path:file.name,byteSize:file.bytes,digest:file.sha256})),{path:'案件材料索引.md',byteSize:3,digest:sha('abc')}],
  provenance:{sourcePlanDigest:sha('plan'),indexDigest:sha('index'),reportDigest:f.input.safeText.reportDigest}});
 const publication=await PublicationGenerationStore.open(f.broker,context),empty=await publication.resolveHead();
 await publication.commit(empty.leaseId,{sourceRoot:source,manifest,operationId:randomUUID(),tokenDigest:sha('pub'),requestDigest:sha('pub')});
 const head=await publication.resolveHead();await publication.releaseHead(head.leaseId);
 return {...f,context,source,manifest,publication,head,releaseId:manifest.releaseId,manifestSha256:sha(publicationManifestBytes(manifest)),
  documentPath:f.input.safeText.files[0].name,versionPath:join(context.publishRoot,'versions',manifest.releaseId)};
}

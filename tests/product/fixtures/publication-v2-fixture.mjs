import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {WorkspaceStore} from '../../../desktop/electron/workspace/workspace-store.ts';
import {NativePathBroker} from '../../../desktop/electron/paths/native-broker.ts';
export const sha=b=>createHash('sha256').update(b).digest('hex');
export async function publicationV2Fixture(t,options={}){
 const root=await mkdtemp(options.rootPrefix??join(tmpdir(),'wb05-prepare-job-')),internal=join(root,'internal'),external=join(root,'external');
 await mkdir(internal);await mkdir(external);const store=new WorkspaceStore(internal,'0.1.0'),created=await store.createV2(external,'合成发布准备');
 const context=await store.businessContext(created.workspaceId),broker=new NativePathBroker();
 const cleanup=[];
 t.after(async()=>{try{for(const callback of cleanup.reverse())await callback();}finally{await broker.close();await rm(root,{recursive:true,force:true});}});
 const releaseId=randomUUID(),documentId=randomUUID(),job=join(context.caseRoot,'02_解析中间产物',randomUUID()),packagePath=join(job,'publish-safe-text');
 const script=String.raw`import sys
from pathlib import Path
sys.path.insert(0,str(Path.cwd()))
from desensitizer_core.publish import safe_markdown,agent_index
package,release_id,document_id=sys.argv[1:]
value=safe_markdown.sanitize_with_text([{'documentId':document_id,'markdown':'# synthetic safe text\n'}],release_id)
root=Path(package)
(root/'documents').mkdir(parents=True)
(root/'documents'/(document_id+'.md')).write_bytes(value['documents'][0]['markdown'].encode('utf-8'))
(root/'safety-report.json').write_bytes(agent_index._encode_document(value['report']))`;
 const seeded=spawnSync(resolve('.runtime/python/python.exe'),['-X','utf8','-B','-c',script,packagePath,releaseId,documentId],
  {cwd:resolve('python-core'),encoding:'utf8',windowsHide:true,timeout:30000});assert.equal(seeded.status,0,seeded.stderr);
 const files=[];for(const name of [`documents/${documentId}.md`,'safety-report.json']){
  const path=join(packagePath,name),body=await readFile(path);files.push({name,bytes:body.length,sha256:sha(body),identity:(await broker.inspect(path)).identity});}
 const safeText={packagePath,packageIdentity:(await broker.inspect(packagePath)).identity,jobIdentity:(await broker.inspect(job)).identity,
  documentDirectoryIdentity:(await broker.inspect(join(packagePath,'documents'))).identity,releaseId,contextDigest:sha('context'),
  reportDigest:JSON.parse(await readFile(join(packagePath,'safety-report.json'),'utf8')).reportDigest,files};
 const body=Buffer.from('89504e470d0a1a0a','hex'),digest=sha(body),pages=join(context.caseRoot,'05_发布暂存','regions','pages');
 await mkdir(pages,{recursive:true});await writeFile(join(pages,digest+'.png'),body);
 const input={workspaceId:created.workspaceId,releaseId,safeText,safePages:[{sha256:digest,bytes:body.length,
  identity:(await broker.inspect(join(pages,digest+'.png'))).identity}],
  publicationBinding:{workspaceId:created.workspaceId,epochId:context.storage.publication.epochId}};
 return {root,store,context,broker,input,addCleanup:callback=>cleanup.push(callback),deps:{store,installRoot:resolve('.'),recoveryRoot:join(root,'recovery')}};
}

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
export function decodeRender(input,destination){
 const raw=fs.readFileSync(input),capture=JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,''));
 assert.equal(capture.status,'CAPTURED_ORIGINAL_RENDER_BYTES',JSON.stringify(capture.errors));
 assert.equal(capture.productExecuted,false);assert.equal(capture.sourceModified,false);
 assert.deepEqual(capture.safePages.map(p=>p.page).sort(),[1,2]);
 const files=capture.safePages.map(page=>{
  assert.equal(page.documentId,capture.scanMaterialId);
  const source=capture.sources[page.sourceKey];assert(source);assert.equal(source.stable,true);
  const bytes=Buffer.from(source.base64,'base64');assert.equal(bytes.length,source.bytes);assert.equal(sha(bytes),source.sha256);assert.equal(source.sha256,page.sha256);
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(bytes.readUInt32BE(16),page.width);assert.equal(bytes.readUInt32BE(20),page.height);
  return {page:page.page,filename:`page-${page.page}.png`,bytes,data:{...page,bytes:bytes.length,sha256:sha(bytes)}};
 });
 // Fresh destination, fixed filenames and original bytes only; no image transform.
 fs.mkdirSync(destination);
 for(const file of files)fs.writeFileSync(path.join(destination,file.filename),file.bytes,{flag:'wx'});
 const metadata={sourceExport:path.resolve(input),sourceExportSha256:sha(raw),workspaceId:capture.workspaceId,scanMaterialId:capture.scanMaterialId,renderMetadata:capture.renderMetadata,renderFreshness:capture.renderFreshness,pages:files.map(f=>({...f.data,filename:f.filename})),originalSources:Object.entries(capture.sources).map(([key,s])=>({key,path:s.path,bytes:s.bytes,sha256:s.sha256,stable:s.stable})),limits:capture.limits};
 fs.writeFileSync(path.join(destination,'metadata.json'),JSON.stringify(metadata,null,2)+'\n',{flag:'wx'});
 return {destination:path.resolve(destination),workspaceId:capture.workspaceId,pages:metadata.pages,renderMetadata:metadata.renderMetadata,sourceExportSha256:metadata.sourceExportSha256};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(!process.argv[2]||!process.argv[3])throw Error('USAGE: node decode-render.mjs <fetched-export.json> <fresh-output-directory>');
 console.log(JSON.stringify(decodeRender(process.argv[2],process.argv[3])));
}

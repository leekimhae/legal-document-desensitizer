import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {PUBLISH_MAX_ENTRIES,PUBLISH_MAX_FILE_BYTES} from '../../desktop/shared/publication-limits.ts';
import {canonicalBytes} from '../../desktop/shared/activation-contract.ts';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const api=()=>import('../../desktop/electron/release/publication-manifest.ts');
const data=()=>({workspaceId:randomUUID(),epochId:randomUUID(),releaseId:randomUUID(),
 entries:[{path:'safety-report.json',byteSize:2,digest:sha('{}')},
  {path:'案件材料索引.md',byteSize:3,digest:sha('abc')}],
 provenance:{sourcePlanDigest:'a'.repeat(64),indexDigest:sha('abc'),reportDigest:sha('{}')}});

test('WB05 publication v2 manifest binds epoch/workspace/plan and canonical exact material entries',async()=>{
 const {buildPublicationManifest,publicationManifestBytes,parsePublicationManifest}=await api(),input=data();
 const manifest=buildPublicationManifest(input),raw=publicationManifestBytes(manifest);
 assert.equal(manifest.schemaVersion,2);assert.equal(manifest.releaseVersion,'wb05-publication-v2');
 assert.equal(manifest.workspaceId,input.workspaceId);assert.equal(manifest.epochId,input.epochId);
 assert.deepEqual(manifest.counts,{entryCount:2,byteCount:5});
 assert.equal(manifest.contentDigest,sha(canonicalBytes(input.entries)));
 assert.deepEqual(raw,canonicalBytes(manifest));assert.deepEqual(parsePublicationManifest(raw),manifest);
});

test('WB05 publication manifest rejects unbound provenance, duplicate aliases, traversal and inconsistent bytes',async()=>{
 const {buildPublicationManifest,publicationManifestBytes,parsePublicationManifest}=await api(),input=data();
 const manifest=buildPublicationManifest(input);
 for(const bad of [
  {...manifest,workspaceId:undefined},{...manifest,epochId:'not-an-epoch'},
  {...manifest,provenance:{...manifest.provenance,sourcePlanDigest:null}},
  {...manifest,contentDigest:'b'.repeat(64)},
  {...manifest,counts:{entryCount:2,byteCount:6}},
  {...manifest,entries:[...manifest.entries,manifest.entries[0]]},
  {...manifest,entries:manifest.entries.map((entry,i)=>i===0?{...entry,path:'../outside.json'}:entry)},
  {...manifest,entries:manifest.entries.map((entry,i)=>i===0?{...entry,byteSize:PUBLISH_MAX_FILE_BYTES+1}:entry)},
  {...manifest,extra:true}
 ])assert.throws(()=>publicationManifestBytes(bad));
 for(const raw of [Buffer.from(JSON.stringify(manifest)),Buffer.concat([Buffer.from(publicationManifestBytes(manifest)),Buffer.from('\n')]),
  Buffer.from('{"schemaVersion":2,"schemaVersion":2}')])assert.throws(()=>parsePublicationManifest(raw));
});

test('WB05 publication manifest preserves scalar path order and refuses above the material capacity',async()=>{
 const {buildPublicationManifest}=await api(),input=data();
 const extras=Array.from({length:PUBLISH_MAX_ENTRIES-2},(_,i)=>({path:`assets/item-${String(i).padStart(4,'0')}.png`,byteSize:1048576,digest:'0'.repeat(64)}));
 const manifest=buildPublicationManifest({...input,entries:[...extras,...input.entries]});assert.equal(manifest.entries.length,PUBLISH_MAX_ENTRIES);
 assert.throws(()=>buildPublicationManifest({...input,entries:[...manifest.entries,{path:'assets/extra.png',byteSize:1,digest:'0'.repeat(64)}]}));
 assert.throws(()=>buildPublicationManifest({...input,entries:[...input.entries,{path:'SAFETY-REPORT.JSON',byteSize:2,digest:sha('{}')}]}));
});

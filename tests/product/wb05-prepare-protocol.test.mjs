import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {sidecarRequestSchema,publishEngineResultSchema} from '../../desktop/shared/sidecar-contract.ts';
import {SidecarConversation} from '../../desktop/electron/ipc/sidecar-codec.ts';
const digest='a'.repeat(64),identity='00000001:0000000000000001';
const frame={protocolVersion:1,type:'request',requestId:randomUUID(),jobId:randomUUID(),caseId:randomUUID(),
  method:'publish.prepare',timeoutMs:120000,params:{releaseId:randomUUID(),sourcePlanDigest:digest,indexDigest:digest,
    reportDigest:digest,safePages:[],safeText:{packagePath:`C:\\case\\02_解析中间产物\\${randomUUID()}\\publish-safe-text`,packageIdentity:identity,
      contextDigest:digest,files:[{name:`documents/${randomUUID()}.md`,bytes:1,sha256:digest,identity},
        {name:'safety-report.json',bytes:2,sha256:digest,identity}]},
    candidate:{path:'C:\\case\\private-candidate',identity},publicationBinding:{workspaceId:'',epochId:randomUUID()}}};
frame.params.publicationBinding.workspaceId=frame.caseId;
frame.params.candidate.files=[...frame.params.safeText.files.map(file=>({name:file.name,identity})),{name:'案件材料索引.md',identity}];
test('WB05 prepare protocol binds workspace/epoch and has no publication root',()=>{
  assert.deepEqual(sidecarRequestSchema.parse(frame),frame);
  for(const extra of [{rootPath:'C:\\external'}, {current:{}},{manifest:{}}])
    assert.equal(sidecarRequestSchema.safeParse({...frame,params:{...frame.params,...extra}}).success,false);
  assert.equal(sidecarRequestSchema.safeParse({...frame,params:{...frame.params,
    publicationBinding:{...frame.params.publicationBinding,workspaceId:randomUUID()}}}).success,false);
});
test('WB05 prepare receipt cannot claim an activated release',()=>{
  const receipt={releaseId:frame.params.releaseId,sourcePlanDigest:digest,indexDigest:digest,reportDigest:digest,
    candidateContentDigest:digest,manifestDigest:digest,materialByteSizes:[1],reportBytes:2,indexBytes:3};
  const answer={engine:'publish',state:'complete',operation:'prepare',receipt,productionReady:false};
  assert.deepEqual(publishEngineResultSchema.parse(answer),answer);
  assert.equal(publishEngineResultSchema.safeParse({...answer,receipt:{...receipt,current:{releaseId:frame.params.releaseId,
    manifestSha256:digest}}}).success,false);
  const conversation=new SidecarConversation(frame);
  for(const [sequence,stage,percent] of [[1,'starting',0],[2,'checking',50],[3,'complete',100]])
    assert.equal(conversation.accept({protocolVersion:1,type:'progress',requestId:frame.requestId,jobId:frame.jobId,
      caseId:frame.caseId,sequence,stage,percent})?.type,'progress');
});
test('WB05 read-only plan optionally carries the same strict publication binding',()=>{
  const {safeText,safePages,releaseId,publicationBinding}=frame.params;
  const plan={...frame,method:'publish.plan',params:{safeText,safePages,releaseId,publicationBinding}};
  assert.deepEqual(sidecarRequestSchema.parse(plan),plan);
  assert.equal(sidecarRequestSchema.safeParse({...plan,params:{...plan.params,publicationBinding:{...publicationBinding,head:'x'}}}).success,false);
});

test('WB05 prepare requires the complete Main-owned output identity set',()=>{
 const {files,...candidate}=frame.params.candidate;
 for(const value of [candidate,{...candidate,files:files.slice(1)},{...candidate,files:[...files,files[0]]},
  {...candidate,files:files.map((file,i)=>i?file:{...file,name:'manifest.json'})}])
  assert.equal(sidecarRequestSchema.safeParse({...frame,params:{...frame.params,candidate:value}}).success,false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const releaseId='94c448ee-a165-42e9-a449-268ace3c0520';
const id='3b5d05ee-a5e1-46be-a7f7-ce7f0b08c19c';
const prefix=`versions/${releaseId}/`;
const approved=(relativePath=prefix+`documents/${id}.md`, extra={})=>({relativePath,kind:'document',mediaType:'text/markdown',classification:'deidentified',origin:'redaction-pipeline',review:'approved',sensitiveScan:'passed',metadataScan:'passed',linkScan:'passed',linkType:'none',bytes:32,sha256:'a'.repeat(64),...extra});
function candidate(){return {schemaVersion:1,policyVersion:1,releaseId,artifacts:[
  approved('AGENTS.md',{kind:'instructions',classification:'public-control',origin:'main-generated'}),
  approved('current.json',{kind:'pointer',mediaType:'application/json',classification:'public-control',origin:'main-generated'}),
  approved(prefix+'manifest.json',{kind:'manifest',mediaType:'application/json',classification:'public-control',origin:'main-generated'}),
  approved(prefix+'safety-report.json',{kind:'safety-report',mediaType:'application/json',classification:'public-control',origin:'main-generated'}),
  approved(prefix+'案件材料索引.md',{kind:'index',origin:'main-generated'}),approved(),
]};}

test('policy accepts only fixed, reviewed public artifacts and approved sanitized images',async()=>{
  const {evaluateAgentArtifact,validateAgentPublicationPlan}=await import('../../desktop/shared/agent-policy.ts');
  for(const artifact of candidate().artifacts)assert.equal(evaluateAgentArtifact(artifact).allowed,true);
  assert.equal(evaluateAgentArtifact(approved(prefix+`tables/${id}.json`,{kind:'table',mediaType:'application/json'})).allowed,true);
  for(const [extension,mediaType]of [['png','image/png'],['jpg','image/jpeg']]){
    const asset=approved(prefix+`assets/${id}.${extension}`,{kind:'image',mediaType,imageApproval:'approved'});
    assert.equal(evaluateAgentArtifact(asset).allowed,true);
    delete asset.imageApproval;assert.equal(evaluateAgentArtifact(asset).allowed,false);
  }
  const input=candidate(),plan=validateAgentPublicationPlan(input);input.artifacts[0].relativePath='changed';
  assert.equal(plan.artifacts[0].relativePath,'AGENTS.md');assert.ok(Object.isFrozen(plan.artifacts));
});

test('published safe PNG digest names are eligible without widening image paths',async()=>{
  const {classifyAgentPath,evaluateAgentArtifact}=await import('../../desktop/shared/agent-policy.ts');
  const digest='a'.repeat(64);
  const path=prefix+`assets/${digest}.png`;
  assert.equal(classifyAgentPath(path)?.id,'png');
  assert.equal(evaluateAgentArtifact(approved(path,{kind:'image',mediaType:'image/png',
    imageApproval:'approved',sha256:digest})).allowed,true);
  for(const bad of [digest.toUpperCase(),digest.slice(1),digest+'0',`${digest}.exe`])
    assert.equal(classifyAgentPath(prefix+`assets/${bad}.png`),null,bad);
});

test('private classes, unknown properties and missing approval never become eligible by renaming',async()=>{
  const {evaluateAgentArtifact}=await import('../../desktop/shared/agent-policy.ts');
  for(const patch of [{classification:'raw'},{classification:'ocr'},{classification:'mapping'},{classification:'secret'},
    {review:'pending'},{sensitiveScan:'failed'},{metadataScan:'pending'},{linkScan:'failed'},
    {linkType:'symlink'},{linkType:'hardlink'},{sourcePath:'C:/private/source.txt'},{mapping:{real:'name'}},
    {origin:'original-copy'},{mediaType:'application/pdf'},{sha256:'bad'},{sha256:'a'.repeat(64)+'\n'},{bytes:0},{bytes:2**30},{kind:'unknown'}]){
    const result=evaluateAgentArtifact(approved(undefined,patch));assert.equal(result.allowed,false,JSON.stringify(patch));
    assert.doesNotMatch(JSON.stringify(result),/private|source\.txt|real/);
  }
});

test('paths deny traversal, encoded aliases, unknown control files and private filenames',async()=>{
  const {classifyAgentPath}=await import('../../desktop/shared/agent-policy.ts');
  for(const path of ['../AGENTS.md','/AGENTS.md','C:/AGENTS.md','AGENTS.md:stream','agents.md','AGENTS.md ',
    'current.json.next','%2e%2e/current.json','versions/'+releaseId+'/../manifest.json',prefix+'documents/原始合同.md',
    prefix+'documents/mapping.json',prefix+'documents/'+id+'.pdf',prefix+'documents/'+id+'.docx',
    prefix+'documents/'+id+'.md.exe',prefix+'assets/'+id+'.svg',prefix+'documents/'+id+'.MD',
    prefix+'documents\\'+id+'.md',prefix+'documents/'+id+'.md/secret',prefix+'AGENTS.md',prefix+'logs.json',
    'versions/not-a-uuid/manifest.json',prefix+'assets/'+id+'.png\0'])assert.equal(classifyAgentPath(path),null,path);
});

test('plans require one release, mandatory control files, unique targets and bounded declarations',async()=>{
  const {validateAgentPublicationPlan}=await import('../../desktop/shared/agent-policy.ts');
  for(const mutate of [p=>{p.policyVersion=2;},p=>{p.schemaVersion=2;},p=>{p.artifacts.pop();},
    p=>{p.artifacts.shift();},p=>{p.artifacts.push({...p.artifacts[5]});},
    p=>{p.artifacts[5].relativePath=p.artifacts[5].relativePath.replace(releaseId,randomUUID());},
    p=>{p.internalRoot='private';},p=>{p.artifacts[0].classification='deidentified';},
    p=>{p.artifacts[5].review='pending';},p=>{p.artifacts=Array(1025).fill(p.artifacts[5]);}]){
    const plan=candidate();mutate(plan);assert.throws(()=>validateAgentPublicationPlan(plan),{name:'AgentPolicyError'});
  }
});

test('Agent reads are limited to root control files and the current release',async()=>{
  const {isAgentReadPathAllowed,agentPointerSchema}=await import('../../desktop/shared/agent-policy.ts');
  const pointer={schemaVersion:1,releaseId,manifestSha256:'b'.repeat(64)};
  assert.equal(agentPointerSchema.safeParse(pointer).success,true);
  assert.equal(agentPointerSchema.safeParse({...pointer,releaseId:releaseId+'\n'}).success,false);
  assert.equal(agentPointerSchema.safeParse({...pointer,releaseId:null}).success,false);
  assert.equal(isAgentReadPathAllowed('current.json',null),true);assert.equal(isAgentReadPathAllowed('AGENTS.md',null),true);
  assert.equal(isAgentReadPathAllowed(prefix+`documents/${id}.md`,releaseId),true);
  assert.equal(isAgentReadPathAllowed(prefix+`documents/${id}.md`,randomUUID()),false);
  assert.equal(isAgentReadPathAllowed(prefix+'manifest.json',null),false);
});

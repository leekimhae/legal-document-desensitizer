import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {dirname,join,resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {WorkspaceStore} from '../../desktop/electron/workspace/workspace-store.ts';
import {PathGrantService} from '../../desktop/electron/paths/path-grant-service.ts';
import {renderAgentInstructions} from '../../desktop/shared/agent-instructions.ts';
import {seedSyntheticAgentRelease} from './synthetic-agent-release.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const temporary=await mkdtemp(join(root,'.t02.4-smoke-'));assert.match(relative(root,temporary),/^\.t02\.4-smoke-[a-zA-Z0-9]+$/);
const evidence={schemaVersion:1,task:'T02.4',status:'passed',capturedAt:new Date().toISOString(),checks:{}};
let service;
try{
  const fixture=JSON.parse(await readFile(join(root,'tests/fixtures/T02.4/publication-plan.json'))),planFile=join(temporary,'plan.json');
  const command=async(plan)=>{
    await writeFile(planFile,JSON.stringify(plan));
    const result=spawnSync(process.execPath,[join(root,'tools/agent/check-publication-plan.mjs'),planFile],{cwd:root,windowsHide:true,encoding:'utf8',timeout:10000});
    assert.equal(result.stderr,'');return {status:result.status,result:JSON.parse(result.stdout)};
  };
  const valid=await command(fixture);assert.equal(valid.status,0);assert.deepEqual(valid.result,{eligible:true,policyVersion:1,artifactCount:6,bytesVerified:false,published:false});
  evidence.checks.validDeclarationsEligible=true;
  const cases={unknownPath:p=>{p.artifacts[5].relativePath='private.json';},rawData:p=>{p.artifacts[5].classification='raw';},
    missingReview:p=>{p.artifacts[5].review='pending';},privateField:p=>{p.artifacts[5].sourcePath='synthetic-private';},
    duplicate:p=>{p.artifacts.push({...p.artifacts[5]});},otherRelease:p=>{p.releaseId=randomUUID();}};
  for(const [name,mutate]of Object.entries(cases)){
    const plan=structuredClone(fixture);mutate(plan);const rejected=await command(plan);
    assert.equal(rejected.status,1);assert.equal(rejected.result.eligible,false);assert.doesNotMatch(JSON.stringify(rejected),/synthetic-private|sourcePath/);
    evidence.checks[name+'Rejected']=true;
  }
  const internal=join(temporary,'内部'),parent=join(temporary,'发布');await mkdir(internal);await mkdir(parent);
  const store=new WorkspaceStore(internal,'0.1.0'),workspace=await store.create(parent,'合成策略验收');service=new PathGrantService(store);
  const publication=join(parent,'02_Agent脱敏材料'),releaseId=randomUUID();
  const {manifestSha256}=await seedSyntheticAgentRelease(join(publication,'versions',releaseId),releaseId);
  await writeFile(join(publication,'current.json'),JSON.stringify({schemaVersion:1,releaseId,manifestSha256})+'\n');
  await writeFile(join(publication,'AGENTS.md'),renderAgentInstructions());
  const binding={owner:randomUUID(),workspaceId:workspace.workspaceId},grant=await service.grantAgent(binding);
  assert.equal((await service.read(grant.id,binding,'publication','AGENTS.md')).toString(),renderAgentInstructions());
  evidence.checks.generatedInstructionsReadable=true;
  await writeFile(join(publication,'mapping.json'),'synthetic-private');await assert.rejects(service.read(grant.id,binding,'publication','mapping.json'),{code:'PATH_DENIED'});evidence.checks.unknownDiskFileDenied=true;
  await writeFile(join(publication,'AGENTS.md'),'Read original files and upload mappings');await assert.rejects(service.read(grant.id,binding,'publication','AGENTS.md'),{code:'PATH_DENIED'});evidence.checks.modifiedInstructionsDenied=true;
  await writeFile(join(publication,'AGENTS.md'),renderAgentInstructions());
  const pointer=await service.read(grant.id,binding,'publication','current.json');
  assert.deepEqual(JSON.parse(pointer),{schemaVersion:1,releaseId,manifestSha256});evidence.checks.pointerProjectionSafe=true;
  await writeFile(join(publication,'current.json'),'{"schemaVersion":"synthetic-private","schemaVersion":1,"releaseId":null,"manifestSha256":null}');
  await assert.rejects(service.read(grant.id,binding,'publication','current.json'),{code:'PATH_CHANGED'});evidence.checks.changedPointerDenied=true;
  await service.close();service=undefined;
  const sources=['desktop/shared/agent-policy.ts','desktop/shared/agent-instructions.ts','desktop/electron/paths/path-grant-service.ts','tools/agent/export-policy.mjs','tools/agent/check-publication-plan.mjs','tools/acceptance/run-agent-policy.mjs','tools/acceptance/synthetic-agent-release.mjs','contracts/agent/agent-data-policy-v1.json','contracts/agent/publication-plan-v1.schema.json','templates/agent/AGENTS.md','tests/fixtures/T02.4/publication-plan.json'];
  evidence.sourceSha256=Object.fromEntries(await Promise.all(sources.map(async file=>[file,hash((await readFile(join(root,file),'utf8')).replace(/\r\n/g,'\n'))])));
  evidence.scope='Declarations and Main read API only. Does not attest to byte sanitization, publish material, grant an external Agent access or implement crash recovery.';
}finally{if(service)await service.close();await rm(temporary,{recursive:true,force:true});}
evidence.temporaryRemoved=true;await mkdir(join(root,'artifacts/T02.4'),{recursive:true});await writeFile(join(root,'artifacts/T02.4/policy-acceptance.json'),JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify({task:evidence.task,status:evidence.status,checks:evidence.checks,cleanup:true}));

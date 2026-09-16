import {open} from 'node:fs/promises';
import {AgentPolicyError,validateAgentPublicationPlan} from '../../desktop/shared/agent-policy.ts';

// This developer/Main boundary consumes declarations only. It never opens paths
// named inside the plan, writes a publication or grants an Agent access.
let handle;
try{
  if(process.argv.length!==3)throw new AgentPolicyError('AGENT_POLICY_SCHEMA');
  handle=await open(process.argv[2],'r');const stat=await handle.stat();
  if(!stat.isFile()||stat.size>1024*1024)throw new AgentPolicyError('AGENT_POLICY_LIMIT');
  const buffer=Buffer.alloc(1024*1024+1);let offset=0;
  while(offset<buffer.length){const {bytesRead}=await handle.read(buffer,offset,buffer.length-offset,null);if(!bytesRead)break;offset+=bytesRead;}
  if(offset>1024*1024)throw new AgentPolicyError('AGENT_POLICY_LIMIT');
  const raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,offset)));
  const plan=validateAgentPublicationPlan(raw);
  console.log(JSON.stringify({eligible:true,policyVersion:1,artifactCount:plan.artifacts.length,bytesVerified:false,published:false}));
}catch(error){console.log(JSON.stringify({eligible:false,code:error instanceof AgentPolicyError?error.code:'AGENT_POLICY_SCHEMA'}));process.exitCode=1;}
finally{await handle?.close();}

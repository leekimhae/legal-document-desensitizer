import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {z} from 'zod';
import {agentDataPolicy,publicationPlanSchema} from '../../desktop/shared/agent-policy.ts';
import {renderAgentInstructions} from '../../desktop/shared/agent-instructions.ts';

const root=new URL('../../',import.meta.url),check=process.argv.length===3&&process.argv[2]==='--check';
if(process.argv.length>2&&!check)throw Error('Usage: export-policy.mjs [--check]');
const json=value=>JSON.stringify(value,null,2)+'\n';
const schema=z.toJSONSchema(publicationPlanSchema);
schema.description='Structural declaration schema. Also run validateAgentPublicationPlan for required files, release binding, duplicates and total limits. No byte scanning or publication is performed.';
const outputs={
  'contracts/agent/agent-data-policy-v1.json':json(agentDataPolicy),
  'contracts/agent/publication-plan-v1.schema.json':json(schema),
  'templates/agent/AGENTS.md':renderAgentInstructions(),
};
for(const [path,content]of Object.entries(outputs)){
  const file=new URL(path,root);
  if(check){if((await readFile(file,'utf8')).replace(/\r\n/g,'\n')!==content)throw Error(`Agent policy export is stale: ${path}`);}
  else{await mkdir(new URL('./',file),{recursive:true});await writeFile(file,content,'utf8');}
}
console.log(`Agent policy ${check?'verified':'exported'}: ${Object.keys(outputs).length} artifacts`);

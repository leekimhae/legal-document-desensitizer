import { readFile,writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const progress=JSON.parse(await readFile('artifacts/WB-04b/affected-active-board-progress.json'));
const reports=[];
for(const [step,row] of Object.entries(progress.items))for(const path of Object.keys(row.artifacts)){
 const report=JSON.parse(await readFile(path));const matches=[],drift=[];
 function scan(value,field=''){
  if(!value||typeof value!=='object')return;
  for(const [key,item] of Object.entries(value)){
   if(typeof item==='string'&&/^[a-f0-9]{64}$/.test(item)&&/^(desktop|python-core|tools|contracts|references|tests|out)\//.test(key))matches.push({field,name:key,expected:item});
   else if(item&&typeof item==='object')scan(item,field?`${field}.${key}`:key);
  }
 }
 scan(report);
 for(const binding of matches){const raw=await readFile(binding.name);const actual=sha(raw),normalized=sha(Buffer.from(raw.toString('utf8').replace(/\r\n?/g,'\n')));if(binding.expected!==actual&&binding.expected!==normalized)drift.push({...binding,actual,normalized});}
 reports.push({step,path,priorExitCode:row.exitCode,bindings:matches.length,drift});
}
const result={at:new Date().toISOString(),scope:'19 reports from 17 active boards; declared path bindings only, no claim about unbound build outputs',reports,driftCount:reports.reduce((n,r)=>n+r.drift.length,0)};
await writeFile('artifacts/WB-04b/post-lock-active-binding-audit.json',JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({steps:Object.keys(progress.items).length,reports:reports.length,driftCount:result.driftCount,affected:reports.filter(r=>r.drift.length).map(r=>({step:r.step,paths:r.drift.map(d=>d.name)}))}));

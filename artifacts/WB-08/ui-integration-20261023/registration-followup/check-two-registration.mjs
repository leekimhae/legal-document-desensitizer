import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const root=path.resolve(process.argv[2]);
const before=JSON.parse(fs.readFileSync(new URL('./registration-before.json',import.meta.url),'utf8'));
const currentPath=path.join(root,before.sourcePath);
const {MEMBERSHIP,TEST_ROOTS}=await import(pathToFileURL(currentPath));
const checks=[];function check(id,fn){try{fn();checks.push({id,ok:true})}catch(error){checks.push({id,ok:false,error:error.message})}}
for(const target of before.targets)check(target.file+' registered once in '+target.category,()=>{assert.ok(fs.existsSync(path.join(root,target.file)),'test source must exist');const categories=Object.entries(MEMBERSHIP).flatMap(([category,files])=>files.filter(f=>f===target.file).map(()=>category));assert.deepEqual(categories,[target.category]);});
const expected=structuredClone(before.membership);for(const target of before.targets){const group=expected[target.category];group.splice(group.indexOf(target.after)+1,0,target.file);}
check('only the two requested registrations change',()=>assert.deepEqual(MEMBERSHIP,expected));
const discovered=[];function walk(dir){for(const entry of fs.readdirSync(path.join(root,dir),{withFileTypes:true})){if(['node_modules','__pycache__'].includes(entry.name))continue;const file=path.posix.join(dir,entry.name);if(entry.isDirectory())walk(file);else if(/\.test\.mjs$|(?:^|\/)test_[^/]+\.py$/.test(file))discovered.push(file)}}TEST_ROOTS.forEach(walk);discovered.sort();const claimed=new Set(Object.values(MEMBERSHIP).flat());const unclaimed=discovered.filter(f=>!claimed.has(f));
check('the six pre-existing unclaimed suites remain separate',()=>assert.deepEqual(unclaimed,before.expectedRemainingUnclaimed));
const result={task:before.task,checkedAt:new Date().toISOString(),scope:before.scope,fullRunStartSource:before.fullRunStartSource,currentMembershipSha256:createHash('sha256').update(fs.readFileSync(currentPath)).digest('hex'),checks,passed:checks.every(c=>c.ok),discovered:discovered.length,claimed:claimed.size,unclaimed};console.log(JSON.stringify(result,null,2));process.exitCode=result.passed?0:1;

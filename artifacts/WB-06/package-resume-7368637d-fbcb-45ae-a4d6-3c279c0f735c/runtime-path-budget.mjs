import assert from 'node:assert/strict';
import {win32} from 'node:path';
import {tmpdir} from 'node:os';
const relativePath=value=>{
 assert.equal(typeof value,'string','invalid locked path');
 assert.ok(value.length>0&&!value.includes('\\')&&!value.includes('\0')&&!value.includes(':')&&!win32.isAbsolute(value)&&
  value.split('/').every(part=>part!==''&&part!=='.'&&part!=='..'),'invalid locked path');return value;
};
export function runtimePathBudget({parent=tmpdir(),ownedRoot,prefix='w-',runtimes}={}){
 assert.equal(prefix,'w-','owned prefix must be w-');assert.equal(typeof parent,'string');
 assert.ok(win32.isAbsolute(parent)&&!parent.includes('\0'),'absolute temp parent required');
 const canonicalParent=win32.resolve(parent),root=ownedRoot??win32.join(canonicalParent,prefix+'XXXXXX');
 assert.equal(win32.dirname(win32.resolve(root)).toLowerCase(),canonicalParent.toLowerCase(),'owned temp outside parent');
 assert.match(win32.basename(root),/^w-[A-Za-z0-9]{6}$/u,'invalid owned temp identity');
 assert.ok(Array.isArray(runtimes)&&runtimes.length>0,'locked runtimes required');
 const packageRoot=win32.join(root,'wb05-packaged-XXXXXX','package','法律文书脱敏助手-便携版');
 let fileCount=0,maximum={length:0,path:null,runtime:null,lockedPath:null};const summaries=[];
 for(const runtime of runtimes){
  relativePath(runtime.packagePath);assert.ok(Array.isArray(runtime.paths)&&runtime.paths.length>0);
  const unique=new Set();let longest=0;
  for(const entry of runtime.paths){relativePath(entry);assert.ok(!unique.has(entry),'duplicate locked path');unique.add(entry);
   const full=win32.join(packageRoot,runtime.packagePath,entry),length=full.length;
   assert.ok(length<260,`path length must be <260: ${length} ${full}`);fileCount++;longest=Math.max(longest,length);
   if(length>maximum.length)maximum={length,path:full,runtime:runtime.name,lockedPath:entry};
  }
  summaries.push({name:runtime.name,packagePath:runtime.packagePath,lockPath:runtime.lockPath,lockSha256:runtime.lockSha256,fileCount:runtime.paths.length,maximumLength:longest});
 }
 return {parent:canonicalParent,ownedRoot:win32.resolve(root),ownedPrefix:prefix,packageRoot,limitExclusive:260,fileCount,maximum,runtimes:summaries};
}

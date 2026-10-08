import assert from 'node:assert/strict';
import {readdir,lstat,readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {resolve,join,relative} from 'node:path';
import {createHash} from 'node:crypto';
import {WorkspaceStore} from '../desktop/electron/workspace/workspace-store.ts';
import {DocumentRoutingService} from '../desktop/electron/sidecar/document-routing-service.ts';
const repo=resolve('.'),root=resolve('.t04.5-quality-Mr9bs4'),out=resolve('artifacts/WB-05/resume-20261008');
assert.equal(relative(repo,root),'.t04.5-quality-Mr9bs4');
const manifest=[];
async function walk(path){const st=await lstat(path);assert.equal(st.isSymbolicLink(),false);if(st.isDirectory())for(const name of await readdir(path))await walk(join(path,name));else if(/(?:sidecar|mineru)\.json$|\.path-lease\.json$|\.transaction\.json$/u.test(path)){const data=await readFile(path),rel=relative(root,path);await mkdir(join(out,'journals',relative(root,resolve(path,'..'))),{recursive:true});await copyFile(path,join(out,'journals',rel));manifest.push({path:rel,sha256:createHash('sha256').update(data).digest('hex')});}}
await mkdir(out,{recursive:true});await walk(root);
await writeFile(join(out,'pre-recovery-journals.json'),JSON.stringify({scope:'owned-interrupted-quality-run',root,files:manifest},null,2)+'\n');
console.log('OWNED_JOURNALS_PRESERVED',manifest.length);
const service=new DocumentRoutingService(new WorkspaceStore(join(root,'内部'),'0.1.0'));
try{await service.recover();console.log('OWNED_NATIVE_AND_CASE_RECOVERY_COMPLETED');}finally{await service.close();}
const remaining=[];
for(const name of ['.sidecar-runtime','.mineru-runtime'])for(const entry of await readdir(join(root,'内部',name)))remaining.push(name+'/'+entry);
assert.deepEqual(remaining,[]);
await writeFile(join(out,'native-recovery.json'),JSON.stringify({scope:'owned-interrupted-quality-run-recovery',status:'passed',productionReady:false,root,recoveredAt:new Date().toISOString(),journalCountBefore:manifest.length,runtimeEntriesAfter:remaining,temporaryRemoved:false},null,2)+'\n');
console.log('EMPTY_OWNED_RUNTIME_JOURNALS_CONFIRMED');

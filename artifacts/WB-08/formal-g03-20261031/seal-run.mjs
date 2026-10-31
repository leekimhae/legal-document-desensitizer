import fs from 'node:fs';
import assert from 'node:assert/strict';
import {win32 as p} from 'node:path';
import {createHash} from 'node:crypto';
import {EXPECTED as e} from './qualification.mjs';
const R=e.recordRoot,S=e.sourceRoot,T=p.join(S,'.t04.2-contention-FbjKjS'),C=p.join(R,'capsule');
const hash=b=>createHash('sha256').update(b).digest('hex');
const plain=path=>{const st=fs.lstatSync(path);assert(!st.isSymbolicLink()&&st.isFile()&&st.nlink===1,'not plain file: '+path);return st;};
const entries=[];let bytes=0;
function add(source,member){assert(!p.isAbsolute(member)&&!member.includes('..'));const st=plain(source);bytes+=st.size;assert(bytes<67108864,'capsule budget');entries.push({source,member:member.replaceAll('\\','/'),bytes:st.size});}
function walk(source,prefix){const st=fs.lstatSync(source);assert(st.isDirectory()&&!st.isSymbolicLink());for(const d of fs.readdirSync(source,{withFileTypes:true})){assert(!d.isSymbolicLink());const full=p.join(source,d.name),rel=prefix+'/'+d.name;if(d.isDirectory())walk(full,rel);else add(full,rel);}}
walk(e.generationRoot,'generation');walk(T,'residual');
for(const f of ['authorization.json','spec.json','qualification.mjs','qualification.test.mjs','admission-readonly.mjs','admission-readonly.test.mjs','admission-facts.json','preparation-review.md','qualification-once.json','temp-owner.json','execution.json','postclose-processes.json','prior-dirty-preservation.json'])add(p.join(R,f),'outer/'+f);
walk(e.executionRoot,'outer/execution');
for(const [f,member]of [[e.priorUiMarkerPath,'prior/old-ui-marker.json'],[p.join(R,'../closeout-20261031/config.final.raw.json'),'prior/old-ui-config.raw.json'],[p.join(R,'../closeout-20261031/WB08-唯一启动失败原件-20261031.zip'),'prior/old-ui-failure.zip']])add(f,member);
fs.mkdirSync(C);const rows=[];
for(const row of entries){const raw=fs.readFileSync(row.source);assert.equal(raw.length,row.bytes);const target=p.join(C,row.member);fs.mkdirSync(p.dirname(target),{recursive:true});fs.writeFileSync(target,raw,{flag:'wx'});const digest=hash(raw);assert.equal(hash(fs.readFileSync(target)),digest);assert.equal(hash(fs.readFileSync(row.source)),digest);rows.push({...row,rawSha256:digest});}
const manifest={schemaVersion:1,kind:'FORMAL_G03_FAILED_RAW_CAPSULE',runId:'4748b7e4-e26c-43a5-ae28-8f3f81f801c6',sourceRoot:S,sourceCommit:e.sourceCommit,specRawSha256:'71b31d2bf10f91b60ed442c198f55deaaa68b6bd1370387ef8c882419604c4c2',createdAt:new Date().toISOString(),sourcePreserved:true,retries:0,files:rows.length,bytes,rows,gates:{GPassed:false,full:false,WB08:false,WB09:false},limitations:['Failure residue copied only from the exact run-owned private root, no deletion or retry.','No UI run or screenshot was authorized in this formal-G-only selection.','Native empty postcheck does not change the five failed cleanup receipt flags.']};
fs.writeFileSync(p.join(C,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({files:rows.length,bytes,capsule:C,GPassed:false}));
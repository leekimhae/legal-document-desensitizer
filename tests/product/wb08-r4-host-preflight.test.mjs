import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const tool=path.join(repo,'tools/wb08/r4-host');
const token='00000000-0000-4000-8000-000000000001';
const sha=b=>createHash('sha256').update(b).digest('hex');
const load=()=>import(pathToFileURL(path.join(tool,'planning.mjs')));
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-host-preflight-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const files={'start.ps1':"throw 'PRODUCT_MUST_NOT_START'",'resume-create.ps1':"throw 'CREATE_MUST_NOT_RUN'",'action-create-positive.ps1':'# required helper'};
 for(const [name,content] of Object.entries(files))fs.writeFileSync(path.join(root,name),content);
 const table={schemaVersion:1,inventory:Object.entries(files).map(([file,content])=>({file,bytes:Buffer.byteLength(content),sha256:sha(content),classification:file==='action-create-positive.ps1'?'ACTION_DEPENDENCY':'OPERATIONAL_ENTRYPOINT',reason:'fixture'})),calls:[
  {id:'start-product',mode:'ui',label:'start-product',file:'start.ps1',extras:[]},
  {id:'create-positive',mode:'ui',label:'create-positive',file:'resume-create.ps1',extras:['action-create-positive.ps1']}
 ]};
 const save=()=>fs.writeFileSync(path.join(root,'call-table.json'),JSON.stringify(table));save();
 fs.writeFileSync(path.join(root,'binding.json'),JSON.stringify({authorization:'HOST_ONLY',run:'test-only',base:'business',startOnce:'r4-start.once.json'}));
 const guard=path.join(root,'no-effects.mjs');
 fs.writeFileSync(guard,`import fs from 'node:fs';import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';
 const stop=name=>(...args)=>{process.stderr.write('FORBIDDEN_BOUNDARY '+name);throw Error('FORBIDDEN_BOUNDARY '+name)};
 for(const name of ['writeFileSync','mkdirSync','copyFileSync','renameSync','unlinkSync','rmSync','appendFileSync'])fs[name]=stop(name);
 const open=fs.openSync;fs.openSync=(file,flags,...args)=>{if(flags!=='r'&&flags!==0)return stop('open-write')();return open(file,flags,...args)};
 for(const name of ['spawnSync','spawn','execSync','exec','execFile','execFileSync','fork'])cp[name]=stop(name);
 const read=fs.readFileSync;fs.readFileSync=(file,...args)=>{if(String(file).includes('VMs')||String(file).includes('guest-connection'))return stop('credential-read')();return read(file,...args)};syncBuiltinESMExports();`);
 const cli=(name,args=[],cwd=repo)=>{
  const r=spawnSync(process.execPath,['--import',pathToFileURL(guard).href,path.join(tool,name),'--root',root,...args],{encoding:'utf8',windowsHide:true,cwd});
  assert.doesNotMatch(r.stderr,/FORBIDDEN_BOUNDARY/,'must stop before all mutation, credential and process boundaries');return r;
 };
 return {root,table,save,cli};
}
test('create-positive keeps its required auxiliary name while the planned action is distinct',async()=>{
 const {parseInvocation,planNames}=await load();
 const invocation=parseInvocation(['ui','create-positive','resume-create.ps1','action-create-positive.ps1']);
 const p=planNames(invocation,token);
 assert.equal(p.actionName,'action-create-positive-'+token+'.ps1');
 assert.deepEqual(p.extras,[{file:'action-create-positive.ps1',name:'action-create-positive.ps1'}]);
});
test('reserved actual filename and case-insensitive duplicate extras are still rejected',async()=>{
 const {parseInvocation,planNames}=await load();
 for(const extras of [['ACTION-create-positive-'+token+'.PS1'],['one/a.ps1','two/A.PS1']]){
  assert.throws(()=>planNames(parseInvocation(['ui','create-positive','resume.ps1',...extras]),token),/STAGED_NAME_COLLISION/);
 }
});
test('invalid modes, labels and incomplete command lines stop at argument parsing',async()=>{
 const {parseInvocation}=await load();
 for(const args of [[],['bad','x','x.ps1'],['ui','../x','x.ps1'],['ui','x'],['init','x','extra'],['fetch','x.json','p','extra']])assert.throws(()=>parseInvocation(args));
});
test('CLI dry-run uses the real positional create-positive invocation without any business directory',t=>{
 const f=fixture(t),r=f.cli('bridge.mjs',['--dry-run','ui','create-positive','resume-create.ps1','action-create-positive.ps1']);
 assert.equal(r.status,0,r.stderr);const j=JSON.parse(r.stdout);
 assert.equal(j.status,'DRY_RUN_PASS');assert.equal(j.call.label,'create-positive');
 assert.match(j.call.actionName,/^action-create-positive-[0-9a-f-]{36}\.ps1$/);
 assert.equal(fs.existsSync(path.join(f.root,'business')),false);assert.equal(fs.existsSync(path.join(f.root,'r4-start.once.json')),false);
});
test('project-relative file arguments retain the original bridge working-directory semantics',t=>{
 const f=fixture(t),prefix=path.basename(f.root);
 const r=f.cli('bridge.mjs',['--dry-run','ui','create-positive',prefix+'/resume-create.ps1',prefix+'/action-create-positive.ps1'],path.dirname(f.root));
 assert.equal(r.status,0,r.stderr);const j=JSON.parse(r.stdout);
 assert.equal(j.call.file,'resume-create.ps1');assert.equal(j.call.extras[0].file,'action-create-positive.ps1');
});
test('fixed remote readbacks and bounded capture labels pass without treating them as local scripts',t=>{
 const f=fixture(t);f.table.calls.push({id:'fetch-step01',mode:'fetch',label:'step01-materials.json',extras:[]});
 f.table.readbacks=[{id:'fetch-workbench',prefix:'workbench-',suffix:'.png',tokenKind:'time6-or-uuid32'}];f.save();
 for(const label of ['step01-materials.json','workbench-153709.png','workbench-00000000000000000000000000000001.png']){
  const r=f.cli('bridge.mjs',['--dry-run','fetch',label]);assert.equal(r.status,0,r.stderr);assert.equal(JSON.parse(r.stdout).call.actionName,null);
 }
 for(const args of [['fetch','workbench-invalid.png'],['fetch','step01-materials.json','C:\\unlisted\\secret.json']]){
  const r=f.cli('bridge.mjs',['--dry-run',...args]);assert.notEqual(r.status,0);assert.match(r.stderr,/CALL_NOT_LISTED/);
 }
});
test('a collision anywhere in the table blocks the actual start entry before once and dispatch',t=>{
 const f=fixture(t);f.table.calls[1].extras=['one/action-create-positive.ps1','two/ACTION-create-positive.ps1'];f.save();
 const r=f.cli('start.mjs');assert.notEqual(r.status,0);assert.match(r.stderr,/STAGED_NAME_COLLISION/);
 assert.equal(fs.existsSync(path.join(f.root,'r4-start.once.json')),false);assert.equal(fs.existsSync(path.join(f.root,'business')),false);
});
test('whole-table duplicate extras fail before current start dry-run can be considered valid',t=>{
 const f=fixture(t);f.table.calls[1].extras=['action-create-positive.ps1','action-create-positive.ps1'];f.save();
 const r=f.cli('start.mjs',['--dry-run']);assert.notEqual(r.status,0);assert.match(r.stderr,/STAGED_NAME_COLLISION/);
});
test('changed script bytes and unlisted argument combinations are refused',t=>{
 const f=fixture(t);const wrong=f.cli('bridge.mjs',['--dry-run','ui','create-positive','resume-create.ps1']);assert.notEqual(wrong.status,0);assert.match(wrong.stderr,/CALL_NOT_LISTED/);
 fs.appendFileSync(path.join(f.root,'start.ps1'),'#changed');
 const r=f.cli('bridge.mjs',['--dry-run','ui','create-positive','resume-create.ps1','action-create-positive.ps1']);assert.notEqual(r.status,0);assert.match(r.stderr,/INVENTORY_SHA256/);
});
test('HOST_ONLY blocks both start and ordinary dispatch without creating a once file',t=>{
 const f=fixture(t);
 for(const [name,args] of [['start.mjs',[]],['bridge.mjs',['ui','create-positive','resume-create.ps1','action-create-positive.ps1']]]){
  const r=f.cli(name,args);assert.notEqual(r.status,0);assert.match(r.stderr,/HOST_ONLY/);
 }
 assert.equal(fs.existsSync(path.join(f.root,'r4-start.once.json')),false);assert.equal(fs.existsSync(path.join(f.root,'business')),false);
});
test('changing only the authorization flag cannot execute an old-round tool table',t=>{
 const f=fixture(t);
 fs.writeFileSync(path.join(f.root,'binding.json'),JSON.stringify({authorization:'ROUND_APPROVED',run:'full16-fixture',round:16,session:'C:\\VMs\\do-not-read',guestRoot:'C:\\fake',base:'business',startOnce:'r4-start.once.json'}));
 const r=f.cli('start.mjs');assert.notEqual(r.status,0);assert.match(r.stderr,/ROUND_TABLE_NOT_BOUND/);
 assert.equal(fs.existsSync(path.join(f.root,'r4-start.once.json')),false);
});
test('transport stages exactly the action name that passed planning, preserving required extra basename',async t=>{
 const f=fixture(t);const {planNames,parseInvocation}=await load();
 const p=planNames(parseInvocation(['admin','create-positive','resume-create.ps1','action-create-positive.ps1']),token);
 const session=path.join(f.root,'session');for(const dir of ['inbox','outbox'])fs.mkdirSync(path.join(session,dir),{recursive:true});
 const staged=[];
 const connect=(action,payload)=>{
  if(action==='stage-file')staged.push({name:path.win32.basename(payload.guestPath),bytes:fs.readFileSync(payload.hostPath,'utf8')});
  else if(action==='fetch-file')fs.writeFileSync(payload.hostPath,JSON.stringify({success:true,output:[]}));
  return {ok:true,data:{exitCode:0}};
 };
 const {dispatch}=await import(pathToFileURL(path.join(tool,'runtime.mjs')));
 await dispatch({root:f.root,binding:{session,base:'evidence',guestRoot:'C:\\WB08-test',run:'fixture',install:'C:\\app',bundle:'C:\\bundle'},plan:p,connect});
 assert.equal(staged[0].name,'action-create-positive.ps1');assert.equal(staged[1].name,'action-create-positive-'+token+'.ps1');
 assert.equal(staged[1].bytes,"throw 'CREATE_MUST_NOT_RUN'");
 const input=JSON.parse(fs.readFileSync(path.join(f.root,'evidence','input-create-positive.json'),'utf8'));
 assert.equal(input.actualInput.guestPath,'C:\\WB08-test\\action-create-positive-'+token+'.ps1');
 assert.equal(staged[2].name,'transport-'+token+'-1.ps1');
});
test('fixed readback aliases fetch the declared remote basename and retain exclusive local output',async t=>{
 const f=fixture(t);const {planNames,parseInvocation}=await load();
 const p={...planNames(parseInvocation(['fetch','postcheck-final-raw.json']),token),remoteName:'postcheck-final.raw.json'};
 const session=path.join(f.root,'session');for(const dir of ['inbox','outbox'])fs.mkdirSync(path.join(session,dir),{recursive:true});
 const fetched=[];const connect=(action,payload)=>{fetched.push(payload.guestPath);fs.writeFileSync(payload.hostPath,'{}');return {ok:true,data:{exitCode:0}};};
 const {dispatch}=await import(pathToFileURL(path.join(tool,'runtime.mjs')));
 await dispatch({root:f.root,binding:{session,base:'evidence',guestRoot:'C:\\WB08-test',run:'fixture'},plan:p,connect});
 assert.deepEqual(fetched,['C:\\WB08-test\\postcheck-final.raw.json']);
 assert.equal(fs.readFileSync(path.join(f.root,'evidence/postcheck-final-raw.json'),'utf8'),'{}');
});
test('final collection readback requires the same-round successful receipt, exact bundle path and ZIP digest',async t=>{
 const f=fixture(t),session=path.join(f.root,'session');for(const dir of ['inbox','outbox'])fs.mkdirSync(path.join(session,dir),{recursive:true});
 const base=path.join(f.root,'evidence');fs.mkdirSync(base);
 const runId='run-20261116T000000Z-00000000-0000-4000-8000-000000000001',zip=Buffer.from('synthetic zip bytes');
 const report={status:'COLLECTED',scope:'fixture',runId,zip:{path:'C:\\bundle\\回传结果\\'+runId+'\\results.zip',bytes:zip.length,sha256:sha(zip)}};
 fs.writeFileSync(path.join(base,'input-collect.json'),JSON.stringify({run:'fixture',label:'collect'}));
 fs.writeFileSync(path.join(base,'bridge-collect.json'),JSON.stringify({success:true,output:[report]}));
 const binding={session,base:'evidence',guestRoot:'C:\\WB08-test',run:'fixture',bundle:'C:\\bundle'};
 const {planNames,parseInvocation}=await load(),{dispatch}=await import(pathToFileURL(path.join(tool,'runtime.mjs')));
 const p={...planNames(parseInvocation(['fetch','final-results.zip']),token),fromReceipt:{callId:'collect',label:'collect',kind:'collection-zip'}};
 const requests=[];const connect=(action,payload)=>{requests.push(payload.guestPath);fs.writeFileSync(payload.hostPath,zip);return {ok:true,data:{exitCode:0}};};
 await dispatch({root:f.root,binding,plan:p,connect});assert.deepEqual(requests,[report.zip.path]);
 assert.deepEqual(fs.readFileSync(path.join(base,'final-results.zip')),zip);
 const bad={...p,token:'00000000-0000-4000-8000-000000000002'};
 report.zip.path='C:\\unrelated\\results.zip';fs.writeFileSync(path.join(base,'bridge-collect.json'),JSON.stringify({success:true,output:[report]}));
 await assert.rejects(()=>dispatch({root:f.root,binding,plan:bad,connect}),/COLLECTION_PATH/);assert.equal(requests.length,1);
});

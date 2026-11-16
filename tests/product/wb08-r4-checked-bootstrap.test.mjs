import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const tools=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../tools/wb08/r4-step03');
const sha=b=>createHash('sha256').update(b).digest('hex');
function runBootstrap(encoded){
 const environment={...process.env};delete environment.PSExecutionPolicyPreference;
 return spawnSync(path.join(process.env.SystemRoot??'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-STA','-WindowStyle','Hidden','-EncodedCommand',encoded],{encoding:'utf8',windowsHide:true,env:environment});
}
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-checked-bootstrap-'));t.after(()=>fs.rmSync(root,{force:true,recursive:true}));
 for(const name of ['verify-dependencies.ps1','invoke-checked-step03.ps1'])fs.copyFileSync(path.join(tools,name),path.join(root,name));
 fs.writeFileSync(path.join(root,'read-view.ps1'),"[IO.File]::WriteAllText((Join-Path $RunDir 'entry.txt'),$Install)");
 const names=['read-view.ps1','verify-dependencies.ps1','invoke-checked-step03.ps1'];
 const files=names.map(name=>{const b=fs.readFileSync(path.join(root,name));return {name,bytes:b.length,sha256:sha(b),dependencies:name==='invoke-checked-step03.ps1'?['verify-dependencies.ps1']:[]};});
 fs.writeFileSync(path.join(root,'manifest.json'),JSON.stringify({schemaVersion:1,kind:'WB08_STEP03_TOOL_DEPENDENCIES',entrypoints:['read-view.ps1'],files}));
 return root;
}
test('host-pinned bootstrap invokes only the checked entry with literal quoted paths',async t=>{
 const {checkedBootstrap}=await import(pathToFileURL(path.join(tools,'checked-bootstrap.mjs')));
 const root=fixture(t),install="C:\\Legal tools\\helper's 中文目录";
 const generated=checkedBootstrap({transferRoot:root,toolRoot:root,install,entryFile:'read-view.ps1'});
 assert.ok(generated.encoded.length<7000);
 const result=runBootstrap(generated.encoded);
 assert.equal(result.status,0,result.stderr);assert.equal(fs.readFileSync(path.join(root,'entry.txt'),'utf8'),install);
});
test('changed remote wrapper is refused before any of its executable text runs',async t=>{
 const {checkedBootstrap}=await import(pathToFileURL(path.join(tools,'checked-bootstrap.mjs')));
 const root=fixture(t),generated=checkedBootstrap({transferRoot:root,toolRoot:root,install:root,entryFile:'read-view.ps1'});
 fs.writeFileSync(path.join(root,'invoke-checked-step03.ps1'),"[IO.File]::WriteAllText('"+path.join(root,'wrapper-ran.txt').replaceAll("'","''")+"','bad')");
 const result=runBootstrap(generated.encoded);
 assert.notEqual(result.status,0);assert.equal(fs.existsSync(path.join(root,'wrapper-ran.txt')),false);assert.equal(fs.existsSync(path.join(root,'entry.txt')),false);
});

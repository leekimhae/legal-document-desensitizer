import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const builder=path.join(repo,'tools/wb08/r4-step03/prepare-tools.mjs');
function fixture(t,files,entrypoints){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-dependency-manifest-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const source=path.join(root,'source');fs.mkdirSync(source);
 for(const [name,text] of Object.entries(files))fs.writeFileSync(path.join(source,name),text);
 const config=path.join(root,'config.json'),destination=path.join(root,'output');
 fs.writeFileSync(config,JSON.stringify({sourceRoots:[source],entrypoints,extraFiles:[]}));
 const run=()=>spawnSync(process.execPath,[builder,config,destination],{encoding:'utf8',windowsHide:true});
 return {root,source,destination,config,run};
}
test('transfer closure includes unconditional dependency at the end of review-ui before any tool runs',t=>{
 const f=fixture(t,{'read-view.ps1':". ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))\n",'review-ui.ps1':". ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'controls.ps1'))))\nfunction NeverCalled {}\n. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'round-bindings.ps1'))))",'controls.ps1':"throw 'MUST_NOT_LOAD'",'round-bindings.ps1':"throw 'MUST_NOT_LOAD'"},['read-view.ps1']);
 const result=f.run();assert.equal(result.status,0,result.stderr);
 const manifest=JSON.parse(fs.readFileSync(path.join(f.destination,'manifest.json'),'utf8'));
 assert.deepEqual(manifest.files.map(r=>r.name).sort(),['controls.ps1','read-view.ps1','review-ui.ps1','round-bindings.ps1']);
 assert.deepEqual(manifest.files.find(r=>r.name==='review-ui.ps1').dependencies.sort(),['controls.ps1','round-bindings.ps1']);
 assert.equal(fs.readFileSync(path.join(f.destination,'controls.ps1'),'utf8'),"throw 'MUST_NOT_LOAD'");
});
test('conditional capture is transferred even when its branch is not executed',t=>{
 const f=fixture(t,{'read-idle.ps1':"if($false){& ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'capture-review.ps1'))))}",'capture-review.ps1':"throw 'DO_NOT_EXECUTE'"},['read-idle.ps1']);
 const result=f.run();assert.equal(result.status,0,result.stderr);
 const manifest=JSON.parse(fs.readFileSync(path.join(f.destination,'manifest.json'),'utf8'));
 assert.deepEqual(manifest.files.map(r=>r.name).sort(),['capture-review.ps1','read-idle.ps1']);
});
test('unresolvable dynamic executable reads stop package creation before staging',t=>{
 const f=fixture(t,{'read-view.ps1':'. ([scriptblock]::Create([IO.File]::ReadAllText($unknown)))'},['read-view.ps1']);
 const result=f.run();assert.notEqual(result.status,0);assert.match(result.stderr,/UNRESOLVED_SCRIPT_LOAD/);assert.equal(fs.existsSync(f.destination),false);
});
test('unsupported direct dot-source syntax is rejected rather than silently omitted from the transfer set',t=>{
 const f=fixture(t,{'read-view.ps1':". (Join-Path $RunDir 'extra.ps1')",'extra.ps1':'function Extra {}'},['read-view.ps1']);
 const result=f.run();assert.notEqual(result.status,0);assert.match(result.stderr,/UNRESOLVED_SCRIPT_LOAD/);assert.equal(fs.existsSync(f.destination),false);
});
test('generated entry gate stops before loading any helper even when the caller bypasses the wrapper',t=>{
 const f=fixture(t,{
  'read-view.ps1':". ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'review-ui.ps1'))))",
  'review-ui.ps1':"[IO.File]::WriteAllText((Join-Path $RunDir 'helper-loaded.txt'),'loaded')\n. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'round-bindings.ps1'))))",
  'round-bindings.ps1':'function ExistingHelper {}'
 },['read-view.ps1']);
 const config=JSON.parse(fs.readFileSync(f.config,'utf8'));config.gateEntrypoints=true;config.extraFiles=[{path:path.join(repo,'tools/wb08/r4-step03/verify-dependencies.ps1'),dependencies:[]}];fs.writeFileSync(f.config,JSON.stringify(config));
 const built=f.run();assert.equal(built.status,0,built.stderr);fs.unlinkSync(path.join(f.destination,'round-bindings.ps1'));
 const q=s=>"'"+s.replaceAll("'","''")+"'";
 const command="$ErrorActionPreference='Stop';$RunDir="+q(f.destination)+";& ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'read-view.ps1'))))";
 const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(command,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true});
 assert.notEqual(result.status,0);assert.equal(fs.existsSync(path.join(f.destination,'helper-loaded.txt')),false,'no helper may load before the dependency gate');
});
test('generated entry gate permits its original entry after the complete transfer set passes',t=>{
 const f=fixture(t,{'read-view.ps1':"[IO.File]::WriteAllText((Join-Path $RunDir 'entry-ran.txt'),'ran')"},['read-view.ps1']);
 const config=JSON.parse(fs.readFileSync(f.config,'utf8'));config.gateEntrypoints=true;config.extraFiles=[{path:path.join(repo,'tools/wb08/r4-step03/verify-dependencies.ps1'),dependencies:[]}];fs.writeFileSync(f.config,JSON.stringify(config));
 const built=f.run();assert.equal(built.status,0,built.stderr);
 const q=s=>"'"+s.replaceAll("'","''")+"'";
 const command="$ErrorActionPreference='Stop';$RunDir="+q(f.destination)+";& ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $RunDir 'read-view.ps1'))))";
 const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(command,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true});
 assert.equal(result.status,0,result.stderr);assert.equal(fs.readFileSync(path.join(f.destination,'entry-ran.txt'),'utf8'),'ran');
});
test('canonical visibility overrides keep the real source-map closure at21 files and15 entries',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-real-source-map-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const result=spawnSync(process.execPath,[builder,path.join(repo,'tools/wb08/r4-step03/source-map.json'),path.join(root,'transfer')],{encoding:'utf8',windowsHide:true});assert.equal(result.status,0,result.stderr);
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'transfer/manifest.json'),'utf8'));assert.equal(manifest.files.length,21);assert.equal(manifest.entrypoints.length,15);
 for(const name of ['controls.ps1','review-ui.ps1','step03-assertions.ps1','load-policy.ps1','run-recognition-once.ps1'])assert.equal(manifest.files.find(row=>row.name===name).source,path.join(repo,'tools/wb08/r4-step03/scripts',name));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const directory=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../tools/wb08/r4-step03');
const sha=b=>createHash('sha256').update(b).digest('hex');
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-checked-entry-'));t.after(()=>fs.rmSync(root,{force:true,recursive:true}));
 fs.copyFileSync(path.join(directory,'verify-dependencies.ps1'),path.join(root,'verify-dependencies.ps1'));
 fs.writeFileSync(path.join(root,'read-view.ps1'),"[IO.File]::WriteAllText((Join-Path $RunDir 'sentinel.txt'),'executed')\n");
 fs.writeFileSync(path.join(root,'round-bindings.ps1'),"throw 'HELPER_MUST_NOT_BE_EXECUTED_BY_CHECK'\n");
 const files=['read-view.ps1','round-bindings.ps1','verify-dependencies.ps1'].map(name=>{const b=fs.readFileSync(path.join(root,name));return {name,bytes:b.length,sha256:sha(b),dependencies:name==='read-view.ps1'?['round-bindings.ps1']:[]};});
 const manifest=path.join(root,'manifest.json');fs.writeFileSync(manifest,JSON.stringify({schemaVersion:1,kind:'WB08_STEP03_TOOL_DEPENDENCIES',entrypoints:['read-view.ps1'],files}));
 const run=(runDir=root)=>spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(directory,'invoke-checked-step03.ps1'),'-ToolRoot',root,'-ManifestPath',manifest,'-ManifestSha256',sha(fs.readFileSync(manifest)),'-EntryFile','read-view.ps1','-RunDir',runDir,'-Install',root],{encoding:'utf8',windowsHide:true});
 return {root,run};
}
test('checked entry runs only the selected entry after checking all helper bytes without loading helpers',t=>{
 const f=fixture(t),result=f.run();assert.equal(result.status,0,result.stderr);assert.equal(fs.readFileSync(path.join(f.root,'sentinel.txt'),'utf8'),'executed');
});
test('a missing transitive helper stops the selected entry before its first side effect',t=>{
 const f=fixture(t);fs.unlinkSync(path.join(f.root,'round-bindings.ps1'));const result=f.run();assert.notEqual(result.status,0);assert.equal(fs.existsSync(path.join(f.root,'sentinel.txt')),false);assert.match(result.stderr,/DEPENDENC|round-bindings/u);
});
test('checking one directory cannot authorize an entry that reads helpers from a different RunDir',t=>{
 const f=fixture(t);const result=f.run(path.join(f.root,'different'));assert.notEqual(result.status,0);assert.equal(fs.existsSync(path.join(f.root,'sentinel.txt')),false);assert.match(result.stderr,/RUN_DIR_MUST_MATCH_CHECKED_TOOL_ROOT/u);
});

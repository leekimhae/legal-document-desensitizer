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
 const run=(runDir=root)=>{
  const quote=value=>"'"+value.replaceAll("'","''")+"'";
  const script="$ErrorActionPreference='Stop';& ([scriptblock]::Create([IO.File]::ReadAllText("+quote(path.join(directory,'invoke-checked-step03.ps1'))+"))) -ToolRoot "+quote(root)+' -ManifestPath '+quote(manifest)+' -ManifestSha256 '+quote(sha(fs.readFileSync(manifest)))+" -EntryFile 'read-view.ps1' -RunDir "+quote(runDir)+' -Install '+quote(root);
  const environment={...process.env};delete environment.PSExecutionPolicyPreference;
  return spawnSync(path.join(process.env.SystemRoot??'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-STA','-WindowStyle','Hidden','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,env:environment});
 };
 return {root,run};
}
test('checked entry runs only the selected entry after checking all helper bytes without loading helpers',t=>{
 const f=fixture(t),result=f.run();assert.equal(result.status,0,result.stderr);assert.equal(fs.readFileSync(path.join(f.root,'sentinel.txt'),'utf8'),'executed');
});
test('a missing transitive helper stops the selected entry before its first side effect',t=>{
 const f=fixture(t);fs.unlinkSync(path.join(f.root,'round-bindings.ps1'));const result=f.run();assert.notEqual(result.status,0);assert.equal(fs.existsSync(path.join(f.root,'sentinel.txt')),false);assert.match(result.stderr,/WB08 dependencies failed; missing=\[round-bindings\.ps1\]/u);assert.doesNotMatch(result.stderr,/PSSecurityException|UnauthorizedAccess|SecurityError/iu);
});
test('checking one directory cannot authorize an entry that reads helpers from a different RunDir',t=>{
 const f=fixture(t);const result=f.run(path.join(f.root,'different'));assert.notEqual(result.status,0);assert.equal(fs.existsSync(path.join(f.root,'sentinel.txt')),false);assert.match(result.stderr,/RUN_DIR_MUST_MATCH_CHECKED_TOOL_ROOT/u);
});
test('a missing checker stops before the selected entry',t=>{
 const f=fixture(t);fs.unlinkSync(path.join(f.root,'verify-dependencies.ps1'));const result=f.run();assert.notEqual(result.status,0);assert.equal(fs.existsSync(path.join(f.root,'sentinel.txt')),false);
});
test('changed checker bytes cannot execute before their pinned hash is checked',t=>{
 const f=fixture(t),marker=path.join(f.root,'checker-ran.txt');
 fs.appendFileSync(path.join(f.root,'verify-dependencies.ps1'),"\n[IO.File]::WriteAllText('"+marker.replaceAll("'","''")+"','bad')\n");
 const result=f.run();assert.notEqual(result.status,0);assert.match(result.stderr,/DEPENDENCY_CHECKER_SHA256_DIFFERS/u);assert.equal(fs.existsSync(marker),false);assert.equal(fs.existsSync(path.join(f.root,'sentinel.txt')),false);
});
test('a checker replaced with a reparse path is refused before the selected entry',t=>{
 const f=fixture(t),checker=path.join(f.root,'verify-dependencies.ps1');fs.unlinkSync(checker);fs.symlinkSync(f.root,checker,'junction');
 const result=f.run();assert.notEqual(result.status,0);assert.match(result.stderr,/DEPENDENCY_CHECKER_SHA256_DIFFERS/u);assert.equal(fs.existsSync(path.join(f.root,'sentinel.txt')),false);
});
test('the pinned UTF8 checker also loads when it has a BOM',t=>{
 const f=fixture(t),checker=path.join(f.root,'verify-dependencies.ps1'),manifest=path.join(f.root,'manifest.json');
 const bytes=Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),fs.readFileSync(checker)]);fs.writeFileSync(checker,bytes);
 const data=JSON.parse(fs.readFileSync(manifest,'utf8'));Object.assign(data.files.find(row=>row.name==='verify-dependencies.ps1'),{bytes:bytes.length,sha256:sha(bytes)});fs.writeFileSync(manifest,JSON.stringify(data));
 const result=f.run();assert.equal(result.status,0,result.stderr);assert.equal(fs.readFileSync(path.join(f.root,'sentinel.txt'),'utf8'),'executed');
});
